import { generateId } from '../../core/storage-manager.js';

function esc(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function formatBytes(bytes = 0) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function renderResumesSection(root, ctx) {
  const resumes = ctx.data.resumes;

  root.innerHTML = `
    <div class="card" style="margin-bottom:14px;background:var(--am-primary-soft);border-color:transparent;">
      <strong>Chrome File Attachment Behaviour</strong>
      <p class="muted" style="margin:6px 0 0;font-size:12px;">
        For browser security, Chrome does not allow extensions to silently assign local file paths to &lt;input type="file"&gt; elements.
        ApplyMate lets you organise multiple domain-specific resumes here, recommends the right one on each application, and highlights the upload field for your one-click attachment.
      </p>
    </div>

    <form id="resume-form" class="card">
      <h3 style="margin-top:0;">Add / Upload Resume</h3>
      <div class="form-grid">
        <div class="field-group"><label>Resume Title *</label><input type="text" name="name" placeholder="e.g., Software Development" required /></div>
        <div class="field-group">
          <label>Career Domain</label>
          <select name="domain">
            <option value="Software Development">Software Development</option>
            <option value="AI / ML">AI / ML</option>
            <option value="Data Analytics">Data Analytics</option>
            <option value="General Internship">General Internship</option>
            <option value="Product / Design">Product / Design</option>
            <option value="Other">Other</option>
          </select>
        </div>
        <div class="field-group full">
          <label>Resume File (PDF, DOC, DOCX — max 1.5 MB stored locally)</label>
          <input type="file" name="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required />
        </div>
        <div class="field-group full"><label>Notes</label><input type="text" name="notes" placeholder="e.g., Tailored for backend & full-stack roles" /></div>
      </div>
      <div class="section-actions">
        <button type="submit" class="btn btn-primary">Save Resume</button>
      </div>
    </form>

    <div class="record-list">
      ${resumes.length === 0 ? '<div class="card muted">No resumes saved yet.</div>' : ''}
      ${resumes.map((r) => `
        <div class="record-card">
          <div class="record-head">
            <div>
              <strong>${esc(r.name)}</strong>
              ${r.isDefault ? '<span class="badge badge-primary" style="margin-left:6px;">Default</span>' : ''}
              <div class="muted" style="font-size:12px;margin-top:2px;">
                ${esc([r.domain, r.fileName, formatBytes(r.fileSize)].filter(Boolean).join(' · '))}
              </div>
              ${r.notes ? `<div class="muted" style="font-size:12px;margin-top:4px;">${esc(r.notes)}</div>` : ''}
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${r.dataUrl ? `<a class="btn btn-secondary btn-sm" href="${r.dataUrl}" download="${esc(r.fileName || 'resume.pdf')}">Download</a>` : ''}
              ${!r.isDefault ? `<button class="btn btn-secondary btn-sm" data-default="${r.id}">Set Default</button>` : ''}
              <button class="btn btn-danger btn-sm" data-del="${r.id}">Delete</button>
            </div>
          </div>
        </div>
      `).join('')}
    </div>
  `;

  root.querySelector('#resume-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const file = fd.get('file');
    if (!file || !(file instanceof File) || !file.name) return;

    let dataUrl = '';
    if (file.size <= 1.5 * 1024 * 1024) {
      dataUrl = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
    }

    const isFirst = resumes.length === 0;
    const record = {
      id: generateId('res'),
      name: fd.get('name')?.toString().trim() || file.name,
      domain: fd.get('domain')?.toString() || 'General Internship',
      fileName: file.name,
      fileType: file.type || 'application/pdf',
      fileSize: file.size,
      isDefault: isFirst,
      uploadedAt: new Date().toISOString(),
      notes: fd.get('notes')?.toString().trim() || '',
      dataUrl
    };

    resumes.unshift(record);
    if (isFirst) ctx.data.preferences.defaultResumeId = record.id;
    await ctx.save('Resume saved');
    ctx.rerender();
  });

  root.querySelectorAll('[data-default]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetId = btn.dataset.default;
      resumes.forEach((r) => { r.isDefault = r.id === targetId; });
      ctx.data.preferences.defaultResumeId = targetId;
      await ctx.save('Default resume updated');
      ctx.rerender();
    });
  });

  root.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      ctx.data.resumes = resumes.filter((r) => r.id !== btn.dataset.del);
      if (ctx.data.preferences.defaultResumeId === btn.dataset.del) {
        ctx.data.preferences.defaultResumeId = ctx.data.resumes[0]?.id || '';
        if (ctx.data.resumes[0]) ctx.data.resumes[0].isDefault = true;
      }
      await ctx.save('Resume deleted');
      ctx.rerender();
    });
  });
}
