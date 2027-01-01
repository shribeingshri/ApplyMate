import { generateId } from '../../core/storage-manager.js';

function esc(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function renderCertificationsSection(root, ctx) {
  const certs = ctx.data.profile.certifications;
  const achievements = ctx.data.profile.achievements;

  root.innerHTML = `
    <div class="form-grid">
      <form id="cert-form" class="card">
        <h3 style="margin-top:0;">Add Certification</h3>
        <div class="field-group"><label>Certification Name *</label><input type="text" name="name" required /></div>
        <div class="field-group" style="margin-top:8px;"><label>Issuing Organisation</label><input type="text" name="issuer" /></div>
        <div class="form-grid" style="margin-top:8px;">
          <div class="field-group"><label>Issue Date</label><input type="date" name="issueDate" /></div>
          <div class="field-group"><label>Expiration Date</label><input type="date" name="expirationDate" /></div>
        </div>
        <div class="field-group" style="margin-top:8px;"><label>Credential ID</label><input type="text" name="credentialId" /></div>
        <div class="field-group" style="margin-top:8px;"><label>Credential URL</label><input type="url" name="credentialUrl" /></div>
        <div class="section-actions"><button type="submit" class="btn btn-primary">Add Certification</button></div>
      </form>

      <form id="ach-form" class="card">
        <h3 style="margin-top:0;">Add Achievement</h3>
        <div class="field-group"><label>Achievement Title *</label><input type="text" name="title" required /></div>
        <div class="field-group" style="margin-top:8px;"><label>Organisation</label><input type="text" name="organisation" /></div>
        <div class="field-group" style="margin-top:8px;"><label>Date</label><input type="date" name="date" /></div>
        <div class="field-group" style="margin-top:8px;"><label>Supporting URL</label><input type="url" name="url" /></div>
        <div class="field-group" style="margin-top:8px;"><label>Description</label><textarea name="description" rows="2"></textarea></div>
        <div class="section-actions"><button type="submit" class="btn btn-primary">Add Achievement</button></div>
      </form>
    </div>

    <div class="form-grid" style="margin-top:16px;">
      <div class="card">
        <h3 style="margin-top:0;">Certifications (${certs.length})</h3>
        <div class="record-list">
          ${certs.length === 0 ? '<span class="muted">No certifications added.</span>' : ''}
          ${certs.map((c) => `
            <div class="record-card">
              <div class="record-head">
                <div><strong>${esc(c.name)}</strong><div class="muted" style="font-size:12px;">${esc([c.issuer, c.issueDate].filter(Boolean).join(' · '))}</div></div>
                <button class="btn btn-danger btn-sm" data-del-cert="${c.id}">Delete</button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="card">
        <h3 style="margin-top:0;">Achievements (${achievements.length})</h3>
        <div class="record-list">
          ${achievements.length === 0 ? '<span class="muted">No achievements added.</span>' : ''}
          ${achievements.map((a) => `
            <div class="record-card">
              <div class="record-head">
                <div><strong>${esc(a.title)}</strong><div class="muted" style="font-size:12px;">${esc([a.organisation, a.date].filter(Boolean).join(' · '))}</div></div>
                <button class="btn btn-danger btn-sm" data-del-ach="${a.id}">Delete</button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;

  root.querySelector('#cert-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    certs.unshift({
      id: generateId('cert'),
      name: fd.get('name')?.toString().trim() || '',
      issuer: fd.get('issuer')?.toString().trim() || '',
      issueDate: fd.get('issueDate')?.toString() || '',
      expirationDate: fd.get('expirationDate')?.toString() || '',
      credentialId: fd.get('credentialId')?.toString().trim() || '',
      credentialUrl: fd.get('credentialUrl')?.toString().trim() || ''
    });
    await ctx.save('Certification added');
    ctx.rerender();
  });

  root.querySelector('#ach-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    achievements.unshift({
      id: generateId('ach'),
      title: fd.get('title')?.toString().trim() || '',
      organisation: fd.get('organisation')?.toString().trim() || '',
      date: fd.get('date')?.toString() || '',
      url: fd.get('url')?.toString().trim() || '',
      description: fd.get('description')?.toString().trim() || ''
    });
    await ctx.save('Achievement added');
    ctx.rerender();
  });

  root.querySelectorAll('[data-del-cert]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      ctx.data.profile.certifications = certs.filter((c) => c.id !== btn.dataset.delCert);
      await ctx.save('Certification removed');
      ctx.rerender();
    });
  });

  root.querySelectorAll('[data-del-ach]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      ctx.data.profile.achievements = achievements.filter((a) => a.id !== btn.dataset.delAch);
      await ctx.save('Achievement removed');
      ctx.rerender();
    });
  });
}
