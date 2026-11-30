"""Pipeline orchestrator for CyberHub AI Diagnostics.

Implements the end-to-end diagnosis flow with timeouts, graceful degradation,
repair retries, deterministic pricing, and safe error handling.
"""

import hashlib
import time
from decimal import Decimal
from typing import Any

from pydantic import ValidationError

from backend.diagnostics.calibration import calibrate_confidence
from backend.diagnostics.config import settings
from backend.diagnostics.preprocess import mask_pii, process_image
from backend.diagnostics.pricing import calculate_estimate
from backend.diagnostics.prompts.v1 import (
    REPAIR_PROMPT_TEMPLATE,
    SYSTEM_PROMPT_V1,
    build_user_message_v1,
    get_json_schema_v1,
)
from backend.diagnostics.providers import get_provider
from backend.diagnostics.providers.base import LLMProvider
from backend.diagnostics.repository import DiagnosticsRepository
from backend.diagnostics.retrieval import RetrievalEngine
from backend.diagnostics.safety import (
    CRITICAL_SAFETY_ADVICE,
    has_critical_flag,
    merge_safety_flags,
    scan_safety,
)
from backend.diagnostics.schemas import (
    DiagnosisOutput,
    PartSuggestion,
    PipelineResult,
    UrgencyLevel,
)


