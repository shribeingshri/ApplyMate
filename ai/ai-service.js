/**
 * ApplyMate AI Service
 * Handles optional, user-consented HTTPS calls to an LLM API.
 * Disabled by default; never hardcodes API keys.
 */

export function isAIConfigured(preferences = {}) {
  if (!preferences.allowAI || !preferences.aiConsentGiven) {
    return { ok: false, reason: 'AI integration is disabled or user consent has not been granted.' };
  }
  const endpoint = (preferences.aiEndpoint || '').trim();
  if (!endpoint || !endpoint.startsWith('https://')) {
    return { ok: false, reason: 'A valid HTTPS AI endpoint URL is required.' };
  }
  const apiKey = (preferences.aiApiKey || '').trim();
  if (!apiKey) {
    return { ok: false, reason: 'No AI API key configured in Settings.' };
  }
  return { ok: true, endpoint, apiKey, model: preferences.aiModel || 'gpt-4o-mini' };
}

export async function callLLM({ systemPrompt, userPrompt, preferences = {}, fetchFn = globalThis.fetch }) {
  const config = isAIConfigured(preferences);
  if (!config.ok) {
    throw new Error(config.reason);
  }
  if (typeof fetchFn !== 'function') {
    throw new Error('Fetch API unavailable in this environment.');
  }

  const response = await fetchFn(config.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.3,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    })
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`AI service returned HTTP ${response.status}${errText ? `: ${errText.slice(0, 160)}` : ''}`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('AI service returned an empty response.');
  }
  return content.trim();
}
