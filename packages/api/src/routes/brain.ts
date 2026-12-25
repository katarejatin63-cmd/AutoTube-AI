import { Router, type Response } from 'express';
import {
  CheckTopicSimilaritySchema,
  CorrectChannelMemorySchema,
  CreateChannelMemorySchema,
  MemoryCategorySchema,
  MemoryConfirmationStatusSchema,
  RecordTopicIdeaSchema,
  TopicIdeaStatusSchema
} from '@autotube/shared';
import {
  analyzeTopicSimilarity,
  normalizeTopic,
  UnconfiguredSemanticAdapter
} from '../brain/topicSimilarity.js';
import type { StorageRepository } from '../db/types.js';
import type { StructuredLogger } from '../security/logger.js';
import {
  requireOwnerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import { asyncRoute, parseBody } from './helpers.js';

async function requireOwnedChannel(
  repo: StorageRepository,
  req: AuthenticatedRequest,
  res: Response
) {
  const channel = await repo.getChannelById(req.authUser!.id, String(req.params.channelId));
  if (!channel) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
    return null;
  }
  return channel;
}

function findAvoidedTopicWarnings(candidateTopic: string, topicsToAvoid: string[]): string[] {
  const normalizedCandidate = normalizeTopic(candidateTopic);
  if (!normalizedCandidate) return [];
  const candidateTokens = new Set(normalizedCandidate.split(' ').filter(Boolean));
  const warnings: string[] = [];

  for (const avoided of topicsToAvoid) {
    const normalizedAvoid = normalizeTopic(avoided);
    if (!normalizedAvoid) continue;
    const avoidTokens = normalizedAvoid.split(' ').filter(Boolean);
    if (avoidTokens.length > 0 && avoidTokens.every((token) => candidateTokens.has(token))) {
      warnings.push(avoided);
    }
  }
  return warnings;
}

function computeChannelAlignmentScore(
  normalizedTopic: string,
  niche: string,
  mainTopics: string[],
  subtopics: string[]
): number {
  const topicTokens = new Set(normalizedTopic.split(' ').filter(Boolean));
  if (topicTokens.size === 0) return 0.5;
  const channelTerms = normalizeTopic([niche, ...mainTopics, ...subtopics].join(' '))
    .split(' ')
    .filter(Boolean);
  if (channelTerms.length === 0) return 0.5;

  const channelSet = new Set(channelTerms);
  let hits = 0;
  for (const token of topicTokens) {
    if (channelSet.has(token)) {
      hits++;
    }
  }
  const ratio = hits / topicTokens.size;
  return Number(Math.min(1, 0.5 + ratio * 0.5).toFixed(2));
}

