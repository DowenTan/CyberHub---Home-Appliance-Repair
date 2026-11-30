# RECONCILE.md — Existing AI & Platform Inventory

| Area | Existing Files | Reconciled Action |
|---|---|---|
| RAG & Knowledge | `backend/diagnostics/retrieval.py`, `backend/ai/knowledge.py`, `backend/routers/ai_features.py` (`/api/ai/ask`) | Unified under `backend/ai/rag.py` (`SharedRAGService`) with `pgvector` detection + `tsvector`/`ts_rank` fallback and `ai_retrieval_log`. |
| Diagnostics | `backend/diagnostics/` (`pipeline.py`, `safety.py`, `pricing.py`, `calibration.py`, `outcomes.py`, `repository.py`), `backend/routers/diagnostics.py`, `Cyber_App/src/service/TechnicianJobPage.tsx` | Extended in-place with strict SKU/evidence grounding, `needs_review` enforcement, and a collapsible read-only `AI checklist` section on mobile. |
| Copilot | `backend/copilot/` (`engine.py`, `intents.py`, `llm.py`), `backend/routers/ai_copilot.py`, `client/src/components/AdminCopilot.jsx` | Added `backend/copilot/memory.py` (30-day TTL), role-filtered tool allow-lists, multi-step `build_plan`, and `/plan` + `/memory` routes. |
| Chat & Assist | `backend/routers/chat.py`, `client/src/pages/Chats.jsx`, `client/src/components/CustomerChatSubpage.jsx` | Added `backend/ai/chat_assist.py`, `backend/routers/ai_chat_assist.py`, and slim `ChatAssistStrip.jsx` (10s debounce on existing polling, no new realtime channel). |
| Reports | `backend/ai/executive_report.py`, `backend/ai/ops_briefing.py`, `backend/ai/kpi_explainer.py` | Added `backend/ai/report_verifier.py` and `backend/routers/ai_reports.py` (`/generate`, `/download?format=pdf|csv`) with `a2ui.v1` output. |
| A2UI | Legacy `a2ui` blocks in `backend/copilot/engine.py` & `AdminCopilot.jsx` | Added `backend/ai/a2ui.py` (`a2ui.v1`), `client/src/lib/a2uiValidator.js`, and `client/src/components/A2UIRenderer.jsx`. |
| Guardrails & DB | `backend/core/ai_guardrails.py`, `supabase/migrations/20261110110104..20261111023000` | Extended `ai_guardrails.py`, added `ai_logging.py`, `ai_flags.py`, and idempotent migration `20261130120000_ai_platform_f1_to_f7.sql`. |
