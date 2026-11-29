# CivicPulse Roadmap & Intentionally Deferred Items

## Intentionally Not Built in MVP (Phases 1–9)

1. **GPS geo-fenced boundary validation**: Wards are selected manually from the seeded `Area` list; Polygon containment and GPS radius checks for `P` proximity scoring are deferred.
2. **Email & SMS OTP delivery**: Phone numbers are optional and in-app notifications are used; `EmailProviderStub` is disabled by default (`EMAIL_DELIVERY_ENABLED=false`).
3. **Cloud object storage integration**: `LocalStorage` writes to disk behind the storage contract; `CloudStorageStub` (`s3` / `cloudinary`) intentionally throws `"not configured"`.
4. **Push notifications & native Android app**: Web-first responsive vanilla UI down to 360px phones; mobile apps and WebPush are post-MVP.
5. **Live-camera-only capture**: File upload accepts gallery/camera JPEG/PNG/WebP images verified by magic bytes and `sharp`.
6. **ML anomaly detection & external observability**: Heuristic burst/same-IP cluster flags and Pino JSON logs are built; external APM/Prometheus/ML scoring are deferred.

## Active Stubs in Codebase

- `backend/src/services/storage/CloudStorageStub.js` — throws `"not configured"` for `UPLOAD_PROVIDER=s3|cloudinary`.
- `backend/src/services/email/EmailProviderStub.js` — returns `{ delivered: false, reason: 'EMAIL_DELIVERY_DISABLED' }` while `EMAIL_DELIVERY_ENABLED=false`.
- `backend/src/routes/devRoutes.js` & `backend/scripts/simulate-escalation.js` — dev/test-only SLA time simulation (hard-disabled with `404` when `NODE_ENV=production`).
