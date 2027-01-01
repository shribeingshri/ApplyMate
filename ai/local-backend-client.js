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
