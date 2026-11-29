# CivicPulse Architecture

## 1. Decoupled Boundaries
- **`/frontend`**: Pure vanilla HTML, CSS, and JavaScript (`no build step`). Reads `window.CIVICPULSE_CONFIG.API_BASE_URL` exclusively from `frontend/config.js`.
- **`/backend`**: Node.js + Express REST API under `/api/v1`, Mongoose ODM, Pino structured logging, Helmet, strict CORS (`FRONTEND_URL` with `credentials: true`), and rate limiting.

## 2. Authentication, Roles & Auditability
- **Sessions**: Short-lived JWT stored in an `HttpOnly` cookie (`cp_access`; `SameSite=Lax` in dev, `SameSite=None; Secure` in production).
- **CSRF Protection**: Double-submit cookie (`cp_csrf`) matched against the `X-CSRF-Token` header on all state-changing requests.
- **Three-tier RBAC**:
  - `user`: Citizens (report, support, comment, share, validate in area, confirm/dispute resolution, flag, follow areas).
  - `stakeholder`: Verified NGOs/RWAs/media (endorse reports, view approved-area analytics & CSV).
  - `authority`: `ward_officer`, `department_head`, `commissioner` (scoped to wards/departments), `moderator` (moderation queue, duplicate merge), `admin` (role requests, user management).
- **Append-only audit trail**: `StatusHistory` and `AuditLog` reject updates and deletes via model hooks and expose no mutation routes.

## 3. Scoring Separation
- **Engagement & Feed Ranking**: `Engagement` (`SUPPORT`, `SHARE`) and `Comment` drive `P = S + 2C + 3H` and `R = P / (1 + a)^b`.
- **Credibility**: `0.35*E + 0.40*V + 0.15*T + 0.10*P` (renormalized when `P` is absent). Reaches `SUPPORTED` only with score >= `0.6` and >= `3` unique validators, triggering `REPORTED -> VALIDATED`.
- **Resolution Verification**: Authority closure requires `AFTER` evidence and transitions to `PENDING_CONFIRMATION`. Two distinct eligible citizen confirmations (or reporter confirmation in sparse areas -> `SINGLE_CONFIRMED`) advance to `VERIFIED_RESOLVED`.

## 4. Evidence Processing Pipeline
- Uploaded images are held in memory via `multer`, verified via magic bytes (`JPEG`, `PNG`, `WebP`) and `sharp.metadata()`, hashed (`SHA-256` + 64-bit `dHash` for cross-report recycled photo detection), and re-encoded via `sharp` to strip all EXIF/GPS metadata.
- Originals live in private storage (`private/<uuid>.<ext>`); sanitised copies live in public storage (`public/<uuid>.<ext>`) served with `X-Content-Type-Options: nosniff` and `Cross-Origin-Resource-Policy: cross-origin`.
