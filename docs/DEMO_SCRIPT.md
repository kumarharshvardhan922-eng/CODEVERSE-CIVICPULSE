# CivicPulse 3-Minute Hackathon Demo Script

> **Pre-requisites**: Run `npm --prefix backend run seed` (creates 3 wards, all 7 roles, and 20 reports). Demo password for all seeded accounts: `DemoPass1!`.

## 0:00 – 0:45 | Citizen Reporting & Credibility Separation
1. Open `http://localhost:3000/index.html` and filter by **Ward 1: Indiranagar**.
2. Point out the **"Popular — Unreviewed"** badge on *"Unverified viral park gate complaint"* (`250` supports, still `UNREVIEWED`), proving popularity never buys credibility.
3. Click **Log In** -> sign in as `citizen1@civicpulse.dev` / `DemoPass1!`.
4. Click **Report Issue**, create `"Broken storm drain near 12th Main"` (`SANITATION`, Ward 1) with an image, and open the created issue page to show `BEFORE` evidence (`EXIF stripped`). Log out.

## 0:45 – 1:30 | Independent Citizen Validation & XSS Safety
1. Log in as `citizen2@civicpulse.dev` / `DemoPass1!`.
2. Open the new issue, click **Validate: Issue Exists**, and show the credibility score update.
3. Post a comment `<script>alert("XSS")</script> Needs repair` and show it renders safely as plain text. Log out.

## 1:30 – 2:30 | Authority Queue, Escalation & After-Evidence Closure
1. Log in as `officer1@civicpulse.dev` / `DemoPass1!`, open **Authority Queue** (`pages/authority.html`).
2. Click **Acknowledge**, then **Mark In Progress**.
3. Attach an `AFTER` photo, enter a completion note, and click **Upload After-Evidence & Propose Closure** (`PENDING_CONFIRMATION`). Log out.
4. *(Optional)* Log in as `depthead@civicpulse.dev` to show the **Notifications** bell unread badge from the seeded `UNACK_72H` escalation.

## 2:30 – 3:00 | Citizen Verification & Public Ward Scorecard
1. Log in briefly as `citizen1@civicpulse.dev` and `citizen2@civicpulse.dev` and click **Confirm Fix** on the issue -> status transitions automatically to **`VERIFIED_RESOLVED`** (`COMMUNITY_VERIFIED`).
2. Open **Ward Scorecard** (`pages/scorecard.html`) -> show Ward 1 median acknowledgement/resolution hours and citizen-confirmed share.
3. Log in as `stakeholder@civicpulse.dev` -> open **Stakeholder Analytics** (`pages/stakeholder.html`) to show ward trend charts and CSV export.
