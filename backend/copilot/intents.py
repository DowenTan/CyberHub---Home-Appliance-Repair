"""Fast, deterministic commands. They work with no AI model running and map straight onto tools."""
import re
from typing import Optional, Tuple

SKU = r"(prt-\d{3,4})"
TECH = r"\b((?:tech|t)-[a-z0-9]+(?:-[a-z0-9]+)*)\b"
ORDER = r"\b(ord-\d{3,6}|ch-[a-z0-9]{3,})\b"
NUM = r"(\d+(?:\.\d+)?)"

Call = Tuple[str, dict]


EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
PHONE = re.compile(r"(?<![\w+])((?:\+?60[\s-]?|0)1\d[\s-]?\d{3,4}[\s-]?\d{4})(?!\d)")
ADD_TECH = [
    re.compile(r"\b(?:add|create|register|onboard|hire|recruit|enrol|enroll)\s+(?P<name>.*?)\s+(?:as\s+(?:an?\s+|our\s+)?(?:new\s+)?(?:field\s+)?(?:tech(?:nician)?|t)s?|to\s+(?:the\s+|our\s+)?(?:technicians?|t))\b", re.I),
    re.compile(r"\b(?:add|create|register|onboard)\s+(?:an?\s+)?(?:new\s+)?(?:field\s+)?(?:technician|tech|t)\s*(?:with\s+)?(?:full_?name|name[d:]?|called)?\s*[:=]?\s*(?P<name>.*)", re.I),
    re.compile(r"\bnew\s+(?:technician|tech|t)\s*(?:with\s+)?(?:full_?name|name[d:]?|called)?\s*[:=]?\s*(?P<name>.*)", re.I),
    re.compile(r"\b(?:(?:technician|tech|t)\s+)?(?:full_?name|name)\s*[:=]\s*(?P<name>.*)", re.I),
    re.compile(r"^(?:his|her|the)?\s*name\s+(?:is\s+)?(?P<name>.*)", re.I),
]


def expand_shortcuts(text: str) -> str:
    """Expand user abbreviations like:
    T = technicians / technician
    SO = smart orders
    SA = service analytics
    D = ai diagnostics
    P = spare parts / parts
    Carefully avoiding ID patterns like T-101, ORD-882, PRT-045.
    """
    if not text:
        return text
    t = text
    
    # T -> technician / technicians
    t = re.sub(r"\b(add|create|register|hire|onboard|new)\s+T\b(?![-\d])", r"\1 technician", t, flags=re.I)
    t = re.sub(r"\b(show|list|all|check|get|find|how many|available)\s+T\b(?![-\d])", r"\1 technicians", t, flags=re.I)
    t = re.sub(r"\b(?:to|as)\s+T\b(?![-\d])", "to technicians", t, flags=re.I)
    t = re.sub(r"\bT\s+(status|list|roster|table|grid)\b(?![-\d])", r"technicians \1", t, flags=re.I)
    
    # SO -> smart orders
    t = re.sub(r"\bSO\b(?![-\d])", "smart orders", t, flags=re.I)
    
    # SA -> service analytics
    t = re.sub(r"\bSA\b(?![-\d])", "service analytics", t, flags=re.I)
    
    # D -> ai diagnostics
    t = re.sub(r"\b(show|check|run|list|all|get|view)\s+D\b(?![-\d])", r"\1 ai diagnostics", t, flags=re.I)
    t = re.sub(r"\bD\s+(scans|reports|logs|status|table)\b(?![-\d])", r"ai diagnostics \1", t, flags=re.I)
    
    # P -> spare parts
    t = re.sub(r"\b(add|create|new)\s+P\b(?![-\d])", r"\1 spare part", t, flags=re.I)
    t = re.sub(r"\b(show|list|all|check|get|find|how many)\s+P\b(?![-\d])", r"\1 spare parts", t, flags=re.I)
    t = re.sub(r"\bP\s+(catalog|inventory|stock|list|table)\b(?![-\d])", r"spare parts \1", t, flags=re.I)
    
    # Standalone 1-2 letter commands
    low_s = t.strip().lower()
    if low_s == "t":
        return "show technicians"
    if low_s == "so":
        return "show smart orders"
    if low_s == "sa":
        return "show service analytics"
    if low_s == "d":
        return "show ai diagnostics"
    if low_s == "p":
        return "show spare parts"
        
    return t


