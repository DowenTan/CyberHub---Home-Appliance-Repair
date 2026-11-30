"""Provider abstraction protocol for swappable LLM engines."""

from typing import Any, Protocol


class LLMProvider(Protocol):
    """Protocol for diagnostic LLM providers."""

    def generate_json(
        self,
        system: str,
        user: str,
        images: list[bytes] | None = None,
        schema: dict[str, Any] | None = None,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        """Generate structured JSON output from system and user prompts.

        Returns:
            Tuple[Dict[str, Any], Dict[str, Any]]: (parsed_response_dict, usage_metrics)
        """
        ...

    def embed(self, texts: list[str]) -> list[list[float]]:
        """Compute vector embeddings for a list of texts.

        Returns:
            List[List[float]]: List of 1024-dimensional embedding vectors.
        """
        ...

    def transcribe(
        self,
        audio_bytes: bytes,
        language_hint: str | None = None
    ) -> dict[str, Any]:
        """Transcribe speech audio into text and detect language.

        Returns:
            Dict[str, Any]: {"text": str, "language": str}
        """
        ...
