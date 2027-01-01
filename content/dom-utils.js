/**
 * ApplyMate Content DOM Utilities
 * Safe, non-intrusive helpers for visibility, labels, and element identification.
 */
(function initDomUtils(global) {
  const ns = global.__ApplyMateContent || (global.__ApplyMateContent = {});
  let uidCounter = 1;

  function getElementUid(el) {
    if (!el) return '';
    if (!el.dataset.applymateUid) {
      el.dataset.applymateUid = `am_${uidCounter++}_${Date.now().toString(36)}`;
    }
    return el.dataset.applymateUid;
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.type === 'hidden' || el.hidden) return false;
    const style = global.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0 || el.offsetParent !== null;
  }

  function isIgnoredElement(el) {
    if (!el || el.disabled || el.readOnly) return true;
    const tag = el.tagName.toLowerCase();
    const type = (el.type || '').toLowerCase();

    if (tag === 'input' && ['hidden', 'password', 'submit', 'button', 'reset', 'image'].includes(type)) {
      return true;
    }

    // Ignore search bars in headers/navs
    if (type === 'search' || el.getAttribute('role') === 'searchbox') return true;
    if (el.closest('nav, [role="search"], .g-recaptcha, .h-captcha, .cf-turnstile')) return true;

    // Ignore sensitive auth/payment/anti-bot fields
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (['current-password', 'new-password', 'one-time-code', 'cc-number', 'cc-csc', 'cc-exp', 'cc-name'].includes(ac)) {
      return true;
    }

    const sig = `${el.name || ''} ${el.id || ''} ${el.className || ''}`.toLowerCase();
    if (/captcha|recaptcha|turnstile|honeypot|card.?number|cvv|cvc|cc.?num|iban|routing.?num|ssn|social.?security/.test(sig)) {
      return true;
    }

    return false;
  }

  function cleanText(str) {
    return (str || '').replace(/\s+/g, ' ').trim();
  }

  function getAssociatedLabel(el) {
    if (!el) return '';

    // 1. Explicit <label for="...">
    if (el.id) {
      const explicit = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (explicit) {
        const text = cleanText(explicit.innerText || explicit.textContent);
        if (text) return text;
      }
    }

    // 2. Wrapping <label>
    const wrapping = el.closest('label');
    if (wrapping) {
      const clone = wrapping.cloneNode(true);
      clone.querySelectorAll('input, select, textarea').forEach((n) => n.remove());
      const text = cleanText(clone.innerText || clone.textContent);
      if (text) return text;
    }

    // 3. aria-labelledby
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const parts = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id))
        .filter(Boolean)
        .map((node) => cleanText(node.innerText || node.textContent));
      if (parts.join(' ').trim()) return parts.join(' ').trim();
    }

    // 4. Nearby label in common form group containers
    const group = el.closest('.form-group, .field, .form-field, .input-group, .mb-3, .row, tr, li, div');
    if (group) {
      const candidateLabel = group.querySelector('label, .label, .field-label, legend, th');
      if (candidateLabel && !candidateLabel.contains(el)) {
        const text = cleanText(candidateLabel.innerText || candidateLabel.textContent);
        if (text && text.length <= 140) return text;
      }
    }

    // 5. Previous sibling text/label
    let prev = el.previousElementSibling;
    while (prev) {
      if (['LABEL', 'SPAN', 'P', 'DIV', 'STRONG'].includes(prev.tagName)) {
        const text = cleanText(prev.innerText || prev.textContent);
        if (text && text.length <= 140) return text;
      }
      prev = prev.previousElementSibling;
    }

    return '';
  }

  function getFieldsetLegend(el) {
    const fs = el.closest('fieldset');
    if (!fs) return '';
    const legend = fs.querySelector('legend');
    return legend ? cleanText(legend.innerText || legend.textContent) : '';
  }

  function getSectionHeading(el) {
    const section = el.closest('section, .section, .step, .form-step, form');
    if (!section) return '';
    const heading = section.querySelector('h1, h2, h3, h4, [role="heading"]');
    return heading ? cleanText(heading.innerText || heading.textContent) : '';
  }

  ns.domUtils = {
    getElementUid,
    isElementVisible,
    isIgnoredElement,
    cleanText,
    getAssociatedLabel,
    getFieldsetLegend,
    getSectionHeading
  };
})(globalThis);
