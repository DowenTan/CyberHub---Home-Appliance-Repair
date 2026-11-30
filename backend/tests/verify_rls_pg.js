import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';

async function main() {
  const db = new PGlite();

  // 1. Setup Auth schema & helper functions for test runner
  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE SCHEMA IF NOT EXISTS storage;

    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$ LANGUAGE sql STABLE;

    CREATE OR REPLACE FUNCTION auth.role() RETURNS text AS $$
      SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), 'anon');
    $$ LANGUAGE sql STABLE;

    CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb AS $$
      SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
    $$ LANGUAGE sql STABLE;

    CREATE TABLE IF NOT EXISTS storage.buckets (
      id text PRIMARY KEY,
      name text NOT NULL,
      public boolean DEFAULT false,
      file_size_limit bigint,
      allowed_mime_types text[]
    );

    CREATE TABLE IF NOT EXISTS storage.objects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bucket_id text REFERENCES storage.buckets(id),
      name text NOT NULL,
      owner uuid,
      created_at timestamptz DEFAULT now()
    );

    CREATE OR REPLACE FUNCTION storage.foldername(name text)
    RETURNS text[] AS $$
      SELECT string_to_array(name, '/');
    $$ LANGUAGE sql IMMUTABLE;
  `);

  // Load and apply C4 migration
  const migrationPath = path.resolve('supabase/migrations/20261110231500_rls_and_storage.sql');
  const migrationSql = fs.readFileSync(migrationPath, 'utf8');

  // Run 1: Apply migration
  await db.exec(migrationSql);

  // Run 2: Apply migration again to assert idempotency
  await db.exec(migrationSql);

  // Verification 1: Zero tables in public without RLS
  const nonRlsTables = (await db.query(`
    SELECT tablename FROM pg_tables 
    WHERE schemaname = 'public' AND rowsecurity = false;
  `)).rows.map(r => r.tablename);

  // Verification 2: Check spare_parts_public view exists and hides supplier_cost
  const viewCols = (await db.query(`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'spare_parts_public';
  `)).rows.map(r => r.column_name);

  const hasSupplierCost = viewCols.includes('supplier_cost');

  // Setup Test Users: User A, User B, Technician C
  const userA = '11111111-1111-1111-1111-111111111111';
  const userB = '22222222-2222-2222-2222-222222222222';
  const techUser = '33333333-3333-3333-3333-333333333333';
  const superUser = '99999999-9999-9999-9999-999999999999';

  // Seed base profiles as service_role
  await db.exec(`
    SET request.jwt.claim.role = 'service_role';
    SET request.jwt.claim.sub = '${superUser}';

    INSERT INTO public.profiles (id, full_name, email, account_status)
    VALUES 
      ('${userA}', 'User A', 'usera@test.com', 'active'),
      ('${userB}', 'User B', 'userb@test.com', 'active'),
      ('${techUser}', 'Tech C', 'techc@test.com', 'active'),
      ('${superUser}', 'Super Admin', 'super@test.com', 'active')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.technician_profiles (id, user_id, employee_code, full_name, specialty, zone)
    VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '${techUser}', 'TECH-C', 'Tech C', 'HVAC', 'KL')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.user_roles (user_id, role, branch_id)
    VALUES 
      ('${userA}', 'customer', NULL),
      ('${userB}', 'customer', NULL),
      ('${techUser}', 'technician', NULL),
      ('${superUser}', 'super_admin', NULL)
    ON CONFLICT (user_id, role, branch_id) DO NOTHING;
  `);

  // Verification 3: User A vs User B Isolation on appliances and addresses
  // Insert as User A
  await db.exec(`
    SET ROLE authenticated;
    SET request.jwt.claim.role = 'authenticated';
    SET request.jwt.claim.sub = '${userA}';

    INSERT INTO public.addresses (id, user_id, street_address, city, state, postal_code)
    VALUES ('a1111111-1111-1111-1111-111111111111', '${userA}', '123 Street A', 'KL', 'WP', '50000');

    INSERT INTO public.appliances (id, owner_id, category, brand, model)
    VALUES ('a2222222-2222-2222-2222-222222222222', '${userA}', 'Refrigerator', 'Samsung', 'RT38');
  `);

  // Query as User B
  await db.exec(`
    SET ROLE authenticated;
    SET request.jwt.claim.role = 'authenticated';
    SET request.jwt.claim.sub = '${userB}';
  `);

  const userBAddresses = (await db.query(`SELECT * FROM public.addresses WHERE user_id = '${userA}'`)).rows;
  const userBAppliances = (await db.query(`SELECT * FROM public.appliances WHERE owner_id = '${userA}'`)).rows;

  // Attempt delete as User B on User A's address
  await db.query(`DELETE FROM public.addresses WHERE id = 'a1111111-1111-1111-1111-111111111111'`);

  // Check row still exists as service_role
  await db.exec(`
    RESET ROLE;
    SET request.jwt.claim.role = 'service_role';
  `);
  const addressStillExists = (await db.query(`SELECT * FROM public.addresses WHERE id = 'a1111111-1111-1111-1111-111111111111'`)).rows.length === 1;

  // Verification 4: Technician Job Scoping & Status Transition
  const orderId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  await db.exec(`
    SET request.jwt.claim.role = 'service_role';

    INSERT INTO public.repair_requests (id, customer_id, issue_description, status, assigned_tech_code)
    VALUES ('${orderId}', '${userA}', 'AC not cooling', 'dispatched', 'TECH-C')
    ON CONFLICT (id) DO NOTHING;
  `);

  // Technician C updates status via technician_update_job_status()
  await db.exec(`
    SET request.jwt.claim.role = 'authenticated';
    SET request.jwt.claim.sub = '${techUser}';
  `);

  const techUpdateResult = (await db.query(`
    SELECT public.technician_update_job_status('${orderId}', 'in_progress', 'Started troubleshooting') as success;
  `)).rows[0].success;

  // Verify status updated to in_progress
  await db.exec(`SET request.jwt.claim.role = 'service_role';`);
  const updatedStatus = (await db.query(`SELECT status FROM public.repair_requests WHERE id = '${orderId}'`)).rows[0].status;

  // User B (non-technician) calling technician_update_job_status() should fail
  await db.exec(`
    SET request.jwt.claim.role = 'authenticated';
    SET request.jwt.claim.sub = '${userB}';
  `);

  let unauthorizedTechUpdateBlocked = false;
  try {
    await db.query(`SELECT public.technician_update_job_status('${orderId}', 'completed');`);
  } catch (err) {
    unauthorizedTechUpdateBlocked = true;
  }

  // Verification 5: Privilege Escalation Prevention on profiles.account_status
  await db.exec(`
    SET request.jwt.claim.role = 'authenticated';
    SET request.jwt.claim.sub = '${userA}';
  `);

  let profileEscalationBlocked = false;
  try {
    await db.query(`UPDATE public.profiles SET account_status = 'suspended' WHERE id = '${userA}'`);
  } catch (err) {
    profileEscalationBlocked = true;
  }

  // Verification 6: Privilege Escalation Prevention on user_roles
  let userRolesMutationBlocked = false;
  try {
    await db.query(`INSERT INTO public.user_roles (user_id, role) VALUES ('${userA}', 'super_admin')`);
  } catch (err) {
    userRolesMutationBlocked = true;
  }

  const results = {
    nonRlsTables,
    sparePartsViewHidesCost: !hasSupplierCost && viewCols.length > 0,
    userBIsolationPassed: userBAddresses.length === 0 && userBAppliances.length === 0 && addressStillExists,
    techUpdatePassed: techUpdateResult === true && updatedStatus === 'in_progress' && unauthorizedTechUpdateBlocked,
    profileEscalationBlocked,
    userRolesMutationBlocked,
  };

  fs.writeFileSync(path.resolve('backend/tests/rls_test_result.json'), JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
