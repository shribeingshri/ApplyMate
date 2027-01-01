/**
 * ApplyMate Value & Label Normaliser
 * Normalises field labels, abbreviations, and profile values.
 */

const ABBREVIATIONS = [
  [/\bno\.?\b/g, 'number'],
  [/\bnum\b/g, 'number'],
  [/\bdept\.?\b/g, 'department'],
  [/\buniv\.?\b/g, 'university'],
  [/\bgrad\.?\b/g, 'graduation'],
  [/\bdob\b/g, 'date of birth'],
  [/\bexp\.?\b/g, 'experience'],
  [/\baddr\.?\b/g, 'address'],
  [/\btel\.?\b/g, 'telephone'],
  [/\bmob\.?\b/g, 'mobile'],
  [/\bgpa\b/g, 'cgpa'],
  [/\bpct\.?\b/g, 'percentage'],
  [/\bzip\b/g, 'postal code'],
  [/\bpincode\b/g, 'pin code'],
  [/\bpin\b/g, 'pin code'],
  [/\bctc\b/g, 'salary'],
  [/\borg\.?\b/g, 'organisation'],
  [/\binfo\b/g, 'information'],
  [/\bfname\b/g, 'first name'],
  [/\blname\b/g, 'last name'],
  [/\bmname\b/g, 'middle name'],
  [/\bdesc\.?\b/g, 'description'],
  [/\bgit hub\b/g, 'github'],
  [/\blinked in\b/g, 'linkedin'],
  [/\be mail\b/g, 'email']
];

/**
 * Normalise a raw field label, name, placeholder, or aria-label into clean lowercase tokens.
 */
export function normaliseLabel(raw = '') {
  if (!raw) return '';
  let text = String(raw)
    // Split camelCase and PascalCase: "firstName" -> "first Name"
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    // Replace separators with spaces
    .replace(/[_/\\|.-]+/g, ' ')
    .toLowerCase()
    // Remove required asterisks and brackets
    .replace(/[*()[\]{}:?!,;"'`~@#$%^&+=<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  for (const [pattern, replacement] of ABBREVIATIONS) {
    text = text.replace(pattern, replacement);
  }

  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Tokenise a normalised string into unique meaningful words.
 */
export function tokenise(raw = '') {
  const stopWords = new Set(['the', 'a', 'an', 'of', 'for', 'in', 'to', 'your', 'please', 'enter', 'select', 'provide', 'is', 'are', 'or', 'and', 'with']);
  return normaliseLabel(raw)
    .split(' ')
    .filter((w) => w.length > 0 && !stopWords.has(w));
}

export function normaliseUrlValue(value = '') {
  const trimmed = String(value).trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function normaliseDateValue(value = '', targetType = 'text') {
  const trimmed = String(value).trim();
  if (!trimmed) return '';
  if (targetType === 'date') {
    // Convert YYYY-MM-DD or MM/DD/YYYY to YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
  }
  return trimmed;
}

export function normaliseYearValue(value = '') {
  const match = String(value).match(/(19|20)\d{2}/);
  return match ? match[0] : String(value).trim();
}
