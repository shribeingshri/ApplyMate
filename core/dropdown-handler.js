/**
 * ApplyMate Dropdown & Option Matcher
 * Matches saved profile values against <select> or custom dropdown options
 * using exact, normalised, and controlled semantic synonym matching.
 */

import { normaliseLabel } from './value-normaliser.js';

const SYNONYM_GROUPS = [
  ['bachelor of engineering', 'b e', 'be', 'bachelor of technology', 'b tech', 'btech', 'bachelor s degree', 'bachelors degree', 'undergraduate'],
  ['master of technology', 'm tech', 'mtech', 'master of engineering', 'm e', 'me', 'master of science', 'm sc', 'msc', 'masters degree', 'postgraduate'],
  ['bachelor of science', 'b sc', 'bsc', 'b s', 'bs'],
  ['bachelor of computer applications', 'bca'],
  ['master of computer applications', 'mca'],
  ['india', 'in', 'ind', 'bharat'],
  ['united states', 'united states of america', 'usa', 'us', 'u s a'],
  ['united kingdom', 'uk', 'u k', 'great britain', 'britain'],
  ['male', 'm', 'man'],
  ['female', 'f', 'woman'],
  ['non binary', 'nonbinary', 'other'],
  ['yes', 'true', 'y', 'willing', 'open to relocate'],
  ['no', 'false', 'n', 'not willing'],
  ['full time', 'fulltime', 'permanent'],
  ['part time', 'parttime'],
  ['internship', 'intern'],
  ['remote', 'work from home', 'wfh'],
  ['hybrid', 'flexible'],
  ['on site', 'onsite', 'in office', 'office']
];

function findSynonymGroup(normText) {
  for (const group of SYNONYM_GROUPS) {
    if (group.includes(normText)) return group;
  }
  return null;
}

/**
 * Find the best matching option from [{ value, text }] for a targetValue.
 * Returns { option, matchType } or null if no safe match exists.
 */
export function matchDropdownOption(targetValue, options = []) {
  if (!targetValue || !Array.isArray(options) || options.length === 0) return null;

  const targetStr = String(targetValue).trim();
  const targetLower = targetStr.toLowerCase();
  const targetNorm = normaliseLabel(targetStr);

  // Filter out placeholder options like "Select...", "-- Choose --"
  const validOptions = options.filter((opt) => {
    const t = (opt.text || '').trim().toLowerCase();
    const v = (opt.value || '').trim().toLowerCase();
    if (!t && !v) return false;
    if (/^(select|choose|pick|--|please select)/.test(t) && !v) return false;
    return true;
  });

  // 1. Exact match (text or value)
  for (const opt of validOptions) {
    if ((opt.text || '').trim().toLowerCase() === targetLower || (opt.value || '').trim().toLowerCase() === targetLower) {
      return { option: opt, matchType: 'exact' };
    }
  }

  // 2. Normalised match
  for (const opt of validOptions) {
    if (normaliseLabel(opt.text || '') === targetNorm || normaliseLabel(opt.value || '') === targetNorm) {
      return { option: opt, matchType: 'normalised' };
    }
  }

  // 3. Controlled semantic synonym match
  const targetGroup = findSynonymGroup(targetNorm);
  if (targetGroup) {
    for (const opt of validOptions) {
      const optNorm = normaliseLabel(opt.text || '');
      if (targetGroup.includes(optNorm)) {
        return { option: opt, matchType: 'semantic' };
      }
    }
  }

  return null;
}
