# Record of Processing Activities (ROPA) — Malaysian PDPA 2010

> **Jurisdiction**: Malaysia — Personal Data Protection Act 2010 (Act 709) & Personal Data Protection (Amendment) Act.  
> **Entity**: CyberHub Sdn. Bhd.  
> **Data Protection Officer (DPO)**: `dpo@cyberhub.my` | Tel: +60 3-8000 0000  
> **Last Updated**: November 2026  
> **Notice**: *Subject to review by qualified Malaysian legal counsel prior to commercial deployment.*

---

## 1. Overview & Scope
This Record of Processing Activities documents all personal data processing operations undertaken across the CyberHub appliance repair platform, detailing purposes, lawful bases, data flows, retention schedules, and access controls.

---

## 2. Personal Data Inventory & Processing Activities

| Data Category | Table & Columns | Specific Data Fields | Processing Purpose | Lawful Basis (PDPA) | Access Controls | Retention Period | Third-Party Flow |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Customer Identity & Contact** | `public.profiles`, `public.repair_requests` | Full name, phone number, email address, service address | Service dispatch, account management, SMS/Push notification | Performance of Contract (PDPA s.6) & Explicit Consent | Branch managers, assigned technician, customer self (RLS enforced) | Active account + 24 months post-last service | Supabase Auth, Resend (Email), Expo (Push) |
| **Appliance & Location Telemetry** | `public.appliances`, `public.repair_requests` | Brand, model, serial number, GPS coordinates, fault notes | Appliance diagnostics, optimal technician routing | Performance of Contract | Dispatchers, assigned technician | 24 months post-repair completion; GPS telemetry purged after 30 days | None (Internal database only) |
| **Diagnostic Media & Transcripts** | `public.media_assets`, `public.voice_transcripts` | Photos/videos of appliances, customer voice notes | Fault analysis, AI diagnostic assistance | Explicit Consent (`ai_consent = true`) | Customer, assigned technician, QA engineer | 90 days post-repair completion; customer may request earlier deletion | Google Cloud Vertex / Local Ollama (PII masked prior to submission) |
| **Financial & Tax Records** | `public.invoices`, `public.payments` | Billing name, subtotal, SST (8%), payment gateway reference | Billing, tax compliance, statutory reporting | Legal Obligation (Malaysian Income Tax Act 1967 s.82) | Finance admin, customer self | **7 years** (Statutory LHDN requirement); non-deletable via DSAR | Payment Gateway (FPX / Curlec / ToyyibPay) |
| **Audit & Security Telemetry** | `public.audit_logs`, `public.user_devices` | IP address, user-agent, device token, Merkle hash chain | Fraud prevention, tamper evidence, security logging | Legitimate Interest & Statutory Security Principle | DPO, Lead Security Auditor | 7 years for tamper-evident audit; 90 days for raw web access logs | None (Strictly internal) |

---

## 3. Consent Management
- **Service Consent**: Captured at signup or service request creation. Covers basic dispatch and repair fulfillment.
- **AI-Assisted Processing Consent (`ai_consent`)**: Separate, unbundled opt-in. Enables computer vision fault analysis and speech-to-text transcripts. Withdrawable at any time via Profile Settings.
- **Marketing Consent (`marketing_consent`)**: Explicit opt-in for promotional SMS, WhatsApp, or email newsletters. Default: **False (Opt-out default)**.

---

## 4. Cross-Border Data Transfers
In accordance with Section 129 of the Malaysian PDPA:
- Core databases are hosted in certified cloud regions (Singapore / Malaysia data center zone).
- Any external processing vendors (e.g. LLM inference) must adhere to Standard Contractual Clauses (SCC) and Data Processing Agreements (DPA) guaranteeing equivalent personal data protection.
- Customer PII (names, phone numbers, addresses, credit cards, NRIC) is scrubbed/masked before any external API payload dispatch.

---

## 5. Security & Safeguards (PDPA Security Principle)
1. **At-Rest Encryption**: AES-256 for all persistent database storage and object backups.
2. **In-Transit Encryption**: TLS 1.3 enforced for all client-to-API and internal service interactions.
3. **Access Partitioning**: Supabase Row-Level Security (RLS) guaranteeing multi-tenant isolation.
4. **Auditability**: Cryptographically hashed Merkle audit logging recording all modifications to sensitive records.
