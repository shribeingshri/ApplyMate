/**
 * ApplyMate Dynamic Form Observer
 * Watches for newly rendered form fields (multi-step wizards, conditional fields)
 * using debounced MutationObserver without infinite loops.
 */
(function initDynamicObserver(global) {
  const ns = global.__ApplyMateContent || (global.__ApplyMateContent = {});
  let observer = null;
  let debounceTimer = null;
  let isProcessing = false;
  let lastCount = -1;

  function startObserving() {
    if (observer || !document.body) return;

    observer = new MutationObserver((mutations) => {
      if (isProcessing) return;
      const hasAddedElements = mutations.some((m) => m.addedNodes && m.addedNodes.length > 0);
      if (!hasAddedElements) return;

      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        isProcessing = true;
        try {
          const detected = ns.formDetector.detectFormElements(document);
          if (detected.length !== lastCount) {
            lastCount = detected.length;
            chrome.runtime.sendMessage({
              type: 'DYNAMIC_FIELDS_DETECTED',
              payload: { count: detected.length }
            }).catch(() => {});
          }
        } finally {
          isProcessing = false;
        }
      }, 350);
    });

    observer.observe(document.body, { childList: true, subtree: true });
  }

  ns.dynamicObserver = { startObserving };
})(globalThis);
