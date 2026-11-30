"""Unit tests for typed backend API endpoints added in C2 migration."""

import sys
from pathlib import Path
from unittest.mock import MagicMock, patch
import pytest

backend_dir = str(Path(__file__).resolve().parent.parent)
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from models.orders import OrderCreate, OrderUpdate
from models.technicians import TechnicianCreate, TechnicianUpdate
from models.pricing import SparePartUpdate, SparePartCreate
from routers import smart_orders, technicians, price_settings, dispatch


class MockQueryBuilder:
    def __init__(self, data=None):
        self._data = data if data is not None else []

    def select(self, *args, **kwargs):
        return self

    def insert(self, *args, **kwargs):
        return self

    def update(self, *args, **kwargs):
        return self

    def delete(self, *args, **kwargs):
        return self

    def eq(self, *args, **kwargs):
        return self

    def ilike(self, *args, **kwargs):
        return self

    def or_(self, *args, **kwargs):
        return self

    def order(self, *args, **kwargs):
        return self

    def limit(self, *args, **kwargs):
        return self

    def maybe_single(self, *args, **kwargs):
        return self

    def execute(self):
        res = MagicMock()
        res.data = self._data
        return res


def test_create_order_endpoint():
    mock_sb = MagicMock()
    mock_sb.table.return_value = MockQueryBuilder([{"id": "uuid-1", "booking_number": "CH-123456"}])

    mock_sb.rpc.return_value = MockQueryBuilder({"id": "uuid-1", "booking_number": "CH-101"})
    with patch.object(smart_orders, "supabase", mock_sb):
        payload = OrderCreate(
            booking_number="ORD-101",
            customer="Walk-in Customer",
            appliance="Bosch Washing Machine",
            issue="Not draining",
            urgency="HIGH",
            status="PENDING",
        )
        res = smart_orders.create_order(payload)
        assert res["message"] == "Order created successfully"
        assert "data" in res


def test_update_and_delete_order_endpoint():
    mock_sb = MagicMock()
    mock_sb.table.return_value = MockQueryBuilder([{"id": "uuid-1", "booking_number": "CH-101", "status": "scheduled"}])
    mock_sb.rpc.return_value = MockQueryBuilder({"id": "uuid-1", "status": "scheduled"})

    with patch.object(smart_orders, "supabase", mock_sb):
        update_res = smart_orders.update_order("ORD-101", OrderUpdate(status="DISPATCHED"))
        assert update_res["message"] == "Order ORD-101 updated"

        del_res = smart_orders.delete_order("ORD-101")
        assert del_res["message"] == "Order ORD-101 deleted"


def test_create_and_update_technician_endpoint():
    mock_sb = MagicMock()
    mock_sb.table.return_value = MockQueryBuilder([{"id": 109, "user_id": "test-user-id", "employee_code": "T-109", "full_name": "Chong Wei Ming"}])

    with patch.object(technicians, "supabase", mock_sb):
        create_payload = TechnicianCreate(
            code="T-109",
            name="Chong Wei Ming",
            specialty="HVAC Specialist",
            zone="Cheras",
            phoneNumber="+60 12-345 6789",
            status="AVAILABLE",
        )
        create_res = technicians.create_technician(create_payload)
        assert create_res["message"] == "Technician created successfully"

        update_payload = TechnicianUpdate(status="ON_JOB")
        update_res = technicians.update_technician("T-109", update_payload)
        assert update_res["message"] == "Technician T-109 updated"

        del_res = technicians.delete_technician("T-109")
        assert del_res["message"] == "Technician T-109 removed"
        mock_sb.rpc.assert_called_with("delete_dashboard_technician", {"p_id": 109})
        mock_sb.auth.admin.delete_user.assert_not_called()


def test_pricing_parts_patch_and_delete_endpoint():
    mock_sb = MagicMock()
    mock_sb.table.return_value = MockQueryBuilder([{"sku": "PRT-045", "supplier_cost": 50.0, "markup_percentage": 40.0}])

    with patch.object(price_settings, "supabase", mock_sb):
        patch_payload = SparePartUpdate(markup_percentage=45.0)
        patch_res = price_settings.update_spare_part("PRT-045", patch_payload)
        assert "Part PRT-045 updated" in patch_res["message"]

        del_res = price_settings.delete_spare_part("PRT-045")
        assert "Part PRT-045 deleted" in del_res["message"]


def test_dispatch_assign_endpoint():
    mock_sb = MagicMock()
    mock_sb.table.return_value = MockQueryBuilder([{"employee_code": "T-102", "user_id": "tech-uuid"}])
    mock_sb.rpc.return_value.execute.return_value.data = {"assignment_id": "assignment-uuid"}
    with patch.object(dispatch, "supabase", mock_sb), patch.object(
        dispatch.dispatch_engine, "get_repair_request", return_value={"id": "order-uuid"}
    ):
        req = dispatch.AssignRequest(order_id="ORD-101", tech_code="T-102")
        res = dispatch.assign_technician(req)
        mock_sb.rpc.assert_called_once_with("dashboard_dispatch_offer", {
            "p_repair": "order-uuid", "p_technician": "tech-uuid", "p_replace": True,
        })
        assert res["assignment"]["assignment_id"] == "assignment-uuid"
        assert res["status"] == "ok"
        assert res["tech_code"] == "T-102"
