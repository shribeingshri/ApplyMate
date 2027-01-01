/**
 * ApplyMate Application Tracker
 * Manages user-confirmed job & internship application records.
 */

import { generateId } from './storage-manager.js';

export const APPLICATION_STATUSES = [
  'Interested',
  'Preparing',
  'Applied',
  'Assessment',
  'Interview',
  'Offer',
  'Rejected',
  'Withdrawn'
];

export function createApplicationRecord(input = {}) {
  const now = new Date().toISOString();
  return {
    id: input.id || generateId('app'),
    company: (input.company || '').trim(),
    jobTitle: (input.jobTitle || '').trim(),
    jobUrl: (input.jobUrl || '').trim(),
    website: (input.website || '').trim(),
    appliedDate: input.appliedDate || now.slice(0, 10),
    resumeId: input.resumeId || '',
    resumeName: input.resumeName || '',
    status: APPLICATION_STATUSES.includes(input.status) ? input.status : 'Applied',
    notes: (input.notes || '').trim(),
    followUpDate: input.followUpDate || '',
    updatedAt: now
  };
}

export function filterApplications(applications = [], { query = '', status = 'All' } = {}) {
  const q = query.trim().toLowerCase();
  return applications.filter((app) => {
    if (status && status !== 'All' && app.status !== status) return false;
    if (!q) return true;
    const haystack = [app.company, app.jobTitle, app.website, app.notes, app.resumeName]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function computeTrackerStats(applications = []) {
  const counts = {};
  for (const s of APPLICATION_STATUSES) counts[s] = 0;
  for (const app of applications) {
    if (app.status in counts) counts[app.status] += 1;
  }
  return {
    total: applications.length,
    active: (counts.Applied || 0) + (counts.Assessment || 0) + (counts.Interview || 0),
    offers: counts.Offer || 0,
    counts
  };
}
