# Roadmap — AI-development Quiz API

Source documents: [PRD](../docs/PRD.md), [ARCHITECTURE](../docs/ARCHITECTURE.md) (includes data model and API contract), [DISCOVERY](../docs/DISCOVERY.md).
Status lives in task headers only. Run `node .claude/skills/engineering/scripts/board.mjs planning` for the live view.

Condensed on the owner's request (2026-12-18, 30-minute delivery): one phase, three consolidated tasks, local merges to `main`, no pull requests, the 400-line change limit waived.

## MVP scope

```mermaid
flowchart TD
  P["Quiz API"] --> M["MVP"]
  P --> L["Later (excluded)"]
  M --> C1["Identity, quizzes, seed, baseline (T-001)"]
  M --> C2["Attempts, grading, async email (T-002)"]
  M --> C3["Progress, README, package (T-003)"]
  L --> X1["Quiz editing, multi-select, refresh tokens, real email"]
```

Key takeaway: the MVP covers every acceptance criterion of the brief; editing, multi-select and real email are deliberately left out.

## Phases

```mermaid
flowchart LR
  PH01["PH-01 MVP: full learner journey with async email"] --> REL["Owner pushes main"]
```

Key takeaway: one phase, because the time box leaves no room for an intermediate demo.

| Phase | Demonstrable result | Why it is a separate phase | Requires | Plan |
|---|---|---|---|---|
| PH-01 | The first demo in DISCOVERY plus history, stats and a FAILED-then-retried email | only phase (time box) | none | [PH-01 MVP](PH-01-mvp/PLAN.md) |

## Decisions that shape the plan

| ID | Decision | Status | Affects |
|---|---|---|---|
| D-02 | SQLite | decided | T-001 |
| D-05 | DB notification table + poller | decided | T-002 |
| D-06 | Save answers as you go | decided | T-002 |
| D-07 | Resume open attempt | decided | T-002 |
| D-08 | Admin-only quiz creation | decided | T-001 |
| D-15 | Prisma 6 | defaulted-reversible | all |

## Exclusions
- Quiz editing (D-03), multi-select (D-04), refresh tokens (D-10), time limits (D-12), real email (D-18), Docker, UI.

## Rollout and rollback
Local only. Each task is committed on branch `build/mvp` and merged into local `main`; the owner pushes. Rollback = `git revert` of the merge; the SQLite file is recreated by `npm run setup`.
