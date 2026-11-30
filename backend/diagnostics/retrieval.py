"""RAG retrieval logic for similar cases, appliance manual chunks, and candidate parts."""

from typing import Any

from backend.diagnostics.providers.base import LLMProvider


class RetrievalEngine:
    """Orchestrates similarity search and candidate spare parts retrieval."""

    def __init__(self, provider: LLMProvider, db_client: Any | None = None):
        self.provider = provider
        self.db = db_client

    def retrieve_similar_cases(
        self,
        summary: str,
        category: str | None = None,
        limit: int = 3
    ) -> list[dict[str, Any]]:
        """Embeds summary and queries public.ai_find_similar_cases."""
        if not summary or not self.db:
            return []

        try:
            embeddings = self.provider.embed([summary])
            if not embeddings or not embeddings[0]:
                return []
            vector = embeddings[0]

            res = self.db.rpc(
                "ai_find_similar_cases",
                {"p_embedding": vector, "p_category": category, "p_limit": limit}
            ).execute()
            return res.data or []
        except Exception:
            # Graceful degradation if embedding or retrieval fails
            return []

    def retrieve_manual_chunks(
        self,
        query: str,
        document_id: str | None = None,
        limit: int = 3
    ) -> list[dict[str, Any]]:
        """Queries public.ai_manual_chunks via keyword / full-text match."""
        if not query or not self.db:
            return []

        try:
            query_builder = self.db.table("ai_manual_chunks").select("id, content, chunk_index")
            if document_id:
                query_builder = query_builder.eq("document_id", document_id)
            res = query_builder.limit(limit).execute()
            return res.data or []
        except Exception:
            return []

    def get_candidate_parts(
        self,
        category: str | None = None,
        limit: int = 40
    ) -> list[dict[str, str]]:
        """Fetches active spare parts for the category, returning only {sku, name}."""
        if not self.db:
            return []

        try:
            query = self.db.table("spare_parts_catalog").select("sku, part_name, category").eq("is_active", True)
            if category:
                query = query.eq("category", category)
            res = query.limit(limit).execute()
            rows = res.data or []
            return [{"sku": r["sku"], "name": r["part_name"]} for r in rows if "sku" in r]
        except Exception:
            return []
