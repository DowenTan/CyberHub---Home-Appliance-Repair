"""CyberHub AI Diagnostics Engine.

Provides an automated, idempotent diagnostic and quoting pipeline with swappable LLM providers,
deterministic pricing, multilingual safety verification, and retrieval-augmented generation.
"""

from backend.diagnostics.pipeline import run_assessment

__all__ = ["run_assessment"]
