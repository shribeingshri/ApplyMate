import {
  APPLICATION_STATUSES,
  createApplicationRecord,
  filterApplications,
  computeTrackerStats
} from '../../core/application-tracker.js';

function esc(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function renderTrackerSection(root, ctx) {
  let query = '';
  let statusFilter = 'All';

  function draw() {
    const apps = ctx.data.applications;
    const stats = computeTrackerStats(apps);
    const filtered = filterApplications(apps, { query, status: statusFilter });

    root.innerHTML = `
      <div class="stats-grid">
        <div class="card stat-card"><span class="muted">Total</span><strong class="stat-num">${stats.total}</strong></div>
        <div class="card stat-card"><span class="muted">Active</span><strong class="stat-num">${stats.active}</strong></div>
        <div class="card stat-card"><span class="muted">Interviews</span><strong class="stat-num">${stats.counts.Interview || 0}</strong></div>
        <div class="card stat-card"><span class="muted">Offers</span><strong class="stat-num">${stats.offers}</strong></div>
      </div>

      <form id="tracker-form" class="card">
        <h3 style="margin-top:0;">Record Application</h3>
        <div class="form-grid-3">
          <div class="field-group"><label>Company *</label><input type="text" name="company" required /></div>
          <div class="field-group"><label>Job Title *</label><input type="text" name="jobTitle" required /></div>
          <div class="field-group">
            <label>Status</label>
            <select name="status">
              ${APPLICATION_STATUSES.map((s) => `<option value="${s}" ${s === 'Applied' ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div class="field-group"><label>Application URL</label><input type="url" name="jobUrl" /></div>
          <div class="field-group"><label>Applied Date</label><input type="date" name="appliedDate" value="${new Date().toISOString().slice(0, 10)}" /></div>
          <div class="field-group"><label>Follow-up Date</label><input type="date" name="followUpDate" /></div>
          <div class="field-group">
            <label>Resume Used</label>
            <select name="resumeName">
              <option value="">— None —</option>
              ${ctx.data.resumes.map((r) => `<option value="${esc(r.name)}">${esc(r.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field-group" style="grid-column: span 2;"><label>Notes</label><input type="text" name="notes" /></div>
        </div>
        <div class="section-actions"><button type="submit" class="btn btn-primary">Save Application</button></div>
      </form>

      <div class="card" style="margin-top:14px;">
        <div class="form-grid">
          <div class="field-group"><label>Search</label><input type="text" id="tracker-search" value="${esc(query)}" placeholder="Search company, role, notes..." /></div>
          <div class="field-group">
            <label>Filter by Status</label>
            <select id="tracker-filter">
              <option value="All">All Statuses</option>
              ${APPLICATION_STATUSES.map((s) => `<option value="${s}" ${statusFilter === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="record-list" id="tracker-list">
          ${filtered.length === 0 ? '<div class="muted">No matching applications.</div>' : ''}
          ${filtered.map((app) => `
            <div class="record-card">
              <div class="record-head">
                <div>
                  <strong>${esc(app.jobTitle)}</strong> — ${esc(app.company)}
                  <div class="muted" style="font-size:12px;">${esc([app.appliedDate, app.resumeName ? `Resume: ${app.resumeName}` : '', app.followUpDate ? `Follow-up: ${app.followUpDate}` : ''].filter(Boolean).join(' · '))}</div>
                  ${app.notes ? `<div class="muted" style="font-size:12px;margin-top:4px;">${esc(app.notes)}</div>` : ''}
                </div>
                <div style="display:flex;gap:6px;align-items:center;">
                  <select data-status-id="${app.id}" style="width:auto;">
                    ${APPLICATION_STATUSES.map((s) => `<option value="${s}" ${app.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                  </select>
                  <button class="btn btn-danger btn-sm" data-del="${app.id}">Delete</button>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    root.querySelector('#tracker-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const record = createApplicationRecord({
        company: fd.get('company')?.toString(),
        jobTitle: fd.get('jobTitle')?.toString(),
        status: fd.get('status')?.toString(),
        jobUrl: fd.get('jobUrl')?.toString(),
        appliedDate: fd.get('appliedDate')?.toString(),
        followUpDate: fd.get('followUpDate')?.toString(),
        resumeName: fd.get('resumeName')?.toString(),
        notes: fd.get('notes')?.toString()
      });
      ctx.data.applications.unshift(record);
      await ctx.save('Application recorded');
      draw();
    });

    root.querySelector('#tracker-search').addEventListener('input', (e) => {
      query = e.target.value;
      draw();
      const inp = root.querySelector('#tracker-search');
      inp.focus();
      inp.setSelectionRange(query.length, query.length);
    });

    root.querySelector('#tracker-filter').addEventListener('change', (e) => {
      statusFilter = e.target.value;
      draw();
    });

    root.querySelectorAll('[data-status-id]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const target = ctx.data.applications.find((a) => a.id === sel.dataset.statusId);
        if (target) {
          target.status = sel.value;
          target.updatedAt = new Date().toISOString();
          await ctx.save('Status updated');
          draw();
        }
      });
    });

    root.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        ctx.data.applications = ctx.data.applications.filter((a) => a.id !== btn.dataset.del);
        await ctx.save('Application removed');
        draw();
      });
    });
  }

  draw();
}
