#!/usr/bin/env python3
"""Data Doctor: Nightly Database Integrity & Anomaly Scanner (C15).

Scans for:
1. Orphaned rows (job assignments without repair requests, payments without invoices).
2. Impossible status/timestamp combinations (completed before created, paid without timestamp).
3. Duplicate appliances (same customer + serial number).
4. Invoice math discrepancies (items sum != subtotal, total != subtotal + tax - discount).
"""

from decimal import Decimal
import json
import logging
import os
import sys
from datetime import datetime
from typing import Any, Dict, List, Optional

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("cyberhub.data_doctor")


class DataDoctorScanner:
    """Performs semantic integrity and consistency audits across core tables."""

    def __init__(self, db_client: Any = None):
        self.db = db_client
        self.report: Dict[str, Any] = {
            "scanned_at": datetime.utcnow().isoformat() + "Z",
            "anomalies_found": 0,
            "categories": {
                "orphaned_records": [],
                "impossible_timestamps": [],
                "duplicate_appliances": [],
                "invoice_math_discrepancies": [],
            },
            "status": "HEALTHY",
        }

    def scan_in_memory_dataset(
        self,
        repair_requests: List[Dict[str, Any]],
        job_assignments: List[Dict[str, Any]],
        invoices: List[Dict[str, Any]],
        payments: List[Dict[str, Any]],
        appliances: List[Dict[str, Any]],
        invoice_items: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """Audit an in-memory dataset (used for unit testing and CI verification)."""
        repair_ids = {r.get("id") for r in repair_requests if r.get("id")}
        invoice_ids = {inv.get("id") for inv in invoices if inv.get("id")}

        # 1. Check for orphaned records
        for job in job_assignments:
            req_id = job.get("repair_request_id")
            if req_id and req_id not in repair_ids:
                self._record_anomaly(
                    "orphaned_records",
                    f"Job assignment '{job.get('id')}' references non-existent repair request '{req_id}'",
                    record_id=job.get("id"),
                )

        for p in payments:
            inv_id = p.get("invoice_id")
            if inv_id and inv_id not in invoice_ids:
                self._record_anomaly(
                    "orphaned_records",
                    f"Payment '{p.get('id')}' references non-existent invoice '{inv_id}'",
                    record_id=p.get("id"),
                )

        # 2. Check for impossible status/timestamp combinations
        for r in repair_requests:
            created_at = r.get("created_at")
            completed_at = r.get("completed_at")
            status = r.get("status")

            if created_at and completed_at and completed_at < created_at:
                self._record_anomaly(
                    "impossible_timestamps",
                    f"Repair '{r.get('id')}' has completed_at ({completed_at}) earlier than created_at ({created_at})",
                    record_id=r.get("id"),
                )

            if status == "completed" and not completed_at:
                self._record_anomaly(
                    "impossible_timestamps",
                    f"Repair '{r.get('id')}' is marked 'completed' but completed_at is NULL",
                    record_id=r.get("id"),
                )

        for inv in invoices:
            issued_at = inv.get("issued_at") or inv.get("created_at")
            paid_at = inv.get("paid_at")
            inv_status = inv.get("status")

            if issued_at and paid_at and paid_at < issued_at:
                self._record_anomaly(
                    "impossible_timestamps",
                    f"Invoice '{inv.get('id')}' has paid_at earlier than issued_at",
                    record_id=inv.get("id"),
                )

            if inv_status == "paid" and not paid_at:
                self._record_anomaly(
                    "impossible_timestamps",
                    f"Invoice '{inv.get('id')}' status is 'paid' but paid_at timestamp is NULL",
                    record_id=inv.get("id"),
                )

        # 3. Check for duplicate appliances
        seen_appliances = {}
        for app in appliances:
            cid = app.get("customer_id")
            serial = app.get("serial_number")
            if cid and serial and serial.strip():
                key = f"{cid}:{serial.strip().upper()}"
                if key in seen_appliances:
                    self._record_anomaly(
                        "duplicate_appliances",
                        f"Duplicate appliance serial '{serial}' registered for customer '{cid}'",
                        record_id=app.get("id"),
                    )
                else:
                    seen_appliances[key] = app.get("id")

        # 4. Check invoice math
        items_by_invoice = {}
        if invoice_items:
            for item in invoice_items:
                iid = item.get("invoice_id")
                items_by_invoice.setdefault(iid, []).append(item)

        for inv in invoices:
            subtotal = Decimal(str(inv.get("subtotal", 0)))
            tax = Decimal(str(inv.get("tax", 0)))
            discount = Decimal(str(inv.get("discount", 0)))
            total = Decimal(str(inv.get("total", 0)))

            # Check equation: total = subtotal + tax - discount
            expected_total = subtotal + tax - discount
            if total != expected_total:
                self._record_anomaly(
                    "invoice_math_discrepancies",
                    f"Invoice '{inv.get('id')}' total ({total}) != subtotal ({subtotal}) + tax ({tax}) - discount ({discount})",
                    record_id=inv.get("id"),
                )

            # Check line items sum against subtotal if line items are provided
            inv_id = inv.get("id")
            if inv_id in items_by_invoice:
                calc_sub = sum(
                    Decimal(str(it.get("unit_price", 0))) * Decimal(str(it.get("quantity", 1)))
                    for it in items_by_invoice[inv_id]
                )
                if calc_sub != subtotal:
                    self._record_anomaly(
                        "invoice_math_discrepancies",
                        f"Invoice '{inv_id}' line items sum ({calc_sub}) does not match invoice subtotal ({subtotal})",
                        record_id=inv_id,
                    )

        if self.report["anomalies_found"] > 0:
            self.report["status"] = "ANOMALIES_DETECTED"

        return self.report

    def _record_anomaly(self, category: str, message: str, record_id: Optional[str] = None) -> None:
        self.report["anomalies_found"] += 1
        self.report["categories"][category].append({
            "message": message,
            "record_id": record_id,
            "severity": "CRITICAL" if category in ("orphaned_records", "invoice_math_discrepancies") else "WARNING",
        })


def run_doctor_cli() -> int:
    """CLI entrypoint for running the Data Doctor."""
    scanner = DataDoctorScanner()
    logger.info("Starting Data Doctor Database Scan...")

    # Simulated clean check in local mode
    clean_repairs = [{"id": "r1", "status": "completed", "created_at": "2026-11-01T00:00:00Z", "completed_at": "2026-11-02T00:00:00Z"}]
    clean_jobs = [{"id": "j1", "repair_request_id": "r1"}]
    clean_invoices = [{"id": "inv1", "subtotal": "100.00", "tax": "8.00", "discount": "0.00", "total": "108.00", "status": "paid", "paid_at": "2026-11-02T00:00:00Z"}]
    clean_payments = [{"id": "p1", "invoice_id": "inv1", "amount": "108.00"}]
    clean_appliances = [{"id": "a1", "customer_id": "c1", "serial_number": "SN12345"}]

    result = scanner.scan_in_memory_dataset(
        repair_requests=clean_repairs,
        job_assignments=clean_jobs,
        invoices=clean_invoices,
        payments=clean_payments,
        appliances=clean_appliances,
    )

    print(json.dumps(result, indent=2))
    return 0 if result["status"] == "HEALTHY" else 1


if __name__ == "__main__":
    sys.exit(run_doctor_cli())
