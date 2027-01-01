import { generateId } from '../../core/storage-manager.js';
import { validateEducationRecord } from '../../core/validation.js';

function esc(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function renderEducationSection(root, ctx) {
  const list = ctx.data.profile.education;
  let editingId = null;

  function draw(editRecord = null) {
    const r = editRecord || {
      level: 'Undergraduate',
      institution: '',
      degree: '',
      branch: '',
      specialisation: '',
      startYear: '',
      graduationYear: '',
      status: 'Pursuing',
      cgpa: '',
      location: '',
      description: ''
    };

    root.innerHTML = `
      <form id="edu-form" class="card">
        <h3 style="margin-top:0;">${editingId ? 'Edit Education Record' : 'Add Education Record'}</h3>
        <div class="form-grid">
          <div class="field-group">
            <label>Education Level</label>
            <select name="level">
              ${['School', 'Higher Secondary', 'Undergraduate', 'Postgraduate', 'Other']
                .map((lvl) => `<option value="${lvl}" ${r.level === lvl ? 'selected' : ''}>${lvl}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field-group">
            <label>Institution / University Name *</label>
            <input type="text" name="institution" value="${esc(r.institution)}" required />
            <span class="field-error" data-err="institution"></span>
          </div>
          <div class="field-group"><label>Degree</label><input type="text" name="degree" value="${esc(r.degree)}" placeholder="e.g., B.Tech / B.E." /></div>
          <div class="field-group"><label>Course / Branch</label><input type="text" name="branch" value="${esc(r.branch)}" placeholder="e.g., Computer Science" /></div>
          <div class="field-group"><label>Specialisation</label><input type="text" name="specialisation" value="${esc(r.specialisation)}" /></div>
          <div class="field-group"><label>Current Status</label>
            <select name="status">
              ${['Pursuing', 'Completed', 'Dropped / Other']
                .map((st) => `<option value="${st}" ${r.status === st ? 'selected' : ''}>${st}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field-group"><label>Start Year</label><input type="text" name="startYear" value="${esc(r.startYear)}" placeholder="2023" /><span class="field-error" data-err="startYear"></span></div>
          <div class="field-group"><label>Graduation Year</label><input type="text" name="graduationYear" value="${esc(r.graduationYear)}" placeholder="2027" /><span class="field-error" data-err="graduationYear"></span></div>
          <div class="field-group"><label>CGPA / Percentage</label><input type="text" name="cgpa" value="${esc(r.cgpa)}" placeholder="e.g., 8.9 CGPA or 91%" /></div>
          <div class="field-group"><label>Location</label><input type="text" name="location" value="${esc(r.location)}" /></div>
          <div class="field-group full"><label>Description / Coursework</label><textarea name="description" rows="2">${esc(r.description)}</textarea></div>
        </div>
        <div class="section-actions">
          ${editingId ? '<button type="button" id="cancel-edu" class="btn btn-secondary">Cancel</button>' : ''}
          <button type="submit" class="btn btn-primary">${editingId ? 'Update Education' : 'Add Education'}</button>
        </div>
      </form>

      <div class="record-list">
        ${list.length === 0 ? '<div class="card muted">No education records added yet.</div>' : ''}
        ${list.map((item) => `
          <div class="record-card">
            <div class="record-head">
              <div>
                <strong>${esc(item.institution)}</strong>
                <div class="muted" style="font-size:12px;">${esc([item.level, item.degree, item.branch].filter(Boolean).join(' · '))}</div>
                <div class="muted" style="font-size:12px;margin-top:4px;">${esc([item.startYear && item.graduationYear ? `${item.startYear} – ${item.graduationYear}` : item.graduationYear, item.cgpa ? `Score: ${item.cgpa}` : '', item.status].filter(Boolean).join(' · '))}</div>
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

    const form = root.querySelector('#edu-form');
    form.addEventListener('input', () => ctx.markUnsaved());
    root.querySelector('#cancel-edu')?.addEventListener('click', () => { editingId = null; draw(); });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const record = {
        id: editingId || generateId('edu'),
        level: fd.get('level')?.toString() || 'Undergraduate',
        institution: fd.get('institution')?.toString().trim() || '',
        degree: fd.get('degree')?.toString().trim() || '',
        branch: fd.get('branch')?.toString().trim() || '',
        specialisation: fd.get('specialisation')?.toString().trim() || '',
        startYear: fd.get('startYear')?.toString().trim() || '',
        graduationYear: fd.get('graduationYear')?.toString().trim() || '',
        status: fd.get('status')?.toString() || 'Pursuing',
        cgpa: fd.get('cgpa')?.toString().trim() || '',
        location: fd.get('location')?.toString().trim() || '',
        description: fd.get('description')?.toString().trim() || ''
      };

      form.querySelectorAll('[data-err]').forEach((el) => { el.textContent = ''; });
      const check = validateEducationRecord(record);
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
      await ctx.save('Education saved');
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
        ctx.data.profile.education = list.filter((x) => x.id !== btn.dataset.del);
        await ctx.save('Education record deleted');
        ctx.rerender();
      });
    });
  }

  draw();
}
