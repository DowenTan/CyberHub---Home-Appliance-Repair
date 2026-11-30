# Warranty Policy Mapping & Decision Matrix (B10)

> **Authority Principle**: The deterministic eligibility engine is authoritative. In case of disagreement with an LLM suggestion, the engine verdict stands and alerts senior operations.

---

## 1. Policy Clauses & Evaluation Rules

| Warranty Type | Coverage Window | Required Documentation | Exclusions | Authoritative Clause |
| :--- | :--- | :--- | :--- | :--- |
| **Manufacturer Warranty** | 12 - 24 months from purchase | Official retailer receipt or warranty card | Physical impact, water ingress, lightning surge | `Clause 1.0` / `Clause 1.2` |
| **Repair Service Warranty** | **90 days** post-completion | Prior CyberHub booking number | Tampering by uncertified 3rd parties | `Clause 3.0` / `Clause 3.2` |
| **Extended Warranty** | Up to 36 months | Extended warranty contract ID | Commercial misuse, altered serial number | `Clause 2.0` / `Clause 4.1` |

---

## 2. Follow-Up Zero-Cost Ticket Creation
Upon claim approval (`verdict == 'approved'`), the system generates a linked follow-up repair ticket with line item amounts set to RM 0.00 (`is_warranty_covered = True`), referencing `original_repair_request_id`.