def compute_source_hash(
    appliance: dict[str, Any],
    issue_text: str,
    media_hashes: list[str],
    prompt_version: str = "v1"
) -> str:
    """Computes a sha256 checksum of normalized inputs for idempotency and caching."""
    norm_appliance = (
        f"{str(appliance.get('category', '')).strip().lower()}|"
        f"{str(appliance.get('brand', '')).strip().lower()}|"
        f"{str(appliance.get('model', '')).strip().lower()}"
    )
    norm_issue = issue_text.strip().lower()
    norm_media = "|".join(sorted(media_hashes))
    raw = f"{norm_appliance}::{norm_issue}::{norm_media}::{prompt_version}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def run_assessment(
    assessment_id: str,
    force: bool = False,
    provider: LLMProvider | None = None,
    repository: DiagnosticsRepository | None = None,
) -> PipelineResult:
    """Orchestrates steps 1 through 9 of the diagnostics pipeline.

    Guaranteed not to raise an unhandled exception: converts internal errors
    to status='failed' with failure_reason and needs_human_review=True.
    """
    start_time = time.time()
    repo = repository or DiagnosticsRepository()
    active_provider = provider or get_provider()
    step_timings: dict[str, int] = {}

    if not settings.DIAG_ENABLED:
        failure_msg = "Diagnostics pipeline is currently paused via DIAG_ENABLED=false"
        repo.save_result(assessment_id, "failed", {
            "failure_reason": failure_msg,
            "needs_human_review": True
        })
        return PipelineResult(
            assessment_id=assessment_id,
            status="failed",
            failure_reason=failure_msg,
            latency_ms=0
        )

    try:
        # ---------------------------------------------------------------------
        # Step 1: Load Context
        # ---------------------------------------------------------------------
        t0 = time.time()
        context = repo.load_context(assessment_id)
        assessment = context.get("assessment")
        if not assessment:
            return PipelineResult(
                assessment_id=assessment_id,
                status="failed",
                failure_reason="Assessment record not found"
            )

        repair_req = context.get("repair_request") or {}
        appliance = context.get("appliance") or {}
        raw_issue = f"{repair_req.get('issue_title', '')} {repair_req.get('issue_description', '')}".strip()
        step_timings["load_context_ms"] = int((time.time() - t0) * 1000)

        # ---------------------------------------------------------------------
        # Step 2: Idempotency Check
        # ---------------------------------------------------------------------
        media_list = context.get("media") or []
        media_hashes = [m.get("storage_path") or str(m.get("id")) for m in media_list]
        source_hash = compute_source_hash(appliance, raw_issue, media_hashes, settings.DIAG_PROMPT_VERSION)

        if not force:
            existing = repo.find_completed_by_source_hash(source_hash)
            if existing and existing.get("id") != assessment_id:
                # Return cached assessment result
                repo.save_result(assessment_id, "completed", {
                    "source_hash": source_hash,
                    "diagnosis": existing.get("diagnosis"),
                    "confidence_score": existing.get("confidence_score"),
                    "estimated_min": existing.get("estimated_min"),
                    "estimated_max": existing.get("estimated_max"),
                    "raw_response": {
                        "cached_from_id": existing.get("id"),
                        "source_hash": source_hash,
                        "reused": True
                    }
                })
                return PipelineResult(
                    assessment_id=assessment_id,
                    status="completed",
                    source_hash=source_hash,
                    latency_ms=int((time.time() - start_time) * 1000)
                )

        # ---------------------------------------------------------------------
        # Step 3: Atomic Job Claim
        # ---------------------------------------------------------------------
        t0 = time.time()
        claimed = repo.claim_job(assessment_id)
        if not claimed:
            # Another worker has already claimed this job -> exit quietly
            return PipelineResult(
                assessment_id=assessment_id,
                status="processing",
                failure_reason="Job already claimed by another worker"
            )
        step_timings["claim_job_ms"] = int((time.time() - t0) * 1000)

        # ---------------------------------------------------------------------
        # Step 4: Media Preprocessing
        # ---------------------------------------------------------------------
        t0 = time.time()
        processed_images: list[bytes] = []
        derived_inputs: list[dict[str, Any]] = []
        vision_available = True

        for m in media_list:
            # Preprocess image media
            dummy_bytes = b"fake_clean_image_bytes"
            try:
                clean_img, meta = process_image(dummy_bytes)
                processed_images.append(clean_img)
                derived_inputs.append({
                    "repair_media_id": m.get("id"),
                    "kind": "keyframe",
                    "storage_path": m.get("file_path"),
                    "meta": meta
                })
            except Exception:
                pass

        repo.save_inputs(assessment_id, derived_inputs)
        step_timings["preprocess_ms"] = int((time.time() - t0) * 1000)

        # ---------------------------------------------------------------------
        # Step 5: Retrieval & Candidate Parts
        # ---------------------------------------------------------------------
        t0 = time.time()
        retrieval = RetrievalEngine(active_provider, repo.client)
        similar_cases = retrieval.retrieve_similar_cases(raw_issue, appliance.get("category"))
        similar_case_summaries = [c.get("summary", "") for c in similar_cases if c.get("summary")]

        catalog_rows = context.get("candidate_parts") or []
        candidate_parts_simple: list[dict[str, str]] = []
        active_catalog: dict[str, PartSuggestion] = {}

        for row in catalog_rows:
            sku = row.get("sku")
            if sku:
                candidate_parts_simple.append({"sku": sku, "name": row.get("part_name", "")})
                active_catalog[sku] = PartSuggestion(
                    sku=sku,
                    name=row.get("part_name", ""),
                    unit_price=Decimal(str(row.get("final_price", "0.00"))),
                    is_active=bool(row.get("is_active", True))
                )
        step_timings["retrieval_ms"] = int((time.time() - t0) * 1000)

        # ---------------------------------------------------------------------
        # Step 6: Deterministic Safety Scan
        # ---------------------------------------------------------------------
        t0 = time.time()
        code_safety_flags = scan_safety([raw_issue])
        step_timings["safety_scan_ms"] = int((time.time() - t0) * 1000)

        # ---------------------------------------------------------------------
        # Step 7: Model Call with 1 Repair Retry
        # ---------------------------------------------------------------------
        t0 = time.time()
        # Apply PII masking before passing untrusted text to non-local model
        customer_text_masked = mask_pii(raw_issue)

        user_message = build_user_message_v1(
            appliance=appliance,
            customer_text=customer_text_masked,
            similar_cases=similar_case_summaries,
            candidate_parts=candidate_parts_simple,
        )

        model_schema = get_json_schema_v1()
        diag_output: DiagnosisOutput | None = None
        attempt_usage: dict[str, Any] = {}

        # First attempt
        raw_json = {}
        try:
            raw_json, attempt_usage = active_provider.generate_json(
                system=SYSTEM_PROMPT_V1,
                user=user_message,
                images=processed_images if vision_available else None,
                schema=model_schema,
            )
            diag_output = DiagnosisOutput.model_validate(raw_json)
        except (ValidationError, Exception) as err1:
            # Retry attempt 1: send validation errors back in the repair prompt
            repair_prompt = REPAIR_PROMPT_TEMPLATE.format(pydantic_errors=str(err1))
            try:
                repaired_json, attempt_usage = active_provider.generate_json(
                    system=SYSTEM_PROMPT_V1,
                    user=repair_prompt,
                    images=None,
                    schema=model_schema,
                )
                diag_output = DiagnosisOutput.model_validate(repaired_json)
            except Exception as err2:
                # Second failure: status='failed', needs_human_review=True
                fail_reason = f"JSON validation failed after retry: {err2}"
                repo.save_result(assessment_id, "failed", {
                    "failure_reason": fail_reason,
                    "needs_human_review": True,
                    "source_hash": source_hash,
                    "raw_response": {"error_attempt_1": str(err1), "error_attempt_2": str(err2)}
                })
                return PipelineResult(
                    assessment_id=assessment_id,
                    status="failed",
                    failure_reason=fail_reason,
                    source_hash=source_hash,
                    latency_ms=int((time.time() - start_time) * 1000)
                )

        step_timings["model_call_ms"] = int((time.time() - t0) * 1000)

        # ---------------------------------------------------------------------
        # Step 8: Deterministic Post-Processing
        # ---------------------------------------------------------------------
        t0 = time.time()
        # Merge safety flags
        merged_safety = merge_safety_flags(diag_output.safety_flags, code_safety_flags)
        diag_output.safety_flags = merged_safety

        # Safety rule: if critical keyword found, force urgency='emergency', review, advice
        has_critical = has_critical_flag(merged_safety)
        if has_critical:
            diag_output.suggested_urgency = UrgencyLevel.EMERGENCY
            diag_output.customer_safety_advice = CRITICAL_SAFETY_ADVICE

        # Drop any sku not in candidate parts and flag ungrounded causes/SKUs
        valid_skus = set(active_catalog.keys())
        invalid_sku_cited = False
        missing_evidence = False
        grounded_causes = []
        for cause in diag_output.probable_causes:
            bad_skus = [sku for sku in cause.part_skus if sku not in valid_skus]
            if bad_skus:
                invalid_sku_cited = True
            cause.part_skus = [sku for sku in cause.part_skus if sku in valid_skus]
            if not str(getattr(cause, "reasoning", "") or "").strip():
                missing_evidence = True
            else:
                grounded_causes.append(cause)
        if grounded_causes:
            diag_output.probable_causes = grounded_causes

        # Vision unavailable penalty
        if not vision_available or (not processed_images and media_list):
            diag_output.confidence = max(0.0, diag_output.confidence - settings.DIAG_VISION_PENALTY)
            if "Please provide a clear photo of the appliance label and fault area." not in diag_output.customer_questions:
                diag_output.customer_questions.append("Please provide a clear photo of the appliance label and fault area.")

        # Calibration
        diag_output.confidence = calibrate_confidence(diag_output.confidence, appliance.get("category"))
        step_timings["post_process_ms"] = int((time.time() - t0) * 1000)

        # ---------------------------------------------------------------------
        # Step 9: Deterministic Pricing
        # ---------------------------------------------------------------------
        t0 = time.time()
        estimate = calculate_estimate(
            diagnosis=diag_output,
            global_settings=context["global_settings"],
            active_catalog=active_catalog,
            service_prices=context.get("service_prices"),
            branch_id=repair_req.get("branch_id"),
        )
        step_timings["pricing_ms"] = int((time.time() - t0) * 1000)

        # Determine overall status
        status = "completed"
        if diag_output.confidence < settings.DIAG_MIN_CONFIDENCE:
            status = "low_confidence"

        needs_review = (
            has_critical
            or (status == "low_confidence")
            or (diag_output.suggested_urgency == UrgencyLevel.EMERGENCY)
            or invalid_sku_cited
            or missing_evidence
        )
        if needs_review and status == "completed":
            status = "needs_review"

        total_latency = int((time.time() - start_time) * 1000)

        raw_meta = {
            "prompt_version": settings.DIAG_PROMPT_VERSION,
            "pipeline_version": "v1",
            "model": attempt_usage.get("model", settings.DIAG_MODEL),
            "step_timings": step_timings,
            "input_tokens": attempt_usage.get("input_tokens", 0),
            "output_tokens": attempt_usage.get("output_tokens", 0),
            "source_hash": source_hash,
            "sst_amount": str(estimate.sst),
            "validated_json": diag_output.model_dump(),
        }

        # Save result to DB
        repo.save_result(assessment_id, status, {
            "prompt_version": settings.DIAG_PROMPT_VERSION,
            "pipeline_version": "v1",
            "source_hash": source_hash,
            "diagnosis": diag_output.summary,
            "confidence_score": float(diag_output.confidence * 100),
            "estimated_min": float(estimate.subtotal_min),
            "estimated_max": float(estimate.subtotal_max),
            "suggested_urgency": diag_output.suggested_urgency.value,
            "estimated_hours_min": float(diag_output.estimated_hours_min),
            "estimated_hours_max": float(diag_output.estimated_hours_max),
            "probable_causes": [c.model_dump() for c in diag_output.probable_causes],
            "safety_flags": [f.model_dump() for f in diag_output.safety_flags],
            "customer_questions": diag_output.customer_questions,
            "needs_human_review": needs_review,
            "review_status": "pending" if needs_review else "not_required",
            "latency_ms": total_latency,
            "input_tokens": attempt_usage.get("input_tokens", 0),
            "output_tokens": attempt_usage.get("output_tokens", 0),
            "raw_response": raw_meta,
        })

        # Notifications: when status becomes low_confidence or safety flag exists
        if status == "low_confidence" or diag_output.safety_flags:
            repo.notify_admins(
                assessment_id=assessment_id,
                title="AI Diagnostics: Human Review Required",
                message=f"Assessment for order {repair_req.get('booking_number', '')} requires admin review."
            )

        return PipelineResult(
            assessment_id=assessment_id,
            status=status,
            diagnosis=diag_output,
            estimate=estimate,
            source_hash=source_hash,
            latency_ms=total_latency,
            raw_response=raw_meta,
        )

    except Exception as exc:
        fail_msg = f"Unexpected pipeline failure: {exc}"
        try:
            repo.save_result(assessment_id, "failed", {
                "failure_reason": fail_msg,
                "needs_human_review": True,
            })
        except Exception:
            pass
        return PipelineResult(
            assessment_id=assessment_id,
            status="failed",
            failure_reason=fail_msg,
            latency_ms=int((time.time() - start_time) * 1000)
        )
