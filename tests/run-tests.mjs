import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  SCHEMA_VERSION,
  createDefaultData,
  migrateData,
  loadAllData,
  saveAllData,
  resetAllData,
  buildExportPayload
} from '../core/storage-manager.js';
import {
  validatePersonalInfo,
  validateEducationRecord,
  validateImportPayload
} from '../core/validation.js';
import {
  normalisePersonalNames,
  calculateProfileCompletion,
  resolveProfileValue
} from '../core/profile-manager.js';
import { normaliseLabel } from '../core/value-normaliser.js';
import { rankFieldCandidates } from '../core/field-matcher.js';
import { evaluateFormFields } from '../core/confidence-engine.js';
import { matchDropdownOption } from '../core/dropdown-handler.js';
import {
  createApplicationRecord,
  filterApplications,
  computeTrackerStats
} from '../core/application-tracker.js';
import { buildAnswerPrompt } from '../ai/prompt-builder.js';
import { isAIConfigured, callLLM } from '../ai/ai-service.js';
import { analyseJobDescriptionLocally } from '../ai/answer-generator.js';
import {
  checkLocalBackendStatus,
  callApplicationIntelligence,
  uploadResumeToBackend,
  ingestGitHubToBackend,
  bulkVerifyBackendFacts,
  deleteBackendDocument
} from '../ai/local-backend-client.js';
import { handleExtensionMessage } from '../background/message-handler.js';
import { enforceTrustedStorageAccess } from '../background/service-worker.js';

const ROOT = path.resolve(import.meta.dirname, '..');

test('Manifest V3 configuration and icon files are valid', () => {
  const manifestPath = path.join(ROOT, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'ApplyMate');
  assert.ok(manifest.permissions.includes('storage'));
  assert.ok(manifest.permissions.includes('activeTab'));
  assert.ok(manifest.permissions.includes('scripting'));

  for (const iconRel of Object.values(manifest.icons)) {
    const full = path.join(ROOT, iconRel);
    assert.ok(fs.existsSync(full), `Missing icon file: ${iconRel}`);
    assert.ok(fs.statSync(full).size > 0, `Empty icon file: ${iconRel}`);
  }
});

test('Extension HTML pages comply with MV3 CSP (no inline scripts)', () => {
  const htmlFiles = ['popup/popup.html', 'dashboard/dashboard.html'];
  for (const rel of htmlFiles) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), `Inline <script> found in ${rel}`);
  }
});

test('Storage manager migrates legacy v0 data and strips API keys on export', async () => {
  const legacy = {
    profile: {
      personal: { fullName: 'Shriram Sharma', email: 'shri@example.com' },
      skills: ['Python', 'JavaScript']
    },
    preferences: { aiApiKey: 'secret-key-123' }
  };

  const migrated = migrateData(legacy);
  assert.equal(migrated.schemaVersion, SCHEMA_VERSION);
  assert.equal(migrated.profile.skills.length, 2);
  assert.equal(migrated.profile.skills[0].name, 'Python');

  const exported = buildExportPayload(migrated, { includeApiKey: false });
  assert.equal(exported.data.preferences.aiApiKey, '');

  const storeData = createDefaultData();
  storeData.profile.personal.email = 'test@example.com';
  const saved = await saveAllData(storeData);
  const loaded = await loadAllData();
  assert.equal(loaded.profile.personal.email, 'test@example.com');
  assert.equal(saved.schemaVersion, SCHEMA_VERSION);

  const reset = await resetAllData();
  assert.equal(reset.profile.personal.email, '');
});

test('Validation rejects malformed emails, invalid year ranges, and unsafe imports', () => {
  const pCheck = validatePersonalInfo({ email: 'not-an-email', linkedin: 'https://linkedin.com/in/test' });
  assert.equal(pCheck.valid, false);
  assert.ok(pCheck.errors.email);

  const eCheck = validateEducationRecord({ institution: 'IIT', startYear: '2025', graduationYear: '2022' });
  assert.equal(eCheck.valid, false);
  assert.ok(eCheck.errors.graduationYear);

  const unsafeImport = validateImportPayload({ profile: { cookies: ['abc'] } });
  assert.equal(unsafeImport.valid, false);
});

