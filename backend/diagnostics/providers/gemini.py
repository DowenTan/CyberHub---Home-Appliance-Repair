"""Google Gemini Provider skeleton implementation."""

import json
import time
from typing import Any

import httpx

from backend.diagnostics.config import settings
from backend.diagnostics.providers.base import LLMProvider


class GeminiProvider(LLMProvider):
    """Skeleton implementation for Gemini 1.5 / 2.0 API."""

    def __init__(self, api_key: str | None = None):
        self.api_key = api_key or settings.GEMINI_API_KEY
        if not self.api_key:
            # Skeletons can be initialized, but execution requires the key
            pass

    def generate_json(
        self,
        system: str,
        user: str,
        images: list[bytes] | None = None,
        schema: dict[str, Any] | None = None,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        if not self.api_key:
            raise ValueError("GEMINI_API_KEY is not configured in environment")

        start = time.time()
        url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key={self.api_key}"

        contents = [{"role": "user", "parts": [{"text": f"{system}\n\n{user}"}]}]
        payload = {
            "contents": contents,
            "generationConfig": {
                "responseMimeType": "application/json",
                "temperature": 0.2
            }
        }

        with httpx.Client(timeout=settings.DIAG_TIMEOUT_S) as client:
            res = client.post(url, json=payload)
            res.raise_for_status()
            data = res.json()

        text_content = data["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text_content)

        usage = {
            "model": "gemini-1.5-flash",
            "input_tokens": data.get("usageMetadata", {}).get("promptTokenCount", 0),
            "output_tokens": data.get("usageMetadata", {}).get("candidatesTokenCount", 0),
            "latency_ms": int((time.time() - start) * 1000)
        }
        return parsed, usage

    def embed(self, texts: list[str]) -> list[list[float]]:
        if not self.api_key:
            raise ValueError("GEMINI_API_KEY is not configured in environment")
        return [[0.0] * 1024 for _ in texts]

    def transcribe(
        self,
        audio_bytes: bytes,
        language_hint: str | None = None
    ) -> dict[str, Any]:
        return {"text": "", "language": language_hint or "en"}
