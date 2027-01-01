/**
 * ApplyMate Storage Manager
 * Versioned chrome.storage.local persistence with schema migrations,
 * export/import, and safe in-memory fallback for tests.
 */

export const SCHEMA_VERSION = 1;
export const STORAGE_KEY = 'applymate_data';

export function generateId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createDefaultProfile() {
  return {
    personal: {
      fullName: '',
      firstName: '',
      middleName: '',
      lastName: '',
      email: '',
      phone: '',
      alternatePhone: '',
      dob: '',
      gender: '',
      city: '',
      state: '',
      country: '',
      address: '',
      pinCode: '',
      nationality: '',
      linkedin: '',
      github: '',
      portfolio: '',
      website: ''
    },
    education: [],
    experience: [],
    skills: [],
    projects: [],
    certifications: [],
    achievements: [],
    additional: {
      languages: [],
      interests: [],
      careerObjective: '',
      preferredDomains: [],
      noticePeriod: '',
      availability: '',
      workPreference: '',
      relocationPreference: '',
      salaryExpectations: '',
      customFields: []
    }
  };
}

export function createDefaultPreferences() {
  return {
    defaultResumeId: '',
    autoDetectForms: true,
    autoFillOnClick: true,
    autoFillThreshold: 90,
    suggestThreshold: 70,
    theme: 'system',
    useLocalBackend: true,
    localBackendUrl: 'http://127.0.0.1:8765',
    localBackendToken: '',
    allowAI: false,
    aiConsentGiven: false,
    aiProvider: 'openai',
    aiEndpoint: 'https://api.openai.com/v1/chat/completions',
    aiModel: 'gpt-4o-mini',
    aiApiKey: ''
  };
}

export function createDefaultData() {
  return {
    schemaVersion: SCHEMA_VERSION,
    profile: createDefaultProfile(),
    resumes: [],
    applications: [],
    preferences: createDefaultPreferences(),
    updatedAt: new Date().toISOString()
  };
}

/**
 * Migrate stored data from older schema versions without losing user data.
 */
export function migrateData(raw) {
  if (!raw || typeof raw !== 'object') {
    return createDefaultData();
  }

  const defaults = createDefaultData();
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0;

  let data = {
    schemaVersion: SCHEMA_VERSION,
    profile: {
      personal: { ...defaults.profile.personal, ...(raw.profile?.personal || {}) },
      education: Array.isArray(raw.profile?.education) ? raw.profile.education : [],
      experience: Array.isArray(raw.profile?.experience) ? raw.profile.experience : [],
      skills: Array.isArray(raw.profile?.skills) ? raw.profile.skills : [],
      projects: Array.isArray(raw.profile?.projects) ? raw.profile.projects : [],
      certifications: Array.isArray(raw.profile?.certifications) ? raw.profile.certifications : [],
      achievements: Array.isArray(raw.profile?.achievements) ? raw.profile.achievements : [],
      additional: {
        ...defaults.profile.additional,
        ...(raw.profile?.additional || {}),
        languages: Array.isArray(raw.profile?.additional?.languages)
          ? raw.profile.additional.languages
          : Array.isArray(raw.profile?.languages)
            ? raw.profile.languages
            : [],
        interests: Array.isArray(raw.profile?.additional?.interests) ? raw.profile.additional.interests : [],
        preferredDomains: Array.isArray(raw.profile?.additional?.preferredDomains)
          ? raw.profile.additional.preferredDomains
          : [],
        customFields: Array.isArray(raw.profile?.additional?.customFields)
          ? raw.profile.additional.customFields
          : []
      }
    },
    resumes: Array.isArray(raw.resumes) ? raw.resumes : [],
    applications: Array.isArray(raw.applications) ? raw.applications : [],
    preferences: { ...defaults.preferences, ...(raw.preferences || {}) },
    updatedAt: raw.updatedAt || new Date().toISOString()
  };

  // Future version migrations (v0 -> v1 already handled above)
  if (version < 1) {
    // Normalise legacy string skills into skill objects
    data.profile.skills = data.profile.skills.map((s) =>
      typeof s === 'string'
        ? { id: generateId('skill'), name: s, category: 'Technical', preferred: false }
        : { id: s.id || generateId('skill'), name: s.name || '', category: s.category || 'Technical', preferred: Boolean(s.preferred) }
    );
  }

  return data;
}

/**
 * Resolve storage backend: chrome.storage.local in extension, or provided/memory adapter in tests.
 */
const memoryStore = {};
export function getStorageAdapter(customAdapter = null) {
  if (customAdapter) return customAdapter;
  if (typeof chrome !== 'undefined' && chrome?.storage?.local) {
    return {
      async get(key) {
        const res = await chrome.storage.local.get(key);
        return res[key];
      },
      async set(key, value) {
        await chrome.storage.local.set({ [key]: value });
      },
      async remove(key) {
        await chrome.storage.local.remove(key);
      }
    };
  }
  return {
    async get(key) {
      return memoryStore[key];
    },
    async set(key, value) {
      memoryStore[key] = structuredClone(value);
    },
    async remove(key) {
      delete memoryStore[key];
    }
  };
}

export async function loadAllData(adapter = null) {
  const store = getStorageAdapter(adapter);
  const raw = await store.get(STORAGE_KEY);
  const migrated = migrateData(raw);
  if (!raw || raw.schemaVersion !== SCHEMA_VERSION) {
    await store.set(STORAGE_KEY, migrated);
  }
  return migrated;
}

export async function saveAllData(data, adapter = null) {
  const store = getStorageAdapter(adapter);
  const payload = {
    ...migrateData(data),
    schemaVersion: SCHEMA_VERSION,
    updatedAt: new Date().toISOString()
  };
  await store.set(STORAGE_KEY, payload);
  return payload;
}

export async function updateSection(sectionKey, value, adapter = null) {
  const data = await loadAllData(adapter);
  if (sectionKey === 'profile') {
    data.profile = value;
  } else if (sectionKey in data.profile) {
    data.profile[sectionKey] = value;
  } else if (sectionKey in data) {
    data[sectionKey] = value;
  } else {
    throw new Error(`Unknown storage section: ${sectionKey}`);
  }
  return saveAllData(data, adapter);
}

export async function resetAllData(adapter = null) {
  const store = getStorageAdapter(adapter);
  await store.remove(STORAGE_KEY);
  const fresh = createDefaultData();
  await store.set(STORAGE_KEY, fresh);
  return fresh;
}

export function buildExportPayload(data, { includeApiKey = false } = {}) {
  const cloned = structuredClone(migrateData(data));
  if (!includeApiKey && cloned.preferences) {
    cloned.preferences.aiApiKey = '';
    cloned.preferences.localBackendToken = '';
  }
  return {
    exportedBy: 'ApplyMate',
    exportedAt: new Date().toISOString(),
    schemaVersion: SCHEMA_VERSION,
    data: cloned
  };
}
