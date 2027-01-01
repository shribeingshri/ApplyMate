/**
 * ApplyMate AI Prompt Builder
 * Builds minimal, privacy-preserving prompts using ONLY verified profile data.
 */

export function buildVerifiedProfileSnippet(profile = {}, { includeExperience = true, includeEducation = true, includeProjects = true, includeSkills = true } = {}) {
  const snippet = {};
  if (profile.personal?.fullName) snippet.name = profile.personal.fullName;
  if (profile.additional?.careerObjective) snippet.careerObjective = profile.additional.careerObjective;

  if (includeEducation && Array.isArray(profile.education) && profile.education.length > 0) {
    snippet.education = profile.education.slice(0, 3).map((e) => ({
      institution: e.institution,
      degree: e.degree,
      branch: e.branch,
      graduationYear: e.graduationYear,
      cgpa: e.cgpa
    }));
  }

  if (includeExperience && Array.isArray(profile.experience) && profile.experience.length > 0) {
    snippet.experience = profile.experience.slice(0, 4).map((ex) => ({
      company: ex.company,
      designation: ex.designation,
      startDate: ex.startDate,
      endDate: ex.currentlyWorking ? 'Present' : ex.endDate,
      description: ex.description,
      achievements: ex.achievements
    }));
  }

  if (includeProjects && Array.isArray(profile.projects) && profile.projects.length > 0) {
    snippet.projects = profile.projects.slice(0, 4).map((pr) => ({
      name: pr.name,
      role: pr.role,
      technologies: pr.technologies,
      description: pr.description,
      achievements: pr.achievements
    }));
  }

  if (includeSkills && Array.isArray(profile.skills) && profile.skills.length > 0) {
    snippet.skills = profile.skills.map((s) => (typeof s === 'string' ? s : s.name)).filter(Boolean);
  }

  return snippet;
}

export function buildAnswerPrompt({ question, jobDescription = '', company = '', role = '', profile = {} }) {
  const snippet = buildVerifiedProfileSnippet(profile);
  const systemPrompt = [
    'You are ApplyMate, a factual job application assistant.',
    'STRICT RULES:',
    '1. Use ONLY verified facts present in the candidate profile JSON below.',
    '2. NEVER invent work experience, degrees, certifications, skills, or company-specific history.',
    '3. If the profile lacks enough information, state only what is supported and keep it concise.',
    '4. Write in a natural, professional first-person tone suitable for a job application.'
  ].join('\n');

  const userPrompt = [
    company ? `Target Company: ${company}` : '',
    role ? `Target Role: ${role}` : '',
    jobDescription ? `Job Description Excerpt:\n${jobDescription.slice(0, 1500)}` : '',
    `Application Question:\n${question}`,
    `Verified Candidate Profile:\n${JSON.stringify(snippet, null, 2)}`
  ]
    .filter(Boolean)
    .join('\n\n');

  return { systemPrompt, userPrompt, sentDataPreview: snippet };
}

export function buildJobAnalysisPrompt({ jobDescription, profile = {}, resumes = [] }) {
  const snippet = buildVerifiedProfileSnippet(profile, { includeEducation: true, includeExperience: true, includeProjects: true, includeSkills: true });
  const resumeMeta = resumes.map((r) => ({ id: r.id, name: r.name, domain: r.domain }));

  const systemPrompt = [
    'You are ApplyMate. Analyse the job description and match it strictly against the candidate profile and available resumes.',
    'Return valid JSON with keys: requiredSkills (string[]), domain (string), recommendedResumeId (string), matchingProjects (string[]), matchingSkills (string[]), summary (string).'
  ].join('\n');

  const userPrompt = `Job Description:\n${jobDescription.slice(0, 3000)}\n\nResumes:\n${JSON.stringify(resumeMeta)}\n\nProfile:\n${JSON.stringify(snippet)}`;
  return { systemPrompt, userPrompt, sentDataPreview: { snippet, resumes: resumeMeta } };
}
