# Agent instructions

## Project-specific constraints
Keep the legacy Dexie history untouched unless a separate migration is approved. Treat real training as separate from development: never activate a routine, configure unconfirmed loads, start a session, log a set or change actual records for testing. Use synthetic isolation. Preserve queue ceilings, confirmed-load/RIR/technique rules, partial bouts and idempotent writes.

## Shared development workflow (v1)

Applies to human and AI contributors. Repository files and GitHub Issues/PRs are the durable handover, not a particular chat or AI tool.

1. Before editing, read this file, [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md), the relevant issue/PR and linked specifications. Inspect the current branch/diff; respect existing changes and never assume a chat or an old status is current.
2. Use GitHub Issues as the canonical actionable backlog (bug, feature, research, maintenance). Check for duplicates. Make scope, acceptance criteria, dependencies/blockers and priority explicit. Use a focused branch and PR referencing the ticket. An open PR is not proof of completion; close tickets only after acceptance and integration.
3. Preserve requirements and existing behavior; distinguish confirmed facts, proposals and unknowns. Record durable decisions and rationale in the context or a linked design/ADR. Keep detailed technical specifications under docs/ rather than duplicating them.
4. Before handoff, update PROJECT_CONTEXT.md when architecture, constraints, operational state or next actions materially change. Update the issue/PR with done/remaining work, exact validation commands/results, blockers and next action. Never claim unrun tests passed. Keep the README as entry point, not a second backlog.
5. Record meaningful changes in CHANGELOG.md according to its project-specific maintenance policy. Use conventional commits (feat, fix, docs, chore, test, refactor); don't manufacture a release or rewrite release history.
6. Review diffs and run appropriate checks with synthetic or isolated fixtures. Do not log, commit, copy or disclose secrets, private records, access tokens or environment values. No production data changes, destructive actions, new paid services, public sharing or deployment changes without explicit approval.
7. Do not merge over unresolved checks or existing owner review requirements. Keep unrelated work separate. At session end, leave a clean handoff another tool can resume directly from the issue/PR and this repository.

Ticket state: open = backlog/ready/in progress/blocked; record progress and blockers in the issue (and labels when available). Closed = accepted/completed or explicitly declined, with reason. Keep roadmap phases separate from actual issue status.

## Quota-aware development (v2)

Prioritize accepted, tested work per allowance rather than agent count or token volume. Keep the workflow provider-neutral; project constraints and owner approvals always take precedence.

- For ordinary discussion, requirements drafting and brainstorming, prefer unmetered text-only Instant mode if available; avoid automatic escalation when not needed. Agentic execution, advanced reasoning and subagents can still consume shared allowance.
- Default to a balanced model (e.g. GPT-6.2 Sol Medium) for routine planning, feature work and integration. Reserve frontier models (e.g. Astra or Opus) for architecture, risky changes, difficult debugging and critical review; return to a balanced model afterward.
- For bounded independent edits, scaffolding, documentation, test fixtures and read-only scans, use a lightweight worker (e.g. GPT-6 Luna Low, Gemini Hydrogen/Helium at suitable effort). Give the worker a ticket, relevant paths, clear acceptance checks and ownership boundaries. Escalate if requirements are ambiguous, validation fails repeatedly or risk increases.
- Use at most two concurrent subagents by default; delegate only when the benefit exceeds context duplication and coordination overhead. Do small tasks directly when cheaper. Never divide tightly coupled edits across agents; use separate worktrees/branches for independent writes where appropriate.
- Prefer deterministic tooling: focused searches, existing test/build/lint commands and runtime checks instead of repeated AI reviews. For games, exercise actual gameplay and inspect runtime evidence when practical; compilation alone does not establish playability.
- Read canonical context once, then inspect relevant paths; avoid repeated full-repo scans, huge logs, speculative rewrites and excessive status prose. Reuse verified results while current. Preserve sufficient evidence for correctness.
- Check remaining quota when visible; don't assume access, consumption rates or savings. When nearing a limit, checkpoint the issue/PR with completed work, exact validation, blockers and next action so a new session or another authorized provider can resume. Never incur paid overages or transfer private code/data to another provider without owner authorization.
- In supported Codex clients, use the repository's `.codex/config.toml` and `.codex/agents/routine.toml`. Check the model picker for availability; if a configured model is unavailable, choose an available lower-cost equivalent or use a balanced model with low/medium effort. Do not retry repeatedly or imply that cheap agents are free. In clients ignoring these files, follow this policy manually. Record model/effort and quota change only when readily visible and useful for comparing completed tickets.
