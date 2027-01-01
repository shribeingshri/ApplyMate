# ApplyMate 2.0 — Phase 8 Chrome Extension Integration Plan

## 1. Existing Extension Architecture Audit
- **Manifest V3 (`manifest.json`)**: Uses `storage`, `activeTab`, `scripting`, and `optional_host_permissions` (`https://*/*`, `http://*/*`). Service worker (`background/service-worker.js`) is an ES module.
- **Content Scripts (`content/`)**: Injected on demand via `chrome.scripting.executeScript` when the user opens the popup.
  - `form-detector.js` finds visible, non-ignored `input`, `textarea`, `select`, `radio` groups, and `contenteditable` fields (skipping passwords, CAPTCHAs, search bars).
  - `field-analyser.js` extracts `{ fieldUid, tagName, type, name, id, label, ariaLabel, placeholder, autocomplete, legend, sectionHeading, currentValue, options }`.
  - `form-filler.js` uses native property descriptors + React `_valueTracker` reset + bubbling events, never overwriting existing user values without explicit approval.
  - `dynamic-form-observer.js` uses a debounced `MutationObserver` to notify the background worker (`DYNAMIC_FIELDS_DETECTED`) when new fields appear.
- **Core (`core/`)**: Deterministic `field-matcher.js`, `confidence-engine.js` (`auto` ≥ 90%, `review` 70–89%, `manual` < 70%), `dropdown-handler.js`, `storage-manager.js`, `validation.js`, and `application-tracker.js`.
- **Popup & Dashboard (`popup/`, `dashboard/`)**: Popup scans the active tab, routes `MATCH_FIELDS` to background, shows stats & inline Review panel, and opens Dashboard sections (`settings.js`, etc.).

## 2. Backend Communication Flow
1. **Security Boundary**:
   - Only `background/` (and privileged extension pages `popup/` and `dashboard/` via background messages) can access `localBackendToken` stored in `chrome.storage.local`.
   - **Content scripts NEVER receive the backend token**, never read `chrome.storage.local`, and never call `http://127.0.0.1:8765` directly.
   - `manifest.json` adds `"host_permissions": ["http://127.0.0.1:8765/*"]` so the service worker can fetch the local FastAPI backend without requesting broad website host permissions.
2. **Flow**:
   - User opens Popup → Popup checks local backend status via `chrome.runtime.sendMessage({ type: 'BACKEND_HEALTH_CHECK' })` → Background calls `GET /health` and `GET /api/status` (with `X-ApplyMate-Token`).
   - Popup injects content scripts & sends `SCAN_PAGE` → Content script extracts form fields + job context (`jobTitle`, `company`, `jobDescription`) and returns them to Popup.
   - Popup sends `MATCH_FIELDS` to Background for deterministic local profile matching.
   - When user clicks **Ask Local AI** (or requests AI answers for unmatched/open-ended fields), Popup sends `BACKEND_AI_INTELLIGENCE` to Background → Background calls `POST /api/ai/application-intelligence` with `{ job_title, company, job_description, fields }` → returns structured `field_answers` with `answer`, `confidence`, `supporting_facts`, `uses_unverified_facts`, `verification_warnings`, and `missing_info`.
   - Popup merges AI suggestions into the **Review** panel. User edits, approves, or rejects each item.
   - Only after user clicks **Autofill** / **Fill Approved** does Popup send `FILL_FIELDS` to `content.js` to populate approved fields. Never clicks Submit/Apply/Next.

## 3. Files to Create / Modify
- `manifest.json`: Add `"host_permissions": ["http://127.0.0.1:8765/*"]`.
- `core/storage-manager.js`: Add `localBackendUrl` (`http://127.0.0.1:8765`), `localBackendToken` (`""`), and `useLocalBackend` (`true`) to `createDefaultPreferences()` (and strip `localBackendToken` in `buildExportPayload`).
- `ai/local-backend-client.js` (new): Clean ES module calling `/health`, `/api/status`, `/api/ai/application-intelligence`, and `/api/rag/search` with timeouts and structured error codes (`offline`, `unauthorized`, `timeout`, `error`).
- `background/message-handler.js`: Add `BACKEND_STATUS`, `BACKEND_AI_INTELLIGENCE`, and `BACKEND_RAG_SEARCH` handlers; validate message types and never leak tokens.
- `content/field-analyser.js` & `content/content.js`: Add `required` flag, `nearbyText` description extraction, and safe `extractJobContext(document)` (`jobTitle`, `company`, `jobDescription` from visible job-page headings/containers, ignoring unrelated nav/footer/passwords).
- `popup/popup.html`, `popup/popup.css`, `popup/popup.js`: Add compact Backend Connection Status pill (`Connected`, `Backend not running`, `Auth error`, `Processing...`), **Draft Unmatched with Local AI** button, and rich Review cards showing confidence, supporting KB facts, unverified warnings, and missing-info notices.
- `dashboard/sections/settings.js`: Add **Local AI Backend (127.0.0.1:8765)** configuration (URL, `X-ApplyMate-Token`, Test Connection button).
- `tests/run-tests.mjs`: Add comprehensive tests for local backend client (connected, offline, 401 auth error, timeout), message handler isolation, AI answer mapping, unsupported/unverified warnings, and job context extraction.

## 4. Security & Compatibility Considerations
- **Token Isolation**: `localBackendToken` is stored in `chrome.storage.local` (inaccessible to page JS) and stripped from JSON exports.
- **No Auto-Submit**: `form-filler.js` strictly populates form values; it never clicks `submit`, `button`, or navigation controls.
- **MV3 CSP & Timeouts**: All `fetch()` calls use `AbortController` timeouts so service worker calls fail gracefully if Ollama takes too long or the backend is stopped.
