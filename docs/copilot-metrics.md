# Copilot v2 Semantic Metrics & Alerts Specification (B2)

> **Architecture Principle**: Safe semantic querying via parameterised functions — zero raw SQL execution by LLMs.

---

## 1. Metric Catalogue

| Metric Name | Parameters | Chart Type | Example Natural Language Question |
| :--- | :--- | :---: | :--- |
| `revenue_by_category` | `group_by` (category/branch/month) | `bar` | *"What was our revenue by appliance category last month?"* |
| `jobs_funnel` | `branch_id` (optional) | `donut` | *"Show me the jobs funnel breakdown for Petaling Jaya."* |
| `technician_sla` | `branch_id` (optional) | `line` | *"Which branch has the fastest average turnaround time?"* |
| `technician_utilisation` | None | `donut` | *"How many technicians are currently active vs available?"* |
| `unpaid_invoices_aging` | None | `bar` | *"How much money is overdue in unpaid invoices past 30 days?"* |
| `parts_usage_velocity` | `limit` (default 5) | `bar` | *"Which spare parts are we consuming most quickly?"* |
| `ai_diagnostic_accuracy` | None | `line` | *"What is the technician approval rate on AI diagnostics this week?"* |

---

## 2. Proactive Alert Rules (Evaluated Every 5 Minutes)

1. **`orders_waiting_too_long`**: Fired when unassigned orders exceed 30 minutes. Cooldown: 60 minutes.
2. **`certifications_expiring_soon`**: Fired when technician certifications expire within 14 days. Cooldown: 24 hours.
3. **`payment_failure_spike`**: Fired when payment gateway failures exceed 3 within an hour. Cooldown: 30 minutes.
4. **`assessment_queue_overloaded`**: Fired when AI diagnostics queue depth exceeds 20. Cooldown: 15 minutes.
5. **`technician_offline_with_active_job`**: Fired when an assigned technician goes offline mid-repair. Cooldown: 10 minutes.
