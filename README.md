# CivicPulse

CivicPulse is a civic-issue reporting, community validation, and municipal accountability platform built with a decoupled static frontend (`/frontend`) and an Express + MongoDB REST API (`/backend`).

## Architecture

```mermaid
flowchart LR
  Browser["Browser (Vanilla HTML/CSS/JS)"] -->|HTTP + JSON + HttpOnly Cookie + X-CSRF-Token| API["Backend API (/api/v1, Node.js + Express)"]
  API --> DB[("MongoDB Atlas / Local MongoDB")]
  API --> Storage["Storage Interface (LocalStorage / Cloud Stub)"]
  Cron["node-cron SLA Escalation"] --> API
```

- **Strict separation**: `/frontend` and `/backend` share zero imported code and communicate solely over `/api/v1`.
- **Three independent scores**:
  1. **Prominence** (`S + 2C + 3H` with time decay) — orders the feed.
  2. **Credibility** (`0.35E + 0.40V + 0.15T + 0.10P`) — evidence + independent validations; engagement never changes credibility.
  3. **Resolution Confidence** — citizen confirmations and disputes only.

## Run Locally in Under 10 Minutes

### Option A: Docker Compose
```bash
docker compose up --build
```
- Frontend: `http://localhost:3000`
- Backend API: `http://localhost:4000/api/v1/health`

### Option B: Direct Node.js
1. Install backend dependencies:
   ```bash
   cd backend
   npm install
   cp .env.example .env
   ```
2. Set `MONGODB_URI` in `backend/.env` (local MongoDB or MongoDB Atlas).
3. Seed development data (3 wards, all roles, 20 reports):
   ```bash
   npm run seed
   ```
4. Start the backend API (`http://localhost:4000/api/v1`):
   ```bash
   npm run dev
   ```
5. Serve `/frontend` on `http://localhost:3000` from another terminal:
   ```bash
   cd ../frontend
   npx serve -l 3000 .
   ```
6. Run the automated test suite and end-to-end smoke check:
   ```bash
   cd ../backend && npm test
   cd .. && node scripts/e2e.js --local
   ```
