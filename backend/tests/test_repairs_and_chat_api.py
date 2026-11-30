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
    """Test customer submitting a repair order and fetching it back."""
    mock_sb = MagicMock()
    mock_sb.table.return_value = MockQueryBuilder([{"id": "REQ-TEST-001", "booking_number": "CH-123456"}])

    with patch.object(repairs, "supabase", mock_sb):
        payload = RepairSubmission(
            request_id="REQ-TEST-001",
            title="Washing Machine Leak",
            description="Spin cycle vibrating heavily and water dripping underneath",
            contact_name="Tan Kia Yu",
            contact_phone="+6012-3849102",
        )
        res = repairs.submit_repair(payload, user=mock_user)
        assert res["id"] == "REQ-TEST-001"
        assert res["booking_number"].startswith("CH-")

        fetched = repairs.get_repair_details("REQ-TEST-001", user=mock_user)
        assert fetched["repair"]["id"] == "REQ-TEST-001"
        assert fetched["cancellation"]["enabled"] is True


def test_repair_quotation_workflow(mock_user):
    """Test technician generating a quotation and client making an approval decision."""
    mock_sb = MagicMock()
    mock_sb.table.return_value = MockQueryBuilder([{"id": "QUOTE-001"}])

    with patch.object(repairs, "supabase", mock_sb):
        quote_payload = QuotationSubmission(
            request_id="QUOTE-001",
            description="Defrost sensor and inverter capacitor replacement",
            total_myr="185.00",
            checking_finished=True,
        )
        # Create quotation
        quote_res = repairs.submit_quotation("ORD-501", quote_payload, user=mock_user)
        assert quote_res["status"] == "pending"

        # Retrieve quotation
        get_res = repairs.get_quotation_state("ORD-501", user=mock_user)
        assert get_res["quotation"]["total_myr"] == 185.00

        # Customer approves quotation
        decide_payload = QuotationDecision(action="accept", reason="Approved by client")
        decide_res = repairs.decide_quotation("ORD-501", "QUOTE-001", decide_payload, user=mock_user)
        assert decide_res["status"] == "accepted"


def test_technician_profile_and_jobs(mock_user):
    """Test technician profile retrieval, status patch, and active job lookup."""
    mock_sb = MagicMock()
    mock_sb.table.return_value = MockQueryBuilder(None)

    with patch.object(technician_app, "supabase", mock_sb):
        # Profile GET
        prof_res = technician_app.get_technician_profile(user=mock_user)
        assert prof_res["profile"]["employee_code"] == "T-001"

        # Profile PATCH
        patch_payload = ProfileUpdate(bio="HVAC and Inverter certified lead tech", availability_status="busy")
        patch_res = technician_app.update_technician_profile(patch_payload, user=mock_user)
        assert patch_res["profile"]["bio"] == "HVAC and Inverter certified lead tech"
        assert patch_res["profile"]["availability_status"] == "busy"

        # Active Job GET
        job_res = technician_app.get_assigned_job("ORD-501", user=mock_user)
        assert job_res["job"]["id"] == "ORD-501"
        assert job_res["job"]["repair_requests"]["booking_number"] is not None


def test_technician_assignment_progress(mock_user):
    """Test technician moving assignment through status steps."""
    mock_sb = MagicMock()
    mock_sb.table.return_value = MockQueryBuilder(None)

    with patch.object(technician_app, "supabase", mock_sb):
        res1 = technician_app.update_job_progress("ORD-501", AssignmentProgress(status="on_the_way"), user=mock_user)
        assert res1["status"] == "on_the_way"

        res2 = technician_app.update_job_progress("ORD-501", AssignmentProgress(status="completed"), user=mock_user)
        assert res2["status"] == "completed"


def test_unified_chat_api(mock_user):
    """Test unified messaging between mobile app and superadmin dashboard."""
    mock_sb = MagicMock()
    mock_sb.table.return_value = MockQueryBuilder(None)

    with patch.object(chat, "supabase", mock_sb):
        # Fetch initial thread
        get_res = chat.get_thread_messages("order:ORD-501", user=mock_user)
        assert len(get_res["messages"]) >= 2

        # Post new message from technician
        post_payload = ChatMessageCreate(
            thread_id="order:ORD-501",
            repair_request_id="ORD-501",
            sender_id="tech-001",
            sender_role="technician",
            sender_name="Satou Kenji",
            text="Arrived at Guardhouse A. Please authorize security access.",
            message_type="text",
        )
        post_res = chat.send_chat_message(post_payload, user=mock_user)
        assert post_res["message"]["text"] == "Arrived at Guardhouse A. Please authorize security access."

        # Fetch again to verify message in thread
        verify_res = chat.get_thread_messages("order:ORD-501", user=mock_user)
        msg_texts = [m["text"] for m in verify_res["messages"]]
        assert "Arrived at Guardhouse A. Please authorize security access." in msg_texts


def test_ai_symptom_triage(mock_user):
    """Test instant AI symptom triage endpoint used by mobile app."""
    triage_payload = AITriageRequest(
        message="My LG washer doesn't drain water and gives an OE error code",
        appliance_type="Washing Machine",
    )
    res = chat.ai_chat_triage(triage_payload, user=mock_user)
    assert res["status"] == "success"
    assert "guidance" in res
    assert "urgency" in res
    assert len(res["guidance"]) > 0
