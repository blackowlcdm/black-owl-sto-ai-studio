# Feature Implementation Workflow

## 1. Purpose

Feature planning makes requirements, scope, risks, and acceptance criteria clear before implementation. Approval ensures the Product Owner and Creative Director retain control of product decisions and changes with architectural, security, or operational impact.

This workflow supplements [`AGENTS.md`](../AGENTS.md); it does not override it. Use the smallest workflow appropriate to the task.

## 2. Task classification

Classify by actual scope and impact, not by the number of files alone.

| Size | Criteria and examples | Required workflow |
|---|---|---|
| **Small / Quick Task** | Clear, isolated change within existing architecture: minor bug fix, styling adjustment, or small component change. | Inspect → Implement → Verify → Report. No separate plan approval is needed when the request is unambiguous and low-risk. |
| **Medium / Standard Feature** | New component or UI section, existing feature modification, or work affecting multiple files without a major workflow or architecture change. | Discovery → concise plan → explicit owner approval → Implement → Test → Report. |
| **Large / Full Feature** | New feature or major workflow; architecture, data model, backend, database, authentication/authorization, or infrastructure work. | Full discovery → requirements and impact analysis → detailed plan → explicit owner approval → phased implementation → Testing → QA → Documentation → Report. |

Task size never removes the approval requirement for architecture, database, backend, security, authentication/authorization, dependencies, environment, or infrastructure changes. These always require explicit owner approval before implementation.

## 3. Feature development lifecycle

Use the lifecycle **Brief → Discovery → Planning → Approval → Implementation → Verification → QA → Completion**. Apply only the stages appropriate to the task size, while respecting the approval gates above.

| Status | Meaning |
|---|---|
| `DRAFT` | A feature brief or task idea has been recorded but is not yet ready for discovery. |
| `DISCOVERY` | The agent is inspecting requirements, repository behavior, dependencies, and impact. |
| `PLANNING` | Requirements and an implementation plan are being prepared. |
| `WAITING_APPROVAL` | A plan or decision has been presented; implementation is paused for owner approval. |
| `APPROVED` | The owner explicitly approved the described plan and scope. No implementation is implied by this status. |
| `IN_PROGRESS` | Approved implementation is underway. |
| `TESTING` | Technical and functional verification is underway. |
| `QA` | Final applicable visual, accessibility, and regression review is underway. |
| `COMPLETED` | Approved work is implemented, applicable verification is reported, and the completion report is delivered. |
| `BLOCKED` | Work cannot safely proceed due to a missing decision, dependency, access, or other blocker. State the reason and what is needed. |
| `REJECTED` | The owner declined the proposal. Do not implement it unless the owner later approves a revised scope. |

Planned, approved, implemented, tested, and completed are distinct states. Do not describe a plan as implementation or an implementation as verified without evidence.

## 4. Feature brief template

Complete what is known; leave fields blank or mark them “Not applicable” when appropriate. Do not invent product decisions.

```md
# Feature: [Name]

- **Objective:**
- **Problem:**
- **User/roles:**
- **User scenarios:**
- **Scope:**
- **Exclusions:**
- **Expected behavior:**
- **Functional requirements:**
- **UI/UX requirements:**
- **Dependencies:**
- **Acceptance criteria:**
- **Priority:**
- **Notes:**
```

## 5. Discovery and impact analysis

Before planning, inspect the relevant task brief, existing documentation, source, configuration, and tests. Do not assume repository structure or that a described capability already works.

Record findings relevant to the task:

- Current implementation and observed behavior.
- Existing architecture and conventions.
- Reusable components, utilities, and patterns.
- Relevant files and likely change locations.
- Dependencies and integrations.
- Risks and potential regressions.
- Technical limitations or missing infrastructure.
- Missing, ambiguous, or conflicting requirements.

For backend or database work, review the relevant Supabase helpers and [`supabase/README.md`](../supabase/README.md). Scaffolding does not prove a service is connected or a migration is applied.

## 6. Implementation plan

For Medium tasks, provide a concise plan covering the applicable items below. For Large tasks, address each item or explain why it does not apply:

