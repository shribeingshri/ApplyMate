/**
 * ApplyMate Dashboard Router & State Coordinator
 */

import { loadAllData, saveAllData } from '../core/storage-manager.js';
import { calculateProfileCompletion } from '../core/profile-manager.js';
import { computeTrackerStats } from '../core/application-tracker.js';
import { renderPersonalSection } from './sections/personal.js';
import { renderEducationSection } from './sections/education.js';
import { renderExperienceSection } from './sections/experience.js';
import { renderSkillsSection } from './sections/skills.js';
import { renderProjectsSection } from './sections/projects.js';
import { renderCertificationsSection } from './sections/certifications.js';
import { renderResumesSection } from './sections/resumes.js';
import { renderTrackerSection } from './sections/tracker.js';
import { renderSettingsSection } from './sections/settings.js';
import { renderPrivacySection } from './sections/privacy.js';
import { renderAiKbSection } from './sections/ai-kb.js';

const SECTION_TITLES = {
  overview: 'Overview',
  'ai-kb': 'AI & Knowledge Base',
  personal: 'Personal Information',
  education: 'Education',
  experience: 'Professional Experience',
  skills: 'Skills Database',
  projects: 'Projects',
  certifications: 'Certifications & Achievements',
  resumes: 'Resume Manager',
  tracker: 'Application History',
  settings: 'Settings & Optional AI',
  privacy: 'Privacy & Security'
};

let appData = null;
let currentSection = 'overview';
let hasUnsavedChanges = false;

const container = document.getElementById('section-container');
const titleEl = document.getElementById('section-title');
const saveToast = document.getElementById('save-toast');
const completionEl = document.getElementById('sidebar-completion');
const completionBarEl = document.getElementById('sidebar-completion-bar');
const unsavedBadge = document.getElementById('unsaved-badge');

function showToast(msg = 'Saved') {
  saveToast.textContent = msg;
  saveToast.classList.remove('hidden');
  setTimeout(() => saveToast.classList.add('hidden'), 2200);
}

function setUnsaved(flag) {
  hasUnsavedChanges = flag;
  unsavedBadge.style.display = flag ? 'inline-flex' : 'none';
}

function updateSidebarCompletion() {
  const pct = calculateProfileCompletion(appData.profile, appData.resumes);
  completionEl.textContent = `${pct}%`;
  completionBarEl.style.width = `${pct}%`;
  document.documentElement.dataset.theme = appData.preferences?.theme || 'system';
}

async function commitData(message = 'Saved') {
  appData = await saveAllData(appData);
  setUnsaved(false);
  updateSidebarCompletion();
  showToast(message);
}

function renderOverview(root, data, navigate) {
  const pct = calculateProfileCompletion(data.profile, data.resumes);
  const trackerStats = computeTrackerStats(data.applications);

  root.innerHTML = `
    <div class="stats-grid">
      <div class="card stat-card">
        <span class="muted">Profile Completion</span>
        <strong class="stat-num">${pct}%</strong>
      </div>
      <div class="card stat-card">
        <span class="muted">Saved Resumes</span>
        <strong class="stat-num">${data.resumes.length}</strong>
      </div>
      <div class="card stat-card">
        <span class="muted">Tracked Applications</span>
        <strong class="stat-num">${trackerStats.total}</strong>
      </div>
      <div class="card stat-card">
        <span class="muted">Active Interviews / Offers</span>
        <strong class="stat-num">${trackerStats.active + trackerStats.offers}</strong>
      </div>
    </div>

    <div class="card" style="margin-bottom: 16px;">
      <h3 style="margin-top:0;">Welcome to ApplyMate</h3>
      <p class="muted">Enter your details once, keep everything stored locally on your device, and let ApplyMate detect, match, and review fields on any job or internship portal.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px;">
        <button class="btn btn-primary" data-go="personal">Edit Personal Info</button>
        <button class="btn btn-secondary" data-go="education">Add Education</button>
        <button class="btn btn-secondary" data-go="resumes">Manage Resumes</button>
        <button class="btn btn-secondary" data-go="tracker">View Applications</button>
      </div>
    </div>
  `;

  root.querySelectorAll('[data-go]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.go));
  });
}

function renderSection(section) {
  currentSection = section in SECTION_TITLES ? section : 'overview';
  titleEl.textContent = SECTION_TITLES[currentSection];

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.section === currentSection);
  });

  const ctx = {
    data: appData,
    save: commitData,
    markUnsaved: () => setUnsaved(true),
    rerender: () => renderSection(currentSection),
    navigate: (target) => switchSection(target)
  };

  switch (currentSection) {
    case 'overview':
      renderOverview(container, appData, switchSection);
      break;
    case 'ai-kb':
      renderAiKbSection(container, ctx);
      break;
    case 'personal':
      renderPersonalSection(container, ctx);
      break;
    case 'education':
      renderEducationSection(container, ctx);
      break;
    case 'experience':
      renderExperienceSection(container, ctx);
      break;
    case 'skills':
      renderSkillsSection(container, ctx);
      break;
    case 'projects':
      renderProjectsSection(container, ctx);
      break;
    case 'certifications':
      renderCertificationsSection(container, ctx);
      break;
    case 'resumes':
      renderResumesSection(container, ctx);
      break;
    case 'tracker':
      renderTrackerSection(container, ctx);
      break;
    case 'settings':
      renderSettingsSection(container, ctx);
      break;
    case 'privacy':
      renderPrivacySection(container);
      break;
  }
}

function switchSection(section) {
  if (hasUnsavedChanges) {
    const proceed = window.confirm('You have unsaved changes in this section. Leave without saving?');
    if (!proceed) return;
    setUnsaved(false);
  }
  window.location.hash = section;
  renderSection(section);
}

window.addEventListener('beforeunload', (e) => {
  if (hasUnsavedChanges) {
    e.preventDefault();
    e.returnValue = '';
  }
});

async function init() {
  appData = await loadAllData();
  updateSidebarCompletion();

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchSection(btn.dataset.section));
  });

  const initialHash = window.location.hash.replace('#', '');
  renderSection(initialHash || 'overview');
}

init();
