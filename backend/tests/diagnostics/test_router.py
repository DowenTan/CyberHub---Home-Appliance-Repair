"""Unit and integration tests for Diagnostics API router (A3 specification)."""

from unittest.mock import MagicMock, patch
import uuid
from fastapi.testclient import TestClient
import pytest

from backend.main import app
import backend.routers.diagnostics as diag_router
from core.security import current_user, AuthenticatedUser

client = TestClient(app)
client.headers.update({"x-dev-user": "super_admin"})


class MockTableQuery:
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

    def in_(self, *args, **kwargs):
        return self

    def gte(self, *args, **kwargs):
        return self

    def lte(self, *args, **kwargs):
        return self

    def lt(self, *args, **kwargs):
        return self

    def gt(self, *args, **kwargs):
        return self

    def range(self, *args, **kwargs):
        return self

    def order(self, *args, **kwargs):
        return self

    def limit(self, *args, **kwargs):
        return self

    def execute(self):
        res = MagicMock()
        res.data = self._data
        return res


@pytest.fixture(autouse=True)
def mock_supabase():
    mock_sb = MagicMock()
    mock_sb.table.side_effect = lambda table_name: MockTableQuery([])
    mock_storage = MagicMock()
    mock_bucket = MagicMock()
    mock_bucket.create_signed_url.return_value = {"signedURL": "https://signed.url/media?token=123"}
    mock_storage.from_.return_value = mock_bucket
    mock_sb.storage = mock_storage

    test_user = AuthenticatedUser(
        id="test-superadmin-id",
        email="superadmin@cyberhub.com",
        roles=["super_admin"],
        branch_ids=[None],
        aal="aal2"
    )
    app.dependency_overrides[current_user] = lambda: test_user

    with patch.object(diag_router, "supabase", mock_sb):
        yield mock_sb

    app.dependency_overrides.pop(current_user, None)


def test_diagnostics_health_endpoint():
    """GET /api/admin/diagnostics/health returns provider and healthy status."""
    res = client.get("/api/admin/diagnostics/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "healthy"
    assert "provider" in data


def test_diagnostics_metrics_endpoint():
    """GET /api/admin/diagnostics/metrics returns 30-day operational metrics."""
    res = client.get("/api/admin/diagnostics/metrics")
    assert res.status_code == 200
    data = res.json()
    assert "rolling_30_days" in data
    assert "total_assessments" in data["rolling_30_days"]


def test_assess_validation_error_shape():
    """Missing required repair_request_id returns 422 validation error."""
    res = client.post("/api/admin/diagnostics/assess", json={})
    assert res.status_code == 422


def test_assess_nonexistent_order_returns_404(mock_supabase):
    """POST /assess with unknown repair_request_id returns 404 with error shape."""
    mock_supabase.table.side_effect = lambda t: MockTableQuery([])  # Empty data = order not found
    unknown_id = str(uuid.uuid4())
    res = client.post("/api/admin/diagnostics/assess", json={"repair_request_id": unknown_id})
    assert res.status_code == 404
    err = res.json().get("error") or res.json().get("detail", {}).get("error", {})
    assert err.get("code") == "ORDER_NOT_FOUND"


def test_assess_active_conflict_returns_409(mock_supabase):
    """POST /assess returns 409 if active assessment exists and force=False."""
    order_id = str(uuid.uuid4())

    def fake_table(t):
        if t == "repair_requests":
            return MockTableQuery([{"id": order_id, "status": "pending"}])
        if t == "ai_assessments":
            return MockTableQuery([{"id": str(uuid.uuid4()), "status": "processing"}])
        return MockTableQuery([])

    mock_supabase.table.side_effect = fake_table

    res = client.post("/api/admin/diagnostics/assess", json={"repair_request_id": order_id, "force": False})
    assert res.status_code == 409
    err = res.json().get("error") or res.json().get("detail", {}).get("error", {})
    assert err.get("code") == "ACTIVE_ASSESSMENT_EXISTS"


def test_base_assessment_table_matches_dashboard_contract(mock_supabase):
    assessment_id = str(uuid.uuid4())
    repair_id = str(uuid.uuid4())
    row = {"id": assessment_id, "repair_request_id": repair_id, "status": "completed", "confidence_score": 0.82,
           "diagnosis": "Recorded assessment", "estimated_min": 135, "estimated_max": 210,
           "created_at": "2026-11-12T08:00:00Z", "raw_response": {"probable_cause": "Sensor failure"},
           "repair_requests": {"id": repair_id, "booking_number": "BOOK-TEST", "urgency": "normal",
                              "appliances": {"brand": "Test brand", "category": "Refrigerator"}}}
    mock_supabase.table.side_effect = lambda name: MockTableQuery([row] if name == "ai_assessments" else [])
    queue = client.get("/api/admin/diagnostics/assessments").json()["items"]
    assert queue[0]["confidence"] == 0.82
    assert queue[0]["booking_number"] == "BOOK-TEST"
    assert queue[0]["brand"] == "Test brand"
    detail = client.get(f"/api/admin/diagnostics/assessments/{assessment_id}").json()
    assert detail["summary"] == "Recorded assessment"
    assert detail["estimate"]["total_max"] == 210
    assert detail["review_available"] is False


def test_get_assessment_not_found(mock_supabase):
    """GET /assessments/{id} with unknown id returns 404."""
    mock_supabase.table.side_effect = lambda t: MockTableQuery([])
    unknown_id = str(uuid.uuid4())
    res = client.get(f"/api/admin/diagnostics/assessments/{unknown_id}")
    assert res.status_code == 404
    err = res.json().get("error") or res.json().get("detail", {}).get("error", {})
    assert err.get("code") == "ASSESSMENT_NOT_FOUND"


def test_to_quote_review_required(mock_supabase):
    """POST /assessments/{id}/to-quote fails if assessment is not approved or edited."""
    assess_id = str(uuid.uuid4())
    mock_supabase.table.side_effect = lambda t: MockTableQuery([{
        "id": assess_id,
        "review_status": "pending",
        "repair_request_id": str(uuid.uuid4())
    }])
    res = client.post(f"/api/admin/diagnostics/assessments/{assess_id}/to-quote")
    assert res.status_code == 400
    err = res.json().get("error") or res.json().get("detail", {}).get("error", {})
    assert err.get("code") == "REVIEW_REQUIRED"
