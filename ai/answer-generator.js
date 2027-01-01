/**
 * ApplyMate Answer Generator & Job Description Analyser
 * Works with optional AI when enabled, and provides deterministic local JD keyword matching as fallback.
 */

import { buildAnswerPrompt, buildJobAnalysisPrompt } from './prompt-builder.js';
import { callLLM, isAIConfigured } from './ai-service.js';

export async function generateApplicationAnswer({ question, jobDescription = '', company = '', role = '', profile = {}, preferences = {} }) {
  const { systemPrompt, userPrompt, sentDataPreview } = buildAnswerPrompt({
    question,
    jobDescription,
    company,
    role,
    profile
  });

  const answer = await callLLM({ systemPrompt, userPrompt, preferences });
  return {
    answer,
    sentDataPreview
  };
}

/**
 * Deterministic local JD analysis (works 100% offline without AI).
 */
export function analyseJobDescriptionLocally(jobDescription = '', profile = {}, resumes = []) {
  const jdLower = String(jobDescription || '').toLowerCase();
  const userSkills = (profile.skills || [])
    .map((s) => (typeof s === 'string' ? s : s.name))
    .filter(Boolean);

  const matchingSkills = userSkills.filter((skill) => jdLower.includes(skill.toLowerCase()));

  const matchingProjects = (profile.projects || [])
    .filter((proj) => {
      const text = [proj.name, proj.description, ...(proj.technologies || [])].join(' ').toLowerCase();
      return matchingSkills.some((s) => text.includes(s.toLowerCase()));
    })
    .map((p) => p.name);

  // Recommend best resume by domain keyword overlap
  let recommendedResume = resumes.find((r) => r.isDefault) || resumes[0] || null;
  let bestOverlap = -1;
  for (const r of resumes) {
    const tokens = [r.name, r.domain].filter(Boolean).join(' ').toLowerCase().split(/\s+/);
    const hits = tokens.filter((t) => t.length > 2 && jdLower.includes(t)).length;
    if (hits > bestOverlap) {
      bestOverlap = hits;
      recommendedResume = r;
    }
  }

  return {
    mode: 'local',
    matchingSkills,
    matchingProjects,
    recommendedResumeId: recommendedResume?.id || '',
    recommendedResumeName: recommendedResume?.name || '',
    summary: matchingSkills.length > 0
      ? `Matched ${matchingSkills.length} of your saved skills (${matchingSkills.slice(0, 6).join(', ')}).`
      : 'No direct skill keyword overlap detected; review your full skill list.'
  };
}

export async function analyseJobDescription({ jobDescription, profile = {}, resumes = [], preferences = {} }) {
  const aiCheck = isAIConfigured(preferences);
  if (!aiCheck.ok) {
    return analyseJobDescriptionLocally(jobDescription, profile, resumes);
  }

  const { systemPrompt, userPrompt } = buildJobAnalysisPrompt({ jobDescription, profile, resumes });
  const raw = await callLLM({ systemPrompt, userPrompt, preferences });
  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
    return { mode: 'ai', ...parsed };
  } catch {
    return {
      ...analyseJobDescriptionLocally(jobDescription, profile, resumes),
      aiSummary: raw
    };
  }
}
