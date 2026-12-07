# STO AI Studio — Project Status

This status summarizes verified repository implementation. It is not a product specification or an approved roadmap. Source code is the implementation source of truth; Notion remains the product specification source.

## Current Project Stage

**PRODUCT DIRECTION: AI Image-to-Video for Visual Support and entertainment venue visuals.** The current repository is partially implemented: it has authenticated Project Management, the Generator's Image and Image-to-Video UI workflows, Asset Library, Prompt Library, and Development Preview, but no provider-backed video execution.

**Latest database verification:** Seven repository migrations, including the corrective Generation Job RPC authorization migration, were applied to disposable local Supabase stack `sto-verify-20261203` (PostgreSQL `127.0.0.1:56322`). pgTAP passed 35/35 assertions. A temporary API-handler integration harness passed 6/6 tests with local Auth, DB, Storage, and controlled mock output. This did not exercise the exported Next.js HTTP route or any real provider.

**Higgsfield video schemas:** Six provider endpoint IDs and request shapes from the owner-supplied brief have typed metadata and pure validators. They remain owner-supplied/unverified, unavailable, and non-selectable. No Higgsfield adapter is registered and no Higgsfield request was made.

**Video Infrastructure Foundation V1 (code implemented, database unverified):** Three additive migrations add `submitted`, extend the existing `generation_jobs` table with per-owner idempotency/retry/scheduling/lease/cancellation fields, and prevent a recorded cancellation from racing into completion. Service-role-only `SECURITY DEFINER` RPCs claim jobs with `SKIP LOCKED`, validate lease-bound transitions, require matching metadata and a private Storage object before video completion, and enforce active-user ownership for cancellation and job creation. Authenticated direct inserts for the video mock provider are blocked by a restrictive RLS policy. A server-side source resolver accepts only a generated-image asset key for a completed image owned by the job user, validates MIME/size/path, and signs for at most five minutes. Video persistence accepts only HTTPS URLs on an exact configured host allowlist, refuses redirects, streams at most 50 MiB, checks MP4 content type/signature, and writes to the private `generation-results` bucket at a deterministic owner/job path. Worker contracts cover lease claim, submission, polling, retry/backoff, timeout, cancellation, and recovery; a deterministic mock provider simulates these states. The Development Preview demo API is separate and in-memory; no persistent video job API, scheduled worker process, video Asset Library view, or real provider adapter is connected. The migrations and 16-assertion pgTAP suite have not been applied or run.

## Verified Completed Work

- **IMPLEMENTED:** Next.js 16 App Router, React 19, strict TypeScript, npm, and Tailwind CSS 4 foundation.
- **IMPLEMENTED:** Dark design tokens and font setup in `src/app/globals.css` and `src/app/layout.tsx`.
- **IMPLEMENTED:** App shell, collapsible sidebar, header, footer, and skip link.
- **IMPLEMENTED:** Dashboard layout with disabled quick actions and explicit demo-data labeling.
- **IMPLEMENTED:** Reusable Button/IconButton, Input, Textarea, Badge, Skeleton, EmptyState, and ErrorState components.
- **IMPLEMENTED:** Supabase SSR login/logout and active-profile/role enforcement for protected application routes.
- **IMPLEMENTED:** Project list, create, detail, edit, archive, and restore workflows with server-side authorization.
- **IMPLEMENTED:** Generator Image remains a browser-local mock preview. Image-to-Video now submits to a Development Preview-only, in-memory mock job API, validates source metadata/upload signatures, advances the existing video worker lifecycle, polls queued/processing/completed/failed/cancelled states, and supports cancellation. No mock video fixture is available, so completion shows the source still and explicit output metadata; it creates no video URL/file, persistent job, or Asset Library entry. No external provider is called.
- **IMPLEMENTED:** Model Registry V1 in `src/lib/generation/model-registry.ts` centralizes provider/model identity, workflow and modality compatibility, capabilities, typed parameters, defaults, availability status, provider requirements, and evidence/cost metadata. Generator selections are filtered from this registry; image and video state remain separate and are preserved when switching workflows. Only local mock models are selectable in the current UI.
- **IMPLEMENTED, EXECUTION GATED:** The image-generation API now delegates request validation, model/provider resolution, lifecycle orchestration, and persistence through the Generation Service. Gemini execution is explicitly inactive until separately activated and database security is locally verified; the UI remains on local mock previews.
- **IMPLEMENTED:** Generation Service V1 contracts, provider adapter interface, deterministic local Mock Provider, Gemini adapter normalization/error translation, readiness resolution, timeout/cancellation handling, output validation, and injected lifecycle/persistence orchestration. The Supabase persistence adapter uses the existing lifecycle RPC and private generation-results bucket.
- **IMPLEMENTED:** Node.js `node:test` infrastructure with TypeScript loading through the existing TypeScript dependency. `npm test` runs generation and injected API-handler suites; `npm run test:coverage` reports built-in coverage without enforcing a threshold.
- **IMPLEMENTED AND LOCALLY VERIFIED:** Generation-job lifecycle authorization revokes browser lifecycle updates and exposes a service-role-only `SECURITY DEFINER` wrapper. It checks PostgREST's verified `auth.role()` and `auth.jwt()->>'role'` claims before invoking the private lifecycle implementation, which validates active profile, ownership/Admin access, transitions, and result metadata. Browser writes to generation output Storage remain restricted.
- **IMPLEMENTED:** Development-only Preview Mode with mock data and server-side guards against generation and persistence.
- **IMPLEMENTED:** Asset Library derives each output from completed generation-job metadata and the private `generation-results` bucket; no duplicate asset table or image binary store was added. The image pipeline validates PNG/JPEG bytes and size, writes owner/job/index scoped paths, cleans partial uploads, and only signs completed-job paths matching the owner and job. Asset views retain owner, project, job, and output-index linkage.
- **IMPLEMENTED:** Prompt Library routes, validated CRUD actions, workspace search/filter/sort, per-user favorites, and Generator handoff.
- **IMPLEMENTED:** Prompt templates distinguish image and video/motion types. Motion direction, camera movement, loop instructions, duration, aspect ratio, and future workflow settings are stored in an extensible JSONB object. The Generator offers a local still-preview simulation; provider-backed video generation is not implemented.

