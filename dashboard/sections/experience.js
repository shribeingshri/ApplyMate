import { generateId } from '../../core/storage-manager.js';
import { validateExperienceRecord } from '../../core/validation.js';

function esc(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function renderExperienceSection(root, ctx) {
  const list = ctx.data.profile.experience;
  let editingId = null;

  function draw(editRecord = null) {
    const r = editRecord || {
      company: '',
      designation: '',
      employmentType: 'Internship',
      startDate: '',
      endDate: '',
      currentlyWorking: false,
      location: '',
      description: '',
      responsibilities: '',
      achievements: ''
    };

    root.innerHTML = `
      <form id="exp-form" class="card">
        <h3 style="margin-top:0;">${editingId ? 'Edit Experience' : 'Add Experience'}</h3>
        <div class="form-grid">
          <div class="field-group"><label>Company / Organisation *</label><input type="text" name="company" value="${esc(r.company)}" required /><span class="field-error" data-err="company"></span></div>
          <div class="field-group"><label>Job Title / Designation *</label><input type="text" name="designation" value="${esc(r.designation)}" required /><span class="field-error" data-err="designation"></span></div>
          <div class="field-group">
            <label>Employment Type</label>
            <select name="employmentType">
              ${['Internship', 'Full-time', 'Part-time', 'Contract', 'Volunteering', 'Freelance']
                .map((t) => `<option value="${t}" ${r.employmentType === t ? 'selected' : ''}>${t}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field-group"><label>Location</label><input type="text" name="location" value="${esc(r.location)}" placeholder="Remote / City" /></div>
          <div class="field-group"><label>Start Date</label><input type="date" name="startDate" value="${esc(r.startDate)}" /></div>
          <div class="field-group">
            <label>End Date</label>
            <input type="date" name="endDate" value="${esc(r.endDate)}" ${r.currentlyWorking ? 'disabled' : ''} />
            <label style="display:flex;align-items:center;gap:6px;margin-top:4px;font-weight:500;">
              <input type="checkbox" name="currentlyWorking" ${r.currentlyWorking ? 'checked' : ''} style="width:auto;" /> Currently working here
            </label>
          </div>
          <div class="field-group full"><label>Description</label><textarea name="description" rows="2">${esc(r.description)}</textarea></div>
          <div class="field-group full"><label>Key Responsibilities</label><textarea name="responsibilities" rows="2">${esc(r.responsibilities)}</textarea></div>
          <div class="field-group full"><label>Achievements</label><textarea name="achievements" rows="2">${esc(r.achievements)}</textarea></div>
        </div>
        <div class="section-actions">
          ${editingId ? '<button type="button" id="cancel-exp" class="btn btn-secondary">Cancel</button>' : ''}
          <button type="submit" class="btn btn-primary">${editingId ? 'Update Experience' : 'Add Experience'}</button>
        </div>
      </form>

      <div class="record-list">
        ${list.length === 0 ? '<div class="card muted">No experience records added yet.</div>' : ''}
        ${list.map((item) => `
          <div class="record-card">
            <div class="record-head">
              <div>
                <strong>${esc(item.designation)}</strong> — ${esc(item.company)}
                <div class="muted" style="font-size:12px;">${esc([item.employmentType, item.location, item.startDate ? `${item.startDate} – ${item.currentlyWorking ? 'Present' : (item.endDate || '')}` : ''].filter(Boolean).join(' · '))}</div>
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

    const form = root.querySelector('#exp-form');
    const currentCb = form.querySelector('[name="currentlyWorking"]');
    const endInput = form.querySelector('[name="endDate"]');
    currentCb.addEventListener('change', () => {
      endInput.disabled = currentCb.checked;
      if (currentCb.checked) endInput.value = '';
    });

    form.addEventListener('input', () => ctx.markUnsaved());
    root.querySelector('#cancel-exp')?.addEventListener('click', () => { editingId = null; draw(); });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const record = {
        id: editingId || generateId('exp'),
        company: fd.get('company')?.toString().trim() || '',
        designation: fd.get('designation')?.toString().trim() || '',
        employmentType: fd.get('employmentType')?.toString() || 'Internship',
        location: fd.get('location')?.toString().trim() || '',
        startDate: fd.get('startDate')?.toString() || '',
        endDate: currentCb.checked ? '' : (fd.get('endDate')?.toString() || ''),
        currentlyWorking: currentCb.checked,
        description: fd.get('description')?.toString().trim() || '',
        responsibilities: fd.get('responsibilities')?.toString().trim() || '',
        achievements: fd.get('achievements')?.toString().trim() || ''
      };

      form.querySelectorAll('[data-err]').forEach((el) => { el.textContent = ''; });
      const check = validateExperienceRecord(record);
      if (!check.valid) {
        for (const [k, msg] of Object.entries(check.errors)) {
          const el = form.querySelector(`[data-err="${k}"]`);
          if (el) el.textContent = msg;
        }
        return;
      }

      if (editingId) {
        const idx = list.findIndex((x) => x.id === editingId);
        if (idx >= 0) list[idx] = record;
      } else {
        list.unshift(record);
      }

      editingId = null;
      await ctx.save('Experience saved');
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
        ctx.data.profile.experience = list.filter((x) => x.id !== btn.dataset.del);
        await ctx.save('Experience deleted');
        ctx.rerender();
      });
    });
  }

  draw();
}
