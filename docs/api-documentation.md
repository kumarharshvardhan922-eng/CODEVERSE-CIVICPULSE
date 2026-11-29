# CivicPulse API Documentation (`/api/v1`)

All endpoints return JSON (`Content-Type: application/json`) unless noted (`CSV` export or image streams). State-changing authenticated endpoints require the `cp_access` cookie and `X-CSRF-Token` header matching the `cp_csrf` cookie.

## Health & Readiness

| Method & Path | Auth | Role | Description & Example |
| --- | --- | --- | --- |
| `GET /api/v1/health` | Public | Any | Liveness check (`200`: `{"status":"ok","database":"connected"}`). |
| `GET /api/v1/ready` | Public | Any | Readiness check pinging MongoDB (`200` ready / `503` not ready). |

## Areas & Following

| Method & Path | Auth | Role | Request / Response |
| --- | --- | --- | --- |
| `GET /api/v1/areas` | Public | Any | Lists wards: `{"data":[{"id","name","city","wardNumber"}]}`. |
| `POST /api/v1/areas/:id/follow` | Cookie + CSRF | Any signed-in | Adds ward to `followedAreas`. |
| `DELETE /api/v1/areas/:id/follow` | Cookie + CSRF | Any signed-in | Removes ward from `followedAreas`. |

## Authentication & Role Requests

| Method & Path | Auth | Role | Request / Response |
| --- | --- | --- | --- |
| `POST /api/v1/auth/signup` | Public | Creates `user` | Body: `{name, email, password, phone?, areaId?}`. Ignores client `role`. Sets cookies, returns `{data:{user, csrfToken}}`. |
| `POST /api/v1/auth/login` | Public | Any active | Body: `{email, password}`. Generic `401` on mismatch; `423` lockout after 5 failures; `403` if suspended. |
| `POST /api/v1/auth/logout` | CSRF | Any | Clears auth and CSRF cookies. |
| `GET /api/v1/auth/me` | Cookie | Any signed-in | Returns `{data:{user, csrfToken}}`. |
| `POST /api/v1/auth/request-role` | Cookie + CSRF | `user` | Body: `{requestedRole:"stakeholder"\|"authority", authorityLevel?, organization?, areaIds?, evidenceNote}`. |

## Reports, Engagement, Workflow & Credibility

| Method & Path | Auth | Role / Scope | Request / Response |
| --- | --- | --- | --- |
| `GET /api/v1/reports` | Public | Any | Query: `areaId`, `category`, `sort=latest\|prominent`, `limit`, `page`/`cursor`. Returns approximate coordinates only. |
| `GET /api/v1/reports/:id` | Public | Any | Single report detail (approximate coordinates, displayName only). |
| `POST /api/v1/reports` | Cookie + CSRF | Any signed-in | Body: `{title, description, category, areaId, location?}`. Server forces `REPORTED`, `0` counters, `UNREVIEWED`. |
| `POST /api/v1/reports/:id/support` | Cookie + CSRF | Any signed-in | Idempotent support toggle on (`{data:{supported:true, engagement}}`). |
| `DELETE /api/v1/reports/:id/support` | Cookie + CSRF | Any signed-in | Idempotent support removal. |
| `GET /api/v1/reports/:id/comments` | Public | Any | Paginated comments (`authorName`, `body`, `createdAt`). |
| `POST /api/v1/reports/:id/comments` | Cookie + CSRF | Any signed-in | Body: `{body}` (1–1000 chars). Rate-limited (`429`). |
| `POST /api/v1/reports/:id/share` | Cookie + CSRF | Any signed-in | Counts at most 1 share per user per report. Rate-limited (`429`). |
| `POST /api/v1/reports/:id/validate` | Cookie + CSRF | `user` (same area, non-reporter) | Body: `{kind:"CONFIRMS_ISSUE"\|"DISPUTES_ISSUE"}`. |
| `GET /api/v1/reports/:id/duplicates` | Public | Any | Suggests candidate duplicates (same area/category within 7 days). |
| `POST /api/v1/reports/:id/merge` | Cookie + CSRF | `moderator` | Body: `{duplicateReportId, reason?}`. Deduplicates supports without inflating credibility. |
| `POST /api/v1/reports/:id/flag` | Cookie + CSRF | Any signed-in | Body: `{reason, details?}` (1 flag per user per report). |
| `POST /api/v1/reports/:id/endorse` | Cookie + CSRF | `stakeholder` | Body: `{note?}`. Adds organisation endorsement (does not change credibility). |
| `POST /api/v1/reports/:id/acknowledge` | Cookie + CSRF | Scoped authority | Body: `{reason?}`. Transitions `REPORTED\|VALIDATED\|REOPENED -> ACKNOWLEDGED`. |
| `POST /api/v1/reports/:id/official-update` | Cookie + CSRF | Scoped authority / `moderator` | Body: `{status:"IN_PROGRESS"\|"UNDER_REVIEW", note}`. |
| `POST /api/v1/reports/:id/resolve` | Cookie + CSRF | Scoped authority | Body: `{completionNote}`. Requires existing `AFTER` evidence (`PENDING_CONFIRMATION`). |
| `POST /api/v1/reports/:id/verify-resolution` | Cookie + CSRF | Eligible `user` | Body: `{note?}`. Auto-resolves to `VERIFIED_RESOLVED` on threshold. |
| `POST /api/v1/reports/:id/dispute` | Cookie + CSRF | Eligible `user` | Body: `{reason}`. Transitions `PENDING_CONFIRMATION -> DISPUTED`. |
| `POST /api/v1/reports/:id/reopen` | Cookie + CSRF | `user` / authority | Body: `{reason}`. Archives prior attempt and transitions `VERIFIED_RESOLVED -> REOPENED`. |
| `GET /api/v1/reports/:id/history` | Public | Any | Returns chronological `StatusHistory` timeline without private user data. |

