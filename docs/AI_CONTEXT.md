# STO AI Studio — AI Context

## 1. Purpose and authority

This document is a concise orientation to the repository for AI coding agents. It is not a product specification or a substitute for inspecting the code involved in a task.

- **Notion** is the master source for product specifications and product decisions.
- **Source code and configuration** are the source of truth for actual implementation.
- [`AGENTS.md`](../AGENTS.md) governs AI development behavior and approval requirements.
- [`PROJECT_STATUS.md`](../PROJECT_STATUS.md) summarizes current verified implementation and validation status.
- [`docs/FEATURE_IMPLEMENTATION_WORKFLOW.md`](./FEATURE_IMPLEMENTATION_WORKFLOW.md) describes the feature process; [`docs/AI_PROMPT_LIBRARY.md`](./AI_PROMPT_LIBRARY.md) provides optional reusable prompts.
- [`README.md`](../README.md) contains human onboarding and project scripts.

Specifications, plans, mock data, and scaffolding do not prove functionality.

## 2. Verified project snapshot

STO AI Studio is an internal creative-production workspace for Black Owl's Visual Support and entertainment venue visuals. The primary product direction is AI Image-to-Video; image generation is a supporting source-image workflow. The repository uses Next.js 16 App Router, React 19, strict TypeScript, npm, and Tailwind CSS 4.

**Implemented and locally verified:** The application shell includes a responsive collapsible sidebar, header, footer, and skip link. Supabase SSR login/logout and active-profile/role checks protect application routes. Project Management has list, create, detail, edit, archive, and restore code. The Generator Image workflow uses a browser-local mock preview. Image-to-Video has a Development Preview-only in-memory mock API that validates requests, advances the existing worker lifecycle, supports status polling/cancellation, and reports completion without a fabricated video URL or durable storage. The real provider remains inactive. Generation lifecycle authorization was corrected and verified on disposable local Supabase: a public service-role-only wrapper validates PostgREST's `auth.role()` and `auth.jwt()->>'role'`, then delegates to a private lifecycle implementation that checks active profile, ownership/Admin, valid transitions, and output metadata. Seven migrations and 35 pgTAP assertions passed locally. A controlled image mock was integrated through the API-handler factory with real local Auth, database, Storage, signed download, and failure tests. This was not a full Next.js HTTP E2E test and no real provider was called. Asset Library continues to derive outputs from completed generation metadata; Prompt Library and Development Preview boundaries remain unchanged outside the explicitly local video demo.

**Model Registry V1:** `src/lib/generation/model-registry.ts` is the centralized typed catalog for providers/models, workflows, modalities, capabilities, parameter types/options/defaults, status, requirements, and evidence. `src/lib/generation/models.ts` exposes compatibility helpers for existing callers. Generator Image and Image-to-Video controls select only compatible local mock models; image and video model state remain independent and the video component stays mounted during workflow changes. Gemini’s server image adapter is marked configured as repository code but excluded from the mock UI. Its legacy image-size values are marked unverified, and its retained legacy cost metadata cannot be displayed. The repository contains a server-side Higgsfield client helper and a Seedance 2.5 text-to-video example; that catalog entry is unavailable in the application because no Generator workflow is connected. Local mock settings describe preview simulation only. No live provider capability, price, credential, or response has been verified.

**Generation Service V1:** `src/lib/generation/types.ts` defines discriminated workflow requests, normalized settings, provider context/results/errors, output metadata, and lifecycle persistence ports. `generation-orchestrator.ts` checks registry compatibility and parameters, resolves a registered adapter, enforces explicit activation and database-verification gates for real providers, creates queued jobs, advances through processing/completed/failed states, validates normalized output, and delegates persistence. `provider-registry.ts` is the sole adapter lookup. `supabase-generation-persistence.ts` creates image jobs through the user session, invokes the hardened lifecycle RPC, and stores image outputs through `image-output-pipeline.ts`. The image pipeline accepts non-empty PNG/JPEG bytes up to the existing 25 MiB limit, creates owner/job-scoped paths, and removes partial uploads. The Asset Library derives image asset identifiers and owner/project/job/output-index linkage from completed job metadata; it does not create a second image asset table. The production generation route is still image-only; the separate Development Preview video demo uses only in-memory state and is not production persistence.

