# Black Owl STO AI Studio

Internal creative-production application for Black Owl’s Visual Support and entertainment venue visuals. The product direction is AI Image-to-Video; image generation is a supporting workflow for source-image creation. The current code includes a Next.js App Router shell, authentication, Project Management, an image-only Gemini Generator, an Asset Library, a Prompt Library, and a development-only Preview Mode. Video generation is not implemented.

## Requirements

- Node.js `>= 20.9.0`
- npm (used as the package manager for this phase)

Scripts invoke Next, ESLint, and TypeScript through `node ./node_modules/...` so they work when the parent folder name contains `&`.

## Local development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Development server (Turbopack) |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript (`tsc --noEmit`) |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |

## Environment

Supabase SSR authentication and server-side authorization are implemented. The Project Management, AI Generation, and Prompt Library migrations are local and have not been applied to a hosted database. Prompt templates support image and video/motion types; video-specific direction is stored as extensible workflow metadata only. Image generation also requires a configured Gemini API key. Higgsfield video endpoint schemas are currently disabled; `HF_CREDENTIALS` must remain server-only and does not enable generation. Configure local values using [`.env.example`](.env.example); never commit secrets.

## Design tokens

The UI uses a dark palette defined in `src/app/globals.css`:

- Canvas: `#111315`
- Surface: `#1B1E20`
- Elevated surface: `#222529`
- Primary action: `#C8F169`
- Primary text: `#F2F3EF`
- Secondary text: `#B0B4B8`
- Muted text: `#858A90`
- Gold accent: `#C5A36A` (**provisional**)

The Dashboard shows live, role-scoped generation and project figures. Projects, image generation, and saved prompts require the corresponding Supabase migrations and configured credentials before runtime use. Asset Library images reuse generation result metadata and private storage. Development Preview uses mock data and disables persistence and generation. Queue & History, Usage, Team & Users (read-only), Activity Logs, and Settings read real data; Review Studio and real provider-backed video generation remain unavailable. Run the app locally via `http://localhost:<port>`: video API routes reject same-origin requests made through `127.0.0.1`.

## Not yet implemented

- Applying and validating the database migrations in a disposable Supabase project
- Runtime verification of project persistence and Gemini generation
- Durable background job processing, batch generation, and generation cancellation
- Image-to-Video provider integration and execution
- Review workflows and other feature routes
- Google Drive, Inngest, and Higgsfield integrations
- GitHub Actions CI
- Deployment
