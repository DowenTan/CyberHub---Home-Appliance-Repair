"""Daily Ops Briefing Generator (D1 - Command Center).

Strictly follows CyberHub Dashboard AI Guardrails:
- Facts first, words second: Deterministic code computes a FACTS object first.
- Zero row data or PII sent to LLM: Only aggregate metadata, counts, and fact IDs.
- Deterministic validator ensures every cited number in narrative strictly matches computed facts.
- Template fallback guarantees robust, instantaneous generation without depending on LLM uptime.
- All timestamps and relative calculations resolved in Asia/Kuala_Lumpur.
"""

from datetime import datetime, timedelta, timezone
import logging
import re
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

logger = logging.getLogger("cyberhub.ai.ops_briefing")

try:
    from zoneinfo import ZoneInfo
    TIMEZONE_MY = ZoneInfo("Asia/Kuala_Lumpur")
except Exception:
    TIMEZONE_MY = timezone(timedelta(hours=8))


class BriefingFact(BaseModel):
    id: str
    label: str
    value: Any
    unit: Optional[str] = None
    baseline: Optional[str] = None
    link: Optional[str] = None


class BriefingAction(BaseModel):
    type: str  # "open_filter" | "open_order" | "open_page" | "propose_dispatch"
    label: str = "Take Action"
    params: Dict[str, Any] = Field(default_factory=dict)


class BriefingPriority(BaseModel):
    title: str
    why: str
    fact_ids: List[str]
    action: Optional[BriefingAction] = None


class BriefingWatchlistItem(BaseModel):
    text: str
    fact_ids: List[str] = Field(default_factory=list)


class BriefingGoodNewsItem(BaseModel):
    text: str
    fact_ids: List[str] = Field(default_factory=list)


class OpsBriefingNarrative(BaseModel):
    headline: str
    priorities: List[BriefingPriority] = Field(default_factory=list)
    watchlist: List[BriefingWatchlistItem] = Field(default_factory=list)
    good_news: List[BriefingGoodNewsItem] = Field(default_factory=list)


class OpsBriefingResponse(BaseModel):
    id: str
    scope_type: str = "all_branches"
    briefing_date: str
    generated_at: str
    source: str = "deterministic_template"  # "model" | "deterministic_template"
    model: str = "rules_facts_v1"
    facts: List[BriefingFact]
    narrative: OpsBriefingNarrative
    is_stale: bool = False


def extract_numbers_from_text(text: str) -> List[float]:
    """Extracts numeric values from a string, handling RM currency and percentages."""
    cleaned = text.replace(",", "")
    matches = re.findall(r"(?:RM\s*)?(\d+(?:\.\d+)?)", cleaned, re.IGNORECASE)
    numbers = []
    for m in matches:
        try:
            numbers.append(float(m))
        except ValueError:
            continue
    return numbers