- Understanding and interpretation of the request.
- Functional specification.
- UI/UX specification.
- Technical design and existing patterns to reuse.
- Data flow and state management.
- API/backend impact.
- Security, permissions, and environment impact.
- Files to create, modify, or delete.
- Ordered task breakdown and implementation phases.
- Testing and verification strategy.
- Acceptance criteria.
- Risks, dependencies, and blockers.
- Questions requiring owner decisions.

Identify assumptions explicitly. Do not present an unapproved design choice as a decided architecture.

## 7. Approval rules

- Medium and Large tasks require explicit owner approval of the proposed plan and scope before implementation.
- Approval must be clear and specific; do not infer it from silence, an ambiguous response, or a request to investigate or propose.
- Architecture, database, backend, security, authentication/authorization, dependency, environment, and infrastructure changes always require explicit approval, even when discovered within a Small task.
- If implementation reveals a scope change, unexpected architecture decision, or new high-impact requirement, stop the affected work, explain the impact, and request approval before proceeding.
- If a task is rejected or blocked, do not continue implementation on the assumption that approval will follow.

## 8. Implementation rules

Follow [`AGENTS.md`](../AGENTS.md) and the approved plan.

- Re-check Git status before changes; preserve unrelated work.
- Implement only approved scope, using minimal, coherent changes and existing components/patterns.
- Do not add unnecessary dependencies or modify unrelated files.
- Do not create controls that appear to work but do nothing, fake successful operations, or claim unimplemented behavior is functional.
- Clearly identify approved mock/prototype behavior; do not silently substitute it for a failed real operation.
- Do not make unapproved backend, database, security, environment, or infrastructure changes.
- Update directly related documentation when approved behavior or setup changes.
- Do not commit unless the owner explicitly instructs you to do so.

## 9. Testing and verification

Use the smallest relevant existing checks and actual available tools. Verify applicable behavior; do not report a check as passed if it was not run.

### Four verification layers

1. **Technical:** Type-check, lint, build, and inspect runtime errors as applicable.
2. **Functional:** Exercise relevant interactions, logic, validation, and state transitions, including failure behavior.
3. **Visual:** Review design-system consistency, hierarchy, spacing, alignment, typography, responsiveness, and applicable empty/loading/error/success states. Inspect the rendered UI when visual verification is possible.
4. **Regression:** Check nearby existing functionality and affected flows for unintended changes.

### Reusable QA checklist

- [ ] Acceptance criteria are addressed.
- [ ] Relevant technical checks were run; unavailable or unrun checks are identified.
- [ ] Intended interactions and state changes work; errors are not disguised as success.
- [ ] Visual and responsive behavior is reviewed when UI changed.
- [ ] Keyboard access, semantics, focus, and accessibility requirements are reviewed when UI changed.
- [ ] Relevant existing behavior was checked for regressions.
- [ ] Documentation and known limitations are reported.

## 10. Completion report template

```md
## Completion Report

- **Status:** [COMPLETED / BLOCKED / other]
- **Summary:**
- **Implemented:**
- **Created files:**
- **Modified files:**
- **Deleted files:**
- **Verification results:**
- **Acceptance criteria:** [met / unmet, with details]
- **Known issues:**
- **Out-of-scope items:**
- **Risks and notes:**
- **Git status:**
```

List actual paths and actual check results. State explicitly which acceptance criteria remain unmet or unverified.

## 11. Task-specific workflow

- **Small / Quick Task:** Inspect → Implement → Verify → Report. If the task is ambiguous or touches an always-approval area, pause for clarification/approval first.
- **Medium / Standard Feature:** Discovery → Plan → Wait for explicit approval → Implement → Test → Report.
- **Large / Full Feature:** Full discovery → Requirements → Architecture/data/security analysis → Detailed plan → Wait for explicit approval → Phased implementation → Testing → QA → Documentation → Report.

## 12. Document boundaries

- [`AGENTS.md`](../AGENTS.md) — rules governing AI behavior and approvals.
- [`docs/AI_CONTEXT.md`](./AI_CONTEXT.md) — current project context and repository map.
- This document — feature planning and execution process.
- [`README.md`](../README.md) — human project onboarding and local setup.
- **Notion** — product specifications and master product documentation.
- **Source code and configuration** — truth about what is actually implemented.

Link to these sources rather than copying their detailed rules or content here. When documentation conflicts with observed implementation, report the discrepancy and treat the repository as the implementation source of truth; product decisions remain with the owner and Notion.
