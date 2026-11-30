# Data Breach Incident Response Runbook

> **Applicability**: CyberHub Platform & Operations  
> **Regulatory Reference**: Malaysian Personal Data Protection Act 2010 (PDPA) & Guidelines on Personal Data Breach Notification (PDBN)  
> **DPO Emergency Contact**: `dpo@cyberhub.my` | Escalation Hotline: +60 12-345 6789 (24/7)

---

## 1. Incident Lifecycle Overview

```
[Phase 1: Detection] ➔ [Phase 2: Containment] ➔ [Phase 3: Assessment] ➔ [Phase 4: Notification] ➔ [Phase 5: Post-Mortem]
```

---

## 2. Phase 1: Detection & Triage (Hour 0)
1. **Trigger Sources**:
   - Automated Merkle chain verification alert (`verify_audit_chain()` mismatch).
   - Anomaly detection in API rate limits / credential stuffing spikes.
   - External responsible disclosure or customer inquiry.
2. **Immediate Action**:
   - Log incident in Incident Management with timestamp, reporter, and preliminary scope.
   - Notify Data Protection Officer (DPO) and Incident Response Commander within **60 minutes**.

---

## 3. Phase 2: Immediate Containment (Hour 0 – Hour 4)
1. **Isolate Affected Systems**:
   - Revoke compromised API keys (`POST /api/api-keys/{id}/revoke`).
   - Rotate database credentials and master JWT signing keys (`docs/key-rotation-runbook.md`).
   - Block malicious egress/ingress IPs at WAF / Cloudflare perimeter.
2. **Preserve Forensic Evidence**:
   - Take snapshot of database logs and `audit_logs` before any corrective modification.
   - Compute and record SHA-256 hashes of disk/memory artifacts.

---

## 4. Phase 3: Risk Assessment (Hour 4 – Hour 24)
Evaluate:
1. **Nature of Data**: Was financial, biometric, or sensitive personal data involved?
2. **Volume**: Number of impacted Malaysian data subjects.
3. **Likelihood of Harm**: Identity theft, financial loss, fraud, or physical distress.
4. **Mitigation Factor**: Were data elements encrypted or hashed (e.g. Argon2id PINs, HMAC tokens)?

---

## 5. Phase 4: Notification Protocol (Within Statutory Window)

### A. Regulator Notification (Personal Data Protection Department - JPDP)
*Notification must occur without undue delay if the breach poses significant risk to individuals.*

**Notification Template (JPDP)**:
```text
To: Department of Personal Data Protection (Jabatan Perlindungan Data Peribadi - JPDP)
Email: aduan@pdp.gov.my
Subject: [URGENT] Personal Data Breach Notification - CyberHub Sdn. Bhd.

1. DATA CONTROLLER DETAILS:
   - Organization: CyberHub Sdn. Bhd. (Registration: 202601009999)
   - Designated DPO: Data Protection Officer (dpo@cyberhub.my / +60 3-8000 0000)

2. DESCRIPTION OF THE INCIDENT:
   - Date & Time Detected: [YYYY-MM-DD HH:MM MYT]
   - Nature of Incident: [Unauthorized access / ransomware / accidental disclosure]
   - Data Categories Affected: [Customer names, contact details, appliance records]
   - Estimated Number of Affected Data Subjects: [Count]

3. CONTAINMENT & MITIGATION MEASURES:
   - Immediate Actions Taken: [Access revoked, credentials rotated, WAF rules enforced]
   - Technical Safeguards Applied: [Passwords/PINs hashed via Argon2id, credit cards not stored]

4. RISK ASSESSMENT & PLANNED REMEDIATION:
   - Estimated risk of harm to data subjects: [Low / Medium / High]
   - Customer communication timeline: [Commenced / Scheduled]
```

---

### B. Customer / Data Subject Notification (English & Bahasa Melayu)

**English Notice**:
```text
Subject: Important Security Notice Regarding Your CyberHub Account

Dear CyberHub Customer,

We are writing to inform you of a recent security incident that may have involved some of your personal information. 

What Happened:
On [Date], our automated security monitoring detected unauthorized access to [specific component]. We immediately contained the incident and engaged our cybersecurity response team.

What Information Was Involved:
The information may have included your name, contact phone number, and service address. Please be assured that:
- Payment card numbers were NOT stored and were NOT involved.
- Passwords and security PINs are protected by modern cryptographic hashing.

What We Are Doing:
We have reinforced our access controls, rotated all internal system credentials, and reported this incident to the Personal Data Protection Department (JPDP).

What You Can Do:
Please remain vigilant against suspicious SMS or phone calls pretending to be CyberHub. We will never ask you for your account password or one-time passcodes (OTP).

If you have any questions or require assistance, please contact our Data Protection Officer at dpo@cyberhub.my.
```

**Bahasa Melayu Notice**:
```text
Subjek: Notis Keselamatan Penting Mengenai Akaun CyberHub Anda

Pelanggan CyberHub yang dihormati,

Kami ingin memaklumkan kepada anda tentang satu insiden keselamatan baru-baru ini yang mungkin melibatkan sebahagian daripada maklumat peribadi anda.

Apa Yang Berlaku:
Pada [Tarikh], sistem pemantauan keselamatan kami mengesan capaian tanpa kebenaran terhadap [komponen khusus]. Kami telah mengambil tindakan serta-merta untuk menyekat akses tersebut dan memulakan siasatan.

Maklumat Yang Terlibat:
Maklumat yang mungkin terlibat termasuk nama, nombor telefon, dan alamat servis anda. Sila ambil perhatian bahawa:
- Nombor kad pembayaran TIDAK disimpan dan TIDAK terlibat.
- Kata laluan dan PIN keselamatan dilindungi oleh penyulitan kriptografi terkini.

Tindakan Yang Telah Kami Ambil:
Kami telah memperketat kawalan capaian, menukar semua kelayakan sistem, dan memaklumkan insiden ini kepada Jabatan Perlindungan Data Peribadi (JPDP).

Tindakan Anda:
Sila berhati-hati terhadap mesej SMS atau panggilan mencurigakan yang mendakwa daripada pihak CyberHub. Pihak kami tidak akan sekali-kali meminta kata laluan atau kod OTP anda.

Sebarang pertanyaan lanjut boleh dikemukakan kepada Pegawai Perlindungan Data kami di dpo@cyberhub.my.
```

---

## 6. Phase 5: Post-Mortem & Preventative Actions (Within 14 Days)
1. Complete root-cause analysis (RCA).
2. Update internal RLS policies, WAF patterns, and test suites.
3. Submit comprehensive final report to senior management and audit committee.
