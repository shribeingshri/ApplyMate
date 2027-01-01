/**
 * ApplyMate Popup Controller (Phase 8: Local AI Backend Integration)
 */

import { loadAllData } from '../core/storage-manager.js';

const CONTENT_FILES = [
  'content/dom-utils.js',
  'content/form-detector.js',
  'content/field-analyser.js',
  'content/form-filler.js',
  'content/dynamic-form-observer.js',
  'content/content.js'
];

let currentTabId = null;
let currentUrl = '';
let currentHostname = '';
let currentTitle = '';
let scannedFields = [];
let scannedJobContext = { jobTitle: '', company: '', jobDescription: '' };
let currentMatches = [];
let availableResumes = [];
let aiEnabled = false;
let backendState = 'offline';

const els = {
  profileName: document.getElementById('profile-name'),
  completionText: document.getElementById('completion-text'),
  completionBar: document.getElementById('completion-bar'),
  backendPill: document.getElementById('backend-status-pill'),
  siteHostname: document.getElementById('site-hostname'),
  statDetected: document.getElementById('stat-detected'),
  statMatched: document.getElementById('stat-matched'),
  statReview: document.getElementById('stat-review'),
  statusBanner: document.getElementById('status-banner'),
  resumeSelectBox: document.getElementById('resume-select-box'),
  resumeSelect: document.getElementById('popup-resume-select'),
  autofillBtn: document.getElementById('autofill-btn'),
  localAiBtn: document.getElementById('local-ai-btn'),
  reviewBtn: document.getElementById('review-btn'),
  rescanBtn: document.getElementById('rescan-btn'),
  reviewPanel: document.getElementById('review-panel'),
  reviewList: document.getElementById('review-list'),
  fillApprovedBtn: document.getElementById('fill-approved-btn'),
  logAppBtn: document.getElementById('log-app-btn'),
  openSettingsBtn: document.getElementById('open-settings-btn')
};

function showBanner(msg, variant = 'info') {
  els.statusBanner.textContent = msg;
  els.statusBanner.className = `status-banner ${variant === 'info' ? '' : variant}`;
  els.statusBanner.classList.remove('hidden');
}

function hideBanner() {
  els.statusBanner.classList.add('hidden');
}

function setBackendStatusUI(state, label) {
  backendState = state;
  const clsMap = {
    connected: 'badge-success',
    processing: 'badge-primary',
    auth_error: 'badge-warning',
    offline: 'badge-danger',
    timeout: 'badge-warning',
    error: 'badge-danger'
  };
  const defaultLabels = {
    connected: 'Connected',
    processing: 'Processing...',
    auth_error: 'Auth error',
    offline: 'Backend not running',
    timeout: 'Timed out',
    error: 'Error'
  };
  els.backendPill.className = `badge ${clsMap[state] || 'badge-neutral'}`;
  els.backendPill.textContent = label || defaultLabels[state] || state;
}

function openDashboard(section = 'overview') {
  const url = chrome.runtime.getURL(`dashboard/dashboard.html#${section}`);
  chrome.tabs.create({ url });
}

function getSelectedResume() {
  const selectedId = els.resumeSelect.value;
  return availableResumes.find((r) => r.id === selectedId) || availableResumes[0] || null;
}

function updateStats(matches) {
  const detected = matches.length;
  const matched = matches.filter((m) => m.status === 'auto').length;
  const review = matches.filter((m) => m.status === 'review' || m.status === 'missing' || m.status === 'file').length;

  els.statDetected.textContent = String(detected);
  els.statMatched.textContent = String(matched);
  els.statReview.textContent = String(review);

  els.autofillBtn.disabled = matches.filter((m) => m.status === 'auto' || m.status === 'file').length === 0;
  els.reviewBtn.disabled = detected === 0;
  els.localAiBtn.disabled = detected === 0 || backendState !== 'connected';
}

