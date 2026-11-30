"""Malaysian Tax (SST 8%) & Precision Financial Calculations (C14).

All monetary computations use Python's Decimal with ROUND_HALF_UP.
Floating-point arithmetic for currency is strictly prohibited.
"""

from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Tuple

TWOPLACES = Decimal("0.01")
SST_RATE_DEFAULT = Decimal("0.08")  # Malaysian Sales and Service Tax 8%


def round_cents(val: Decimal) -> Decimal:
    """Rounds a Decimal value to standard 2 decimal places using ROUND_HALF_UP."""
    return val.quantize(TWOPLACES, rounding=ROUND_HALF_UP)


def calculate_invoice_amounts(
    items: List[Dict[str, Any]],
    discount_amount: Decimal = Decimal("0.00"),
    sst_rate: Decimal = SST_RATE_DEFAULT,
) -> Dict[str, Decimal]:
    """Calculates subtotal, SST (8%), discount, and final total server-side.

    Args:
        items: List of line items, each with 'unit_price' and 'quantity'.
        discount_amount: Discount to apply against subtotal.
        sst_rate: Tax rate (defaults to 8% Malaysian SST).

    Returns:
        Dict with keys: 'subtotal', 'tax', 'discount', 'total'.

    Raises:
        ValueError if quantities or prices are negative, or discount exceeds subtotal.
    """
    subtotal = Decimal("0.00")

    for item in items:
        unit_price = Decimal(str(item.get("unit_price", 0)))
        qty = Decimal(str(item.get("quantity", 1)))

        if unit_price < Decimal("0.00"):
            raise ValueError(f"Line item unit price cannot be negative: {unit_price}")
        if qty <= Decimal("0.00"):
            raise ValueError(f"Line item quantity must be positive: {qty}")

        line_total = round_cents(unit_price * qty)
        subtotal += line_total

    discount = round_cents(Decimal(str(discount_amount)))
    if discount < Decimal("0.00"):
        raise ValueError(f"Discount cannot be negative: {discount}")
    if discount > subtotal:
        raise ValueError(f"Discount ({discount}) cannot exceed subtotal ({subtotal})")

    # SST 8% computed on taxable subtotal
    tax = round_cents(subtotal * sst_rate)

    # Final Total = subtotal + tax - discount
    total = round_cents(subtotal + tax - discount)

    # Invariant assertion (matches database check constraint)
    assert total == (subtotal + tax - discount), "Math invariant total = subtotal + tax - discount failed"

    return {
        "subtotal": subtotal,
        "tax": tax,
        "discount": discount,
        "total": total,
    }