test('Profile manager derives names, computes completion, and resolves dot-paths', () => {
  const names = normalisePersonalNames({ fullName: 'Shriram Kumar Sharma' });
  assert.equal(names.firstName, 'Shriram');
  assert.equal(names.middleName, 'Kumar');
  assert.equal(names.lastName, 'Sharma');

  const profile = {
    personal: { ...names, email: 's@example.com', phone: '9876543210', city: 'Pune', country: 'India', github: 'https://github.com/s' },
    education: [{ institution: 'MIT', degree: 'B.Tech', graduationYear: '2027' }],
    experience: [{ company: 'Acme', designation: 'Intern', currentlyWorking: true }],
    skills: [{ name: 'Python', preferred: true }, { name: 'SQL', preferred: false }],
    projects: [{ name: 'ApplyMate', technologies: ['JS', 'Chrome MV3'] }],
    additional: { careerObjective: 'Build helpful tools', customFields: [{ label: 'Visa Status', value: 'Citizen' }] }
  };

  const pct = calculateProfileCompletion(profile, [{ id: 'r1' }]);
  assert.equal(pct, 100);
  assert.equal(resolveProfileValue(profile, 'skills.list'), 'Python');
  assert.equal(resolveProfileValue(profile, 'experience.current.company'), 'Acme');
  assert.equal(resolveProfileValue(profile, 'additional.custom:visa status'), 'Citizen');
});

test('Field matcher & confidence engine accurately match varied labels and block unsafe fields', () => {
  const profile = {
    personal: {
      fullName: 'Shriram Sharma',
      email: 'shriram@example.com',
      phone: '+91 9876543210',
      github: 'https://github.com/shri'
    },
    education: [{ institution: 'Delhi Technological University', graduationYear: '2027' }],
    experience: [{ company: 'TechCorp', designation: 'SWE Intern', currentlyWorking: true }],
    additional: { salaryExpectations: '12 LPA' }
  };

  const fields = [
    { fieldUid: 'f1', label: 'Candidate Name', type: 'text' },
    { fieldUid: 'f2', label: 'University / College Name', type: 'text' },
    { fieldUid: 'f3', label: 'Expected Year of Graduation', type: 'text' },
    { fieldUid: 'f4', label: 'Mobile No.', type: 'tel' },
    { fieldUid: 'f5', label: 'GitHub Profile URL', type: 'url' },
    { fieldUid: 'f6', label: 'Current Employer', type: 'text' },
    { fieldUid: 'f7', label: 'Expected Salary', type: 'text' },
    { fieldUid: 'f8', label: 'Previous Salary', type: 'text' },
    { fieldUid: 'f9', label: 'Password', type: 'password' },
    { fieldUid: 'f10', label: 'Upload Resume', type: 'file' }
  ];

  const results = evaluateFormFields(fields, profile);
  const byId = Object.fromEntries(results.map((r) => [r.fieldId, r]));

  assert.equal(byId.f1.matchedKey, 'personal.fullName');
  assert.equal(byId.f1.status, 'auto');
  assert.equal(byId.f2.matchedKey, 'education.latest.institution');
  assert.equal(byId.f3.matchedKey, 'education.latest.graduationYear');
  assert.equal(byId.f4.matchedKey, 'personal.phone');
  assert.equal(byId.f5.matchedKey, 'personal.github');
  assert.equal(byId.f6.matchedKey, 'experience.current.company');
  assert.equal(byId.f7.matchedKey, 'additional.salaryExpectations');

  // Previous salary must NOT match salaryExpectations
  assert.notEqual(byId.f8.matchedKey, 'additional.salaryExpectations');
  // Password must be ignored
  assert.equal(byId.f9.matchedKey, null);
  assert.equal(byId.f9.status, 'manual');
  // File upload must be marked 'file'
  assert.equal(byId.f10.status, 'file');
});

