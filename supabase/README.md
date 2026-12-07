# Supabase database setup

The migrations in `migrations/` are prepared for review only. They have **not**
been applied to a hosted database or validated against a live Supabase project.

The generation migration depends on the profile and project schemas. It adds
generation-job RLS and a private `generation-results` Storage bucket. Apply and
validate migrations in order in a disposable/staging project before relying on
the feature.

The Prompt Library migrations add workspace-readable `prompt_templates`, a
separate user-owned `prompt_template_favorites` relation, and additive
`prompt_type` / `workflow_settings` fields. `prompt_type` distinguishes image
source-creation prompts from video/motion prompts intended for the future
Image-to-Video workflow. The object-valued JSONB settings field holds
workflow-specific metadata such as motion direction, camera movement, loop
instructions, duration, and aspect ratio, and can accept future parameters
without adding columns. Generated media and execution state do not belong in
reusable prompt templates. This preserves the existing RLS architecture and
does not implement video generation.

These migrations depend on the profile authorization schema and are
review-only; do not apply them remotely without the staging review and
verification described here.

## Generation job lifecycle authorization

The corrective migrations `20261127100000_generation_job_lifecycle_hardening.sql`
and `20261203140000_generation_job_rpc_postgrest_auth.sql` revoke authenticated
column-level updates for job lifecycle/result fields and expose
`public.transition_generation_job`. The later migration moves the original
implementation into `black_owl_private` and replaces the public RPC with a
narrow `SECURITY DEFINER` wrapper. The wrapper validates both `auth.role()`
and `auth.jwt()->>'role'` as `service_role`, then sets the legacy role setting
internally before invoking the private implementation. It is executable only
by `service_role`; the private implementation is not executable by API roles.
The implementation checks that the server-supplied actor has an active profile
and owns the job (or is an Admin), and accepts only `queued → processing`,
`queued/processing → failed`, and `processing → completed` transitions.
Completion metadata must contain job-scoped image paths and the expected image
fields.

The generation API verifies the caller with `getAuthState` before using the
server-only Supabase service client. `SUPABASE_SERVICE_ROLE_KEY` is required
for lifecycle transitions and private Storage uploads/cleanup; it must remain
server-side and must never be exposed to browser code. The route uses this
client only for the lifecycle RPC and generation output object operations.
Ordinary authenticated clients retain read access under the existing job and
Storage policies but cannot update lifecycle fields, upload, delete, or alter
generation output objects. A restrictive Storage read policy also prevents a
separate permissive policy from exposing an output before its job is complete.

The service-role key is a broad Supabase credential. Keep its use inside the
server route and the `server-only` helper; do not use it for general table
queries or profile writes. The wrapper checks the role from PostgREST's
verified JWT context. A disposable local probe confirmed that `auth.role()`
and `auth.jwt()->>'role'` report `service_role`, while the legacy individual
role setting did not. The route supplies the actor ID only after verifying
the user's session and active profile. Seven migrations and the pgTAP suites
passed against disposable local Supabase project `sto-verify-20261203`; this
does not establish hosted schema parity or production readiness.

The hardening migration depends on the original generation-job migration and
must be included in the same reviewed rollout before enabling the provider
endpoint. Do not treat the original generation migration's direct-update or
Storage policies as an acceptable intermediate deployed state.

## Authorization model

- `profiles.id` references `auth.users.id` and cascades when an auth user is
  deleted. The profile role is the database enum `admin | operator`.
- Authenticated users can select only the profile whose ID matches their
  verified `auth.uid()`. They receive no profile insert, update, or delete
  grants, and there are no write policies. This prevents browser requests from
  assigning roles, changing roles, or reactivating a profile, including the
  caller's own profile.
- Administrative profile changes must use a trusted server-only operation.
  `service_role` bypasses RLS and is therefore highly privileged; never expose
  its credential to a browser or accept it from a client. The database grants
  here grant it profile reads only; it has no profile write grants.
- Future profile-management operations must be implemented as narrow,
  server-invoked database functions, not arbitrary table updates using a
  service-role client. The server must verify the Supabase identity from the
  request's signed auth token, derive the actor from that verified context,
  and invoke the function with the user's JWT so `auth.uid()` supplies the
  actor identity. The function must independently require that `auth.uid()`
  resolves to an active Admin profile before an administrative action.
