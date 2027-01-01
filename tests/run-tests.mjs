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
