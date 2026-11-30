# Sub-Processor & Vendor Privacy Management

> **Standard**: Malaysian Personal Data Protection Act 2010 (PDPA) & ISO/IEC 27001 / SOC 2  
> **Entity**: CyberHub Sdn. Bhd.

---

## 1. Authorized Sub-Processors

| Sub-Processor | Service Provided | Personal Data Processed | Processing Location | Data Transfer Safeguards / DPA Status |
| :--- | :--- | :--- | :--- | :--- |
| **Supabase Inc.** | Managed PostgreSQL database, Storage, Auth | User profiles, repair tickets, audit logs, invoices | Singapore / AWS ap-southeast-1 | Executed DPA; SOC 2 Type II certified; AES-256 encryption at rest |
| **Resend Inc.** | Transactional service emails | Customer email, first name, invoice link | US-East / EU | Executed DPA with Standard Contractual Clauses (SCC) |
| **Expo (650 Industries)** | Mobile push notifications | Device push tokens, service status alerts | Global CDN / US | Executed DPA; no customer financial data transmitted |
| **Google Cloud (Vertex AI)** | Multimodal diagnostic inference | Appliance images, error codes, audio files (PII scrubbed) | Singapore / US Central | Enterprise Cloud DPA; zero customer data retained for base model training |
| **Curlec / ToyyibPay / Stripe** | Hosted payment gateway (FPX / e-wallets) | Billing name, email, payment reference (No raw card data) | Malaysia / Singapore | Bank Negara Malaysia registered / PCI-DSS Level 1 compliant |

---

## 2. PII Masking Architecture
Before any diagnostic data is dispatched to an external model API:
1. Names and phone numbers are stripped via regex sanitization in `backend/core/logging_filter.py`.
2. Image EXIF metadata (specifically GPS coordinates and camera serial numbers) is stripped at upload in `backend/routers/media.py`.
3. Account numbers and NRIC numbers are redacted.