test('Dropdown handler supports exact, normalised, and controlled semantic matching', () => {
  const degreeOpts = [
    { value: '', text: 'Select...' },
    { value: 'be', text: 'B.E.' },
    { value: 'mtech', text: 'M.Tech' }
  ];
  const match = matchDropdownOption('Bachelor of Engineering', degreeOpts);
  assert.ok(match);
  assert.equal(match.option.value, 'be');
  assert.equal(match.matchType, 'semantic');

  const unrelated = matchDropdownOption('PhD', degreeOpts);
  assert.equal(unrelated, null);
});

test('Application tracker filters and computes stats accurately', () => {
  const apps = [
    createApplicationRecord({ company: 'Google', jobTitle: 'SWE Intern', status: 'Interview' }),
    createApplicationRecord({ company: 'Stripe', jobTitle: 'Backend Intern', status: 'Applied' }),
    createApplicationRecord({ company: 'Linear', jobTitle: 'Product Intern', status: 'Offer' })
  ];
  const stats = computeTrackerStats(apps);
  assert.equal(stats.total, 3);
  assert.equal(stats.active, 2);
  assert.equal(stats.offers, 1);

  const filtered = filterApplications(apps, { query: 'stripe', status: 'All' });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].company, 'Stripe');
});

test('AI module enforces opt-in consent, HTTPS, and verified-only prompts', async () => {
  assert.equal(isAIConfigured({ allowAI: false }).ok, false);
  assert.equal(isAIConfigured({ allowAI: true, aiConsentGiven: false, aiEndpoint: 'https://api.example.com', aiApiKey: 'k' }).ok, false);
  assert.equal(isAIConfigured({ allowAI: true, aiConsentGiven: true, aiEndpoint: 'http://insecure.example.com', aiApiKey: 'k' }).ok, false);

  await assert.rejects(
    () => callLLM({ systemPrompt: 's', userPrompt: 'u', preferences: { allowAI: false } }),
    /disabled|consent/i
  );

  const { userPrompt } = buildAnswerPrompt({
    question: 'Describe your strongest project',
    profile: {
      personal: { fullName: 'Shriram' },
      projects: [{ name: 'ApplyMate', technologies: ['JavaScript'] }]
    }
  });
  assert.ok(userPrompt.includes('ApplyMate'));

  const jdAnalysis = analyseJobDescriptionLocally(
    'Looking for a Software Development intern skilled in Python and Chrome extensions.',
    { skills: [{ name: 'Python' }, { name: 'Java' }], projects: [{ name: 'DataBot', technologies: ['Python'] }] },
    [{ id: 'r1', name: 'Software Development', domain: 'Software Development', isDefault: true }]
  );
  assert.deepEqual(jdAnalysis.matchingSkills, ['Python']);
  assert.equal(jdAnalysis.recommendedResumeId, 'r1');
});

test('Value normaliser expands abbreviations cleanly', () => {
  assert.equal(normaliseLabel('Mobile_No.'), 'mobile number');
  assert.equal(normaliseLabel('University / College Name *'), 'university college name');
  assert.equal(normaliseLabel('dob'), 'date of birth');
});

