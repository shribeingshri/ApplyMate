/**
 * ApplyMate Form Filler
 * Populates standard HTML and React/Vue/Angular controlled inputs safely.
 */
(function initFormFiller(global) {
  const ns = global.__ApplyMateContent || (global.__ApplyMateContent = {});

  const DROPDOWN_SYNONYMS = [
    ['bachelor of engineering', 'b e', 'be', 'bachelor of technology', 'b tech', 'btech', 'bachelors degree', 'undergraduate'],
    ['master of technology', 'm tech', 'mtech', 'master of engineering', 'm e', 'me', 'master of science', 'm sc', 'msc', 'postgraduate'],
    ['bachelor of science', 'b sc', 'bsc', 'bs'],
    ['india', 'in', 'ind', 'bharat'],
    ['united states', 'united states of america', 'usa', 'us'],
    ['united kingdom', 'uk', 'great britain'],
    ['male', 'm', 'man'],
    ['female', 'f', 'woman'],
    ['yes', 'true', 'y', 'willing', 'open to relocate'],
    ['no', 'false', 'n', 'not willing'],
    ['full time', 'fulltime', 'permanent'],
    ['part time', 'parttime'],
    ['internship', 'intern'],
    ['remote', 'work from home', 'wfh'],
    ['hybrid', 'flexible'],
    ['on site', 'onsite', 'in office', 'office']
  ];

  function normOpt(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[._/\\|-]+/g, ' ')
      .replace(/[*()[\]{}:?!,;"'`]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function findBestOption(targetValue, options) {
    const tLower = String(targetValue || '').trim().toLowerCase();
    const tNorm = normOpt(targetValue);
    if (!tLower) return null;

    const valid = options.filter((o) => {
      const txt = (o.text || '').trim().toLowerCase();
      return (txt || o.value) && !(/^(select|choose|pick|--|please select)/.test(txt) && !o.value);
    });

    for (const o of valid) {
      if ((o.text || '').trim().toLowerCase() === tLower || (o.value || '').trim().toLowerCase() === tLower) return o;
    }
    for (const o of valid) {
      if (normOpt(o.text) === tNorm || normOpt(o.value) === tNorm) return o;
    }
    const group = DROPDOWN_SYNONYMS.find((g) => g.includes(tNorm));
    if (group) {
      for (const o of valid) {
        if (group.includes(normOpt(o.text))) return o;
      }
    }
    return null;
  }

  function setNativeValue(el, value) {
    const tag = el.tagName.toLowerCase();
    const proto =
      tag === 'textarea'
        ? HTMLTextAreaElement.prototype
        : tag === 'select'
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;

    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && typeof descriptor.set === 'function') {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }

    // Reset React's internal value tracker so controlled components detect the change
    if (el._valueTracker) {
      el._valueTracker.setValue('');
    }
  }

  function dispatchControlEvents(el) {
    el.dispatchEvent(new Event('focus', { bubbles: true }));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  function showFileAttachmentHint(el, resumeInfo) {
    const existing = el.parentElement?.querySelector('.applymate-file-hint');
    if (existing) existing.remove();

    const hint = document.createElement('div');
    hint.className = 'applymate-file-hint';
    hint.style.cssText =
      'margin-top:6px;padding:8px 10px;border-radius:6px;background:#EEF2FF;border:1px solid #C7D2FE;color:#312E81;font-size:12px;font-family:system-ui,sans-serif;line-height:1.4;';
    const resumeLabel = resumeInfo?.fileName
      ? `${resumeInfo.name} (${resumeInfo.fileName})`
      : resumeInfo?.name || 'your selected resume';
    hint.textContent = `ApplyMate: Please attach ${resumeLabel} manually using the file picker above (Chrome blocks automatic local file path assignment).`;
    el.insertAdjacentElement('afterend', hint);
  }

  function fillSingleElement(el, value, overwriteExisting = false) {
    const tag = el.tagName.toLowerCase();
    const type = (el.type || '').toLowerCase();

    if (type === 'radio' && el.name) {
      const radios = Array.from(document.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`));
      if (!overwriteExisting && radios.some((r) => r.checked)) {
        return { status: 'skipped', reason: 'Already selected' };
      }
      const options = radios.map((r) => ({
        el: r,
        value: r.value,
        text: ns.domUtils.getAssociatedLabel(r) || r.value
      }));
      const match = findBestOption(value, options);
      if (!match) return { status: 'failed', reason: 'No matching radio option' };
      match.el.checked = true;
      dispatchControlEvents(match.el);
      return { status: 'filled' };
    }

    if (type === 'checkbox') {
      const desired = ['yes', 'true', '1', 'willing'].includes(String(value).toLowerCase());
      if (!overwriteExisting && el.checked) return { status: 'skipped', reason: 'Already checked' };
      el.checked = desired;
      dispatchControlEvents(el);
      return { status: 'filled' };
    }

    if (tag === 'select') {
      const options = Array.from(el.options).map((o) => ({ value: o.value, text: o.textContent.trim() }));
      const match = findBestOption(value, options);
      if (!match) return { status: 'failed', reason: 'No matching dropdown option' };
      setNativeValue(el, match.value);
      dispatchControlEvents(el);
      return el.value === match.value ? { status: 'filled' } : { status: 'failed', reason: 'Value reverted by page' };
    }

    if (el.getAttribute('contenteditable') === 'true') {
      if (!overwriteExisting && el.textContent.trim()) return { status: 'skipped', reason: 'Already has content' };
      el.textContent = String(value);
      dispatchControlEvents(el);
      return { status: 'filled' };
    }

    if (!overwriteExisting && el.value && el.value.trim() !== '') {
      return { status: 'skipped', reason: 'Existing value preserved' };
    }

    let formatted = String(value);
    if (type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(formatted)) {
      const d = new Date(formatted);
      if (!Number.isNaN(d.getTime())) formatted = d.toISOString().slice(0, 10);
    }

    setNativeValue(el, formatted);
    dispatchControlEvents(el);

    if (el.value !== formatted) {
      return { status: 'failed', reason: 'Page rejected or reverted the value' };
    }
    return { status: 'filled' };
  }

  async function fillApprovedFields(items = [], recommendedResume = null) {
    let filledCount = 0;
    let skippedCount = 0;
    const failedFields = [];
    const fileFields = [];

    const BATCH = 15;
    for (let i = 0; i < items.length; i += BATCH) {
      const slice = items.slice(i, i + BATCH);
      await new Promise((resolve) => {
        global.requestAnimationFrame(() => {
          for (const item of slice) {
            const el = document.querySelector(`[data-applymate-uid="${CSS.escape(item.fieldId)}"]`);
            if (!el) {
              failedFields.push({ fieldId: item.fieldId, reason: 'Element no longer in DOM' });
              continue;
            }
            if ((el.type || '').toLowerCase() === 'file') {
              showFileAttachmentHint(el, recommendedResume);
              fileFields.push(item.fieldId);
              continue;
            }
            const res = fillSingleElement(el, item.value, Boolean(item.overwriteExisting));
            if (res.status === 'filled') filledCount += 1;
            else if (res.status === 'skipped') skippedCount += 1;
            else failedFields.push({ fieldId: item.fieldId, reason: res.reason });
          }
          resolve();
        });
      });
    }

    return { filledCount, skippedCount, failedFields, fileFields };
  }

  ns.formFiller = { fillApprovedFields, fillSingleElement };
})(globalThis);
