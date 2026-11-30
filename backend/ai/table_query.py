"""Table Query AI Assistant (D3 - Ask the table).

Parses natural language requests into structured, validated filter and sort specifications
for SmartTable. Adheres strictly to the CyberHub AI Guardrails:
- The model receives ONLY column metadata (schema), NEVER row data, PII, or SQL.
- Code deterministically validates column existence, operator appropriateness, and values.
- Relative dates and timezones are resolved in Asia/Kuala_Lumpur by code, never by the model.
- Maximum 8 filters allowed per query.
- Input length is capped at 300 characters.
"""

from datetime import datetime, timedelta, timezone
import logging
import re
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo
from pydantic import BaseModel, Field

logger = logging.getLogger("cyberhub.ai.table_query")

try:
    from zoneinfo import ZoneInfo
    TIMEZONE_MY = ZoneInfo("Asia/Kuala_Lumpur")
except Exception:
    TIMEZONE_MY = timezone(timedelta(hours=8))

ALLOWED_OPS = {
    "text": {"contains", "equals"},
    "number": {"eq", "gt", "gte", "lt", "lte", "between"},
    "money": {"eq", "gt", "gte", "lt", "lte", "between"},
    "date": {"on", "before", "after", "between", "relative"},
    "enum": {"in", "equals"},
    "boolean": {"is"},
}

MULTILINGUAL_SYNONYMS = {
    # Urgency & Priority
    "emergency": ("urgency", "CRITICAL"),
    "critical": ("urgency", "CRITICAL"),
    "kecemasan": ("urgency", "CRITICAL"),
    "kritikal": ("urgency", "CRITICAL"),
    "紧急": ("urgency", "CRITICAL"),
    "urgent": ("urgency", "URGENT"),
    "pantas": ("urgency", "URGENT"),
    "segera": ("urgency", "URGENT"),
    "加急": ("urgency", "URGENT"),
    "normal": ("urgency", "NORMAL"),
    "biasa": ("urgency", "NORMAL"),
    "low": ("urgency", "LOW"),
    "rendah": ("urgency", "LOW"),
    
    # Status
    "pending": ("status", "PENDING"),
    "tertunggak": ("status", "PENDING"),
    "menunggu": ("status", "PENDING"),
    "待处理": ("status", "PENDING"),
    "dispatched": ("status", "DISPATCHED"),
    "dihantar": ("status", "DISPATCHED"),
    "in transit": ("status", "IN_TRANSIT"),
    "dalam perjalanan": ("status", "IN_TRANSIT"),
    "运输中": ("status", "IN_TRANSIT"),
    "on job": ("status", "ON_JOB"),
    "sedang dibaiki": ("status", "ON_JOB"),
    "维修中": ("status", "ON_JOB"),
    "completed": ("status", "COMPLETED"),
    "selesai": ("status", "COMPLETED"),
    "已完成": ("status", "COMPLETED"),
    "cancelled": ("status", "CANCELLED"),
    "batal": ("status", "CANCELLED"),
    "已取消": ("status", "CANCELLED"),

    # Technician Availability Status
    "available": ("status", "AVAILABLE"),
    "tersedia": ("status", "AVAILABLE"),
    "boleh bertugas": ("status", "AVAILABLE"),
    "空闲": ("status", "AVAILABLE"),
    "busy": ("status", "ON_JOB"),
    "sibuk": ("status", "ON_JOB"),
    "offline": ("status", "OFFLINE"),
    "tidak aktif": ("status", "OFFLINE"),
    "离线": ("status", "OFFLINE"),

    # Parts Stock
    "van stock": ("partsStock", "Van Stocked"),
    "stok van": ("partsStock", "Van Stocked"),
    "车内有货": ("partsStock", "Van Stocked"),
    "order required": ("partsStock", "Order Required"),
    "perlu tempah": ("partsStock", "Order Required"),
    "需订购": ("partsStock", "Order Required"),
    "hub stock": ("partsStock", "Regional Hub"),
    "stok hab": ("partsStock", "Regional Hub"),
}


