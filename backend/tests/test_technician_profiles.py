import pytest
from models.technicians import TechnicianCreate, TechnicianUpdate
from routers.technicians import _shape

def test_technician_model_validation():
    tc = TechnicianCreate(
        name="Ahmad bin Ali",
        email="ahmad@cyberhub.com",
        specialty="Refrigeration Master",
        zone="Klang Valley",
        phone="+6012-3456789",
        phoneNumber="+6012-3456789",
        avatar="/logo1.png",
        avatarPath="/logo1.png",
        accountStatus="active",
        homeAddress="No. 12, Jalan Ampang",
        bio="Certified senior field specialist",
        rating=4.9,
        completedJobs=45,
        status="AVAILABLE"
    )
    assert tc.name == "Ahmad bin Ali"
    assert tc.phone == "+6012-3456789"
    assert tc.accountStatus == "active"
    assert tc.homeAddress == "No. 12, Jalan Ampang"

    tu = TechnicianUpdate(
        name="Ahmad Ali",
        accountStatus="inactive",
        phone="+6012-9876543",
        homeAddress="No. 99, Subang"
    )
    assert tu.accountStatus == "inactive"
    assert tu.phone == "+6012-9876543"

def test_technician_shape_includes_profile_columns():
    row = {
        "id": 88,
        "employee_code": "T-088",
        "created_at": "2026-11-14T00:00:00Z",
        "full_name": "Kavitha Rajan",
        "email": "t-088@cyberhub.com",
        "specialty": "Dishwashers & Ventilation",
        "zone": "Kuala Lumpur",
        "phone": "+6012-3334444",
        "phone_number": "+6012-3334444",
        "avatar_url": "/logo1.png",
        "avatar_path": "/logo1.png",
        "account_status": "active",
        "home_address": "Kuala Lumpur",
        "last_login_at": "2026-11-13T20:00:00Z",
        "bio": "Certified specialist",
        "availability_status": "available",
        "average_rating": 4.95,
        "completed_jobs": 40,
        "certifications": "EPA Universal 608 Certified",
    }
    shaped = _shape(row)
    assert shaped["id"] == 88
    assert shaped["code"] == "T-088"
    assert shaped["name"] == "Kavitha Rajan"
    assert shaped["email"] == "t-088@cyberhub.com"
    assert shaped["phone"] == "+60 12-333 4444"
    assert shaped["phoneNumber"] == "+60 12-333 4444"
    assert shaped["avatar"] == "/logo1.png"
    assert shaped["avatarPath"] == "/logo1.png"
    assert shaped["accountStatus"] == "active"
    assert shaped["homeAddress"] == "Kuala Lumpur"
    assert shaped["lastLoginAt"] == "2026-11-13T20:00:00Z"
    assert shaped["bio"] == "Certified specialist"
    assert shaped["status"] == "AVAILABLE"


def test_technician_create_and_update_payload_fields():
    from routers.technicians import _generate_google_strong_password
    pwd = _generate_google_strong_password()
    assert any(c.islower() for c in pwd)
    assert any(c.isupper() for c in pwd)
    assert any(c.isdigit() for c in pwd)
    assert any(c in "!@#$%^&*" for c in pwd)

    tc = TechnicianCreate(
        code="T-200",
        full_name="Ahmad Faiz bin Daud",
        specialty="Commercial Freezers",
        zone="Selangor (Petaling Jaya / Subang Jaya / Sunway)",
        phoneNumber="+60173334444",
        certs="Master Technician, EPA Universal 608 Certified",
        status="AVAILABLE"
    )
    assert tc.resolved_name == "Ahmad Faiz bin Daud"
    assert tc.specialty == "Commercial Freezers"
    assert tc.zone == "Selangor (Petaling Jaya / Subang Jaya / Sunway)"

    tu = TechnicianUpdate(
        full_name="Ahmad Faiz bin Daud Updated",
        specialty="Smart Inverter HVAC",
        phoneNumber="+60178889999",
        certs="EPA 608 Universal, IEEE Microelectronics",
        status="BUSY"
    )
    assert tu.full_name == "Ahmad Faiz bin Daud Updated"
    assert tu.specialty == "Smart Inverter HVAC"
    assert tu.status == "BUSY"



def test_missing_profile_fields_stay_unreported():
    tech = _shape({"id": 4, "employee_code": "T-004"})
    for field in ("name", "email", "phone", "specialty", "zone", "customerComment", "certs", "bio", "rating"):
        assert not tech[field], field
