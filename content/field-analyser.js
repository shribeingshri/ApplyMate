/**
 * ApplyMate Field Analyser
 * Extracts non-sensitive field metadata for matching by the background engine.
 */
(function initFieldAnalyser(global) {
  const ns = global.__ApplyMateContent || (global.__ApplyMateContent = {});

  function extractFieldDescriptors(detectedItems = []) {
    const {
      getElementUid,
      cleanText,
      getAssociatedLabel,
      getFieldsetLegend,
      getSectionHeading
    } = ns.domUtils;

    return detectedItems.map((item) => {
      const el = item.element;
      const fieldUid = getElementUid(el);
      const tagName = el.tagName.toLowerCase();
      let type = (el.type || (tagName === 'select' ? 'select' : tagName === 'textarea' ? 'textarea' : 'text')).toLowerCase();
      if (el.getAttribute('contenteditable') === 'true') type = 'contenteditable';

      let currentValue = '';
      if (item.kind === 'radio-group') {
        const checked = item.groupElements.find((r) => r.checked);
        currentValue = checked ? checked.value : '';
        type = 'radio';
      } else if (type === 'checkbox') {
        currentValue = el.checked ? 'true' : '';
      } else if (type === 'contenteditable') {
        currentValue = cleanText(el.innerText || el.textContent);
      } else if (type !== 'file') {
        currentValue = el.value || '';
      }

      let options = [];
      if (tagName === 'select') {
        options = Array.from(el.options).map((o) => ({
          value: o.value,
          text: cleanText(o.textContent)
        }));
      } else if (item.kind === 'radio-group') {
        options = item.groupElements.map((r) => ({
          value: r.value,
          text: getAssociatedLabel(r) || r.value
        }));
      }

      let nearbyText = '';
      const describedBy = el.getAttribute('aria-describedby');
      if (describedBy) {
        nearbyText = describedBy
          .split(/\s+/)
          .map((id) => document.getElementById(id))
          .filter(Boolean)
          .map((n) => cleanText(n.innerText || n.textContent))
          .join(' ')
          .trim();
      }
      if (!nearbyText) {
        const container = el.closest('.form-group, .field, .form-field, .input-group, .mb-3');
        const hint = container?.querySelector('small, .hint, .help-text, .field-description, .description');
        if (hint && !hint.contains(el)) {
          nearbyText = cleanText(hint.innerText || hint.textContent).slice(0, 200);
        }
      }

      return {
        fieldUid,
        tagName,
        type,
        name: el.name || '',
        id: el.id || '',
        label: getAssociatedLabel(el),
        ariaLabel: el.getAttribute('aria-label') || '',
        placeholder: el.getAttribute('placeholder') || '',
        autocomplete: el.getAttribute('autocomplete') || '',
        required: Boolean(el.required || el.getAttribute('aria-required') === 'true'),
        legend: getFieldsetLegend(el),
        sectionHeading: getSectionHeading(el),
        nearbyText,
        currentValue,
        options
      };
    });
  }

  function extractJobContext(doc = document) {
    const clean = ns.domUtils.cleanText;
    const titleEl = doc.querySelector(
      'h1, .job-title, [data-testid*="job-title"], [class*="jobTitle"], [class*="job-title"]'
    );
    const jobTitle = clean(titleEl?.innerText || titleEl?.textContent || doc.title || '').slice(0, 140);

    const companyEl = doc.querySelector(
      '.company-name, [data-testid*="company"], [class*="companyName"], [class*="company-name"]'
    );
    const ogSite = doc.querySelector('meta[property="og:site_name"]')?.getAttribute('content') || '';
    const company = clean(companyEl?.innerText || companyEl?.textContent || ogSite || '').slice(0, 100);

    const jdEl = doc.querySelector(
      '#job-description, .job-description, [data-testid*="description"], [class*="job-description"], [class*="jobDescription"], article, main'
    );
    let jobDescription = '';
    if (jdEl) {
      const clone = jdEl.cloneNode(true);
      clone.querySelectorAll('form, input, select, textarea, script, style, nav, footer').forEach((n) => n.remove());
      jobDescription = clean(clone.innerText || clone.textContent || '').slice(0, 4000);
    }

    return { jobTitle, company, jobDescription };
  }

  ns.fieldAnalyser = { extractFieldDescriptors, extractJobContext };
})(globalThis);