function renderReviewList(matches) {
  els.reviewList.innerHTML = '';
  for (const m of matches) {
    const item = document.createElement('div');
    item.className = 'review-item';

    const head = document.createElement('div');
    head.className = 'review-item-head';

    const titleWrap = document.createElement('label');
    titleWrap.className = 'review-item-title';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    // AI suggestions require explicit user review/approval unless user checks them
    checkbox.checked = m.status === 'auto' || m.status === 'review';
    checkbox.dataset.fieldId = m.fieldId;
    checkbox.disabled = m.status === 'file';

    const labelSpan = document.createElement('span');
    labelSpan.textContent = m.fieldLabel;

    titleWrap.append(checkbox, labelSpan);

    const badge = document.createElement('span');
    badge.className = `badge ${
      m.status === 'auto'
        ? 'badge-success'
        : m.status === 'review' || m.status === 'ai_suggested'
          ? 'badge-warning'
          : m.status === 'file'
            ? 'badge-primary'
            : 'badge-neutral'
    }`;
    badge.textContent =
      m.status === 'file'
        ? 'File'
        : m.status === 'missing' || m.status === 'insufficient_evidence'
          ? 'Missing'
          : `${m.confidence}%`;

    head.append(titleWrap, badge);
    item.appendChild(head);

    if (m.status === 'file') {
      const note = document.createElement('div');
      note.className = 'label-sm';
      note.textContent = 'Attach your selected resume manually in the page file picker.';
      item.appendChild(note);
    } else {
      const isLong = m.fieldType === 'textarea' || (m.value && m.value.length > 70);
      const input = document.createElement(isLong ? 'textarea' : 'input');
      if (!isLong) input.type = 'text';
      else input.rows = 3;
      input.className = 'review-input';
      input.value = m.value || '';
      input.placeholder =
        m.missingInfo ||
        (m.status === 'missing' ? `No ${m.matchedLabel || 'value'} saved` : 'Enter value to fill...');
      input.dataset.fieldId = m.fieldId;
      input.addEventListener('input', () => {
        if (input.value.trim()) checkbox.checked = true;
      });
      item.appendChild(input);

      // Evidence, warnings & missing info metadata
      const meta = document.createElement('div');
      meta.className = 'review-meta';
      if (Array.isArray(m.supportingFacts) && m.supportingFacts.length > 0) {
        const srcLine = document.createElement('div');
        const sources = m.supportingFacts
          .slice(0, 2)
          .map((sf) => `${sf.source}${sf.verified ? ' ✓' : ' (unverified)'}`)
          .join(', ');
        srcLine.textContent = `Evidence: ${sources}`;
        meta.appendChild(srcLine);
      }
      if (Array.isArray(m.verificationWarnings) && m.verificationWarnings.length > 0) {
        const warnLine = document.createElement('div');
        warnLine.className = 'review-warning';
        warnLine.textContent = `⚠ ${m.verificationWarnings[0]}`;
        meta.appendChild(warnLine);
      }
      if (m.hasExistingValue) {
        const existLine = document.createElement('div');
        existLine.className = 'review-warning';
        existLine.textContent = '⚠ Field already has a value; checking will overwrite it.';
        meta.appendChild(existLine);
      }
      if (m.missingInfo) {
        const missLine = document.createElement('div');
        missLine.className = 'review-missing';
        missLine.textContent = `Missing: ${m.missingInfo}`;
        meta.appendChild(missLine);
      }
      if (meta.children.length > 0) item.appendChild(meta);
    }

    item.addEventListener('mouseenter', () => {
      if (currentTabId) {
        chrome.tabs.sendMessage(currentTabId, { type: 'HIGHLIGHT_FIELD', payload: { fieldId: m.fieldId } }).catch(() => {});
      }
    });

    els.reviewList.appendChild(item);
  }
}

async function refreshBackendStatus() {
  const res = await chrome.runtime.sendMessage({ type: 'BACKEND_STATUS' });
  if (res?.ok) {
    setBackendStatusUI('connected', 'Connected');
  } else {
    setBackendStatusUI(res?.state || 'offline');
  }
  updateStats(currentMatches);
}

