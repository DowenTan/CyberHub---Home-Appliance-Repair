# CyberHub AI Platform Upgrade (F1–F7) — Implementation Plan

## Phase 0: Reconcile Existing Codebase (`RECONCILE.md`)
Existing modules we will extend rather than replace:
- **RAG & Knowledge**: `backend/diagnostics/retrieval.py` (`RetrievalEngine`), `backend/ai/knowledge.py` (`chunk_document_text`, `ERROR_CODE_DB`), `backend/routers/ai_features.py` (`/api/ai/ask`).
- **Diagnostics**: `backend/diagnostics/` (`pipeline.py`, `preprocess.py`, `safety.py`, `pricing.py`, `calibration.py`, `outcomes.py`, `repository.py`, `schemas.py`), `backend/routers/diagnostics.py`, `Cyber_App/src/service/TechnicianJobPage.tsx`.
- **Copilot**: `backend/copilot/` (`engine.py`, `intents.py`, `llm.py`, `registry.py`), `backend/routers/ai_copilot.py`, `client/src/components/AdminCopilot.jsx`.
- **Chat Assist**: `backend/routers/chat.py`, `client/src/pages/Chats.jsx`, `client/src/components/CustomerChatSubpage.jsx`, `client/src/hooks/useSharedChat.js`.
- **Reports**: `backend/ai/executive_report.py`, `backend/ai/ops_briefing.py`, `backend/ai/kpi_explainer.py`, `backend/routers/ai_features.py`.
- **A2UI**: `backend/copilot/engine.py` (`a2ui` list), `client/src/components/AdminCopilot.jsx`.
- **Guardrails & Migrations**: `backend/core/ai_guardrails.py`, `supabase/migrations/20261110110104_ai_diagnostics.sql`, `20261110204500_ai_consent_and_calibration.sql`, `20261111010000_privacy_and_consent.sql`, `20261111023000_part_b_ai_features.sql`.

---

## Phase 1: Migrations, Guardrails, Logging & Feature Flags
### New Files
- `supabase/migrations/20261130120000_ai_platform_f1_to_f7.sql`
  - Idempotent `CREATE TABLE IF NOT EXISTS` for:
    - `public.ai_interactions` (user, role, feature, tools, sources, latency_ms, tokens_used, outcome, feedback_status, masked_input, created_at)
    - `public.ai_chat_suggestions` (thread_id, message_window, kind, label, rationale, evidence_message_ids, proposed_action, feedback, user_id, created_at)
    - `public.ai_assist_preferences` (user_id PK, enabled, updated_at)
    - `public.ai_copilot_memory` (id, user_id, role, message, expires_at = now() + 30 days, created_at)
    - `public.ai_retrieval_log` (id, query_hash, sources, user_id, search_mode, latency_ms, created_at)
    - `public.ai_feature_flags` (flag_key PK, enabled, updated_by, updated_at) seeded with `ai_diagnosis`, `copilot_plans`, `chat_assist`, `reports`
  - Guarded `pgvector` vs `tsvector` + `GIN` indexes on `ai_manual_chunks` and `ai_case_embeddings`.
  - RLS enabled on all new tables, `service_role` grants, zero `anon` access, and `super_admin` policy on `ai_interactions`.
- `backend/core/ai_logging.py` — `log_ai_interaction(...)`, `log_retrieval(...)`, `get_feature_flags()`, `set_feature_flag(...)`, `is_feature_enabled(flag)`.
- `backend/routers/ai_flags.py` — `GET /api/admin/ai/flags`, `PUT /api/admin/ai/flags/{flag_key}` (super_admin + MFA).

### Modified Files
- `backend/core/ai_guardrails.py` — extend with PII masking (`mask_pii`), expanded injection patterns (chat + manual chunk injections), output schema validator, entity-existence check helper, dangerous-advice screen, tool/role allow-lists, token & time budget wrappers with retries.
- `backend/main.py` — register `ai_flags.router`.
- `client/src/pages/Settings.jsx` — add super_admin-only AI Feature Flags toggle card (`ai_diagnosis`, `copilot_plans`, `chat_assist`, `reports`).

