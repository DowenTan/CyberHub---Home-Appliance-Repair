"""Diagnostics providers factory."""

import os
from backend.diagnostics.config import settings
from backend.diagnostics.providers.base import LLMProvider
from backend.diagnostics.providers.gemini import GeminiProvider
from backend.diagnostics.providers.mock import MockProvider
from backend.diagnostics.providers.ollama import OllamaProvider

_MOCK_INSTANCE: MockProvider | None = None


def get_mock_instance() -> MockProvider:
    global _MOCK_INSTANCE
    if _MOCK_INSTANCE is None:
        _MOCK_INSTANCE = MockProvider()
    return _MOCK_INSTANCE


def set_mock_instance(instance: MockProvider) -> None:
    global _MOCK_INSTANCE
    _MOCK_INSTANCE = instance


def get_provider(provider_type: str | None = None) -> LLMProvider:
    provider = (provider_type or os.environ.get("DIAG_PROVIDER") or settings.DIAG_PROVIDER).lower()
    if provider == "mock":
        return get_mock_instance()
    elif provider == "ollama":
        return OllamaProvider()
    elif provider == "gemini":
        return GeminiProvider()
    else:
        raise ValueError(f"Unknown diagnostics provider: {provider}")


__all__ = ["GeminiProvider", "LLMProvider", "MockProvider", "OllamaProvider", "get_provider", "set_mock_instance"]
