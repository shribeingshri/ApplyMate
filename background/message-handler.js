/**
 * ApplyMate Background Message Handler
 * Stateless message routing backed by chrome.storage.local.
 */

import { loadAllData, saveAllData } from '../core/storage-manager.js';
import { calculateProfileCompletion } from '../core/profile-manager.js';
import { evaluateFormFields } from '../core/confidence-engine.js';
import { createApplicationRecord } from '../core/application-tracker.js';
import { generateApplicationAnswer, analyseJobDescription } from '../ai/answer-generator.js';

export async function handleExtensionMessage(message, sender) {
  const { type, payload = {} } = message || {};

  switch (type) {
    case 'GET_STATUS': {
      const data = await loadAllData();
      const completion = calculateProfileCompletion(data.profile, data.resumes);
      const defaultResume = data.resumes.find((r) => r.id === data.preferences?.defaultResumeId) ||
        data.resumes.find((r) => r.isDefault) ||
        data.resumes[0] ||
        null;

      return {
        ok: true,
        profileName: data.profile?.personal?.fullName || data.profile?.personal?.firstName || 'Not Configured',
        completion,
        defaultResume: defaultResume ? { id: defaultResume.id, name: defaultResume.name, domain: defaultResume.domain, fileName: defaultResume.fileName } : null,
        resumes: data.resumes.map((r) => ({ id: r.id, name: r.name, domain: r.domain, fileName: r.fileName, isDefault: r.isDefault })),
        preferences: {
          autoDetectForms: data.preferences?.autoDetectForms ?? true,
          autoFillThreshold: data.preferences?.autoFillThreshold ?? 90,
          suggestThreshold: data.preferences?.suggestThreshold ?? 70,
          allowAI: Boolean(data.preferences?.allowAI && data.preferences?.aiConsentGiven)
        }
      };
    }

    case 'MATCH_FIELDS': {
      const data = await loadAllData();
      const fields = Array.isArray(payload.fields) ? payload.fields : [];
      const matches = evaluateFormFields(fields, data.profile, data.preferences);
      const defaultResume = data.resumes.find((r) => r.id === data.preferences?.defaultResumeId) ||
        data.resumes.find((r) => r.isDefault) ||
        data.resumes[0] ||
        null;

      return {
        ok: true,
        matches,
        recommendedResume: defaultResume
          ? { id: defaultResume.id, name: defaultResume.name, domain: defaultResume.domain, fileName: defaultResume.fileName }
          : null
      };
    }

    case 'DYNAMIC_FIELDS_DETECTED': {
      const count = Number(payload.count || 0);
      if (sender?.tab?.id && typeof chrome !== 'undefined' && chrome.action?.setBadgeText) {
        await chrome.action.setBadgeText({
          tabId: sender.tab.id,
          text: count > 0 ? String(count) : ''
        });
        await chrome.action.setBadgeBackgroundColor({
          tabId: sender.tab.id,
          color: '#4F46E5'
        });
      }
      return { ok: true };
    }

    case 'LOG_APPLICATION': {
      const data = await loadAllData();
      const record = createApplicationRecord(payload);
      data.applications.unshift(record);
      await saveAllData(data);
      return { ok: true, record };
    }

    case 'AI_GENERATE_ANSWER': {
      const data = await loadAllData();
      const result = await generateApplicationAnswer({
        question: payload.question || '',
        jobDescription: payload.jobDescription || '',
        company: payload.company || '',
        role: payload.role || '',
        profile: data.profile,
        preferences: data.preferences
      });
      return { ok: true, ...result };
    }

    case 'AI_ANALYSE_JD': {
      const data = await loadAllData();
      const result = await analyseJobDescription({
        jobDescription: payload.jobDescription || '',
        profile: data.profile,
        resumes: data.resumes,
        preferences: data.preferences
      });
      return { ok: true, ...result };
    }

    default:
      return { ok: false, error: `Unknown message type: ${type}` };
  }
}