---

## Phase 2: Shared Retrieval Service (F1)
### New Files
- `backend/ai/rag.py` — unified `SharedRAGService` querying `ai_manual_chunks`, `ai_case_embeddings`, `spare_parts_catalog`, `repair_requests`, warranty rules, and `global_settings`; `chunk_manual_content()` (~500 tokens, 80 overlap, brand/model/page metadata); `ingest_manual()` (PDF via `pypdf` if installed or text); `pgvector` detection -> vector+keyword hybrid RRF vs Postgres `tsvector`/`ts_rank` fallback (documented in result); brand/model/category filters, minimum-score cutoff, reranking, and `ai_retrieval_log` logging (query hash, no raw PII).
- `backend/scripts/ingest_manual.py` — CLI script calling `SharedRAGService.ingest_manual()`.

### Modified Files
- `backend/diagnostics/retrieval.py` — delegate `retrieve_similar_cases` & `retrieve_manual_chunks` through `backend/ai/rag.py`.
- `backend/ai/knowledge.py` & `backend/routers/ai_features.py` — route `/api/ai/ask` through `SharedRAGService`, add `POST /api/ai/rag/ingest` and `POST /api/ai/rag/search`.

---

## Phase 3: AI Diagnosis & Technician Mobile Checklist (F2)
### Modified Files
- `backend/diagnostics/preprocess.py` — include repair request chat transcript and same-appliance historical repairs in normalized input.
- `backend/diagnostics/safety.py` — enforce stop-use advice and forced `needs_review` on gas leak, burning smell, electric shock, or water near electrics.
- `backend/diagnostics/pipeline.py` — use `SharedRAGService`, validate all cited SKUs against `spare_parts_catalog` and require non-empty evidence per cause (reject/force `needs_review` otherwise; never auto-quote on low confidence or safety flag).
- `backend/diagnostics/outcomes.py` — feed resolved outcomes back into `ai_case_embeddings` and calibration.
- `backend/routers/technician_app.py` — include read-only `ai_checklist` on `GET /technician/jobs/{id}`.
- `Cyber_App/src/service/TechnicianJobPage.tsx` — add one collapsible read-only `"AI checklist"` section with zero layout change.

---

## Phase 4: A2UI Schema & Renderer (F6)
### New Files
- `backend/ai/a2ui.py` — Pydantic `a2ui.v1` schema (`A2UIPayload`, `A2UIComponent` allow-list: `text`, `key_value_list`, `table`, `stat_cards`, `badge`, `chart`, `timeline`, `citation_list`, `form`, `choice_chips`, `action_button`, `confirm_card`, `tabs`) + HTTPS allow-list URL validator.
- `client/src/lib/a2uiValidator.js` — client-side `a2ui.v1` validator mirroring Pydantic schema, stripping unknown components, raw HTML, scripts, and non-allowlisted URLs.
- `client/src/components/A2UIRenderer.jsx` — renders all 13 allow-listed components using existing design-system classes, maps named action intents (`open_technician_form`, `open_order`, `approve_change`, `undo_change`, `send_reply_draft`, `run_report`), and supports SSE partial rendering.

### Modified Files
- `client/src/components/AdminCopilot.jsx` — integrate `<A2UIRenderer />` for `ui` (`a2ui.v1`) payloads alongside existing replies.

---

## Phase 5: Copilot Upgrades, Role Gating & Multi-Step Plans (F3)
### New Files
- `backend/copilot/memory.py` — per-user 30-day DB-backed conversation memory (`ai_copilot_memory`) with `load_memory`, `append_memory`, `clear_memory`.

