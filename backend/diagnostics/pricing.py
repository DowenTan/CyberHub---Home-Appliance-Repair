"""Deterministic Pricing Engine for CyberHub AI Diagnostics.

Strict requirement: All monetary arithmetic must use Decimal with ROUND_HALF_UP.
Never use float for currency or totals.
"""

from decimal import ROUND_CEILING, ROUND_HALF_UP, Decimal
from typing import Any

from backend.diagnostics.schemas import (
    DiagnosisOutput,
    Estimate,
    EstimateItem,
    EstimateItemType,
    PartSuggestion,
    UrgencyLevel,
)

TWOPLACES = Decimal("0.01")
SST_RATE = Decimal("0.08")


def round_money(val: Decimal) -> Decimal:
    """Rounds a Decimal value to 2 decimal places using ROUND_HALF_UP."""
    return val.quantize(TWOPLACES, rounding=ROUND_HALF_UP)


def round_up_to_half_hour(hours: float) -> Decimal:
    """Rounds labour hours UP to the nearest 0.5-hour increment."""
    dec_hours = Decimal(str(hours))
    doubled = (dec_hours * Decimal(2)).to_integral_value(rounding=ROUND_CEILING)
    return doubled / Decimal(2)


def calculate_estimate(
    diagnosis: DiagnosisOutput,
    global_settings: dict[str, Any],
    active_catalog: dict[str, PartSuggestion],
    service_prices: list[dict[str, Any]] | None = None,
    branch_id: str | None = None,
) -> Estimate:
    """Calculates deterministic estimate from diagnosis and database rates.

    Args:
        diagnosis: Output from AI diagnosis step.
        global_settings: Contains diagnostic_fee, standard_labor_rate, emergency_multiplier.
        active_catalog: Mapping of sku -> PartSuggestion for active catalog items.
        service_prices: Optional active rows from public.service_prices for transport/overrides.
        branch_id: Optional customer branch ID for transport rate lookup.

    Returns:
        Estimate object with itemized lines, subtotal min/max, SST, and totals.
    """
    if not global_settings or "diagnostic_fee" not in global_settings:
        raise ValueError("Missing global_settings: diagnostic_fee is required to compute estimate")

    diagnostic_fee = round_money(Decimal(str(global_settings["diagnostic_fee"])))
    standard_labor_rate = round_money(Decimal(str(global_settings.get("standard_labor_rate", "65.00"))))
    emergency_multiplier = Decimal(str(global_settings.get("emergency_multiplier", "1.50")))

    assumptions: list[dict[str, Any]] = []
    items: list[EstimateItem] = []
    sort_order = 1

    # 1. Inspection Fee
    items.append(
        EstimateItem(
            item_type=EstimateItemType.INSPECTION,
            description="On-site diagnostic inspection fee",
            quantity=Decimal("1.00"),
            unit_price=diagnostic_fee,
            total_price=diagnostic_fee,
            sort_order=sort_order,
        )
    )
    sort_order += 1

    # 2. Labour Line
    is_emergency = diagnosis.suggested_urgency == UrgencyLevel.EMERGENCY
    effective_labor_rate = round_money(
        standard_labor_rate * emergency_multiplier if is_emergency else standard_labor_rate
    )

    hours_min = round_up_to_half_hour(diagnosis.estimated_hours_min)
    hours_max = round_up_to_half_hour(diagnosis.estimated_hours_max)

    labor_cost_min = round_money(hours_min * effective_labor_rate)
    labor_cost_max = round_money(hours_max * effective_labor_rate)

    desc_labor = (
        f"Standard labour rate ({hours_min} - {hours_max} hrs)"
        if not is_emergency
        else f"Emergency surge labour rate ({hours_min} - {hours_max} hrs, 1.5x surge)"
    )
    items.append(
        EstimateItem(
            item_type=EstimateItemType.LABOUR,
            description=desc_labor,
            quantity=hours_min,
            unit_price=effective_labor_rate,
            total_price=labor_cost_min,
            sort_order=sort_order,
        )
    )
    sort_order += 1

    # 3. Transport Fee
    transport_fee = Decimal("0.00")
    if service_prices:
        for sp in service_prices:
            if sp.get("item_type") == "transport" and sp.get("is_active", True):
                # Match branch if specified
                sp_branch = sp.get("branch_id")
                if not sp_branch or (branch_id and str(sp_branch) == str(branch_id)):
                    transport_fee = round_money(Decimal(str(sp.get("unit_price", "0.00"))))
                    break

    if transport_fee > Decimal("0.00"):
        items.append(
            EstimateItem(
                item_type=EstimateItemType.TRANSPORT,
                description="Travel and equipment mobilization fee",
                quantity=Decimal("1.00"),
                unit_price=transport_fee,
                total_price=transport_fee,
                sort_order=sort_order,
            )
        )
        sort_order += 1

    # 4. Spare Parts
    # Min parts = parts of cause #1 only
    # Max parts = parts of all causes with likelihood >= 0.25 (cap 3 distinct parts)
    min_parts_skus: list[str] = []
    if diagnosis.probable_causes:
        top_cause = diagnosis.probable_causes[0]
        min_parts_skus = [
            sku for sku in top_cause.part_skus
            if sku in active_catalog and active_catalog[sku].is_active
        ]

    max_parts_skus_set: set[str] = set()
    for cause in diagnosis.probable_causes:
        if cause.likelihood >= 0.25:
            for sku in cause.part_skus:
                if sku in active_catalog and active_catalog[sku].is_active:
                    max_parts_skus_set.add(sku)
                else:
                    assumptions.append(f"Recommended part {sku} is currently inactive or not in catalog; omitted.")

    # Distinct capped at 3
    max_parts_skus = sorted(list(max_parts_skus_set))[:3]

    parts_cost_min = Decimal("0.00")
    for sku in min_parts_skus:
        part = active_catalog[sku]
        price = round_money(part.unit_price)
        parts_cost_min += price

    parts_cost_max = Decimal("0.00")
    for sku in max_parts_skus:
        part = active_catalog[sku]
        price = round_money(part.unit_price)
        parts_cost_max += price
        items.append(
            EstimateItem(
                item_type=EstimateItemType.SPARE_PART,
                description=f"Replacement part: {part.name}",
                quantity=Decimal("1.00"),
                unit_price=price,
                total_price=price,
                sort_order=sort_order,
                sku=sku,
            )
        )
        sort_order += 1

    # Base fixed additions: inspection + transport
    fixed_subtotal = diagnostic_fee + transport_fee

    subtotal_min = round_money(fixed_subtotal + labor_cost_min + parts_cost_min)
    subtotal_max = round_money(fixed_subtotal + labor_cost_max + parts_cost_max)

    # Ensure max is at least min
    subtotal_max = max(subtotal_max, subtotal_min)

    # SST 8%
    sst_min = round_money(subtotal_min * SST_RATE)
    sst_max = round_money(subtotal_max * SST_RATE)

    total_min = subtotal_min + sst_min
    total_max = subtotal_max + sst_max

    return Estimate(
        items=items,
        subtotal_min=subtotal_min,
        subtotal_max=subtotal_max,
        sst=sst_max,  # SST corresponding to representative subtotal
        total_min=total_min,
        total_max=total_max,
        currency="MYR",
        assumptions=[str(a) for a in assumptions],
        disclaimer="AI estimate only. The final quote is confirmed on site by the technician.",
    )
