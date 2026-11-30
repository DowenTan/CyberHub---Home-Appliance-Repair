"""Configuration management for CyberHub AI Diagnostics using Pydantic Settings."""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_PATH = Path(__file__).resolve().parent.parent / ".env"


class DiagnosticsSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ENV_PATH),
        env_file_encoding="utf-8",
        extra="ignore"
    )

    DIAG_PROVIDER: str = "mock"
    DIAG_MODEL: str = "qwen2.5:latest"
    DIAG_VISION_MODEL: str = "llama3.2-vision:latest"
    DIAG_EMBED_MODEL: str = "nomic-embed-text:latest"
    DIAG_TIMEOUT_S: int = 90
    DIAG_MAX_IMAGES: int = 6
    DIAG_MAX_RETRIES: int = 1
    DIAG_MIN_CONFIDENCE: float = 0.55
    DIAG_PROMPT_VERSION: str = "v1"
    DIAG_NUM_CTX: int = 8192
    DIAG_VISION_PENALTY: float = 0.15
    DIAG_ENABLED: bool = True
    EMBEDDING_DIM: int = 1024

    # Calibration & Blending Weights (A7 specification)
    CALIBRATION_MIN_SAMPLES: int = 200
    CALIBRATION_WEIGHT_MODEL: float = 0.60
    CALIBRATION_WEIGHT_RETRIEVAL: float = 0.25
    CALIBRATION_WEIGHT_EVIDENCE: float = 0.15

    # External Provider endpoints and credentials
    OLLAMA_BASE_URL: str = "http://localhost:11434"
    GEMINI_API_KEY: str | None = None


settings = DiagnosticsSettings()
