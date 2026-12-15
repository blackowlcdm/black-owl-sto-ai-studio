# Vercel + Supabase staging setup

This guide covers an isolated staging deployment. It does not authorize production deployment, migration application, scheduler activation, or real provider generation. Keep staging credentials, users, and Storage objects separate from production.

## Compatibility and runtime limits

The app is a Next.js 16 App Router project and is compatible with Vercel's Next.js integration. Vercel auto-detects the framework. The only deployment manifest is `vercel.json`, which pins functions to the `syd1` (Sydney) region so they run next to the Supabase staging project (ap-southeast-2). Before this, functions ran in `iad1` (Washington), and every Supabase round trip crossed the Pacific, which made login and page navigation slow. If the production Supabase project is in another region, change `regions` to the closest Vercel region. The app requires Node.js `>=20.9.0`; select Node.js `22.x` for builds and functions.

API handlers use the Node.js runtime where explicitly set; Vercel uses Node.js by default for Next.js route handlers. The handlers use Supabase/Auth/Storage and `node:crypto`; none are Edge-runtime handlers. No application flow depends on a durable local filesystem or a process that remains alive between requests. Durable generation jobs and media use Supabase. The in-memory mock video store is Development Preview-only and is disabled in Vercel's production runtime.

The internal worker route has `maxDuration = 60` seconds. Its worker execution aborts after 30 seconds and claims a 90-second database lease. Set the external scheduler request timeout below 90 seconds but above the function's 60-second limit; do not overlap a retry while the prior request may still be running. Database leases and `SKIP LOCKED` protect the same job; scheduler concurrency controls how many distinct jobs run concurrently.

`/api/generations` sets `maxDuration = 300` and an internal timeout of 240 seconds. Although real providers are currently disabled, a Vercel project must support the configured 300-second function duration for this route. Check the selected Vercel plan and Fluid Compute setting before deployment. Vercel currently documents a 300-second maximum for Hobby with Fluid Compute, while a Hobby project without Fluid Compute has a lower maximum; do not assume a project's setting. [Vercel duration limits](https://vercel.com/docs/functions/configuring-functions/duration)

The production build fetches the app's existing Google Fonts through `next/font`; the build environment must be able to reach Google Fonts or the build will fail. An isolated production build passed using the Webpack builder. The default Next.js build command remains `npm run build`.

## Environment variables

Set values in Vercel's **Preview** environment and restrict them to the staging Git branch where possible. Do not add staging secrets to Production or Development environments. Build-time public values are inlined into browser bundles, so build a distinct staging artifact with staging values. [Next.js environment variable behavior](https://nextjs.org/docs/app/guides/environment-variables) · [Vercel environments and branch variables](https://vercel.com/docs/environment-variables)

| Variable | Phase | Required for | Staging guidance |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Build and runtime; public | App startup and all Supabase client operations | Use only the staging project URL. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Build and runtime; public | Authentication and user-scoped database/Storage operations | Use only the staging publishable key. This is public by design; never put a service-role key here. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server runtime; secret | Generation job persistence, worker RPCs, webhook receipt persistence, and privileged Storage operations | Add only to staging Preview runtime. Never expose it to browser code. |
| `GEMINI_API_KEY` | Server runtime; secret | Real Gemini image generation | Add only where image generation is approved. The owner enters it; never expose it to browser code. Each image is billed. |
| `STO_ACTIVE_PROVIDERS` | Server runtime; non-secret | Turning real providers on | Comma-separated allowlist; only `google_gemini` is recognized. Unset or empty keeps every real provider off and the Generator on the labeled mock. Set it only after the migrations are applied on that deployment's Supabase project. |
| `HF_CREDENTIALS` | Server runtime; secret | Real Higgsfield provider readiness and worker calls | Do not configure or use until the official output hostname is verified and paid generation has separately been approved. |
| `HIGGSFIELD_VIDEO_OUTPUT_HOSTS` | Server runtime; non-secret allowlist | Higgsfield route readiness and output retrieval | Required for provider readiness. Set to `d3u0tzju9qaucj.cloudfront.net` (observed on 2026-12-16 from a live Higgsfield SOUL V2 image run; the output was at `images[0].url`). Video output is expected on the same host but is unconfirmed: if the first video is rejected, the server logs the rejected hostname only, and that exact name can be added. Never guess or wildcard it. |
| `STO_VIDEO_WORKER_TOKEN` | Server runtime; secret | Authorizing `/api/internal/video-worker` when an external scheduler is activated | Do not configure or activate the scheduler during staging preparation. When approved, use a unique random token of at least 32 characters. |
| `HF_WEBHOOK_URL` | Server runtime; public HTTPS URL | Webhook delivery, optional | Use the stable HTTPS staging domain plus `/api/webhooks/higgsfield`. |
| `HF_WEBHOOK_SECRET` | Server runtime; secret | Verifying webhooks when `HF_WEBHOOK_URL` is set | Required together with the webhook URL; use a staging-specific signing secret. |
| `HF_WEBHOOK_PREVIOUS_SECRET` | Server runtime; secret, optional | Temporary overlap during webhook secret rotation | Remove after the rotation window. |

The two `NEXT_PUBLIC_*` values are needed for the basic app and authentication. Authenticated project/prompt operations use the user's session. `SUPABASE_SERVICE_ROLE_KEY` is additionally needed by server-side generation, job, webhook, and privileged Storage paths. Higgsfield generation requires the service role, provider credentials, the verified exact output-host allowlist, the migrations, and an explicitly activated worker/scheduler. Webhooks are optional; if enabled, both URL and current signing secret must be configured. Keep all secret variables out of `NEXT_PUBLIC_*` names and source control.

