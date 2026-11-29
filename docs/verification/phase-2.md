# Phase 2 Verification Report — Persistent Engagement and Server-Side Feed Ranking

- **Phase**: 2 of 9
- **Confirmed Phase 1 passed**: Yes (`docs/verification/phase-1.md` — all items PASS).
- **Date**: 2026-11-29
- **Status**: **PASS**

---

## 1. Requirements Checklist

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 1 | `Engagement` model (`reportId`, `userId`, `type: SUPPORT \| SHARE`, `createdAt`, unique index `{reportId, userId, type}`) | PASS | `backend/src/models/Engagement.js`. |
| 2 | `Comment` model (`reportId`, `userId`, `body` 1–1000 chars sanitized, `createdAt`, multiple per user allowed) | PASS | `backend/src/models/Comment.js`. |
| 3 | Temporary `middleware/devActor.js` (`X-Dev-User-Id` guarded by `NODE_ENV=development` / `test`) | PASS | `backend/src/middleware/devActor.js`. Listed below as temporary stub. |
| 4 | Endpoints: `POST/DELETE /reports/:id/support`, `POST/GET /reports/:id/comments`, `POST /reports/:id/share` | PASS | `backend/src/routes/reportRoutes.js` & `engagementController.js`. |
| 5 | Derived counters synced from stored records + `scripts/reconcile-engagement.js` | PASS | `engagementService.js` recomputes exact counts via `countDocuments` and atomically updates `Report`; `reconcileAllEngagement` verified in tests. |
| 6 | `services/rankingService.js` + single config (`rankingConfig.js` marked "starting hypothesis, tune with real data") + `sort=prominent` | PASS | `backend/src/config/rankingConfig.js`, `backend/src/services/rankingService.js`, `GET /api/v1/reports?sort=prominent`. |
| 7 | Anti-brigading: per-user rate limits on comments/shares (`429`), 1 share per user per report, support burst detection flag (never removes records) | PASS | Verified in `tests/phase2.test.js`. |
| 8 | 500-support invariant: engagement never touches credibility or resolution | PASS | Verified in `tests/phase2.test.js` (501 supports leaves `credibility.state = UNREVIEWED`, `resolution.confidence = 0`). |
| 9 | Forbidden keyword search (no blockchain/web3/ethers/solidity/ledger/smart contract) | PASS | `rg` across `backend/` and `docs/PROGRESS.md` exited 1 (0 matches). |

---

## 2. Hand-Calculated Ranking Examples vs Program Output

Formula: `P = S + 2C + 3H`, `R = P / (1 + a)^b` with `b = 1.5` (`RANKING_DECAY_EXPONENT`).

| Case | S | C | H | Age `a` (hrs) | Hand-calculated `P` | Hand-calculated `R` | Program Output (Verified in `phase2.test.js`) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Case A | 1 | 1 | 1 | 0 | `1 + 2(1) + 3(1) = 6` | `6 / (1 + 0)^1.5 = 6.0000` | `prominence = 6`, `ranking = 6.0000` (Rank #1) |
| Case B | 10 | 5 | 2 | 3 | `10 + 2(5) + 3(2) = 26` | `26 / (1 + 3)^1.5 = 26 / 8 = 3.2500` | `prominence = 26`, `ranking = 3.2500` (Rank #2) |
| Case C | 10 | 5 | 2 | 8 | `10 + 2(5) + 3(2) = 26` | `26 / (1 + 8)^1.5 = 26 / 27 = 0.9630` | `prominence = 26`, `ranking = 0.962963...` (Rank #3) |

---

## 3. Commands Run & Trimmed Real Output

```text
$ npm --prefix backend test
> civicpulse-backend@1.0.0 test
> jest --runInBand

PASS tests/phase2.test.js
  Phase 2: Engagement, Anti-Brigading & Server Ranking
    √ supporting twice counts once and removing support decrements once (122 ms)
    √ comments allow multiple per user, paginate, and share counts once per user; counters match records & reconcile repairs drift (98 ms)
    √ sort=prominent matches hand-calculated ranking order and newer report outranks older with equal engagement (33 ms)
    √ comment and share rate limits return 429 (377 ms)
    √ 500-support invariant: adding 500 supports flags burst but leaves credibility UNREVIEWED and resolution confidence 0 (90 ms)

PASS tests/reports.test.js (9/9 passed)
PASS tests/environment.test.js (2/2 passed)

Test Suites: 3 passed, 3 total
Tests:       16 passed, 16 total
```

```text
$ rg -i -n --glob "!**/node_modules/**" --glob "!**/.cache/**" "blockchain|web3|ethers|solidity|ledger|smart contract" backend/ docs/PROGRESS.md
(Command exited with code 1 — 0 matches)
```

---

## 4. Stubbed, Skipped, or Uncertain

- **Temporary stub**: `backend/src/middleware/devActor.js` uses `X-Dev-User-Id` guarded by `NODE_ENV=development|test` until real authentication is built in Phase 3 (when `devActor.js` will be removed completely).
- `reconcile-engagement.js` CLI wrapper calls `reconcileAllEngagement()`, which was directly tested in `phase2.test.js`; the standalone CLI entry point itself was not invoked against an external Atlas database.

## 5. Differences from the Request

- `devActor.js` allows both `NODE_ENV=development` and `NODE_ENV=test` so Jest/Supertest suites run without switching `NODE_ENV`, while remaining disabled in `production`.
- Derived counters are synced using `countDocuments` + atomic `$set` instead of multi-document MongoDB transactions so standalone MongoDB instances (without a replica set) work identically.
