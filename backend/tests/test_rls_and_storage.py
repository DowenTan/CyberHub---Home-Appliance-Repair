"""Pytest suite for Row-Level Security (RLS) and Storage Access Control (C4).

Validates:
1. Migration file syntax, idempotent clauses, helper functions, and triggers.
2. Direct PostgreSQL / PGlite execution of the RLS migration.
3. Verification that ZERO tables in public schema lack RLS.
4. Tenant isolation (User A cannot read/modify User B's rows).
5. Technician scoping and SECURITY DEFINER status transition validation.
6. Privilege escalation prevention triggers on profiles.account_status and user_roles.
7. Public view spare_parts_public omits sensitive supplier costs.
"""

import json
import subprocess
from pathlib import Path
import pytest

MIGRATION_FILE = Path(__file__).resolve().parent.parent.parent / "supabase" / "migrations" / "20261110231500_rls_and_storage.sql"
VERIFIER_SCRIPT = Path(__file__).resolve().parent / "verify_rls_pg.js"
RESULT_FILE = Path(__file__).resolve().parent / "rls_test_result.json"


class TestRLSMigrationStructure:
    def test_migration_file_exists(self):
        assert MIGRATION_FILE.exists(), f"Migration file missing: {MIGRATION_FILE}"

    def test_all_helper_functions_defined_with_pinned_search_path(self):
        sql = MIGRATION_FILE.read_text(encoding="utf-8")
        helpers = ["is_staff", "has_role", "branch_in_scope", "is_assigned_technician", "technician_update_job_status"]
        for fn in helpers:
            assert f"FUNCTION public.{fn}" in sql, f"Helper function {fn} not defined in SQL"
            assert "SET search_path = public, pg_temp" in sql, "search_path must be pinned"

    def test_spare_parts_public_view_declared(self):
        sql = MIGRATION_FILE.read_text(encoding="utf-8")
        assert "CREATE OR REPLACE VIEW public.spare_parts_public" in sql
        assert "supplier_cost" not in sql.split("CREATE OR REPLACE VIEW public.spare_parts_public")[1].split("FROM public.spare_parts_catalog")[0]

    def test_privilege_escalation_triggers_defined(self):
        sql = MIGRATION_FILE.read_text(encoding="utf-8")
        assert "trg_prevent_profile_status_escalation" in sql
        assert "trg_prevent_user_roles_client_mutation" in sql

    def test_storage_policies_and_buckets_defined(self):
        sql = MIGRATION_FILE.read_text(encoding="utf-8")
        assert "repair-media" in sql
        assert "appliance-documents" in sql
        assert "storage.objects" in sql


class TestPostgresRLSExecution:
    @classmethod
    @pytest.fixture(scope="class", autouse=True)
    def run_pglite_verifier(cls):
        """Execute node backend/tests/verify_rls_pg.js to run migration in isolated PostgreSQL."""
        assert VERIFIER_SCRIPT.exists(), f"Verifier script not found: {VERIFIER_SCRIPT}"
        proc = subprocess.run(["node", str(VERIFIER_SCRIPT)], capture_output=True, text=True)
        assert proc.returncode == 0, f"PGlite verification failed:\n{proc.stderr}\n{proc.stdout}"

    def test_zero_tables_without_rls(self):
        data = json.loads(RESULT_FILE.read_text(encoding="utf-8"))
        assert len(data.get("nonRlsTables", [])) == 0, (
            f"Found tables in public schema without active RLS: {data.get('nonRlsTables')}"
        )

    def test_spare_parts_public_hides_cost(self):
        data = json.loads(RESULT_FILE.read_text(encoding="utf-8"))
        assert data.get("sparePartsViewHidesCost") is True

    def test_user_a_and_b_tenant_isolation(self):
        data = json.loads(RESULT_FILE.read_text(encoding="utf-8"))
        assert data.get("userBIsolationPassed") is True

    def test_technician_scoping_and_status_transition(self):
        data = json.loads(RESULT_FILE.read_text(encoding="utf-8"))
        assert data.get("techUpdatePassed") is True

    def test_profile_escalation_blocked_by_trigger(self):
        data = json.loads(RESULT_FILE.read_text(encoding="utf-8"))
        assert data.get("profileEscalationBlocked") is True

    def test_user_roles_client_mutation_blocked_by_trigger(self):
        data = json.loads(RESULT_FILE.read_text(encoding="utf-8"))
        assert data.get("userRolesMutationBlocked") is True
