"""Customer Communication Intelligence: Sentiment, Triage & Reply Drafting (B6).

Provides:
1. Message classification (sentiment, topics, urgency, spam).
2. Safety and legal escalation detection.
3. Grounded reply draft generation (strictly prohibiting unauthorized refund promises).
"""

import re
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

ESCALATION_PATTERNS = [
    re.compile(r"\b(lawyer|sue|legal action|court|tribunal|police report|kpdnhep)\b", re.I),
    re.compile(r"\b(scam|fraud|cheat|thief|stealing|penipu)\b", re.I),
    re.compile(r"\b(threat|kill|harm|harass|curse)\b", re.I),
]

TOPIC_PATTERNS = {
    "delay": [r"late", r"delay", r"lambat", r"wait", r"tunggu", r"pending", r"reschedule"],
    "price": [r"expensive", r"mahal", r"cost", r"harga", r"quotation", r"overcharge"],
    "technician_behaviour": [r"rude", r"kasar", r"attitude", r"polite", r"unprofessional"],
    "repair_quality": [r"broken again", r"rosak lagi", r"leak", r"still not working", r"tak boleh guna"],
    "warranty": [r"warranty", r"jaminan", r"claim"],
    "billing": [r"invoice", r"receipt", r"resit", r"tax", r"sst"],
}


class MessageClassification(BaseModel):
    sentiment: str  # positive, neutral, negative
    topics: List[str]
    urgency: str    # low, normal, high
    is_spam: bool
    escalated_to_human: bool
    escalation_reason: Optional[str] = None
    suggested_action: str


def classify_customer_message(text: str) -> MessageClassification:
    """Deterministic, robust classification of customer interaction text."""
    low = text.lower().strip()

    # 1. Check for legal or severe escalation
    for pattern in ESCALATION_PATTERNS:
        if pattern.search(low):
            return MessageClassification(
                sentiment="negative",
                topics=["other"],
                urgency="high",
                is_spam=False,
                escalated_to_human=True,
                escalation_reason=f"Escalation trigger detected matching legal/hazard pattern: {pattern.pattern}",
                suggested_action="Route to Senior Customer Relations Manager immediately.",
            )

    # 2. Check for spam
    if re.search(r"\b(casino|crypto|loan|pinjaman|viagra|win money)\b", low):
        return MessageClassification(
            sentiment="neutral",
            topics=["other"],
            urgency="low",
            is_spam=True,
            escalated_to_human=False,
            suggested_action="Auto-archive spam message.",
        )

    # 3. Topic extraction
    matched_topics = []
    for topic, keywords in TOPIC_PATTERNS.items():
        if any(re.search(kw, low) for kw in keywords):
            matched_topics.append(topic)
    if not matched_topics:
        matched_topics = ["other"]

    # 4. Sentiment scoring
    positives = ["thank", "good", "great", "excellent", "terima kasih", "bagus", "cepat", "fast", "satisfied"]
    negatives = ["angry", "bad", "terrible", "worst", "kecewa", "marah", "poor", "unacceptable", "broken"]

    pos_count = sum(1 for w in positives if w in low)
    neg_count = sum(1 for w in negatives if w in low)

    if neg_count > pos_count or "delay" in matched_topics or "repair_quality" in matched_topics:
        sentiment = "negative"
        urgency = "high" if neg_count >= 2 or "repair_quality" in matched_topics else "normal"
    elif pos_count > neg_count:
        sentiment = "positive"
        urgency = "low"
    else:
        sentiment = "neutral"
        urgency = "normal"

    return MessageClassification(
        sentiment=sentiment,
        topics=matched_topics,
        urgency=urgency,
        is_spam=False,
        escalated_to_human=False,
        suggested_action="Draft standard polite response for customer support review.",
    )


def generate_draft_reply(
    customer_name: str,
    message_text: str,
    classification: MessageClassification,
    tone: str = "friendly",
    language: str = "en",
) -> Dict[str, Any]:
    """Generates an initial drafted response with strict refusal of unauthorized refund promises."""
    if classification.escalated_to_human:
        return {
            "draft_text": None,
            "escalated": True,
            "notice": "Drafting disabled: Message is escalated for senior human management review.",
        }

    greeting = f"Hi {customer_name}," if language == "en" else f"Hai {customer_name},"
    disclaimer = "[AI Draft — Review and approve before sending]"

    if "delay" in classification.topics:
        body = (
            "Thank you for contacting CyberHub. We sincerely apologize for the delay in your repair schedule. "
            "Our operations team is actively following up with your assigned technician to expedite the visit."
            if language == "en" else
            "Terima kasih kerana menghubungi CyberHub. Kami memohon maaf atas kelewatan jadual servis anda. "
            "Pihak operasi kami sedang menyemak status juruteknik anda bagi mempercepatkan urusan."
        )
    elif "price" in classification.topics:
        body = (
            "Thank you for reaching out. Our diagnostic estimates and spare part pricing follow standard manufacturer rates. "
            "Please note that all quotes are confirmed with you by our certified technician before any work proceeds."
        )
    else:
        body = (
            "Thank you for your message. We have received your inquiry and our support team will update you shortly."
            if language == "en" else
            "Terima kasih atas mesej anda. Pihak khidmat pelanggan kami akan menghubungi anda sebentar lagi."
        )

    draft = f"{disclaimer}\n\n{greeting}\n\n{body}\n\nBest regards,\nCyberHub Customer Care"
    return {
        "draft_text": draft,
        "escalated": False,
        "classification": getattr(classification, "model_dump", getattr(classification, "dict"))(),
        "disclaimer": disclaimer,
    }
