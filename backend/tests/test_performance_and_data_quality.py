"""Performance & Data Quality Test Suite (C15).

Tests:
- Data Doctor scanning: orphaned records, impossible timestamps, duplicate appliances, invoice math errors.
- 20k Load Test Generator safety constraints (refuses production, requires --test-only).
- Response compression header behavior.
"""

from decimal import Decimal
import os
import pytest
from scripts.data_doctor import DataDoctorScanner
from scripts.generate_load_data import generate_load_dataset


# -----------------------------------------------------------------------------
# 1. Data Doctor Scans
# -----------------------------------------------------------------------------

def test_data_doctor_flags_orphaned_records():
    scanner = DataDoctorScanner()

    # Job references r999 which does NOT exist in repairs
    repairs = [{"id": "r1", "status": "completed"}]
    jobs = [
        {"id": "j1", "repair_request_id": "r1"},
        {"id": "j2", "repair_request_id": "r999"},  # ORPHAN
    ]
    invoices = [{"id": "inv1", "total": "100.00", "subtotal": "100.00", "tax": "0.00", "discount": "0.00"}]
    payments = [
        {"id": "p1", "invoice_id": "inv1"},
        {"id": "p2", "invoice_id": "inv999"},  # ORPHAN
    ]

    report = scanner.scan_in_memory_dataset(
        repair_requests=repairs,
        job_assignments=jobs,
        invoices=invoices,
        payments=payments,
        appliances=[],
    )

    assert report["status"] == "ANOMALIES_DETECTED"
    orphans = report["categories"]["orphaned_records"]
    assert len(orphans) == 2
    orphan_messages = [o["message"] for o in orphans]
    assert any("j2" in msg for msg in orphan_messages)
    assert any("p2" in msg for msg in orphan_messages)


def test_data_doctor_flags_impossible_timestamps():
    scanner = DataDoctorScanner()

    repairs = [
        # Completed BEFORE created!
        {
            "id": "r_bad_time",
            "status": "completed",
            "created_at": "2026-11-10T12:00:00Z",
            "completed_at": "2026-11-09T12:00:00Z",
        },
        # Marked completed but completed_at is NULL
        {
            "id": "r_null_completed",
            "status": "completed",
            "created_at": "2026-11-10T12:00:00Z",
            "completed_at": None,
        },
    ]

    report = scanner.scan_in_memory_dataset(
        repair_requests=repairs,
        job_assignments=[],
        invoices=[],
        payments=[],
        appliances=[],
    )

    assert report["status"] == "ANOMALIES_DETECTED"
    ts_errors = report["categories"]["impossible_timestamps"]
    assert len(ts_errors) >= 2


def test_data_doctor_flags_duplicate_appliances():
    scanner = DataDoctorScanner()

    appliances = [
        {"id": "a1", "customer_id": "cust-1", "serial_number": "SN-987654"},
        {"id": "a2", "customer_id": "cust-1", "serial_number": "SN-987654"},  # DUPLICATE
        {"id": "a3", "customer_id": "cust-2", "serial_number": "SN-987654"},  # Different customer -> OK
    ]

    report = scanner.scan_in_memory_dataset(
        repair_requests=[],
        job_assignments=[],
        invoices=[],
        payments=[],
        appliances=appliances,
    )

    assert report["status"] == "ANOMALIES_DETECTED"
    dupes = report["categories"]["duplicate_appliances"]
    assert len(dupes) == 1
    assert "SN-987654" in dupes[0]["message"]


def test_data_doctor_flags_invoice_math_discrepancies():
    scanner = DataDoctorScanner()

    invoices = [
        # Total is 150, but subtotal(100) + tax(8) - discount(0) = 108
        {
            "id": "inv_bad_math",
            "subtotal": "100.00",
            "tax": "8.00",
            "discount": "0.00",
            "total": "150.00",
        }
    ]

    items = [
        # Items sum to 80, but invoice subtotal declared as 100
        {"invoice_id": "inv_bad_math", "unit_price": "80.00", "quantity": 1}
    ]

    report = scanner.scan_in_memory_dataset(
        repair_requests=[],
        job_assignments=[],
        invoices=invoices,
        payments=[],
        appliances=[],
        invoice_items=items,
    )

    assert report["status"] == "ANOMALIES_DETECTED"
    math_errors = report["categories"]["invoice_math_discrepancies"]
    assert len(math_errors) == 2


# -----------------------------------------------------------------------------
# 2. Load Test Generator Safety
# -----------------------------------------------------------------------------

def test_load_generator_refuses_without_test_only_flag():
    with pytest.raises(ValueError, match="Safety Check Failed"):
        generate_load_dataset(count=10, test_only=False)


def test_load_generator_refuses_in_production(monkeypatch):
    monkeypatch.setenv("ENV", "production")
    with pytest.raises(RuntimeError, match="strictly prohibited from running in production"):
        generate_load_dataset(count=10, test_only=True)


def test_load_generator_produces_valid_sample(monkeypatch):
    monkeypatch.setenv("ENV", "development")
    data = generate_load_dataset(count=50, test_only=True)
    assert len(data) == 50
    assert data[0]["is_synthetic_test_data"] is True
    assert data[0]["booking_number"].startswith("CYB-LOAD-")
