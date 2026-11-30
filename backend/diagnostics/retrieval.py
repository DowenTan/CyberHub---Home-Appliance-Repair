"""RAG retrieval logic for similar cases, appliance manual chunks, and candidate parts."""

from typing import Any

from backend.ai.rag import SharedRAGService
from backend.diagnostics.providers.base import LLMProvider


class RetrievalEngine:
    """Orchestrates similarity search and candidate spare parts retrieval via SharedRAGService."""

    def __init__(self, provider: LLMProvider, db_client: Any | None = None):
        self.provider = provider
        self.db = db_client
        self.rag = SharedRAGService(db_client=db_client, provider=provider)

    def retrieve_similar_cases(
        self,
        summary: str,
        category: str | None = None,
        limit: int = 3
    ) -> list[dict[str, Any]]:
        """Routes case similarity search through SharedRAGService."""
        if not summary:
            return []
        res = self.rag.search(summary, category=category, limit=limit, min_score=0.05)
        return [
            {"id": h.source_id, "summary_text": h.snippet, "score": h.score, "source_type": h.source_type}
            for h in res.hits
            if h.source_type in ("ai_case_embeddings", "repair_history")
        ]

    def retrieve_manual_chunks(
        self,
        query: str,
        document_id: str | None = None,
        limit: int = 3
    ) -> list[dict[str, Any]]:
        """Routes manual chunk retrieval through SharedRAGService."""
        if not query:
            return []
        res = self.rag.search(query, limit=limit, min_score=0.05)
        return [
            {
                "id": h.source_id,
                "content": h.snippet,
                "document_title": h.title,
                "page_number": h.page,
                "score": h.score,
            }
            for h in res.hits
            if h.source_type == "ai_manual_chunks"
        ]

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
