/**
 * ApplyMate Profile Manager
 * Helpers for deriving name parts, computing profile completion,
 * and resolving profile values by dot-path.
 */

/**
 * Ensure fullName, firstName, and lastName stay consistent when one is provided.
 */
export function normalisePersonalNames(personal = {}) {
  const copy = { ...personal };
  const full = (copy.fullName || '').trim();
  const first = (copy.firstName || '').trim();
  const middle = (copy.middleName || '').trim();
  const last = (copy.lastName || '').trim();

  if (!full && (first || last)) {
    copy.fullName = [first, middle, last].filter(Boolean).join(' ');
  } else if (full && (!first || !last)) {
    const parts = full.split(/\s+/).filter(Boolean);
    if (!first && parts.length >= 1) copy.firstName = parts[0];
    if (!last && parts.length >= 2) copy.lastName = parts[parts.length - 1];
    if (!middle && parts.length >= 3) copy.middleName = parts.slice(1, -1).join(' ');
  }

  return copy;
}

/**
 * Compute profile completion percentage (0-100) across core sections.
 */
export function calculateProfileCompletion(profile = {}, resumes = []) {
  const personal = normalisePersonalNames(profile.personal || {});
  const checks = [
    { weight: 10, filled: Boolean(personal.fullName || (personal.firstName && personal.lastName)) },
    { weight: 10, filled: Boolean(personal.email) },
    { weight: 10, filled: Boolean(personal.phone) },
    { weight: 8, filled: Boolean(personal.city && personal.country) },
    { weight: 7, filled: Boolean(personal.linkedin || personal.github || personal.portfolio) },
    { weight: 15, filled: Array.isArray(profile.education) && profile.education.length > 0 },
    { weight: 12, filled: Array.isArray(profile.experience) && profile.experience.length > 0 },
    { weight: 10, filled: Array.isArray(profile.skills) && profile.skills.length > 0 },
    { weight: 8, filled: Array.isArray(profile.projects) && profile.projects.length > 0 },
    { weight: 5, filled: Boolean(profile.additional?.careerObjective || profile.additional?.workPreference || profile.additional?.languages?.length) },
    { weight: 5, filled: Array.isArray(resumes) && resumes.length > 0 }
  ];

  const totalWeight = checks.reduce((sum, c) => sum + c.weight, 0);
  const earned = checks.reduce((sum, c) => sum + (c.filled ? c.weight : 0), 0);
  return Math.round((earned / totalWeight) * 100);
}

/**
 * Resolve a dot-path like "personal.email", "education.0.institution", "skills.list",
 * or "additional.custom:portfolio_password" against a user's profile.
 */
export function resolveProfileValue(profile = {}, path = '') {
  if (!path || !profile) return '';

  const p = { ...profile, personal: normalisePersonalNames(profile.personal || {}) };

  if (path === 'skills.list') {
    const skills = Array.isArray(p.skills) ? p.skills : [];
    const preferred = skills.filter((s) => s.preferred).map((s) => s.name);
    const all = skills.map((s) => (typeof s === 'string' ? s : s.name)).filter(Boolean);
    return (preferred.length > 0 ? preferred : all).join(', ');
  }

  if (path === 'additional.languages') {
    const langs = p.additional?.languages;
    return Array.isArray(langs) ? langs.join(', ') : (langs || '');
  }

  if (path === 'additional.interests') {
    const items = p.additional?.interests;
    return Array.isArray(items) ? items.join(', ') : (items || '');
  }

  if (path === 'additional.preferredDomains') {
    const items = p.additional?.preferredDomains;
    return Array.isArray(items) ? items.join(', ') : (items || '');
  }

  if (path.startsWith('additional.custom:')) {
    const key = path.slice('additional.custom:'.length).toLowerCase();
    const customFields = p.additional?.customFields || [];
    const found = customFields.find((cf) => (cf.label || '').trim().toLowerCase() === key);
    return found?.value || '';
  }

  // Handle "experience.current.company" -> currentlyWorking or first experience
  if (path.startsWith('experience.current.')) {
    const prop = path.slice('experience.current.'.length);
    const exps = Array.isArray(p.experience) ? p.experience : [];
    const current = exps.find((e) => e.currentlyWorking) || exps[0];
    return current?.[prop] || '';
  }

  // Handle "education.latest.<prop>" -> first/most recent education
  if (path.startsWith('education.latest.')) {
    const prop = path.slice('education.latest.'.length);
    const edus = Array.isArray(p.education) ? p.education : [];
    const latest = edus[0];
    return latest?.[prop] || '';
  }

  // Handle "projects.latest.<prop>" -> first/most recent project
  if (path.startsWith('projects.latest.')) {
    const prop = path.slice('projects.latest.'.length);
    const projects = Array.isArray(p.projects) ? p.projects : [];
    const latest = projects[0];
    if (!latest) return '';
    if (prop === 'technologies' && Array.isArray(latest.technologies)) {
      return latest.technologies.join(', ');
    }
    return latest?.[prop] || '';
  }

  const parts = path.split('.');
  let cur = p;
  for (const part of parts) {
    if (cur == null) return '';
    cur = cur[part];
  }

  if (Array.isArray(cur)) return cur.join(', ');
  if (cur == null) return '';
  return String(cur);
}
