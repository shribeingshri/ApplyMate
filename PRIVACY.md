# ApplyMate Privacy & Security Policy

ApplyMate is engineered with a **local-first, minimal-permission** architecture:

1. **Local Storage Only by Default**: All profile, education, experience, resume metadata, and application history records are stored locally in `chrome.storage.local`. ApplyMate has no backend database and does not collect browsing history.
2. **Minimal Permissions**: The extension requests only `storage`, `activeTab`, and `scripting`, operating on web pages only when invoked by the user.
3. **Sensitive Fields Excluded**: Password fields, CAPTCHA widgets (`reCAPTCHA`, `hCaptcha`, `Turnstile`), search bars, and authentication cookies are never read, stored, or filled.
4. **No Silent Submissions**: ApplyMate never clicks Submit or Next automatically, and never marks an application as submitted without explicit user confirmation.
5. **Optional AI Consent**: AI assistance is disabled by default (`allowAI: false`). Enabling it requires explicit user consent, an HTTPS endpoint, and user-supplied credentials. Only minimal relevant profile snippets are transmitted when the user triggers an AI action.
6. **Full Data Control**: Users can export their profile as JSON (with API keys stripped by default) or permanently delete all local data from **Settings & AI**.
