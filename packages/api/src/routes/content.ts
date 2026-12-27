import { Router, type Response } from 'express';
import {
  ContentCandidateStatusSchema,
  CreateResearchSessionSchema,
  CreateVideoProjectSchema,
  GenerateScriptSchema,
  GenerateStoryboardSchema,
  GenerateTopicsSchema,
  RegenerateScriptSectionSchema,
  resolveOutputOrigin,
  SaveScriptVersionSchema,
  UpdateClaimVerificationSchema,
  UpdateContentCandidateSchema,
  VerifyClaimsSchema
} from '@autotube/shared';
import type { AiProviderGateway } from '../ai/aiGateway.js';
import { analyzeTopicSimilarity, normalizeTopic } from '../brain/topicSimilarity.js';
import { runScriptClaimVerification } from '../content/claimVerifier.js';
import { generateTopicCandidates } from '../content/contentPlanner.js';
import {
  buildScriptFullText,
  countWords,
  estimateNarrationDurationSec,
  generateProjectScript,
  generateProjectStoryboard,
  regenerateProjectScriptSection
} from '../content/scriptEngine.js';
import type { StorageRepository } from '../db/types.js';
import {
  type DnsLookupFn,
  type ResearchFetchLike,
  runResearchSession
} from '../research/researchEngine.js';
import type { StructuredLogger } from '../security/logger.js';
import { detectPromptInjectionSignals } from '../security/promptInjectionGuard.js';
import {
  requireOwnerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import { asyncRoute, parseBody } from './helpers.js';

async function requireOwnedChannel(repo: StorageRepository, req: AuthenticatedRequest, res: Response) {
  const channel = await repo.getChannelById(req.authUser!.id, String(req.params.channelId));
  if (!channel) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
    return null;
  }
  return channel;
}

async function resolveApprovedDeclarativeSkill(
  repo: StorageRepository,
  skillId: string | undefined,
  res: Response
) {
  if (!skillId) return { ok: true as const, skill: null };
  const skill = await repo.getSkillById(skillId);
  if (!skill) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Selected skill not found' });
    return { ok: false as const };
  }
  if (
    !skill.active ||
    skill.executionMode !== 'declarative_prompt_only' ||
    skill.securityStatus !== 'inspected_safe_declarative'
  ) {
    res.status(403).json({
      error: 'SKILL_EXECUTION_BLOCKED',
      message: 'Only active, inspected declarative prompt-only skills can be attached to AI generation'
    });
    return { ok: false as const };
  }
  return { ok: true as const, skill };
}

