import {
  type ChannelMemoryRecord,
  type ChannelRecord,
  type ContentCandidateRecord,
  GeneratedTopicsEnvelopeSchema,
  type ResearchSessionRecord,
  type SkillRecord
} from '@autotube/shared';
import type { AiProviderGateway } from '../ai/aiGateway.js';
import { analyzeTopicSimilarity, normalizeTopic } from '../brain/topicSimilarity.js';
import type { StorageRepository } from '../db/types.js';

export async function generateTopicCandidates(options: {
  repo: StorageRepository;
  gateway: AiProviderGateway;
  userId: string;
  channel: ChannelRecord;
  confirmedMemories: ChannelMemoryRecord[];
  count: number;
  focusArea?: string;
  researchSession?: ResearchSessionRecord | null;
  skill?: SkillRecord | null;
  requestedProviderId?: string;
}): Promise<{
  ok: boolean;
  statusCode: number;
  candidates?: ContentCandidateRecord[];
  providerId: string;
  modelId: string;
  isFixture: boolean;
  errorCode?: string;
  message?: string;
}> {
  const [existingIdeas, allMemories] = await Promise.all([
    options.repo.listTopicIdeas(options.channel.id),
    options.repo.listChannelMemory(options.channel.id)
  ]);

  const pastTopicsSummary = existingIdeas
    .slice(0, 20)
    .map((i) => `- [${i.status}] ${i.topic}`)
    .join('\n');

  const researchSummary = options.researchSession
    ? [
        `--- ATTACHED RESEARCH SESSION (${options.researchSession.id}) ---`,
        `Topic: ${options.researchSession.topic}`,
        `Summary: ${options.researchSession.summary}`,
        `Accessible Sources: ${options.researchSession.sources
          .filter((s) => s.accessStatus === 'accessible' || s.accessStatus === 'owner_provided')
          .map((s) => `${s.title} (${s.url ?? 'owner_provided'})`)
          .join('; ') || 'None'}`
      ].join('\n')
    : 'No attached research session (mark researchRequirements clearly; do NOT fabricate search volume or URLs).';

  const userPrompt = [
    `Generate ${options.count} original faceless YouTube topic candidates tailored to this channel.`,
    options.focusArea ? `Focus area: ${options.focusArea}` : '',
    pastTopicsSummary ? `--- PREVIOUS/REJECTED/PUBLISHED TOPICS (DO NOT REPEAT) ---\n${pastTopicsSummary}` : '',
    researchSummary,
    'Do NOT invent search-volume statistics, CTR guarantees, or fake URLs. Return JSON: { "candidates": [{ "title": string, "mainAngle": string, "viewerBenefit": string, "intendedAudience": string, "researchRequirements": string[], "supportingReferences": string[], "estimatedComplexity": "low"|"medium"|"high", "recommendedDurationSec": number, "confidence": number (0..1), "selectionExplanation": string }] }.'
  ]
    .filter(Boolean)
    .join('\n\n');

  const aiRes = await options.gateway.generateStructured(
    'You are the AutoTube AI Content Strategy Planner. Propose original, high-value, non-repetitive YouTube topics aligned with the Channel Brain profile. Never fabricate metrics or source citations.',
    userPrompt,
    GeneratedTopicsEnvelopeSchema,
    {
      userId: options.userId,
      channelId: options.channel.id,
      operation: 'topic_discovery',
      requestedProviderId: options.requestedProviderId,
      skill: options.skill,
      channel: options.channel,
      confirmedMemories: options.confirmedMemories,
      maxOutputTokens: 1600,
      temperature: 0.5
    }
  );

  if (!aiRes.ok || !aiRes.data) {
    await options.repo.recordGenerationHistory({
      userId: options.userId,
      channelId: options.channel.id,
      operation: 'topic_discovery',
      providerId: aiRes.providerId,
      modelId: aiRes.modelId,
      skillId: options.skill?.id ?? null,
      status: 'failed',
      isFixture: aiRes.isFixture,
      inputSummary: { count: options.count, focusArea: options.focusArea ?? null },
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

  const savedCandidates: ContentCandidateRecord[] = [];
  const avoidedNormalized = options.channel.topicsToAvoid.map((t) => normalizeTopic(t)).filter(Boolean);

  for (const item of aiRes.data.candidates.slice(0, options.count)) {
    const dupCheck = analyzeTopicSimilarity({
      candidateTopic: item.title,
      existingIdeas,
      channelMemories: allMemories,
      threshold: 0.55
    });

    const normTitle = normalizeTopic(item.title);
    const hitsAvoided = avoidedNormalized.some(
      (avoid) => avoid && normTitle.includes(avoid)
    );
    const hasResearch = Boolean(options.researchSession && options.researchSession.sources.length > 0);
    const complexityPenalty = item.estimatedComplexity === 'high' ? 0.08 : item.estimatedComplexity === 'low' ? -0.02 : 0;
    const rawRank =
      0.45 +
      item.confidence * 0.25 +
      (hasResearch ? 0.15 : 0) -
      (dupCheck.isNearDuplicate ? 0.35 : 0) -
      (hitsAvoided ? 0.4 : 0) -
      complexityPenalty;
    const rankingScore = Number(Math.max(0, Math.min(1, rawRank)).toFixed(2));

    const saved = await options.repo.createContentCandidate({
      channelId: options.channel.id,
      researchSessionId: options.researchSession?.id ?? null,
      title: item.title,
      mainAngle: item.mainAngle,
      viewerBenefit: item.viewerBenefit,
      intendedAudience: item.intendedAudience,
      researchRequirements: item.researchRequirements,
      supportingReferences: item.supportingReferences,
      estimatedComplexity: item.estimatedComplexity,
      recommendedDurationSec: item.recommendedDurationSec,
      duplicateCheck: {
        ...dupCheck,
        hitsTopicsToAvoid: hitsAvoided
      },
      confidence: item.confidence,
      selectionExplanation: item.selectionExplanation,
      rankingScore,
      status: 'candidate',
      providerId: aiRes.providerId,
      modelId: aiRes.modelId,
      isFixture: aiRes.isFixture
    });
    savedCandidates.push(saved);
  }

  savedCandidates.sort((a, b) => b.rankingScore - a.rankingScore);

  await options.repo.recordGenerationHistory({
    userId: options.userId,
    channelId: options.channel.id,
    operation: 'topic_discovery',
    providerId: aiRes.providerId,
    modelId: aiRes.modelId,
    skillId: options.skill?.id ?? null,
    status: 'completed',
    isFixture: aiRes.isFixture,
    inputSummary: { count: options.count, focusArea: options.focusArea ?? null },
    outputSummary: {
      candidateCount: savedCandidates.length,
      flaggedDuplicates: savedCandidates.filter(
        (c) => Boolean((c.duplicateCheck as { isNearDuplicate?: boolean }).isNearDuplicate)
      ).length
    }
  });

  return {
    ok: true,
    statusCode: 201,
    candidates: savedCandidates,
    providerId: aiRes.providerId,
    modelId: aiRes.modelId,
    isFixture: aiRes.isFixture
  };
}