### Modified Files
- `backend/copilot/intents.py` — support orders, technicians, customers, parts, pricing, certifications, dispatch, subscriptions (guarded if tables exist), and reports.
- `backend/copilot/engine.py` — filter tool list by caller role at request time; support multi-step `PLAN` cards (`PlanStep` individually approvable & reversible); route dispatch through existing `dispatch_action` path; return `{reply, ui, proposals, citations}`.
- `backend/copilot/llm.py` — use `mask_pii`, guardrails, and role-filtered tool schemas.
- `backend/routers/ai_copilot.py` — add `POST /api/admin/copilot/plan`, `DELETE /api/admin/copilot/memory`, and extend `/chat` to return `{reply, ui, proposals, citations}` + SSE streaming option.

---

## Phase 6: Chat Listening & "Offer to Help" (F4)
### New Files
- `backend/ai/chat_assist.py` — `analyze_thread_for_assist(...)`: analyses last N new messages (default 10) + linked order/customer/technician context, detects intent & entities, returns 0–3 suggestions across all 11 kinds (`suggested_reply`, `create_or_update_order`, `dispatch_recommendation`, `parts_check`, `quote_draft`, `warranty_check`, `escalate`, `schedule_change`, `summarise_thread`, `translate` [Malay/English/Chinese/Tamil], `sentiment_alert`), skips small talk, enforces per-thread rate limit & daily token budget, and degrades cleanly when model is offline.
- `backend/routers/ai_chat_assist.py` — `POST /api/ai/chat-assist`, `POST /api/ai/chat-assist/{id}/feedback`, `GET /api/ai/assist-preference`, `PUT /api/ai/assist-preference`.
- `client/src/components/ChatAssistStrip.jsx` — slim `"AI can help"` strip inside existing chat panel (debounced 10s on polling, AI assist toggle, Dismiss / Not useful feedback, pre-fills reply draft labelled as draft / order form / dispatch / Copilot proposal).

### Modified Files
- `backend/main.py` — register `ai_chat_assist.router`.
- `client/src/pages/Chats.jsx` & `client/src/components/CustomerChatSubpage.jsx` — mount `<ChatAssistStrip />`.

---

## Phase 7: Grounded Reports & Verifier (F5)
### New Files
- `backend/ai/report_verifier.py` — verifies every number in generated narrative exists in the computed SQL/Python `facts` object; rejects ungrounded numbers.
- `backend/routers/ai_reports.py` — `POST /api/admin/reports/generate` (reusing `executive_report`, `ops_briefing`, `kpi_explainer` -> facts + verified narrative + `a2ui.v1` `ui`), `GET /api/admin/reports/{id}/download?format=pdf|csv`.

### Modified Files
- `backend/main.py` — register `ai_reports.router`.
- `client/src/components/ExecutiveReportModal.jsx` (and/or `ServiceAnalytics.jsx`) — support A2UI report view + PDF/CSV download while keeping existing approval flow.

---

## Phase 8: Evaluation Harness, Docs & Deliverables
### New Files
- `backend/tests/ai_eval/` — golden datasets and pytest suite for:
  - Diagnosis accuracy & safety recall
  - Injection resistance (chat message & manual chunk)
  - Chat-assist precision
  - Report number-faithfulness
  - Role gating
- `backend/scripts/run_ai_eval.py` — evaluation runner failing below thresholds.
- `.github/workflows/ai_eval.yml` (or CI script) — runs `run_ai_eval.py`.
- `RECONCILE.md`, `CHANGES.md`, `KNOWN_RISKS.md`, and `ai-features.zip`.

---

## Phase 9: Verification & Browser Walkthrough
- Run `pytest`, `ruff`/lint, `npm --prefix client test`, `npm --prefix client run build`, `tsc -p Cyber_App/tsconfig.json --noEmit`, and `run_ai_eval.py` before & after.
- Use the browser subagent against the running dashboard for before/after screenshots of touched screens.
- Produce seeded transcripts (a)–(f) and grep proof that no AI code path writes to DB outside `copilot_apply` / existing dashboard endpoints.