async function scanActiveTab() {
  hideBanner();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    showBanner('No active browser tab found.', 'error');
    return;
  }

  currentTabId = tab.id;
  currentUrl = tab.url || '';
  currentTitle = tab.title || '';

  if (!currentUrl || /^(chrome|chrome-extension|edge|about):/i.test(currentUrl)) {
    els.siteHostname.textContent = 'Restricted Page';
    showBanner('ApplyMate cannot run on browser internal pages.', 'warn');
    scannedFields = [];
    currentMatches = [];
    updateStats([]);
    return;
  }

  try {
    currentHostname = new URL(currentUrl).hostname;
  } catch {
    currentHostname = currentUrl;
  }
  els.siteHostname.textContent = currentHostname;

  try {
    await chrome.scripting.executeScript({
      target: { tabId: currentTabId },
      files: CONTENT_FILES
    });

    const scanRes = await chrome.tabs.sendMessage(currentTabId, { type: 'SCAN_PAGE' });
    if (!scanRes?.ok) {
      showBanner('Could not scan this page.', 'error');
      return;
    }

    scannedFields = scanRes.fields || [];
    scannedJobContext = scanRes.jobContext || { jobTitle: currentTitle, company: currentHostname, jobDescription: '' };

    if (scannedFields.length === 0) {
      currentMatches = [];
      updateStats([]);
      showBanner('No application form fields detected on this page.', 'warn');
      return;
    }

    const matchRes = await chrome.runtime.sendMessage({
      type: 'MATCH_FIELDS',
      payload: { fields: scannedFields }
    });

    currentMatches = matchRes?.matches || [];
    updateStats(currentMatches);
    renderReviewList(currentMatches);

    const reviewNeeded = currentMatches.filter((m) => m.status === 'review' || m.status === 'missing' || m.status === 'file').length;
    if (reviewNeeded > 0) {
      showBanner(`${currentMatches.length} fields detected. ${reviewNeeded} need your review.`, 'info');
    } else {
      showBanner(`${currentMatches.length} fields matched and ready to autofill.`, 'info');
    }
  } catch (err) {
    showBanner(`Unable to access this page: ${err?.message || 'Permission required'}`, 'error');
  }
}

async function runLocalAIForRemaining() {
  if (scannedFields.length === 0) return;

  // Target fields that are manual, missing, or textarea questions
  const targetIds = new Set(
    currentMatches
      .filter((m) => m.status === 'manual' || m.status === 'missing' || m.fieldType === 'textarea')
      .map((m) => m.fieldId)
  );
  const targetFields = scannedFields.filter((f) => targetIds.has(f.fieldUid));
  if (targetFields.length === 0) {
    showBanner('All fields are already matched locally.', 'info');
    return;
  }

  setBackendStatusUI('processing', 'Processing...');
  els.localAiBtn.disabled = true;
  showBanner(`Querying local AI for ${targetFields.length} field(s)...`, 'info');

  const res = await chrome.runtime.sendMessage({
    type: 'BACKEND_AI_INTELLIGENCE',
    payload: {
      jobTitle: scannedJobContext.jobTitle || currentTitle,
      company: scannedJobContext.company || currentHostname,
      jobDescription: scannedJobContext.jobDescription || '',
      fields: targetFields
    }
  });

  if (!res?.ok) {
    setBackendStatusUI(res?.state || 'error');
    showBanner(res?.error || 'Local AI request failed.', 'error');
    updateStats(currentMatches);
    return;
  }

  setBackendStatusUI('connected', 'Connected');
  const aiById = new Map((res.data?.field_answers || []).map((a) => [a.field_id, a]));

  currentMatches = currentMatches.map((m) => {
    const ai = aiById.get(m.fieldId);
    if (!ai) return m;
    if (ai.status === 'insufficient_evidence') {
      return {
        ...m,
        status: 'insufficient_evidence',
        confidence: 0,
        supportingFacts: ai.supporting_facts || [],
        verificationWarnings: ai.verification_warnings || [],
        missingInfo: ai.missing_info || 'Insufficient evidence in local knowledge base.'
      };
    }
    return {
      ...m,
      value: ai.answer || m.value,
      status: 'ai_suggested',
      confidence: Math.round((ai.confidence || 0.75) * 100),
      supportingFacts: ai.supporting_facts || [],
      verificationWarnings: ai.verification_warnings || [],
      missingInfo: ai.missing_info || ''
    };
  });

  updateStats(currentMatches);
  renderReviewList(currentMatches);
  els.reviewPanel.classList.remove('hidden');
  showBanner('Local AI drafts ready. Review and check answers to approve before filling.', 'info');
}

