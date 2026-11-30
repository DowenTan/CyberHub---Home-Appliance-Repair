# Knowledge Base & Service Manual RAG Architecture (B3)

> **Grounding Principle**: The model answers ONLY from retrieved manual chunks. If evidence is insufficient, it strictly returns *"Not found in the available manuals"*. Hallucinating torque specs, wiring colors, or safety thresholds is prohibited.

---

## 1. Document Ingestion Pipeline
1. **Extraction**: PDF text extraction with OCR fallback for scanned diagrams.
2. **Chunking**: Heading/paragraph aware splitting (500-800 tokens, 80-token overlap).
3. **Metadata Indexing**: Each chunk stores `document_id`, `brand`, `model`, `page_number`, and `section_heading`.

---

## 2. Hybrid Retrieval (RRF)
- Combines pgvector semantic similarity (`top_k=30`) and PostgreSQL `tsvector` full-text search (`top_k=30`).
- Fused using Reciprocal Rank Fusion:
  
$$RRF\_score(d) = \sum_{m \in \{dense, sparse\}} \frac{1}{60 + rank_m(d)}$$

---

## 3. Safety Guardrails & Mandatory Certifications
- **Mains Voltage (240V)**: Appends electrical discharge warning.
- **Gas / LPG Systems**: Requires verified Gas Certification.
- **R-32 / R-410A Refrigerant**: Requires EPA/DOE refrigerant handling certificate.