- Each management function must validate that the target exists in
  `auth.users`, whitelist the fields it may change, enforce the specific
  allowed transition, reject self-role changes and self-reactivation, and
  write the audit event in the same database transaction as the profile
  change. In particular, reject arbitrary client-supplied profile patches.
  Use `SECURITY DEFINER` only for these narrow functions, set an empty or
  otherwise fixed safe `search_path`, schema-qualify referenced objects, and
  revoke default `EXECUTE` from `PUBLIC`, `anon`, and `service_role`; grant
  execution only to the intended caller role. Never accept a client-supplied
  actor ID or treat a submitted role as proof of authorization.
- `service_role` may be used server-side for Auth administration tasks that
  require it, such as sending an invitation, but must never be exposed to
  browser code or used to perform profile writes. If an Auth admin API call is
  involved, record the resulting profile/audit operation through the
  authenticated administrator's verified JWT context; do not pass a claimed
  actor ID from the client. Direct service-role database operations do not
  carry a verified end-user `auth.uid()` and must not be used where an
  attributable profile audit event is required.
- Profile insertions ordinarily create `profile_provisioning` audit events;
  updates create `role_change`, `activation`, or `disable` events as
  applicable. The only `admin_bootstrap` event is produced by the private,
  one-time bootstrap function described below. `invitation` is reserved for a
  future narrow, authenticated invitation workflow; this migration does not
  infer an invitation from a profile insert. Audit writes are transactionally
  coupled to profile changes. `anon` and `authenticated` have no audit table
  grants or policies, and `service_role` has read-only audit access.
- The initial database-owner bootstrap has no end-user JWT, so its audit
  `actor_id` is null. For future management operations, `auth.uid()` inside
  the database function/trigger derives the actor from the verified JWT; the
  client cannot choose that value.

## Enforcing disabled profiles

The session-refresh proxy refreshes Supabase auth tokens; it does not check
`profiles.is_active`. An inactive user can retain and continue using an
existing Auth session unless application-side authorization rejects them.
Every protected server-rendered page and every protected server/API/data
mutation must check the verified user identity and require a matching active
profile. Client-side checks or proxy token refresh alone are not sufficient.

If disablement must terminate existing sessions immediately, the trusted
disable operation must additionally revoke the user's Auth sessions or ban the
Auth user through the Supabase Auth administration mechanism. Changing
`profiles.is_active` alone does not revoke tokens or sessions.

## Initial Admin bootstrap

Do not make the first registrant an Admin. Before accepting users, disable
public signups in the Supabase Auth provider settings. Create or invite the
designated administrator from the Supabase Dashboard, verify their identity
out of band, and note that user's `auth.users.id`.

The migration creates a private one-row bootstrap state table and a
`SECURITY DEFINER` bootstrap function. The function can be executed only by
the `postgres` database-owner role; it also checks `session_user`. It takes a
transaction-scoped advisory lock, locks and checks the one-time state, refuses
to proceed if an Admin already exists, and verifies the exact designated UUID
exists in `auth.users`. It never selects an arbitrary or first registered
user. The private pending target is set only inside this function; the audit
trigger consumes it when that profile is inserted. This state is not a
caller-settable custom configuration variable, and application roles cannot
read or modify it. These assumptions are environment-dependent: `session_user`
must actually be `postgres`, and the function must be owned by the intended
trusted database role with the required table privileges. Confirm both facts
in a disposable staging project before calling it; do not weaken the check to
make it work under an unverified role.

In the same staging SQL session, verify the login identity and function
definition/owner before bootstrap:

```sql
SELECT session_user, current_user;

SELECT
  p.proowner::pg_catalog.regrole AS function_owner,
  p.prosecdef AS security_definer,
  p.proconfig AS function_settings
FROM pg_catalog.pg_proc AS p
WHERE p.oid =
  'black_owl_private.bootstrap_initial_admin(uuid,text)'::regprocedure;
```

Proceed only if `session_user` is `postgres`, the function owner is the
reviewed trusted database role (expected to be `postgres` in this setup),
`security_definer` is true, and `function_settings` includes the empty
`search_path`. The `SECURITY DEFINER` owner is established by whichever
database role creates the function; `SET search_path = ''` is fixed in the
function definition but does not by itself verify or constrain that owner.

```sql
BEGIN;

SELECT black_owl_private.bootstrap_initial_admin(
  'REPLACE-WITH-VERIFIED-AUTH-USER-UUID'::uuid,
  'Designated Administrator'
);

COMMIT;
```

