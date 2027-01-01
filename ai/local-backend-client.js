/**
 * ApplyMate Local Backend Client
 * Privileged-context client (background / dashboard only; never exposed to content scripts).
 * Communicates strictly with local FastAPI at 127.0.0.1:8765.
 */

export const DEFAULT_LOCAL_BACKEND_URL = 'http://127.0.0.1:8765';

function normaliseBaseUrl(url = DEFAULT_LOCAL_BACKEND_URL) {
  const trimmed = String(url || DEFAULT_LOCAL_BACKEND_URL).trim().replace(/\/+$/, '');
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(trimmed)) {
    throw new Error('Local backend URL must point to 127.0.0.1 or localhost.');
  }
  return trimmed;
}

async function requestLocal(
  path,
  { method = 'GET', token = '', body = null, baseUrl = DEFAULT_LOCAL_BACKEND_URL, timeoutMs = 8000, fetchFn = globalThis.fetch } = {}
) {
  if (typeof fetchFn !== 'function') {
    return { ok: false, state: 'error', error: 'Fetch API unavailable.' };
  }

  let safeBase;
  try {
    safeBase = normaliseBaseUrl(baseUrl);
  } catch (err) {
    return { ok: false, state: 'error', error: err.message };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = {};
    if (token) headers['X-ApplyMate-Token'] = token.trim();
    if (body !== null) headers['Content-Type'] = 'application/json';

    const resp = await fetchFn(`${safeBase}${path}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });

    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        state: 'auth_error',
        status: resp.status,
        error: 'Authentication failed. Check your X-ApplyMate-Token in Settings.'
      };
    }

    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      return {
        ok: false,
        state: 'error',
        status: resp.status,
        error: `Backend error (${resp.status})${detail ? `: ${detail.slice(0, 140)}` : ''}`
      };
    }

    const data = await resp.json();
    return { ok: true, state: 'connected', data };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { ok: false, state: 'timeout', error: 'Local backend request timed out.' };
    }
    return {
      ok: false,
      state: 'offline',
      error: 'Local backend is not running on 127.0.0.1:8765.'
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkLocalBackendStatus(preferences = {}, fetchFn = globalThis.fetch) {
  const baseUrl = preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL;
  const token = preferences.localBackendToken || '';

  const health = await requestLocal('/health', { baseUrl, timeoutMs: 3000, fetchFn });
  if (!health.ok) {
    return { ...health, health: null, statusData: null };
  }

  if (!token.trim()) {
    return {
      ok: false,
      state: 'auth_error',
      error: 'Backend is running, but no local auth token is configured in Settings.',
      health: health.data,
      statusData: null
    };
  }

  const status = await requestLocal('/api/status', { baseUrl, token, timeoutMs: 5000, fetchFn });
  if (!status.ok) {
    return { ...status, health: health.data, statusData: null };
  }

  return {
    ok: true,
    state: 'connected',
    health: health.data,
    statusData: status.data
  };
}

export async function callApplicationIntelligence(payload, preferences = {}, fetchFn = globalThis.fetch) {
  return requestLocal('/api/ai/application-intelligence', {
    method: 'POST',
    baseUrl: preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL,
    token: preferences.localBackendToken || '',
    body: payload,
    timeoutMs: 90000,
    fetchFn
  });
}

export async function searchLocalRAG(payload, preferences = {}, fetchFn = globalThis.fetch) {
  return requestLocal('/api/rag/search', {
    method: 'POST',
    baseUrl: preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL,
    token: preferences.localBackendToken || '',
    body: payload,
    timeoutMs: 15000,
    fetchFn
  });
}

export async function uploadResumeToBackend(file, preferences = {}, fetchFn = globalThis.fetch) {
  let safeBase;
  try {
    safeBase = normaliseBaseUrl(preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL);
  } catch (err) {
    return { ok: false, state: 'error', error: err.message };
  }
  const token = (preferences.localBackendToken || '').trim();
  if (!token) return { ok: false, state: 'auth_error', error: 'Missing local auth token.' };

  const fd = new FormData();
  fd.append('file', file);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);
  try {
    const resp = await fetchFn(`${safeBase}/api/ingest/resume`, {
      method: 'POST',
      headers: { 'X-ApplyMate-Token': token },
      body: fd,
      signal: controller.signal
    });
    if (resp.status === 401 || resp.status === 403) {
      return { ok: false, state: 'auth_error', error: 'Authentication failed.' };
    }
    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      return { ok: false, state: 'error', error: `Upload failed (${resp.status})${detail ? `: ${detail.slice(0, 140)}` : ''}` };
    }
    return { ok: true, state: 'connected', data: await resp.json() };
  } catch (err) {
    return { ok: false, state: err?.name === 'AbortError' ? 'timeout' : 'offline', error: err?.message || 'Upload failed' };
  } finally {
    clearTimeout(timer);
  }
}

export async function listBackendDocuments(docType = '', preferences = {}, fetchFn = globalThis.fetch) {
  const qs = docType ? `?doc_type=${encodeURIComponent(docType)}` : '';
  return requestLocal(`/api/documents${qs}`, {
    baseUrl: preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL,
    token: preferences.localBackendToken || '',
    fetchFn
  });
}

export async function deleteBackendDocument(docId, deleteFacts = true, preferences = {}, fetchFn = globalThis.fetch) {
  return requestLocal(`/api/documents/${encodeURIComponent(docId)}?delete_facts=${deleteFacts ? 'true' : 'false'}`, {
    method: 'DELETE',
    baseUrl: preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL,
    token: preferences.localBackendToken || '',
    fetchFn
  });
}

export async function ingestGitHubToBackend(username, maxRepos = 8, preferences = {}, fetchFn = globalThis.fetch) {
  return requestLocal('/api/ingest/github', {
    method: 'POST',
    baseUrl: preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL,
    token: preferences.localBackendToken || '',
    body: { username, max_repos: maxRepos },
    timeoutMs: 120000,
    fetchFn
  });
}

export async function listGitHubReposFromBackend(username = '', preferences = {}, fetchFn = globalThis.fetch) {
  const qs = username ? `?username=${encodeURIComponent(username)}` : '';
  return requestLocal(`/api/github/repos${qs}`, {
    baseUrl: preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL,
    token: preferences.localBackendToken || '',
    fetchFn
  });
}

export async function listBackendFacts({ category = '', verifiedOnly = false } = {}, preferences = {}, fetchFn = globalThis.fetch) {
  const params = new URLSearchParams();
  if (category) params.set('category', category);
  if (verifiedOnly) params.set('verified_only', 'true');
  const qs = params.toString() ? `?${params.toString()}` : '';
  return requestLocal(`/api/kb/facts${qs}`, {
    baseUrl: preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL,
    token: preferences.localBackendToken || '',
    fetchFn
  });
}

export async function createBackendFact(payload, preferences = {}, fetchFn = globalThis.fetch) {
  return requestLocal('/api/kb/facts', {
    method: 'POST',
    baseUrl: preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL,
    token: preferences.localBackendToken || '',
    body: payload,
    timeoutMs: 20000,
    fetchFn
  });
}

export async function updateBackendFact(factId, payload, preferences = {}, fetchFn = globalThis.fetch) {
  return requestLocal(`/api/kb/facts/${encodeURIComponent(factId)}`, {
    method: 'PATCH',
    baseUrl: preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL,
    token: preferences.localBackendToken || '',
    body: payload,
    timeoutMs: 20000,
    fetchFn
  });
}

export async function deleteBackendFact(factId, preferences = {}, fetchFn = globalThis.fetch) {
  return requestLocal(`/api/kb/facts/${encodeURIComponent(factId)}`, {
    method: 'DELETE',
    baseUrl: preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL,
    token: preferences.localBackendToken || '',
    fetchFn
  });
}

export async function bulkVerifyBackendFacts(factIds, preferences = {}, fetchFn = globalThis.fetch) {
  return requestLocal('/api/kb/facts/bulk-verify', {
    method: 'POST',
    baseUrl: preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL,
    token: preferences.localBackendToken || '',
    body: { fact_ids: factIds },
    fetchFn
  });
}

export async function reindexBackendRAG(preferences = {}, fetchFn = globalThis.fetch) {
  return requestLocal('/api/rag/reindex', {
    method: 'POST',
    baseUrl: preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL,
    token: preferences.localBackendToken || '',
    timeoutMs: 60000,
    fetchFn
  });
}

export async function exportBackendKB(preferences = {}, fetchFn = globalThis.fetch) {
  return requestLocal('/api/kb/export', {
    baseUrl: preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL,
    token: preferences.localBackendToken || '',
    fetchFn
  });
}

export async function resetBackendKB(preferences = {}, fetchFn = globalThis.fetch) {
  return requestLocal('/api/kb/reset', {
    method: 'DELETE',
    baseUrl: preferences.localBackendUrl || DEFAULT_LOCAL_BACKEND_URL,
    token: preferences.localBackendToken || '',
    fetchFn
  });
}
