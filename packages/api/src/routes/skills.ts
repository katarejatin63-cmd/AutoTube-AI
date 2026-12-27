import { Router } from 'express';
import { z } from 'zod';
import { ExecuteSkillSchema, RegisterSkillSchema } from '@autotube/shared';
import type { AiProviderGateway } from '../ai/aiGateway.js';
import type { AppConfig } from '../config.js';
import type { StorageRepository } from '../db/types.js';
import type { StructuredLogger } from '../security/logger.js';
import { detectPromptInjectionSignals } from '../security/promptInjectionGuard.js';
import {
  requireOwnerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import {
  GitHubSkillInspector,
  SkillSecurityError,
  type SkillFetchLike
} from '../skills/githubSkillInspector.js';
import { asyncRoute, parseBody } from './helpers.js';

export interface CreateSkillsRouterOptions {
  config: AppConfig;
  repo: StorageRepository;
  logger: StructuredLogger;
  skillFetchImpl?: SkillFetchLike;
  gateway: AiProviderGateway;
}

export function createSkillsRouter({
  config,
  repo,
  logger,
  skillFetchImpl,
  gateway
}: CreateSkillsRouterOptions): Router {
  const router = Router();
  router.use(requireOwnerAuth(repo, logger));

  const inspector = new GitHubSkillInspector(
    skillFetchImpl,
    config.githubSkillsToken ?? config.githubDispatch.token
  );

  router.get(
    '/providers/status',
    asyncRoute(async (_req, res) => {
      const provider = await gateway.getActiveProviderStatus();
      res.json({
        provider,
        costPolicy: 'INR_0_FREE_ONLY'
      });
    })
  );

  router.get(
    '/',
    asyncRoute(async (_req, res) => {
      const skills = await repo.listSkills();
      res.json({ skills });
    })
  );

  router.get(
    '/executions',
    asyncRoute(async (req, res) => {
      let skillId: string | undefined;
      if (typeof req.query.skillId === 'string' && req.query.skillId.length > 0) {
        const parsedId = z.string().uuid().safeParse(req.query.skillId);
        if (!parsedId.success) {
          res.status(400).json({ error: 'VALIDATION_ERROR', message: 'skillId must be a valid UUID' });
          return;
        }
        skillId = parsedId.data;
      }

      const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50;
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50;
      const executions = await repo.listSkillExecutions(skillId, limit);
      res.json({ executions });
    })
  );

  router.post(
    '/register',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(RegisterSkillSchema, req.body, res);
      if (!payload) return;

      let inspected;
      try {
        inspected = await inspector.inspectRepository({
          repositoryUrl: payload.repositoryUrl,
          commitRef: payload.commitRef,
          skillPath: payload.skillPath,
          category: payload.category
        });
      } catch (err) {
        if (err instanceof SkillSecurityError) {
          await safeRecordSecurityEvent(repo, logger, {
            eventType: 'SKILL_INSPECTION_BLOCKED',
            severity: err.statusCode >= 500 ? 'medium' : 'high',
            source: 'autotube_shield_skills',
            ipAddress: req.ip ?? null,
            details: {
              repositoryUrl: payload.repositoryUrl,
              code: err.code,
              reason: err.message
            }
          });
          res.status(err.statusCode).json({ error: err.code, message: err.message });
          return;
        }
        throw err;
      }

      const existingSkills = await repo.listSkills();
      const existingByName = existingSkills.find((s) => s.skillName === inspected.skillName);
      if (existingByName && existingByName.repositoryUrl !== inspected.repositoryUrl) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'SKILL_NAME_COLLISION_BLOCKED',
          severity: 'high',
          source: 'autotube_shield_skills',
          ipAddress: req.ip ?? null,
          details: {
            skillName: inspected.skillName,
            existingRepo: existingByName.repositoryUrl,
            attemptedRepo: inspected.repositoryUrl
          }
        });
        res.status(409).json({
          error: 'SKILL_NAME_CONFLICT',
          message: `A skill named "${inspected.skillName}" is already registered from ${existingByName.repositoryUrl}. Cross-repository overwrite is blocked.`
        });
        return;
      }

      const existingSameRepo = existingSkills.find(
        (s) => s.repositoryUrl === inspected.repositoryUrl && s.skillName === inspected.skillName
      );

      if (
        existingSameRepo &&
        existingSameRepo.pinnedCommit !== inspected.pinnedCommit &&
        !payload.commitRef
      ) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'SKILL_PINNED_REVISION_CONFLICT',
          severity: 'medium',
          source: 'autotube_shield_skills',
          ipAddress: req.ip ?? null,
          details: {
            skillId: existingSameRepo.id,
            existingCommit: existingSameRepo.pinnedCommit,
            remoteCommit: inspected.pinnedCommit
          }
        });
        res.status(409).json({
          error: 'PINNED_COMMIT_CONFLICT',
          message: `Skill "${existingSameRepo.skillName}" is already pinned to commit ${existingSameRepo.pinnedCommit}. Pass an explicit commitRef to update the pinned revision.`
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const isActivatable =
        inspected.securityStatus === 'inspected_safe_declarative' &&
        inspected.executionMode === 'declarative_prompt_only' &&
        inspected.licenseVerified;

      const savedSkill = await repo.upsertSkill({
        skillName: inspected.skillName,
        description: inspected.description,
        repositoryUrl: inspected.repositoryUrl,
        pinnedCommit: inspected.pinnedCommit,
        version: inspected.version,
        license: inspected.license,
        licenseVerified: inspected.licenseVerified,
        category: inspected.category,
        executionMode: inspected.executionMode,
        manifest: inspected.manifest,
        requiredPermissions: inspected.requiredPermissions,
        dependencies: inspected.dependencies,
        inspectionReport: inspected.inspectionReport,
        securityStatus: inspected.securityStatus,
        active: false,
        lastVerifiedAt: nowIso,
        changeEntry: {
          timestamp: nowIso,
          action: existingSameRepo ? 'reinspected_revision' : 'registered_and_inspected',
          pinnedCommit: inspected.pinnedCommit,
          note: `status=${inspected.securityStatus}, mode=${inspected.executionMode}, license=${inspected.license}`
        }
      });

      await safeRecordSecurityEvent(repo, logger, {
        eventType: isActivatable ? 'SKILL_REGISTERED_SAFE' : 'SKILL_SECURITY_RESTRICTED',
        severity: inspected.securityStatus === 'rejected_malicious' ? 'high' : 'info',
        source: 'autotube_shield_skills',
        ipAddress: req.ip ?? null,
        details: {
          skillId: savedSkill.id,
          skillName: savedSkill.skillName,
          pinnedCommit: savedSkill.pinnedCommit,
          securityStatus: savedSkill.securityStatus,
          executionMode: savedSkill.executionMode,
          license: savedSkill.license,
          findingsCount: savedSkill.inspectionReport.findings.length
        }
      });

      res.status(201).json({
        skill: savedSkill,
        policyDecision: {
          activatable: isActivatable,
          reason: isActivatable
            ? 'Verified declarative prompt-only skill with permissive license'
            : `Activation restricted (${savedSkill.securityStatus}; executionMode=${savedSkill.executionMode})`
        }
      });
    })
  );

  router.post(
    '/:id/activate',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const skill = await repo.getSkillById(String(req.params.id));
      if (!skill) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Skill not found' });
        return;
      }

      if (
        skill.securityStatus !== 'inspected_safe_declarative' ||
        skill.executionMode !== 'declarative_prompt_only' ||
        !skill.licenseVerified
      ) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'SKILL_ACTIVATION_BLOCKED',
          severity: 'high',
          source: 'autotube_shield_skills',
          ipAddress: req.ip ?? null,
          details: {
            skillId: skill.id,
            skillName: skill.skillName,
            securityStatus: skill.securityStatus,
            executionMode: skill.executionMode,
            licenseVerified: skill.licenseVerified
          }
        });
        res.status(403).json({
          error: 'SKILL_ACTIVATION_BLOCKED',
          message: `AutoTube Shield blocked activation: securityStatus=${skill.securityStatus}, executionMode=${skill.executionMode}, licenseVerified=${skill.licenseVerified}`,
          skill
        });
        return;
      }

      const updated = await repo.setSkillActive(
        skill.id,
        true,
        'Activated by owner after static inspection passed'
      );
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'SKILL_ACTIVATED',
        severity: 'info',
        source: 'skills_api',
        ipAddress: req.ip ?? null,
        details: { skillId: skill.id, skillName: skill.skillName, pinnedCommit: skill.pinnedCommit }
      });

      res.json({ skill: updated });
    })
  );

  router.post(
    '/:id/deactivate',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const updated = await repo.setSkillActive(
        String(req.params.id),
        false,
        'Deactivated by owner'
      );
      if (!updated) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Skill not found' });
        return;
      }
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'SKILL_DEACTIVATED',
        severity: 'info',
        source: 'skills_api',
        ipAddress: req.ip ?? null,
        details: { skillId: updated.id, skillName: updated.skillName }
      });
      res.json({ skill: updated });
    })
  );

  router.delete(
    '/:id',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const deleted = await repo.deleteSkill(String(req.params.id));
      if (!deleted) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Skill not found' });
        return;
      }
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'SKILL_DELETED',
        severity: 'info',
        source: 'skills_api',
        ipAddress: req.ip ?? null,
        details: { skillId: String(req.params.id) }
      });
      res.json({ ok: true });
    })
  );

  router.post(
    '/:id/execute',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(ExecuteSkillSchema, req.body, res);
      if (!payload) return;

      const skill = await repo.getSkillById(String(req.params.id));
      if (!skill) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Skill not found' });
        return;
      }

      if (
        !skill.active ||
        skill.executionMode !== 'declarative_prompt_only' ||
        skill.securityStatus !== 'inspected_safe_declarative'
      ) {
        const providerStatus = await gateway.getActiveProviderStatus(payload.providerId);
        const blockedRecord = await repo.recordSkillExecution({
          skillId: skill.id,
          channelId: payload.channelId ?? null,
          providerId: providerStatus.id,
          status: 'blocked',
          inputPayload: { taskInput: payload.taskInput },
          outputPayload: {},
          errorMessage: `Skill execution blocked (active=${skill.active}, mode=${skill.executionMode}, status=${skill.securityStatus})`
        });
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'SKILL_EXECUTION_BLOCKED',
          severity: 'high',
          source: 'autotube_shield_skills',
          ipAddress: req.ip ?? null,
          details: {
            skillId: skill.id,
            active: skill.active,
            executionMode: skill.executionMode,
            securityStatus: skill.securityStatus
          }
        });
        res.status(403).json({
          error: 'SKILL_EXECUTION_BLOCKED',
          message: blockedRecord.errorMessage,
          execution: blockedRecord
        });
        return;
      }

      const injectionCheck = detectPromptInjectionSignals(
        `${payload.taskInput}\n${skill.description ?? ''}\n${skill.manifest.instructions ?? ''}`
      );
      if (injectionCheck.flagged) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'PROMPT_INJECTION_SIGNAL_DETECTED',
          severity: 'high',
          source: 'autotube_shield_skills',
          ipAddress: req.ip ?? null,
          details: {
            skillId: skill.id,
            skillName: skill.skillName,
            riskScore: injectionCheck.riskScore,
            matchedCategories: injectionCheck.matchedCategories
          }
        });
      }

      let channel = null;
      let confirmedMemories: Awaited<ReturnType<StorageRepository['listChannelMemory']>> = [];
      if (payload.channelId) {
        channel = await repo.getChannelById(req.authUser!.id, payload.channelId);
        if (!channel) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
          return;
        }
        confirmedMemories = await repo.listChannelMemory(channel.id, {
          confirmationStatus: 'confirmed'
        });
      }

      const gatewayRes = await gateway.generateText(
        'You are executing an approved declarative prompt-only skill inside AutoTube AI.',
        `--- TASK INPUT ---\n${payload.taskInput}`,
        {
          userId: req.authUser!.id,
          channelId: channel?.id ?? null,
          operation: 'skill_execution',
          requestedProviderId: payload.providerId,
          skill,
          channel,
          confirmedMemories,
          maxOutputTokens: 800,
          temperature: 0.4
        }
      );

      const execStatus: 'completed' | 'not_configured' | 'provider_unavailable' = gatewayRes.ok
        ? 'completed'
        : gatewayRes.errorCode === 'AI_PROVIDER_NOT_CONFIGURED'
        ? 'not_configured'
        : 'provider_unavailable';

      const execution = await repo.recordSkillExecution({
        skillId: skill.id,
        channelId: channel?.id ?? null,
        providerId: gatewayRes.providerId,
        status: execStatus,
        inputPayload: {
          taskInput: payload.taskInput,
          confirmedMemoryCount: confirmedMemories.length
        },
        outputPayload: gatewayRes.ok
          ? {
              isFixture: gatewayRes.isFixture,
              modelId: gatewayRes.modelId,
              outputText: gatewayRes.text ?? ''
            }
          : {},
        errorMessage: gatewayRes.message ?? null
      });

      const providerStatus = await gateway.getActiveProviderStatus(payload.providerId);
      if (!gatewayRes.ok) {
        res.status(gatewayRes.statusCode).json({
          error: gatewayRes.errorCode ?? 'AI_PROVIDER_UNAVAILABLE',
          outputOrigin: gatewayRes.outputOrigin,
          message: gatewayRes.message ?? 'AI inference provider unavailable',
          provider: providerStatus,
          execution
        });
        return;
      }

      res.json({
        provider: providerStatus,
        outputOrigin: gatewayRes.outputOrigin,
        inference: {
          status: 'completed',
          outputOrigin: gatewayRes.outputOrigin,
          providerId: gatewayRes.providerId,
          modelId: gatewayRes.modelId,
          isFixture: gatewayRes.isFixture,
          outputText: gatewayRes.text ?? ''
        },
        execution
      });
    })
  );

  return router;
}
