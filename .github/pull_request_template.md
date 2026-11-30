## Description
<!-- Provide a brief description of changes, context, and motivation -->

## Checklist
- [ ] **Tests**: Unit / Integration tests added or updated. All tests pass (`pytest` / `npm run test`).
- [ ] **Migrations Reviewed**:
  - [ ] Migration is strictly idempotent (`IF NOT EXISTS`, `ON CONFLICT`).
  - [ ] No unapproved `DROP TABLE` or `TRUNCATE` operations (passes `npm run check:migrations`).
  - [ ] RLS policies enabled and verified for new tables.
  - [ ] Reversible rollback SQL documented in `supabase/migrations/README.md`.
- [ ] **Security**:
  - [ ] No secrets, keys, or tokens committed (passes `gitleaks` and `npm run check:secrets`).
  - [ ] Authentication, RBAC, and branch-scoping dependencies applied to all new endpoints.
  - [ ] PII and sensitive parameters masked in logging filters.
- [ ] **Types & Linting**:
  - [ ] TypeScript types updated (`client/src/types/database.ts`).
  - [ ] Clean lint run (`ruff check` and `npm run lint`).
- [ ] **UI & Accessibility**:
  - [ ] Visual regression / layout check completed.
  - [ ] Accessible semantic tags, labels, and keyboard navigability preserved.