export function createContentRouter(options: {
  repo: StorageRepository;
  logger: StructuredLogger;
  gateway: AiProviderGateway;
  researchFetchImpl?: ResearchFetchLike;
  researchDnsLookupImpl?: DnsLookupFn;
}): Router {
  const { repo, logger, gateway, researchFetchImpl, researchDnsLookupImpl } = options;
  const router = Router();
  router.use(requireOwnerAuth(repo, logger));

  // ===== RESEARCH SESSIONS =====
  router.get(
    '/:channelId/research',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;
      const sessions = await repo.listResearchSessions(channel.id);
      res.json({ sessions });
    })
  );

  router.post(
    '/:channelId/research',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;

      const payload = parseBody(CreateResearchSessionSchema, req.body, res);
      if (!payload) return;

      const skillCheck = await resolveApprovedDeclarativeSkill(repo, payload.skillId, res);
      if (!skillCheck.ok) return;

      const confirmedMemories = await repo.listChannelMemory(channel.id, {
        confirmationStatus: 'confirmed'
      });

      const { session, outputOrigin, synthesisError } = await runResearchSession({
        repo,
        gateway,
        fetchImpl: researchFetchImpl,
        dnsLookupImpl: researchDnsLookupImpl,
        input: {
          userId: req.authUser!.id,
          channel,
          topic: payload.topic,
          sourceUrls: payload.sourceUrls,
          rssFeedUrls: payload.rssFeedUrls,
          existingReferences: payload.existingReferences,
          synthesizeWithAi: payload.synthesizeWithAi,
          skill: skillCheck.skill,
          confirmedMemories,
          requestedProviderId: payload.providerId
        }
      });

      const untrustedText = [
        payload.topic,
        ...session.sources.map((s) => s.contentExcerpt),
        ...payload.existingReferences.map((r) => r.excerpt)
      ].join('\n');
      const injectionCheck = detectPromptInjectionSignals(untrustedText);
      if (injectionCheck.flagged) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'PROMPT_INJECTION_SIGNAL_DETECTED',
          severity: 'high',
          source: 'autotube_shield_research_guard',
          ipAddress: req.ip ?? null,
          details: {
            channelId: channel.id,
            sessionId: session.id,
            riskScore: injectionCheck.riskScore,
            matchedCategories: injectionCheck.matchedCategories
          }
        });
      }

      res.status(201).json({
        session,
        outputOrigin,
        synthesisError: synthesisError ?? null,
        securityCheck: injectionCheck
      });
    })
  );

  // ===== CONTENT CANDIDATES & TOPIC PLANNER =====
  router.get(
    '/:channelId/candidates',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;
      const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
      const parsedStatus = rawStatus ? ContentCandidateStatusSchema.safeParse(rawStatus) : null;
      if (parsedStatus && !parsedStatus.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid candidate status filter' });
        return;
      }
      const candidates = await repo.listContentCandidates(channel.id, parsedStatus?.data);
      res.json({ candidates });
    })
  );

  router.post(
    '/:channelId/candidates/generate',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;

      const payload = parseBody(GenerateTopicsSchema, req.body, res);
      if (!payload) return;

      const skillCheck = await resolveApprovedDeclarativeSkill(repo, payload.skillId, res);
      if (!skillCheck.ok) return;

      let researchSession = null;
      if (payload.researchSessionId) {
        researchSession = await repo.getResearchSessionById(channel.id, payload.researchSessionId);
        if (!researchSession) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Research session not found' });
          return;
        }
      }

      const confirmedMemories = await repo.listChannelMemory(channel.id, {
        confirmationStatus: 'confirmed'
      });

      const result = await generateTopicCandidates({
        repo,
        gateway,
        userId: req.authUser!.id,
        channel,
        confirmedMemories,
        count: payload.count,
        focusArea: payload.focusArea,
        researchSession,
        skill: skillCheck.skill,
        requestedProviderId: payload.providerId
      });

      if (!result.ok) {
        res.status(result.statusCode).json({
          error: result.errorCode ?? 'AI_PROVIDER_UNAVAILABLE',
          outputOrigin: resolveOutputOrigin({
            isFixture: result.isFixture,
            providerId: result.providerId,
            errorCode: result.errorCode ?? 'AI_PROVIDER_UNAVAILABLE'
          }),
          message: result.message ?? 'Topic generation failed',
          providerId: result.providerId,
          modelId: result.modelId
        });
        return;
      }

      res.status(201).json({
        candidates: result.candidates,
        providerId: result.providerId,
        modelId: result.modelId,
        isFixture: result.isFixture,
        outputOrigin: resolveOutputOrigin({
          isFixture: result.isFixture,
          providerId: result.providerId,
          status: 'completed'
        })
      });
    })
  );

  router.patch(
    '/:channelId/candidates/:candidateId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;

      const payload = parseBody(UpdateContentCandidateSchema, req.body, res);
      if (!payload) return;

      const existing = await repo.getContentCandidateById(channel.id, String(req.params.candidateId));
      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Content candidate not found' });
        return;
      }

      const nextTitle = payload.title ?? existing.title;
      let linkedIdeaId = existing.ideaId;
      let createdProject = null;
      let duplicateCheck = existing.duplicateCheck;

      if (payload.status === 'approved' && existing.status !== 'approved') {
        const [ideas, memories] = await Promise.all([
          repo.listTopicIdeas(channel.id),
          repo.listChannelMemory(channel.id)
        ]);
        const sim = analyzeTopicSimilarity({
          candidateTopic: nextTitle,
          existingIdeas: ideas,
          channelMemories: memories,
          threshold: 0.55
        });
        duplicateCheck = { ...sim };

        if (sim.isNearDuplicate && !payload.overrideDuplicate) {
          res.status(409).json({
            error: 'DUPLICATE_TOPIC_DETECTED',
            message: 'Approved topic closely matches existing channel history. Provide overrideDuplicate=true with overrideReason.',
            checkResult: sim
          });
          return;
        }
        if (
          payload.overrideDuplicate &&
          (!payload.overrideReason || payload.overrideReason.trim().length < 3)
        ) {
          res.status(400).json({
            error: 'OVERRIDE_REASON_REQUIRED',
            message: 'overrideReason (min 3 characters) required to override duplicate check'
          });
          return;
        }

        const idea = await repo.createTopicIdea({
          channelId: channel.id,
          topic: nextTitle,
          normalizedTopic: sim.normalizedCandidate || normalizeTopic(nextTitle),
          status: 'approved',
          notes: payload.mainAngle ?? existing.mainAngle,
          duplicateOverride: payload.overrideDuplicate,
          overrideReason: payload.overrideDuplicate ? payload.overrideReason?.trim() ?? null : null,
          relevanceScore: existing.rankingScore
        });
        linkedIdeaId = idea.id;

        await repo.createChannelMemory(channel.id, {
          category: 'approved_content',
          content: { topic: nextTitle, candidateId: existing.id, ideaId: idea.id },
          source: 'content_planner_owner_approval',
          confidence: 1,
          confirmationStatus: 'confirmed',
          relatedProjectId: null,
          relatedVideoId: null
        });

        if (payload.createProject) {
          createdProject = await repo.createVideoProject({
            channelId: channel.id,
            ideaId: idea.id,
            title: nextTitle,
            durationSec: payload.recommendedDurationSec ?? existing.recommendedDurationSec,
            format: channel.videoFormats[0] ?? '16:9',
            status: 'draft'
          });
        }

        if (payload.overrideDuplicate) {
          await safeRecordSecurityEvent(repo, logger, {
            eventType: 'TOPIC_DUPLICATE_OVERRIDDEN',
            severity: 'medium',
            source: 'content_planner_api',
            ipAddress: req.ip ?? null,
            details: { channelId: channel.id, candidateId: existing.id, reason: payload.overrideReason }
          });
        }
      } else if (payload.status === 'rejected' && existing.status !== 'rejected') {
        await repo.createChannelMemory(channel.id, {
          category: 'rejected_content',
          content: { topic: nextTitle, candidateId: existing.id },
          source: 'content_planner_owner_rejection',
          confidence: 1,
          confirmationStatus: 'confirmed',
          relatedProjectId: null,
          relatedVideoId: null
        });
      }

      const updated = await repo.updateContentCandidate(channel.id, existing.id, {
        title: payload.title,
        mainAngle: payload.mainAngle,
        viewerBenefit: payload.viewerBenefit,
        intendedAudience: payload.intendedAudience,
        recommendedDurationSec: payload.recommendedDurationSec,
        status: payload.status,
        ideaId: linkedIdeaId,
        duplicateCheck: duplicateCheck as Record<string, unknown>
      });

      res.json({ candidate: updated, project: createdProject });
    })
  );

  // ===== VIDEO PROJECTS (SCRIPT STUDIO) =====
  router.get(
    '/:channelId/projects',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;
      const projects = await repo.listVideoProjects(channel.id);
      res.json({ projects });
    })
  );

  router.post(
    '/:channelId/projects',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;
      const payload = parseBody(CreateVideoProjectSchema, req.body, res);
      if (!payload) return;
      const project = await repo.createVideoProject({
        channelId: channel.id,
        ideaId: payload.ideaId ?? null,
        title: payload.title,
        durationSec: payload.durationSec,
        format: payload.format,
        status: 'draft'
      });
      res.status(201).json({ project });
    })
  );

  router.get(
    '/projects/:projectId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const project = await repo.getVideoProjectById(req.authUser!.id, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Project not found' });
        return;
      }
      const [scriptVersions, storyboards, claims, history] = await Promise.all([
        repo.listScriptVersions(project.id),
        repo.listStoryboards(project.id),
        repo.listClaimVerifications(project.id),
        repo.listGenerationHistory(project.channelId, project.id, 50)
      ]);
      res.json({ project, scriptVersions, storyboards, claims, history });
    })
  );

  router.post(
    '/projects/:projectId/scripts/generate',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const project = await repo.getVideoProjectById(req.authUser!.id, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Project not found' });
        return;
      }
      const channel = await repo.getChannelById(req.authUser!.id, project.channelId);
      if (!channel) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
        return;
      }

      const payload = parseBody(GenerateScriptSchema, req.body ?? {}, res);
      if (!payload) return;

      const skillCheck = await resolveApprovedDeclarativeSkill(repo, payload.skillId, res);
      if (!skillCheck.ok) return;

      let researchSession = null;
      if (payload.researchSessionId) {
        researchSession = await repo.getResearchSessionById(channel.id, payload.researchSessionId);
        if (!researchSession) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Research session not found' });
          return;
        }
      }

      const confirmedMemories = await repo.listChannelMemory(channel.id, {
        confirmationStatus: 'confirmed'
      });

      const result = await generateProjectScript({
        repo,
        gateway,
        userId: req.authUser!.id,
        channel,
        project,
        language: payload.language ?? channel.language,
        targetDurationSec: payload.targetDurationSec ?? (project.durationSec || channel.preferredDurationSec),
        researchSession,
        additionalInstructions: payload.additionalInstructions,
        skill: skillCheck.skill,
        confirmedMemories,
        requestedProviderId: payload.providerId
      });

      if (!result.ok || !result.scriptVersion) {
        res.status(result.statusCode).json({
          error: result.errorCode ?? 'AI_PROVIDER_UNAVAILABLE',
          outputOrigin: resolveOutputOrigin({
            isFixture: result.isFixture,
            providerId: result.providerId,
            errorCode: result.errorCode ?? 'AI_PROVIDER_UNAVAILABLE'
          }),
          message: result.message ?? 'Script generation failed',
          providerId: result.providerId,
          modelId: result.modelId
        });
        return;
      }

      const claims = await runScriptClaimVerification({
        repo,
        projectId: project.id,
        scriptVersion: result.scriptVersion,
        researchSessionId: researchSession?.id ?? null,
        sources: researchSession?.sources ?? [],
        explicitClaims: result.extractedClaims
      });

      res.status(201).json({
        scriptVersion: result.scriptVersion,
        claims,
        providerId: result.providerId,
        modelId: result.modelId,
        isFixture: result.isFixture,
        outputOrigin: result.scriptVersion.outputOrigin
      });
    })
  );

  router.post(
    '/projects/:projectId/scripts/:versionId/regenerate-section',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const project = await repo.getVideoProjectById(req.authUser!.id, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Project not found' });
        return;
      }
      const channel = await repo.getChannelById(req.authUser!.id, project.channelId);
      if (!channel) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
        return;
      }
      const baseVersion = await repo.getScriptVersionById(project.id, String(req.params.versionId));
      if (!baseVersion) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Base script version not found' });
        return;
      }

      const payload = parseBody(RegenerateScriptSectionSchema, req.body, res);
      if (!payload) return;

      const skillCheck = await resolveApprovedDeclarativeSkill(repo, payload.skillId, res);
      if (!skillCheck.ok) return;

      const confirmedMemories = await repo.listChannelMemory(channel.id, {
        confirmationStatus: 'confirmed'
      });

      const result = await regenerateProjectScriptSection({
        repo,
        gateway,
        userId: req.authUser!.id,
        channel,
        project,
        baseVersion,
        sectionId: payload.sectionId,
        instruction: payload.instruction,
        skill: skillCheck.skill,
        confirmedMemories,
        requestedProviderId: payload.providerId
      });

      if (!result.ok || !result.scriptVersion) {
        res.status(result.statusCode).json({
          error: result.errorCode ?? 'AI_PROVIDER_UNAVAILABLE',
          outputOrigin: resolveOutputOrigin({
            isFixture: result.isFixture,
            providerId: result.providerId,
            errorCode: result.errorCode ?? 'AI_PROVIDER_UNAVAILABLE'
          }),
          message: result.message ?? 'Section regeneration failed',
          providerId: result.providerId,
          modelId: result.modelId
        });
        return;
      }

      res.status(201).json({
        scriptVersion: result.scriptVersion,
        providerId: result.providerId,
        modelId: result.modelId,
        isFixture: result.isFixture,
        outputOrigin: result.scriptVersion.outputOrigin
      });
    })
  );

  // Manual edit ALWAYS creates a new immutable script version (never overwrites an approved script)
  router.post(
    '/projects/:projectId/scripts',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const project = await repo.getVideoProjectById(req.authUser!.id, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Project not found' });
        return;
      }
      const payload = parseBody(SaveScriptVersionSchema, req.body, res);
      if (!payload) return;

      const fullText = buildScriptFullText(payload.hook, payload.sections);
      const wordCount = countWords(fullText);
      const sectionSum = payload.sections.reduce((acc, s) => acc + s.estimatedDurationSec, 0);
      const estimatedDurationSec = sectionSum > 0 ? sectionSum : estimateNarrationDurationSec(wordCount, payload.language);

      const scriptVersion = await repo.createScriptVersion({
        projectId: project.id,
        channelId: project.channelId,
        status: 'draft',
        language: payload.language,
        title: payload.title,
        hook: payload.hook,
        sections: payload.sections,
        fullText,
        wordCount,
        estimatedDurationSec,
        providerId: 'owner_manual_edit',
        modelId: 'human',
        skillId: null,
        isFixture: false,
        notes: payload.notes ?? 'Manual owner revision'
      });

      await repo.recordGenerationHistory({
        userId: req.authUser!.id,
        channelId: project.channelId,
        projectId: project.id,
        operation: 'script_manual_edit',
        providerId: 'owner_manual_edit',
        modelId: 'human',
        status: 'manual_edit',
        outputSummary: {
          scriptVersionId: scriptVersion.id,
          versionNumber: scriptVersion.versionNumber,
          outputOrigin: 'MANUALLY_EDITED'
        }
      });

      res.status(201).json({ scriptVersion, outputOrigin: 'MANUALLY_EDITED' });
    })
  );

  router.post(
    '/projects/:projectId/scripts/:versionId/approve',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const project = await repo.getVideoProjectById(req.authUser!.id, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Project not found' });
        return;
      }
      const approved = await repo.approveScriptVersion(project.id, String(req.params.versionId));
      if (!approved) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Script version not found' });
        return;
      }
      await repo.createChannelMemory(project.channelId, {
        category: 'approved_content',
        content: {
          title: approved.title,
          projectId: project.id,
          scriptVersionId: approved.id,
          versionNumber: approved.versionNumber
        },
        source: 'script_studio_owner_approval',
        confidence: 1,
        confirmationStatus: 'confirmed',
        relatedProjectId: project.id,
        relatedVideoId: null
      });
      res.json({ scriptVersion: approved });
    })
  );

  // ===== STORYBOARDS =====
  router.post(
    '/projects/:projectId/storyboards/generate',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const project = await repo.getVideoProjectById(req.authUser!.id, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Project not found' });
        return;
      }
      const channel = await repo.getChannelById(req.authUser!.id, project.channelId);
      if (!channel) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
        return;
      }
      const payload = parseBody(GenerateStoryboardSchema, req.body, res);
      if (!payload) return;

      const scriptVersion = await repo.getScriptVersionById(project.id, payload.scriptVersionId);
      if (!scriptVersion) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Script version not found' });
        return;
      }

      const skillCheck = await resolveApprovedDeclarativeSkill(repo, payload.skillId, res);
      if (!skillCheck.ok) return;

      const confirmedMemories = await repo.listChannelMemory(channel.id, {
        confirmationStatus: 'confirmed'
      });

      const result = await generateProjectStoryboard({
        repo,
        gateway,
        userId: req.authUser!.id,
        channel,
        project,
        scriptVersion,
        requestedDurationSec:
          payload.requestedDurationSec ?? (project.durationSec || scriptVersion.estimatedDurationSec),
        skill: skillCheck.skill,
        confirmedMemories,
        requestedProviderId: payload.providerId
      });

      if (!result.ok || !result.storyboard) {
        res.status(result.statusCode).json({
          error: result.errorCode ?? 'AI_PROVIDER_UNAVAILABLE',
          outputOrigin: resolveOutputOrigin({
            isFixture: result.isFixture,
            providerId: result.providerId,
            errorCode: result.errorCode ?? 'AI_PROVIDER_UNAVAILABLE'
          }),
          message: result.message ?? 'Storyboard generation failed',
          providerId: result.providerId,
          modelId: result.modelId
        });
        return;
      }

      res.status(201).json({
        storyboard: result.storyboard,
        providerId: result.providerId,
        modelId: result.modelId,
        isFixture: result.isFixture,
        outputOrigin: result.storyboard.outputOrigin
      });
    })
  );

  // ===== FACTUAL CLAIM VERIFICATION =====
  router.post(
    '/projects/:projectId/claims/verify',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const project = await repo.getVideoProjectById(req.authUser!.id, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Project not found' });
        return;
      }
      const payload = parseBody(VerifyClaimsSchema, req.body, res);
      if (!payload) return;

      const scriptVersion = await repo.getScriptVersionById(project.id, payload.scriptVersionId);
      if (!scriptVersion) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Script version not found' });
        return;
      }

      let researchSession = null;
      if (payload.researchSessionId) {
        researchSession = await repo.getResearchSessionById(project.channelId, payload.researchSessionId);
        if (!researchSession) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Research session not found' });
          return;
        }
      }

      const claims = await runScriptClaimVerification({
        repo,
        projectId: project.id,
        scriptVersion,
        researchSessionId: researchSession?.id ?? null,
        sources: researchSession?.sources ?? []
      });

      res.json({ claims });
    })
  );

  router.patch(
    '/projects/:projectId/claims/:claimId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const project = await repo.getVideoProjectById(req.authUser!.id, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Project not found' });
        return;
      }
      const payload = parseBody(UpdateClaimVerificationSchema, req.body, res);
      if (!payload) return;

      const updated = await repo.updateClaimVerification(project.id, String(req.params.claimId), payload);
      if (!updated) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Claim verification record not found' });
        return;
      }
      res.json({ claim: updated });
    })
  );

  router.get(
    '/:channelId/history',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await requireOwnedChannel(repo, req, res);
      if (!channel) return;
      const history = await repo.listGenerationHistory(channel.id, undefined, 50);
      res.json({ history });
    })
  );

  return router;
}
