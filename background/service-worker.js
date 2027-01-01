/**
 * ApplyMate Background Service Worker (Manifest V3)
 * Ephemeral, storage-backed coordinator.
 */

import { loadAllData } from '../core/storage-manager.js';
import { handleExtensionMessage } from './message-handler.js';

chrome.runtime.onInstalled.addListener(async () => {
  await loadAllData();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      const result = await handleExtensionMessage(message, sender);
      sendResponse(result);
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || 'Internal extension error' });
    }
  })();
  return true; // Keep message channel open for async response
});
