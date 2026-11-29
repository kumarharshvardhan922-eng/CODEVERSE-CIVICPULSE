# CivicPulse Backend

Express + MongoDB (Mongoose) REST API for the CivicPulse civic-issue reporting platform.

## Architecture

- Serves JSON APIs under `/api/v1`.
- Completely decoupled from `/frontend` (communicates only over HTTP/JSON).
- All configuration is loaded and validated from environment variables at startup.

## Setup

1. Copy `.env.example` to `.env` and fill in values:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run development server:
   ```bash
   npm run dev
   ```
4. Run production server:
   ```bash
   npm start
   ```
5. Seed sample development data (3 wards and 10 sample reports):
   ```bash
   npm run seed
   ```
6. Run automated tests:
   ```bash
   npm test
   ```

## Phase 1 Endpoints

- `GET /api/v1/health` — service health and database status
- `GET /api/v1/areas` — list available municipal wards/areas
- `GET /api/v1/reports` — paginated locality feed (`areaId`, `category`, `sort=latest`, `limit`, `page`/`cursor`), returning approximate coordinates only
- `GET /api/v1/reports/:id` — single report detail (approximate coordinates only)
- `POST /api/v1/reports` — create a new report (validated on server; client-supplied status, counters, and credibility are ignored)
