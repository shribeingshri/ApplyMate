import { generateId } from '../../core/storage-manager.js';

function esc(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function renderSkillsSection(root, ctx) {
  const skills = ctx.data.profile.skills;

  root.innerHTML = `
    <form id="skill-form" class="card">
      <h3 style="margin-top:0;">Add Skill</h3>
      <div class="form-grid-3">
        <div class="field-group"><label>Skill Name</label><input type="text" name="name" placeholder="e.g., Python, React, SQL" required /></div>
        <div class="field-group">
          <label>Category</label>
          <select name="category">
            <option value="Programming">Programming</option>
            <option value="AI / ML">AI / ML</option>
            <option value="Web / Frontend">Web / Frontend</option>
            <option value="Data &amp; Cloud">Data &amp; Cloud</option>
            <option value="Tools">Tools</option>
            <option value="Soft Skills">Soft Skills</option>
          </select>
        </div>
        <div class="field-group" style="justify-content:flex-end;">
          <label style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" name="preferred" style="width:auto;" /> Preferred skill (prioritise in autofill)
          </label>
        </div>
      </div>
      <div class="section-actions">
        <button type="submit" class="btn btn-primary">Add Skill</button>
      </div>
    </form>

    <div class="card" style="margin-top:14px;">
      <h3 style="margin-top:0;">Saved Skills (${skills.length})</h3>
      <p class="muted" style="font-size:12px;margin-top:0;">Click ★ to toggle preferred status, or × to remove.</p>
      <div class="chip-list" id="skills-chip-list">
        ${skills.length === 0 ? '<span class="muted">No skills added yet.</span>' : ''}
        ${skills.map((s) => `
          <span class="chip ${s.preferred ? 'preferred' : ''}">
            <button type="button" data-star="${s.id}" title="Toggle Preferred">${s.preferred ? '★' : '☆'}</button>
            <strong>${esc(s.name)}</strong>
            <span class="muted">(${esc(s.category || 'General')})</span>
            <button type="button" data-del="${s.id}" title="Remove">×</button>
          </span>
        `).join('')}
      </div>
    </div>
  `;

  root.querySelector('#skill-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const name = fd.get('name')?.toString().trim();
    if (!name) return;
    skills.push({
      id: generateId('skill'),
      name,
      category: fd.get('category')?.toString() || 'Programming',
      preferred: fd.get('preferred') === 'on'
    });
    await ctx.save('Skill added');
    ctx.rerender();
  });

  root.querySelectorAll('[data-star]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = skills.find((s) => s.id === btn.dataset.star);
      if (target) {
        target.preferred = !target.preferred;
        await ctx.save('Skill updated');
        ctx.rerender();
      }
    });
  });

  root.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      ctx.data.profile.skills = skills.filter((s) => s.id !== btn.dataset.del);
      await ctx.save('Skill removed');
      ctx.rerender();
    });
  });
}
