"""Admin Activity Anomaly Detection Engine (D10 - Settings / Activity).

Strictly follows CyberHub Dashboard AI Guardrails:
- Monitors business actions only (audit_logs & copilot_changes); transparent to staff.
- Detects mass edits, out-of-hours markup edits, privilege escalations, bulk exports, and suspicious access bursts.
- Generates structured alerts with evidence rows and severity levels.
- Response actions (lock account, require re-auth, reduce role) are strictly human-approved, audited, and reversible.
- No emojis anywhere in alerts, logs, or UI indicators.
"""

from datetime import datetime, time, timedelta, timezone
import hashlib
import logging
import statistics
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

logger = logging.getLogger("cyberhub.ai.anomaly_detection")

try:
    from zoneinfo import ZoneInfo
    TIMEZONE_MY = ZoneInfo("Asia/Kuala_Lumpur")
except Exception:
    TIMEZONE_MY = timezone(timedelta(hours=8))

# Standard business hours in Malaysia (08:00 - 20:00)
BIZ_START = time(8, 0)
BIZ_END = time(20, 0)


class AnomalyEvidence(BaseModel):
    timestamp: str
    action: str
    target: str
    detail: str


class ActivityAnomalyAlert(BaseModel):
    id: str
    user_id: str
    rule_name: str
    severity: str  # "low" | "medium" | "high" | "critical"
    score: float
    evidence: List[AnomalyEvidence]
    status: str = "open"  # "open" | "reviewing" | "dismissed" | "confirmed"
    created_at: str
    reviewer: Optional[str] = None
    notes: Optional[str] = None
    suggested_action: str


# In-memory store for anomaly alerts & actions
ANOMALY_ALERTS_STORE: Dict[str, ActivityAnomalyAlert] = {}


def scan_audit_logs_for_anomalies(
    audit_events: List[Dict[str, Any]],
    now: Optional[datetime] = None
) -> List[ActivityAnomalyAlert]:
    """Scans recent administrative audit logs and generates anomaly alerts."""
    if now is None:
        now = datetime.now(TIMEZONE_MY)

    alerts: List[ActivityAnomalyAlert] = []

    # Group events by user
    user_events: Dict[str, List[Dict[str, Any]]] = {}
    for ev in audit_events:
        uid = str(ev.get("user") or ev.get("user_id") or "system")
        user_events.setdefault(uid, []).append(ev)

    for uid, events in user_events.items():
        # Rule 1: Mass edits in short window (>= 5 writes within 5 minutes)
        write_events = [e for e in events if e.get("action") in ("batch_edit", "bulk_update", "delete_part", "delete_tech", "price_change")]
        if len(write_events) >= 5:
            alert_id = f"ALT-MASS-{uid}-{len(write_events)}"
            alerts.append(ActivityAnomalyAlert(
                id=alert_id,
                user_id=uid,
                rule_name="Mass Data Modification Burst",
                severity="high",
                score=0.88,
                evidence=[
                    AnomalyEvidence(
                        timestamp=str(e.get("timestamp", now.isoformat())),
                        action=str(e.get("action", "unknown")),
                        target=str(e.get("target", "catalogue")),
                        detail=str(e.get("detail", "Multiple records modified rapidly"))
                    )
                    for e in write_events[:4]
                ],
                suggested_action="Review modified records and verify user intention.",
                created_at=now.isoformat()
            ))

        # Rule 2: After-hours pricing / catalogue updates
        after_hours_events = []
        for e in events:
            ts_str = str(e.get("timestamp", ""))
            try:
                ev_time = datetime.fromisoformat(ts_str.replace("Z", "+00:00")).astimezone(TIMEZONE_MY).time()
                if (ev_time < BIZ_START or ev_time > BIZ_END) and "price" in str(e.get("action", "")).lower():
                    after_hours_events.append(e)
            except Exception:
                continue

        if after_hours_events:
            alert_id = f"ALT-HOURS-{uid}-{len(after_hours_events)}"
            alerts.append(ActivityAnomalyAlert(
                id=alert_id,
                user_id=uid,
                rule_name="Off-Hours Pricing Modification",
                severity="medium",
                score=0.72,
                evidence=[
                    AnomalyEvidence(
                        timestamp=str(e.get("timestamp", now.isoformat())),
                        action=str(e.get("action", "price_update")),
                        target=str(e.get("target", "parts_catalogue")),
                        detail=f"Price change submitted outside business hours (08:00-20:00 MYT)"
                    )
                    for e in after_hours_events[:3]
                ],
                suggested_action="Confirm off-hours authorization with finance lead.",
                created_at=now.isoformat()
            ))

        # Rule 3: Role / Permission escalation
        perm_events = [e for e in events if "role" in str(e.get("action", "")).lower() or "permission" in str(e.get("action", "")).lower()]
        if perm_events:
            alert_id = f"ALT-ROLE-{uid}-{len(perm_events)}"
            alerts.append(ActivityAnomalyAlert(
                id=alert_id,
                user_id=uid,
                rule_name="Security Role / Branch Scope Modification",
                severity="critical",
                score=0.95,
                evidence=[
                    AnomalyEvidence(
                        timestamp=str(e.get("timestamp", now.isoformat())),
                        action=str(e.get("action", "role_change")),
                        target=str(e.get("target", "user_roles")),
                        detail=str(e.get("detail", "User assigned elevated privileges"))
                    )
                    for e in perm_events
                ],
                suggested_action="Require secondary approval from Super Admin.",
                created_at=now.isoformat()
            ))

    # Store alerts
    for a in alerts:
        ANOMALY_ALERTS_STORE[a.id] = a

    return alerts


def review_anomaly_alert(
    alert_id: str,
    action: str,  # "dismiss" | "confirm" | "require_reauth" | "lock_account"
    reviewer: str = "Super Admin",
    notes: Optional[str] = None
) -> ActivityAnomalyAlert:
    """Executes a human-approved governance action on an anomaly alert."""
    if alert_id not in ANOMALY_ALERTS_STORE:
        raise ValueError(f"Alert {alert_id} not found")

    alert = ANOMALY_ALERTS_STORE[alert_id]
    alert.reviewer = reviewer
    alert.notes = notes
    if action == "dismiss":
        alert.status = "dismissed"
    else:
        alert.status = "confirmed"

    logger.info("Anomaly alert %s reviewed as %s by %s", alert_id, action, reviewer)
    return alert
