# Multilingual Conversational Intake Assistant (B5)

> **Languages Supported**: English (EN), Bahasa Melayu (BM), Chinese (中文), Tamil (தமிழ்)  
> **Target Intake Channels**: Mobile app, Web Chat Widget, WhatsApp Business API adapter

---

## 1. Conversation Lifecycle & Rules
1. **Slot Filling Machine**: Collects 5 core slots (`category`, `brand`, `symptom`, `address`, `preferred_time`).
2. **Strict Question Budget**: Maximum **4 clarifying questions** total. If slots are still missing after 4 turns, the assistant halts and presents the partial draft for manual form completion.
3. **Critical Safety Shortcut**: Immediate redirection on mention of burning, smoke, gas leaks, or electrical shock — instructs the customer to unplug and mark ticket as `emergency`.
4. **Draft-Only Safeguard**: Never automatically books appointments into the database without explicit user confirmation of the summary card.
