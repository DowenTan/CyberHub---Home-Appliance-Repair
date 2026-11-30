# CyberHub AI Diagnostics Backend Service

Implements the multi-modal, swappable diagnostic pipeline for CyberHub.

## Configuration & Environment Variables

| Variable | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `DIAG_PROVIDER` | string | `mock` | Active LLM provider (`mock`, `ollama`, `gemini`) |
| `DIAG_MODEL` | string | `qwen2.5:latest` | Text reasoning model name |
| `DIAG_VISION_MODEL` | string | `llama3.2-vision:latest` | Vision reasoning model name |
| `DIAG_EMBED_MODEL` | string | `nomic-embed-text:latest` | Embedding model for case retrieval |
| `DIAG_TIMEOUT_S` | int | `90` | Per-request timeout in seconds |
| `DIAG_MAX_IMAGES` | int | `6` | Max processed images per assessment |
| `DIAG_MAX_RETRIES` | int | `1` | Max JSON repair retry attempts |
| `DIAG_MIN_CONFIDENCE` | float | `0.55` | Threshold below which status becomes `low_confidence` |
| `DIAG_PROMPT_VERSION`| string | `v1` | Version tag for prompt template (`v1`, `v2`, etc.) |
| `DIAG_NUM_CTX` | int | `8192` | Model context window size in tokens |
| `DIAG_VISION_PENALTY`| float | `0.15` | Confidence penalty when vision model is unavailable |
| `DIAG_ENABLED` | bool | `true` | Kill switch to pause AI processing |
| `OLLAMA_BASE_URL` | string | `http://localhost:11434` | Ollama local daemon endpoint |
| `GEMINI_API_KEY` | string | `None` | Google Gemini API key if using `gemini` provider |

---

## How to Add a New LLM Provider

1. Implement the `LLMProvider` protocol in `backend/diagnostics/providers/`:
   ```python
   from backend.diagnostics.providers.base import LLMProvider

   class CustomProvider(LLMProvider):
       def generate_json(self, system: str, user: str, images=None, schema=None):
           ...
       def embed(self, texts: list[str]) -> list[list[float]]:
           ...
       def transcribe(self, audio_bytes: bytes, language_hint=None) -> dict:
           ...
   ```

2. Register your provider in `backend/diagnostics/providers/__init__.py`:
   ```python
   elif provider == "custom":
       return CustomProvider()
   ```

3. Update `DIAG_PROVIDER=custom` in `backend/.env`.

---

## Testing

Run unit and integration tests:
```bash
pytest backend/tests/diagnostics -v
```
