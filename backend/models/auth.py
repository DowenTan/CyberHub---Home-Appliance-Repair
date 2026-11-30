"""Authentication, Authorization, and RBAC models for CyberHub."""

import re
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field, field_validator

SQLI_PATTERN = re.compile(
    r"(\b(union(\s+all)?\s+select|select\s+.+\s+from|insert\s+into|update\s+.+\s+set|delete\s+from|drop\s+(table|database|view|index|procedure|trigger)|alter\s+table|truncate\s+table|exec\s*\(|execute\s*\(|pg_sleep\s*\(|benchmark\s*\(|xp_cmdshell|information_schema|waitfor\s+delay)\b)|"
    r"(--|/\*|\*/|;\s*(select|drop|insert|update|delete|exec|execute|alter|create|truncate|grant|revoke))|"
    r"(\b(or|and)\b\s+['\"]?[0-9a-z_]+['\"]?\s*=\s*['\"]?[0-9a-z_]+)|"
    r"('|\")\s*(or|and)\s+['\"][^'\"]*['\"]\s*=\s*['\"][^'\"]*|"
    r"('|\")\s*(or|and)\s+.*(--|#|/\*)|"
    r"'\s*or\s*['\"]?1['\"]?\s*=\s*['\"]?1|"
    r'\"\s*or\s*["\']?1["\']?\s*=\s*["\']?1',
    re.IGNORECASE,
)


def validate_no_sqli(value: Optional[str]) -> Optional[str]:
    if value is not None and isinstance(value, str):
        if "\x00" in value or "\0" in value or "%00" in value:
            raise ValueError("Null bytes are strictly prohibited.")
        if SQLI_PATTERN.search(value):
            raise ValueError("Potential SQL injection detected.")
    return value


class UserProfile(BaseModel):
    id: str
    email: Optional[str] = None
    full_name: Optional[str] = None
    phone: Optional[str] = None
    avatar_url: Optional[str] = None
    account_status: str = "active"


class UserMeResponse(BaseModel):
    id: str
    email: Optional[str] = None
    full_name: Optional[str] = None
    roles: List[str] = Field(default_factory=list)
    branch_ids: List[Optional[str]] = Field(default_factory=list)
    branches: List[Dict[str, Any]] = Field(default_factory=list)
    aal: str = "aal1"
    is_super_admin: bool = False
    is_staff: bool = False


class InviteStaffRequest(BaseModel):
    email: str = Field(..., pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    full_name: str = Field(..., min_length=2, max_length=120)
    role: str = Field(..., pattern="^(super_admin|admin|technician|hr_manager|executive|logistics_partner)$")
    branch_id: Optional[str] = None
    password: Optional[str] = None
    account_status: Literal["active", "inactive", "suspended"] = "active"

    @field_validator("email", "full_name", mode="before", check_fields=False)
    @classmethod
    def check_fields_sqli(cls, v: Optional[str]) -> Optional[str]:
        return validate_no_sqli(v)


class AuditEventRequest(BaseModel):
    event_type: str = Field(..., min_length=2, max_length=100)
    details: Dict[str, Any] = Field(default_factory=dict)


class UpdateStaffRequest(BaseModel):
    email: Optional[str] = Field(None, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    role: Optional[Literal["admin", "super_admin", "hr_manager", "executive", "technician", "logistics_partner"]] = None
    branch_id: Optional[str] = None
    account_status: Optional[Literal["active", "inactive", "suspended"]] = None
    full_name: Optional[str] = None
    password: Optional[str] = None

    @field_validator("full_name", mode="before", check_fields=False)
    @classmethod
    def check_fields_sqli(cls, v: Optional[str]) -> Optional[str]:
        return validate_no_sqli(v)


class CustomerCreateRequest(BaseModel):
    full_name: str
    email: str
    password: Optional[str] = None
    phone: Optional[str] = "+60 12-345 6789"
    city: Optional[str] = "Klang Valley"
    address: Optional[str] = None
    account_status: Literal["active", "inactive", "suspended"] = "active"
    value_segment: Optional[str] = None
    risk_evaluation: Optional[str] = None

    @field_validator("full_name", "email", mode="before", check_fields=False)
    @classmethod
    def check_fields_sqli(cls, v: Optional[str]) -> Optional[str]:
        return validate_no_sqli(v)


class CustomerUpdateRequest(BaseModel):
    value_segment: Optional[str] = None
    full_name: Optional[str] = None
    email: Optional[str] = None
    password: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None
    address: Optional[str] = None
    account_status: Optional[Literal["active", "inactive", "suspended"]] = None
    risk_evaluation: Optional[str] = None

    @field_validator("full_name", "email", mode="before", check_fields=False)
    @classmethod
    def check_fields_sqli(cls, v: Optional[str]) -> Optional[str]:
        return validate_no_sqli(v)