## Create the isolated Supabase staging project

1. Create a dedicated Supabase project with a separate project reference, database, Auth users, and Storage. Do not clone or reuse production credentials or user data. Choose a region close to the Vercel function region and store the database password in the approved secret manager.
2. In Auth settings, set the Site URL to the stable staging domain and add only staging callback/redirect URLs needed for account email flows. Disable public signups and provision a designated staging administrator following the existing [Supabase setup and admin bootstrap instructions](../supabase/README.md).
3. Verify the project reference in the Supabase dashboard and inspect its migration history before any write. Confirm existing provider/model values are compatible with the checked-in constraints.
4. Apply the repository's prerequisite migrations in timestamp order through `20261203150200_prevent_cancelled_video_completion.sql`. Then apply `20261207100000_higgsfield_kling_pro_video_lifecycle.sql`, followed by `20261207110000_higgsfield_delivery_metadata.sql`. These Higgsfield migrations depend on `profiles`, `generation_jobs`, the `submitted` status, existing lifecycle RPCs, the video claim index and insert policy, and the private Storage bucket. Do not apply only the two Higgsfield files to an empty project.
5. Preview pending migrations with `supabase db push --dry-run --linked` only after explicitly linking the CLI to the verified staging project. Inspect the CLI's resolved target and complete migration list. Apply only after the target is confirmed as staging and the owner approves. Never use `db reset`, `migration repair`, or a production link for this procedure.
6. The video migration configures `generation-results` as private, with a 50 MiB object limit and MIME allowlist `image/png`, `image/jpeg`, `video/mp4`. Verify that state after migration. Preserve RLS, owner-scoped access, service-role-only RPCs, and signed URL delivery; do not make the bucket public.
7. On the verified disposable staging target, run `supabase test db supabase/tests/video_job_worker_foundation.test.sql --remote=<staging-project-ref>`. Supabase CLI's hosted test path temporarily enables and drops pgTAP, so it is a database write and requires the owner to verify the target and approve it first. [Supabase `test db` reference](https://supabase.com/docs/reference/cli/supabase-test-db)

No database was accessed and no migration was applied during this preparation.

## Vercel project and preview workflow

1. Create a **dedicated staging Vercel project** and connect the approved Git repository. Keep Production environment variables empty in this staging project; do not connect it to the production Supabase project or add production credentials.
2. Set Root Directory to `/`, Framework Preset to Next.js, Install Command to `npm ci`, Build Command to `npm run build`, and use Next.js's default output settings. Select Node.js `22.x`.
3. Use a dedicated `staging` Git branch as a Preview branch. Add staging environment values to Preview only and scope them to that branch. Assign a stable staging domain to the `staging` Preview branch. Keep auto-deploys for the production branch disabled in this staging project if available; do not promote a staging deployment to production. Vercel Git integration creates Preview deployments for non-production branches and supports branch-specific domains and environment variables. [Vercel Git deployment workflow](https://vercel.com/docs/git) · [Assigning a domain to a branch](https://vercel.com/docs/domains/working-with-domains/assign-domain-to-a-git-branch)
4. Configure `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` before the Vercel build. Add server-side values only to the staging Preview environment. Do not pull Vercel environment values into `.env.local` for this workflow.
5. Set `HIGGSFIELD_VIDEO_OUTPUT_HOSTS` to the observed hostname above (exact name, no wildcard). Keep `STO_VIDEO_WORKER_TOKEN` unset and do not create scheduler jobs. Optional webhooks require the stable staging URL and both webhook secrets, plus the applied receipt migration.
6. For a staging rollback, create a new staging deployment from the last known-good approved Git ref using the Vercel dashboard's deployment-from-Git-reference flow. Do not assume production Instant Rollback applies to a Preview deployment. Database migrations are forward-only here: do not roll back SQL to match older app code; correct schema issues with an approved forward migration. [Vercel Git-reference deployment workflow](https://vercel.com/docs/git)

## Manual staging smoke tests

Run these only after the owner has approved a staging deployment and confirmed it uses the isolated staging Supabase project. Do not trigger image or video generation.

- [ ] Staging domain loads over HTTPS and displays the login page.
- [ ] A designated staging account can sign in; an inactive/non-authorized staging account is rejected.
- [ ] Direct navigation to protected project, prompt, generator, and asset pages enforces authentication/authorization.
- [ ] Project and prompt read/write actions affect only staging data.
- [ ] **Upload limitation:** local image selection is currently a browser-only/mock preview; no general user-upload-to-private-Storage flow is implemented. Real Kling I2V accepts an owned image from Generation History. Verify the UI reports this honestly; do not mark server upload as passed or submit a generation.
- [ ] Using an existing safe staging asset, verify owner-authorized private asset access. The video result route returns a 60-second signed URL; test expiry without sharing or logging the URL.
- [ ] Invalid job IDs, foreign-owner requests, malformed inputs, and unavailable-provider requests return safe errors without exposing internals.
- [ ] A request to `/api/internal/video-worker` with a missing/invalid token returns `401`. Do not test a valid token until the scheduler is separately approved and enabled.
- [ ] Inspect browser-delivered scripts/network responses to confirm no service-role key, Higgsfield credential, worker token, or webhook secret is exposed.
- [ ] Confirm no image/video generation job was submitted and no paid provider was called.

## Current staging blockers

- The exact official Higgsfield output hostname remains unverified, so provider readiness must remain false.
- The staging Supabase project does not yet have a verified identity or migration history in this task; migration compatibility and private Storage behavior remain unverified.
- No Vercel project, staging domain, environment values, or scheduler has been configured here.
- General source-image upload to private Storage is not implemented; the production video flow requires an owned Generation History asset.