def _parse_add_technician(t: str) -> Optional[Call]:
    for rx in ADD_TECH:
        m = rx.search(t)
        if not m:
            continue
        raw = m.group("name").strip()
        # Clean leading prefixes like "with name", "named", "called", "name:", "name ="
        raw = re.sub(r"^(?:with\s+)?(?:full_?name|name[d:]?|called)\s*[:=]?\s*", "", raw, flags=re.I).strip()
        email = EMAIL.search(t)
        phone = PHONE.search(t.replace(email.group(0), "") if email else t)
        name = EMAIL.sub("", raw)
        # Split on attribute keywords or delimiters, but do NOT split on bare "with"
        name = re.split(r"[,;(]|\b(?:specialty|zone|certifications|status)\s*(?:to|:|=)|\bemail\b|\bphone\b|\bwith\s+(?:phone|email|specialt|cert|exp|default|random|status|years?)\b|\bin\b|\bat\b|\bfor\b", name, flags=re.I)[0]
        # Remove trailing "with random" or "with default"
        name = re.sub(r"\bwith\s+(?:random|default|auto).*$", "", name, flags=re.I)
        name = re.sub(r"^(?:named|called|someone|somebody|new|a|an|the|person)\s+", "", name, flags=re.I)
        name = " ".join(name.split()).strip(" .:-")
        years = re.search(r"(\d{1,2})\s*(?:years?|yrs?)", t, re.I)
        
        # If user explicitly specified "random" or "default" as the name, treat as empty for auto-generation
        if name.lower() in ("random", "default", "auto", "default details", "random details"):
            name = ""

        # Check if the extracted string is an employee code/ID (e.g. T-102, TECH-01) rather than a person's name
        low_name = name.lower().strip()
        is_id = bool("technician (" in low_name or re.search(r"^(?:tech(?:nician)?[\s_-]*\d*|t[\s_-]*\d+|\d+)$", low_name) or low_name.startswith("t-") or low_name.startswith("tech-") or low_name.isdigit())
        args = {"full_name": "" if is_id else (name if name else ""), "email": email.group(0) if email else "", "context": t}
        if is_id:
            args["employee_code"] = name.upper().replace(" ", "")
        if phone:
            args["phone"] = re.sub(r"\s+", "", phone.group(1))
        if years:
            args["years_experience"] = int(years.group(1))
        return "add_technician", args
    return None


def _technician_fields(text: str) -> dict:
    fields = {}
    names = {"name": "full_name", "phone": "phone", "email": "email", "specialty": "specialty",
             "zone": "zone", "certifications": "certifications", "status": "status"}
    pattern = r"\b(" + "|".join(names) + r")\s*(?:to\s+|is\s+|[:=]\s*)"
    matches = list(re.finditer(pattern, text, re.I))
    for i, match in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        value = re.sub(r"(?:,\s*|\s+and\s*)$", "", text[match.end():end].strip()).strip()
        if value:
            fields[names[match.group(1).lower()]] = value
    return fields


