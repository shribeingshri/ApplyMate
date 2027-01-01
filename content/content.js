/**
 * ApplyMate Content Script Entrypoint
 * Idempotent message listener coordinating scan, highlight, and autofill.
 */
(function initContentEntry(global) {
  if (global.__applymateContentInitialized) return;
  global.__applymateContentInitialized = true;

  const ns = global.__ApplyMateContent || (global.__ApplyMateContent = {});

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    (async () => {
      const { type, payload = {} } = message || {};

      if (type === 'SCAN_PAGE') {
        const detected = ns.formDetector.detectFormElements(document);
        const fields = ns.fieldAnalyser.extractFieldDescriptors(detected);
        const jobContext = ns.fieldAnalyser.extractJobContext(document);
        ns.dynamicObserver.startObserving();
        sendResponse({
          ok: true,
          fields,
          jobContext,
          url: global.location.href,
          hostname: global.location.hostname,
          title: document.title
        });
        return;
      }

      if (type === 'FILL_FIELDS') {
        const result = await ns.formFiller.fillApprovedFields(
          payload.items || [],
          payload.recommendedResume || null
        );
        sendResponse({ ok: true, ...result });
        return;
      }

      if (type === 'HIGHLIGHT_FIELD') {
        const el = document.querySelector(`[data-applymate-uid="${CSS.escape(payload.fieldId || '')}"]`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const prevOutline = el.style.outline;
          el.style.outline = '2px solid #4F46E5';
          setTimeout(() => {
            el.style.outline = prevOutline;
          }, 1500);
        }
        sendResponse({ ok: true });
        return;
      }

      sendResponse({ ok: false, error: `Unknown content message: ${type}` });
    })();
    return true;
  });
})(globalThis);
