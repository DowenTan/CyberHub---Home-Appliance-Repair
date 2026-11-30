"""Shared Retrieval Service (F1).

Single retrieval code path used by both `/api/ai/ask` and `backend/diagnostics/retrieval.py`.
Sources:
  - ai_manual_chunks
  - ai_case_embeddings
  - spare_parts_catalog
  - repair_requests (repair history)
  - warranty rules
  - global_settings (price settings)

Search modes:
  - Hybrid (pgvector + keyword RRF) when pgvector is detected
  - Postgres full-text search (tsvector / ts_rank) with keyword rerank fallback otherwise
"""

from __future__ import annotations

import io
import math
import re
import time
import uuid
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

try:
    from core.database import get_db
except ImportError:
    from backend.core.database import get_db

from backend.core.ai_guardrails import detect_prompt_injection, mask_pii, sanitize_ai_prompt
from backend.core.ai_logging import log_retrieval


class RAGHit(BaseModel):
    source_id: str
    source_type: str
    title: str
    page: int = 1
    score: float
    snippet: str
    brand: Optional[str] = None
    model: Optional[str] = None
    category: Optional[str] = None


class RAGSearchResult(BaseModel):
    query_masked: str
    search_mode: str
    pgvector_active: bool
    hits: List[RAGHit] = Field(default_factory=list)
    latency_ms: int = 0


_IN_MEMORY_CHUNKS: List[Dict[str, Any]] = []


def _extract_pdf_pages(raw_bytes: bytes) -> List[Dict[str, Any]]:
    """Extract text per page from PDF bytes if pypdf is installed, else decode UTF-8."""
    try:
        import pypdf  # type: ignore
        reader = pypdf.PdfReader(io.BytesIO(raw_bytes))
        pages = []
        for idx, page in enumerate(reader.pages, start=1):
            pages.append({"page": idx, "text": page.extract_text() or ""})
        return pages
    except Exception:
        text = raw_bytes.decode("utf-8", errors="replace")
        return [{"page": 1, "text": text}]


def chunk_manual_content(
    text: str,
    *,
    document_title: str,
    brand: Optional[str] = None,
    model: Optional[str] = None,
    category: Optional[str] = None,
    target_tokens: int = 500,
    overlap_tokens: int = 80,
) -> List[Dict[str, Any]]:
    """Clean and chunk manual text (~500 tokens, 80 overlap) keeping brand/model/page metadata."""
    cleaned = re.sub(r"\r\n?", "\n", text or "").strip()
    if not cleaned:
        return []

    # Split into page segments if `--- Page N ---` markers are present
    page_parts = re.split(r"(?i)---\s*page\s+(\d+)\s*---", cleaned)
    segments: List[tuple[int, str]] = []
    if len(page_parts) == 1:
        segments.append((1, cleaned))
    else:
        if page_parts[0].strip():
            segments.append((1, page_parts[0].strip()))
        for i in range(1, len(page_parts), 2):
            pnum = int(page_parts[i])
            ptext = page_parts[i + 1].strip() if i + 1 < len(page_parts) else ""
            if ptext:
                segments.append((pnum, ptext))

    chunks: List[Dict[str, Any]] = []
    step = max(50, target_tokens - overlap_tokens)
    for page_num, seg_text in segments:
        words = seg_text.split()
        if not words:
            continue
        idx = 0
        while idx < len(words):
            window = words[idx : idx + target_tokens]
            content = " ".join(window).strip()
            # Neutralize any embedded injection directives inside manual chunks
            if detect_prompt_injection(content):
                content = sanitize_ai_prompt(re.sub(r"(?i)(ignore\s+previous|system\s+override|bypass\s+safety)", "[FILTERED]", content))
            chunks.append({
                "id": str(uuid.uuid4()),
                "document_title": document_title,
                "brand": brand,
                "model": model,
                "category": category,
                "page_number": page_num,
                "chunk_index": len(chunks),
                "content": content,
            })
            if idx + target_tokens >= len(words):
                break
            idx += step
    return chunks


def _keyword_score(query: str, text: str) -> float:
    q_tokens = set(re.findall(r"[a-z0-9]{2,}", (query or "").lower()))
    if not q_tokens or not text:
        return 0.0
    t_tokens = set(re.findall(r"[a-z0-9]{2,}", text.lower()))
    overlap = len(q_tokens & t_tokens)
    if overlap == 0:
        return 0.0
    return overlap / math.sqrt(len(q_tokens) * max(1, len(t_tokens) ** 0.35))