async function runAutofill(items) {
  if (!currentTabId) return;
  const res = await chrome.tabs.sendMessage(currentTabId, {
    type: 'FILL_FIELDS',
    payload: {
      items,
      recommendedResume: getSelectedResume()
    }
  });

  if (!res?.ok) {
    showBanner('Autofill failed on this page.', 'error');
    return;
  }

  const attentionCount = (res.failedFields?.length || 0) + (res.fileFields?.length || 0);
  const parts = [`${res.filledCount} fields filled successfully.`];
  if (res.skippedCount > 0) parts.push(`${res.skippedCount} existing fields preserved.`);
  if (attentionCount > 0) parts.push(`${attentionCount} fields need your attention.`);
  showBanner(parts.join(' '), attentionCount > 0 ? 'warn' : 'info');
}

async function init() {
  const data = await loadAllData();
  document.documentElement.dataset.theme = data.preferences?.theme || 'system';

  const status = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
  if (status?.ok) {
    els.profileName.textContent = status.profileName;
    els.completionText.textContent = `${status.completion}%`;
    els.completionBar.style.width = `${status.completion}%`;
    availableResumes = status.resumes || [];
    aiEnabled = Boolean(status.preferences?.allowAI);

    if (availableResumes.length > 0) {
      els.resumeSelectBox.classList.remove('hidden');
      els.resumeSelect.innerHTML = '';
      for (const r of availableResumes) {
        const opt = document.createElement('option');
        opt.value = r.id;
        opt.textContent = `${r.name} (${r.domain || 'General'})`;
        if (status.defaultResume?.id === r.id) opt.selected = true;
        els.resumeSelect.appendChild(opt);
      }
    }
  }

  await refreshBackendStatus();
  await scanActiveTab();
}

els.autofillBtn.addEventListener('click', async () => {
  const items = currentMatches
    .filter((m) => (m.status === 'auto' && m.value) || m.status === 'file')
    .map((m) => ({ fieldId: m.fieldId, value: m.value, overwriteExisting: false }));
  await runAutofill(items);
});

els.localAiBtn.addEventListener('click', runLocalAIForRemaining);

els.reviewBtn.addEventListener('click', () => {
  els.reviewPanel.classList.toggle('hidden');
});

els.fillApprovedBtn.addEventListener('click', async () => {
  const items = [];
  const rows = els.reviewList.querySelectorAll('.review-item');
  rows.forEach((row) => {
    const cb = row.querySelector('input[type="checkbox"]');
    const input = row.querySelector('.review-input');
    if (cb?.checked && input?.value.trim()) {
      items.push({
        fieldId: cb.dataset.fieldId,
        value: input.value.trim(),
        overwriteExisting: true
      });
    }
  });
  await runAutofill(items);
});

els.rescanBtn.addEventListener('click', async () => {
  await refreshBackendStatus();
  await scanActiveTab();
});

els.logAppBtn.addEventListener('click', async () => {
  const resume = getSelectedResume();
  const res = await chrome.runtime.sendMessage({
    type: 'LOG_APPLICATION',
    payload: {
      company: scannedJobContext.company || currentHostname || 'Unknown Company',
      jobTitle: scannedJobContext.jobTitle || currentTitle || 'Job Application',
      jobUrl: currentUrl,
      website: currentHostname,
      resumeId: resume?.id || '',
      resumeName: resume?.name || '',
      status: 'Applied'
    }
  });
  if (res?.ok) {
    showBanner('Application saved to your Tracker.', 'info');
  }
});

els.openSettingsBtn.addEventListener('click', () => openDashboard('settings'));
document.querySelectorAll('.nav-link').forEach((btn) => {
  btn.addEventListener('click', () => openDashboard(btn.dataset.section));
});

init();
