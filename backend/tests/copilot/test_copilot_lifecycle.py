"""Integration tests for Copilot lifecycle: propose -> apply -> verify -> undo (C1)."""

import sys
from pathlib import Path
from unittest.mock import MagicMock, patch
import pytest

backend_dir = str(Path(__file__).resolve().parent.parent.parent)
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from copilot import engine
from copilot.engine import CopilotError
from routers.ai_copilot import run_selftest


def test_technician_drafts_use_explicit_identity_and_never_propose_sql(monkeypatch):
    from copilot import intents

    monkeypatch.setattr(engine, "_propose", lambda *args: pytest.fail("Technician account proposal used SQL"))
    monkeypatch.setattr(engine, "find_tech", lambda code: {"employee_code": code, "id": 41})
    for message, action in [
        ("Add technician Jane Tan", "create"),
        ("Edit T-401 zone to Penang", "edit"),
        ("Delete technician T-401", "delete"),
    ]:
        name, args = intents.parse(message)
        result = engine.run_tool(name, args, message)
        assert result.technician_action["action"] == action
        if action == "create":
            assert result.technician_action["fields"] == {"name": "Jane Tan"}
        else:
            assert result.technician_action["code"] == "T-401"
            assert result.technician_action["id"] == 41
        if action == "edit":
            assert result.technician_action["fields"] == {"zone": "Penang"}


def test_readonly_and_unconfirmed_commands_cannot_apply(monkeypatch):
    propose = MagicMock(return_value={"id": "specific", "status": "pending"})
    monkeypatch.setattr(engine, "_propose", propose)
    monkeypatch.setattr(engine, "apply_change", lambda *args: pytest.fail("Unconfirmed mutation"))
    with pytest.raises(CopilotError):
        engine.run_tool("set_global_setting", {"setting": "diagnostic_fee", "value": 30}, can_write=False)
    propose.assert_not_called()
    assert engine.run_tool("set_global_setting", {"setting": "diagnostic_fee", "value": 30}).proposals[0]["status"] == "pending"
    assert not engine.run_tool("apply_latest", {}).proposals


def test_verify_all_requested_fields(monkeypatch):
    change = {"status": "applied", "ops": [{"op": "update", "table": "spare_parts_catalog",
              "key": "PRT-001", "set": {"supplier_cost": 50, "markup_percentage": 31}}]}
    db = MagicMock()
    db.table.side_effect = lambda table: MockQueryBuilder([change] if table == "copilot_changes" else [
        {"supplier_cost": 50, "markup_percentage": 30}])
    monkeypatch.setattr(engine, "supabase", db)
    assert engine.verify_change("specific")["verified"] is False


class MockQueryBuilder:
    def __init__(self, data=None):
        self._data = data if data is not None else []

    def select(self, *args, **kwargs):
        return self

    def insert(self, *args, **kwargs):
        return self

    def update(self, *args, **kwargs):
        return self

    def eq(self, *args, **kwargs):
        return self

    def order(self, *args, **kwargs):
        return self

    def limit(self, *args, **kwargs):
        return self

    def execute(self):
        res = MagicMock()
        res.data = self._data
        return res


def test_copilot_propose_and_to_card():
    """Tests proposal creation with policy-checked ops."""
    mock_sb = MagicMock()
    mock_sb.rpc.return_value.execute.return_value.data = {"id": "chg-101", "status": "pending"}

    change_row = {
        "id": "chg-101",
        "prompt": "Increase PRT-001 markup to 45%",
        "summary": "Update PRT-001 markup to 45%",
        "ops": [{"table": "spare_parts_catalog", "op": "update", "key": "PRT-001", "set": {"markup_percentage": 45.0}}],
        "status": "pending",
        "created_at": "2026-11-10T12:00:00Z",
        "applied_at": None,
        "undone_at": None,
    }

    mock_sb.table.return_value.select.return_value.eq.return_value.execute.return_value.data = [change_row]

    with patch("core.database.supabase", mock_sb), patch.object(engine, "supabase", mock_sb):
        card = engine._propose(
            prompt="Increase PRT-001 markup to 45%",
            summary="Update PRT-001 markup to 45%",
            ops=[{"table": "spare_parts_catalog", "op": "update", "key": "PRT-001", "set": {"markup_percentage": 45.0}}],
        )

    assert card["id"] == "chg-101"
    assert card["status"] == "pending"
    assert card["summary"] == "Update PRT-001 markup to 45%"