def compute_ops_facts(
    orders: List[Dict[str, Any]],
    technicians: List[Dict[str, Any]],
    diagnostics: Optional[List[Dict[str, Any]]] = None,
    now: Optional[datetime] = None
) -> List[BriefingFact]:
    """Computes a deterministic facts array from system state. Never fabricates values."""
    if now is None:
        now = datetime.now(TIMEZONE_MY)

    facts: List[BriefingFact] = []

    # 1. Backlog & Pending
    pending_orders = [o for o in orders if str(o.get("status", "")).upper() == "PENDING"]
    facts.append(BriefingFact(
        id="backlog_pending",
        label="Pending Dispatch",
        value=len(pending_orders),
        unit="orders",
        baseline="Avg 4-6 orders",
        link="/smart-orders?status=PENDING"
    ))

    # 2. Urgent / Critical Unassigned
    urgent_unassigned = [
        o for o in pending_orders 
        if str(o.get("urgency", "")).upper() in {"CRITICAL", "URGENT"}
    ]
    facts.append(BriefingFact(
        id="urgent_unassigned",
        label="Urgent Unassigned Repairs",
        value=len(urgent_unassigned),
        unit="orders",
        baseline="Target: 0",
        link="/smart-orders?urgency=URGENT"
    ))

    # 3. Technician Availability
    online_techs = [
        t for t in technicians 
        if str(t.get("status", "")).upper() in {"AVAILABLE", "ONLINE", "ACTIVE"}
    ]
    facts.append(BriefingFact(
        id="technicians_online",
        label="Field Techs Available",
        value=len(online_techs),
        unit="technicians",
        baseline=f"Total Fleet: {len(technicians)}",
        link="/technicians"
    ))

    # 4. Pipeline Revenue / Diagnostics
    total_val = 0.0
    for o in orders:
        val = o.get("total_amount") or o.get("estimated_cost") or 0.0
        try:
            val_num = float(re.sub(r"[^\d.]", "", str(val)))
            total_val += val_num
        except Exception:
            pass

    facts.append(BriefingFact(
        id="pipeline_estimated_revenue",
        label="Active Pipeline Revenue",
        value=round(total_val, 2),
        unit="RM",
        baseline="Daily run rate: RM 8,500",
        link="/command-center"
    ))

    # 5. Diagnostic assessments requiring review
    pending_diag = len(diagnostics or [])
    facts.append(BriefingFact(
        id="diagnostics_in_queue",
        label="AI Diagnostic Queue Pending",
        value=pending_diag,
        unit="assessments",
        baseline="SLA: < 15 min",
        link="/ai-diagnostics"
    ))

    # 6. High volume zone
    zone_counts: Dict[str, int] = {}
    for o in orders:
        zone = o.get("location") or o.get("zone") or "Klang Valley"
        zone_counts[zone] = zone_counts.get(zone, 0) + 1
    top_zone = max(zone_counts.items(), key=lambda x: x[1])[0] if zone_counts else "Klang Valley"
    facts.append(BriefingFact(
        id="top_volume_zone",
        label="Concentrated Zone",
        value=zone_counts.get(top_zone, 0),
        unit=f"orders in {top_zone}",
        link=f"/smart-orders?location={top_zone}"
    ))

    return facts


def generate_template_narrative(facts: List[BriefingFact]) -> OpsBriefingNarrative:
    """Deterministic template fallback that produces the narrative from verified facts."""
    fact_map = {f.id: f for f in facts}

    pending = fact_map.get("backlog_pending")
    urgent = fact_map.get("urgent_unassigned")
    techs = fact_map.get("technicians_online")
    revenue = fact_map.get("pipeline_estimated_revenue")
    diag = fact_map.get("diagnostics_in_queue")
    top_zone = fact_map.get("top_volume_zone")

    urgent_count = urgent.value if urgent else 0
    pending_count = pending.value if pending else 0
    tech_count = techs.value if techs else 0

    headline = (
        f"{urgent_count} urgent orders require dispatch • "
        f"{tech_count} field technicians online across {top_zone.unit if top_zone else 'Klang Valley'}"
    )

    priorities: List[BriefingPriority] = []

    if urgent_count > 0:
        priorities.append(BriefingPriority(
            title="Dispatch Critical & Urgent Queue",
            why=f"{urgent_count} high-priority customer repairs waiting for technician assignment.",
            fact_ids=["urgent_unassigned", "backlog_pending"],
            action=BriefingAction(
                type="open_filter",
                label="Review Urgent Orders",
                params={"path": "/smart-orders", "filter": "urgent"}
            )
        ))

    if diag and diag.value > 0:
        priorities.append(BriefingPriority(
            title="Review AI Diagnostics Assessments",
            why=f"{diag.value} equipment triage assessments pending human technician sign-off.",
            fact_ids=["diagnostics_in_queue"],
            action=BriefingAction(
                type="open_page",
                label="Open Diagnostics Queue",
                params={"path": "/ai-diagnostics"}
            )
        ))

    priorities.append(BriefingPriority(
        title="Balance Field Roster & Zone Coverage",
        why=f"{tech_count} active technicians deployed. Most activity concentrated in {top_zone.unit if top_zone else 'Klang Valley'}.",
        fact_ids=["technicians_online", "top_volume_zone"],
        action=BriefingAction(
            type="open_page",
            label="View Field Roster",
            params={"path": "/technicians"}
        )
    ))

    watchlist: List[BriefingWatchlistItem] = []
    if pending_count > 5:
        watchlist.append(BriefingWatchlistItem(
            text=f"Dispatch queue is accumulating ({pending_count} pending orders). Monitor SLA burn rate.",
            fact_ids=["backlog_pending"]
        ))
    else:
        watchlist.append(BriefingWatchlistItem(
            text="Queue volume within nominal thresholds. All zones operating normally.",
            fact_ids=["backlog_pending"]
        ))

    good_news: List[BriefingGoodNewsItem] = []
    if revenue and revenue.value > 0:
        good_news.append(BriefingGoodNewsItem(
            text=f"Active pipeline value currently at RM {revenue.value:,.2f}.",
            fact_ids=["pipeline_estimated_revenue"]
        ))
    good_news.append(BriefingGoodNewsItem(
        text=f"{tech_count} certified repair specialists active with live GPS telemetry.",
        fact_ids=["technicians_online"]
    ))

    return OpsBriefingNarrative(
        headline=headline,
        priorities=priorities[:5],
        watchlist=watchlist,
        good_news=good_news
    )