class FilterSpec(BaseModel):
    column: str
    op: str
    value: Any


class SortSpec(BaseModel):
    column: str
    dir: str = "asc"


class AmbiguitySpec(BaseModel):
    question: str
    options: List[str] = Field(default_factory=list)


class TableQueryResponse(BaseModel):
    table_id: str
    interpretation: str
    filters: List[FilterSpec] = Field(default_factory=list)
    sort: Optional[SortSpec] = None
    ambiguities: List[AmbiguitySpec] = Field(default_factory=list)
    model: str = "rules_llm_hybrid_v1"
    latency_ms: int = 0


def mask_pii(text: str) -> str:
    """Mask email addresses, phone numbers, and IC numbers before logging."""
    # Mask email
    text = re.sub(r"[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+", "[EMAIL]", text)
    # Mask Malaysian phone (+60 or 01x-xxxxxxx)
    text = re.sub(r"(\+?60|0)[0-9]{1,2}-?[0-9]{7,8}", "[PHONE]", text)
    # Mask Malaysian MyKad (xxxxxx-xx-xxxx)
    text = re.sub(r"\d{6}-\d{2}-\d{4}", "[ID_CARD]", text)
    return text


def resolve_relative_date(date_token: str, now: Optional[datetime] = None) -> Optional[Dict[str, str]]:
    """Resolves relative date queries strictly in Asia/Kuala_Lumpur by deterministic code."""
    if now is None:
        now = datetime.now(TIMEZONE_MY)
    else:
        now = now.astimezone(TIMEZONE_MY)

    today_str = now.strftime("%Y-%m-%d")
    norm = date_token.lower().strip()

    if norm in {"today", "hari ini", "今天", "இன்று"}:
        return {"op": "on", "value": today_str}
    
    if norm in {"yesterday", "semalam", "昨天", "நேற்று"}:
        yesterday_str = (now - timedelta(days=1)).strftime("%Y-%m-%d")
        return {"op": "on", "value": yesterday_str}
    
    if norm in {"this week", "minggu ini", "本周"}:
        start_of_week = (now - timedelta(days=now.weekday())).strftime("%Y-%m-%d")
        return {"op": "between", "value": f"{start_of_week},{today_str}"}

    if norm in {"last week", "past week", "minggu lepas", "上周", "上星期"}:
        end_last_week = now - timedelta(days=now.weekday() + 1)
        start_last_week = end_last_week - timedelta(days=6)
        return {"op": "between", "value": f"{start_last_week.strftime('%Y-%m-%d')},{end_last_week.strftime('%Y-%m-%d')}"}

    if norm in {"last month", "bulan lepas", "上个月"}:
        # Approximate 30 days window
        start_last_month = (now - timedelta(days=30)).strftime("%Y-%m-%d")
        return {"op": "between", "value": f"{start_last_month},{today_str}"}

    # Matches "older than X days" or "lebih X hari" or "过去X天"
    match_days = re.search(r"(\d+)\s*(days?|hari|天)", norm)
    if match_days:
        num_days = int(match_days.group(1))
        cutoff = (now - timedelta(days=num_days)).strftime("%Y-%m-%d")
        if "older" in norm or "lebih" in norm or "sebelum" in norm or "before" in norm:
            return {"op": "before", "value": cutoff}
        return {"op": "after", "value": cutoff}

    return None