export function createBrainRouter(repo: StorageRepository, logger: StructuredLogger): Router {
  const router = Router();
  router.use(requireOwnerAuth(repo, logger));

  router.get(
    '/:channelId/memory',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;

      const rawCategory = typeof req.query.category === 'string' ? req.query.category : undefined;
      const rawConfirmation =
        typeof req.query.confirmationStatus === 'string' ? req.query.confirmationStatus : undefined;

      const catParsed = rawCategory ? MemoryCategorySchema.safeParse(rawCategory) : null;
      if (catParsed && !catParsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid memory category filter' });
        return;
      }
      const confParsed = rawConfirmation
        ? MemoryConfirmationStatusSchema.safeParse(rawConfirmation)
        : null;
      if (confParsed && !confParsed.success) {
        res
          .status(400)
          .json({ error: 'VALIDATION_ERROR', message: 'Invalid confirmation status filter' });
        return;
      }

      const memories = await repo.listChannelMemory(channel.id, {
        category: catParsed?.data,
        confirmationStatus: confParsed?.data
      });
      res.json({ memories });
    })
  );

  router.post(
    '/:channelId/memory',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;

      const payload = parseBody(CreateChannelMemorySchema, req.body, res);
      if (!payload) return;

      const memory = await repo.createChannelMemory(channel.id, payload);
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'CHANNEL_MEMORY_CREATED',
        severity: 'info',
        source: 'brain_api',
        ipAddress: req.ip ?? null,
        details: {
          channelId: channel.id,
          memoryId: memory.id,
          category: memory.category,
          confirmationStatus: memory.confirmationStatus
        }
      });
      res.status(201).json({ memory });
    })
  );

  router.patch(
    '/:channelId/memory/:memoryId/correct',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;

      const payload = parseBody(CorrectChannelMemorySchema, req.body, res);
      if (!payload) return;

      const memory = await repo.correctChannelMemory(
        channel.id,
        String(req.params.memoryId),
        payload
      );
      if (!memory) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Channel memory entry not found' });
        return;
      }

      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'CHANNEL_MEMORY_CORRECTED',
        severity: 'info',
        source: 'brain_api',
        ipAddress: req.ip ?? null,
        details: {
          channelId: channel.id,
          memoryId: memory.id,
          reason: payload.reason
        }
      });
      res.json({ memory });
    })
  );

  router.delete(
    '/:channelId/memory/:memoryId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;

      const deleted = await repo.deleteChannelMemory(channel.id, String(req.params.memoryId));
      if (!deleted) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Channel memory entry not found' });
        return;
      }

      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'CHANNEL_MEMORY_DELETED',
        severity: 'info',
        source: 'brain_api',
        ipAddress: req.ip ?? null,
        details: { channelId: channel.id, memoryId: String(req.params.memoryId) }
      });
      res.json({ ok: true });
    })
  );

  router.get(
    '/:channelId/topics',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;

      const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
      const parsedStatus = rawStatus ? TopicIdeaStatusSchema.safeParse(rawStatus) : null;
      if (parsedStatus && !parsedStatus.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid topic status filter' });
        return;
      }

      const topics = await repo.listTopicIdeas(channel.id, parsedStatus?.data);
      res.json({ topics });
    })
  );

  router.post(
    '/:channelId/topics/check',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;

      const payload = parseBody(CheckTopicSimilaritySchema, req.body, res);
      if (!payload) return;

      const [existingIdeas, channelMemories] = await Promise.all([
        repo.listTopicIdeas(channel.id),
        repo.listChannelMemory(channel.id)
      ]);

      const checkResult = analyzeTopicSimilarity({
        candidateTopic: payload.candidateTopic,
        existingIdeas,
        channelMemories,
        threshold: payload.similarityThreshold,
        semanticAdapter: new UnconfiguredSemanticAdapter()
      });
      const avoidedTopicWarnings = findAvoidedTopicWarnings(
        payload.candidateTopic,
        channel.topicsToAvoid
      );

      res.json({ checkResult, avoidedTopicWarnings });
    })
  );

  router.post(
    '/:channelId/topics',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;

      const payload = parseBody(RecordTopicIdeaSchema, req.body, res);
      if (!payload) return;

      const [existingIdeas, channelMemories] = await Promise.all([
        repo.listTopicIdeas(channel.id),
        repo.listChannelMemory(channel.id)
      ]);

      const checkResult = analyzeTopicSimilarity({
        candidateTopic: payload.topic,
        existingIdeas,
        channelMemories,
        threshold: payload.similarityThreshold,
        semanticAdapter: new UnconfiguredSemanticAdapter()
      });
      const avoidedTopicWarnings = findAvoidedTopicWarnings(payload.topic, channel.topicsToAvoid);

      if (checkResult.isNearDuplicate && !payload.overrideDuplicate) {
        res.status(409).json({
          error: 'DUPLICATE_TOPIC_DETECTED',
          message:
            'Candidate topic closely matches previous channel history. Confirm overrideDuplicate=true with an explicit overrideReason to proceed.',
          checkResult,
          avoidedTopicWarnings
        });
        return;
      }

      if (
        payload.overrideDuplicate &&
        (!payload.overrideReason || payload.overrideReason.trim().length < 3)
      ) {
        res.status(400).json({
          error: 'OVERRIDE_REASON_REQUIRED',
          message: 'overrideReason (at least 3 characters) is required when overriding duplicate detection'
        });
        return;
      }

      const normalized = checkResult.normalizedCandidate || normalizeTopic(payload.topic);
      const relevanceScore = computeChannelAlignmentScore(
        normalized,
        channel.niche,
        channel.mainTopics,
        channel.subtopics
      );

      const idea = await repo.createTopicIdea({
        channelId: channel.id,
        topic: payload.topic,
        normalizedTopic: normalized,
        status: payload.status,
        notes: payload.notes ?? null,
        duplicateOverride: payload.overrideDuplicate,
        overrideReason: payload.overrideDuplicate ? payload.overrideReason?.trim() ?? null : null,
        relevanceScore
      });

      if (payload.status === 'approved' || payload.status === 'rejected' || payload.status === 'published') {
        const mappedCategory =
          payload.status === 'approved'
            ? 'approved_content'
            : payload.status === 'rejected'
            ? 'rejected_content'
            : 'published_video_history';
        await repo.createChannelMemory(channel.id, {
          category: mappedCategory,
          content: {
            topic: idea.topic,
            normalizedTopic: idea.normalizedTopic,
            notes: idea.notes,
            ideaId: idea.id
          },
          source: 'owner_topic_history',
          confidence: 1,
          confirmationStatus: 'confirmed',
          relatedProjectId: null,
          relatedVideoId: null
        });
      }

      if (payload.overrideDuplicate) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'TOPIC_DUPLICATE_OVERRIDDEN',
          severity: 'medium',
          source: 'brain_api',
          ipAddress: req.ip ?? null,
          details: {
            channelId: channel.id,
            ideaId: idea.id,
            overrideReason: payload.overrideReason
          }
        });
      }

      res.status(201).json({ idea, checkResult, avoidedTopicWarnings });
    })
  );

  router.delete(
    '/:channelId/topics/:ideaId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;

      const deleted = await repo.deleteTopicIdea(channel.id, String(req.params.ideaId));
      if (!deleted) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Topic idea not found' });
        return;
      }
      res.json({ ok: true });
    })
  );

  return router;
}
