# Black Owl STO AI Studio

Internal web application for Black Owl’s visual team. This repository currently contains the project foundation only: Next.js App Router, TypeScript, Tailwind CSS, a dark studio shell, and local validation scripts.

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

Copy [`.env.example`](.env.example) to `.env.local` only if you need local overrides. Do not commit secrets. Integration variables (Supabase, Google Drive, Inngest, Higgsfield) are not used in this phase.

## Design tokens

The UI is dark-only: pure black canvas, dark-gray panels, white/gray type, and restrained gold accents.

The gold accent hex (`#C6A667`) is **provisional** and needs Black Owl brand confirmation before it is treated as final.

## Out of scope (later phases)

- Supabase, Google Drive, Inngest, and Higgsfield
- Authentication, feature routes, and real navigation
- GitHub Actions CI
- Deployment