## Partial Work

- **MOCKED:** Dashboard statistics, project list, recent activity, and system status are illustrative static data.
- **LOCALLY VERIFIED:** Seven migrations, including the new corrective RPC authorization migration, applied sequentially to the disposable local stack. The repository pgTAP suites passed 35/35 assertions. No remote project was accessed.
- **PARTIALLY IMPLEMENTED:** Gemini image execution is represented by a server adapter but remains gated pending separate explicit activation. No real provider credentials, provider responses, or hosted Storage behavior were tested; the Generator UI uses local mock previews.
- **PARTIALLY IMPLEMENTED:** Gemini and Higgsfield code foundations are represented in the registry. Gemini adapter/model settings and cost values are not live-verified; legacy Gemini cost metadata is marked unverified and is not displayable. Six Higgsfield video endpoint schema definitions have pure validators based on owner-supplied specifications, not independently verified provider documentation. All remain disabled; no Higgsfield generation adapter is registered. The older Seedance 2.5 text-to-video catalog placeholder also remains unavailable.
- **PARTIALLY IMPLEMENTED:** The image service remains synchronous. The new video worker/storage contracts and SQL lease foundation are code-only pending migration verification and worker scheduling. Higgsfield endpoint schemas are unavailable; no provider-backed video execution is implemented.
- **BLOCKED BY VERIFICATION/APPROVAL:** The API rejects non-mock provider execution until explicit provider activation and verified persistence are supplied. No provider was activated or called during this milestone.
- **PARTIALLY IMPLEMENTED:** A durable video lease/claim schema and one-job worker runner exist in code. There is no deployed or scheduled worker process, and the new schema is unverified.

## Not Implemented

- **NOT IMPLEMENTED:** A deployed/scheduled worker, persistent video-generation API/UI, provider-backed Image-to-Video generation, video Asset Library retrieval UI, batch generation, review/approval, comparison, variation/upscale, notifications, or settings workflows. The Development Preview mock API is process-memory-only and does not create video files or durable assets.
- **PARTIALLY VERIFIED:** Automated Node.js tests cover registry/contracts/mock/orchestration and the generation API handler using injected external dependencies. A temporary local integration harness also exercised the handler factory, local Auth, lifecycle RPC, DB, Storage, signed download, owner isolation, and failure handling. It was not a full Next.js HTTP E2E test. Browser tests are not configured.

## Current Blockers

- **NOT VERIFIED:** No hosted Supabase project was accessed; remote schema parity and hosted deployment remain unverified. Do not infer remote state from the disposable local stack.
- **NOT VERIFIED:** Additive video migrations `20261203150000_generation_video_status.sql`, `20261203150100_video_job_worker_foundation.sql`, and `20261203150200_prevent_cancelled_video_completion.sql`, including their RLS/RPC/Storage behavior, have not been applied or tested in PostgreSQL. Docker socket access is denied inside this sandbox; persistent Supabase resources were not touched.
- **NOT VERIFIED:** Real Gemini/Higgsfield credentials, provider connectivity, endpoint schema parity, model access, model-specific pricing, or paid generation. The Higgsfield estimate-based readiness method was not called. Real provider activation remains disabled.
- **PARTIALLY VERIFIED:** Integration exercised the production handler factory with injected service execution; it did not run the exported Next.js `POST` route through an HTTP server. The real lifecycle adapter, RPC, DB, and Storage were exercised through this handler factory and service layer.

Hosted deployment and real-provider activation remain separate approval and verification steps.

## Active Task

**VIDEO INFRASTRUCTURE FOUNDATION V1:** Provider-independent worker and video output contracts plus a mock provider are implemented. A Development Preview-only UI/API demo now exercises the in-memory lifecycle. Persistent job creation/storage, database migration validation, worker scheduling, real provider calls, and video Asset Library retrieval remain gated.

## Recommended Next Task