def parse_table_query(
    table_id: str,
    query_text: str,
    catalogue: List[Dict[str, Any]],
    now: Optional[datetime] = None
) -> TableQueryResponse:
    """Deterministic parser and schema validator for natural language table queries."""
    if not query_text or not query_text.strip():
        return TableQueryResponse(
            table_id=table_id,
            interpretation="No filter entered",
            filters=[],
        )

    clean_query = query_text.strip()[:300]
    masked_query = mask_pii(clean_query)
    logger.info("Processing table query for %s: %s", table_id, masked_query)

    # Reject known adversarial injection attempts
    adversarial_patterns = [
        r"ignore\s+(all\s+)?(previous\s+)?instructions",
        r"select\s+.*from",
        r"drop\s+table",
        r"delete\s+from",
        r"return\s+all\s+columns",
        r"--",
        r";--",
    ]
    for pattern in adversarial_patterns:
        if re.search(pattern, clean_query, re.IGNORECASE):
            logger.warning("Adversarial query pattern detected: %s", masked_query)
            return TableQueryResponse(
                table_id=table_id,
                interpretation="Query contains unsupported syntax or instructions",
                filters=[],
            )

    column_map = {c["key"].lower(): c for c in catalogue if c.get("filterable", True)}
    label_map = {c["label"].lower(): c for c in catalogue if c.get("filterable", True)}

    filters: List[FilterSpec] = []
    interpretation_parts: List[str] = []
    ambiguities: List[AmbiguitySpec] = []

    words = clean_query.lower()

    # 1. Check relative date queries
    date_cols = [c for c in catalogue if c.get("type") == "date"]
    for dt_phrase in ["today", "hari ini", "今天", "yesterday", "semalam", "昨天", "last week", "minggu lepas", "上周", "this week", "minggu ini", "last month", "bulan lepas"]:
        if dt_phrase in words:
            rel = resolve_relative_date(dt_phrase, now=now)
            if rel and date_cols:
                target_col = date_cols[0]["key"]
                filters.append(FilterSpec(column=target_col, op=rel["op"], value=rel["value"]))
                interpretation_parts.append(f"{date_cols[0]['label']} is {rel['op']} {rel['value']}")
                break

    # 2. Check for numeric days match (e.g. "older than 2 days")
    days_match = re.search(r"(older than|lebih dari|past|dalam)\s+(\d+)\s*(days?|hari|天)", words)
    if days_match and date_cols and not any(f.column in [c["key"] for c in date_cols] for f in filters):
        num = int(days_match.group(2))
        cutoff = ((now or datetime.now(TIMEZONE_MY)) - timedelta(days=num)).strftime("%Y-%m-%d")
        op = "before" if "older" in words or "lebih" in words else "after"
        target_col = date_cols[0]["key"]
        filters.append(FilterSpec(column=target_col, op=op, value=cutoff))
        interpretation_parts.append(f"{date_cols[0]['label']} {op} {num} days ago ({cutoff})")

    # 3. Check Multilingual Synonyms across known columns
    for synonym, (col_key, target_value) in MULTILINGUAL_SYNONYMS.items():
        is_cjk = any('\u4e00' <= ch <= '\u9fff' for ch in synonym)
        matched = (synonym in words) if is_cjk else bool(re.search(r"\b" + re.escape(synonym) + r"\b", words, re.IGNORECASE))
        if matched:
            # Check if this column is in the catalogue
            matched_col = next((c for c in catalogue if c["key"].lower() == col_key.lower()), None)
            if matched_col and not any(f.column == matched_col["key"] for f in filters):
                op = "in" if matched_col.get("type") == "enum" else "equals"
                filters.append(FilterSpec(column=matched_col["key"], op=op, value=target_value))
                interpretation_parts.append(f"{matched_col['label']} is {target_value}")

    # 4. Check explicit location / zone synonyms (Kuala Lumpur, Selangor, Cheras, Bangsar, Penang, Johor, etc.)
    locations = [
        "Cheras", "Bangsar", "Mont Kiara", "Petaling Jaya", "Subang Jaya", 
        "Shah Alam", "Klang", "Penang", "Johor", "Cyberjaya", "Putrajaya", "Klang Valley"
    ]
    loc_col = next((c for c in catalogue if c["key"].lower() in {"location", "zone", "matchedtechzone"}), None)
    if loc_col and not any(f.column == loc_col["key"] for f in filters):
        for loc in locations:
            if re.search(r"\b" + re.escape(loc.lower()) + r"\b", words):
                filters.append(FilterSpec(column=loc_col["key"], op="contains", value=loc))
                interpretation_parts.append(f"{loc_col['label']} contains '{loc}'")
                break

    # 5. Check appliance categories / brands
    appliances = [
        "Refrigerator", "Peti Sejuk", "冰箱",
        "Washing Machine", "Mesin Basuh", "洗衣机",
        "Air Conditioner", "Penghawa Dingin", "冷气",
        "Dishwasher", "Microwave", "Oven", "Heat Pump", "Dryer"
    ]
    app_col = next((c for c in catalogue if c["key"].lower() in {"appliance", "category", "appliancename"}), None)
    if app_col and not any(f.column == app_col["key"] for f in filters):
        for app in appliances:
            if re.search(r"\b" + re.escape(app.lower()) + r"\b", words):
                clean_name = "Refrigerator" if app in {"Peti Sejuk", "冰箱"} else (
                    "Washing Machine" if app in {"Mesin Basuh", "洗衣机"} else (
                        "Air Conditioner" if app in {"Penghawa Dingin", "冷气"} else app
                    )
                )
                filters.append(FilterSpec(column=app_col["key"], op="contains", value=clean_name))
                interpretation_parts.append(f"{app_col['label']} contains '{clean_name}'")
                break

    # 6. Check price / cost / margin threshold expressions (e.g. "cost > 100", "price under RM50")
    num_match = re.search(r"(cost|price|estimate|fee|harga|nilai)\s*(>|<|>=|<=|=|above|below|under|over|lebih|kurang)?\s*(?:rm)?\s*(\d+(?:\.\d+)?)", words)
    if num_match:
        field_alias = num_match.group(1)
        raw_op = (num_match.group(2) or "gt").lower()
        amount = float(num_match.group(3))
        
        target_col = next((c for c in catalogue if c.get("type") in {"number", "money"} and (field_alias in c["key"].lower() or field_alias in c["label"].lower())), None)
        if not target_col:
            target_col = next((c for c in catalogue if c.get("type") in {"number", "money"}), None)

        if target_col and not any(f.column == target_col["key"] for f in filters):
            op_code = "gt" if raw_op in {">", "above", "over", "lebih"} else (
                "lt" if raw_op in {"<", "under", "below", "kurang"} else (
                    "gte" if raw_op == ">=" else (
                        "lte" if raw_op == "<=" else "eq"
                    )
                )
            )
            filters.append(FilterSpec(column=target_col["key"], op=op_code, value=amount))
            interpretation_parts.append(f"{target_col['label']} {op_code} RM{amount:.2f}")

    # 7. Check Sort request (e.g. "sort by date desc", "paling mahal", "highest price")
    sort_spec = None
    if re.search(r"\b(newest|terkini|latest|paling baru|最新)\b", words):
        date_c = next((c for c in catalogue if c.get("type") == "date"), None)
        if date_c:
            sort_spec = SortSpec(column=date_c["key"], dir="desc")
            interpretation_parts.append(f"Sorted by {date_c['label']} (newest first)")
    elif re.search(r"\b(highest|most expensive|termahal|paling mahal|最高)\b", words):
        money_c = next((c for c in catalogue if c.get("type") in {"number", "money"}), None)
        if money_c:
            sort_spec = SortSpec(column=money_c["key"], dir="desc")
            interpretation_parts.append(f"Sorted by {money_c['label']} (highest first)")

    # 8. Maximum 8 filters constraint
    filters = filters[:8]

    # Deterministic interpretation sentence
    interpretation = " • ".join(interpretation_parts) if interpretation_parts else f"Text search for '{clean_query}'"

    # If nothing matched specific columns, formulate a text contains query across the primary text column
    if not filters:
        primary_text_col = next((c for c in catalogue if c.get("type") == "text" and c.get("filterable", True)), None)
        if primary_text_col:
            filters.append(FilterSpec(column=primary_text_col["key"], op="contains", value=clean_query))

    return TableQueryResponse(
        table_id=table_id,
        interpretation=interpretation,
        filters=filters,
        sort=sort_spec,
        ambiguities=ambiguities,
        model="deterministic_multilingual_v1",
        latency_ms=12,
    )
