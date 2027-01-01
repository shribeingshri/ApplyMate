/**
 * ApplyMate 2.0 — AI & Knowledge Base Dashboard Section
 * Manages local FastAPI + Ollama status, PDF resume ingestion,
 * GitHub repository indexing, and SQLite fact verification.
 */

import {
  checkLocalBackendStatus,
  uploadResumeToBackend,
  listBackendDocuments,
  deleteBackendDocument,
  ingestGitHubToBackend,
  listGitHubReposFromBackend,
  listBackendFacts,
  createBackendFact,
  updateBackendFact,
  deleteBackendFact,
  bulkVerifyBackendFacts,
  reindexBackendRAG,
  exportBackendKB
} from '../../ai/local-backend-client.js';

function esc(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const CATEGORIES = ['personal', 'education', 'experience', 'project', 'skill', 'certification', 'achievement', 'other'];

export function renderAiKbSection(root, ctx) {
  let state = {
    loading: true,
    status: null,
    documents: [],
    repos: [],
    facts: [],
    lastConnectedAt: '',
    searchQuery: '',
    filterCategory: 'All',
    filterVerified: 'All',
    selectedFactIds: new Set(),
    busyMessage: ''
  };

  async function refreshAll() {
    state.loading = true;
    const prefs = ctx.data.preferences || {};
    const statusRes = await checkLocalBackendStatus(prefs);
    state.loading = false;
    state.status = statusRes;

    if (statusRes.ok) {
      state.lastConnectedAt = new Date().toLocaleTimeString();
      const [docsRes, reposRes, factsRes] = await Promise.all([
        listBackendDocuments('resume', prefs),
        listGitHubReposFromBackend('', prefs),
        listBackendFacts({}, prefs)
      ]);
      state.documents = docsRes.ok ? (docsRes.data.documents || []) : [];
      state.repos = reposRes.ok ? (reposRes.data.repos || []) : [];
      state.facts = factsRes.ok ? (factsRes.data.facts || []) : [];
    } else {
      state.documents = [];
      state.repos = [];
      state.facts = [];
    }
    draw();
  }

  function getFilteredFacts() {
    const q = state.searchQuery.trim().toLowerCase();
    return state.facts.filter((f) => {
      if (state.filterCategory !== 'All' && f.category !== state.filterCategory) return false;
      if (state.filterVerified === 'Verified' && !f.verified) return false;
      if (state.filterVerified === 'Unverified' && f.verified) return false;
      if (!q) return true;
      return `${f.title} ${f.content} ${f.source} ${f.category}`.toLowerCase().includes(q);
    });
  }

  function draw() {
    const st = state.status;
    const ok = Boolean(st?.ok);
    const kb = st?.statusData?.knowledge_base || { facts_total: 0, facts_verified: 0, facts_unverified: 0, documents_total: 0, chunks_total: 0, repos_total: 0 };
    const ollama = st?.statusData?.ollama || {};
    const models = st?.statusData?.models || {};
    const filteredFacts = getFilteredFacts();

    root.innerHTML = `
      <div class="stats-grid">
        <div class="card stat-card">
          <span class="muted">Local Backend</span>
          <strong class="stat-num" style="font-size:16px;margin-top:6px;">
            <span class="badge ${state.loading ? 'badge-neutral' : ok ? 'badge-success' : st?.state === 'auth_error' ? 'badge-warning' : 'badge-danger'}">
              ${state.loading ? 'Checking...' : ok ? 'Connected' : st?.state === 'auth_error' ? 'Auth Error' : 'Offline'}
            </span>
          </strong>
          <div class="muted" style="font-size:11px;margin-top:6px;">${state.lastConnectedAt ? `Last OK: ${esc(state.lastConnectedAt)}` : esc(st?.error || 'Connecting to 127.0.0.1:8765...')}</div>
        </div>
        <div class="card stat-card">
          <span class="muted">Ollama &amp; Models</span>
          <strong class="stat-num" style="font-size:15px;margin-top:6px;">
            ${ollama.running ? 'Ollama Ready' : 'Unavailable'}
          </strong>
          <div class="muted" style="font-size:11px;margin-top:6px;">${esc(models.primary_llm || 'qwen3:4b-instruct')} · ${esc(models.embedding || 'nomic-embed-text')}</div>
        </div>
        <div class="card stat-card">
          <span class="muted">KB Facts (Verified / Total)</span>
          <strong class="stat-num">${kb.facts_verified} / ${kb.facts_total}</strong>
          <div class="muted" style="font-size:11px;margin-top:4px;">${kb.chunks_total} RAG chunks indexed</div>
        </div>
        <div class="card stat-card">
          <span class="muted">Resumes &amp; GitHub Repos</span>
          <strong class="stat-num">${state.documents.length} / ${state.repos.length}</strong>
          <div class="muted" style="font-size:11px;margin-top:4px;">SQLite local persistence</div>
        </div>
      </div>

      <div class="card" style="margin-bottom:14px;background:var(--am-surface-alt);padding:10px 14px;">
        <span class="muted" style="font-size:12px;">
          <strong>Storage Separation:</strong> <em>Personal Information</em> (<code>chrome.storage.local</code>) powers fast offline deterministic autofill, while <em>AI &amp; Knowledge Base</em> (<code>SQLite</code>) powers local RAG and tailored answers. Neither store silently overwrites the other; conflicting facts are flagged during AI review.
        </span>
      </div>

      ${!ok && !state.loading ? `
        <div class="card" style="margin-bottom:14px;border-color:var(--am-warning);">
          <strong>Connect Local AI Backend</strong>
          <p class="muted" style="font-size:12px;margin:6px 0 10px;">
            Start FastAPI on <code>127.0.0.1:8765</code> and configure your <code>X-ApplyMate-Token</code> in Settings. Deterministic autofill continues working even when offline.
          </p>
          <div style="display:flex;gap:8px;">
            <button type="button" id="kb-open-settings" class="btn btn-primary btn-sm">Open Backend Settings</button>
            <button type="button" id="kb-refresh-btn" class="btn btn-secondary btn-sm">Retry Connection</button>
          </div>
        </div>
      ` : `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;align-items:center;">
          <button type="button" id="kb-refresh-btn" class="btn btn-secondary btn-sm">Refresh Status</button>
          <button type="button" id="kb-reindex-btn" class="btn btn-secondary btn-sm">Re-index Embeddings</button>
          <button type="button" id="kb-export-btn" class="btn btn-secondary btn-sm">Export SQLite KB</button>
          <span id="kb-busy" class="muted" style="font-size:12px;">${esc(state.busyMessage)}</span>
        </div>
      `}

      <div class="form-grid">
        <div class="card">
          <h3 style="margin-top:0;">Resume PDF Ingestion (SQLite)</h3>
          <p class="muted" style="font-size:12px;margin-top:0;">Upload a PDF resume to extract structured facts into SQLite for verification.</p>
          <form id="kb-resume-form" style="display:flex;flex-direction:column;gap:8px;">
            <input type="file" id="kb-resume-file" accept=".pdf,application/pdf" ${ok ? '' : 'disabled'} required />
            <button type="submit" class="btn btn-primary btn-sm" ${ok ? '' : 'disabled'}>Upload &amp; Extract Facts</button>
          </form>
          <div class="record-list" style="margin-top:12px;">
            ${state.documents.length === 0 ? '<div class="muted" style="font-size:12px;">No resumes ingested in SQLite yet.</div>' : ''}
            ${state.documents.map((d) => `
              <div class="record-card" style="padding:10px;">
                <div class="record-head">
                  <div>
                    <strong>${esc(d.name)}</strong>
                    <div class="muted" style="font-size:11px;">Uploaded: ${esc((d.created_at || '').slice(0, 10))} · ${d.metadata?.page_count || 1} page(s)</div>
                  </div>
                  <button type="button" class="btn btn-danger btn-sm" data-del-doc="${d.id}">Delete</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="card">
          <h3 style="margin-top:0;">GitHub Repository Intelligence</h3>
          <p class="muted" style="font-size:12px;margin-top:0;">Index public repositories, languages, and README summaries (never assumes unverified contributions).</p>
          <form id="kb-github-form" style="display:flex;gap:8px;">
            <input type="text" id="kb-github-user" placeholder="GitHub username (e.g. shribeingshri)" ${ok ? '' : 'disabled'} required />
            <button type="submit" class="btn btn-primary btn-sm" ${ok ? '' : 'disabled'}>Index Repos</button>
          </form>
          <div class="record-list" style="margin-top:12px;max-height:220px;overflow-y:auto;">
            ${state.repos.length === 0 ? '<div class="muted" style="font-size:12px;">No GitHub repositories indexed yet.</div>' : ''}
            ${state.repos.map((r) => `
              <div class="record-card" style="padding:10px;">
                <strong>${esc(r.full_name)}</strong> ${r.is_fork ? '<span class="badge badge-warning">Fork</span>' : ''}
                <div class="muted" style="font-size:11px;margin-top:2px;">${esc(r.language || 'Code')} · ★ ${r.stars}</div>
                <div style="font-size:12px;margin-top:4px;">${esc(r.readme_summary || r.description || '')}</div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>

      <form id="kb-add-fact-form" class="card" style="margin-top:14px;">
        <h3 style="margin-top:0;">Add Verified Fact to SQLite Knowledge Base</h3>
        <div class="form-grid-3">
          <div class="field-group">
            <label>Category</label>
            <select name="category">
              ${CATEGORIES.map((c) => `<option value="${c}">${c}</option>`).join('')}
            </select>
          </div>
          <div class="field-group"><label>Title *</label><input type="text" name="title" placeholder="e.g., B.Tech Computer Science" required ${ok ? '' : 'disabled'} /></div>
          <div class="field-group"><label>Content / Evidence *</label><input type="text" name="content" placeholder="e.g., DTU, Graduating 2027, CGPA 8.9" required ${ok ? '' : 'disabled'} /></div>
        </div>
        <div class="section-actions">
          <button type="submit" class="btn btn-primary btn-sm" ${ok ? '' : 'disabled'}>Save Verified Fact</button>
        </div>
      </form>

      <div class="card" style="margin-top:14px;">
        <div class="row-between" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <h3 style="margin:0;">Knowledge Base Verification (${filteredFacts.length})</h3>
          <button type="button" id="kb-bulk-verify-btn" class="btn btn-primary btn-sm" ${state.selectedFactIds.size > 0 && ok ? '' : 'disabled'}>
            Verify Selected (${state.selectedFactIds.size})
          </button>
        </div>
        <div class="form-grid-3" style="margin-top:10px;">
          <input type="text" id="kb-search" value="${esc(state.searchQuery)}" placeholder="Search facts, sources..." />
          <select id="kb-filter-cat">
            <option value="All">All Categories</option>
            ${CATEGORIES.map((c) => `<option value="${c}" ${state.filterCategory === c ? 'selected' : ''}>${c}</option>`).join('')}
          </select>
          <select id="kb-filter-ver">
            <option value="All" ${state.filterVerified === 'All' ? 'selected' : ''}>All Statuses</option>
            <option value="Verified" ${state.filterVerified === 'Verified' ? 'selected' : ''}>Verified Only</option>
            <option value="Unverified" ${state.filterVerified === 'Unverified' ? 'selected' : ''}>Unverified Only</option>
          </select>
        </div>

        <div class="record-list" style="margin-top:12px;">
          ${filteredFacts.length === 0 ? '<div class="muted" style="font-size:12px;">No matching facts in knowledge base.</div>' : ''}
          ${filteredFacts.map((f) => `
            <div class="record-card" data-fact-id="${f.id}">
              <div class="record-head">
                <div style="flex:1;">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <input type="checkbox" class="kb-fact-cb" data-id="${f.id}" ${state.selectedFactIds.has(f.id) ? 'checked' : ''} style="width:auto;" />
                    <span class="badge badge-neutral">${esc(f.category)}</span>
                    <span class="badge ${f.verified ? 'badge-success' : 'badge-warning'}">${f.verified ? 'Verified' : 'Unverified'}</span>
                    <span class="muted" style="font-size:11px;">Source: ${esc(f.source)} · Conf: ${Math.round((f.confidence || 0) * 100)}% · ${esc((f.created_at || '').slice(0, 10))}</span>
                  </div>
                  <input type="text" class="kb-edit-title" value="${esc(f.title)}" style="margin-top:6px;font-weight:600;" />
                  <textarea class="kb-edit-content" rows="2" style="margin-top:6px;">${esc(f.content)}</textarea>
                </div>
                <div style="display:flex;flex-direction:column;gap:6px;">
                  ${!f.verified ? `<button type="button" class="btn btn-primary btn-sm" data-verify="${f.id}">Verify</button>` : ''}
                  <button type="button" class="btn btn-secondary btn-sm" data-save="${f.id}">Save Edit</button>
                  <button type="button" class="btn btn-danger btn-sm" data-del="${f.id}">Reject</button>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    root.querySelector('#kb-open-settings')?.addEventListener('click', () => ctx.navigate('settings'));
    root.querySelector('#kb-refresh-btn')?.addEventListener('click', refreshAll);

    root.querySelector('#kb-reindex-btn')?.addEventListener('click', async () => {
      state.busyMessage = 'Re-indexing embeddings...';
      draw();
      const res = await reindexBackendRAG(ctx.data.preferences);
      state.busyMessage = res.ok ? `Indexed ${res.data.indexed} pending fact(s).` : (res.error || 'Reindex failed.');
      await refreshAll();
    });

    root.querySelector('#kb-export-btn')?.addEventListener('click', async () => {
      const res = await exportBackendKB(ctx.data.preferences);
      if (!res.ok) return;
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `applymate-sqlite-kb-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    root.querySelector('#kb-resume-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = root.querySelector('#kb-resume-file')?.files?.[0];
      if (!file) return;
      state.busyMessage = `Extracting facts from ${file.name} with local AI...`;
      draw();
      const res = await uploadResumeToBackend(file, ctx.data.preferences);
      state.busyMessage = res.ok ? `Extracted ${res.data.facts_created} facts from ${file.name}.` : (res.error || 'Upload failed.');
      await refreshAll();
    });

    root.querySelectorAll('[data-del-doc]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!window.confirm('Delete this resume and its extracted facts & embeddings from SQLite?')) return;
        const res = await deleteBackendDocument(btn.dataset.delDoc, true, ctx.data.preferences);
        state.busyMessage = res.ok ? `Deleted resume and ${res.data.deleted_facts} fact(s).` : (res.error || 'Delete failed.');
        await refreshAll();
      });
    });

    root.querySelector('#kb-github-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = root.querySelector('#kb-github-user').value.trim();
      if (!username) return;
      state.busyMessage = `Indexing GitHub repos for ${username}...`;
      draw();
      const res = await ingestGitHubToBackend(username, 8, ctx.data.preferences);
      state.busyMessage = res.ok ? `Indexed ${res.data.repos_indexed} repos (${res.data.facts_created} facts).` : (res.error || 'GitHub ingest failed.');
      await refreshAll();
    });

    root.querySelector('#kb-add-fact-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const res = await createBackendFact(
        {
          category: fd.get('category')?.toString() || 'other',
          title: fd.get('title')?.toString().trim() || '',
          content: fd.get('content')?.toString().trim() || '',
          source: 'manual',
          verified: true,
          confidence: 1.0
        },
        ctx.data.preferences
      );
      state.busyMessage = res.ok ? 'Verified fact saved to SQLite.' : (res.error || 'Failed to save fact.');
      await refreshAll();
    });

    root.querySelector('#kb-search')?.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      draw();
      const el = root.querySelector('#kb-search');
      el.focus();
      el.setSelectionRange(state.searchQuery.length, state.searchQuery.length);
    });
    root.querySelector('#kb-filter-cat')?.addEventListener('change', (e) => { state.filterCategory = e.target.value; draw(); });
    root.querySelector('#kb-filter-ver')?.addEventListener('change', (e) => { state.filterVerified = e.target.value; draw(); });

    root.querySelectorAll('.kb-fact-cb').forEach((cb) => {
      cb.addEventListener('change', () => {
        if (cb.checked) state.selectedFactIds.add(cb.dataset.id);
        else state.selectedFactIds.delete(cb.dataset.id);
        draw();
      });
    });

    root.querySelector('#kb-bulk-verify-btn')?.addEventListener('click', async () => {
      const ids = Array.from(state.selectedFactIds);
      if (ids.length === 0) return;
      const res = await bulkVerifyBackendFacts(ids, ctx.data.preferences);
      state.busyMessage = res.ok ? `Verified ${res.data.verified_count} fact(s).` : (res.error || 'Bulk verify failed.');
      state.selectedFactIds.clear();
      await refreshAll();
    });

    root.querySelectorAll('[data-verify]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await updateBackendFact(btn.dataset.verify, { verified: true }, ctx.data.preferences);
        state.busyMessage = res.ok ? 'Fact verified.' : (res.error || 'Verification failed.');
        await refreshAll();
      });
    });

    root.querySelectorAll('[data-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const card = btn.closest('.record-card');
        const title = card.querySelector('.kb-edit-title').value.trim();
        const content = card.querySelector('.kb-edit-content').value.trim();
        const res = await updateBackendFact(btn.dataset.save, { title, content }, ctx.data.preferences);
        state.busyMessage = res.ok ? 'Fact updated.' : (res.error || 'Update failed.');
        await refreshAll();
      });
    });

    root.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await deleteBackendFact(btn.dataset.del, ctx.data.preferences);
        state.busyMessage = res.ok ? 'Fact rejected and deleted.' : (res.error || 'Delete failed.');
        state.selectedFactIds.delete(btn.dataset.del);
        await refreshAll();
      });
    });
  }

  draw();
  refreshAll();
}
