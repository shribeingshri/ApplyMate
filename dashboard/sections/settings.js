import { buildExportPayload, resetAllData, migrateData } from '../../core/storage-manager.js';
import { validateImportPayload } from '../../core/validation.js';
import { analyseJobDescription } from '../../ai/answer-generator.js';
import { checkLocalBackendStatus } from '../../ai/local-backend-client.js';

function esc(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function renderSettingsSection(root, ctx) {
  const prefs = ctx.data.preferences;

  root.innerHTML = `
    <form id="settings-form" class="card">
      <h3 style="margin-top:0;">Autofill &amp; Appearance</h3>
      <div class="form-grid">
        <div class="field-group">
          <label>Theme</label>
          <select name="theme">
            <option value="system" ${prefs.theme === 'system' ? 'selected' : ''}>System Default</option>
            <option value="light" ${prefs.theme === 'light' ? 'selected' : ''}>Light</option>
            <option value="dark" ${prefs.theme === 'dark' ? 'selected' : ''}>Dark</option>
          </select>
        </div>
        <div class="field-group">
          <label>Auto-Fill Confidence Threshold (%)</label>
          <input type="number" name="autoFillThreshold" min="70" max="100" value="${prefs.autoFillThreshold ?? 90}" />
        </div>
        <div class="field-group">
          <label>Review Suggestion Threshold (%)</label>
          <input type="number" name="suggestThreshold" min="40" max="89" value="${prefs.suggestThreshold ?? 70}" />
        </div>
      </div>

      <h3 style="margin-top:20px;">Local AI Backend (127.0.0.1:8765)</h3>
      <p class="muted" style="font-size:12px;margin-top:0;">
        Connect ApplyMate to your local FastAPI + Ollama backend. Your auth token is stored in <code>backend/.applymate_token</code> and never exposed to web pages.
      </p>
      <div class="form-grid">
        <div class="field-group"><label>Local Backend URL</label><input type="url" name="localBackendUrl" value="${esc(prefs.localBackendUrl || 'http://127.0.0.1:8765')}" /></div>
        <div class="field-group"><label>Local Auth Token (X-ApplyMate-Token)</label><input type="password" name="localBackendToken" value="${esc(prefs.localBackendToken || '')}" placeholder="Paste token from backend/.applymate_token" /></div>
      </div>
      <div style="display:flex;align-items:center;gap:10px;margin-top:10px;">
        <button type="button" id="test-backend-btn" class="btn btn-secondary btn-sm">Test Local Backend</button>
        <span id="backend-test-status" class="muted" style="font-size:12px;"></span>
      </div>

      <h3 style="margin-top:20px;">Optional AI Integration (Disabled by Default)</h3>
      <p class="muted" style="font-size:12px;margin-top:0;">
        When enabled, ApplyMate sends only relevant profile snippets (never passwords or cookies) over HTTPS to your configured LLM endpoint to draft open-ended answers or analyse job descriptions.
      </p>
      <div class="form-grid">
        <div class="field-group full">
          <label style="display:flex;align-items:center;gap:8px;">
            <input type="checkbox" name="allowAI" ${prefs.allowAI ? 'checked' : ''} style="width:auto;" /> Enable Optional AI Assistance
          </label>
        </div>
        <div class="field-group full">
          <label style="display:flex;align-items:center;gap:8px;">
            <input type="checkbox" name="aiConsentGiven" ${prefs.aiConsentGiven ? 'checked' : ''} style="width:auto;" /> I consent to sending minimal profile context to my configured HTTPS AI endpoint when I request AI drafting.
          </label>
        </div>
        <div class="field-group"><label>HTTPS API Endpoint</label><input type="url" name="aiEndpoint" value="${esc(prefs.aiEndpoint)}" placeholder="https://api.openai.com/v1/chat/completions" /></div>
        <div class="field-group"><label>Model Name</label><input type="text" name="aiModel" value="${esc(prefs.aiModel)}" placeholder="gpt-4o-mini" /></div>
        <div class="field-group full"><label>API Key (stored locally only)</label><input type="password" name="aiApiKey" value="${esc(prefs.aiApiKey)}" placeholder="sk-..." /></div>
      </div>

      <div class="section-actions">
        <button type="submit" class="btn btn-primary">Save Settings</button>
      </div>
    </form>

    <div class="card" style="margin-top:14px;">
      <h3 style="margin-top:0;">Job Description Analyser</h3>
      <p class="muted" style="font-size:12px;margin-top:0;">Paste a job description to match your saved skills, projects, and recommended resume (works locally even without AI).</p>
      <textarea id="jd-input" rows="4" placeholder="Paste job description here..."></textarea>
      <div class="section-actions" style="justify-content:flex-start;">
        <button type="button" id="analyse-jd-btn" class="btn btn-secondary">Analyse Job Description</button>
      </div>
      <div id="jd-result" class="muted" style="margin-top:10px;font-size:13px;"></div>
    </div>

    <div class="card" style="margin-top:14px;">
      <h3 style="margin-top:0;">Data Export, Import &amp; Deletion</h3>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
        <button type="button" id="export-btn" class="btn btn-secondary">Export Profile JSON</button>
        <label class="btn btn-secondary" style="cursor:pointer;">
          Import Profile JSON
          <input type="file" id="import-file" accept=".json,application/json" style="display:none;" />
        </label>
        <button type="button" id="reset-all-btn" class="btn btn-danger">Delete All Local Data</button>
      </div>
      <p id="import-status" class="muted" style="font-size:12px;margin-top:8px;"></p>
    </div>
  `;

  root.querySelector('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    ctx.data.preferences = {
      ...ctx.data.preferences,
      theme: fd.get('theme')?.toString() || 'system',
      localBackendUrl: fd.get('localBackendUrl')?.toString().trim() || 'http://127.0.0.1:8765',
      localBackendToken: fd.get('localBackendToken')?.toString().trim() || '',
      autoFillThreshold: Number(fd.get('autoFillThreshold') || 90),
      suggestThreshold: Number(fd.get('suggestThreshold') || 70),
      allowAI: fd.get('allowAI') === 'on',
      aiConsentGiven: fd.get('aiConsentGiven') === 'on',
      aiEndpoint: fd.get('aiEndpoint')?.toString().trim() || '',
      aiModel: fd.get('aiModel')?.toString().trim() || 'gpt-4o-mini',
      aiApiKey: fd.get('aiApiKey')?.toString().trim() || ''
    };
    await ctx.save('Settings saved');
  });

  root.querySelector('#test-backend-btn').addEventListener('click', async () => {
    const out = root.querySelector('#backend-test-status');
    const urlInput = root.querySelector('[name="localBackendUrl"]').value.trim();
    const tokenInput = root.querySelector('[name="localBackendToken"]').value.trim();
    out.textContent = 'Checking...';
    const res = await checkLocalBackendStatus({ localBackendUrl: urlInput, localBackendToken: tokenInput });
    if (res.ok) {
      const kb = res.statusData?.knowledge_base;
      out.textContent = `Connected · ${res.statusData?.models?.primary_llm || 'LLM'} ready · ${kb?.facts_total ?? 0} facts (${kb?.facts_verified ?? 0} verified)`;
    } else {
      out.textContent = res.error || 'Connection failed.';
    }
  });

  root.querySelector('#analyse-jd-btn').addEventListener('click', async () => {
    const jd = root.querySelector('#jd-input').value.trim();
    const out = root.querySelector('#jd-result');
    if (!jd) {
      out.textContent = 'Paste a job description first.';
      return;
    }
    out.textContent = 'Analysing...';
    try {
      const res = await analyseJobDescription({
        jobDescription: jd,
        profile: ctx.data.profile,
        resumes: ctx.data.resumes,
        preferences: ctx.data.preferences
      });
      out.innerHTML = `
        <strong>Mode:</strong> ${esc(res.mode || 'local')}<br/>
        <strong>Recommended Resume:</strong> ${esc(res.recommendedResumeName || 'None')}<br/>
        <strong>Matching Skills:</strong> ${esc((res.matchingSkills || []).join(', ') || 'None')}<br/>
        <strong>Matching Projects:</strong> ${esc((res.matchingProjects || []).join(', ') || 'None')}<br/>
        <strong>Summary:</strong> ${esc(res.summary || '')}
      `;
    } catch (err) {
      out.textContent = `Analysis error: ${err.message}`;
    }
  });

  root.querySelector('#export-btn').addEventListener('click', () => {
    const payload = buildExportPayload(ctx.data, { includeApiKey: false });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `applymate-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  root.querySelector('#import-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    const status = root.querySelector('#import-status');
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const check = validateImportPayload(parsed);
      if (!check.valid) {
        status.textContent = check.error;
        return;
      }
      ctx.data = migrateData(check.data);
      await ctx.save('Profile imported');
      ctx.rerender();
    } catch (err) {
      status.textContent = `Failed to import JSON: ${err.message}`;
    }
  });

  root.querySelector('#reset-all-btn').addEventListener('click', async () => {
    if (!window.confirm('Delete ALL locally stored ApplyMate profile, resume, and tracker data? This cannot be undone.')) {
      return;
    }
    ctx.data = await resetAllData();
    await ctx.save('All data deleted');
    ctx.rerender();
  });
}
