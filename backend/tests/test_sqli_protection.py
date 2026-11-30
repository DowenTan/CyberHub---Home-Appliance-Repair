"""Unit tests for SQL injection prevention in auth models."""

import pytest
from pydantic import ValidationError
from models.auth import (
    CustomerCreateRequest,
    CustomerUpdateRequest,
    InviteStaffRequest,
    UpdateStaffRequest,
    validate_no_sqli,
)


def test_validate_no_sqli_allows_legitimate_passwords():
    legitimate = [
        "Admin@CyberHub2026!",
        "CyberHub2026!",
        "admin123",
        "P@$$w0rd!#%^&*()",
        "Complex!P@ss_2026",
        "tan.kia.yu@cyberhub.com",
        "t-001@cyberhub.com",
    ]
    for pwd in legitimate:
        assert validate_no_sqli(pwd) == pwd


def test_validate_no_sqli_rejects_malicious_payloads():
    malicious = [
        "' OR '1'='1",
        "' OR 1=1 --",
        '" or ""="',
        "admin' --",
        "admin' /* comment */",
        "'; DROP TABLE profiles; --",
        "' UNION SELECT null, username, password FROM profiles --",
        "1' AND 1=1; --",
        "admin\x00evil",
        "admin\0bypass",
        "' OR pg_sleep(5) --",
        "' OR benchmark(10000000,MD5(1)) --",
    ]
    for attack in malicious:
        with pytest.raises(ValueError):
            validate_no_sqli(attack)


def test_invite_staff_request_sqli_validation():
    with pytest.raises(ValidationError):
        InviteStaffRequest(
            email="legit@cyberhub.com",
            full_name="Attacker' OR '1'='1",
            role="technician",
            password="CyberHub2026!",
        )

    # Valid staff request
    valid = InviteStaffRequest(
        email="newtech@cyberhub.com",
        full_name="New Technician",
        role="technician",
        password="CyberHub2026!",
    )
    assert valid.password == "CyberHub2026!"


def test_update_staff_request_sqli_validation():
    with pytest.raises(ValidationError):
        UpdateStaffRequest(full_name="'; DROP TABLE users; --")

    valid = UpdateStaffRequest(password="Admin@CyberHub2026!")
    assert valid.password == "Admin@CyberHub2026!"


def test_customer_create_request_sqli_validation():
    with pytest.raises(ValidationError):
        CustomerCreateRequest(
            full_name="Attacker' --",
            email="customer@example.com",
            password="legitPassword1!",
        )

    with pytest.raises(ValidationError):
        CustomerCreateRequest(
            full_name="Valid Customer",
            email="customer@example.com' UNION SELECT * FROM users --",
            password="legitPassword1!",
        )
