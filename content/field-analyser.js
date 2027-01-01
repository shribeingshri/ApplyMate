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
        legend: getFieldsetLegend(el),
        sectionHeading: getSectionHeading(el),
        nearbyText: '',
        currentValue,
        options
      };
    });
  }

  ns.fieldAnalyser = { extractFieldDescriptors };
})(globalThis);
