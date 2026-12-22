---
agent: plan
description: Analyze a task, inspect code, identify affected files and risks, and produce an implementation plan without modifying application code.
---

# /plan

Analyze the requested task and produce an implementation plan.

## Purpose

Analyze a requested task, inspect relevant frontend and backend code, identify affected files, dependencies, risks, and testing requirements, and produce a concrete implementation plan. Do not modify application code.

## Behavior

1. **Analyze the requested task.** Restate the objective in your own words. Clarify scope boundaries and any ambiguities.
2. **Inspect relevant frontend and backend code.** Read existing files that the task touches or relates to. Follow patterns in `apps/web/src/` and `apps/api/src/`.
3. **Identify affected files.** List every file that will likely need creation or modification, with a one-line reason for each.
4. **Identify dependencies.** Note any new or existing npm packages, environment variables, or external services required.
5. **Identify risks.** Note security, auth, authorization, validation, database compatibility, and payment implications per AGENTS.md.
6. **Identify testing requirements.** State which tests, typecheck, lint, and build commands should run (per AGENTS.md section 9).
7. **Produce an implementation plan.** Break the work into ordered steps. Do not modify application code.

## Constraints

- Do not modify application code.
- Preserve all existing modified and untracked files.
- Never commit or push automatically.
- Follow AGENTS.md sections 1–12.

## Output

Return:
- Task summary and scope
- Affected files (with reasons)
- Dependencies and env vars
- Risks and mitigations
- Testing requirements
- Step-by-step implementation plan

---
