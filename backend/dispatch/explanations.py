"""Generates explainable plain-language recommendation sentences strictly from the numeric breakdown."""

import logging
from typing import Any

from backend.ai.providers import get_provider

logger = logging.getLogger(__name__)


def generate_deterministic_explanation(
    full_name: str,
    breakdown: dict[str, Any],
    urgency: str | None = None,
) -> str:
    """Deterministic fallback explanation that strictly adheres to breakdown numbers."""
    parts = []
    dist = breakdown.get("distance_km")
    if dist is not None:
        parts.append(f"{dist:.1f} km away")

    skill = breakdown.get("skill_match", 0)
    if skill >= 0.8:
        parts.append("verified high skill proficiency")
    elif skill >= 0.6:
        parts.append("verified skill match")

    avail = breakdown.get("availability", 0)
    if avail >= 1.0:
        parts.append("immediately available")
    elif avail >= 0.3:
        parts.append("currently on job (busy)")

    shrunk_r = breakdown.get("shrunk_rating")
    if shrunk_r is not None and shrunk_r >= 4.7:
        parts.append(f"{shrunk_r:.2f} rating")

    workload = breakdown.get("workload", 0)
    if workload >= 0.8:
        parts.append("light daily workload")

    total_pct = int(breakdown.get("total_score", 0) * 100)

    reasons_str = ", ".join(parts) if parts else "compatible skill and coverage zone"
    urgency_tag = " [Emergency Priority]" if urgency and urgency.lower() == "emergency" else ""

    return f"Ranked #{breakdown.get('rank', 1)} ({total_pct}% match){urgency_tag}: Selected for {reasons_str}."


def generate_candidate_explanation(
    full_name: str,
    breakdown: dict[str, Any],
    urgency: str | None = None,
) -> str:
    """Generates an explainable sentence strictly adhering to the numeric breakdown.

    The LLM is strictly used ONLY to phrase the numeric breakdown into plain language.
    It never scores or alters ranks.
    """
    fallback = generate_deterministic_explanation(full_name, breakdown, urgency)

    prompt = (
        f"Generate a single sentence explaining why {full_name} is recommended.\n"
        f"Facts: distance={breakdown.get('distance_km')}km, skill={breakdown.get('skill_match'):.2f}, "
        f"availability={breakdown.get('availability'):.2f}, rating={breakdown.get('shrunk_rating')}/5.0.\n"
        f"Return JSON: {{\"explanation\": \"...\"}}"
    )

    try:
        provider = get_provider()
        res_dict, _ = provider.generate_json(
            system="You are CyberHub Dispatch Copilot. Write concise explanation for technician dispatch.",
            user=prompt,
        )
        if isinstance(res_dict, dict) and res_dict.get("explanation"):
            text = str(res_dict["explanation"]).strip()
            if len(text) > 10:
                return text
    except Exception as e:
        logger.debug(f"LLM explanation fallback invoked: {e}")

    return fallback
