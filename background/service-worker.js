/**
 * ApplyMate Background Service Worker (Manifest V3)
 * Ephemeral, storage-backed coordinator.
 */

import { loadAllData } from '../core/storage-manager.js';
import { handleExtensionMessage } from './message-handler.js';

export async function enforceTrustedStorageAccess() {
  if (typeof chrome !== 'undefined' && chrome.storage?.local?.setAccessLevel) {
    try {
      await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

const storageAccessReady = enforceTrustedStorageAccess();

if (typeof chrome !== 'undefined' && chrome.runtime?.onInstalled && chrome.runtime?.onMessage) {
  chrome.runtime.onInstalled.addListener(async () => {
    await storageAccessReady;
    await enforceTrustedStorageAccess();
    await loadAllData();
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    (async () => {
      try {
        await storageAccessReady;
        const result = await handleExtensionMessage(message, sender);
        sendResponse(result);
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Internal extension error' });
      }
    })();
    return true; // Keep message channel open for async response
  });
}
