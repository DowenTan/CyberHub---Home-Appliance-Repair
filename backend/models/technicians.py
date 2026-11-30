"""Pydantic schemas for Technicians management."""

import secrets
from typing import Optional
from pydantic import BaseModel, Field, ConfigDict


def generate_google_strong_password() -> str:
    chars = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%"
    return "-".join("".join(secrets.choice(chars) for _ in range(4)) for _ in range(4))


class TechnicianCreate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    code: Optional[str] = Field(None, description="Employee code, e.g. T-101")
    name: str = Field(..., min_length=2, max_length=100, description="Full name of technician")
    email: Optional[str] = None
    password: Optional[str] = Field(default_factory=generate_google_strong_password)
    specialty: Optional[str] = "HVAC & Appliance Specialist"
    zone: Optional[str] = "Klang Valley"
    phoneNumber: Optional[str] = Field("+60 12-345 6789", alias="phone_number")
    phone: Optional[str] = None
    avatar: Optional[str] = "/logo1.png"
    avatarPath: Optional[str] = Field(None, alias="avatar_path")
    accountStatus: Optional[str] = Field("active", alias="account_status")
    homeAddress: Optional[str] = Field(None, alias="home_address")
    bio: Optional[str] = None
    certs: Optional[str] = "EPA Universal 608 Certified"
    rating: Optional[float] = 5.0
    completedJobs: Optional[int] = Field(0, alias="completed_jobs")
    status: Optional[str] = Field("AVAILABLE", pattern="^(AVAILABLE|ON_JOB|BUSY|OFFLINE|available|on_job|busy|offline)$")
    customerComment: Optional[str] = Field(None, alias="customer_comment")
    customerCommentAuthor: Optional[str] = Field(None, alias="customer_comment_author")
    customerCommentRating: Optional[float] = Field(None, alias="customer_comment_rating")


class TechnicianUpdate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: Optional[str] = None
    email: Optional[str] = None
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
    rating: Optional[float] = None
    completedJobs: Optional[int] = Field(None, alias="completed_jobs")
    status: Optional[str] = Field(None, pattern="^(AVAILABLE|ON_JOB|BUSY|OFFLINE|available|on_job|busy|offline)$")
    customerComment: Optional[str] = Field(None, alias="customer_comment")
    customerCommentAuthor: Optional[str] = Field(None, alias="customer_comment_author")
    customerCommentRating: Optional[float] = Field(None, alias="customer_comment_rating")