If any check or insert fails, roll back the transaction; the state change,
profile, and audit event roll back together, and the transaction lock is
released. Concurrent calls serialize on the same fixed advisory-lock key. The
second call rechecks the committed one-time state and refuses to create
another initial Admin. Normal later Admin profile provisioning cannot access
the private state and is recorded as `profile_provisioning`; subsequent
promotion is recorded as `role_change`.

After commit, verify the designated user has exactly one active Admin profile
and that the matching bootstrap event exists:

```sql
SELECT id, role, is_active
FROM public.profiles
WHERE id = 'REPLACE-WITH-VERIFIED-AUTH-USER-UUID'::uuid;

SELECT event_type, actor_id, target_user_id, details, created_at
FROM public.audit_events
WHERE event_type = 'admin_bootstrap'
  AND target_user_id = 'REPLACE-WITH-VERIFIED-AUTH-USER-UUID'::uuid
ORDER BY created_at DESC;
```

Confirm the first query returns exactly the designated active Admin row and
the second returns exactly one bootstrap event created by this operation.
Also confirm the bootstrap state is complete with no pending target:

```sql
SELECT completed, pending_admin_id
FROM black_owl_private.admin_bootstrap_state
WHERE singleton;
```

The final query is for the database owner only. It should return
`completed = true` and `pending_admin_id IS NULL`. If any check fails, stop and
investigate rather than rerunning bootstrap blindly. Do not place a
service-role key in browser code or a checked-in file.

## Verification plan

The repository has a Supabase CLI package but no PostgreSQL client or running
local database in the current development environment. The CLI has not been
successfully run here, so transaction behavior and database-level assertions
remain unverified. **Do not apply this migration unless the selected
migration runner executes the entire file as one PostgreSQL transaction.**
Confirm that runner behavior in its documentation and verify rollback on a
disposable staging project before any other use. Do not add `BEGIN`/`COMMIT`
around the file until the chosen runner's transaction behavior is known; a
runner that already wraps migrations may handle explicit transaction commands
differently.

If a staging migration fails or is interrupted, do not blindly rerun this
non-idempotent migration. First inspect the migration history and catalogs to
determine whether the transaction rolled back completely. If the runner did
not use a transaction and objects were partially created, stop and restore a
clean disposable database or prepare a separately reviewed recovery migration.
Do not manually drop potentially dependent objects or mark the migration
applied without a reviewed recovery plan.

After human review, validate it against a disposable local/staging Supabase
project before any hosted production migration:

