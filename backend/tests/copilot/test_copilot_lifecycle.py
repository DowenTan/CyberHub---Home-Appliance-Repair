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


def test_copilot_selftest_pipeline_all_steps_ok():
    """Tests that run_selftest executes all 9 steps and returns ok: True."""
    mock_sb = MagicMock()

    part_before = [{"sku": "PRT-001", "markup_percentage": 40.0}]
    part_after = [{"sku": "PRT-001", "markup_percentage": 41.0}]

    mock_change_pending = [{
        "id": "selftest-uuid",
        "summary": "Selftest increment markup",
        "status": "pending",
        "ops": [{"table": "spare_parts_catalog", "op": "update", "key": "PRT-001", "set": {"markup_percentage": 41.0}}]
    }]
    mock_change_applied = [{
        "id": "selftest-uuid",
        "summary": "Selftest increment markup",
        "status": "applied",
        "ops": [{"table": "spare_parts_catalog", "op": "update", "key": "PRT-001", "set": {"markup_percentage": 41.0}}]
    }]
    mock_change_undone = [{
        "id": "selftest-uuid",
        "summary": "Selftest increment markup",
        "status": "undone",
        "ops": [{"table": "spare_parts_catalog", "op": "update", "key": "PRT-001", "set": {"markup_percentage": 41.0}}]
    }]

    current_status = {"status": "pending"}

    def fake_table(t):
        if t == "spare_parts_catalog":
            # Step a: read initial (40.0), Step f: verify applied (41.0), Step h: verify restored (40.0)
            if current_status["status"] == "applied":
                return MockQueryBuilder(part_after)
            else:
                return MockQueryBuilder(part_before)
        if t == "copilot_policy":
            return MockQueryBuilder([{"table_name": "spare_parts_catalog"}])
        if t == "copilot_changes":
            change_row = [{
                "id": "selftest-uuid",
                "summary": "Selftest increment markup",
                "status": current_status["status"],
                "ops": [{"table": "spare_parts_catalog", "op": "update", "key": "PRT-001", "set": {"markup_percentage": 41.0}}]
            }]
            return MockQueryBuilder(change_row)
        return MockQueryBuilder([])

    mock_sb.table.side_effect = fake_table

    def fake_rpc(fn, params=None):
        m = MagicMock()
        if fn == "copilot_db_summary":
            m.execute.return_value.data = {"total_active_parts": 10}
        elif fn == "copilot_propose":
            current_status["status"] = "pending"
            m.execute.return_value.data = {"id": "selftest-uuid", "status": "pending"}
        elif fn == "copilot_apply":
            current_status["status"] = "applied"
            m.execute.return_value.data = {"ok": True, "id": "selftest-uuid", "status": "applied"}
        elif fn == "copilot_undo":
            current_status["status"] = "undone"
            m.execute.return_value.data = {"ok": True, "id": "selftest-uuid", "status": "undone"}
        else:
            m.execute.return_value.data = {}
        return m

    mock_sb.rpc.side_effect = fake_rpc

    with patch("core.database.supabase", mock_sb), patch.object(engine, "supabase", mock_sb), patch("routers.ai_copilot.supabase", mock_sb):
        result = run_selftest()

    assert result["ok"] is True, f"Failed selftest: {result}"
    assert len(result["steps"]) == 9
    step_names = [s["name"] for s in result["steps"]]
    assert step_names == [
        "read",
        "sql installed",
        "policy rows exist",
        "propose",
        "apply",
        "verify applied",
        "undo",
        "verify restored",
        "final status",
    ]
    for s in result["steps"]:
        assert s["ok"] is True
