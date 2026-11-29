# CivicPulse Deployment Guide

## 1. MongoDB Atlas Setup
1. Create a free/shared M0 or dedicated cluster in MongoDB Atlas.
2. Under **Database Access**, create a least-privilege application user with `readWrite` permission on the `civicpulse` database.
3. Under **Network Access**, allow your backend host's egress IP addresses (or `0.0.0.0/0` only while testing).
4. Copy the `mongodb+srv://...` connection string into `MONGODB_URI`.

## 2. Backend Deployment (Render or Railway)
A pre-configured blueprint is provided in [render.yaml](../render.yaml).
1. Point the service root directory to `backend/` (or deploy `backend/Dockerfile`).
2. Set environment variables:
   - `NODE_ENV=production`
   - `PORT=4000`
   - `MONGODB_URI=<your-atlas-uri>`
   - `FRONTEND_URL=https://<your-frontend-domain>` (exact origin, no trailing slash)
   - `ACCESS_TOKEN_SECRET=<64-char random hex>`
   - `SESSION_SECRET=<64-char random hex>`
   - `UPLOAD_PROVIDER=local` (attach a persistent disk mounted at `/app/uploads`)
   - `UPLOAD_DIRECTORY=/app/uploads`
   - `MAX_UPLOAD_MB=5`
3. Verify `/api/v1/health` and `/api/v1/ready` return HTTP `200`.
4. Bootstrap the first admin once using environment variables:
   ```bash
   ADMIN_NAME="Civic Admin" ADMIN_EMAIL="admin@yourdomain.org" ADMIN_PASSWORD="StrongPassword1!" node scripts/create-admin.js
   ```

## 3. Frontend Deployment (Vercel or Netlify)
`frontend/vercel.json` is included for one-click static hosting.
1. Set Root Directory to `frontend/`.
2. Set environment variable `API_BASE_URL=https://<your-backend-domain>/api/v1`.
3. Build command: `node scripts/write-config.js` (generates `frontend/config.js` with `API_BASE_URL`).

## 4. Cross-Origin Cookie & CSRF Settings
- When frontend and backend run on different origins (`https://app.example.com` and `https://api.example.com`), `NODE_ENV=production` automatically sets:
  - `cp_access` cookie: `HttpOnly; Secure; SameSite=None`
  - `cp_csrf` cookie: `Secure; SameSite=None`
  - `FRONTEND_URL` exact origin in CORS with `credentials: true`
- `frontend/js/api.js` captures `csrfToken` from `/auth/login`, `/auth/signup`, and `/auth/me` in memory and attaches `X-CSRF-Token` on all mutating requests.

## 5. Production Pre-Flight Checklist
- [ ] `ACCESS_TOKEN_SECRET` and `SESSION_SECRET` rotated to unique >=32-byte random secrets.
- [ ] `NODE_ENV=production` set (ensures dev endpoints `/api/v1/dev/*` and `seed.js` are disabled, stack traces hidden, `Secure; SameSite=None` cookies active).
- [ ] HTTPS enforced on both frontend and backend origins.
- [ ] MongoDB Atlas automated backups enabled and connection restricted.
- [ ] Rate limits verified (`express-rate-limit` active on `/api/v1`, `/auth/*`, `/comments`, `/share`).
