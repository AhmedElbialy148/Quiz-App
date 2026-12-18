---
phase: PH-01
requires: []
exit: pending
---
# PH-01 — MVP: full learner journey with async email

Purpose: deliver every capability of the brief in one phase (time box). Entry facts: empty repository; decisions in [DISCOVERY](../../docs/DISCOVERY.md).
Exclusions: see [ROADMAP](../ROADMAP.md#exclusions).

## Dependencies
<!-- dag -->
~~~mermaid
flowchart TD
  T001["T-001"]
  T002["T-002"]
  T003["T-003"]
  T001 --> T002
  T002 --> T003
~~~
<!-- /dag -->

T-001 creates the project, auth and quizzes that everything consumes; T-002 creates attempts that T-003 reads. A deliberate chain.

## Integration order
1. T-001, T-002, T-003 committed and merged into local `main` one at a time; `npm test` and `npm run test:e2e` after each merge.

## Exit check
Setup: clean clone; `npm install`; `npm run setup`; `npm test`; `npm run test:e2e`.
Scenario (covered by `test/e2e/journey.e2e-spec.ts`, planned):
1. Demo user signs in → `200` token.
2. `GET /quizzes` lists 2 seeded quizzes; the leak walker finds 0 forbidden keys.
3. `POST /attempts` → `201`; save 3 answers; `POST /attempts` again → `200` same id with 3 saved answers.
4. Save remaining answers (4 right of 5) and submit → `200`, `4/5`, `80`, "Excellent work! …", 5 breakdown items with explanations.
5. Submit again → `409 ATTEMPT_ALREADY_COMPLETED`.
6. Second user `GET /attempts/:id` → `404`.
7. Notification for the attempt reaches `SENT`; with the mock failing 100 %, a second completion's submit still returns `200` and its notification ends `FAILED` after 5 tries.
8. Retake → new attempt; history shows both; stats `totalAttempts` counts completed ones.
Expected: 8/8 observations match.

## Exit evidence
