"""Authentication, Authorization, and RBAC models for CyberHub."""

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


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
    role: str = Field(..., pattern="^(admin|technician|hr_manager|executive|logistics_partner)$")
    branch_id: Optional[str] = None


class AuditEventRequest(BaseModel):
    event_type: str = Field(..., min_length=2, max_length=100)
    details: Dict[str, Any] = Field(default_factory=dict)


class UpdateStaffRequest(BaseModel):
    role: Optional[str] = None
    branch_id: Optional[str] = None
    account_status: Optional[str] = None


class CustomerCreateRequest(BaseModel):
    full_name: str
    email: str
    phone: Optional[str] = "+60 12-345 6789"
    city: Optional[str] = "Klang Valley"
    address: Optional[str] = None
    account_status: Optional[str] = "active"


class CustomerUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None
    address: Optional[str] = None
    account_status: Optional[str] = None
    risk_evaluation: Optional[str] = None
