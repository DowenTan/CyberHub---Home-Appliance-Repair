# Database Backups & Point-in-Time Recovery (PITR) Runbook (C8)

This document outlines the backup architecture, Point-in-Time Recovery (PITR) policy, and restore drill procedures for the CyberHub production database.

---

## 1. Production Backup Architecture

| Feature | Specification |
|---|---|
| **Mechanism** | Continuous Write-Ahead Log (WAL) Archiving + Physical Daily Base Backups |
| **Recovery Point Objective (RPO)** | **< 2 minutes** (continuous WAL streaming) |
| **Recovery Time Objective (RTO)** | **< 30 minutes** to provision and restore into a scratch instance |
| **Retention Window** | **7 days** (Standard) / **30 days** (Enterprise PITR) |
| **Encryption** | AES-256 encrypted at rest; TLS 1.3 in transit |

---

## 2. Enabling PITR on Production Supabase

1. Navigate to **Supabase Dashboard** -> **Project Settings** -> **Database** -> **Backups**.
2. Select **Point in Time Recovery (PITR)**.
3. Toggle **Enable PITR**.
4. Set retention window to at least **7 days**.
5. Confirm WAL streaming is in **Healthy** status.

---

## 3. Monthly Restore Drill Procedure

A scheduled restore drill must be executed on the **first Tuesday of every month** into an isolated scratch project to verify backup integrity without impacting live traffic.

### Step 1: Create Ephemeral Scratch Project
```bash
# Using Supabase CLI to create scratch project
supabase projects create "cyberhub-restore-drill-$(date +%Y%m)" --org-id "<YOUR_ORG_ID>" --region "ap-southeast-1"
```

### Step 2: Restore from Production Snapshot
In the Supabase Dashboard:
1. Go to Production Project -> **Backups** -> **Point in Time**.
2. Select desired recovery timestamp (e.g., `YYYY-MM-DD 02:00:00 UTC`).
3. Click **Restore to New Project** and select the scratch project created in Step 1.

### Step 3: Verify Integrity with Automated Verification Query
Run against the restored scratch database:
```sql
-- 1. Verify schema count
SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';

-- 2. Verify audit chain validity
SELECT public.verify_audit_chain();

-- 3. Verify zero tables without RLS
SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity;
```

### Step 4: Decommission Scratch Project
Once verification passes, delete the scratch project to prevent unnecessary infrastructure charges:
```bash
supabase projects delete "<SCRATCH_PROJECT_REF>"
```

---

## 4. Manual Dump & Restore Commands (Cold Backup)

For offline compliance backups and developer local sync:

### Export Snapshot:
```bash
# Export schema + data using Supabase db dump
supabase db dump --project-ref "<PROJECT_REF>" -f "cyberhub_backup_$(date +%Y%m%d).sql"

-- Only public schema data (excluding Supabase internal auth/storage tables)
supabase db dump --project-ref "<PROJECT_REF>" --data-only --schema public -f "cyberhub_data_$(date +%Y%m%d).sql"
```

### Restore to Local / Scratch Database:
```bash
# Restore into local Supabase or Postgres
psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -f "cyberhub_backup_$(date +%Y%m%d).sql"
```
