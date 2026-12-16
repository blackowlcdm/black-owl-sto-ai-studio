# Baseline Reconciliation — 2026-12-15

Records how the available development baselines were compared and what was integrated. Uncommitted; owner controls repository history.

## Baselines

| Baseline | Location | State |
|---|---|---|
| A. Nov 27 snapshot | `C:\Wirid\03_Web&Apps\black-owl-sto-ai-studio` (local `main` 9a9d9fa + 43 uncommitted files) | Preserved untouched. |
| B. Staging | `origin/staging` e4d7189 (Dec 10), checked out as a detached worktree at `C:\Wirid\03_Web&Apps\black-owl-sto-ai-studio-staging` | Integration copy; all work below is here. |
| C. Old laptop | Not reachable | `20261207130000_higgsfield_multi_model_i2v.sql`, `20261211140000_higgsfield_hostname_discovery.sql`, `src/app/api/higgsfield-hostname-discovery/route.ts`, and `src/lib/generation/higgsfield-hostname-discovery.ts` exist in no local ref, no GitHub ref (`main`, `staging` re-fetched 2026-12-15), and no file on this machine. **Not recreated.** |

## A vs B result

All 26 files where A differs from B were compared line by line against the whole B tree. A contains the *earlier* architecture that B replaced: an inline image route (`src/app/api/generations/route.ts` with a hard-coded provider map), placeholder video models (`higgsfield-cinema`, `higgsfield-cinema-pro`) with unverified settings in `models.ts`, and a separate `video-workflow-form.tsx` that B folded into `generator-workspace.tsx`. B additionally has the generation service/orchestrator, model registry with validated Higgsfield schemas, video worker, webhook, uploads, `npm test`, and `standardwebhooks`. **Nothing from A was merged**: no A-only content is newer than B. `supabase/snippets/*.sql` in A are personal Studio queries and were left in place.

## Update — migration recovered from staging (2026-12-15)

The old laptop (Ubuntu) is not available; the owner approved recreating its work. Read-only `supabase migration list`/`migration fetch` against `black-owl-sto-ai-studio-staging` (ref `mvgx…`) showed the remote history ends at `20261207130000`; `20261211140000` was never applied anywhere.

- The 13 earlier remote migrations match the repository files exactly (only blank lines and `BEGIN;`/`COMMIT;` differ).
- `20261207130000_higgsfield_multi_model_i2v.sql` was restored verbatim from the remote history. It widens the Higgsfield model allowlist to nine I2V models and patches the video RPCs by exact text replacement. It does not touch grants. The app code for those extra models (registry, UI) was not recovered and is still missing.
- **Line endings:** with `core.autocrlf=true`, Windows checkouts turned `.sql` into CRLF, so installed function bodies contained `\r` and the restored migration failed (`Expected provider assignment was not found`). `.gitattributes` now forces `*.sql` to LF. Never apply migrations from a CRLF checkout.
- All 16 migrations applied in order on the disposable local stack; pgTAP 65/65 passed.
- Hostname discovery (`20261211140000`, route and lib) is not recreated yet; it is scheduled with the Higgsfield video work.

## B vs C (superseded by the update above)

Original notes, kept for history:

- **Remote history mismatch.** Staging reportedly has `20261207130000` applied. This repository lacks that file, so `supabase db push`/`migration list` against staging will report a remote-only migration. Do not apply anything to staging from this worktree until C is merged.
- **Possible overlapping grants.** C may already restore `service_role` SELECT on `generation_jobs`. GRANT/REVOKE are idempotent, so duplicates are harmless, but keep one canonical migration.
- **Ordering.** New migrations here use `20261215…` timestamps and sort after C's `20261207130000` and `20261211140000`; C's files can be added without renaming.
- **Re-verify after merge**: `supabase/tests/generation_job_service_role_privileges.test.sql` pins exact `service_role` privileges per table and will fail if C broadens any grant.

