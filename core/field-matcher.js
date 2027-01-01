/**
 * ApplyMate Field Matcher
 * Semantic and contextual matching between detected form fields and profile paths.
 */

import { normaliseLabel, tokenise } from './value-normaliser.js';

export const IGNORED_FIELD_PATTERNS = [
  /\bpassword\b/,
  /\bpasscode\b/,
  /\bcaptcha\b/,
  /\brecaptcha\b/,
  /\bturnstile\b/,
  /\botp\b/,
  /\bverification code\b/,
  /\bcredit card\b/,
  /\bcvv\b/,
  /\bsearch\b/,
  /\blogin\b/,
  /\bsign in\b/,
  /\bnewsletter\b/
];

/**
 * Field rules ordered with aliases, HTML autocomplete hints, input types,
 * section context boosts, and negative keywords to avoid false positives.
 */
export const FIELD_RULES = [
  {
    key: 'resume.upload',
    label: 'Resume / CV Upload',
    inputTypes: ['file'],
    aliases: ['resume', 'cv', 'curriculum vitae', 'upload resume', 'attach resume', 'upload cv', 'resume file'],
    negative: ['cover letter', 'photo', 'avatar', 'picture', 'transcript', 'id proof']
  },
  {
    key: 'personal.firstName',
    label: 'First Name',
    autocomplete: ['given-name'],
    aliases: ['first name', 'given name', 'forename', 'applicant first name', 'candidate first name'],
    negative: ['last', 'middle', 'full', 'company', 'father', 'mother', 'emergency']
  },
  {
    key: 'personal.middleName',
    label: 'Middle Name',
    autocomplete: ['additional-name'],
    aliases: ['middle name', 'middle initial'],
    negative: ['first', 'last', 'full']
  },
  {
    key: 'personal.lastName',
    label: 'Last Name',
    autocomplete: ['family-name'],
    aliases: ['last name', 'surname', 'family name', 'applicant last name', 'candidate last name'],
    negative: ['first', 'middle', 'full', 'company', 'father', 'mother']
  },
  {
    key: 'personal.fullName',
    label: 'Full Name',
    autocomplete: ['name'],
    aliases: ['full name', 'candidate name', 'applicant name', 'your name', 'legal name', 'complete name', 'name'],
    negative: ['first', 'last', 'middle', 'company', 'college', 'university', 'school', 'institution', 'project', 'user', 'father', 'mother', 'reference', 'emergency', 'certification']
  },
  {
    key: 'personal.email',
    label: 'Email Address',
    autocomplete: ['email'],
    inputTypes: ['email'],
    aliases: ['email', 'email address', 'personal email', 'e mail', 'mail id', 'contact email', 'applicant email'],
    negative: ['confirm', 'alternate', 'secondary', 'reference', 'manager', 'company email']
  },
  {
    key: 'personal.alternatePhone',
    label: 'Alternate Phone',
    inputTypes: ['tel'],
    aliases: ['alternate phone', 'alternate mobile', 'secondary phone', 'other phone', 'alternate contact number'],
    negative: ['emergency']
  },
  {
    key: 'personal.phone',
    label: 'Phone Number',
    autocomplete: ['tel', 'tel-national'],
    inputTypes: ['tel'],
    aliases: ['phone', 'phone number', 'mobile', 'mobile number', 'contact number', 'telephone', 'cell phone', 'whatsapp number'],
    negative: ['alternate', 'secondary', 'emergency', 'reference', 'fax']
  },
  {
    key: 'personal.dob',
    label: 'Date of Birth',
    autocomplete: ['bday'],
    inputTypes: ['date', 'text'],
    aliases: ['date of birth', 'birth date', 'birthday'],
    negative: ['start', 'end', 'graduation', 'issue', 'expiration', 'follow']
  },
  {
    key: 'personal.gender',
    label: 'Gender',
    autocomplete: ['sex'],
    aliases: ['gender', 'sex'],
    negative: []
  },
  {
    key: 'personal.address',
    label: 'Street Address',
    autocomplete: ['street-address', 'address-line1'],
    aliases: ['current address', 'street address', 'residential address', 'address', 'permanent address', 'mailing address'],
    negative: ['email', 'ip', 'mac', 'web', 'url']
  },
  {
    key: 'personal.city',
    label: 'City',
    autocomplete: ['address-level2'],
    aliases: ['city', 'current city', 'town', 'hometown', 'city of residence'],
    negative: ['university', 'college', 'company']
  },
  {
    key: 'personal.state',
    label: 'State / Province',
    autocomplete: ['address-level1'],
    aliases: ['state', 'province', 'region', 'state province'],
    negative: ['united states', 'statement']
  },
  {
    key: 'personal.country',
    label: 'Country',
    autocomplete: ['country', 'country-name'],
    aliases: ['country', 'country of residence', 'nation'],
    negative: ['nationality', 'code']
  },
  {
    key: 'personal.pinCode',
    label: 'PIN / Postal Code',
    autocomplete: ['postal-code'],
    aliases: ['pin code', 'postal code', 'zip code', 'postcode'],
    negative: ['login', 'atm']
  },
  {
    key: 'personal.nationality',
    label: 'Nationality',
    aliases: ['nationality', 'citizenship'],
    negative: []
  },
  {
    key: 'personal.linkedin',
    label: 'LinkedIn URL',
    inputTypes: ['url', 'text'],
    aliases: ['linkedin', 'linkedin url', 'linkedin profile', 'linkedin profile url', 'linkedin link'],
    negative: []
  },
  {
    key: 'personal.github',
    label: 'GitHub URL',
    inputTypes: ['url', 'text'],
    aliases: ['github', 'github url', 'github profile', 'github profile url', 'github link', 'github username'],
    negative: ['project', 'repository', 'repo']
  },
  {
    key: 'personal.portfolio',
    label: 'Portfolio URL',
    inputTypes: ['url', 'text'],
    aliases: ['portfolio', 'portfolio url', 'portfolio link', 'design portfolio'],
    negative: []
  },
  {
    key: 'personal.website',
    label: 'Personal Website',
    autocomplete: ['url'],
    inputTypes: ['url', 'text'],
    aliases: ['personal website', 'website', 'website url', 'blog url', 'homepage'],
    negative: ['company', 'linkedin', 'github', 'portfolio']
  },
  {
    key: 'education.latest.institution',
    label: 'Institution / University',
    sectionHints: ['education', 'academic', 'qualification', 'school', 'college'],
    aliases: ['college', 'college name', 'university', 'university name', 'institution', 'institution name', 'school name', 'institute name', 'academic institution'],
    negative: ['company', 'employer', 'organisation']
  },
  {
    key: 'education.latest.degree',
    label: 'Degree',
    sectionHints: ['education', 'academic', 'qualification'],
    aliases: ['degree', 'qualification', 'highest qualification', 'education level', 'degree type'],
    negative: ['percentage']
  },
  {
    key: 'education.latest.branch',
    label: 'Course / Branch / Major',
    sectionHints: ['education', 'academic'],
    aliases: ['branch', 'course', 'major', 'field of study', 'stream', 'department', 'discipline'],
    negative: []
  },
  {
    key: 'education.latest.specialisation',
    label: 'Specialisation',
    sectionHints: ['education', 'academic'],
    aliases: ['specialisation', 'specialization', 'concentration', 'focus area'],
    negative: []
  },
  {
    key: 'education.latest.startYear',
    label: 'Education Start Year',
    sectionHints: ['education', 'academic'],
    aliases: ['education start year', 'admission year', 'enrollment year', 'start year'],
    negative: ['graduation', 'passing', 'completion', 'experience']
  },
  {
    key: 'education.latest.graduationYear',
    label: 'Graduation Year',
    sectionHints: ['education', 'academic'],
    aliases: ['graduation year', 'passing year', 'expected graduation', 'expected year of graduation', 'year of completion', 'passout year', 'year of passing'],
    negative: ['start', 'admission']
  },
  {
    key: 'education.latest.cgpa',
    label: 'CGPA / Percentage',
    sectionHints: ['education', 'academic'],
    aliases: ['cgpa', 'gpa', 'percentage', 'marks', 'grade', 'cgpa percentage', 'academic score'],
    negative: []
  },
  {
    key: 'experience.current.company',
    label: 'Current / Recent Employer',
    autocomplete: ['organization'],
    sectionHints: ['experience', 'employment', 'work'],
    aliases: ['current employer', 'current company', 'company name', 'employer', 'employer name', 'organisation name', 'previous employer', 'most recent company'],
    negative: ['college', 'university', 'school', 'institution']
  },
  {
    key: 'experience.current.designation',
    label: 'Job Title / Designation',
    autocomplete: ['organization-title'],
    sectionHints: ['experience', 'employment', 'work'],
    aliases: ['job title', 'designation', 'current role', 'current title', 'position held', 'role'],
    negative: ['applying for', 'desired']
  },
  {
    key: 'experience.current.location',
    label: 'Work Location',
    sectionHints: ['experience', 'employment', 'work'],
    aliases: ['work location', 'company location', 'office location'],
    negative: []
  },
  {
    key: 'experience.current.description',
    label: 'Experience Summary',
    sectionHints: ['experience', 'employment', 'work'],
    aliases: ['work description', 'job description', 'responsibilities', 'role description', 'experience summary'],
    negative: ['why']
  },
  {
    key: 'skills.list',
    label: 'Skills',
    aliases: ['skills', 'technical skills', 'key skills', 'core skills', 'skill set', 'technologies', 'proficiencies'],
    negative: []
  },
  {
    key: 'projects.latest.name',
    label: 'Project Name',
    sectionHints: ['project'],
    aliases: ['project name', 'project title'],
    negative: ['description', 'url', 'link']
  },
  {
    key: 'projects.latest.github',
    label: 'Project GitHub URL',
    sectionHints: ['project'],
    aliases: ['project github', 'repository url', 'repo link', 'github repository'],
    negative: []
  },
  {
    key: 'projects.latest.url',
    label: 'Project URL',
    sectionHints: ['project'],
    aliases: ['project url', 'project link', 'live demo url'],
    negative: []
  },
  {
    key: 'additional.languages',
    label: 'Languages Known',
    aliases: ['languages', 'languages known', 'spoken languages', 'language proficiency'],
    negative: ['programming']
  },
  {
    key: 'additional.noticePeriod',
    label: 'Notice Period',
    aliases: ['notice period', 'serving notice', 'notice duration'],
    negative: []
  },
  {
    key: 'additional.availability',
    label: 'Availability',
    aliases: ['availability', 'available from', 'earliest start date', 'when can you start', 'joining date'],
    negative: []
  },
  {
    key: 'additional.workPreference',
    label: 'Work Preference',
    aliases: ['work preference', 'work mode', 'remote preference', 'preferred work mode'],
    negative: []
  },
  {
    key: 'additional.relocationPreference',
    label: 'Relocation Preference',
    aliases: ['relocation', 'willing to relocate', 'open to relocation', 'relocation preference'],
    negative: []
  },
  {
    key: 'additional.salaryExpectations',
    label: 'Expected Salary',
    aliases: ['expected salary', 'salary expectation', 'salary expectations', 'expected compensation', 'desired salary', 'expected annual salary'],
    negative: ['current', 'previous', 'last', 'drawn']
  },
  {
    key: 'additional.careerObjective',
    label: 'Career Objective / Summary',
    aliases: ['career objective', 'professional summary', 'about yourself', 'bio', 'summary', 'headline'],
    negative: []
  }
];

