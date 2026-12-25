import { z } from 'zod';
import {
  type ChannelMemoryRecord,
  type ChannelRecord,
  GeneratedScriptPayloadSchema,
  type ResearchSessionRecord,
  type ScriptSection,
  type ScriptVersionRecord,
  type SkillRecord,
  StoryboardPayloadSchema,
  type StoryboardRecord,
  type VideoProjectRecord
} from '@autotube/shared';
import type { AiProviderGateway } from '../ai/aiGateway.js';
import type { StorageRepository } from '../db/types.js';

const SingleSectionSchema = z.object({
  heading: z.string().trim().min(2).max(160),
  narration: z.string().trim().min(10).max(8000),
  estimatedDurationSec: z.number().int().min(5).max(1200),
  sourceReferences: z.array(z.string().trim().max(400)).max(12).default([])
});

export function buildScriptFullText(hook: string, sections: ScriptSection[]): string {
  return [
    `[HOOK]\n${hook.trim()}`,
    ...sections.map((s) => `[${s.heading.trim()}]\n${s.narration.trim()}`)
  ].join('\n\n');
}

export function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

export function estimateNarrationDurationSec(wordCount: number, language: string): number {
  const lower = language.toLowerCase();
  const wpm = lower.includes('hindi') || lower.includes('hinglish') ? 130 : 145;
  return Math.max(10, Math.round((wordCount / wpm) * 60));
}