## Evidence

| Method & Path | Auth | Role / Scope | Request / Response |
| --- | --- | --- | --- |
| `GET /api/v1/reports/:id/evidence` | Public | Any | Non-deleted evidence metadata and `publicUrl`. |
| `POST /api/v1/reports/:id/evidence` | Cookie + CSRF | Reporter / Scoped authority / Stakeholder (`OTHER` only) | Multipart `file` (JPEG/PNG/WebP) + `evidenceType` (`BEFORE\|AFTER\|OTHER`). `user` cannot upload `AFTER`. |
| `GET /api/v1/evidence/public/:filename` | Public | Any | Streams EXIF-stripped copy with `nosniff` and `Cross-Origin-Resource-Policy: cross-origin`. |
| `GET /api/v1/evidence/:id/original` | Cookie | Uploader / Moderator / Scoped authority | Streams private original file. |
| `DELETE /api/v1/evidence/:id` | Cookie + CSRF | Uploader (<=10m) / Moderator | Soft-deletes metadata and hides public serving while retaining files + `AuditLog`. |

## Dashboards, Notifications, Scorecard, Moderation & Admin

| Method & Path | Auth | Role / Scope | Request / Response |
| --- | --- | --- | --- |
| `GET /api/v1/authority/queue` | Cookie | `authority` | Ranked in-scope queue with SLA timers and `needsAcknowledgement`. |
| `GET /api/v1/scorecard?areaId=` | Public | Any | Ward medians, reopen rate, unacked share, citizen-confirmed share, status counts. |
| `GET /api/v1/stakeholder/analytics` | Cookie | `stakeholder` (approved areas) | Query: `areaId?`, `format=json\|csv`. Aggregate trends or CSV export. |
| `GET /api/v1/notifications` | Cookie | Any signed-in | Query: `unreadOnly`, `page`, `limit`. Returns items + `meta.unreadCount`. |
| `POST /api/v1/notifications/:id/read` | Cookie + CSRF | Owner | Marks notification read. |
| `GET /api/v1/moderation/queue` | Cookie | `moderator` | Flagged reports, `UNDER_REVIEW` reports, 14-day stale `PENDING_CONFIRMATION`. |
| `POST /api/v1/moderation/:id/decision` | Cookie + CSRF | `moderator` | Body: `{decision:"dismiss"\|"remove_content"\|"set_under_review"\|"restore", reason}`. |
| `GET /api/v1/admin/role-requests` | Cookie | `admin` | Lists role requests (`status?`). |
| `POST /api/v1/admin/role-requests/:id/approve` | Cookie + CSRF | `admin` | Approves role + scope and writes `AuditLog`. |
| `POST /api/v1/admin/role-requests/:id/reject` | Cookie + CSRF | `admin` | Rejects role request and writes `AuditLog`. |
| `GET /api/v1/admin/users` | Cookie | `admin` | Paginated user list. |
| `PATCH /api/v1/admin/users/:id` | Cookie + CSRF | `admin` | Suspend/reinstate (`approvalStatus`) or update `scope`, audited. |
| `POST /api/v1/dev/simulate-escalation` | Cookie + CSRF | `authority` (dev/test only) | Disabled (`404`) in production. Shifts report age and runs SLA escalation check. |
