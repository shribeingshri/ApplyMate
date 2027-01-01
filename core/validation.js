/**
 * ApplyMate Validation Utilities
 * Validates profile fields and imported JSON payloads.
 */

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const YEAR_REGEX = /^(19|20)\d{2}$/;
const PHONE_REGEX = /^[+\d\s().-]{7,20}$/;

export function isValidEmail(value) {
  if (!value) return true;
  return EMAIL_REGEX.test(String(value).trim());
}

export function isValidUrl(value) {
  if (!value) return true;
  const trimmed = String(value).trim();
  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isValidPhone(value) {
  if (!value) return true;
  return PHONE_REGEX.test(String(value).trim());
}

export function isValidYear(value) {
  if (!value) return true;
  return YEAR_REGEX.test(String(value).trim());
}

export function validatePersonalInfo(personal = {}) {
  const errors = {};
  if (personal.email && !isValidEmail(personal.email)) {
    errors.email = 'Enter a valid email address.';
  }
  if (personal.phone && !isValidPhone(personal.phone)) {
    errors.phone = 'Enter a valid phone number.';
  }
  if (personal.alternatePhone && !isValidPhone(personal.alternatePhone)) {
    errors.alternatePhone = 'Enter a valid alternate phone number.';
  }
  for (const urlField of ['linkedin', 'github', 'portfolio', 'website']) {
    if (personal[urlField] && !isValidUrl(personal[urlField])) {
      errors[urlField] = `Enter a valid ${urlField} URL.`;
    }
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors
  };
}

export function validateEducationRecord(record = {}) {
  const errors = {};
  if (!record.institution?.trim()) {
    errors.institution = 'Institution name is required.';
  }
  if (record.startYear && !isValidYear(record.startYear)) {
    errors.startYear = 'Enter a valid 4-digit start year.';
  }
  if (record.graduationYear && !isValidYear(record.graduationYear)) {
    errors.graduationYear = 'Enter a valid 4-digit graduation year.';
  }
  if (record.startYear && record.graduationYear && Number(record.graduationYear) < Number(record.startYear)) {
    errors.graduationYear = 'Graduation year cannot be earlier than start year.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors
  };
}

export function validateExperienceRecord(record = {}) {
  const errors = {};
  if (!record.company?.trim()) {
    errors.company = 'Company or organisation name is required.';
  }
  if (!record.designation?.trim()) {
    errors.designation = 'Job title / role is required.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors
  };
}

/**
 * Validate an imported JSON object before overwriting local storage.
 */
export function validateImportPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, error: 'Import file must be a valid JSON object.' };
  }

  const candidate = payload.data && typeof payload.data === 'object' ? payload.data : payload;
  if (!candidate.profile || typeof candidate.profile !== 'object') {
    return { valid: false, error: 'Import file does not contain a valid ApplyMate profile.' };
  }

  // Reject suspicious keys that could indicate non-profile credential dumps
  const forbiddenKeys = ['cookies', 'passwords', 'authTokens', 'sessionStorage'];
  for (const key of forbiddenKeys) {
    if (key in candidate || key in candidate.profile) {
      return { valid: false, error: `Import rejected: unsupported sensitive field "${key}".` };
    }
  }

  const arraySections = ['education', 'experience', 'skills', 'projects', 'certifications', 'achievements'];
  for (const sec of arraySections) {
    if (candidate.profile[sec] !== undefined && !Array.isArray(candidate.profile[sec])) {
      return { valid: false, error: `Invalid format: profile.${sec} must be an array.` };
    }
  }

  return { valid: true, data: candidate };
}
