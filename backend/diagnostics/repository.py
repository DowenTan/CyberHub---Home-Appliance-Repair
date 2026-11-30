"""Database Repository for CyberHub Diagnostics.

All Supabase / PostgreSQL access for the diagnostics pipeline is encapsulated here.
No raw SQL in business logic or routers.
"""

from datetime import datetime, timedelta, timezone
from typing import Any

from backend.core.database import supabase


class DiagnosticsRepository:
    """Encapsulates all database interactions for the diagnostics pipeline."""

    def __init__(self, client: Any | None = None):
        self.client = client or supabase

    def claim_job(self, assessment_id: str) -> dict[str, Any] | None:
        """Atomically transitions an assessment from 'pending' to 'processing'.

        Returns the claimed row if successful, or None if already claimed.
        """
        now_iso = datetime.now(timezone.utc).isoformat()
        try:
            res = (
                self.client.table("ai_assessments")
                .update({
                    "status": "processing",
                    "started_at": now_iso,
                    "updated_at": now_iso
                })
                .eq("id", assessment_id)
                .eq("status", "pending")
                .execute()
            )
            rows = res.data or []
            return rows[0] if rows else None
        except Exception:
            return None

    def find_completed_by_source_hash(self, source_hash: str) -> dict[str, Any] | None:
        """Finds an existing completed assessment with the same input hash (idempotency)."""
        if not source_hash:
            return None
        try:
            res = (
                self.client.table("ai_assessments")
                .select("*")
                .eq("source_hash", source_hash)
                .eq("status", "completed")
                .order("created_at", desc=True)
                .limit(1)
                .execute()
            )
            rows = res.data or []
            return rows[0] if rows else None
        except Exception:
            return None

    def load_context(self, assessment_id: str) -> dict[str, Any]:
        """Loads complete context needed to run the diagnostic pipeline."""
        context: dict[str, Any] = {
            "assessment": None,
            "repair_request": None,
            "appliance": None,
            "media": [],
            "global_settings": {"diagnostic_fee": "50.00", "standard_labor_rate": "65.00", "emergency_multiplier": "1.50"},
            "candidate_parts": [],
            "service_prices": [],
        }

        # 1. Assessment record
        assess_res = self.client.table("ai_assessments").select("*").eq("id", assessment_id).limit(1).execute()
        if not assess_res.data:
            return context
        assessment = assess_res.data[0]
        context["assessment"] = assessment

        request_id = assessment.get("repair_request_id")
        if not request_id:
            return context

        # 2. Repair Request
        req_res = self.client.table("repair_requests").select("*").eq("id", request_id).limit(1).execute()
        if req_res.data:
            repair_req = req_res.data[0]
            context["repair_request"] = repair_req

            # 3. Appliance
            appliance_id = repair_req.get("appliance_id")
            if appliance_id:
                app_res = self.client.table("appliances").select("*").eq("id", appliance_id).limit(1).execute()
                if app_res.data:
                    context["appliance"] = app_res.data[0]

            # 4. Repair media
            media_res = self.client.table("repair_media").select("*").eq("repair_request_id", request_id).execute()
            context["media"] = media_res.data or []

        # 5. Global Settings
        try:
            settings_res = self.client.table("global_settings").select("*").eq("id", 1).limit(1).execute()
            if settings_res.data:
                context["global_settings"] = settings_res.data[0]
        except Exception:
            pass

        # 6. Service Prices
        try:
            prices_res = self.client.table("service_prices").select("*").eq("is_active", True).execute()
            context["service_prices"] = prices_res.data or []
        except Exception:
            pass

        # 7. Candidate parts
        try:
            category = context["appliance"].get("category") if context["appliance"] else None
            parts_query = self.client.table("spare_parts_catalog").select("*").eq("is_active", True)
            if category:
                parts_query = parts_query.eq("category", category)
            parts_res = parts_query.limit(40).execute()
            context["candidate_parts"] = parts_res.data or []
        except Exception:
            pass

        return context

    def save_inputs(self, assessment_id: str, inputs: list[dict[str, Any]]) -> None:
        """Saves derived artefacts to public.ai_assessment_inputs."""
        if not inputs:
            return
        rows = []
        for item in inputs:
            rows.append({
                "assessment_id": assessment_id,
                "repair_media_id": item.get("repair_media_id"),
                "kind": item.get("kind"),
                "content": item.get("content"),
                "storage_path": item.get("storage_path"),
                "meta": item.get("meta", {}),
            })
        try:
            self.client.table("ai_assessment_inputs").insert(rows).execute()
        except Exception:
            pass

    def save_result(
        self,
        assessment_id: str,
        status: str,
        update_data: dict[str, Any]
    ) -> None:
        """Updates assessment with diagnosis, pricing, and execution metadata."""
        now_iso = datetime.now(timezone.utc).isoformat()
        payload = {
            "status": status,
            "completed_at": now_iso,
            "updated_at": now_iso,
            **update_data
        }
        self.client.table("ai_assessments").update(payload).eq("id", assessment_id).execute()

    def requeue_stuck_jobs(self, timeout_minutes: int = 5, max_attempts: int = 3) -> int:
        """Re-queues jobs stuck in 'processing' longer than timeout_minutes."""
        cutoff = (datetime.now(timezone.utc) - timedelta(minutes=timeout_minutes)).isoformat()
        try:
            res = (
                self.client.table("ai_assessments")
                .select("id, attempt")
                .eq("status", "processing")
                .lt("started_at", cutoff)
                .execute()
            )
            stuck_rows = res.data or []
            requeued_count = 0

            for row in stuck_rows:
                job_id = row["id"]
                current_attempt = int(row.get("attempt") or 1)
                if current_attempt < max_attempts:
                    self.client.table("ai_assessments").update({
                        "status": "pending",
                        "attempt": current_attempt + 1,
                        "updated_at": datetime.now(timezone.utc).isoformat()
                    }).eq("id", job_id).execute()
                    requeued_count += 1
                else:
                    self.client.table("ai_assessments").update({
                        "status": "failed",
                        "failure_reason": f"Exceeded maximum retry attempts ({max_attempts}) without completion.",
                        "needs_human_review": True,
                        "updated_at": datetime.now(timezone.utc).isoformat()
                    }).eq("id", job_id).execute()
            return requeued_count
        except Exception:
            return 0

    def notify_admins(self, assessment_id: str, title: str, message: str) -> None:
        """Inserts notifications for admin users when confidence is low or safety flag raised."""
        try:
            admins_res = self.client.table("profiles").select("id").execute()
            admin_ids = [r["id"] for r in admins_res.data or []]
            notifications = [
                {
                    "user_id": admin_id,
                    "title": title,
                    "message": message,
                    "meta": {"assessment_id": assessment_id},
                    "is_read": False,
                }
                for admin_id in admin_ids
            ]
            if notifications:
                self.client.table("notifications").insert(notifications).execute()
        except Exception:
            pass