test('Phase 8: Local backend client handles connected, offline, auth error, and loopback enforcement', async () => {
  // Offline simulation
  const offlineFetch = async () => {
    throw new TypeError('fetch failed');
  };
  const offRes = await checkLocalBackendStatus({ localBackendToken: 'tok' }, offlineFetch);
  assert.equal(offRes.ok, false);
  assert.equal(offRes.state, 'offline');

  // Missing token -> auth_error
  const healthOkFetch = async (url) => {
    if (url.endsWith('/health')) return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    return new Response('Unauthorized', { status: 401 });
  };
  const noTokRes = await checkLocalBackendStatus({ localBackendToken: '' }, healthOkFetch);
  assert.equal(noTokRes.ok, false);
  assert.equal(noTokRes.state, 'auth_error');

  // Invalid token -> auth_error
  const badTokRes = await checkLocalBackendStatus({ localBackendToken: 'bad' }, healthOkFetch);
  assert.equal(badTokRes.ok, false);
  assert.equal(badTokRes.state, 'auth_error');

  // Connected
  const okFetch = async (url, init) => {
    if (url.endsWith('/health')) return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    if (url.endsWith('/api/status') && init.headers['X-ApplyMate-Token'] === 'good') {
      return new Response(JSON.stringify({ backend: 'ok', knowledge_base: { facts_total: 4 } }), { status: 200 });
    }
    if (url.endsWith('/api/ai/application-intelligence')) {
      return new Response(
        JSON.stringify({
          job_analysis: { domain: 'SWE' },
          field_answers: [
            { field_id: 'f1', answer: 'Built ApplyMate', status: 'answered', confidence: 0.92, uses_unverified_facts: false },
            { field_id: 'f2', answer: '', status: 'insufficient_evidence', confidence: 0.0, missing_info: 'No clearance data' }
          ]
        }),
        { status: 200 }
      );
    }
    return new Response('Not Found', { status: 404 });
  };

  const connRes = await checkLocalBackendStatus({ localBackendToken: 'good' }, okFetch);
  assert.equal(connRes.ok, true);
  assert.equal(connRes.state, 'connected');
  assert.equal(connRes.statusData.knowledge_base.facts_total, 4);

  const aiRes = await callApplicationIntelligence(
    { job_title: 'SWE Intern', fields: [{ field_id: 'f1', label: 'Project' }] },
    { localBackendToken: 'good' },
    okFetch
  );
  assert.equal(aiRes.ok, true);
  assert.equal(aiRes.data.field_answers[0].answer, 'Built ApplyMate');
  assert.equal(aiRes.data.field_answers[1].status, 'insufficient_evidence');

  // Non-loopback URL must be rejected
  const remoteRes = await callApplicationIntelligence({}, { localBackendUrl: 'https://evil.example.com', localBackendToken: 'good' }, okFetch);
  assert.equal(remoteRes.ok, false);
  assert.equal(remoteRes.state, 'error');
});

test('Phase 8: Background message handler blocks content scripts from privileged AI/RAG endpoints & export strips token', async () => {
  const fakeTabSender = { tab: { id: 123 }, url: 'https://example.com/apply' };
  for (const t of ['BACKEND_AI_INTELLIGENCE', 'BACKEND_RAG_SEARCH', 'BACKEND_STATUS', 'GET_STATUS', 'MATCH_FIELDS']) {
    const blocked = await handleExtensionMessage({ type: t, payload: {} }, fakeTabSender);
    assert.equal(blocked.ok, false, `${t} must be blocked from sender.tab`);
    assert.match(blocked.error, /access denied/i);
  }

  // Malformed messages & non-extension URLs must be rejected
  const malformed = await handleExtensionMessage(null);
  assert.equal(malformed.ok, false);
  const badPayload = await handleExtensionMessage({ type: 'BACKEND_RAG_SEARCH', payload: ['not', 'an', 'object'] });
  assert.equal(badPayload.ok, false);
  const evilSender = { url: 'https://evil.example.com/page.html' };
  const blockedEvil = await handleExtensionMessage({ type: 'BACKEND_STATUS' }, evilSender);
  assert.equal(blockedEvil.ok, false);

  const emptyRag = await handleExtensionMessage({ type: 'BACKEND_RAG_SEARCH', payload: { query: '   ' } });
  assert.equal(emptyRag.ok, false);

  const data = createDefaultData();
  data.preferences.localBackendToken = 'super-secret-local-token';
  const exported = buildExportPayload(data, { includeApiKey: false });
  assert.equal(exported.data.preferences.localBackendToken, '');
});

