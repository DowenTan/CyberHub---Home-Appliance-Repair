"""Comprehensive test suite for Authentication, RBAC, JWT verification, and Route Security.

Tests:
1. Valid JWT decoding
2. Expired JWT rejection (with 30s clock-skew leeway tolerance test)
3. Forged JWT token signature rejection
4. Wrong audience token rejection
5. Missing subject rejection
6. Role matrix table-driven authorization tests
7. Branch-scoped access control
8. Multi-Factor Authentication (aal2) enforcement on write endpoints
9. Route-without-dependency detector across all FastAPI endpoints
10. Dev mode X-Dev-User security rules (strictly blocked in production & remote IPs)
"""

import os
import sys
import time
from pathlib import Path
from unittest.mock import MagicMock, patch

import jwt
import pytest
from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.routing import APIRoute

# Setup sys.path
backend_dir = str(Path(__file__).resolve().parent.parent)
root_dir = str(Path(__file__).resolve().parent.parent.parent)
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)
if root_dir not in sys.path:
    sys.path.insert(0, root_dir)

import backend.core.security as sec
from backend.core.security import (
    AuthenticatedUser,
    clear_roles_cache,
    current_user,
    decode_jwt_token,
    handle_dev_mode_user,
    require_branch_access,
    require_mfa_write,
    require_role,
)
from backend.main import app

TEST_SECRET = "test-jwt-secret-key-32-chars-long-cyberhub!!"


@pytest.fixture(autouse=True)
def setup_test_env(monkeypatch):
    monkeypatch.setattr(sec, "JWT_SECRET", TEST_SECRET)
    monkeypatch.setattr(sec, "ENV", "development")
    monkeypatch.setattr(sec, "REQUIRE_MFA", False)
    clear_roles_cache()


def create_test_jwt(
    sub="00000000-0000-0000-0000-000000000001",
    email="test@cyberhub.local",
    aud="authenticated",
    aal="aal1",
    role=None,
    expires_in_seconds=3600,
    secret=TEST_SECRET,
) -> str:
    now = int(time.time())
    payload = {
        "sub": sub,
        "email": email,
        "aud": aud,
        "aal": aal,
        "iat": now,
        "exp": now + expires_in_seconds,
    }
    if role:
        payload["role"] = role
        payload["app_metadata"] = {"role": role}
    return jwt.encode(payload, secret, algorithm="HS256")


# =============================================================================
# 1. JWT Decoding & Verification Tests
# =============================================================================

class TestJWTVerification:
    def test_valid_jwt_token(self):
        token = create_test_jwt(sub="user-123", email="user@cyberhub.com", aal="aal2")
        claims = decode_jwt_token(token)
        assert claims["sub"] == "user-123"
        assert claims["email"] == "user@cyberhub.com"
        assert claims["aal"] == "aal2"

    def test_expired_token_rejected_beyond_leeway(self):
        # Expired 45 seconds ago (exceeds 30s leeway)
        token = create_test_jwt(expires_in_seconds=-45)
        with pytest.raises(HTTPException) as exc_info:
            decode_jwt_token(token)
        assert exc_info.value.status_code == status.HTTP_401_UNAUTHORIZED
        assert "expired" in exc_info.value.detail.lower()

    def test_expired_token_accepted_within_30s_clock_skew_leeway(self):
        # Expired 15 seconds ago (within 30s clock-skew leeway)
        token = create_test_jwt(expires_in_seconds=-15)
        claims = decode_jwt_token(token)
        assert claims is not None
        assert "sub" in claims

    def test_forged_jwt_token_signature_rejected(self):
        token = create_test_jwt(secret="wrong-forged-secret-key-1234567890!")
        with pytest.raises(HTTPException) as exc_info:
            decode_jwt_token(token)
        assert exc_info.value.status_code == status.HTTP_401_UNAUTHORIZED
        assert "invalid token" in exc_info.value.detail.lower()

    def test_wrong_audience_rejected(self):
        token = create_test_jwt(aud="unauthenticated_client")
        with pytest.raises(HTTPException) as exc_info:
            decode_jwt_token(token)
        assert exc_info.value.status_code == status.HTTP_401_UNAUTHORIZED
        assert "invalid token audience" in exc_info.value.detail.lower()

    def test_missing_subject_rejected(self):
        payload = {"email": "no_sub@cyberhub.com", "aud": "authenticated", "exp": int(time.time()) + 300}
        token = jwt.encode(payload, TEST_SECRET, algorithm="HS256")
        with pytest.raises(HTTPException) as exc_info:
            decode_jwt_token(token)
        assert exc_info.value.status_code == status.HTTP_401_UNAUTHORIZED
        assert "missing subject" in exc_info.value.detail.lower()


# =============================================================================
# 2. Role-Based Access Control (RBAC) Matrix Table-Driven Tests
# =============================================================================

class TestRBACMatrix:
    @pytest.mark.parametrize(
        "user_role,allowed_roles,should_pass",
        [
            # super_admin always passes regardless of allowed_roles
            ("super_admin", ("admin",), True),
            ("super_admin", ("technician",), True),
            ("super_admin", ("executive",), True),
            ("super_admin", ("hr_manager",), True),
            # admin matches admin
            ("admin", ("admin", "super_admin"), True),
            ("admin", ("technician",), False),
            ("admin", ("hr_manager",), False),
            # executive matches executive read-only
            ("executive", ("executive", "admin"), True),
            ("executive", ("admin",), False),
            ("executive", ("hr_manager",), False),
            # hr_manager matches hr_manager
            ("hr_manager", ("hr_manager", "admin"), True),
            ("hr_manager", ("executive",), False),
            # technician matches technician
            ("technician", ("technician",), True),
            ("technician", ("admin",), False),
            # customer has no staff permissions
            ("customer", ("admin", "super_admin"), False),
            ("customer", ("executive",), False),
            ("customer", ("technician",), False),
            # logistics partner has no dashboard access
            ("logistics_partner", ("admin", "executive"), False),
        ],
    )
    def test_role_matrix_combinations(self, user_role, allowed_roles, should_pass):
        user = AuthenticatedUser(
            id="00000000-0000-0000-0000-000000000001",
            email=f"{user_role}@cyberhub.local",
            roles=[user_role],
        )
        checker = require_role(*allowed_roles)

        if should_pass:
            result = checker(user)
            assert result.id == user.id
        else:
            with pytest.raises(HTTPException) as exc_info:
                checker(user)
            assert exc_info.value.status_code == status.HTTP_403_FORBIDDEN
            assert "insufficient privileges" in exc_info.value.detail.lower()


