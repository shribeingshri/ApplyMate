/**
 * ApplyMate Form Detector
 * Discovers fillable form controls across standard HTML and dynamic web apps.
 */
(function initFormDetector(global) {
  const ns = global.__ApplyMateContent || (global.__ApplyMateContent = {});

  function detectFormElements(root = document) {
    const { isElementVisible, isIgnoredElement } = ns.domUtils;
    const rawElements = Array.from(
      root.querySelectorAll('input, textarea, select, [role="textbox"][contenteditable="true"]')
    );

    const detected = [];
    const seenRadioGroups = new Set();

    for (const el of rawElements) {
      if (isIgnoredElement(el) || !isElementVisible(el)) continue;

      const tag = el.tagName.toLowerCase();
      const type = (el.type || (tag === 'select' ? 'select' : tag === 'textarea' ? 'textarea' : 'text')).toLowerCase();

      if (type === 'radio' && el.name) {
        if (seenRadioGroups.has(el.name)) continue;
        seenRadioGroups.add(el.name);
        const groupRadios = rawElements.filter((r) => r.type === 'radio' && r.name === el.name && !r.disabled);
        detected.push({ kind: 'radio-group', element: el, groupElements: groupRadios });
      } else {
        detected.push({ kind: 'control', element: el });
      }
    }

    return detected;
  }

  ns.formDetector = { detectFormElements };
})(globalThis);