1. Apply the migration to the disposable project using its approved migration
   workflow. Run these SQL checks and confirm the enum has exactly two rows,
   the FK delete action is `c` (cascade), both `relrowsecurity` values are
   true, `authenticated` and `service_role` have only `SELECT` on profiles,
   and `anon` and `authenticated` have no audit table grants:

   ```sql
   SELECT e.enumlabel
   FROM pg_catalog.pg_type AS t
   JOIN pg_catalog.pg_enum AS e ON e.enumtypid = t.oid
   WHERE t.typnamespace = 'public'::regnamespace
     AND t.typname = 'profile_role'
   ORDER BY e.enumsortorder;

   SELECT c.conname, c.confdeltype
   FROM pg_catalog.pg_constraint AS c
   WHERE c.conrelid = 'public.profiles'::regclass
     AND c.contype = 'f';

   SELECT c.relname, c.relrowsecurity
   FROM pg_catalog.pg_class AS c
   WHERE c.oid IN (
     'public.profiles'::regclass,
     'public.audit_events'::regclass
   )
   ORDER BY c.relname;

   SELECT grantee, table_name, privilege_type
   FROM information_schema.table_privileges
   WHERE table_schema = 'public'
     AND table_name IN ('profiles', 'audit_events')
   ORDER BY table_name, grantee, privilege_type;

   SELECT
     role_name,
     pg_catalog.has_sequence_privilege(
       role_name,
       pg_catalog.pg_get_serial_sequence('public.audit_events', 'id'),
       'USAGE'
     ) AS can_use,
     pg_catalog.has_sequence_privilege(
       role_name,
       pg_catalog.pg_get_serial_sequence('public.audit_events', 'id'),
       'SELECT'
     ) AS can_select,
     pg_catalog.has_sequence_privilege(
       role_name,
       pg_catalog.pg_get_serial_sequence('public.audit_events', 'id'),
       'UPDATE'
     ) AS can_update
   FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS roles(role_name);

   SELECT
   CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
        ELSE role_info.rolname
   END AS grantee,
   acl.privilege_type,
   acl.is_grantable
   FROM pg_catalog.pg_class AS seq
   CROSS JOIN LATERAL pg_catalog.aclexplode(
   COALESCE(seq.relacl, pg_catalog.acldefault('S', seq.relowner))
   ) AS acl
   LEFT JOIN pg_catalog.pg_roles AS role_info ON role_info.oid = acl.grantee
   WHERE seq.oid =
   pg_catalog.pg_get_serial_sequence('public.audit_events', 'id')::regclass
   ORDER BY grantee, acl.privilege_type;

   SELECT
   p.proowner::pg_catalog.regrole AS function_owner,
     p.prosecdef AS security_definer,
     p.proconfig AS function_settings
   FROM pg_catalog.pg_proc AS p
   WHERE p.oid =
     'black_owl_private.bootstrap_initial_admin(uuid,text)'::regprocedure;

   SELECT
     role_name,
     pg_catalog.has_function_privilege(
       role_name,
       'black_owl_private.bootstrap_initial_admin(uuid,text)'::regprocedure,
       'EXECUTE'
     ) AS can_execute
   FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS roles(role_name);
   ```

   Confirm all three sequence privileges are false for each application role,
   and that the sequence ACL contains no grants to `PUBLIC`, `anon`,
   `authenticated`, or `service_role` (sequence access for the trusted owner
   is expected). The effective-privilege checks also catch inherited role
   grants. Confirm
   the bootstrap function owner is the reviewed trusted role (expected to be
   `postgres` in the documented setup), `security_definer` is true, and
   `function_settings` contains the empty `search_path`. Confirm no listed
   application role can execute the bootstrap function. Also verify separately
   that `session_user` is `postgres` in the exact staging SQL session used for
   bootstrap.
2. Create two test auth users and provision their test profiles as the
   database owner in the disposable project (or through separately reviewed
   test RPCs once those are implemented). Authenticate as each user and verify
   a `SELECT` from `public.profiles` returns only that user's row. Verify an
   unauthenticated `anon` query is denied.
3. As an `authenticated` user, attempt `INSERT`, `UPDATE`, and `DELETE` on
   `public.profiles`, including attempts to set `role = 'admin'`, change the
   caller's role, set `is_active = false`, and change it back to `true`. Each
   write must be denied by table privileges (not merely filtered by RLS).
   Confirm ordinary profile reads still work for the row owner.
4. As both `anon` and `authenticated`, attempt `SELECT`, `INSERT`, `UPDATE`,
   and `DELETE` on `public.audit_events`. All must be denied. Confirm direct
   service-role `INSERT`, `UPDATE`, and `DELETE` on that table are also denied.
5. As `service_role`, attempt direct `INSERT`, `UPDATE`, and `DELETE` on
   `public.profiles`; all must be denied by table grants. Attempt to call
   `black_owl_private.bootstrap_initial_admin`; execution must be denied.
   Confirm that only the `postgres` database-owner session can call it and
   that a second call after successful bootstrap is rejected.
6. In a disposable database, run two bootstrap calls concurrently with
   different designated users. Confirm they serialize and only one can
   complete, leaving one `admin_bootstrap` audit event and no pending target.
   Also verify an ordinary later Admin profile provisioning path creates
   `profile_provisioning`, not `admin_bootstrap`.
7. After implementing and reviewing the narrow profile-management RPCs,
   attempt operations as an active Admin, an inactive Admin, an operator, and
   an unauthenticated caller. Verify only allowed active-Admin transitions
   succeed; self-role changes, self-reactivation, invalid targets, arbitrary
   profile patches, and unauthorized state transitions fail. Confirm audit
   actor IDs come from `auth.uid()` under each verified user's JWT, not request
   parameters. Verify successful provisioning, role-change, disable, and
   activation events include the expected target and state details. If an
   invitation-specific event is added later, verify it is emitted only by
   its narrow authenticated invitation workflow.
8. In a disposable test only, delete an auth user and verify its profile is
   removed while prior audit events remain. Never perform this destructive
   check against production data.

Do not apply the migration to the hosted database until the SQL, bootstrap
procedure, and staging verification have been reviewed and approved.