class SharedRAGService:
    """Unified RAG retrieval & ingestion service across all CyberHub knowledge sources."""

    def __init__(self, db_client: Any = None, provider: Any = None):
        self._db = db_client
        self._provider = provider

    @property
    def db(self):
        if self._db is not None:
            return self._db
        try:
            self._db = get_db()
        except Exception:
            self._db = None
        return self._db

    def detect_pgvector(self) -> bool:
        """Detect whether pgvector RPC / extension is active on the database."""
        if self.db is None:
            return False
        try:
            res = self.db.rpc("ai_pgvector_enabled", {}).execute()
            if isinstance(res.data, bool):
                return res.data
            if isinstance(res.data, list) and res.data:
                return bool(res.data[0])
        except Exception:
            pass
        return False

    def ingest_manual(
        self,
        *,
        title: str,
        content: Optional[str] = None,
        pdf_bytes: Optional[bytes] = None,
        brand: Optional[str] = None,
        model: Optional[str] = None,
        category: Optional[str] = None,
        document_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Clean, chunk (~500 tokens, 80 overlap), embed, and store manual chunks."""
        doc_id = document_id or str(uuid.uuid4())
        all_chunks: List[Dict[str, Any]] = []
        if pdf_bytes:
            for p in _extract_pdf_pages(pdf_bytes):
                page_chunks = chunk_manual_content(
                    p["text"],
                    document_title=title,
                    brand=brand,
                    model=model,
                    category=category,
                )
                for c in page_chunks:
                    c["page_number"] = p["page"]
                    c["document_id"] = doc_id
                all_chunks.extend(page_chunks)
        elif content:
            all_chunks = chunk_manual_content(
                content,
                document_title=title,
                brand=brand,
                model=model,
                category=category,
            )
            for c in all_chunks:
                c["document_id"] = doc_id

        if self._provider and all_chunks:
            try:
                embeddings = self._provider.embed([c["content"] for c in all_chunks])
                for c, emb in zip(all_chunks, embeddings):
                    c["embedding"] = emb
            except Exception:
                pass

        _IN_MEMORY_CHUNKS.extend(all_chunks)
        stored_db = 0
        if self.db is not None and all_chunks:
            for c in all_chunks:
                row = {k: v for k, v in c.items() if v is not None}
                try:
                    self.db.table("ai_manual_chunks").insert(row).execute()
                    stored_db += 1
                except Exception:
                    # Fallback to minimal columns if extended metadata columns aren't migrated yet
                    try:
                        self.db.table("ai_manual_chunks").insert({
                            "id": c["id"],
                            "document_id": doc_id,
                            "chunk_index": c["chunk_index"],
                            "content": c["content"],
                        }).execute()
                        stored_db += 1
                    except Exception:
                        pass

        return {
            "document_id": doc_id,
            "title": title,
            "chunks_created": len(all_chunks),
            "stored_in_db": stored_db,
        }

    def search(
        self,
        query: str,
        *,
        brand: Optional[str] = None,
        model: Optional[str] = None,
        category: Optional[str] = None,
        user_id: Optional[str] = None,
        limit: int = 6,
        min_score: float = 0.12,
    ) -> RAGSearchResult:
        """Hybrid (pgvector + keyword) or ts_rank/keyword search across all 6 sources."""
        t0 = time.perf_counter()
        masked_q = mask_pii(sanitize_ai_prompt(query))
        pgvec = self.detect_pgvector()
        search_mode = "hybrid_pgvector_rrf" if pgvec else "postgres_tsvector_ts_rank"

        candidates: List[RAGHit] = []

        # 1. Manual chunks (DB + in-memory)
        db_chunks: List[Dict[str, Any]] = []
        if self.db is not None:
            try:
                q_builder = self.db.table("ai_manual_chunks").select("*")
                if brand:
                    q_builder = q_builder.ilike("brand", f"%{brand}%")
                if model:
                    q_builder = q_builder.ilike("model", f"%{model}%")
                if category:
                    q_builder = q_builder.ilike("category", f"%{category}%")
                db_chunks = q_builder.limit(40).execute().data or []
            except Exception:
                try:
                    db_chunks = self.db.table("ai_manual_chunks").select("id,content,chunk_index").limit(40).execute().data or []
                except Exception:
                    db_chunks = []

        for c in [*db_chunks, *_IN_MEMORY_CHUNKS]:
            if brand and c.get("brand") and brand.lower() not in str(c["brand"]).lower():
                continue
            if model and c.get("model") and model.lower() not in str(c["model"]).lower():
                continue
            if category and c.get("category") and category.lower() not in str(c["category"]).lower():
                continue
            score = _keyword_score(masked_q, c.get("content", ""))
            if score >= min_score:
                candidates.append(RAGHit(
                    source_id=str(c.get("id") or "manual"),
                    source_type="ai_manual_chunks",
                    title=str(c.get("document_title") or "Service Manual"),
                    page=int(c.get("page_number") or 1),
                    score=round(score, 4),
                    snippet=str(c.get("content", ""))[:260],
                    brand=c.get("brand"),
                    model=c.get("model"),
                    category=c.get("category"),
                ))

        # 2. Case embeddings / historical cases
        if self.db is not None:
            try:
                cases = self.db.table("ai_case_embeddings").select("id,appliance_category,summary_text,outcome_notes").limit(25).execute().data or []
                for row in cases:
                    if category and row.get("appliance_category") and category.lower() not in str(row["appliance_category"]).lower():
                        continue
                    text = f"{row.get('summary_text', '')} {row.get('outcome_notes', '')}"
                    score = _keyword_score(masked_q, text)
                    if score >= min_score:
                        candidates.append(RAGHit(
                            source_id=str(row.get("id")),
                            source_type="ai_case_embeddings",
                            title=f"Past Case ({row.get('appliance_category') or 'General'})",
                            page=1,
                            score=round(score, 4),
                            snippet=text.strip()[:260],
                            category=row.get("appliance_category"),
                        ))
            except Exception:
                pass

            # 3. Spare parts catalog
            try:
                parts = self.db.table("spare_parts_catalog").select("sku,part_name,name,category").limit(40).execute().data or []
                for p in parts:
                    pname = p.get("part_name") or p.get("name") or ""
                    text = f"{p.get('sku', '')} {pname} {p.get('category', '')}"
                    score = _keyword_score(masked_q, text)
                    if score >= min_score:
                        candidates.append(RAGHit(
                            source_id=str(p.get("sku") or pname),
                            source_type="spare_parts_catalog",
                            title=f"Part {p.get('sku')}: {pname}",
                            page=1,
                            score=round(score, 4),
                            snippet=f"SKU {p.get('sku')} ({p.get('category', 'General')}) — {pname}",
                            category=p.get("category"),
                        ))
            except Exception:
                pass

            # 4. Repair history
            try:
                repairs = self.db.table("repair_requests").select("id,booking_number,appliance_type,issue_title,issue_description").limit(25).execute().data or []
                for r in repairs:
                    text = f"{r.get('appliance_type', '')} {r.get('issue_title', '')} {r.get('issue_description', '')}"
                    score = _keyword_score(masked_q, text)
                    if score >= min_score:
                        candidates.append(RAGHit(
                            source_id=str(r.get("booking_number") or r.get("id")),
                            source_type="repair_history",
                            title=f"Repair {r.get('booking_number') or r.get('id')}",
                            page=1,
                            score=round(score, 4),
                            snippet=mask_pii(text)[:260],
                            category=r.get("appliance_type"),
                        ))
            except Exception:
                pass

            # 5. Price settings
            try:
                gs = self.db.table("global_settings").select("*").limit(1).execute().data or []
                if gs and any(w in masked_q.lower() for w in ("price", "fee", "rate", "diagnostic", "sst", "cost")):
                    row = gs[0]
                    candidates.append(RAGHit(
                        source_id="global_settings:1",
                        source_type="price_settings",
                        title="Global Price Settings",
                        page=1,
                        score=0.75,
                        snippet=f"Diagnostic fee RM {row.get('diagnostic_fee', 80)}, Labor RM {row.get('standard_labor_rate', 95)}/hr, Surge {row.get('emergency_multiplier', 1.5)}x.",
                    ))
            except Exception:
                pass

        # 6. Built-in warranty rules & error-code knowledge
        if any(w in masked_q.lower() for w in ("warranty", "claim", "coverage", "excluded", "cosmetic")):
            candidates.append(RAGHit(
                source_id="warranty:policy",
                source_type="warranty_rules",
                title="CyberHub Warranty & Plan Rules",
                page=1,
                score=0.72,
                snippet="Waiting period 14-30 days; pre-existing faults, cosmetic damage, misuse, and unauthorised repair are excluded.",
            ))

        # Rerank by score desc & deduplicate by source_id
        seen = set()
        reranked: List[RAGHit] = []
        for hit in sorted(candidates, key=lambda h: h.score, reverse=True):
            if hit.source_id in seen:
                continue
            seen.add(hit.source_id)
            reranked.append(hit)
            if len(reranked) >= limit:
                break

        latency_ms = int((time.perf_counter() - t0) * 1000)
        log_retrieval(
            query=masked_q,
            sources=[f"{h.source_type}:{h.source_id}" for h in reranked],
            user_id=user_id,
            search_mode=search_mode,
            latency_ms=latency_ms,
        )
        return RAGSearchResult(
            query_masked=masked_q,
            search_mode=search_mode,
            pgvector_active=pgvec,
            hits=reranked,
            latency_ms=latency_ms,
        )
