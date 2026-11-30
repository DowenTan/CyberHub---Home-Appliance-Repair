# Smart Dispatch: Technician Scoring & Weights Specification

This document details the multi-factor scoring model, exclusion rules, urgency shifts, and fairness constraints implemented in `backend/dispatch/`.

---

## 1. Scoring Factors & Weights

Every term is deterministically normalized to the range `[0.0, 1.0]`. The composite score is a linear combination bounded between `0.0` and `1.0`.

| Factor | Base Weight | Emergency Weight | Formula / Normalization | Description |
| :--- | :---: | :---: | :--- | :--- |
| **`skill_match`** | **0.30** | **0.30** | `proficiency / 5.0` | Verified skill proficiency matching required skill/category. |
| **`proximity`** | **0.20** | **0.35** *(+0.15)* | `max(0, 1 - (distance_km / 40.0))` | Linear distance decay to 0 at 40 km. Uses live GPS if ≤15 min old, else zone centroid. |
| **`availability`** | **0.15** | **0.15** | `available = 1.0`, `busy = 0.3` | Current availability status; offline or scheduled conflict is hard-excluded. |
| **`workload`** | **0.10** | **0.00** *(−0.10)* | `max(0, 1 - (jobs_today / 6))` | Fewer open/accepted jobs today yields higher score. |
| **`rating`** | **0.10** | **0.05** *(−0.05)* | `shrunk_rating / 5.0` | Bayesian shrinkage toward prior mean (4.50) if completed jobs < 10. |
| **`cert_validity`** | **0.05** | **0.05** | `valid = 1.0`, `missing = 0.5`, `expired = 0.0` | Verified non-expired certificate for category. |
| **`reliability`** | **0.10** | **0.10** | `accepted_offers / total_offers` | 60-day offer acceptance rate (prior 0.90 if no prior offers). |
| **TOTAL** | **1.00** | **1.00** | $\sum (w_i \times s_i)$ | Strictly normalized composite score. |

---

## 2. Hard Exclusion Criteria

Technicians meeting any of the following conditions are strictly excluded from dispatch ranking (score = 0.0, filtered out):
1. **Not Dispatchable**: `is_dispatchable is False`.
2. **Offline / On Leave**: `availability_status in ('offline', 'on_leave')`.
3. **Missing Verified Skill**: No verified skill matching the order's `required_skill_id` or appliance category.
4. **Calendar Conflict**: Active overlapping slot at the scheduled appointment window.
5. **Expired Safety Certifications**: Expired certifications for hazardous categories (HVAC / R-32 refrigerant, electrical wireman, gas).
6. **Fairness Cap Exceeded**: Weekly jobs count exceeds 1.4× the branch weekly average (unless urgency is `emergency`).

---

## 3. Rating Shrinkage (Empirical Bayes)

For technicians with fewer than 10 completed jobs, raw ratings (e.g. 1 review of 5.0) are shrunk toward the company-wide prior mean:

$$\text{shrunk\_rating} = \frac{(\text{raw\_rating} \times n) + (\mu_0 \times m)}{n + m}$$

- Prior mean $\mu_0 = 4.50$
- Prior weight $m = 5.0$
- $n = \text{completed\_jobs}$

Technicians with $n \ge 10$ use their direct empirical average rating.

---

## 4. Auto-Offer Cascade & Timeouts

- Auto-offers create a `job_assignments` record with `assignment_status = 'offered'`.
- The technician has a strict **10-minute response deadline** (`response_deadline_at = now() + 10m`).
- If unanswered past the deadline, `expire_unanswered_offers` marks the offer as `'expired'` and automatically cascades to candidate #2.