export async function generateProjectScript(options: {
  repo: StorageRepository;
  gateway: AiProviderGateway;
  userId: string;
  channel: ChannelRecord;
  project: VideoProjectRecord;
  language: string;
  targetDurationSec: number;
  researchSession?: ResearchSessionRecord | null;
  additionalInstructions?: string;
  skill?: SkillRecord | null;
  confirmedMemories: ChannelMemoryRecord[];
  requestedProviderId?: string;
}): Promise<{
  ok: boolean;
  statusCode: number;
  scriptVersion?: ScriptVersionRecord;
  extractedClaims?: Array<{ claimText: string; citedSourceUrl?: string | null }>;
  providerId: string;
  modelId: string;
  isFixture: boolean;
  errorCode?: string;
  message?: string;
}> {
  const researchBlock = options.researchSession
    ? [
        `--- VERIFIED RESEARCH SOURCES (${options.researchSession.id}) ---`,
        ...options.researchSession.sources
          .filter((s) => s.accessStatus === 'accessible' || s.accessStatus === 'owner_provided')
          .map(
            (s, i) =>
              `[S${i + 1}] ${s.title} | URL: ${s.url ?? 'owner_provided'} | Published: ${s.publishedAt ?? 'unknown'}\n<<<UNTRUSTED_SOURCE>>>\n${s.contentExcerpt.slice(
                0,
                900
              )}\n<<<END_UNTRUSTED_SOURCE>>>`
          )
      ].join('\n\n')
    : 'No external research session attached: avoid citing specific unverified statistics or inventing URLs.';

  const userPrompt = [
    `Write an original faceless YouTube script for project "${options.project.title}".`,
    `Target Language: ${options.language} (support natural Hindi, English, or Hinglish strictly matching the requested language).`,
    `Target Duration: ${options.targetDurationSec} seconds.`,
    `Storytelling Structure: ${options.channel.storytellingStructure}.`,
    options.additionalInstructions ? `Owner instructions: ${options.additionalInstructions}` : '',
    researchBlock,
    'Avoid generic AI filler and never copy copyrighted scripts or imitate specific creators.',
    'Return JSON: { "title": string, "language": string, "hook": string, "sections": [{ "sectionId": string, "heading": string, "purpose": string, "narration": string, "estimatedDurationSec": number, "sourceReferences": string[] }], "claims": [{ "claimText": string, "citedSourceUrl": string|null }] }.'
  ]
    .filter(Boolean)
    .join('\n\n');

  const aiRes = await options.gateway.generateStructured(
    'You are the AutoTube AI Scriptwriting Engine. Write engaging, accurate, original narration scripts tailored for faceless videos with clear hooks, logical progression, real examples, transitions, conclusions, and optional subtle CTA.',
    userPrompt,
    GeneratedScriptPayloadSchema,
    {
      userId: options.userId,
      channelId: options.channel.id,
      operation: 'script_generation',
      requestedProviderId: options.requestedProviderId,
      skill: options.skill,
      channel: options.channel,
      confirmedMemories: options.confirmedMemories,
      maxOutputTokens: 2048,
      temperature: 0.55
    }
  );

  if (!aiRes.ok || !aiRes.data) {
    await options.repo.recordGenerationHistory({
      userId: options.userId,
      channelId: options.channel.id,
      projectId: options.project.id,
      operation: 'script_generation',
      providerId: aiRes.providerId,
      modelId: aiRes.modelId,
      skillId: options.skill?.id ?? null,
      status: 'failed',
      isFixture: aiRes.isFixture,
      inputSummary: { language: options.language, targetDurationSec: options.targetDurationSec },
      errorCode: aiRes.errorCode ?? null,
      errorMessage: aiRes.message ?? null
    });
    return {
      ok: false,
      statusCode: aiRes.statusCode,
      providerId: aiRes.providerId,
      modelId: aiRes.modelId,
      isFixture: aiRes.isFixture,
      errorCode: aiRes.errorCode,
      message: aiRes.message
    };
  }

  const fullText = buildScriptFullText(aiRes.data.hook, aiRes.data.sections);
  const wordCount = countWords(fullText);
  const sectionSum = aiRes.data.sections.reduce((acc, s) => acc + s.estimatedDurationSec, 0);
  const estimatedDurationSec = sectionSum > 0 ? sectionSum : estimateNarrationDurationSec(wordCount, aiRes.data.language);

  const scriptVersion = await options.repo.createScriptVersion({
    projectId: options.project.id,
    channelId: options.channel.id,
    status: 'draft',
    language: aiRes.data.language,
    title: aiRes.data.title,
    hook: aiRes.data.hook,
    sections: aiRes.data.sections,
    fullText,
    wordCount,
    estimatedDurationSec,
    providerId: aiRes.providerId,
    modelId: aiRes.modelId,
    skillId: options.skill?.id ?? null,
    isFixture: aiRes.isFixture,
    notes: options.researchSession ? `Research session: ${options.researchSession.id}` : null
  });

  await options.repo.recordGenerationHistory({
    userId: options.userId,
    channelId: options.channel.id,
    projectId: options.project.id,
    operation: 'script_generation',
    providerId: aiRes.providerId,
    modelId: aiRes.modelId,
    skillId: options.skill?.id ?? null,
    status: 'completed',
    isFixture: aiRes.isFixture,
    inputSummary: { language: options.language, targetDurationSec: options.targetDurationSec },
    outputSummary: {
      scriptVersionId: scriptVersion.id,
      versionNumber: scriptVersion.versionNumber,
      wordCount,
      sectionCount: scriptVersion.sections.length
    }
  });

  return {
    ok: true,
    statusCode: 201,
    scriptVersion,
    extractedClaims: aiRes.data.claims,
    providerId: aiRes.providerId,
    modelId: aiRes.modelId,
    isFixture: aiRes.isFixture
  };
}

