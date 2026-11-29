# CivicPulse standing rules (apply to every phase)

## 1. Architecture: separate frontend and backend
- Two independent folders: /frontend (vanilla HTML, CSS, JavaScript, no build step required) and /backend (Node.js + Express).
- No code is imported across the two folders. They communicate ONLY through the REST API at /api/v1 over HTTP and JSON.
- The frontend must never connect to MongoDB or read backend files. The backend serves no frontend pages in production.
- The frontend reads its API address from /frontend/config.js (window.CIVICPULSE_CONFIG.API_BASE_URL). No hard-coded URLs in other files.
- The backend allows only the configured FRONTEND_URL through CORS (credentials enabled).

## 2. No blockchain
- No blockchain, web3, smart-contract, token, or distributed-ledger code, packages or wording anywhere.
- Auditability comes from append-only database records (StatusHistory, AuditLog).
- Before finishing every phase, search the repo (including package.json and docs) for: blockchain, web3, ethers, solidity, ledger, smart contract, and report the result.

## 3. Roles (three tiers, assigned only by the server)
- user: citizens. Authority roles and stakeholder roles are never self-selected.
- stakeholder: verified organisations (NGOs, resident associations, media, researchers).
- authority: with authorityLevel ward_officer | department_head | commissioner | moderator | admin, scoped to specific wards or departments.
- Every route checks authentication, role, sub-role and scope on the server.

## 4. Three separate scores (never mix them)
- Feed prominence = engagement. Report credibility = evidence plus independent validation. Resolution confidence = after-evidence plus citizen verification.
- Support, comment and share counts must NEVER change credibility or resolution confidence. A report with 500 supports and no validation stays UNREVIEWED.

## 5. Server decides
- Clients are untrusted. Never accept user ids, roles, scores, counters, ward ownership, timestamps or status from the client as authoritative.

## 6. Easy deployment
- All configuration via environment variables, validated at startup. Provide .env.example files. Never commit secrets.
- Backend scripts: npm run dev, start, test, seed. A GET /api/v1/health endpoint. Graceful shutdown. Structured error responses without stack traces in production.
- Backend ships with a Dockerfile; the frontend is static files deployable to any static host.

## 7. Verification protocol (mandatory at the end of every phase)
- Run the code. Do not claim anything works unless you ran it and saw it pass.
- Write docs/verification/phase-N.md containing: a requirements checklist with PASS or FAIL for each item; the exact commands run with trimmed real output; a list of anything stubbed, skipped or uncertain; and a "Differences from the request" section.
- Re-read your own diff against the phase requirements line by line before writing the report (a traceability check).
- If any item fails, fix it and re-run. Stop and report honestly if you cannot.
- Update docs/PROGRESS.md and do not start the next phase.

## 8. Code quality
- Small modules, validated input, consistent error format, comments explaining every security or trust rule. No dead code, no TODO left in shipped paths without being listed in the report.
