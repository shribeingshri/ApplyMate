import { validatePersonalInfo } from '../../core/validation.js';
import { normalisePersonalNames } from '../../core/profile-manager.js';

function esc(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function renderPersonalSection(root, ctx) {
  const p = ctx.data.profile.personal;
  const add = ctx.data.profile.additional;

  root.innerHTML = `
    <form id="personal-form" class="card">
      <h3 style="margin-top:0;">Basic Details</h3>
      <div class="form-grid-3">
        <div class="field-group"><label>First Name</label><input type="text" name="firstName" value="${esc(p.firstName)}" /></div>
        <div class="field-group"><label>Middle Name</label><input type="text" name="middleName" value="${esc(p.middleName)}" /></div>
        <div class="field-group"><label>Last Name</label><input type="text" name="lastName" value="${esc(p.lastName)}" /></div>
      </div>

      <div class="form-grid" style="margin-top:12px;">
        <div class="field-group"><label>Full Name</label><input type="text" name="fullName" value="${esc(p.fullName)}" placeholder="Auto-derived if left blank" /></div>
        <div class="field-group"><label>Email Address</label><input type="email" name="email" value="${esc(p.email)}" /><span class="field-error" data-err="email"></span></div>
        <div class="field-group"><label>Phone Number</label><input type="tel" name="phone" value="${esc(p.phone)}" /><span class="field-error" data-err="phone"></span></div>
        <div class="field-group"><label>Alternate Phone</label><input type="tel" name="alternatePhone" value="${esc(p.alternatePhone)}" /><span class="field-error" data-err="alternatePhone"></span></div>
        <div class="field-group"><label>Date of Birth</label><input type="date" name="dob" value="${esc(p.dob)}" /></div>
        <div class="field-group"><label>Gender (Optional)</label><input type="text" name="gender" value="${esc(p.gender)}" placeholder="e.g., Prefer not to say" /></div>
        <div class="field-group"><label>City</label><input type="text" name="city" value="${esc(p.city)}" /></div>
        <div class="field-group"><label>State / Province</label><input type="text" name="state" value="${esc(p.state)}" /></div>
        <div class="field-group"><label>Country</label><input type="text" name="country" value="${esc(p.country)}" /></div>
        <div class="field-group"><label>PIN / Postal Code</label><input type="text" name="pinCode" value="${esc(p.pinCode)}" /></div>
        <div class="field-group"><label>Nationality</label><input type="text" name="nationality" value="${esc(p.nationality)}" /></div>
        <div class="field-group full"><label>Current Address</label><input type="text" name="address" value="${esc(p.address)}" /></div>
      </div>

      <h3 style="margin-top:20px;">Online Profiles</h3>
      <div class="form-grid">
        <div class="field-group"><label>LinkedIn URL</label><input type="url" name="linkedin" value="${esc(p.linkedin)}" /><span class="field-error" data-err="linkedin"></span></div>
        <div class="field-group"><label>GitHub URL</label><input type="url" name="github" value="${esc(p.github)}" /><span class="field-error" data-err="github"></span></div>
        <div class="field-group"><label>Portfolio URL</label><input type="url" name="portfolio" value="${esc(p.portfolio)}" /><span class="field-error" data-err="portfolio"></span></div>
        <div class="field-group"><label>Personal Website</label><input type="url" name="website" value="${esc(p.website)}" /><span class="field-error" data-err="website"></span></div>
      </div>

      <h3 style="margin-top:20px;">Additional Preferences &amp; Career Info</h3>
      <div class="form-grid">
        <div class="field-group"><label>Languages Known (comma-separated)</label><input type="text" name="languages" value="${esc((add.languages || []).join(', '))}" /></div>
        <div class="field-group"><label>Preferred Job Domains (comma-separated)</label><input type="text" name="preferredDomains" value="${esc((add.preferredDomains || []).join(', '))}" /></div>
        <div class="field-group"><label>Areas of Interest (comma-separated)</label><input type="text" name="interests" value="${esc((add.interests || []).join(', '))}" /></div>
        <div class="field-group"><label>Notice Period</label><input type="text" name="noticePeriod" value="${esc(add.noticePeriod)}" placeholder="e.g., Immediate / 30 days" /></div>
        <div class="field-group"><label>Availability</label><input type="text" name="availability" value="${esc(add.availability)}" placeholder="e.g., Immediate / June 2027" /></div>
        <div class="field-group"><label>Work Preference</label><input type="text" name="workPreference" value="${esc(add.workPreference)}" placeholder="Remote / Hybrid / On-site" /></div>
        <div class="field-group"><label>Relocation Preference</label><input type="text" name="relocationPreference" value="${esc(add.relocationPreference)}" placeholder="Yes / No" /></div>
        <div class="field-group"><label>Salary Expectations (Optional)</label><input type="text" name="salaryExpectations" value="${esc(add.salaryExpectations)}" /></div>
        <div class="field-group full"><label>Career Objective / Summary</label><textarea name="careerObjective" rows="3">${esc(add.careerObjective)}</textarea></div>
      </div>

      <h3 style="margin-top:20px;">Custom Information Fields</h3>
      <p class="muted" style="margin-top:0;font-size:12px;">Add custom label/value pairs (e.g., "Visa Status", "Kaggle URL") for autofill matching.</p>
      <div id="custom-fields-list" style="display:flex;flex-direction:column;gap:8px;"></div>
      <button type="button" id="add-custom-field-btn" class="btn btn-secondary btn-sm" style="margin-top:8px;">+ Add Custom Field</button>

      <div class="section-actions">
        <button type="submit" class="btn btn-primary">Save Personal Information</button>
      </div>
    </form>
  `;

  const form = root.querySelector('#personal-form');
  const customList = root.querySelector('#custom-fields-list');
  let customFields = structuredClone(add.customFields || []);

  function renderCustomFields() {
    customList.innerHTML = '';
    customFields.forEach((cf, idx) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:center;';
      row.innerHTML = `
        <input type="text" placeholder="Field Label" value="${esc(cf.label)}" data-cf-label="${idx}" />
        <input type="text" placeholder="Value" value="${esc(cf.value)}" data-cf-value="${idx}" />
        <button type="button" class="btn btn-danger btn-sm" data-cf-del="${idx}">Remove</button>
      `;
      customList.appendChild(row);
    });

    customList.querySelectorAll('[data-cf-label]').forEach((inp) => {
      inp.addEventListener('input', () => {
        customFields[Number(inp.dataset.cfLabel)].label = inp.value;
        ctx.markUnsaved();
      });
    });
    customList.querySelectorAll('[data-cf-value]').forEach((inp) => {
      inp.addEventListener('input', () => {
        customFields[Number(inp.dataset.cfValue)].value = inp.value;
        ctx.markUnsaved();
      });
    });
    customList.querySelectorAll('[data-cf-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        customFields.splice(Number(btn.dataset.cfDel), 1);
        ctx.markUnsaved();
        renderCustomFields();
      });
    });
  }

  renderCustomFields();

  root.querySelector('#add-custom-field-btn').addEventListener('click', () => {
    customFields.push({ label: '', value: '' });
    ctx.markUnsaved();
    renderCustomFields();
  });

  form.addEventListener('input', () => ctx.markUnsaved());

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);

    const updatedPersonal = normalisePersonalNames({
      firstName: fd.get('firstName')?.toString().trim() || '',
      middleName: fd.get('middleName')?.toString().trim() || '',
      lastName: fd.get('lastName')?.toString().trim() || '',
      fullName: fd.get('fullName')?.toString().trim() || '',
      email: fd.get('email')?.toString().trim() || '',
      phone: fd.get('phone')?.toString().trim() || '',
      alternatePhone: fd.get('alternatePhone')?.toString().trim() || '',
      dob: fd.get('dob')?.toString().trim() || '',
      gender: fd.get('gender')?.toString().trim() || '',
      city: fd.get('city')?.toString().trim() || '',
      state: fd.get('state')?.toString().trim() || '',
      country: fd.get('country')?.toString().trim() || '',
      pinCode: fd.get('pinCode')?.toString().trim() || '',
      nationality: fd.get('nationality')?.toString().trim() || '',
      address: fd.get('address')?.toString().trim() || '',
      linkedin: fd.get('linkedin')?.toString().trim() || '',
      github: fd.get('github')?.toString().trim() || '',
      portfolio: fd.get('portfolio')?.toString().trim() || '',
      website: fd.get('website')?.toString().trim() || ''
    });

    form.querySelectorAll('[data-err]').forEach((el) => { el.textContent = ''; });
    const validation = validatePersonalInfo(updatedPersonal);
    if (!validation.valid) {
      for (const [k, msg] of Object.entries(validation.errors)) {
        const errEl = form.querySelector(`[data-err="${k}"]`);
        if (errEl) errEl.textContent = msg;
      }
      return;
    }

    const splitCsv = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

    ctx.data.profile.personal = updatedPersonal;
    ctx.data.profile.additional = {
      languages: splitCsv(fd.get('languages')),
      preferredDomains: splitCsv(fd.get('preferredDomains')),
      interests: splitCsv(fd.get('interests')),
      noticePeriod: fd.get('noticePeriod')?.toString().trim() || '',
      availability: fd.get('availability')?.toString().trim() || '',
      workPreference: fd.get('workPreference')?.toString().trim() || '',
      relocationPreference: fd.get('relocationPreference')?.toString().trim() || '',
      salaryExpectations: fd.get('salaryExpectations')?.toString().trim() || '',
      careerObjective: fd.get('careerObjective')?.toString().trim() || '',
      customFields: customFields.filter((cf) => cf.label.trim() || cf.value.trim())
    };

    await ctx.save('Personal information saved');
    ctx.rerender();
  });
}