export async function regenerateProjectScriptSection(options: {
  repo: StorageRepository;
  gateway: AiProviderGateway;
  userId: string;
  channel: ChannelRecord;
  project: VideoProjectRecord;
  baseVersion: ScriptVersionRecord;
  sectionId: string;
  instruction: string;
  skill?: SkillRecord | null;
  confirmedMemories: ChannelMemoryRecord[];
  requestedProviderId?: string;
}): Promise<{
  ok: boolean;
  statusCode: number;
  scriptVersion?: ScriptVersionRecord;
  providerId: string;
  modelId: string;
  isFixture: boolean;
  errorCode?: string;
  message?: string;
}> {
  const targetSection = options.baseVersion.sections.find((s) => s.sectionId === options.sectionId);
  if (!targetSection) {
    return {
      ok: false,
      statusCode: 404,
      providerId: 'none',
      modelId: 'none',
      isFixture: false,
      errorCode: 'SECTION_NOT_FOUND',
      message: `Section "${options.sectionId}" not found in script version ${options.baseVersion.versionNumber}`
    };
  }

  const aiRes = await options.gateway.generateStructured(
    'You are revising a single section of an AutoTube AI YouTube script. Keep the rest of the narrative coherent, natural, and original in the specified language.',
    [
      `Project: ${options.baseVersion.title}`,
      `Language: ${options.baseVersion.language}`,
      `Current Section (${targetSection.sectionId}):\nHeading: ${targetSection.heading}\nNarration: ${targetSection.narration}`,
      `Revision instruction: ${options.instruction}`,
      'Return JSON: { "heading": string, "narration": string, "estimatedDurationSec": number, "sourceReferences": string[] }.'
    ].join('\n\n'),
    SingleSectionSchema,
    {
      userId: options.userId,
      channelId: options.channel.id,
      operation: 'script_section_regeneration',
      requestedProviderId: options.requestedProviderId,
      skill: options.skill,
      channel: options.channel,
      confirmedMemories: options.confirmedMemories,
      maxOutputTokens: 900,
      temperature: 0.45
    }
  );

  if (!aiRes.ok || !aiRes.data) {
    return {
      ok: false,
      statusCode: aiRes.statusCode,
      providerId: aiRes.providerId,
      modelId: aiRes.modelId,
      isFixture: aiRes.isFixture,
      errorCode: aiRes.errorCode,
      message: aiRes.message
    };
  }

  const nextSections = options.baseVersion.sections.map((s) =>
    s.sectionId === options.sectionId
      ? {
          ...s,
          heading: aiRes.data!.heading,
          narration: aiRes.data!.narration,
          estimatedDurationSec: aiRes.data!.estimatedDurationSec,
          sourceReferences: aiRes.data!.sourceReferences
        }
      : s
  );
  const fullText = buildScriptFullText(options.baseVersion.hook, nextSections);
  const wordCount = countWords(fullText);
  const estimatedDurationSec = nextSections.reduce((acc, s) => acc + s.estimatedDurationSec, 0);

  // Never overwrite an approved script — always save as a new immutable draft version!
  const newVersion = await options.repo.createScriptVersion({
    projectId: options.project.id,
    channelId: options.channel.id,
    status: 'draft',
    language: options.baseVersion.language,
    title: options.baseVersion.title,
    hook: options.baseVersion.hook,
    sections: nextSections,
    fullText,
    wordCount,
    estimatedDurationSec,
    providerId: aiRes.providerId,
    modelId: aiRes.modelId,
    skillId: options.skill?.id ?? null,
    isFixture: aiRes.isFixture,
    notes: `Regenerated section "${options.sectionId}" from v${options.baseVersion.versionNumber}`
  });

  await options.repo.recordGenerationHistory({
    userId: options.userId,
    channelId: options.channel.id,
    projectId: options.project.id,
    operation: 'script_section_regeneration',
    providerId: aiRes.providerId,
    modelId: aiRes.modelId,
    skillId: options.skill?.id ?? null,
    status: 'completed',
    isFixture: aiRes.isFixture,
    inputSummary: { baseVersionId: options.baseVersion.id, sectionId: options.sectionId },
    outputSummary: { scriptVersionId: newVersion.id, versionNumber: newVersion.versionNumber }
  });

  return {
    ok: true,
    statusCode: 201,
    scriptVersion: newVersion,
    providerId: aiRes.providerId,
    modelId: aiRes.modelId,
    isFixture: aiRes.isFixture
  };
}

