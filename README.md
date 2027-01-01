# ApplyMate

**Smart Job & Internship Application Assistant (Chrome Manifest V3)**

ApplyMate lets you save your personal, educational, professional, project, skill, certification, and resume information once in local browser storage, then intelligently detect, match, review, and autofill application forms across job and internship portals.

---

## Key Features

- **Local-First Profile Manager**: Personal info, multiple education records, experience, categorised skills, projects, certifications, achievements, preferences, and custom fields.
- **Intelligent Form Detection & Confidence Scoring**:
  - **90–100%**: Auto-fill ready
  - **70–89%**: Suggested for your review
  - **Below 70%**: Left untouched for manual input
- **Framework-Compatible Autofill**: Uses native property descriptors and React `_valueTracker` resets with bubbling `input`/`change` events, plus `MutationObserver` support for dynamic and multi-step forms.
- **Semantic Dropdown & Radio Matching**: Recognises equivalents (e.g. `Bachelor of Engineering` ↔ `B.E.`, `India` ↔ `IN`).
- **Resume Manager**: Organise multiple domain-specific resumes with default selection and clear user-assisted file attachment guidance.
- **Optional AI Integration (Disabled by Default)**: Explicit consent + HTTPS endpoint required; never fabricates experience or credentials.
- **Application Tracker**: Searchable, status-tracked application history with follow-up dates and notes.

---

## Installation (Unpacked in Chrome)

1. Clone or download this repository (`ApplyMate`).
2. Open Chrome and navigate to `chrome://extensions/`.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `ApplyMate` folder.
5. Click the **ApplyMate** icon in the toolbar to open the popup or launch the **Profile Manager** dashboard.

---

## Project Structure

- `manifest.json` — Chrome Manifest V3 configuration (`storage`, `activeTab`, `scripting`)
- `background/` — Stateless service worker & message router
- `content/` — DOM utilities, form detector, field analyser, framework-safe form filler, dynamic observer
- `core/` — Storage manager (versioned + migrations), profile manager, value normaliser, field matcher, confidence engine, dropdown handler, validation, application tracker
- `ai/` — Optional, consent-gated LLM prompt builder, HTTPS service, and local/AI JD analyser
- `popup/` — Extension popup with scan stats, inline review, and quick actions
- `dashboard/` — Full-page workspace with 11 sections including light/dark theme and JSON export/import
- `tests/` — Automated Node.js test suite and sample HTML test forms

---

## Running Tests

```bash
node --test tests/run-tests.mjs
```

See [PRIVACY.md](PRIVACY.md) for privacy details and [TESTING_REPORT.md](TESTING_REPORT.md) for verification results.