**Video Infrastructure Foundation V1:** `video-infrastructure.ts` defines provider-independent video job/provider/store contracts and a bounded one-job worker runner. The runner uses durable store claims rather than in-memory queues, propagates cancellation/timeouts, retries transient failures with bounded backoff, and does not complete a job until output persistence succeeds. `providers/mock-video.ts` deterministically simulates idempotent submission, queued/processing/completed/failed/cancelled states, and transient polling failures. `owned-video-source.ts` resolves only an asset key derived from a completed image job owned by the job user, validates image metadata, and caps signed-URL lifetime to five minutes; it rejects caller-supplied URLs/paths and non-allowlisted storage hosts. `supabase-video-job-store.ts` is the service-side adapter for worker RPCs and private Storage. `persistProviderVideo` accepts only HTTPS exact-host allowlisted URLs, disallows redirects/credentials/ports, caps streamed output to 50 MiB, checks MP4 content type and file signature, then uploads to a deterministic private owner/job path with idempotent upsert. The completion RPC also requires matching private `storage.objects` MIME/size metadata. Three additive migrations add `submitted`, per-owner idempotency, attempts, availability, lease/recovery, and cancellation fields; add service-role-only claim/advance RPCs plus active-owner source/job creation and cancellation RPCs; and install a trigger preventing completion after a recorded cancellation. A restrictive RLS insert policy forces `local_mock` video jobs through the narrow creation RPC. The private bucket allows MP4 at a 50 MiB limit. Static review found and addressed the cancellation/completion race, but the corrective migration is unverified. All registry models remain unavailable and no real adapter is registered. The migrations and 16-assertion pgTAP suite have not been applied or executed; no actual provider output host or storage delivery has been verified. No scheduled worker process, API route, video Asset Library view, or browser video UI is connected.

**Automated test setup:** The project uses Node's built-in `node:test` runner with the installed TypeScript compiler through `scripts/typescript-test-loader.mjs`; no test dependency was added. `scripts/run-generation-tests.mjs` loads the TypeScript suites under `tests/generation/`. Run `npm test` or `npm run test:coverage`. The current 65 tests use in-memory persistence, injected Storage/fetch/provider/store ports, and pure schema validation; no provider request or database call is made by the video tests. Coverage is informational with no threshold. A prior image API-handler integration harness used the disposable stack with local Auth, database, lifecycle RPC, and Storage, but does not cover the new video migration/store. Latest coverage: 94.19% API handler lines, 91.50% video infrastructure, 100% owned-source helper, and 81.29% overall lines (77.62% branches, 90.09% functions). Typecheck and lint pass.

**Database status:** The seven migrations that existed before Video Infrastructure Foundation V1 were applied in sequence to disposable local project `sto-verify-20261203`; pgTAP passed 35/35 assertions. The three new video migrations are not applied or database-verified. A read-only `docker ps` attempt in this sandbox failed with permission denied on `/var/run/docker.sock`, so no local database action was taken. The corrective prior migration's service-role wrapper was previously verified with an empty `search_path`; hosted Supabase remains unverified.

**Integration boundary:** The API-handler factory and real service/DB/Storage adapters were exercised in the disposable stack. The exported Next.js route was not run through an HTTP server, and the handler integration supplied a controlled mock execution adapter. Hosted integration and provider execution remain unverified.

**Higgsfield video integration:** `providers/higgsfield-video-schemas.ts` holds six endpoint definitions and pure request validators using owner-supplied schema details, not independently checked official model docs. All six remain unavailable/non-selectable and no provider request is made. The new video foundation is provider-independent and mock-only; it does not make the supplied model schemas, provider URL-fetch behavior, or pricing verified. See [`HIGGSFIELD_VIDEO_INTEGRATION.md`](HIGGSFIELD_VIDEO_INTEGRATION.md) for activation gates. No real credential or generation call was made.

