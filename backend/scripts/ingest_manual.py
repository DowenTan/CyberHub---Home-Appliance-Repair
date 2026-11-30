"""CLI script to ingest PDF or text service manuals via SharedRAGService."""

import argparse
from pathlib import Path
from backend.ai.rag import SharedRAGService


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest a service manual into CyberHub RAG.")
    parser.add_argument("--file", required=True, help="Path to PDF or text manual")
    parser.add_argument("--title", required=True, help="Document title")
    parser.add_argument("--brand", default=None)
    parser.add_argument("--model", default=None)
    parser.add_argument("--category", default=None)
    args = parser.parse_args()

    path = Path(args.file)
    svc = SharedRAGService()
    if path.suffix.lower() == ".pdf":
        res = svc.ingest_manual(
            title=args.title,
            pdf_bytes=path.read_bytes(),
            brand=args.brand,
            model=args.model,
            category=args.category,
        )
    else:
        res = svc.ingest_manual(
            title=args.title,
            content=path.read_text(encoding="utf-8", errors="replace"),
            brand=args.brand,
            model=args.model,
            category=args.category,
        )
    print(res)


if __name__ == "__main__":
    main()
