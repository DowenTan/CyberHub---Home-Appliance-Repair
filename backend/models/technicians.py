"""Pydantic schemas for Technicians management."""

import secrets
from typing import List, Optional
from pydantic import BaseModel, Field, ConfigDict, field_validator
from models.auth import validate_no_sqli


def generate_google_strong_password() -> str:
    lowers = "abcdefghjkmnpqrstuvwxyz"
    uppers = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    digits = "23456789"
    specials = "!@#$%^&*"
    chars = lowers + uppers + digits + specials
    core = [secrets.choice(lowers), secrets.choice(uppers), secrets.choice(digits), secrets.choice(specials)]
    rest = [secrets.choice(chars) for _ in range(12)]
    combined = core + rest
    secrets.SystemRandom().shuffle(combined)
    s = "".join(combined)
    return f"{s[:4]}-{s[4:8]}-{s[8:12]}-{s[12:16]}"


class TechnicianCreate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    code: Optional[str] = Field(None, description="Employee code, e.g. T-101")
    name: Optional[str] = Field(None, min_length=2, max_length=100, description="Full name of technician")
    full_name: Optional[str] = Field(None, min_length=2, max_length=100, description="Full name of technician (alias)")
    email: Optional[str] = None
    password: Optional[str] = Field(default_factory=generate_google_strong_password)
    specialty: Optional[str] = None
    zone: Optional[str] = None
    phoneNumber: Optional[str] = Field(None, alias="phone_number")
    phone: Optional[str] = None
    avatar: Optional[str] = "/logo1.png"
    avatarPath: Optional[str] = Field(None, alias="avatar_path")
    accountStatus: Optional[str] = Field("active", alias="account_status")
    homeAddress: Optional[str] = Field(None, alias="home_address")
    bio: Optional[str] = None
    certs: Optional[str] = None
    rating: Optional[float] = Field(None, ge=0, le=5)
    completedJobs: Optional[int] = Field(0, alias="completed_jobs", ge=0)
    status: Optional[str] = Field("AVAILABLE", pattern="^(AVAILABLE|ON_JOB|BUSY|OFFLINE|ON_LEAVE|available|on_job|busy|offline|on_leave)$")
    customerComment: Optional[str] = Field(None, alias="customer_comment")
    customerCommentAuthor: Optional[str] = Field(None, alias="customer_comment_author")
    customerCommentRating: Optional[float] = Field(None, alias="customer_comment_rating")
    planTiersServed: Optional[List[str]] = Field(default_factory=lambda: ["member", "essential"], alias="plan_tiers_served")
    skillGrade: Optional[str] = Field("technician", alias="skill_grade", pattern="^(junior|technician|senior|master)$")
    applianceCategoriesCertified: Optional[List[str]] = Field(default_factory=list, alias="appliance_categories_certified")
    gasElectricalClearance: Optional[bool] = Field(False, alias="gas_electrical_clearance")
    preventiveMaintenanceQualified: Optional[bool] = Field(False, alias="preventive_maintenance_qualified")
    afterHoursOnCall: Optional[bool] = Field(False, alias="after_hours_on_call")
    onCallRosterSlot: Optional[str] = Field(None, alias="on_call_roster_slot")
    maxConcurrentJobs: Optional[int] = Field(3, alias="max_concurrent_jobs", ge=1, le=20)
    serviceRadiusKm: Optional[int] = Field(25, alias="service_radius_km", ge=1, le=500)
    vehicleVanStock: Optional[List[str]] = Field(default_factory=list, alias="vehicle_van_stock")
    idBackgroundStatus: Optional[str] = Field("pending", alias="id_background_status", pattern="^(pending|verified|expired|rejected)$")
    languagesSpoken: Optional[List[str]] = Field(default_factory=lambda: ["English"], alias="languages_spoken")
    employmentType: Optional[str] = Field("full_time", alias="employment_type", pattern="^(full_time|part_time|contractor)$")

    @property
    def resolved_name(self) -> str:
        return (self.full_name or self.name or "").strip()

    @field_validator("name", "full_name", "email", mode="before", check_fields=False)
    @classmethod
    def check_fields_sqli(cls, v: Optional[str]) -> Optional[str]:
        return validate_no_sqli(v)


class TechnicianUpdate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: Optional[str] = None
    full_name: Optional[str] = None
    email: Optional[str] = None
    password: Optional[str] = None
    specialty: Optional[str] = None
    zone: Optional[str] = None
    phoneNumber: Optional[str] = Field(None, alias="phone_number")
    phone: Optional[str] = None
    avatar: Optional[str] = None
    avatarPath: Optional[str] = Field(None, alias="avatar_path")
    accountStatus: Optional[str] = Field(None, alias="account_status")
    homeAddress: Optional[str] = Field(None, alias="home_address")
    bio: Optional[str] = None
    certs: Optional[str] = None
    rating: Optional[float] = Field(None, ge=0, le=5)
    completedJobs: Optional[int] = Field(None, alias="completed_jobs", ge=0)
    status: Optional[str] = Field(None, pattern="^(AVAILABLE|ON_JOB|BUSY|OFFLINE|ON_LEAVE|available|on_job|busy|offline|on_leave)$")
    customerComment: Optional[str] = Field(None, alias="customer_comment")
    customerCommentAuthor: Optional[str] = Field(None, alias="customer_comment_author")
    customerCommentRating: Optional[float] = Field(None, alias="customer_comment_rating")
    planTiersServed: Optional[List[str]] = Field(None, alias="plan_tiers_served")
    skillGrade: Optional[str] = Field(None, alias="skill_grade", pattern="^(junior|technician|senior|master)$")
    applianceCategoriesCertified: Optional[List[str]] = Field(None, alias="appliance_categories_certified")
    gasElectricalClearance: Optional[bool] = Field(None, alias="gas_electrical_clearance")
    preventiveMaintenanceQualified: Optional[bool] = Field(None, alias="preventive_maintenance_qualified")
    afterHoursOnCall: Optional[bool] = Field(None, alias="after_hours_on_call")
    onCallRosterSlot: Optional[str] = Field(None, alias="on_call_roster_slot")
    maxConcurrentJobs: Optional[int] = Field(None, alias="max_concurrent_jobs", ge=1, le=20)
    serviceRadiusKm: Optional[int] = Field(None, alias="service_radius_km", ge=1, le=500)
    vehicleVanStock: Optional[List[str]] = Field(None, alias="vehicle_van_stock")
    idBackgroundStatus: Optional[str] = Field(None, alias="id_background_status", pattern="^(pending|verified|expired|rejected)$")
    languagesSpoken: Optional[List[str]] = Field(None, alias="languages_spoken")
    employmentType: Optional[str] = Field(None, alias="employment_type", pattern="^(full_time|part_time|contractor)$")

    @field_validator("name", "email", mode="before", check_fields=False)
    @classmethod
    def check_fields_sqli(cls, v: Optional[str]) -> Optional[str]:
        return validate_no_sqli(v)
