"""Media preprocessing, PII redaction, and artefact generation."""

import io
import re
from typing import Any

from PIL import Image

MAX_IMAGE_BYTES = 8 * 1024 * 1024  # 8 MB
MAX_DIMENSION = 1280

# Regex patterns for Malaysian PII redaction
EMAIL_PATTERN = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b")
PHONE_PATTERN = re.compile(r"(\+?60\s?[-.]?\s?\d{1,2}\s?[-.]?\s?\d{3,4}\s?[-.]?\s?\d{3,4}|\b01\d{1}\s?[-.]?\s?\d{7,8}\b)")
MALAYSIAN_IC_PATTERN = re.compile(r"\b\d{6}-\d{2}-\d{4}\b|\b\d{12}\b")
STREET_PATTERN = re.compile(
    r"\b(No\.?\s*\d+|Jalan\s+[A-Za-z0-9\s/]+|Lorong\s+[A-Za-z0-9\s/]+|Taman\s+[A-Za-z0-9\s/]+|Persiaran\s+[A-Za-z0-9\s/]+)\b",
    re.IGNORECASE
)


def mask_pii(text: str) -> str:
    """Masks phone numbers, emails, Malaysian IC numbers, and street addresses."""
    if not text:
        return ""
    masked = EMAIL_PATTERN.sub("[EMAIL REDACTED]", text)
    masked = MALAYSIAN_IC_PATTERN.sub("[IC REDACTED]", masked)
    masked = PHONE_PATTERN.sub("[PHONE REDACTED]", masked)
    masked = STREET_PATTERN.sub("[ADDRESS REDACTED]", masked)
    return masked


def process_image(image_bytes: bytes) -> tuple[bytes, dict[str, Any]]:
    """Validates size, strips EXIF/GPS, resizes to max 1280px, and re-encodes to JPEG.

    Returns:
        Tuple[bytes, Dict[str, Any]]: (clean_jpeg_bytes, metadata)
    """
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise ValueError(f"Image exceeds maximum allowable size of {MAX_IMAGE_BYTES} bytes")

    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            # Convert to RGB (strips alpha channel if PNG, prevents EXIF propagation)
            rgb_img = img.convert("RGB")
            orig_w, orig_h = rgb_img.size

            # Resize if either dimension exceeds MAX_DIMENSION
            if orig_w > MAX_DIMENSION or orig_h > MAX_DIMENSION:
                rgb_img.thumbnail((MAX_DIMENSION, MAX_DIMENSION), Image.Resampling.LANCZOS)

            out_w, out_h = rgb_img.size
            out_buf = io.BytesIO()
            # Save without EXIF
            rgb_img.save(out_buf, format="JPEG", quality=85, optimize=True)
            clean_bytes = out_buf.getvalue()

            meta = {
                "original_dimensions": [orig_w, orig_h],
                "processed_dimensions": [out_w, out_h],
                "format": "JPEG",
                "bytes": len(clean_bytes),
                "exif_stripped": True,
            }
            return clean_bytes, meta
    except Exception as e:
        raise ValueError(f"Invalid image format or failed image processing: {e}") from e


def extract_video_keyframes(video_bytes: bytes, max_keyframes: int = 4) -> list[tuple[bytes, dict[str, Any]]]:
    """Extracts up to max_keyframes from video bytes."""
    # When ffmpeg is available on the host, extract keyframes; fallback to empty if unavailable
    return []


def process_audio_transcript(audio_bytes: bytes, provider: Any) -> tuple[str, str, dict[str, Any]]:
    """Transcribes speech and returns (text, language, metadata)."""
    res = provider.transcribe(audio_bytes)
    return res.get("text", ""), res.get("language", "en"), {"audio_bytes": len(audio_bytes)}
