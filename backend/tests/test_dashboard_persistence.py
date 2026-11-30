import asyncio
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException
from models.auth import CustomerCreateRequest
from models.orders import OrderCreate
from routers import auth, price_settings, smart_orders
from models.pricing import GlobalPrices
from core.dashboard_accounts import save_account_edits
from core.security import AuthenticatedUser


def test_guest_order_passes_form_fields_to_one_transaction():
    payload = OrderCreate(customer="Guest", appliance="Bosch", location="Ipoh", issue="Leaks", urgency="URGENT", aiEstimate=0)
    db = MagicMock()
    db.rpc.return_value.execute.return_value.data = {"id": "test", "booking_number": "CH-101"}
    with patch.object(smart_orders, "supabase", db):
        smart_orders.create_order(payload)
    _, args = db.rpc.call_args.args
    assert args["p_details"]["customer"] == "Guest"
    assert args["p_details"]["location"] == "Ipoh"
    assert args["p_details"]["aiEstimate"] == 0
    assert not args["p_core"].get("customer_id")
    db.table.assert_not_called()


def test_duplicate_customer_never_updates_existing_identity():
    admin = MagicMock()
    admin.create_user.side_effect = RuntimeError("already registered")
    with patch.object(auth, "get_auth_admin", return_value=admin), patch.object(auth, "supabase") as db:
        with pytest.raises(HTTPException):
            asyncio.run(auth.create_customer(CustomerCreateRequest(full_name="Existing", email="existing@example.com")))
        admin.update_user_by_id.assert_not_called()
        db.table.assert_not_called()


def test_global_price_update_requires_a_saved_row():
    db = MagicMock()
    db.table.return_value.update.return_value.eq.return_value.execute.return_value = SimpleNamespace(data=[])
    with patch.object(price_settings, "supabase", db), pytest.raises(HTTPException):
        asyncio.run(price_settings.update_global_prices(GlobalPrices(diagnostic_fee=30, standard_labor_rate=60, emergency_multiplier=2)))


def test_technician_without_assignments_sees_no_orders():
    db = MagicMock()
    db.table.return_value.select.return_value.eq.return_value.in_.return_value.execute.return_value.data = []
    user = AuthenticatedUser(id="technician-user", roles=["technician"])
    with patch.object(smart_orders, "supabase", db):
        assert asyncio.run(smart_orders.list_orders(user)) == []
    db.table.return_value.select.return_value.eq.assert_called_once_with("technician_id", user.id)
    db.table.return_value.select.return_value.order.assert_not_called()


def test_rejected_credentials_restore_customer_fields():
    db = MagicMock()
    table = db.table.return_value
    write, rollback = MagicMock(), MagicMock()
    table.update.side_effect = [write, rollback]
    before = {"id": "customer-id", "user_id": "auth-id", "name": "Before"}
    write.eq.return_value.eq.return_value.execute.return_value.data = [{**before, "name": "After"}]
    rollback.eq.return_value.eq.return_value.execute.return_value.data = [before]
    auth_admin = MagicMock()
    rejection = RuntimeError("weak password")
    rejection.status = 422
    auth_admin.update_user_by_id.side_effect = rejection
    with pytest.raises(HTTPException) as raised:
        save_account_edits(db, "customers", before, {"name": "After"}, auth_admin, {"password": "short"})
    assert raised.value.status_code == 422
    assert [call.args[0] for call in table.update.call_args_list] == [{"name": "After"}, {"name": "Before"}]
