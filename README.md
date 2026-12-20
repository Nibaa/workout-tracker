# Workout Tracker

Android-first personal workout tracking: preserve the legacy split/history mode and add an optional rolling training queue accessible from app and conversational clients.

## Start here for development

- [Project context](PROJECT_CONTEXT.md) — purpose, current baseline, architecture and next steps
- [Agent instructions](AGENTS.md) — shared handover and project-specific rules
- [Changelog](CHANGELOG.md) — meaningful changes
- [GitHub Issues](https://github.com/Nibaa/workout-tracker/issues) — canonical tickets and acceptance criteria
- [Pull requests](https://github.com/Nibaa/workout-tracker/pulls) — proposed changes and review history

## Development

Node 22. Install with `npm ci`; use `npm run dev`, `npm run check`, `npm run build`, and `node --experimental-strip-types --test tests/queue-*.test.ts`. Never use production data for development. See the project context and work-package docs for architecture and constraints.

## Releases

GitHub Actions runs semantic-release on main. Conventional `fix:` commits produce patch releases, `feat:` minor releases, and breaking commits major releases. `CHANGELOG.md` is generated automatically; do not edit generated release entries manually.
