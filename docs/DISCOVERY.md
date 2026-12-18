# Discovery — AI-development Quiz API

Request type: planning-only (the request started `/engineering:start-project` and gave no instruction to build).
Repository state: empty. Evidence: one commit (`7cafb7c first commit`); only `.gitignore` (locally modified, holds `# .claude/`), `CLAUDE.md`, `.claude/` and `.chat-history/` exist. No manifest, no `src/`, no `docs/` or `planning/` before this run. The uncommitted files are preserved and none is overwritten.
Delivery shape: backend REST API only, no UI.
Date and participants: 2026-12-18. Product owner (the user) and the planning assistant. Two interview rounds.

## Facts extracted from the request

| ID | Fact | Source |
|---|---|---|
| F-01 | NestJS, REST API; owner prefers a SQL database because the data is highly relational | "we will be using Nestjs. i think that we would be better using a sql DB" |
| F-02 | Users browse quizzes and view questions and options; the correct option is never exposed | "Retrieving a quiz must never expose which option is correct" |
| F-03 | Quiz creation includes questions, options, correct answers and explanations | "Create a new quiz (with its questions, options, correct answers, and explanations)" |
| F-04 | A user starts an attempt and submits answers | "Start a new quiz attempt for a user", "Submit answers and get results" |
| F-05 | Results: overall score, per-question correctness and explanation, a performance message that varies with the score | "an overall score, a per-question breakdown … and a short performance message" |
| F-06 | Correct answers appear only in the results of a completed attempt | "Never leak the answer key" |
| F-07 | Completion triggers an asynchronous, mocked email. Submission succeeds even if the email fails, and notification status is tracked | "Submission must succeed even if the notification fails, and notification status must be tracked" |
| F-08 | Email content: user's name and email, quiz title, score (correct/total), percentage, performance message, completion timestamp | "Email notification should include: …" |
| F-09 | Users see their attempt history, one attempt's detailed results, and aggregate statistics | "View a user's attempt history … aggregate statistics" |
| F-10 | A retake creates a new attempt and keeps earlier ones | "Retaking a quiz must create a new attempt without erasing prior attempts" |
| F-11 | Persisted: quizzes, questions, options, correct answers, explanations, users with email, attempts, per-answer submissions, notification status | "Persistence & Data" section |
| F-12 | At least 2 preloaded quizzes with 5+ questions; unit tests for scoring, performance message and async workflow; a zip without `node_modules` etc. that includes the AI interaction log | "Acceptance Criteria" |

## Primary journey

```mermaid
flowchart TD
  SU["User signs up or signs in"] --> AUTH{"Valid credentials / token?"}
  AUTH -->|"no"| D401["401, nothing created"]
  AUTH -->|"yes"| L["Lists quizzes, opens one: no answer key"]
  L --> ST["Starts attempt (or resumes the open one)"]
  ST --> ANS["Saves answers one by one"]
  ANS -.->|"logged out mid quiz"| RES["Signs in again, resumes: saved answers intact"]
  RES --> ANS
  ANS --> SUB["Submits"]
  SUB --> G["Score, breakdown with explanations, message"]
  SUB --> Q["Notification row PENDING, same transaction"]
  Q --> M{"Mock email succeeds?"}
  M -->|"yes"| SENT["SENT"]
  M -->|"no"| RETRY["Retry with backoff, then FAILED; result unaffected"]
  G --> H["History, detail, stats; retake creates a new attempt"]
  O["Other user opens this attempt"] --> NF["404, no data"]
```

Key takeaway: the user's work is durable at every step (answers saved as they go, result stored at submit), and the email can fail without touching the result.

## Decisions

