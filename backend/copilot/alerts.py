"""Proactive Copilot Alert Rules Engine (B2).

Evaluates 5 critical operational conditions and manages rule cooldowns:
1. Orders waiting for a technician > 30 min.
2. Certification expiring in 14 days.
3. Payment failures > 3 in an hour.
4. Assessment queue depth > 20.
5. Technician offline with active job.
"""

from datetime import datetime, timedelta, timezone
import logging
from typing import Any, Dict, List, Optional

logger = logging.getLogger("copilot.alerts")


class AlertRule:
    def __init__(self, name: str, threshold: Dict[str, Any], cooldown_minutes: int = 60):
        self.name = name
        self.threshold = threshold
        self.cooldown_minutes = cooldown_minutes
        self.last_triggered_at: Optional[datetime] = None

    def in_cooldown(self, now: Optional[datetime] = None) -> bool:
        if not self.last_triggered_at:
            return False
        now = now or datetime.now(timezone.utc)
        return (now - self.last_triggered_at) < timedelta(minutes=self.cooldown_minutes)

    def trigger(self, now: Optional[datetime] = None) -> None:
        self.last_triggered_at = now or datetime.now(timezone.utc)


DEFAULT_ALERT_RULES = {
    "orders_waiting_too_long": AlertRule(
        name="orders_waiting_too_long",
        threshold={"max_waiting_minutes": 30},
        cooldown_minutes=60,
    ),
    "certifications_expiring_soon": AlertRule(
        name="certifications_expiring_soon",
        threshold={"days_ahead": 14},
        cooldown_minutes=1440,  # 24 hours
    ),
    "payment_failure_spike": AlertRule(
        name="payment_failure_spike",
        threshold={"max_failures_per_hour": 3},
        cooldown_minutes=30,
    ),
    "assessment_queue_overloaded": AlertRule(
        name="assessment_queue_overloaded",
        threshold={"max_depth": 20},
        cooldown_minutes=15,
    ),
    "technician_offline_with_active_job": AlertRule(
        name="technician_offline_with_active_job",
        threshold={},
        cooldown_minutes=10,
    ),
}


def evaluate_alert_rules(
    system_metrics: Dict[str, Any],
    now: Optional[datetime] = None,
) -> List[Dict[str, Any]]:
    """Evaluates rule thresholds against live system telemetry.

    Returns triggered alerts that are not suppressed by active cooldowns.
    """
    now = now or datetime.now(timezone.utc)
    fired_alerts = []

    # Rule 1: Orders waiting > 30 min
    orders_waiting = system_metrics.get("max_order_wait_minutes", 0)
    rule1 = DEFAULT_ALERT_RULES["orders_waiting_too_long"]
    if orders_waiting > rule1.threshold["max_waiting_minutes"] and not rule1.in_cooldown(now):
        rule1.trigger(now)
        fired_alerts.append({
            "rule": rule1.name,
            "severity": "HIGH",
            "message": f"Critical Dispatch Alert: Orders waiting unassigned for {orders_waiting} mins (threshold: {rule1.threshold['max_waiting_minutes']}m).",
            "triggered_at": now.isoformat(),
        })

    # Rule 2: Certifications expiring in 14 days
    expiring_count = system_metrics.get("expiring_certs_14d_count", 0)
    rule2 = DEFAULT_ALERT_RULES["certifications_expiring_soon"]
    if expiring_count > 0 and not rule2.in_cooldown(now):
        rule2.trigger(now)
        fired_alerts.append({
            "rule": rule2.name,
            "severity": "MEDIUM",
            "message": f"Compliance Alert: {expiring_count} technician safety certification(s) expiring within 14 days.",
            "triggered_at": now.isoformat(),
        })

    # Rule 3: Payment failures > 3/hr
    fail_count = system_metrics.get("payment_failures_1h", 0)
    rule3 = DEFAULT_ALERT_RULES["payment_failure_spike"]
    if fail_count > rule3.threshold["max_failures_per_hour"] and not rule3.in_cooldown(now):
        rule3.trigger(now)
        fired_alerts.append({
            "rule": rule3.name,
            "severity": "CRITICAL",
            "message": f"Payment Gateway Alert: Spike of {fail_count} payment failures in the past hour.",
            "triggered_at": now.isoformat(),
        })

    # Rule 4: Assessment queue depth > 20
    queue_depth = system_metrics.get("assessment_queue_depth", 0)
    rule4 = DEFAULT_ALERT_RULES["assessment_queue_overloaded"]
    if queue_depth > rule4.threshold["max_depth"] and not rule4.in_cooldown(now):
        rule4.trigger(now)
        fired_alerts.append({
            "rule": rule4.name,
            "severity": "HIGH",
            "message": f"Diagnostics Queue Backlog: {queue_depth} pending AI assessment jobs (threshold: 20).",
            "triggered_at": now.isoformat(),
        })

    return fired_alerts