**Next recommended milestone:** Apply and validate the three video migrations and pgTAP tests on the established disposable stack, then exercise the Supabase video store with a controlled mock output. Add a scheduled worker entrypoint and secure video output retrieval before connecting UI/API flows. Independently verify model-specific schemas and provider output hosts before any real adapter work.

**Runtime limitations:** Project, persisted generation, and Prompt Library behavior require Supabase configuration. The generation service needs `SUPABASE_SERVICE_ROLE_KEY` on the server for the restricted lifecycle RPC and generation Storage writes; hosted configuration and schema parity remain unverified. Gemini image generation requires a server-side provider key and remains disabled pending separate explicit activation. The Generator's UI mock outputs are local to the current page and are not saved to Asset Library. The video mock is not a playable video file. The generation service currently runs synchronously; no durable worker/queue exists. Provider-backed Image-to-Video generation, persisted video outputs, batch generation, cancellation state, review/approval, and other product workflows are not implemented.

**Current limitations:** Dashboard figures are live (RLS-scoped) but have no auto-refresh; no browser test harness is configured. Local migration, pgTAP, Auth, DB, Storage, and API-handler-factory behavior are verified only against the disposable stack; hosted schema and full Next.js HTTP E2E remain unverified. No real provider credentials were used and no provider call was made. Environment-file contents were not inspected.

### Project development roadmap

This is a high-level planning overview, not an approved implementation sequence or final scope. UI foundation and shell work from Phases 2 and 3 exists, but phase-wide completion is not asserted here. See [`PROJECT_STATUS.md`](../PROJECT_STATUS.md) for verified repository status.

1. **Phase 0 — Project Foundation & Agent Rules**
2. **Phase 1 — Documentation & AI Context System**
3. **Phase 2 — UI Foundation & Design System**
4. **Phase 3 — Core Application Shell & Navigation**
5. **Phase 4 — AI Provider & Generation Infrastructure** (foundation code present; runtime verification pending)
6. **Phase 5 — AI Generation Workflow** (initial image workflow code present; durable queue and advanced workflows remain unimplemented)
7. **Phase 6 — Asset Library & Project Management**
8. **Phase 7 — Review & Approval Workflow**
9. **Phase 8 — Admin, User Management & Usage Monitoring**
10. **Phase 9 — Backend Integration & Production Readiness**
11. **Phase 10 — Desktop Application**

### Prompt Library direction and data model

The Prompt Library supports two complementary workflows: image prompts for
creating source imagery, and video/motion prompts for the future primary
Image-to-Video workflow. Image generation remains a supporting workflow; video
generation is not part of this Prompt Library scope.

- Keep reusable prompt content in `prompt_templates`, distinguished by
  `prompt_type` (`image` or `video`). A `video` prompt describes motion to apply
  to a supplied source image; it does not represent a generated video or job.
- Keep shared prompt fields such as the main prompt, negative prompt, category,
  and tags on the template. Store workflow-specific options in the existing
  object-valued `workflow_settings` JSONB field.
- Video settings may include motion direction, camera movement, loop
  instructions, duration, aspect ratio, and additional workflow parameters.
  The object can also accommodate future image-workflow settings without
  adding columns for each provider or parameter.
- Preserve the existing favorites relation, RLS policies, and authorization
  model. Do not add a separate video-prompt table or change database security
  architecture for this scope.
- In a separately approved future generation workflow, Image-to-Video should
  consume a selected video prompt, its settings, and a source image. Keep
  generated media and execution/job state outside reusable prompt templates.

The existing Prompt Library migration already provides this data shape. Treat
it as review-only and unapplied until the documented staging review is
approved; this plan does not authorize applying migrations or connecting to a
remote database.

## 3. Repository map

