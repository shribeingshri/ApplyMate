/**
 * ApplyMate Background Message Handler
 * Stateless message routing backed by chrome.storage.local.
 */

import { loadAllData, saveAllData } from '../core/storage-manager.js';
import { calculateProfileCompletion } from '../core/profile-manager.js';
import { evaluateFormFields } from '../core/confidence-engine.js';
import { createApplicationRecord } from '../core/application-tracker.js';
import { generateApplicationAnswer, analyseJobDescription } from '../ai/answer-generator.js';
import {
  checkLocalBackendStatus,
  callApplicationIntelligence,
  searchLocalRAG
} from '../ai/local-backend-client.js';

const PRIVILEGED_TYPES = new Set([
  'GET_STATUS',
  'MATCH_FIELDS',
  'LOG_APPLICATION',
  'AI_GENERATE_ANSWER',
  'AI_ANALYSE_JD',
  'BACKEND_STATUS',
  'BACKEND_AI_INTELLIGENCE',
  'BACKEND_RAG_SEARCH'
]);

function isTrustedExtensionSender(sender) {
  if (!sender) return true; // Direct unit-test invocation without sender
  if (sender.tab) return false; // Content script or webpage tab
  if (typeof chrome !== 'undefined' && chrome.runtime?.id && sender.id && sender.id !== chrome.runtime.id) {
    return false;
  }
  if (sender.url && !sender.url.startsWith('chrome-extension://')) {
    return false;
  }
  return true;
}

export async function handleExtensionMessage(message, sender) {
  if (!message || typeof message !== 'object' || typeof message.type !== 'string') {
    return { ok: false, error: 'Malformed message: expected object with string type.' };
  }

  const { type, payload } = message;
  if (payload !== undefined && (typeof payload !== 'object' || payload === null || Array.isArray(payload))) {
    return { ok: false, error: 'Malformed message payload.' };
  }
  const safePayload = payload || {};

  if (PRIVILEGED_TYPES.has(type) && !isTrustedExtensionSender(sender)) {
    return { ok: false, error: `Access denied: ${type} is restricted to trusted extension contexts.` };
  }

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
      const fields = Array.isArray(safePayload.fields) ? safePayload.fields : [];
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
      const count = Number(safePayload.count || 0);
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
      const record = createApplicationRecord(safePayload);
      data.applications.unshift(record);
      await saveAllData(data);
      return { ok: true, record };
    }

    case 'AI_GENERATE_ANSWER': {
      const data = await loadAllData();
      const result = await generateApplicationAnswer({
        question: safePayload.question || '',
        jobDescription: safePayload.jobDescription || '',
        company: safePayload.company || '',
        role: safePayload.role || '',
        profile: data.profile,
        preferences: data.preferences
      });
      return { ok: true, ...result };
    }

    case 'AI_ANALYSE_JD': {
      const data = await loadAllData();
      const result = await analyseJobDescription({
        jobDescription: safePayload.jobDescription || '',
        profile: data.profile,
        resumes: data.resumes,
        preferences: data.preferences
      });
      return { ok: true, ...result };
    }

    case 'BACKEND_STATUS': {
      const data = await loadAllData();
      return checkLocalBackendStatus(data.preferences);
    }

    case 'BACKEND_AI_INTELLIGENCE': {
      const data = await loadAllData();
      const rawFields = Array.isArray(safePayload.fields) ? safePayload.fields.slice(0, 100) : [];
      const reqBody = {
        job_title: String(safePayload.jobTitle || '').slice(0, 200),
        company: String(safePayload.company || '').slice(0, 200),
        job_description: String(safePayload.jobDescription || '').slice(0, 6000),
        fields: rawFields.map((f) => ({
          field_id: String(f.fieldUid || f.field_id || ''),
          label: String(f.label || f.ariaLabel || f.placeholder || f.name || 'Field').slice(0, 200),
          description: String(f.nearbyText || f.description || '').slice(0, 400),
          field_type: String(f.type || 'text').slice(0, 40),
          context: [f.sectionHeading, f.legend, f.required ? 'required' : ''].filter(Boolean).join(' | ').slice(0, 300)
        })),
        questions: Array.isArray(safePayload.questions) ? safePayload.questions.slice(0, 30).map((q) => String(q).slice(0, 500)) : []
      };
      return callApplicationIntelligence(reqBody, data.preferences);
    }

    case 'BACKEND_RAG_SEARCH': {
      const query = String(safePayload.query || '').trim();
      if (!query) {
        return { ok: false, error: 'Search query cannot be empty.' };
      }
      const data = await loadAllData();
      return searchLocalRAG(
        {
          query: query.slice(0, 500),
          top_k: Math.min(Math.max(Number(safePayload.top_k || 5), 1), 20),
          verified_only: safePayload.verified_only ?? null,
          source_type: safePayload.source_type ?? null
        },
        data.preferences
      );
    }

    default:
      return { ok: false, error: `Unknown message type: ${type}` };
  }
}
