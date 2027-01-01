/**
 * ApplyMate Confidence Engine
 * Evaluates ranked field candidates, detects ambiguity, resolves profile values,
 * and classifies fields into auto / review / manual / file / missing.
 */

import { rankFieldCandidates } from './field-matcher.js';
import { resolveProfileValue } from './profile-manager.js';

export const DEFAULT_THRESHOLDS = {
  autoFillThreshold: 90,
  suggestThreshold: 70
};

/**
 * Evaluate all detected form fields against a user's profile and preferences.
 * @param {Array<object>} fields - Detected field descriptors from content script
 * @param {object} profile - User profile object
 * @param {object} preferences - User preferences (thresholds, etc.)
 * @returns {Array<object>} Match results ready for review or autofill
 */
export function evaluateFormFields(fields = [], profile = {}, preferences = {}) {
  const autoThreshold = Number(preferences.autoFillThreshold ?? DEFAULT_THRESHOLDS.autoFillThreshold);
  const suggestThreshold = Number(preferences.suggestThreshold ?? DEFAULT_THRESHOLDS.suggestThreshold);
  const customFields = profile?.additional?.customFields || [];

  return fields.map((field) => {
    const candidates = rankFieldCandidates(field, customFields);

    if (candidates.length === 0) {
      return {
        fieldId: field.fieldUid,
        fieldLabel: field.label || field.placeholder || field.name || field.id || 'Unknown Field',
        fieldType: field.type || 'text',
        matchedKey: null,
        matchedLabel: null,
        value: '',
        confidence: 0,
        status: 'manual',
        reason: 'No confident profile match found',
        hasExistingValue: Boolean(field.currentValue)
      };
    }

    const top = candidates[0];
    const second = candidates[1];

    // Ambiguity penalty if two unrelated keys score very closely
    let finalScore = top.score;
    const reasons = [...top.reasons];
    if (second && top.score - second.score <= 5 && second.score >= 70) {
      finalScore = Math.max(50, finalScore - 15);
      reasons.push(`ambiguous with ${second.label}`);
    }

    // Special case: resume file upload
    if (top.key === 'resume.upload') {
      return {
        fieldId: field.fieldUid,
        fieldLabel: field.label || field.name || 'Resume Upload',
        fieldType: 'file',
        matchedKey: 'resume.upload',
        matchedLabel: 'Resume Attachment',
        value: '',
        confidence: finalScore,
        status: 'file',
        reason: 'File upload requires manual user selection due to Chrome security',
        hasExistingValue: Boolean(field.currentValue)
      };
    }

    const resolvedValue = resolveProfileValue(profile, top.key);

    if (!resolvedValue) {
      return {
        fieldId: field.fieldUid,
        fieldLabel: field.label || field.placeholder || field.name || field.id || top.label,
        fieldType: field.type || 'text',
        matchedKey: top.key,
        matchedLabel: top.label,
        value: '',
        confidence: finalScore,
        status: 'missing',
        reason: `Matched ${top.label}, but no value is saved in your profile`,
        hasExistingValue: Boolean(field.currentValue)
      };
    }

    let status = 'manual';
    if (finalScore >= autoThreshold) {
      status = 'auto';
    } else if (finalScore >= suggestThreshold) {
      status = 'review';
    }

    return {
      fieldId: field.fieldUid,
      fieldLabel: field.label || field.placeholder || field.name || field.id || top.label,
      fieldType: field.type || 'text',
      matchedKey: top.key,
      matchedLabel: top.label,
      value: resolvedValue,
      confidence: finalScore,
      status,
      reason: reasons.join(' · '),
      hasExistingValue: Boolean(field.currentValue)
    };
  });
}