def parse(text: str) -> Optional[Call]:
    t = expand_shortcuts(text).strip()
    low = t.lower()

    # --- send chat message via copilot ---
    msg_patterns = (
        re.compile(r"^(?:send\s+(?:a\s+)?(?:chat\s+|message|msg)\s+to|message|msg)\s+(?P<recipient>.+?)\s*(?::|saying\b|that\b|-)\s*(?P<message>.+)$", re.I),
        re.compile(r"^tell\s+(?P<recipient>.+?)\s+(?:to|that|:)\s*(?P<message>.+)$", re.I),
    )
    for rx in msg_patterns:
        m = rx.match(t)
        if m:
            recipient = m.group("recipient").strip()
            message = m.group("message").strip().strip('"\'')
            if recipient and message:
                return "send_chat_message", {"recipient": recipient, "message": message}

    tech = re.search(TECH, t, re.I)
    updating = re.search(r"\b(edit|update|change|set|mark|rename|make|put)\b", low)
    if not tech and re.search(r"\b(delete|remove|edit|update)\s+(?:a\s+|the\s+)?technician\b", low):
        return "edit_technician", {}
    if tech and not re.search(r"\b(?:order|assign|dispatch)\b", low):
        args = {"employee_code": tech.group(1).upper()}
        if re.search(r"\b(delete|remove)\b", low):
            return "delete_technician", args
        if updating:
            fields = _technician_fields(t)
            args.update(fields)
            if not fields:
                status = re.search(r"\b(available|busy|offline|on[ _-]job|on[ _-]leave)\b", low)
                if status:
                    args["status"] = status.group(1)
            return "edit_technician", args

    add_tech = _parse_add_technician(t)
    if add_tech:
        add_tech[1].update(_technician_fields(t))
        return add_tech

    if re.fullmatch(r"(please )?undo( that| the last| last)?( change| edit)?\.?", low):
        return "last_change", {}

    if re.search(r"\b(apply|approve|confirm|commit|save|do it)\b", low) or re.search(r"\bmake change(s)?( to the db)?\b", low):
        return "apply_latest", {}

    if re.search(r"\b(check|show|query)\s+(the\s+)?(db|database)\b|\bdb status\b|\bsystem status\b|^status$", low):
        return "db_summary", {}

    # Available technicians specific query (count)
    if re.search(r"\b(?:how\s+many|amount\s+of|number\s+of|count\s+of|total)\s+.*?(?:available|active|ready|free)\b", low) or \
       re.search(r"\b(?:available|active|ready|free)\s+(?:field\s+)?(?:technicians?|techs?)\b", low) or \
       re.search(r"\b(?:technicians?|techs?)\s+(?:are\s+)?(?:available|active|ready|free)\b", low):
        return "count_rows", {"table": "technician_profiles", "filters": {"availability_status": "available"}}

    # General technician count
    if re.search(r"\b(?:how\s+many|amount\s+of|number\s+of|count\s+of|total)\s+(?:total\s+)?(?:field\s+)?(?:technicians?|techs?)\b", low):
        return "count_rows", {"table": "technician_profiles"}

    if re.search(r"\b(show|list|get|all|view)\s+(?:all\s+)?(?:smart\s+)?orders\b|^orders$", low):
        return "query_rows", {"table": "repair_requests", "limit": 10}
    if re.search(r"\b(show|list|get|all|view|check)\s+(?:all\s+)?technicians\b|^technicians$", low):
        return "query_rows", {"table": "technician_profiles", "limit": 10}
    if re.search(r"\b(show|list|get|all|view)\s+(?:all\s+)?(?:spare\s+)?parts\b|^parts$", low):
        return "query_rows", {"table": "spare_parts_catalog", "limit": 10}
    if re.search(r"\b(show|list|get|all|view|check)\s+(?:all\s+)?(?:ai\s+)?diagnostics\b|^diagnostics$", low):
        return "query_rows", {"table": "ai_assessments", "limit": 10}
    if re.search(r"\b(show|check|view|get)\s+service\s+analytics\b|^service analytics$", low):
        return "db_summary", {}

    sku = re.search(SKU, low)
    tech = re.search(TECH, low)
    order = re.search(ORDER, low)

    # --- dispatch / cancel / tech status (need codes) ---
    if re.search(r"\b(recommend|who should|best tech|suggest tech|which tech)\b", low) and order:
        return "dispatch_recommend", {"booking_number": order.group(1).upper()}
    if re.search(r"\b(dispatch|assign)\b", low) and tech and order:
        return "dispatch_technician", {"employee_code": tech.group(1).upper(), "booking_number": order.group(1).upper()}
    if re.search(r"\b(dispatch|assign)\b", low) and order and not tech:
        return "dispatch_recommend", {"booking_number": order.group(1).upper()}
    if order and re.search(r"\b(cancel|delete|remove)\b", low):
        return "cancel_order", {"booking_number": order.group(1).upper()}
    if tech and re.search(r"\b(set|mark|change|update|make|put)\b", low):
        m = re.search(r"\b(available|busy|offline|on[ _-]?leave|on[ _-]?job)\b", low)
        if m:
            return "set_technician_status", {"employee_code": tech.group(1).upper(), "status": m.group(1)}

    # --- spare parts ---
    if sku:
        code = sku.group(1).upper()
        if re.search(r"\b(delete|remove)\b", low):
            return "delete_spare_part", {"sku": code}
        if re.search(r"\b(archive|deactivate|disable)\b", low):
            return "update_spare_part", {"sku": code, "is_active": False}
        if re.search(r"\b(activate|enable|restore|unarchive)\b", low):
            return "update_spare_part", {"sku": code, "is_active": True}
        args = {"sku": code}
        m = re.search(r"mark-?up\s*(?:to|=|:|at)?\s*" + NUM, low) or re.search(r"\bto\s*" + NUM + r"\s*%", low)
        if m:
            args["markup_percentage"] = float(m.group(1))
        m = re.search(r"(?:supplier\s*)?cost\s*(?:to|=|:|at)?\s*(?:rm\s*)?" + NUM, low)
        if m:
            args["supplier_cost"] = float(m.group(1))
        if len(args) > 1:
            return "update_spare_part", args
        return "query_rows", {"table": "spare_parts_catalog", "filters": {"sku": code}}

    # --- global pricing ---
    setting_verbs = r"\b(set|change|update|modify|make|raise|lower|to|=|:)\b"
    for pattern, setting in ((r"(?:diagnostic|base)\s*(?:fee)?", "diagnostic_fee"),
                             (r"(?:labou?r|hourly)\s*(?:rate)?", "labour_rate"),
                             (r"(?:surge|emergency|multiplier)(?:\s*(?:multiplier|rate))?", "emergency_multiplier")):
        m = re.search(pattern + r"\s*(?:to|=|:|at)?\s*(?:rm\s*|x\s*)?" + NUM, low)
        if m and (re.search(setting_verbs, low) or "rm" in low or re.search(r"\b" + NUM + r"\b", low)):
            return "set_global_setting", {"setting": setting, "value": float(m.group(m.lastindex))}

    # --- quick lookups ---
    if order:
        return "query_rows", {"table": "repair_requests", "filters": {"booking_number": order.group(1).upper()}}
    if tech:
        return "query_rows", {"table": "technician_profiles", "filters": {"employee_code": tech.group(1).upper()}}
    if re.search(r"\b(pending|waiting|unassigned)\b.*\border", low) or re.search(r"\border.*\b(pending|waiting|unassigned)\b", low):
        return "query_rows", {"table": "repair_requests", "filters": {"status": "in:pending,awaiting_assignment"}, "limit": 10}
    if re.search(r"\b(?:list|show|who\s+are)\b.*?\b(?:available|active)\b.*?\btech", low):
        return "query_rows", {"table": "technician_profiles", "filters": {"availability_status": "available"}, "limit": 10}
    if re.search(r"\bavailable\b.*\btech|\btech.*\bavailable\b", low):
        return "count_rows", {"table": "technician_profiles", "filters": {"availability_status": "available"}}
    m_tech_name = re.search(r"\b(?:info(?:\s+on|\s+for|\s+about)?|find|who\s+is|check|look\s+up)\s+(?:technician\s+)?([A-Za-z]+(?:\s+[A-Za-z]+)?)\b", t, re.I)
    if m_tech_name:
        candidate = m_tech_name.group(1).strip()
        if candidate.lower() not in ("db", "database", "status", "system", "table", "all", "the", "orders", "parts", "diagnostics", "techs", "technicians", "available"):
            return "query_rows", {"table": "technician_profiles", "filters": {"full_name": f"ilike:%{candidate}%"}}
    if re.search(r"\b(check|list|show)\b.*\btechnician", low):
        return "query_rows", {"table": "technician_profiles", "limit": 10}
    if re.search(r"\b(check|list|show)\b.*\b(parts|catalog|spare)", low):
        return "query_rows", {"table": "spare_parts_catalog", "limit": 15}
    if re.search(r"\b(check|list|show)\b.*\border", low):
        return "query_rows", {"table": "repair_requests", "limit": 10}
    return None
