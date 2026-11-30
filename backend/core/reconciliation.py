"""Payment Gateway Daily Reconciliation Engine (C14).

Compares external settlement batches against internal payment records to
detect discrepancies, missing transactions, unrecorded fees, or amount mismatches.
"""

from decimal import Decimal
import logging
from typing import Any, Dict, List, Optional

logger = logging.getLogger("cyberhub.reconciliation")


def reconcile_settlement_batch(
    gateway_records: List[Dict[str, Any]],
    system_payments: List[Dict[str, Any]],
    batch_date: str,
) -> Dict[str, Any]:
    """Reconciles gateway settlement feed with internal payments.

    Args:
        gateway_records: List of records from gateway report (id, amount, status).
        system_payments: List of records from internal public.payments.
        batch_date: Date string (YYYY-MM-DD) of the settlement window.

    Returns:
        Structured reconciliation report with discrepancies and status alert.
    """
    system_by_id = {}
    for p in system_payments:
        # Index by gateway_event_id or id
        key = str(p.get("gateway_event_id") or p.get("id"))
        system_by_id[key] = p

    total_gw_amt = Decimal("0.00")
    total_sys_amt = Decimal("0.00")
    matched_count = 0
    mismatch_count = 0
    discrepancies: List[Dict[str, Any]] = []

    seen_sys_keys = set()

    for gw in gateway_records:
        gw_id = str(gw.get("gateway_event_id") or gw.get("id"))
        gw_amount = Decimal(str(gw.get("amount", 0)))
        gw_status = gw.get("status", "successful")
        total_gw_amt += gw_amount

        matched_sys = system_by_id.get(gw_id)

        if not matched_sys:
            mismatch_count += 1
            discrepancies.append({
                "type": "unrecorded_in_system",
                "gateway_event_id": gw_id,
                "gateway_amount": str(gw_amount),
                "severity": "CRITICAL",
                "detail": "Transaction settled in gateway but has no matching record in internal database.",
            })
            continue

        seen_sys_keys.add(gw_id)
        sys_amount = Decimal(str(matched_sys.get("amount", 0)))
        sys_status = matched_sys.get("status", "pending")
        total_sys_amt += sys_amount

        # Check amount match
        if gw_amount != sys_amount:
            mismatch_count += 1
            discrepancies.append({
                "type": "amount_mismatch",
                "gateway_event_id": gw_id,
                "gateway_amount": str(gw_amount),
                "system_amount": str(sys_amount),
                "variance": str(gw_amount - sys_amount),
                "severity": "CRITICAL",
                "detail": f"Amount difference detected: Gateway settled {gw_amount}, system has {sys_amount}.",
            })
        elif gw_status != sys_status and sys_status != "refunded":
            mismatch_count += 1
            discrepancies.append({
                "type": "status_mismatch",
                "gateway_event_id": gw_id,
                "gateway_status": gw_status,
                "system_status": sys_status,
                "severity": "WARNING",
                "detail": f"Status mismatch: Gateway is {gw_status}, system is {sys_status}.",
            })
        else:
            matched_count += 1

    # Check for system payments marked successful that didn't appear in gateway feed
    for sys_key, p in system_payments.items() if isinstance(system_payments, dict) else [(str(p.get("gateway_event_id") or p.get("id")), p) for p in system_payments]:
        if p.get("status") == "successful" and sys_key not in seen_sys_keys:
            mismatch_count += 1
            discrepancies.append({
                "type": "missing_from_gateway",
                "payment_id": str(p.get("id")),
                "system_amount": str(p.get("amount", 0)),
                "severity": "HIGH",
                "detail": "Payment recorded as successful internally but missing from gateway settlement feed.",
            })

    alert_level = "OK"
    if mismatch_count > 0:
        alert_level = "CRITICAL" if any(d.get("severity") == "CRITICAL" for d in discrepancies) else "WARNING"

    report = {
        "batch_date": batch_date,
        "alert_level": alert_level,
        "matched_count": matched_count,
        "mismatch_count": mismatch_count,
        "total_gateway_amount": str(total_gw_amt),
        "total_system_amount": str(total_sys_amt),
        "discrepancies": discrepancies,
    }

    if alert_level != "OK":
        logger.warning("Reconciliation discrepancies found for %s: %d mismatches", batch_date, mismatch_count)

    return report
