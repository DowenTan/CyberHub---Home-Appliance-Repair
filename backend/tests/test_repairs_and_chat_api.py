"""Unit and integration tests for Repairs, Technician App, and Unified Chat endpoints."""

import sys
from pathlib import Path
from unittest.mock import MagicMock, patch
import pytest

backend_dir = str(Path(__file__).resolve().parent.parent)
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from core.security import AuthenticatedUser
from routers import repairs, technician_app, chat
from routers.repairs import RepairSubmission, QuotationSubmission, QuotationDecision
from routers.technician_app import ProfileUpdate, AssignmentResponse, AssignmentProgress
from routers.chat import ChatMessageCreate, AITriageRequest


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


@pytest.fixture
def mock_user():
    return AuthenticatedUser(
        id="usr-super-admin-1",
        email="superadmin@cyberhub.my",
        roles=["super_admin"],
        branch_ids=["*"],
        aal="aal2",
    )


def test_submit_and_fetch_repair_order(mock_user):
    from uuid import uuid4

    request_id, appliance_id, address_id = (str(uuid4()) for _ in range(3))
    saved = {"id": request_id, "booking_number": "CH-123456"}
    with patch.object(repairs, "SyncPostgrestClient") as client, patch.object(repairs, "supabase") as db:
        customer = client.return_value.__enter__.return_value
        customer.rpc.return_value.execute.return_value.data = request_id
        db.table.return_value = MockQueryBuilder([saved])
        payload = RepairSubmission(request_id=request_id, appliance_id=appliance_id, address_id=address_id,
                                   title="Washing machine leak", description="Water drips during the spin cycle.",
                                   contact_name="Test contact", contact_phone="0123456789")
        assert repairs.submit_repair(payload, authorization="Bearer test-token", user=mock_user) == saved
        assert client.call_args.kwargs["headers"]["Authorization"] == "Bearer test-token"
        assert customer.rpc.call_args.args[0] == "submit_mobile_repair_from_address"
        assert customer.rpc.call_args.args[1]["p_address_id"] == address_id


def test_repair_quotation_workflow(mock_user):
    from uuid import uuid4

    request_id, repair_id, assignment_id = (str(uuid4()) for _ in range(3))
    with patch.object(repairs, "supabase") as db:
        payload = QuotationSubmission(request_id=request_id, assignment_id=assignment_id,
                                      description="Replace defrost sensor", total_myr="185.00", checking_finished=True)
        db.rpc.return_value.execute.return_value.data = {"id": request_id, "status": "pending"}
        assert repairs.submit_quotation(repair_id, payload, user=mock_user)["status"] == "pending"
        params = db.rpc.call_args.args[1]
        assert params["p_actor"] == mock_user.id
        assert params["p_repair"] == repair_id
        assert params["p_data"]["assignment_id"] == assignment_id
        db.rpc.return_value.execute.return_value.data = {"id": request_id, "status": "accepted"}
        assert repairs.decide_quotation(repair_id, request_id, QuotationDecision(action="accept"), user=mock_user)["status"] == "accepted"
        assert db.rpc.call_args.args[1]["p_action"] == "accept_quote"


def test_technician_profile_and_jobs(mock_user):
    profile = {"user_id": mock_user.id, "employee_code": "TEST", "bio": "HVAC", "availability_status": "busy"}
    with patch.object(technician_app, "supabase") as db:
        db.table.return_value = MockQueryBuilder([profile])
        assert technician_app.get_technician_profile(user=mock_user)["profile"] == profile
        result = technician_app.update_technician_profile(ProfileUpdate(bio="HVAC", availability_status="busy"), user=mock_user)
        assert result["profile"]["employee_code"] == "TEST"
        db.table.return_value = MagicMock()
        query = db.table.return_value.select.return_value.eq.return_value.eq.return_value
        query.in_.return_value.order.return_value.limit.return_value.execute.return_value.data = [{
            "id": "assignment", "assignment_status": "offered", "repair_requests": {"id": "repair", "status": "offered", "addresses": {"phone": "private"}}
        }]
        job = technician_app.get_assigned_job("repair", user=mock_user)["job"]
        assert job["id"] == "assignment"
        assert job["repair_requests"]["addresses"] is None