export async function generateProjectStoryboard(options: {
  repo: StorageRepository;
  gateway: AiProviderGateway;
  userId: string;
  channel: ChannelRecord;
  project: VideoProjectRecord;
  scriptVersion: ScriptVersionRecord;
  requestedDurationSec: number;
  skill?: SkillRecord | null;
  confirmedMemories: ChannelMemoryRecord[];
  requestedProviderId?: string;
}): Promise<{
  ok: boolean;
  statusCode: number;
  storyboard?: StoryboardRecord;
  providerId: string;
  modelId: string;
  isFixture: boolean;
  errorCode?: string;
  message?: string;
}> {
  const aiRes = await options.gateway.generateStructured(
    'You are the AutoTube AI Storyboard Planner. Break the provided script into validated, faceless-video-ready scenes whose total estimatedDurationSec matches the requested duration. Do not invent unsupported facts or source links.',
    [
      `Script Title: ${options.scriptVersion.title}`,
      `Requested Total Duration: ${options.requestedDurationSec} seconds`,
      `Visual Style: ${options.channel.visualStyle}`,
      `Script:\n${options.scriptVersion.fullText.slice(0, 8000)}`,
      'Return JSON: { "scenes": [{ "sceneId": string, "sceneTitle": string, "narration": string, "estimatedDurationSec": number, "visualDescription": string, "onScreenText": string|null, "transitionSuggestion": string, "sourceReferences": string[], "requiredAssetTypes": ["illustration"|"diagram"|"chart"|"stock_image"|"background"|"text_card"|"animation_cue"] }] }.'
    ].join('\n\n'),
    StoryboardPayloadSchema,
    {
      userId: options.userId,
      channelId: options.channel.id,
      operation: 'storyboard_generation',
      requestedProviderId: options.requestedProviderId,
      skill: options.skill,
      channel: options.channel,
      confirmedMemories: options.confirmedMemories,
      maxOutputTokens: 2048,
      temperature: 0.35
    }
  );

  if (!aiRes.ok || !aiRes.data) {
    await options.repo.recordGenerationHistory({
      userId: options.userId,
      channelId: options.channel.id,
      projectId: options.project.id,
      operation: 'storyboard_generation',
      providerId: aiRes.providerId,
      modelId: aiRes.modelId,
      skillId: options.skill?.id ?? null,
      status: 'failed',
      isFixture: aiRes.isFixture,
      inputSummary: { scriptVersionId: options.scriptVersion.id, requestedDurationSec: options.requestedDurationSec },
      errorCode: aiRes.errorCode ?? null,
      errorMessage: aiRes.message ?? null
    });
    return {
      ok: false,
      statusCode: aiRes.statusCode,
      providerId: aiRes.providerId,
      modelId: aiRes.modelId,
      isFixture: aiRes.isFixture,
      errorCode: aiRes.errorCode,
      message: aiRes.message
    };
  }

  const totalEstimatedDurationSec = aiRes.data.scenes.reduce((acc, s) => acc + s.estimatedDurationSec, 0);
  const durationVariancePct = options.requestedDurationSec > 0
    ? Number(
        (
          (Math.abs(totalEstimatedDurationSec - options.requestedDurationSec) /
            options.requestedDurationSec) *
          100
        ).toFixed(1)
      )
    : 0;

  const storyboard = await options.repo.createStoryboard({
    projectId: options.project.id,
    scriptVersionId: options.scriptVersion.id,
    channelId: options.channel.id,
    scenes: aiRes.data.scenes,
    totalEstimatedDurationSec,
    requestedDurationSec: options.requestedDurationSec,
    durationVariancePct,
    providerId: aiRes.providerId,
    modelId: aiRes.modelId,
    isFixture: aiRes.isFixture
  });

  await options.repo.recordGenerationHistory({
    userId: options.userId,
    channelId: options.channel.id,
    projectId: options.project.id,
    operation: 'storyboard_generation',
    providerId: aiRes.providerId,
    modelId: aiRes.modelId,
    skillId: options.skill?.id ?? null,
    status: 'completed',
    isFixture: aiRes.isFixture,
    inputSummary: { scriptVersionId: options.scriptVersion.id, requestedDurationSec: options.requestedDurationSec },
    outputSummary: {
      storyboardId: storyboard.id,
      sceneCount: storyboard.scenes.length,
      totalEstimatedDurationSec,
      durationVariancePct
    }
  });

  return {
    ok: true,
    statusCode: 201,
    storyboard,
    providerId: aiRes.providerId,
    modelId: aiRes.modelId,
    isFixture: aiRes.isFixture
  };
}