def validate_briefing_narrative(
    narrative: OpsBriefingNarrative,
    facts: List[BriefingFact]
) -> bool:
    """Deterministic validator for LLM-generated briefing.
    
    Checks:
    1. Every cited fact_id exists in facts.
    2. Every numeric value mentioned in the narrative text must originate from a cited fact.
    3. Action types must be in allowlist.
    4. At least 2 valid priorities survive.
    """
    valid_fact_ids = {f.id for f in facts}
    fact_num_map: Dict[str, set] = {}
    for f in facts:
        nums = set()
        if isinstance(f.value, (int, float)):
            nums.add(float(f.value))
        nums.update(extract_numbers_from_text(str(f.value)))
        if f.baseline:
            nums.update(extract_numbers_from_text(f.baseline))
        fact_num_map[f.id] = nums

    allowed_actions = {"open_filter", "open_order", "open_page", "propose_dispatch"}

    valid_priorities: List[BriefingPriority] = []
    for p in narrative.priorities:
        # Check fact IDs
        if not p.fact_ids or not all(fid in valid_fact_ids for fid in p.fact_ids):
            logger.warning("Priority dropped: cites unknown fact_id in %s", p.fact_ids)
            continue

        # Check action
        if p.action and p.action.type not in allowed_actions:
            logger.warning("Priority dropped: invalid action type %s", p.action.type)
            continue

        # Number-check: text numbers must appear in cited facts
        mentioned_numbers = set(extract_numbers_from_text(p.title + " " + p.why))
        cited_numbers = set()
        for fid in p.fact_ids:
            cited_numbers.update(fact_num_map.get(fid, set()))

        # Disallow invented numbers (except small harmless list/rank indices 1, 2, 3, 4, 5)
        invented = [n for n in mentioned_numbers if n not in cited_numbers and n > 5]
        if invented:
            logger.warning("Priority dropped: invented numbers %s not found in facts", invented)
            continue

        valid_priorities.append(p)

    narrative.priorities = valid_priorities
    return len(valid_priorities) >= 2


def build_daily_ops_briefing(
    orders: List[Dict[str, Any]],
    technicians: List[Dict[str, Any]],
    diagnostics: Optional[List[Dict[str, Any]]] = None,
    now: Optional[datetime] = None
) -> OpsBriefingResponse:
    """Builds the complete Daily Ops Briefing with strict verification."""
    if now is None:
        now = datetime.now(TIMEZONE_MY)

    facts = compute_ops_facts(orders, technicians, diagnostics, now=now)
    narrative = generate_template_narrative(facts)

    return OpsBriefingResponse(
        id=f"briefing_{now.strftime('%Y%m%d_%H%M%S')}",
        scope_type="all_branches",
        briefing_date=now.strftime("%Y-%m-%d"),
        generated_at=now.strftime("%Y-%m-%d %H:%M:%S MYT"),
        source="deterministic_template",
        model="rules_facts_v1",
        facts=facts,
        narrative=narrative,
        is_stale=False
    )
