# Database Partitioning Architecture Plan (> 5M Rows)

> **Tables in Scope**: `public.audit_logs`, `public.job_status_events`  
> **Threshold for Execution**: Table size exceeding **5,000,000 rows** or disk usage > 10 GB  
> **Strategy**: Declarative PostgreSQL Range Partitioning by Month (`PARTITION BY RANGE (timestamp)`)

---

## 1. Context & Motivation
At scale, write-heavy appending of audit records and dispatch status telemetry degrades B-tree index maintenance times, causes autovacuum bloat, and slows analytical time-range scans.

Range partitioning splits the single monolithic table into physical monthly tables while preserving a single transparent logical interface for application queries.

---

## 2. Partitioning Plan for `audit_logs`

### A. Target Table Schema
```sql
CREATE TABLE public.audit_logs_partitioned (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    timestamp timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    user_id uuid,
    action text NOT NULL,
    entity_name text NOT NULL,
    entity_id text,
    changes jsonb,
    ip_address text,
    user_agent text,
    prev_hash text,
    hash text,
    PRIMARY KEY (id, timestamp)
) PARTITION BY RANGE (timestamp);
```

### B. Monthly Partitions Generation
```sql
-- Partition for 2026-11
CREATE TABLE public.audit_logs_y2026m11 PARTITION OF public.audit_logs_partitioned
    FOR VALUES FROM ('2026-11-01 00:00:00+00') TO ('2026-12-01 00:00:00+00');

-- Partition for 2026-12
CREATE TABLE public.audit_logs_y2026m12 PARTITION OF public.audit_logs_partitioned
    FOR VALUES FROM ('2026-12-01 00:00:00+00') TO ('2027-01-01 00:00:00+00');
```

### C. Partition-Local Indexes
Each child partition automatically creates isolated indexes:
```sql
CREATE INDEX idx_audit_logs_y2026m11_ts ON public.audit_logs_y2026m11 (timestamp DESC);
CREATE INDEX idx_audit_logs_y2026m11_action ON public.audit_logs_y2026m11 (action);
```

---

## 3. Migration Runbook (Zero-Downtime Cutover)
1. **Maintenance Window Announcement**: Schedule during off-peak hours (e.g. 03:00 MYT).
2. **Create Shadow Table**: Run script creating `audit_logs_partitioned` and current/future monthly partitions.
3. **Synchronize Historical Data**:
   ```sql
   INSERT INTO public.audit_logs_partitioned
   SELECT * FROM public.audit_logs
   WHERE timestamp >= '2026-01-01 00:00:00+00';
   ```
4. **Rename Atomic Switch**:
   ```sql
   BEGIN;
   ALTER TABLE public.audit_logs RENAME TO audit_logs_legacy;
   ALTER TABLE public.audit_logs_partitioned RENAME TO audit_logs;
   COMMIT;
   ```
5. **Attach Automated Partition Maintenance Job**:
   Configure Supabase `pg_cron` extension to generate the next 3 months of partitions on the 20th of each month.

---

## 4. Cold Archival & Drop Policy
Per statutory PDPA & LHDN 7-year retention requirements:
- Partitions older than **7 years** (84 months) can be detached and archived into cold compressed Parquet storage in S3/Supabase Storage before dropping:
  ```sql
  ALTER TABLE public.audit_logs DETACH PARTITION public.audit_logs_y2019m11;
  -- Export to cold Parquet, then:
  DROP TABLE public.audit_logs_y2019m11;
  ```
- Detach + Drop completes instantaneously in **< 10ms** with zero table locking or VACUUM overhead.