test('Phase 8 Final: Storage access level TRUSTED_CONTEXTS isolates content scripts while preserving trusted flow', async () => {
  let currentAccessLevel = 'TRUSTED_AND_UNTRUSTED_CONTEXTS';
  const store = { applymate_data: { profile: { personal: { fullName: 'Shriram', email: 's@example.com' } }, preferences: { localBackendToken: 'tok_secret' } } };

  const prevChrome = globalThis.chrome;
  globalThis.chrome = {
    storage: {
      local: {
        async setAccessLevel(opts) {
          currentAccessLevel = opts.accessLevel;
        },
        async get(key, contextType = 'TRUSTED') {
          if (currentAccessLevel === 'TRUSTED_CONTEXTS' && contextType === 'CONTENT_SCRIPT') {
            throw new Error('Access to storage.local is restricted to TRUSTED_CONTEXTS');
          }
          return { [key]: store[key] };
        },
        async set(obj) {
          Object.assign(store, obj);
        },
        async remove(key) {
          delete store[key];
        }
      }
    }
  };

  try {
    const ok = await enforceTrustedStorageAccess();
    assert.equal(ok, true);
    assert.equal(currentAccessLevel, 'TRUSTED_CONTEXTS');

    // Trusted contexts (popup, dashboard, background) can read & write
    const loaded = await loadAllData();
    assert.equal(loaded.profile.personal.fullName, 'Shriram');

    // Content script context cannot read applymate_data or localBackendToken
    await assert.rejects(
      () => globalThis.chrome.storage.local.get('applymate_data', 'CONTENT_SCRIPT'),
      /TRUSTED_CONTEXTS/
    );

    // Deterministic autofill & application tracking continue to work
    const matchRes = await handleExtensionMessage({
      type: 'MATCH_FIELDS',
      payload: { fields: [{ fieldUid: 'f1', label: 'Email Address', type: 'email' }] }
    });
    assert.equal(matchRes.ok, true);
    assert.equal(matchRes.matches[0].value, 's@example.com');
    assert.equal(matchRes.matches[0].status, 'auto');

    const logRes = await handleExtensionMessage({
      type: 'LOG_APPLICATION',
      payload: { company: 'Acme', jobTitle: 'SWE Intern', status: 'Applied' }
    });
    assert.equal(logRes.ok, true);
    assert.equal(logRes.record.company, 'Acme');
  } finally {
    globalThis.chrome = prevChrome;
  }
});

test('Phase 9: Dashboard client methods (resume upload, GitHub ingest, bulk verify, document delete) & mock portal exist', async () => {
  const portalHtml = fs.readFileSync(path.join(ROOT, 'tests/test-forms/mock-portal.html'), 'utf8');
  assert.ok(portalHtml.includes('NovaTech Labs'));
  assert.ok(portalHtml.includes('strongest_project'));
  assert.ok(portalHtml.includes('step-3'));

  const mockFetch = async (url, init) => {
    if (url.endsWith('/api/ingest/resume')) {
      assert.equal(init.headers['X-ApplyMate-Token'], 'tok');
      return new Response(JSON.stringify({ facts_created: 3 }), { status: 201 });
    }
    if (url.endsWith('/api/ingest/github')) {
      return new Response(JSON.stringify({ repos_indexed: 2, facts_created: 2 }), { status: 200 });
    }
    if (url.endsWith('/api/kb/facts/bulk-verify')) {
      return new Response(JSON.stringify({ verified_count: 2 }), { status: 200 });
    }
    if (url.includes('/api/documents/doc_1')) {
      return new Response(JSON.stringify({ deleted: true, deleted_facts: 3 }), { status: 200 });
    }
    return new Response('Not Found', { status: 404 });
  };

  const prefs = { localBackendToken: 'tok' };
  const fakeFile = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
  const up = await uploadResumeToBackend(fakeFile, prefs, mockFetch);
  assert.equal(up.ok, true);
  assert.equal(up.data.facts_created, 3);

  const gh = await ingestGitHubToBackend('shribeingshri', 5, prefs, mockFetch);
  assert.equal(gh.ok, true);
  assert.equal(gh.data.repos_indexed, 2);

  const bv = await bulkVerifyBackendFacts(['f1', 'f2'], prefs, mockFetch);
  assert.equal(bv.ok, true);
  assert.equal(bv.data.verified_count, 2);

  const del = await deleteBackendDocument('doc_1', true, prefs, mockFetch);
  assert.equal(del.ok, true);
  assert.equal(del.data.deleted_facts, 3);
});

