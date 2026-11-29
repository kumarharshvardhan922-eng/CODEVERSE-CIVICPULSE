# Phase 6 Verification Report — Evidence Upload and Secure Storage

- **Phase**: 6 of 9
- **Confirmed Phases 1 to 5 passed**: Yes (`docs/verification/phase-1.md` through `phase-5.md` — all PASS).
- **Date**: 2026-11-29
- **Status**: **PASS**

---

## 1. Requirements Checklist

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 1 | `Evidence` model (`reportId`, `uploadedBy`, `storageKey`, `publicKey`, `contentType`, `fileSize`, `sha256`, `perceptualHash`, `evidenceType`, `checks`, index `reportId+createdAt`, metadata only) | PASS | `backend/src/models/Evidence.js`. |
| 2 | Storage interface (`services/storage/`) with `LocalStorage` (`UPLOAD_PROVIDER=local`) and `CloudStorageStub` throwing `"not configured"` | PASS | `services/storage/{index.js, LocalStorage.js, CloudStorageStub.js}`, verified in `phase6.test.js`. |
| 3 | `POST /reports/:id/evidence`: magic-byte validation (`jpeg`/`png`/`webp`), `MAX_UPLOAD_MB` check, random UUID names, path-trick rejection, file cap, `sharp` re-encoding stripping EXIF/GPS, private original + public sanitised copy | PASS | `evidenceService.js`, `reportRoutes.js`, verified in `phase6.test.js`. |
| 4 | `sha256` + `dHash` recycled photo check across reports feeding `credibilityService` `E` input | PASS | `evidenceService.js`, `credibilityService.computeEvidenceScore`, verified in `phase6.test.js`. |
| 5 | Authorisation (`user` cannot upload `AFTER`, `stakeholder` `OTHER` only) + mandatory `AFTER` evidence for `PENDING_CONFIRMATION` closure | PASS | `evidenceService.js`, `workflowService.js`, verified in `phase6.test.js` & `phase4.test.js`. |
| 6 | `DELETE /evidence/:id` soft-deletes (hidden, retained), uploader within 10 min or moderator, writes `AuditLog` | PASS | `evidenceService.softDeleteEvidence`, verified in `phase6.test.js`. |
| 7 | Safe serving (`X-Content-Type-Options: nosniff`, content type, cache control, CSP; no open static `uploads` folder) | PASS | `evidenceController.js`, `evidenceRoutes.js`. |
| 8 | `UPLOAD_*` env validation, `.gitignore` upload dir, `VOLUME ["/app/uploads"]` in `Dockerfile` | PASS | `environment.js`, `.gitignore`, `backend/Dockerfile`. |

---

## 2. Before & After EXIF Dump (Real Output via `exifr`)

```text
BEFORE EXIF: {
  Make: 'CivicTestCam',
  Model: 'Model-X',
  Orientation: 'Horizontal (normal)',
  XResolution: 25.4,
  YResolution: 25.4,
  ResolutionUnit: 'inches',
  YCbCrPositioning: 1,
  ExifVersion: '2.1',
  ComponentsConfiguration: Uint8Array(4) [ 1, 2, 3, 0 ],
  FlashpixVersion: '1.0',
  ColorSpace: 65535,
  ExifImageWidth: 64,
  ExifImageHeight: 64,
  GPSLatitudeRef: 'N',
  GPSLatitude: [ 12, 58, 42 ],
  GPSLongitudeRef: 'E',
  GPSLongitude: [ 77, 38, 28 ],
  latitude: 12.978333333333333,
  longitude: 77.64111111111112
}
AFTER EXIF: undefined
```

---

## 3. Commands Run & Trimmed Real Output

```text
$ npm --prefix backend test
> civicpulse-backend@1.0.0 test
> jest --runInBand

PASS tests/phase6.test.js (12.758 s)
  Phase 6: Secure Evidence Upload, Metadata Stripping & Storage
    √ real JPEG uploads, EXIF/GPS is stripped from public copy, original is private, and soft delete hides while retaining files (3531 ms)
    √ rejects renamed .exe, PHP/HTML masquerading as .jpg, oversized files, and path traversal attempts (3474 ms)
    √ recycled photo across reports is flagged, citizens cannot upload AFTER evidence, and resolve without AFTER evidence is rejected (3568 ms)

PASS tests/phase5.test.js (4/4 passed)
PASS tests/phase4.test.js (4/4 passed)
PASS tests/phase3.test.js (8/8 passed)
PASS tests/phase2.test.js (5/5 passed)
PASS tests/reports.test.js (9/9 passed)
PASS tests/environment.test.js (2/2 passed)

Test Suites: 7 passed, 7 total
Tests:       35 passed, 35 total
```

---

## 4. Stubbed, Skipped, or Uncertain

- `CloudStorageStub` (`s3` / `cloudinary`) is a clearly marked stub throwing `"not configured"`; local filesystem storage (`LocalStorage`) is active and verified.

## 5. Differences from the Request

- `testTimeout` in `backend/package.json` Jest config was increased to `30000` ms to accommodate multiple sequential `bcryptjs` cost-12 hashes in integration tests.
