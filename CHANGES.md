# CHANGES.md — Files Added & Modified (F1–F7)

## New Files
- `supabase/migrations/20261130120000_ai_platform_f1_to_f7.sql`: Idempotent tables (`ai_interactions`, `ai_chat_suggestions`, `ai_assist_preferences`, `ai_copilot_memory`, `ai_retrieval_log`, `ai_feature_flags`), guarded `tsvector`/GIN indexes, RLS policies, and `service_role` grants.
- `backend/core/ai_logging.py`: Centralized PII-masked interaction logging, SHA-256 query-hash retrieval logging, and DB-backed feature flags.
- `backend/routers/ai_flags.py`: `GET /api/admin/ai/flags` and `PUT /api/admin/ai/flags/{flag_key}`.
- `backend/ai/rag.py` & `backend/scripts/ingest_manual.py`: Shared RAG service (`~500` tokens, `80` overlap, `pgvector` vs `ts_rank`, 6 sources) + CLI ingestion script.
- `backend/ai/a2ui.py`, `client/src/lib/a2uiValidator.js`, `client/src/components/A2UIRenderer.jsx`: Declarative `a2ui.v1` schema, validator, and 13-component allow-listed renderer.
- `backend/copilot/memory.py`: Per-user 30-day DB-backed Copilot conversation memory.
- `backend/ai/chat_assist.py`, `backend/routers/ai_chat_assist.py`, `client/src/components/ChatAssistStrip.jsx`: Thread listener, entity extraction, 0–3 draft suggestions, feedback, and user toggle.
- `backend/ai/report_verifier.py` & `backend/routers/ai_reports.py`: Grounded report generator (`a2ui.v1`, PDF, CSV) and number-faithfulness verifier.
- `backend/tests/ai_eval/test_ai_eval_suite.py`, `backend/scripts/run_ai_eval.py`, `.github/workflows/ai_eval.yml`: Golden evaluation harness and CI workflow.

## Modified Files
- `backend/core/ai_guardrails.py`: Added `mask_pii`, `screen_dangerous_advice`, `validate_output_schema`, `check_entities_exist`, `filter_tools_for_role`, `run_with_budget_and_retry`.
- `backend/diagnostics/retrieval.py` & `backend/routers/ai_features.py`: Routed diagnostics & `/api/ai/ask` through `SharedRAGService`; added `/api/ai/rag/ingest` and `/api/ai/rag/search`.
- `backend/diagnostics/pipeline.py`, `backend/routers/technician_app.py`, `Cyber_App/src/service/TechnicianJobPage.tsx`: Strict SKU/evidence `needs_review` gating and collapsible read-only `AI checklist` on mobile.
- `backend/copilot/engine.py`, `backend/routers/ai_copilot.py`, `client/src/components/AdminCopilot.jsx`: Role-gated tools, `build_plan`, `/plan`, `/memory`, and `a2ui.v1` rendering.
- `client/src/pages/Settings.jsx`, `client/src/pages/Chats.jsx`, `client/src/components/CustomerChatSubpage.jsx`, `backend/main.py`: Feature flag toggles in Settings, `<ChatAssistStrip />` in chats, router registrations.
