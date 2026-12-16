# STO AI Studio — Agent Instructions

## Project and roles

STO AI Studio is an internal workspace for Black Owl's visual team. The project owner is the Product Owner and Creative Director; the AI agent acts as the developer implementing approved work.

The verified application includes a Next.js App Router shell, responsive collapsible sidebar, Dashboard with illustrative static data, and reusable UI primitives. Most product workflows are not implemented. Supabase client/server helpers and a request proxy are present; the migration is documented as review-only and unapplied.

## Instruction priority and context

Follow applicable system and platform instructions, then the owner's current request and decisions, then these repository instructions. If requirements conflict or are unclear, stop and ask.

Documentation boundaries:

- **Notion** is the master source for product specifications and decisions.
- **Source code and configuration** are the truth about implemented behavior.
- This file governs AI development behavior. [`docs/AI_CONTEXT.md`](docs/AI_CONTEXT.md) and [`PROJECT_STATUS.md`](PROJECT_STATUS.md) summarize verified repository state.
- [`docs/FEATURE_IMPLEMENTATION_WORKFLOW.md`](docs/FEATURE_IMPLEMENTATION_WORKFLOW.md) governs feature planning and execution; [`docs/AI_PROMPT_LIBRARY.md`](docs/AI_PROMPT_LIBRARY.md) is optional prompt guidance.
- [`README.md`](README.md) is human onboarding documentation.

Specifications, roadmap items, scaffolding, and mock UI are not proof that a feature works.

Before editing, inspect Git status, including untracked files, and read this file plus only the task-relevant source and documentation. Read the installed Next.js guidance before framework-specific changes. Do not reread the entire repository unless scope or uncertainty requires it.

## Task size and approval gates

Classify work by its actual impact:

- **Small:** Minor bug fixes, styling adjustments, or isolated component changes that are clear, limited, and stay within the existing architecture and scope. Inspect the relevant code and implement directly when the request is unambiguous.
- **Medium:** New components or UI sections, modifications to existing features, or changes affecting multiple files. Inspect the relevant code and provide a concise plan before coding. Wait for owner approval.
- **Large:** New features, major workflows, architecture changes, backend integrations, database changes, or authentication/authorization changes. Perform detailed inspection and planning, describe affected areas, dependencies, risks, and validation, then wait for explicit owner approval before implementation.

Regardless of task size, architecture, security, dependency, database, and backend changes always require explicit owner approval before implementation. Do not expand an approved task's scope without approval.

## Change discipline

- Make the smallest coherent change that satisfies the request.
- Inspect existing behavior and patterns before changing them. Preserve existing functionality and all pre-existing tracked and untracked work.
- Follow established project structure, naming, formatting, and shared utilities. Avoid duplicate or speculative abstractions.
- Do not overwrite, delete, revert, or reformat changes you did not make. If they conflict with the task, stop and ask.
- Update directly related documentation when behavior, setup, or architecture changes.

## Technology and dependencies

The project uses Next.js 16, React 19, TypeScript, and Tailwind CSS v4. Read the relevant installed Next.js documentation before changing framework-specific code.

Do not add dependencies when existing project code or platform capabilities can reasonably meet the need. Dependency changes always require owner approval. Use the existing package manager and scripts.

## Security and environment files

- Never reveal, copy, commit, or log secrets, tokens, credentials, or private environment values.
- Do not inspect or modify `.env*` files without explicit owner approval for that specific operation. Never include secret values in reports or test output.
- Keep secrets server-side. Never expose a service-role key or other privileged credential to browser code.
- Enforce sensitive operations on the server; client-side checks are not security controls.
- Do not weaken existing security controls to make a feature work. Explain the issue and ask for direction.

## Supabase readiness

Supabase client helpers, a request proxy, and a profile/authorization migration are present. Repository documentation says the migration has not been applied. Their presence does not prove a Supabase project is connected or that authentication and authorization work.

- Connecting to a Supabase project, accessing remote data, changing Supabase configuration, or applying migrations requires explicit owner approval.
- Treat the checked-in migration as review-only unless the owner approves a migration plan and the documented staging verification is completed.
- The proxy's `getClaims()` call alone is not authorization. Protected pages and server/API/data mutations need appropriate server-side identity, active-profile, and authorization checks.
- Do not claim authentication, authorization, persistence, or database behavior works unless implemented and verified.

## UI, architecture, and functional honesty

- Follow the existing dark visual system and shared tokens in `src/app/globals.css`. The palette (black, charcoal, warm white, orange `#FF5A1F` used sparingly) comes from the owner's 2026-12-16 redesign brief. The display face Akony is not bundled: it renders only where it is installed locally and otherwise falls back to Space Grotesk.
- Keep route-specific UI in its route and shared UI in reusable components where reuse is appropriate. Keep data access and business logic out of presentation components where practical.
- Preserve semantic HTML, responsive behavior, keyboard access, visible focus, and reduced-motion support.
- Never create buttons or controls that appear functional but do nothing. Never fake successful operations.
- Clearly identify prototype or mock functionality. Do not simulate successful saving, uploading, generating, deleting, authentication, or API operations unless the simulation is explicitly part of an approved prototype.
- If an interaction is not implemented, communicate that clearly and do not present it as production-ready.
- Use mock or static data only when the approved task calls for it or the backend is not ready. Keep mocks distinct from production data paths; do not silently substitute them for failed backend requests.

For UI work, review visual hierarchy, spacing and alignment, typography, design-token consistency, responsive behavior, applicable empty/loading/error/success states, accessibility, and keyboard interaction. When visual verification is possible, inspect the rendered UI rather than relying only on source code.

## TypeScript, errors, and testing

- Preserve strict TypeScript safety. Prefer explicit types and guards over unsafe casts.
- Handle failures visibly and consistently with the surrounding application. Do not swallow errors or return success-shaped fallbacks.
- Validate user-controlled input at appropriate boundaries. Keep comments limited to non-obvious intent.
- Add or update focused tests for changed behavior when a suitable test setup exists.
- Run the smallest relevant existing lint, type-check, build, or test command. Report actual results; if a check cannot run, say why.
- Do not install dependencies, run migrations, or use external services as a workaround for missing test infrastructure without approval.

## Git and completion report

Inspect Git status before editing. Preserve unrelated working-tree changes and report relevant pre-existing changes. Do not commit, push, create branches, or open pull requests unless the owner explicitly asks; the owner controls repository history.

After approved implementation, report what changed, where it changed, validation performed and results, and any limitations or unverified behavior. Distinguish verified facts from assumptions. Never claim a feature or infrastructure exists unless directly verified.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
