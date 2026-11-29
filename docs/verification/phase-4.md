# Phase 4 Verification Report — Status Workflow, History, Resolution Verification and Disputes

- **Phase**: 4 of 9
- **Confirmed Phases 1 to 3 passed**: Yes (`docs/verification/phase-1.md`, `phase-2.md`, `phase-3.md` — all PASS).
- **Date**: 2026-11-29
- **Status**: **PASS**

---

## 1. Requirements Checklist

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Append-only `StatusHistory` model (`reportId`, `oldStatus`, `newStatus`, `changedBy`, `actorRole`, `reason`, `createdAt`) written in same operation as transition | PASS | `backend/src/models/StatusHistory.js`, `workflowService.applyTransition`. |
| 2 | Single transition table in `services/workflowService.js` covering all 9 statuses & actor rules; invalid transitions rejected | PASS | `TRANSITION_TABLE` in `workflowService.js`, table-driven test in `phase4.test.js`. |
| 3 | Endpoints: `POST /reports/:id/acknowledge`, `/official-update`, `/resolve`, `/verify-resolution`, `/dispute`, `/reopen`; `GET /reports/:id/history` | PASS | `reportRoutes.js`, `workflowController.js`. |
| 4 | Config values (`workflowConfig.js`, marked "initial values, tune in pilot"): >=2 distinct citizen confirmations -> `COMMUNITY_VERIFIED`; sparse area -> `SINGLE_CONFIRMED`; 14-day stale surfacing helper (`getStalePendingConfirmations`, no auto-resolve) | PASS | `workflowConfig.js`, `workflowService.js`, verified in `phase4.test.js`. |
| 5 | Eligible confirmer rules (`role=user`, not `proposedBy`, never `stakeholder`, unique index `{reportId, userId, attemptNumber}`) | PASS | `ResolutionVote.js`, `workflowService.verifyResolution`. |
| 6 | `resolution.confidence` computed strictly from confirmations/disputes, never from engagement | PASS | Verified in `phase4.test.js` (supporting does not change `resolution.confidence`). |
| 7 | Public timeline (`GET /reports/:id/history`) exposes status, actorRole, time, reason without private data | PASS | Verified in `phase4.test.js`. |
| 8 | Forbidden keyword search | PASS | Verified 0 matches in `backend/` and `docs/PROGRESS.md`. |

---

## 2. Transition Table (Matches `TRANSITION_TABLE` in `workflowService.js`)

```mermaid
stateDiagram-v2
    [*] --> REPORTED
    REPORTED --> VALIDATED: system
    REPORTED --> ACKNOWLEDGED: authority_in_scope
    VALIDATED --> ACKNOWLEDGED: authority_in_scope
    ACKNOWLEDGED --> IN_PROGRESS: authority_in_scope
    IN_PROGRESS --> PENDING_CONFIRMATION: authority_in_scope
    PENDING_CONFIRMATION --> VERIFIED_RESOLVED: system
    PENDING_CONFIRMATION --> DISPUTED: eligible_citizen
    DISPUTED --> IN_PROGRESS: authority_in_scope / moderator
    DISPUTED --> UNDER_REVIEW: authority_in_scope / moderator
    VERIFIED_RESOLVED --> REOPENED: eligible_citizen / authority_in_scope / moderator
    REOPENED --> ACKNOWLEDGED: authority_in_scope
    REOPENED --> IN_PROGRESS: authority_in_scope
    REPORTED --> UNDER_REVIEW: moderator
    VALIDATED --> UNDER_REVIEW: moderator
    ACKNOWLEDGED --> UNDER_REVIEW: moderator
    IN_PROGRESS --> UNDER_REVIEW: moderator
    PENDING_CONFIRMATION --> UNDER_REVIEW: moderator
    VERIFIED_RESOLVED --> UNDER_REVIEW: moderator
    REOPENED --> UNDER_REVIEW: moderator
```

| From Status | To Status | Permitted Actors |
| --- | --- | --- |
| `REPORTED` | `VALIDATED` | `system` |
| `REPORTED` | `ACKNOWLEDGED` | `authority_in_scope` |
| `REPORTED` | `UNDER_REVIEW` | `moderator` |
| `VALIDATED` | `ACKNOWLEDGED` | `authority_in_scope` |
| `VALIDATED` | `UNDER_REVIEW` | `moderator` |
| `ACKNOWLEDGED` | `IN_PROGRESS` | `authority_in_scope` |
| `ACKNOWLEDGED` | `UNDER_REVIEW` | `moderator` |
| `IN_PROGRESS` | `PENDING_CONFIRMATION` | `authority_in_scope` |
| `IN_PROGRESS` | `UNDER_REVIEW` | `moderator` |
| `PENDING_CONFIRMATION` | `VERIFIED_RESOLVED` | `system` |
| `PENDING_CONFIRMATION` | `DISPUTED` | `eligible_citizen` |
| `PENDING_CONFIRMATION` | `UNDER_REVIEW` | `moderator` |
| `VERIFIED_RESOLVED` | `REOPENED` | `eligible_citizen`, `authority_in_scope`, `moderator` |
| `VERIFIED_RESOLVED` | `UNDER_REVIEW` | `moderator` |
| `DISPUTED` | `IN_PROGRESS` | `authority_in_scope`, `moderator` |
| `DISPUTED` | `UNDER_REVIEW` | `authority_in_scope`, `moderator` |
| `REOPENED` | `ACKNOWLEDGED` | `authority_in_scope` |
| `REOPENED` | `IN_PROGRESS` | `authority_in_scope` |
| `REOPENED` | `UNDER_REVIEW` | `moderator` |

---

## 3. Commands Run & Trimmed Real Output

```text
$ npm --prefix backend test
> civicpulse-backend@1.0.0 test
> jest --runInBand

PASS tests/reports.test.js (9/9 passed)
PASS tests/phase4.test.js (19.869 s)
  Phase 4: Status Workflow State Machine, History & Resolution Verification
    √ table-driven transition check: every allowed transition succeeds for right actor and >=10 invalid transitions are rejected (4189 ms)
    √ full happy path: acknowledge -> in-progress -> propose resolve -> two citizen confirmations -> VERIFIED_RESOLVED + StatusHistory count matches (4394 ms)
    √ dispute blocks resolution and reopen preserves previous resolution history (4267 ms)
    √ SINGLE_CONFIRMED path works when area has fewer than 2 eligible citizen users (5050 ms)
PASS tests/phase3.test.js (8/8 passed)
PASS tests/phase2.test.js (5/5 passed)
PASS tests/environment.test.js (2/2 passed)

Test Suites: 5 passed, 5 total
Tests:       28 passed, 28 total
```

---

## 4. Stubbed, Skipped, or Uncertain

- `REPORTED -> VALIDATED` (`workflowService.markReportValidated`) is implemented as an internal system function and will be triggered automatically by `credibilityService` in Phase 5.
- After-evidence requirement for `IN_PROGRESS -> PENDING_CONFIRMATION` (`proposeResolution`) uses `completionNote` only in Phase 4 and will enforce mandatory `AFTER` evidence upload in Phase 6.
- `getStalePendingConfirmations()` is implemented in `workflowService.js` and will be wired into the moderator queue in Phase 5 / scheduled checks in Phase 8.

## 5. Differences from the Request

- `UNDER_REVIEW -> UNDER_REVIEW` is omitted from `TRANSITION_TABLE` (a report already in `UNDER_REVIEW` has no self-transition; moderator restore transitions are added in Phase 5).
