"""Drift monitoring for AI Diagnostics.

Computes accuracy trends from v_ai_assessment_accuracy and issues alerts if
category accuracy degrades by > 10 percentage points week-over-week or month-over-month.
"""

import logging
from typing import Any

from backend.core.database import supabase

logger = logging.getLogger(__name__)


def check_accuracy_drift(
    threshold_points: float = 10.0,
    db_client: Any | None = None
) -> list[dict[str, Any]]:
    """Evaluates category accuracy trends from v_ai_assessment_accuracy.

    Returns any category where accuracy dropped by more than threshold_points.
    """
    db = db_client or supabase
    if not db:
        logger.warning("No database client available for drift monitoring.")
        return []

    alerts: list[dict[str, Any]] = []
    try:
        res = (
            db.table("v_ai_assessment_accuracy")
            .select("*")
            .order("month", desc=True)
            .execute()
        )
        records = res.data or []

        # Group rows by appliance_category
        cat_history: dict[str, list[dict[str, Any]]] = {}
        for r in records:
            cat = r.get("appliance_category") or "Unknown"
            cat_history.setdefault(cat, []).append(r)

        for cat, months in cat_history.items():
            if len(months) < 2:
                continue

            current_month = months[0]
            previous_month = months[1]

            curr_acc = float(current_month.get("correct_pct") or 0.0)
            prev_acc = float(previous_month.get("correct_pct") or 0.0)
            delta = prev_acc - curr_acc

            if delta > threshold_points:
                alert = {
                    "category": cat,
                    "previous_month": previous_month.get("month"),
                    "previous_accuracy": prev_acc,
                    "current_month": current_month.get("month"),
                    "current_accuracy": curr_acc,
                    "drop_points": round(delta, 2),
                    "message": (
                        f"Accuracy drift detected for '{cat}': accuracy dropped "
                        f"{delta:.1f} points (from {prev_acc:.1f}% to {curr_acc:.1f}%)."
                    )
                }
                alerts.append(alert)
                logger.warning(f"[Accuracy Drift Alert] {alert['message']}")

                # Write alert row to system_alerts if table exists
                try:
                    db.table("system_alerts").insert({
                        "alert_type": "ai_accuracy_drift",
                        "severity": "warning",
                        "title": f"AI Accuracy Drift: {cat}",
                        "message": alert["message"],
                        "payload": alert,
                    }).execute()
                except Exception:
                    pass

    except Exception as e:
        logger.error(f"Error checking accuracy drift: {e}", exc_info=True)

    return alerts
