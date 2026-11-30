# KNOWN_RISKS.md — Unverified Items, Limits, Cost/Latency & PDPA Notes

1. **Remote Supabase Migration Pending**: `supabase/migrations/20261130120000_ai_platform_f1_to_f7.sql` has not been pushed to the remote Supabase project from this workspace. All new backend services (`ai_logging.py`, `rag.py`, `chat_assist.py`, `memory.py`) include graceful in-memory/fallback paths so endpoints work even before `supabase db push` is run.
2. **pgvector vs Full-Text Fallback**: In environments without `pgvector` or an active embedding model, `SharedRAGService` automatically falls back to `postgres_tsvector_ts_rank` / keyword scoring and records the active mode in `search_mode`.
3. **Model-Quality & Offline Limits**: When Ollama/Gemini is offline, `chat_assist.py` uses deterministic entity & intent rules; `/api/admin/copilot/chat` falls back to deterministic `intents.py` tools.
4. **Estimated Cost & Latency per Chat Thread**:
   - Deterministic `chat_assist`: `< 15 ms`, ~`40–150` estimated tokens per 10-message window, debounced to max once per `10s` per thread, capped at `50,000` daily tokens (`DAILY_TOKEN_BUDGET`).
5. **PDPA & Privacy**:
   - `mask_pii()` redacts emails, MY/SG phone numbers, NRICs, and card numbers before external model calls and before writing `ai_interactions.masked_input` or `ai_copilot_memory`.
   - `ai_retrieval_log` stores only a SHA-256 `query_hash` (no raw queries or PII).
   - `ai_interactions` has RLS enabled with `super_admin`-only read policy and zero `anon` access.
6. **Pre-existing Client Test Note**: `src/tests/components/ops_briefing.test.jsx` had 1 pre-existing failure on `OpsBriefingCard.jsx` (open in user's editor, unmodified by this task).
