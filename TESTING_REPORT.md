# ApplyMate Testing Report

## Automated Test Suite (`tests/run-tests.mjs`)

Executed via `node --test tests/run-tests.mjs` (Node.js built-in test runner):

| Test Suite | Scope Covered | Status |
|---|---|---|
| Manifest V3 & Assets | `manifest.json` permissions, service worker, generated 16/48/128 PNG icons | Pass |
| MV3 CSP Compliance | Verified zero inline `<script>` tags in `popup.html` and `dashboard.html` | Pass |
| Storage & Migrations | Legacy v0→v1 migration, `chrome.storage.local` fallback, API key stripping on export, reset | Pass |
| Validation & Security | Email/URL/year validation, rejection of `cookies`/`passwords` in JSON imports | Pass |
| Profile Manager | Name derivation, completion %, preferred skills, custom fields, dot-path resolution | Pass |
| Field Matcher & Confidence | Varied labels (`Candidate Name`, `Mobile No.`, `GitHub Profile URL`, `Expected Salary`), negative guards (`Previous Salary`, `Password`), file upload detection | Pass |
| Dropdown Handler | Exact, normalised, and controlled semantic matching (`Bachelor of Engineering` → `B.E.`) | Pass |
| Application Tracker | Record creation, search, status filtering, stats computation | Pass |
| AI Module | Consent & HTTPS enforcement, verified-only prompts, local JD skill/resume matching | Pass |
| Value Normaliser | Abbreviation expansion and camelCase normalisation | Pass |

## Manual Test Forms (`tests/test-forms/`)

- `tests/test-forms/standard-application.html`: Standard multi-section HTML form with text, email, tel, url, select, radio, checkbox, file upload, search bar, and password field.
- `tests/test-forms/dynamic-multistep-form.html`: Multi-step form with conditional dynamically injected fields to verify `MutationObserver` detection.