def test_technician_assignment_progress(mock_user):
    with patch.object(technician_app, "supabase") as db:
        db.table.return_value = MockQueryBuilder([{"repair_request_id": "repair"}])
        db.rpc.return_value.execute.return_value.data = {"id": "assignment", "status": "on_the_way"}
        result = technician_app.update_job_progress("assignment", AssignmentProgress(status="on_the_way"), user=mock_user)
        assert result["id"] == "assignment"
        db.rpc.assert_called_once_with("mobile_repair_action", {"p_actor": mock_user.id, "p_repair": "repair",
                                      "p_action": "on_the_way", "p_data": {"assignment_id": "assignment"}})


def test_messages_use_authenticated_sender_and_shared_database(mock_user):
    db = MagicMock()
    table = db.table.return_value
    tech_id = "c71df408-ab1d-4a26-a877-11de8fd89d11"
    tech = AuthenticatedUser(id=tech_id, roles=["technician"])
    table.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = [
        {"employee_code": "T-002"}
    ]
    row = {"id": "f914b328-e7d1-40a5-9d35-828eaac14842", "thread_id": "tech:T-002",
           "sender_id": tech_id, "sender_role": "technician", "text": "On site"}
    table.insert.return_value.execute.return_value.data = [row]
    with patch.object(chat, "supabase", db):
        result = chat.send_chat_message(ChatMessageCreate(thread_id=f"tech:{tech_id}",
            sender_id="dispatch", sender_role="super_admin", sender_name="Technician", text="On site"), user=tech)
        assert result["message"] == row
        inserted = table.insert.call_args.args[0]
        assert inserted["sender_id"] == tech_id
        assert inserted["sender_role"] == "technician"
        assert inserted["thread_id"] == "tech:T-002"
        assert "id" not in inserted
        query = table.select.return_value.eq.return_value
        query.order.return_value.order.return_value.limit.return_value.execute.return_value.data = [row]
        second_admin = AuthenticatedUser(id="admin-b", roles=["super_admin"])
        for admin in (mock_user, second_admin):
            assert chat.get_thread_messages("tech:T-002", user=admin)["messages"] == [row]
        db.table.assert_called_with("chat_messages")


def test_ai_symptom_triage(mock_user):
    """Test instant AI symptom triage endpoint used by mobile app."""
    triage_payload = AITriageRequest(
        message="My LG washer doesn't drain water and gives an OE error code",
        appliance_type="Washing Machine",
    )
    from fastapi import HTTPException

    with patch.object(chat, "get_llm", return_value=None):
        with pytest.raises(HTTPException) as missing:
            chat.ai_chat_triage(triage_payload, user=mock_user)
        assert missing.value.status_code == 503
    with patch.object(chat, "get_llm") as model:
        model.return_value.invoke.return_value.content = "What error code does the display show?"
        res = chat.ai_chat_triage(triage_payload, user=mock_user)
        assert res["guidance"] == "What error code does the display show?"
        assert triage_payload.message in model.return_value.invoke.call_args.args[0][1][1]


def test_customer_cannot_read_another_support_thread_or_inbox():
    from fastapi import HTTPException

    customer = AuthenticatedUser(id="144a0a20-63f0-4f7e-b3fd-e90a717bd01f", roles=["customer"])
    with patch.object(chat, "supabase") as db:
        for thread in ("client:7f14a5b5-3c5d-4967-8b39-ecef6eca835a", "order:ORD-501"):
            with pytest.raises(HTTPException) as denied:
                chat.get_thread_messages(thread, user=customer)
            assert denied.value.status_code == 403
        with pytest.raises(HTTPException) as denied:
            chat.list_active_threads(user=customer)
        assert denied.value.status_code == 403
        db.table.assert_not_called()


def test_chat_does_not_acknowledge_failed_write(mock_user):
    from fastapi import HTTPException

    with patch.object(chat, "supabase") as db:
        db.table.return_value.insert.return_value.execute.side_effect = RuntimeError("unavailable")
        with pytest.raises(HTTPException) as failed:
            chat.send_chat_message(ChatMessageCreate(thread_id="tech:T-002", sender_name="Dispatch",
                sender_role="super_admin", text="Hello"), user=mock_user)
        assert failed.value.status_code == 503