# =============================================================================
# 3. Branch Scoping Tests
# =============================================================================

class TestBranchScoping:
    def test_global_admin_can_access_any_branch(self):
        user = AuthenticatedUser(
            id="admin-1",
            roles=["admin"],
            branch_ids=[None],  # None means global
        )
        assert user.can_access_branch("branch-penang") is True
        assert user.can_access_branch("branch-johor") is True

    def test_super_admin_can_access_any_branch(self):
        user = AuthenticatedUser(
            id="super-1",
            roles=["super_admin"],
            branch_ids=["branch-kl"],
        )
        assert user.can_access_branch("branch-penang") is True
        assert user.can_access_branch("branch-johor") is True

    def test_scoped_admin_restricted_to_assigned_branch(self):
        user = AuthenticatedUser(
            id="admin-selangor",
            roles=["admin"],
            branch_ids=["branch-selangor"],
        )
        assert user.can_access_branch("branch-selangor") is True
        assert user.can_access_branch("branch-penang") is False


# =============================================================================
# 4. Multi-Factor Authentication (aal2) Enforcement Tests
# =============================================================================

class TestMFAEnforcement:
    def test_aal1_blocked_on_write_when_mfa_required(self, monkeypatch):
        monkeypatch.setattr(sec, "REQUIRE_MFA", True)
        user = AuthenticatedUser(id="admin-1", roles=["admin"], aal="aal1")

        mock_request = MagicMock()
        mock_request.method = "POST"

        with pytest.raises(HTTPException) as exc_info:
            require_mfa_write(mock_request, user)
        assert exc_info.value.status_code == status.HTTP_403_FORBIDDEN
        assert "multi-factor authentication (aal2) is required" in exc_info.value.detail.lower()

    def test_aal2_allowed_on_write_when_mfa_required(self, monkeypatch):
        monkeypatch.setattr(sec, "REQUIRE_MFA", True)
        user = AuthenticatedUser(id="admin-1", roles=["admin"], aal="aal2")

        mock_request = MagicMock()
        mock_request.method = "POST"

        result = require_mfa_write(mock_request, user)
        assert result == user

    def test_read_requests_do_not_require_aal2(self, monkeypatch):
        monkeypatch.setattr(sec, "REQUIRE_MFA", True)
        user = AuthenticatedUser(id="admin-1", roles=["admin"], aal="aal1")

        mock_request = MagicMock()
        mock_request.method = "GET"

        result = require_mfa_write(mock_request, user)
        assert result == user


# =============================================================================
# 5. Dev Mode Security Guardrails (X-Dev-User)
# =============================================================================

class TestDevModeSecurity:
    def test_x_dev_user_strictly_forbidden_in_production(self, monkeypatch):
        monkeypatch.setattr(sec, "ENV", "production")
        with pytest.raises(HTTPException) as exc_info:
            handle_dev_mode_user("admin", "127.0.0.1")
        assert exc_info.value.status_code == status.HTTP_401_UNAUTHORIZED
        assert "strictly forbidden in production" in exc_info.value.detail

    def test_x_dev_user_forbidden_from_remote_ip(self, monkeypatch):
        monkeypatch.setattr(sec, "ENV", "development")
        with pytest.raises(HTTPException) as exc_info:
            handle_dev_mode_user("admin", "203.0.113.195")
        assert exc_info.value.status_code == status.HTTP_403_FORBIDDEN
        assert "only accepted from localhost" in exc_info.value.detail

    def test_x_dev_user_allowed_on_localhost_in_dev(self, monkeypatch):
        monkeypatch.setattr(sec, "ENV", "development")
        user = handle_dev_mode_user("super_admin", "127.0.0.1")
        assert user.is_super_admin is True
        assert user.has_role("super_admin") is True
        assert user.email == "super_admin@cyberhub.local"


# =============================================================================
# 6. Route-Without-Dependency Detector (Deny by Default)
# =============================================================================

class TestRouteDependencyDetector:
    def test_every_route_declares_a_security_dependency(self):
        """Scans all registered routes in app.routes.

        Fails if any endpoint has no security dependency (except '/' and '/health').
        """
        exempt_paths = {"/", "/health", "/ready", "/api/webhooks/payments"}
        unprotected_routes = []

        for route in app.routes:
            if not isinstance(route, APIRoute):
                continue

            path = route.path
            if path in exempt_paths:
                continue

            # Check route-level or router-level dependencies
            has_dep = bool(route.dependencies)

            # Also check parameter dependencies in endpoint signature
            if not has_dep and hasattr(route, "dependant") and route.dependant:
                if route.dependant.dependencies:
                    has_dep = True

            if not has_dep:
                unprotected_routes.append(f"{list(route.methods)} {path}")

        assert not unprotected_routes, (
            f"DENY-BY-DEFAULT VIOLATION: Found unprotected routes with no auth dependency:\n"
            f"{chr(10).join(unprotected_routes)}"
        )