Apply and test the three video migrations only on the established disposable local Supabase stack, run the video pgTAP suite, and exercise the Supabase video-job store against actual Storage. Then add a scheduled worker entrypoint and secure video Asset Library retrieval; independently confirm model schemas/output hosts before connecting any disabled provider adapter.

## Verification Status

- **PASSED:** `npm run typecheck`, `npm run lint`, `npm run build`, and `git diff --check` for the Prompt Library v1 changes.
- **PASSED:** `npm run typecheck` and `npm run lint` after the Generator mock-workflow update.
- **PASSED:** `npm run typecheck` and `npm run lint` after Model Registry V1 integration.
- **PASSED:** `validateModelRegistry()` runtime check with Node; unique identifiers, provider references, valid parameter defaults, and selectable defaults passed. Workflow filter/default behavior was checked directly. No external provider was called.
- **PASSED:** Generation Service runtime checks with in-memory persistence covered request/settings validation, successful image and video mock lifecycles, failure transition, deterministic execution, unavailable model rejection, provider activation gating, and timeout handling. No database or external provider was used.
- **PASSED:** `npm test` — 35 Node.js tests passed across API handler, registry, contracts, mock adapter, and orchestration.
- **PASSED:** `npm run test:coverage` — API handler 94.19% lines, image output pipeline 96.83%, result view 97.92%, asset helpers 85.84%, orchestrator 86.67%, registry 95.83%, all imported modules 73.91% lines (81.38% branches, 84.72% functions). Coverage is informational; no threshold is enforced.
- **PASSED:** Asset & Output Pipeline V1 added six tests for image metadata validation, safe owner/job scoped object paths, partial-upload cleanup, safe completed-job link generation, job/project/owner linkage, and no links for failed jobs. Together with the existing orchestrator persistence-failure cases, unsuccessful output storage/completion does not report a completed job.
- **PASSED:** Disposable Supabase verification applied 7/7 migrations and ran pgTAP suites with 35/35 assertions. The wrapper owner is `postgres`, `SECURITY DEFINER` is enabled, `search_path` is empty, only `service_role` can execute the public RPC, and the private implementation has no service-role execute grant.
- **PASSED:** Temporary Node integration suite against the disposable local stack: 6/6 tests passed for local Auth, handler-factory request flow, job lifecycle, metadata, Storage upload, signed download, owner/non-owner access, Storage upload failure, invalid completion metadata, cleanup, and credential-safe responses/logs. No application credentials were printed or persisted.
- **PARTIALLY VERIFIED:** This was not full Next.js HTTP E2E. The integration harness used the production handler factory and real service/DB/Storage dependencies but injected a controlled mock execution adapter. No live provider or hosted Supabase integration was tested.
- **NOT VERIFIED:** Browser-based workflow switching and model selection for this change were not run in this task; persistence follows the existing mounted-workflow/component state pattern.
- **PASSED:** Development Preview Prompt Library search, category/favorite filtering, prompt detail/copy feedback, create form, and Generator handoff were exercised in the browser. Mock changes remained local and AI generation stayed disabled.
- **PASSED:** Generator workflow switching, prompt retention, motion-preset append behavior, history source selection, and disabled generation in Development Preview were exercised in the browser.
- **NOT VERIFIED:** Local mock submission and output retry were not browser-tested because the available page was in Development Preview, where generation is intentionally disabled.
- **NOT VERIFIED:** Hosted Supabase schema/migration state and live Gemini generation.
- **PASSED:** `npm test` (41 tests), `npm run test:coverage`, and `npm run typecheck`. Targeted ESLint passed for generation/API files. Full `npm run lint` could not enumerate the missing `.agents` directory in this environment.
- **PASSED:** `npm run typecheck` and `npm run lint` after the API handler testability changes.
- **PASSED:** Current Higgsfield schema-foundation validation: `npm test` (55/55), `npm run typecheck`, and `npm run lint`. Coverage reported 99.39% lines for the pure Higgsfield video schema builder, 97.07% for the model registry, and 78.79% overall lines (78.11% branches, 87.78% functions). Tests use fixtures only; no provider call occurred.
- **PASSED:** Mock Video E2E demo checks: `npm test` (72/72), `npm run typecheck`, and `npm run lint`. Integration tests cover submit, status polling, mock completion without a fake output URL, provider failure, source-upload signature validation, Development Preview gating, owner isolation, and cancellation. They use the in-memory demo store; no Supabase, Storage, Higgsfield, or paid provider was contacted.
- **NOT RUN:** Video migrations and the 16-assertion `supabase/tests/video_job_worker_foundation.test.sql` were not executed. `docker ps` failed with sandbox permission denied on `/var/run/docker.sock`; no Docker/Supabase environment was changed. Static review found that the original transition RPC could complete a job after cancellation was requested; the additive cancellation guard migration now rejects that race, but it remains unverified until applied and tested in a disposable database.
- **DIAGNOSTIC FAILED:** Full `git diff --check` reports pre-existing CRLF/trailing-whitespace diffs in dirty files such as `AGENTS.md` and an older migration. No mass formatting was done. New schema/test files have no trailing whitespace.
- **NOT RUN:** `npm run build`; Next build may load `.env.local`, which this task prohibited accessing. No `.env.local` was opened.