/**
 * Score a single field descriptor against all rules and user's custom fields.
 * Returns ranked candidates: [{ key, label, rawScore, reasons }]
 */
export function rankFieldCandidates(field, customFields = []) {
  const combinedSignals = [
    field.label,
    field.ariaLabel,
    field.placeholder,
    field.name,
    field.id,
    field.legend,
    field.nearbyText
  ]
    .filter(Boolean)
    .map((s) => normaliseLabel(s));

  const primaryText = combinedSignals[0] || combinedSignals[1] || combinedSignals[2] || combinedSignals[3] || '';
  const fullContextText = combinedSignals.join(' ');
  const sectionText = normaliseLabel([field.sectionHeading, field.legend].filter(Boolean).join(' '));
  const autocomplete = normaliseLabel(field.autocomplete || '');
  const inputType = (field.type || 'text').toLowerCase();

  // Check negative/ignored fields first
  for (const rx of IGNORED_FIELD_PATTERNS) {
    if (rx.test(fullContextText)) {
      return [];
    }
  }

  const candidates = [];

  for (const rule of FIELD_RULES) {
    // Skip file rules for non-file inputs and vice-versa
    if (rule.key === 'resume.upload' && inputType !== 'file') continue;
    if (inputType === 'file' && rule.key !== 'resume.upload') continue;

    // Check rule-specific negative keywords
    if (rule.negative?.some((neg) => fullContextText.includes(neg))) {
      continue;
    }

    let score = 0;
    const reasons = [];

    // 1. HTML autocomplete attribute match (strongest deterministic signal)
    if (autocomplete && rule.autocomplete?.includes(autocomplete)) {
      score += 45;
      reasons.push(`autocomplete="${field.autocomplete}"`);
    }

    // 2. Alias matching against primary label & secondary signals
    let bestAliasScore = 0;
    let matchedAlias = '';

    for (const alias of rule.aliases) {
      const normAlias = normaliseLabel(alias);
      // Exact match on primary label/ariaLabel/placeholder
      if (combinedSignals.slice(0, 3).some((sig) => sig && sig === normAlias)) {
        if (92 > bestAliasScore) {
          bestAliasScore = 92;
          matchedAlias = alias;
        }
      } else if (combinedSignals.slice(3, 5).some((sig) => sig && sig === normAlias)) {
        // Exact match on name/id
        if (86 > bestAliasScore) {
          bestAliasScore = 86;
          matchedAlias = alias;
        }
      } else if (primaryText && primaryText.includes(normAlias) && normAlias.length >= 4) {
        const coverage = normAlias.length / Math.max(primaryText.length, 1);
        const partial = Math.round(62 + Math.min(24, coverage * 24));
        if (partial > bestAliasScore) {
          bestAliasScore = partial;
          matchedAlias = alias;
        }
      } else {
        // Token overlap
        const aliasTokens = tokenise(normAlias);
        const fieldTokens = new Set(tokenise(fullContextText));
        if (aliasTokens.length > 0) {
          const hits = aliasTokens.filter((t) => fieldTokens.has(t)).length;
          const ratio = hits / aliasTokens.length;
          if (ratio >= 0.75 && hits >= 1) {
            const tokenScore = Math.round(55 + ratio * 22);
            if (tokenScore > bestAliasScore) {
              bestAliasScore = tokenScore;
              matchedAlias = alias;
            }
          }
        }
      }
    }

    if (bestAliasScore === 0 && score === 0) continue;
    score = Math.max(score, bestAliasScore);
    if (matchedAlias) reasons.push(`matched "${matchedAlias}"`);

    // 3. Input type alignment bonus/penalty
    if (rule.inputTypes) {
      if (rule.inputTypes.includes(inputType)) {
        score += 6;
        reasons.push(`type="${inputType}"`);
      } else if (inputType === 'email' || inputType === 'tel' || inputType === 'url') {
        // Strong mismatch if input is specifically email/tel/url and rule doesn't expect it
        score -= 25;
      }
    }

    // 4. Section heading context bonus
    if (rule.sectionHints && sectionText) {
      if (rule.sectionHints.some((hint) => sectionText.includes(hint))) {
        score += 8;
        reasons.push(`section context`);
      }
    }

    const clamped = Math.max(0, Math.min(100, Math.round(score)));
    if (clamped >= 40) {
      candidates.push({
        key: rule.key,
        label: rule.label,
        score: clamped,
        reasons
      });
    }
  }

  // Also check user-defined custom fields
  for (const cf of customFields) {
    const cfLabel = normaliseLabel(cf.label || '');
    if (!cfLabel) continue;
    if (combinedSignals.some((sig) => sig === cfLabel || (sig && sig.includes(cfLabel)))) {
      candidates.push({
        key: `additional.custom:${cf.label}`,
        label: cf.label,
        score: 92,
        reasons: [`custom field "${cf.label}"`]
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}