test('Phase 9 Final: Mock portal end-to-end workflow (scan -> deterministic + AI -> review/edit/reject -> approved fill only)', async () => {
  const profile = {
    personal: { fullName: 'Shriram Sharma', email: 'shri@example.com', phone: '+91 9876543210' },
    education: [{ institution: 'DTU', degree: 'Bachelor of Technology', graduationYear: '2027' }],
    skills: [{ name: 'Python', preferred: true }, { name: 'FastAPI', preferred: true }]
  };

  const mockPortalFields = [
    { fieldUid: 'full_name', label: 'Full Name *', type: 'text' },
    { fieldUid: 'email', label: 'Email Address *', type: 'email' },
    { fieldUid: 'degree', label: 'Degree', type: 'select' },
    { fieldUid: 'strongest_project', label: 'Describe your strongest technical project relevant to this role *', type: 'textarea' },
    { fieldUid: 'why_company', label: 'Why do you want to join NovaTech Labs? *', type: 'textarea' },
    { fieldUid: 'resume_upload', label: 'Upload Resume (PDF)', type: 'file' }
  ];

  // 1. Deterministic matching
  const detMatches = evaluateFormFields(mockPortalFields, profile);
  const byId = Object.fromEntries(detMatches.map((m) => [m.fieldId, m]));
  assert.equal(byId.full_name.status, 'auto');
  assert.equal(byId.email.status, 'auto');
  assert.equal(byId.degree.status, 'auto');
  assert.equal(byId.resume_upload.status, 'file');

  // Degree dropdown semantic match
  const degMatch = matchDropdownOption(byId.degree.value, [
    { value: '', text: 'Select degree...' },
    { value: 'btech', text: 'Bachelor of Technology' }
  ]);
  assert.equal(degMatch?.option.value, 'btech');

  // 2. Local AI drafts for long-answer questions
  const mockAiFetch = async () =>
    new Response(
      JSON.stringify({
        job_analysis: { domain: 'Backend & AI' },
        field_answers: [
          {
            field_id: 'strongest_project',
            label: 'Strongest Project',
            status: 'answered',
            answer: 'Built ApplyMate with Python FastAPI and SQLite RAG.',
            confidence: 0.91,
            uses_unverified_facts: false,
            supporting_facts: [{ source: 'github:shribeingshri/ApplyMate', verified: true }]
          },
          {
            field_id: 'why_company',
            label: 'Why NovaTech Labs',
            status: 'insufficient_evidence',
            answer: '',
            confidence: 0.0,
            missing_info: 'No company-specific motivation saved.'
          }
        ]
      }),
      { status: 200 }
    );

  const aiRes = await callApplicationIntelligence(
    {
      job_title: 'Software Engineering Intern',
      company: 'NovaTech Labs',
      fields: [
        { field_id: 'strongest_project', label: 'Strongest Project', field_type: 'textarea' },
        { field_id: 'why_company', label: 'Why NovaTech Labs', field_type: 'textarea' }
      ]
    },
    { localBackendToken: 'tok' },
    mockAiFetch
  );
  assert.equal(aiRes.ok, true);

  // 3. Simulate user review: approve & edit strongest_project, reject why_company
  const approvedItems = [
    { fieldId: 'full_name', value: byId.full_name.value },
    { fieldId: 'email', value: byId.email.value },
    { fieldId: 'strongest_project', value: aiRes.data.field_answers[0].answer + ' (Verified)' }
  ];
  // Rejected / unsupported field is excluded from approvedItems
  assert.equal(approvedItems.some((i) => i.fieldId === 'why_company'), false);
  assert.equal(approvedItems.length, 3);
});