def test_copilot_apply_and_verify_success():
    """Tests successful apply and target row verification."""
    mock_sb = MagicMock()
    mock_sb.rpc.return_value.execute.return_value.data = {"ok": True, "id": "chg-101", "status": "applied"}

    applied_row = {
        "id": "chg-101",
        "prompt": "Increase PRT-001 markup to 45%",
        "summary": "Update PRT-001 markup to 45%",
        "ops": [{"table": "spare_parts_catalog", "op": "update", "key": "PRT-001", "set": {"markup_percentage": 45.0}}],
        "status": "applied",
        "created_at": "2026-11-10T12:00:00Z",
        "applied_at": "2026-11-10T12:05:00Z",
        "undone_at": None,
    }

    target_part_row = {
        "sku": "PRT-001",
        "part_name": "R410A Refrigerant Gas",
        "markup_percentage": 45.0,
    }

    def fake_table(t):
        if t == "copilot_changes":
            return MockQueryBuilder([applied_row])
        if t == "spare_parts_catalog":
            return MockQueryBuilder([target_part_row])
        return MockQueryBuilder([])

    mock_sb.table.side_effect = fake_table

    with patch("core.database.supabase", mock_sb), patch.object(engine, "supabase", mock_sb):
        res = engine.apply_change("chg-101")
        assert res["status"] == "applied"

        verification = engine.verify_change("chg-101")
        assert verification["verified"] is True
        assert "markup_percentage = 45.0" in verification["detail"]


def test_copilot_undo_lifecycle():
    """Tests undoing a change and status transition to undone."""
    mock_sb = MagicMock()
    mock_sb.rpc.return_value.execute.return_value.data = {"ok": True, "id": "chg-101", "status": "undone"}

    undone_row = {
        "id": "chg-101",
        "prompt": "Increase PRT-001 markup to 45%",
        "summary": "Update PRT-001 markup to 45%",
        "ops": [{"table": "spare_parts_catalog", "op": "update", "key": "PRT-001", "set": {"markup_percentage": 45.0}}],
        "status": "undone",
        "created_at": "2026-11-10T12:00:00Z",
        "applied_at": "2026-11-10T12:05:00Z",
        "undone_at": "2026-11-10T12:10:00Z",
    }

    mock_sb.table.return_value.select.return_value.eq.return_value.execute.return_value.data = [undone_row]

    with patch("core.database.supabase", mock_sb), patch.object(engine, "supabase", mock_sb):
        res = engine.undo_change("chg-101", force=True)
        assert res["status"] == "undone"


def test_copilot_selftest_checks_live_reads_without_writing():
    mock_sb = MagicMock()
    mock_sb.rpc.return_value.execute.return_value.data = {
        "technicians": {"total": 0, "by_availability": {}}, "repair_requests": {"total": 0},
        "spare_parts": {"total": 0, "by_category": {}}, "invoices": {}, "pricing": {},
    }
    mock_sb.table.side_effect = lambda table: MockQueryBuilder(
        [{"table_name": "spare_parts_catalog"}] if table == "copilot_policy" else [])
    with patch.object(engine, "supabase", mock_sb), patch("routers.ai_copilot.supabase", mock_sb):
        result = run_selftest()
    assert result["ok"] is True
    assert len(result["steps"]) == 3
    mock_sb.rpc.assert_called_once_with("copilot_db_summary", {})


def test_historical_technician_actions_cannot_apply_or_undo(monkeypatch):
    db = MagicMock()
    db.table.return_value = MockQueryBuilder([{"ops": [{"table": "technician_profiles", "op": "create_technician"}]}])
    monkeypatch.setattr(engine, "supabase", db)
    for action in (engine.apply_change, engine.undo_change):
        with pytest.raises(CopilotError, match="Technicians form"):
            action("legacy-change")
    db.rpc.assert_not_called()
