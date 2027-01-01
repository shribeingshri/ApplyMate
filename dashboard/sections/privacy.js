export function renderPrivacySection(root) {
  root.innerHTML = `
    <div class="card">
      <h3 style="margin-top:0;">Privacy &amp; Security Architecture</h3>
      <ul>
        <li><strong>Local-First Storage:</strong> All profile, education, experience, resume metadata, and application history data is stored locally in <code>chrome.storage.local</code>.</li>
        <li><strong>Minimal Permissions:</strong> ApplyMate uses only <code>storage</code>, <code>activeTab</code>, and <code>scripting</code>. It does not collect browsing history or run background trackers.</li>
        <li><strong>Never Reads Passwords or CAPTCHAs:</strong> Password fields, CAPTCHA challenges, and authentication cookies are strictly ignored.</li>
        <li><strong>No Silent Submissions:</strong> ApplyMate never submits applications or clicks Next/Submit without your explicit action.</li>
        <li><strong>Optional AI Consent:</strong> AI features are disabled by default. When enabled by you, only minimal relevant profile snippets are sent over HTTPS to your chosen endpoint.</li>
        <li><strong>Full Data Control:</strong> You can export your profile as JSON or permanently delete all local data anytime in Settings.</li>
      </ul>
    </div>
  `;
}
