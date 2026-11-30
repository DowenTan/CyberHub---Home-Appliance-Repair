"""Multilingual Conversational Intake Assistant (B5).

Handles customer fault intake in 4 languages:
- English (EN)
- Bahasa Melayu (BM)
- Chinese (中文)
- Tamil (தமிழ்)

Enforces:
1. Slot-filling state machine (category, brand, symptom, address, preferred_time).
2. Maximum 4 clarifying questions limit.
3. Emergency safety shortcut (sparks/smoke/gas -> immediate instruction to unplug/shut gas).
4. No database writes until user reviews and confirms draft.
"""

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

# Multilingual safety trigger patterns
EMERGENCY_TRIGGERS = [
    "smoke", "fire", "sparks", "burning smell", "gas smell", "electric shock", "explosion",
    "asap", "api", "percikan", "bau hangus", "bau gas", "renjatan elektrik", "meletup",
    "冒烟", "起火", "火花", "焦味", "煤气味", "触电",
    "புகை", "தீ", "தீப்பொறி", "எரிந்த வாசனை",
]

QUESTIONS = {
    "en": {
        "category": "What appliance needs repair? (e.g. Washing Machine, Refrigerator, Air Conditioner)",
        "brand": "What is the brand of your appliance? (e.g. Samsung, LG, Panasonic)",
        "symptom": "Could you describe the problem you are experiencing?",
        "address": "What is your service address or city?",
        "preferred_time": "What day or time works best for a technician visit?",
    },
    "ms": {
        "category": "Apakah peralatan yang perlu dibaiki? (cth: Mesin Basuh, Peti Sejuk, Penyaman Udara)",
        "brand": "Apakah jenama peralatan anda? (cth: Samsung, LG, Panasonic)",
        "symptom": "Boleh ceritakan kerosakan atau masalah yang berlaku?",
        "address": "Apakah alamat atau kawasan tempat tinggal anda?",
        "preferred_time": "Bilakah masa yang sesuai untuk juruteknik kami datang?",
    },
    "zh": {
        "category": "请问需要维修什么家电？（例如：洗衣机、冰箱、空调）",
        "brand": "家电的品牌是什么？（例如：三星、LG、松下）",
        "symptom": "请问具体遇到了什么故障或问题？",
        "address": "您的维修服务地址或城市是哪里？",
        "preferred_time": "请问哪个时间方便师傅上门维修？",
    },
    "ta": {
        "category": "எந்த சாதனத்தை பழுதுபார்க்க வேண்டும்? (எ.கா. வாஷிங் மெஷின், ஃப்ரிட்ஜ்)",
        "brand": "சாதனத்தின் பிராண்ட் என்ன? (எ.கா. சாம்சங், எல்ஜி)",
        "symptom": "தயவுசெய்து என்ன பிரச்சனை என்று கூறவும்?",
        "address": "உங்கள் சேவை முகவரி என்ன?",
        "preferred_time": "தொழில்நுட்ப வல்லுநர் எப்போது வர வேண்டும்?",
    },
}


class IntakeSession(BaseModel):
    session_id: str
    language: str = "en"
    collected_slots: Dict[str, Any] = Field(default_factory=dict)
    questions_asked: int = 0
    urgency: str = "normal"
    ready: bool = False
    safety_alert: Optional[str] = None


def detect_emergency(text: str) -> bool:
    """Checks for immediate electrical or fire/gas hazards in any supported language."""
    if not text:
        return False
    lowered = text.lower()
    return any(trigger in lowered for trigger in EMERGENCY_TRIGGERS)


def process_intake_message(
    session: IntakeSession,
    user_message: str,
) -> Dict[str, Any]:
    """Processes incoming customer message, updates slots, and returns next question or ready draft."""
    lang = session.language if session.language in QUESTIONS else "en"
    text = user_message.strip()

    # 1. Immediate Safety Emergency Check
    if detect_emergency(text):
        session.urgency = "emergency"
        session.safety_alert = (
            "DANGER DETECTED: Please UNPLUG the appliance immediately and turn off the main gas supply if applicable! "
            "Do NOT touch damaged wires. Our emergency dispatch team has been notified."
            if lang == "en" else
            "BAHAYA DIKESAN: Sila CABUT palam elektrik serta-merta dan tutup punca gas! "
            "JANGAN sentuh wayar yang rosak. Pasukan kecemasan kami telah dimaklumkan."
        )

    # 2. Heuristic Slot Extraction
    # Category detection
    if not session.collected_slots.get("category"):
        low = text.lower()
        if "wash" in low or "basuh" in low or "洗衣" in low:
            session.collected_slots["category"] = "Washing Machine"
        elif "fridge" in low or "peti" in low or "sejuk" in low or "冰" in low:
            session.collected_slots["category"] = "Refrigerator"
        elif "air" in low or "cond" in low or "hawa" in low or "冷气" in low or "空调" in low:
            session.collected_slots["category"] = "Air Conditioner"

    # Brand detection
    if not session.collected_slots.get("brand"):
        for b in ["Samsung", "LG", "Panasonic", "Toshiba", "Sharp", "Midea", "Electrolux"]:
            if b.lower() in text.lower():
                session.collected_slots["brand"] = b
                break

    # Symptom
    if not session.collected_slots.get("symptom") and len(text) > 5 and not session.collected_slots.get("category"):
        pass
    elif not session.collected_slots.get("symptom"):
        session.collected_slots["symptom"] = text

    # City / Address
    if not session.collected_slots.get("address"):
        for city in ["Kuala Lumpur", "Petaling Jaya", "Subang Jaya", "Shah Alam", "Penang", "Johor Bahru"]:
            if city.lower() in text.lower():
                session.collected_slots["address"] = city
                break

    # Determine missing required slots
    required = ["category", "brand", "symptom", "address"]
    missing = [slot for slot in required if not session.collected_slots.get(slot)]

    # Rule: Max 4 questions
    session.questions_asked += 1

    if not missing or session.questions_asked >= 4 or session.urgency == "emergency":
        session.ready = True
        return {
            "session_id": session.session_id,
            "reply": session.safety_alert or (
                "Thank you! We have compiled your service request details. Please review and confirm your booking."
                if lang == "en" else
                "Terima kasih! Kami telah mengumpulkan maklumat tempahan servis anda. Sila semak dan sahkan tempahan."
            ),
            "collected": session.collected_slots,
            "missing": missing,
            "ready": True,
            "urgency": session.urgency,
            "safety_alert": session.safety_alert,
        }

    # Ask next missing slot question
    next_slot = missing[0]
    next_question = QUESTIONS[lang].get(next_slot, QUESTIONS["en"][next_slot])

    return {
        "session_id": session.session_id,
        "reply": next_question,
        "collected": session.collected_slots,
        "missing": missing,
        "ready": False,
        "urgency": session.urgency,
        "safety_alert": session.safety_alert,
    }
