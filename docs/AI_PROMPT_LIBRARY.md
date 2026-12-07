# STO AI Studio — AI Prompt Library

## 1. Purpose

This library provides reusable prompts for common AI-assisted software development tasks in this repository. Prompts are starting points: adapt their placeholders and context to the actual task.

Instruction hierarchy:

- [`AGENTS.md`](../AGENTS.md) — mandatory agent behavior and project rules.
- [`docs/AI_CONTEXT.md`](./AI_CONTEXT.md) — project context and repository map.
- [`docs/FEATURE_IMPLEMENTATION_WORKFLOW.md`](./FEATURE_IMPLEMENTATION_WORKFLOW.md) — feature development process.
- This document — reusable task prompts; it cannot override `AGENTS.md` or owner decisions.
- **Notion** — product specifications and master documentation.
- **Source code and configuration** — truth about what is implemented.

## 2. How to use this library

1. Identify the task and its size.
2. Select the prompt that fits; use the [usage matrix](#4-prompt-usage-matrix) as guidance.
3. Fill in relevant placeholders.
4. Provide the applicable files, approved plan, acceptance criteria, or product specification.
5. Run the prompt in Copilot Agent.
6. Review the result, evidence, and any assumptions.
7. Follow the approval gates in [`AGENTS.md`](../AGENTS.md) and the [Feature Implementation Workflow](./FEATURE_IMPLEMENTATION_WORKFLOW.md).

Use prompts selectively. Do not stack every prompt onto a task by default. A prompt does not grant approval or authorize work outside the user's request.

## 3. Prompt classification

### P01 — Repository Discovery

- **Purpose:** Understand the current implementation before changing anything.
- **When to use:** Repository onboarding, unfamiliar areas, or before planning substantial work.
- **Required context:** [`AGENTS.md`](../AGENTS.md), [`docs/AI_CONTEXT.md`](./AI_CONTEXT.md), task context, and relevant project documentation and files.
- **Ready-to-copy prompt:**

  ```text
  Perform a read-only repository discovery for [TASK OR AREA].

  Read the mandatory project context and relevant documentation. Inspect Git status and the relevant files. Map the current implementation and architecture; identify reusable components, dependencies, risks, and missing context. Distinguish verified facts from assumptions and cite file paths where useful.

  Return a concise repository discovery report. Do not edit or create files, install dependencies, change configuration, inspect environment files, connect to Supabase or a database, run migrations, or commit.
  ```

- **Expected output:** A repository discovery report with verified facts, assumptions, relevant paths, risks, and open questions.
- **Restrictions:** Read-only. No coding, installation, configuration changes, environment-file inspection, database/Supabase connection, migrations, or commits.

### P02 — Feature Planning

- **Purpose:** Produce an implementation plan for an approved feature request.
- **When to use:** Before implementing a Medium or Large feature, or whenever a plan is requested.
- **Required context:** [`AGENTS.md`](../AGENTS.md), [`docs/AI_CONTEXT.md`](./AI_CONTEXT.md), [`docs/FEATURE_IMPLEMENTATION_WORKFLOW.md`](./FEATURE_IMPLEMENTATION_WORKFLOW.md), relevant Notion specification, and inspected implementation.
- **Ready-to-copy prompt:**

  ```text
  Create an implementation plan for [FEATURE NAME] using the Feature Implementation Workflow.

  Read the relevant product specification and inspect the current repository implementation. Define scope and exclusions; functional and UI/UX behavior; architecture, components, data flow, state, API/backend, security, and permissions impact; affected files; ordered tasks; testing; acceptance criteria; risks and blockers.

  Clearly separate verified facts, assumptions, and decisions requiring owner approval. Do not implement, modify files, install dependencies, change backend/database state, or commit. Return a complete plan awaiting explicit owner approval.
  ```

- **Expected output:** A scoped implementation plan with acceptance criteria, risks, assumptions, and owner decisions clearly identified.
- **Restrictions:** Planning only. No implementation, file changes, dependency installation, backend/database changes, or commits.

### P03 — Approved Implementation

- **Purpose:** Implement a plan that the owner explicitly approved.
- **When to use:** After approval of the specific plan and scope.
- **Required context:** Explicitly approved plan, relevant feature specification, [`AGENTS.md`](../AGENTS.md), [`docs/AI_CONTEXT.md`](./AI_CONTEXT.md), affected code, and applicable tests.
- **Ready-to-copy prompt:**

  ```text
  Implement only this explicitly approved plan: [APPROVED PLAN].

  Read the relevant project context and files, re-check Git status, and confirm the requested scope. Reuse existing patterns and components. Implement only approved work, including applicable interaction and loading, empty, error, and success states. Validate inputs, handle errors, and verify the result.

  If you discover a blocker, scope change, unexpected architecture decision, or unapproved high-impact change, stop the affected work and request owner approval. Report changed files and actual verification results.
  ```

- **Expected output:** An implementation report listing files changed, behavior delivered, verification performed, and any blockers or unverified items.
- **Restrictions:** No scope expansion, dependency installation, environment changes, or backend, database, authentication, infrastructure, or security architecture changes without explicit approval. No commit.

### P04 — Debugging & Root Cause Analysis

- **Purpose:** Diagnose a problem before choosing or applying a fix.
- **When to use:** Unexpected behavior, errors, regressions, or unclear failures.
- **Required context:** `[BUG DESCRIPTION]`, expected and actual behavior, relevant error output, steps to reproduce, and affected files if known.
- **Ready-to-copy prompt:**

  ```text
  Diagnose this issue before changing code:
  - Problem: [BUG DESCRIPTION]
  - Expected behavior: [EXPECTED BEHAVIOR]
  - Actual behavior: [ACTUAL BEHAVIOR]
  - Reproduction/error details: [REPRODUCTION OR ERROR DETAILS]

  Inspect relevant code and safe diagnostic output. Separate confirmed causes from hypotheses, identify risks and possible regressions, and recommend the smallest coherent fix with a verification plan.

  Do not make speculative edits or suppress errors. For Medium or Large fixes, provide a plan and wait for explicit approval. A Small fix may be implemented only when the cause and scope are clear and the user requested a fix. Stop and request approval for any high-impact change.
  ```

- **Expected output:** Root-cause analysis and proposed fix; if an eligible Small fix or approved plan is implemented, include changed files and verification results.
- **Restrictions:** No random edits, unexplained error suppression, unnecessary dependencies, unrelated changes, environment-file inspection, or commits. Respect all approval gates.

### P05 — Code Review

- **Purpose:** Review a change for correctness, security, quality, and regressions.
- **When to use:** Reviewing a proposed or completed diff.
- **Required context:** Actual diff, intended behavior or approved plan, relevant surrounding code, and test results if available.
- **Ready-to-copy prompt:**

  ```text
  Review the actual diff for [CHANGE OR FEATURE].

  First understand the intended behavior and approved scope. Inspect relevant surrounding code. Look for bugs, edge cases, logic errors, regressions, security or permission problems, performance concerns, maintainability issues, project-rule violations, and inadequate tests. Report only evidence-based findings, prioritized as Critical, High, Medium, Low, or Informational. Reference file paths and line numbers where possible.

  Do not edit files. If there are no findings, say so and note any verification limitations.
  ```

- **Expected output:** Review findings with severity, evidence, impact, and recommendations; clearly identify any unverified areas.
- **Restrictions:** Review only. Do not invent problems or present style preferences as bugs. No code edits or commits.

### P06 — Testing & Verification

- **Purpose:** Verify an implementation against its requirements and acceptance criteria.
- **When to use:** After implementation or when a verification report is requested.
- **Required context:** Approved plan or feature specification, acceptance criteria, relevant files, and existing test/build scripts.
- **Ready-to-copy prompt:**

  ```text
  Verify [FEATURE OR CHANGE] against these acceptance criteria: [ACCEPTANCE CRITERIA].

  Review the requirements and identify relevant test cases. Check four layers: technical, functional, visual where applicable, and regression. Run available relevant tests and project lint, type-check, or build commands. Check important edge/error states. Distinguish automated tests from manual checks and report commands, results, failures, and checks not run.

  Do not change code while verifying. Never claim a test passed unless you actually ran it.
  ```

- **Expected output:** A test and verification report mapped to acceptance criteria, with actual results and unperformed checks stated.
- **Restrictions:** Verification only; no code changes, dependency installation, concealed failures, or commits.

### P07 — Visual QA

- **Purpose:** Review rendered UI against the product specification and current design system.
- **When to use:** For UI changes that can be visually inspected.
- **Required context:** Relevant Notion UI/UX specification, affected route/components, and [`src/app/globals.css`](../src/app/globals.css).
- **Ready-to-copy prompt:**

  ```text
  Perform read-only visual QA for [PAGE OR COMPONENT] against [RELEVANT SPECIFICATION].

  Inspect the actual rendered UI when visual tools are available. Review layout hierarchy, typography, spacing, alignment, colors and contrast, component consistency, interaction states, loading/empty/error/success states, responsive behavior, accessibility, and visible defects.

  Separate confirmed defects, potential issues, and subjective recommendations. Cite the affected area and suggest corrections without redesigning beyond the specification. If you inspect source only, state that rendered visual inspection was not performed.
  ```

- **Expected output:** A visual QA report with evidence, issue severity, and suggested corrections.
- **Restrictions:** Review only. Do not change UI or claim visual inspection without inspecting rendered output.

### P08 — Security Review

- **Purpose:** Review security-sensitive code and workflows for weaknesses and unsafe assumptions.
- **When to use:** For changes involving identity, permissions, data, uploads, APIs, secrets, auditability, or database access.
- **Required context:** Relevant code and diff, intended trust boundaries, [`AGENTS.md`](../AGENTS.md), and Supabase guidance when applicable.
- **Ready-to-copy prompt:**

  ```text
  Perform a read-only security review of [CODE OR WORKFLOW] within [APPROVED SCOPE].

  Review applicable authentication, authorization, roles/permissions, server-side enforcement, data ownership, input validation, upload handling, API exposure, secret handling, database/RLS, sensitive-data exposure, logging/auditability, and abuse or misuse risks. For Supabase work, read the relevant project guidance; do not assume frontend protection or proxy token refresh provides authorization.

  Report evidence-based findings with severity, affected code, impact, and remediation recommendations. Separate verified issues from assumptions and state review limitations. Do not inspect `.env*` files or reveal secret values.
  ```

- **Expected output:** A security review report with severity, evidence, impact, remediation, and limitations.
- **Restrictions:** Read-only unless implementation is separately approved. Never inspect `.env*` files or expose secret values. Do not connect to production or remote databases, apply migrations, or change security architecture without explicit approval.

### P09 — Completion & Documentation

- **Purpose:** Close an implementation task accurately and report its final state.
- **When to use:** After implementation and applicable verification.
- **Required context:** Approved scope, actual Git diff/status, acceptance criteria, verification results, and the [completion report template](./FEATURE_IMPLEMENTATION_WORKFLOW.md#10-completion-report-template).
- **Ready-to-copy prompt:**

  ```text
  Prepare the completion report for [TASK].

  Compare the approved scope and acceptance criteria with the actual diff. Confirm files changed, verification performed, incomplete work, known issues, out-of-scope items, and Git status. Update documentation only when it is required by the approved scope. Distinguish verified results from assumptions and unverified behavior.

  Do not commit. Do not claim completion when criteria are unmet or verification that was not performed.
  ```

- **Expected output:** A concise completion report using the project Feature Implementation Workflow template.
- **Restrictions:** No commit unless explicitly instructed. Do not claim unmet criteria as complete or modify unrelated documentation.

## 4. Prompt Usage Matrix

These are recommended sequences, not a requirement to run every prompt for every task. Follow task-size and approval rules even when a sequence omits a step.

| Task | Suggested prompts |
|---|---|
| New feature | P01 → P02 → explicit approval → P03 → P06 → P07 if UI → P05 → P09 |
| Bug | P01 if context is unfamiliar → P04 → approval if required → P03 → P06 → P09 |
| Code review | P05 |
| UI review | P07 |
| Backend/security-sensitive task | P01 → P02 → P08 → explicit approval → P03 → P06 → P05 → P09 |

## 5. Prompt customization

Replace only the placeholders relevant to the task. Use clear values such as:

- `[FEATURE NAME]`
- `[BUG DESCRIPTION]`
- `[EXPECTED BEHAVIOR]`
- `[ACTUAL BEHAVIOR]`
- `[APPROVED PLAN]`
- `[FILES OR MODULES]`
- `[RELEVANT SPECIFICATION]`
- `[ACCEPTANCE CRITERIA]`

Provide relevant repository paths or product specifications when available. Do not include secrets or private environment values. Do not make prompts depend on unavailable paths or imaginary tools; if a capability is unavailable, the agent must report that limitation.
