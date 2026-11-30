"""What the copilot may READ. (What it may WRITE is enforced in the database: see copilot_policy.)"""
import re

# table -> PostgREST select string (embedded joins give readable names instead of raw ids) + default order
READABLE = {
    "spare_parts_catalog": {"select": "sku,name,category,supplier_cost,markup_percentage,final_price,is_active", "order": "sku"},
    "global_settings": {"select": "*", "order": "id"},
    "repair_requests": {
        "select": "id,booking_number,issue_title,urgency,status,created_at,scheduled_start_at,completed_at,"
                  "appliances(brand,model,category,notes),profiles(full_name)",
        "order": "created_at", "desc": True,
    },
    "technician_profiles": {
        "select": "id,employee_code,full_name,availability_status,specialty,zone,phone_number,email,average_rating,completed_jobs,years_experience,is_dispatchable,"
                  "profiles(full_name),branches(name,city)",
        "order": "id",
    },
    "job_assignments": {
        "select": "id,assignment_status,offered_at,responded_at,distance_km,"
                  "technician_profiles(employee_code),repair_requests(booking_number)",
        "order": "offered_at", "desc": True,
    },
    "invoices": {
        "select": "id,invoice_number,status,total_amount,issued_at,paid_at,repair_requests(booking_number)",
        "order": "issued_at", "desc": True,
    },
    "payments": {"select": "id,status,amount,payment_method,gateway_name,created_at", "order": "created_at", "desc": True},
    "reviews": {
        "select": "id,rating,comment,is_visible,created_at,repair_requests(booking_number)",
        "order": "created_at", "desc": True,
    },
    "certifications": {
        "select": "id,title,issuer,verification_status,expires_on,technician_profiles(employee_code)",
        "order": "expires_on",
    },
    "ai_assessments": {
        "select": "id,status,diagnosis,confidence_score,estimated_min,estimated_max,created_at,repair_requests(booking_number)",
        "order": "created_at", "desc": True,
    },
    "service_prices": {"select": "id,service_code,name,item_type,unit_price,is_active,appliance_category", "order": "service_code"},
    "appliance_categories": {"select": "id,name,group_name,sort_order,is_active", "order": "sort_order"},
    "branches": {"select": "id,branch_code,name,city,is_active", "order": "branch_code"},
    "skills": {"select": "id,code,name", "order": "code"},
}

COLUMN_RE = re.compile(r"^[a-z][a-z0-9_]{0,40}$")
MAX_ROWS = 50

# Friendly names + number formats for previews
COLUMN_LABELS = {
    "supplier_cost": "Supplier cost", "markup_percentage": "Markup", "final_price": "Retail price",
    "is_active": "Status", "diagnostic_fee": "Diagnostic fee", "standard_labor_rate": "Labour rate",
    "emergency_multiplier": "Emergency multiplier", "availability_status": "Availability",
    "is_dispatchable": "Dispatchable", "assignment_status": "Assignment status",
    "verification_status": "Verification", "unit_price": "Unit price", "is_visible": "Visible",
}
MONEY_COLS = {"supplier_cost", "final_price", "diagnostic_fee", "standard_labor_rate", "unit_price"}
