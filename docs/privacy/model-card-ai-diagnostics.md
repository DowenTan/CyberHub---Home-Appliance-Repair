# AI Model Card: Automated Appliance Diagnostics & Copilot

> **System Name**: CyberHub Vision & Multimodal Diagnostic Assistant  
> **Model Version**: `cyberhub-diag-v1.4` (Gemini 1.5 Pro / Ollama Llama 3 Fine-tuned on Repair Logs)  
> **Date**: November 2026  
> **Governance Lead**: Lead AI Engineer & Data Protection Officer (`dpo@cyberhub.my`)

---

## 1. Intended Use & Domain
- **Primary Use**: Assisting certified technicians and customers in identifying home appliance malfunctions (washing machines, refrigerators, air conditioners, microwaves) from uploaded photos, audio error codes, and symptoms.
- **Out of Scope**: 
  - Medical or automotive diagnostic predictions.
  - Fully automated billing or quote finalization without technician sign-off.
  - Automated technician performance penalties or disciplinary decisions.

---

## 2. Mandatory Human Oversight & Disclosure Principle
> **Statutory Safeguard**: No automated decision affecting prices, customer refunds, or technician commission penalties may be executed without explicit human verification.

### Standard Disclosure Text (Required on all AI UI Surfaces)
```text
"AI-assisted estimate, confirmed by a certified CyberHub technician."
```
*(In Bahasa Melayu: "Anggaran bantuan AI, disahkan oleh juruteknik bertauliah CyberHub.")*

---

## 3. Data & Training Grounding
- **Training Corpus**: De-identified historical service repair tickets (2023–2026), manufacturer technical schematics, error code databases.
- **PII Scrubbing**: Regex and NER token sanitizers strip all customer names, phone numbers, home addresses, and credit card patterns before vector ingestion or external model invocation.
- **Consent Gate**: Diagnostic ingestion strictly checks `ai_consent = true`. If consent is revoked, raw media is processed solely by a human technician.

---

## 4. Known Failure Modes & Limitations
1. **Low-Light / Blurry Imagery**: Error code detection drops from 94% to 58% on out-of-focus LED panels.
2. **Audio Acoustic Ambiguity**: Ambient kitchen background noise can produce false compressor knock detection.
3. **Regional Appliance Variants**: Obsolete or grey-market unbranded appliances may lack accurate spare part schematics.

---

## 5. Security & Safety Evaluation
- **Adversarial Robustness**: Evaluated against automated prompt injection attacks (e.g., attempts to force zero-cost repairs or dump system prompts).
- **Audit Logging**: Every AI prediction, confidence score, raw prompt hash, and human technician override is logged into `public.ai_decision_logs`.