## Migration inventory (local, all applied to a disposable stack)

| # | Migration | Purpose | Functions |
|---|---|---|---|
| 1 | 20261026100000_profiles_and_authorization | Profiles, roles, audit trail, admin bootstrap | 3 |
| 2 | 20261126172300_projects | Projects + RLS | 0 |
| 3 | 20261126173000_ai_generation_jobs | Generation jobs, private `generation-results` bucket | 0 |
| 4 | 20261126180000_prompt_library | Prompt templates and favorites | 0 |
| 5 | 20261126181500_prompt_workflow_types | Image/video prompt types | 0 |
| 6 | 20261127100000_generation_job_lifecycle_hardening | Lifecycle RPC, storage guards | 1 |
| 7 | 20261203140000_generation_job_rpc_postgrest_auth | Service-role-only RPC wrapper | 1 |
| 8 | 20261203150000_generation_video_status | `submitted` status | 0 |
| 9 | 20261203150100_video_job_worker_foundation | Leases, claim/advance RPCs | 4 |
| 10 | 20261203150200_prevent_cancelled_video_completion | Cancellation race trigger | 1 |
| 11 | 20261207100000_higgsfield_kling_pro_video_lifecycle | Higgsfield provider/model pair | 4 |
| 12 | 20261207110000_higgsfield_delivery_metadata | Submission payloads, webhook events | 7 |
| 13 | 20261207120000_video_source_image_uploads | Uploaded source images | 1 |
| 14 | **20261215090000_generation_jobs_service_role_read** (new) | `GRANT SELECT` on `generation_jobs` to `service_role` | 0 |
| 15 | **20261215090100_higgsfield_tables_service_role_least_privilege** (new) | Revoke unintended `UPDATE, TRUNCATE, REFERENCES, TRIGGER` | 0 |

Verified on the local database after applying all 15: unique ordered timestamps; no duplicate function names/overloads; every `SECURITY DEFINER` function pins `search_path=""`; no function executable by `anon`; RLS enabled on all 8 public tables; `anon` holds no table privileges; bucket private; triggers unchanged.

### Fixes and why

- **#14** The video worker (`supabase-video-job-store.ts`) reads `generation_jobs` with the service client for source validation and cancellation checks, but #3 revoked every `service_role` privilege. Exposed by `video_job_worker_foundation.test.sql` failing with `permission denied`. SELECT only; writes remain RPC-only.
- **#15** #12 grants `service_role` `SELECT, INSERT, DELETE` on both Higgsfield tables but its `REVOKE ALL` omitted `service_role`, leaving platform-default `UPDATE, TRUNCATE, REFERENCES, TRIGGER`. The app only SELECTs these tables directly; writes go through postgres-owned `SECURITY DEFINER` functions.

Final `service_role` table privileges: `generation_jobs` SELECT; `profiles` SELECT; `audit_events` SELECT; both Higgsfield tables SELECT/INSERT/DELETE; none on projects or prompt tables.

## Application work in the worktree (source: new on 2026-12-15 unless noted)

- Dashboard on live RLS-scoped data; quick actions link to real routes.
- Generator accepts `?workflow=video`.
- Asset Library filter overflow fix.
- New routes: `/queue` (active + history, status filter, owner-only Cancel for Higgsfield jobs via the existing `/api/video-jobs/[id]/cancel`), `/usage` (30-day UTC counts by model/day; by member for admins; no costs), `/team` (admin, read-only), `/activity` (admin, `audit_events`), `/settings` (account; admin configuration presence).
- Role-aware sidebar (Administration hidden for operators; pages still enforce access server-side).
- `audit_events` added to `database.types.ts`.

## Not implemented (needs approval/spec)

- Review Studio: needs a review/approval data model (database change + Notion spec).
- Team management: adding operators is implemented (2026-12-16, `admin_provision_operator`). Role change, disable, and password reset still need audited admin operations.
- Usage costs: model pricing unverified.