| ID | Question | Answer | Status | Consequence / reason | Affects |
|---|---|---|---|---|---|
| D-01 | Identity | Sign-up and sign-in with email and password; JWT bearer tokens | decided (2026-12-18) | Users table stores a password hash; every route except sign-up, sign-in and health needs a token | R-01, all protected routes |
| D-02 | Database | Local SQLite | decided (2026-12-18) | Zero-setup for reviewers; one writer at a time; no `SELECT … FOR UPDATE` or `SKIP LOCKED`, so invariants use constraints and conditional updates | ARCHITECTURE, DATABASE |
| D-03 | Can a quiz be edited after creation | No; quizzes are create-only and immutable | decided (2026-12-18) | No versioning; attempts reference the quiz directly; stored results always match what the user saw | R-02, R-06, R-09 |
| D-04 | Question type | Exactly one correct option per question | decided (2026-12-18) | One `selected_option_id` per answer; creation rejects zero or several correct options | R-02, R-05, R-06 |
| D-05 | How the email becomes asynchronous | Notification table in the database written in the submit transaction, plus an in-app poller that sends through the mock email service with retries and backoff, ending `SENT` or `FAILED` | decided (2026-12-18) | No Redis; status tracking is the table; a crash loses nothing. Recorded in [ARCHITECTURE](ARCHITECTURE.md#options-compared-for-the-completion-email-d-05-r-08) | R-08 |
| D-06 | How answers are submitted | Save as you go: `PUT` one answer at a time while the attempt is in progress, then one `submit` grades the saved answers; unanswered counts as wrong | decided (2026-12-18) | Logging out mid quiz loses nothing; attempt has `IN_PROGRESS` and `COMPLETED` states; any write after completion is `409` | R-04, R-05, R-06 |
| D-07 | Starting a quiz that already has an unfinished attempt | Resume: return the existing in-progress attempt | decided (2026-12-18) | At most one `IN_PROGRESS` attempt per user per quiz, enforced by a partial unique index; completed attempts are unlimited (retakes) | R-04 |
| D-08 | Who can create quizzes | Only users with role `ADMIN`; one admin is seeded; sign-up always creates role `USER` | decided (2026-12-18) | Role stored on the user and carried in the token; `403` for non-admins on `POST /quizzes` | R-01, R-02, R-11 |
| D-09 | Which routes need a token | All except sign-up, sign-in, health and API docs | defaulted-reversible | Making browsing public later is removing a guard on two routes | R-03 |
| D-10 | Token lifetime and refresh | One access token, 1 hour, no refresh token | defaulted-reversible | Adding refresh tokens later is additive (new table and route) | R-01 |
| D-11 | Password hashing | bcrypt, cost 10 | defaulted-reversible | Algorithm can be upgraded on next sign-in | R-01 |
| D-12 | Expiry of unfinished attempts | Never expire | decided (2026-12-19; owner briefly asked for expiry, then reverted to never expire) | A time limit later is an additive column and a check at submit | R-04 |
| D-13 | Visibility of attempts and stats | Owner only; another user's attempt returns `404` | defaulted-reversible | Admin read access later is a new route with its own guard | R-09, R-10 |
| D-14 | Performance message bands | 100 % "Perfect score! …"; ≥ 80 % "Excellent work! …"; ≥ 60 % "Good job! …"; ≥ 40 % "Not bad, keep practicing! …"; < 40 % "Keep learning! …" | defaulted-reversible | One pure function; the message is stored with the result, so changing bands never rewrites history | R-06 |
| D-15 | ORM | Prisma (proposed, [ARCHITECTURE](ARCHITECTURE.md#orm-d-15)) | defaulted-reversible | Cheap to change until T-002 writes the first entity; owner may override before T-001 starts | ARCHITECTURE, all tasks |
| D-16 | Mock email failure behavior | Mock service logs and records messages; a failure rate set by `MOCK_EMAIL_FAILURE_RATE` (default `0`) lets reviewers watch retries | defaulted-reversible | Only a config value | R-08 |
| D-17 | Retention of users, attempts and notifications | Kept indefinitely (local demo database) | deferred | No production data exists; must be decided before any real deployment | release |
| D-18 | Real email provider | None; mocked by the brief | deferred | The sender sits behind an `EmailSender` interface; a real adapter is a new class | R-08 |

## Assumptions

| ID | Assumption | Why we believe it | How to verify | What changes if false |
|---|---|---|---|---|
| A-01 | Load is a single reviewer or a handful of users; one app process | Coding challenge, local SQLite | n/a before submission | SQLite write locking and an in-process poller would need revisiting (PostgreSQL + queue) |
| A-02 | Quizzes are small: ≤ 50 questions, 2–6 options each | Brief's examples (5 questions) | Validation limits in T-001 | Pagination inside a quiz |
| A-03 | Reviewers run the project with Node.js only (no Docker, no Redis) | SQLite chosen for zero setup | README quick start run from a clean clone (T-003) | Add a compose file |
| A-04 | Prisma's current major supports the SQLite features we need: interactive transactions, compound unique and compound foreign keys, raw SQL migrations for a partial unique index | Prisma docs for SQLite connector | Checked in T-001 | Switch to TypeORM before T-002 (ARCHITECTURE ORM reversal) |

## Open questions

None blocking. D-17 and D-18 are deferred with reasons above; D-15 is a proposed default the owner can override before T-001.

## MVP boundary

In: sign-up/sign-in with JWT; admin-only quiz creation; browse and view quizzes without answer keys; start or resume an attempt; save answers as you go; submit and get graded results; asynchronous mocked completion email with tracked status and retries; own history, own attempt detail and own statistics; retakes; 2+ seeded quizzes; health endpoint, OpenAPI docs, unit and HTTP tests; submission zip with the AI log.

Out: quiz editing or deletion (D-03); multi-select questions (D-04); refresh tokens, password reset, email verification (D-10); attempt time limits (D-12); admin analytics of other users (D-13); real email delivery (D-18); UI; leaderboards; Docker deployment.

## First demo

A signed-in user starts the "LLM Fundamentals" quiz, saves 3 of 5 answers, signs in again and resumes with those 3 answers intact, submits and gets 4/5 (80 %) "Excellent work!" with explanations, while a second submit gets `409` and another user opening the attempt gets `404`.

## Interview log

| Round | Questions (IDs) | Outcome |
|---|---|---|
| 1 | D-01 identity, D-05 async approach, D-03 editing, D-04 question type and submission shape | D-01, D-02 (SQLite, given as the answer to the async question), D-03, D-04 decided; submission shape raised a concern (losing work on logout) |
| 2 | D-05 confirm outbox, D-06 save as you go, D-07 resume vs new, D-08 who creates quizzes | All four decided; defaults D-09…D-13 stated and not objected to. D-14…D-16 defaulted during planning and listed in the handoff for the owner to confirm |
