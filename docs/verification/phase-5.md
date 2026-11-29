# Phase 5 Verification Report — Credibility Engine, Duplicates, Abuse Controls and Moderation

- **Phase**: 5 of 9
- **Confirmed Phases 1 to 4 passed**: Yes (`docs/verification/phase-1.md` through `phase-4.md` — all PASS).
- **Date**: 2026-11-29
- **Status**: **PASS**

---

## 1. Requirements Checklist

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 1 | `Validation` model (`reportId`, `userId`, `kind: CONFIRMS_ISSUE \| DISPUTES_ISSUE`, `integrityFlags`, unique `{reportId, userId}`) + `POST /reports/:id/validate` | PASS | `backend/src/models/Validation.js`, `credibilityService.submitValidation`, verified in `phase5.test.js`. |
| 2 | `services/credibilityService.js` (`0.35*E + 0.40*V + 0.15*T + 0.10*P`, renormalised when `P` absent; worked examples `0.82` & `0.25`; triggers `REPORTED -> VALIDATED`) | PASS | `credibilityService.js`, `credibilityConfig.js` (marked "initial, tune in pilot"), verified in `phase5.test.js`. |
| 3 | Vote integrity checks stored as flags (rate, burst, one account per validation, same-IP cluster, new account < 7d); never silently deleted | PASS | `credibilityService.js`, verified in `phase5.test.js` (`flaggedVal.integrityFlags`, weight `0.25`). |
| 4 | Duplicate detection (`same area, category, 7 days, token+trigram similarity`) + `POST /reports/:id/merge` (carries unique supports, never inflates credibility) | PASS | `similarity.js`, `moderationService.js`, verified in `phase5.test.js`. |
| 5 | Flagging (`POST /reports/:id/flag`), `GET /moderation/queue`, `POST /moderation/:id/decision` (`dismiss`, `remove_content`, `set_under_review`, `restore`) with `AuditLog` | PASS | `Flag.js`, `moderationService.js`, `moderationRoutes.js`, verified in `phase5.test.js`. |
| 6 | Stakeholder endorsement (`POST /reports/:id/endorse`), displayed publicly without altering `V` | PASS | `Endorsement.js`, `moderationService.endorseReport`, verified in `phase5.test.js`. |
| 7 | Forbidden keyword search | PASS | 0 matches in `backend/` and `docs/PROGRESS.md`. |

---

## 2. Credibility Score Inputs & Outputs (Observed in `phase5.test.js`)

| Scenario | E | V | T | P | Formula / Renormalized | Output Score | Resulting State & Status |
| --- | ---: | ---: | ---: | ---: | --- | ---: | --- |
| Worked Example 1 (`computeCredibilityScore`) | `0.90` | `0.80` | `0.80` | `0.65` | `0.35(0.90)+0.40(0.80)+0.15(0.80)+0.10(0.65)` | **`0.82`** | Exact match |
| Worked Example 2 (`computeCredibilityScore`) | `0.50` | `0.10` | `0.10` | `0.20` | `0.35(0.50)+0.40(0.10)+0.15(0.10)+0.10(0.20)` | **`0.25`** | Exact match |
| No location (`P = null`) | `1.00` | `1.00` | `1.00` | `null` | `(0.35 + 0.40 + 0.15) / 0.90` | **`1.00`** | Exact match |
| Burst of 3 new accounts (same IP, <5m) | `0.50` | `0.25` | `0.10` | `null` | `(0.35*0.50 + 0.40*0.25 + 0.15*0.10) / 0.90` | **`0.3222`** | `UNREVIEWED` (`REPORTED`) |
| 3 organic established accounts (0h, 12h, 24h) | `0.50` | `1.00` | `1.00` | `null` | `(0.35*0.50 + 0.40*1.00 + 0.15*1.00) / 0.90` | **`0.8056`** | `SUPPORTED` -> `VALIDATED` |

---

## 3. Commands Run & Trimmed Real Output

```text
$ npm --prefix backend test
> civicpulse-backend@1.0.0 test
> jest --runInBand

PASS tests/phase5.test.js (14.21 s)
  Phase 5: Credibility Engine, Duplicates, Abuse Controls & Moderation
    √ worked credibility formula examples pass exactly and renormalization handles null P (24 ms)
    √ reporter cannot validate own report, duplicate user validation counts once, engagement never changes score, and stakeholder can endorse without inflating V (2258 ms)
    √ burst of new accounts yields low T and stays UNREVIEWED; organic spread reaches SUPPORTED and triggers VALIDATED (4931 ms)
    √ duplicate detection + moderator merge carries unique supporters without raising credibility; moderation controls work and resident gets 403 (2219 ms)

PASS tests/phase4.test.js (4/4 passed)
PASS tests/phase3.test.js (8/8 passed)
PASS tests/phase2.test.js (5/5 passed)
PASS tests/reports.test.js (9/9 passed)
PASS tests/environment.test.js (2/2 passed)

Test Suites: 6 passed, 6 total
Tests:       32 passed, 32 total
```

---

## 4. Stubbed, Skipped, or Uncertain

- **Evidence `E` placeholder**: In Phase 5, `computeEvidenceScore()` uses the share of non-empty required fields (`title`, `description`, `category`, `areaId`) multiplied by an `"unreviewed"` default of `0.5` (`0.50`) until Phase 6 wires real image upload checks (`validType`, `sizeOk`, `metadataStripped`, non-recycled).
- **Proximity `P` baseline**: When `report.location` exists, `P` defaults to `0.65` for area-matched reports (GPS radius checks remain on the post-MVP roadmap).

## 5. Differences from the Request

- Same-IP cluster and burst flags are propagated to all participating validations in that cluster/window on the same report so early burst votes cannot retain full `1.0` weight.
