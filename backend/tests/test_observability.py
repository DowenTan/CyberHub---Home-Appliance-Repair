"""Unit tests for Observability, Health/Readiness Probes, and Audit Trail (C11)."""

import pytest
from fastapi import HTTPException

from backend.routers.health import (
    health_liveness,
    health_readiness,
    list_audit_logs,
    export_audit_logs_csv,
)


def test_health_liveness_endpoint():
    res = health_liveness()
    assert res["status"] == "healthy"
    assert res["service"] == "cyberhub-api"
    assert "timestamp" in res


def test_health_readiness_endpoint():
    res = health_readiness()
    assert res["status"] in ("ready", "degraded")
    assert "subsystems" in res
    assert "database" in res["subsystems"]
    assert "ai_copilot" in res["subsystems"]


def test_list_audit_logs_endpoint():
    user = {"id": "admin-1", "roles": ["admin"]}
    res = list_audit_logs(limit=10, offset=0, user=user)

    assert "data" in res
    assert "total" in res
    assert len(res["data"]) > 0
    assert "event_type" in res["data"][0]
    assert "row_hash" in res["data"][0]


def test_list_audit_logs_filtering():
    user = {"id": "admin-1", "roles": ["admin"]}
    res = list_audit_logs(limit=10, offset=0, event_type="spare_parts", user=user)

    assert "data" in res
    for item in res["data"]:
        assert "spare_parts" in item["event_type"].lower()


def test_export_audit_logs_csv_endpoint():
    user = {"id": "admin-1", "roles": ["super_admin"]}
    res = export_audit_logs_csv(user=user)

    assert res.media_type == "text/csv"
    assert "cyberhub_audit_logs.csv" in res.headers.get("Content-Disposition", "")