- [`src/app/page.tsx`](../src/app/page.tsx) — Dashboard route: live RLS-scoped job counts, recent projects and generations (`src/lib/dashboard-core.ts`).
- [`src/app/generator/`](../src/app/generator/) and [`src/app/api/generations/route.ts`](../src/app/api/generations/route.ts) — authenticated generator UI and server generation endpoint.
- [`src/lib/generation/`](../src/lib/generation/) — provider contract, Gemini adapter, model catalog, and result-link helpers.
- [`src/lib/generation/model-registry.ts`](../src/lib/generation/model-registry.ts) — canonical typed provider/model catalog, workflow filters, defaults, and integrity validation.
- [`src/app/projects/`](../src/app/projects/) — Project Management routes and server actions.
- [`src/app/prompts/`](../src/app/prompts/) — Prompt Library routes, forms, and server actions.
- [`src/lib/prompts.ts`](../src/lib/prompts.ts) — Prompt category and input validation helpers.
- [`src/app/layout.tsx`](../src/app/layout.tsx) — root layout, metadata, fonts, and app-shell wrapper.
- [`src/components/layout/`](../src/components/layout/) — app shell, responsive sidebar, header, footer, and skip link.
- [`src/components/ui/`](../src/components/ui/) — reusable Button/IconButton, Input, Textarea, Badge, Skeleton, EmptyState, and ErrorState primitives.
- [`src/app/globals.css`](../src/app/globals.css) — global styles and design tokens.
- [`src/lib/site.ts`](../src/lib/site.ts) — shared site name and description.
- [`src/lib/supabase/`](../src/lib/supabase/) and [`src/proxy.ts`](../src/proxy.ts) — Supabase client/configuration helpers and session-refresh scaffolding.
- [`supabase/migrations/`](../supabase/migrations/) — profile, project, generation-job, Prompt Library, and generation-job hardening migrations; none have been applied or runtime-verified here.
- [`supabase/tests/generation_job_lifecycle.test.sql`](../supabase/tests/generation_job_lifecycle.test.sql) — pgTAP checks for generation lifecycle authorization and Storage policy guards; not yet executed.
- [`supabase/README.md`](../supabase/README.md) — migration assumptions, bootstrap guidance, and staging verification requirements.
- [`package.json`](../package.json), [`next.config.ts`](../next.config.ts), and [`tsconfig.json`](../tsconfig.json) — scripts, framework configuration, and TypeScript configuration.

## 4. Existing conventions and boundaries

- The UI uses a dark editorial palette and shared CSS tokens: canvas `#0A0A0A`, surface `#121212`, elevated surface `#1B1A19`, primary action and accent `#FF5A1F` with `#0A0A0A` foreground, primary text `#F3EFE8`, secondary text `#B9B3A9`, muted text `#7D7870`, borders `#2B2926` and `#1D1C1A`. Type: Space Grotesk (300–700) for UI and H2/H3, Geist Mono for labels, and `font-display` Akony for H1. Akony is not bundled or licensed in the repo, so it falls back to Space Grotesk unless installed locally; see [`globals.css`](../src/app/globals.css).
- Space Grotesk is used for headings; Geist for UI/body; Geist Mono is mapped for monospace.
- The Dashboard configuration panel reports setting presence only; it is not evidence that providers, storage, or the worker are healthy.
- Feature code and migrations do not prove a Supabase project is connected, migrations are applied, or provider requests work.
- For agent behavior, security requirements, approvals, and validation rules, use [`AGENTS.md`](../AGENTS.md) rather than duplicating those rules here.

## 5. Context pointers

Load only the context relevant to the task:

- **Small fixes:** [`AGENTS.md`](../AGENTS.md) and the affected source/tests.
- **UI work:** this context, the relevant route/components, [`globals.css`](../src/app/globals.css), and the applicable Notion product/design specification.
- **New features:** this context, the approved Notion specification, and related existing implementation.
- **Architecture work:** this context, relevant source and configuration, and the installed Next.js documentation.
- **Backend or database work:** this context, relevant Supabase helpers and migration, plus [`supabase/README.md`](../supabase/README.md).

Use [`README.md`](../README.md) when local setup or scripts are needed. Do not infer implemented behavior from roadmap entries or documentation plans.

## 6. Maintenance note

Keep this document concise and factual. Update it when verified project state or major system boundaries change. Link to authoritative documentation and source rather than copying setup steps, agent rules, product specifications, design-token definitions, or database procedures.
