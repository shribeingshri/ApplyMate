import { generateId } from '../../core/storage-manager.js';

function esc(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function renderProjectsSection(root, ctx) {
  const list = ctx.data.profile.projects;
  let editingId = null;

  function draw(editRecord = null) {
    const r = editRecord || {
      name: '',
      role: '',
      technologies: [],
      url: '',
      github: '',
      startDate: '',
      endDate: '',
      description: '',
      achievements: ''
    };

    root.innerHTML = `
      <form id="proj-form" class="card">
        <h3 style="margin-top:0;">${editingId ? 'Edit Project' : 'Add Project'}</h3>
        <div class="form-grid">
          <div class="field-group"><label>Project Name *</label><input type="text" name="name" value="${esc(r.name)}" required /></div>
          <div class="field-group"><label>Role</label><input type="text" name="role" value="${esc(r.role)}" placeholder="e.g., Lead Developer" /></div>
          <div class="field-group full"><label>Technologies Used (comma-separated)</label><input type="text" name="technologies" value="${esc((r.technologies || []).join(', '))}" placeholder="Python, React, Chrome MV3" /></div>
          <div class="field-group"><label>Project URL</label><input type="url" name="url" value="${esc(r.url)}" /></div>
          <div class="field-group"><label>GitHub Repository</label><input type="url" name="github" value="${esc(r.github)}" /></div>
          <div class="field-group"><label>Start Date</label><input type="date" name="startDate" value="${esc(r.startDate)}" /></div>
          <div class="field-group"><label>End Date</label><input type="date" name="endDate" value="${esc(r.endDate)}" /></div>
          <div class="field-group full"><label>Description</label><textarea name="description" rows="2">${esc(r.description)}</textarea></div>
          <div class="field-group full"><label>Key Achievements</label><textarea name="achievements" rows="2">${esc(r.achievements)}</textarea></div>
        </div>
        <div class="section-actions">
          ${editingId ? '<button type="button" id="cancel-proj" class="btn btn-secondary">Cancel</button>' : ''}
          <button type="submit" class="btn btn-primary">${editingId ? 'Update Project' : 'Add Project'}</button>
        </div>
      </form>

      <div class="record-list">
        ${list.length === 0 ? '<div class="card muted">No projects added yet.</div>' : ''}
        ${list.map((item) => `
          <div class="record-card">
            <div class="record-head">
              <div>
                <strong>${esc(item.name)}</strong> ${item.role ? `<span class="muted">(${esc(item.role)})</span>` : ''}
                <div class="muted" style="font-size:12px;">${esc((item.technologies || []).join(', '))}</div>
              </div>
              <div style="display:flex;gap:6px;">
                <button class="btn btn-secondary btn-sm" data-edit="${item.id}">Edit</button>
                <button class="btn btn-danger btn-sm" data-del="${item.id}">Delete</button>
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    `;

    const form = root.querySelector('#proj-form');
    form.addEventListener('input', () => ctx.markUnsaved());
    root.querySelector('#cancel-proj')?.addEventListener('click', () => { editingId = null; draw(); });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const record = {
        id: editingId || generateId('proj'),
        name: fd.get('name')?.toString().trim() || '',
        role: fd.get('role')?.toString().trim() || '',
        technologies: String(fd.get('technologies') || '').split(',').map((s) => s.trim()).filter(Boolean),
        url: fd.get('url')?.toString().trim() || '',
        github: fd.get('github')?.toString().trim() || '',
        startDate: fd.get('startDate')?.toString() || '',
        endDate: fd.get('endDate')?.toString() || '',
        description: fd.get('description')?.toString().trim() || '',
        achievements: fd.get('achievements')?.toString().trim() || ''
      };
      if (!record.name) return;

      if (editingId) {
        const idx = list.findIndex((x) => x.id === editingId);
        if (idx >= 0) list[idx] = record;
      } else {
        list.unshift(record);
      }
      editingId = null;
      await ctx.save('Project saved');
      draw();
    });

    root.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingId = btn.dataset.edit;
        draw(list.find((x) => x.id === editingId));
      });
    });

    root.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        ctx.data.profile.projects = list.filter((x) => x.id !== btn.dataset.del);
        await ctx.save('Project deleted');
        ctx.rerender();
      });
    });
  }

  draw();
}
