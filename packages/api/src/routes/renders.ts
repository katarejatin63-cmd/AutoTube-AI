import { Router } from 'express';
import {
  CreateRenderJobSchema,
  MEDIA_JOB_STATES,
  RENDER_PROFILES,
  type MediaAssetRecord,
  type MediaJobState
} from '@autotube/shared';
import type { StorageRepository } from '../db/types.js';
import { buildServerRenderManifest, cleanupOrphanedRenderOutputs } from '../rendering/renderManifestService.js';
import type { StructuredLogger } from '../security/logger.js';
import {
  requireOwnerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import type { ArtifactStorageAdapter } from '../storage/artifactStorage.js';
import { buildStorageUsageSummary } from './media.js';
import { asyncRoute, parseBody } from './helpers.js';

export interface CreateRendersRouterOptions {
  repo: StorageRepository;
  logger: StructuredLogger;
  storage: ArtifactStorageAdapter;
}

export function createRendersRouter({ repo, logger, storage }: CreateRendersRouterOptions): Router {
  const router = Router();
  router.use(requireOwnerAuth(repo, logger));

  router.get(
    '/profiles',
    asyncRoute(async (_req, res) => {
      const storageSummary = await buildStorageUsageSummary(repo, storage);
      res.json({
        profiles: [RENDER_PROFILES.eco, RENDER_PROFILES.standard],
        supportedFormats: ['landscape', 'vertical'],
        supportedTransitions: ['none', 'fade', 'crossfade'],
        supportedMotions: ['static', 'zoom_in', 'zoom_out', 'pan_left', 'pan_right'],
        supportedSubtitleStyles: ['clean_bottom', 'bold_box', 'shorts_center'],
        storage: storageSummary,
        policy: {
          costLimitInr: 0,
          localProductionRenderingAllowed: false,
          remoteCloudWorkerVerified: false
        }
      });
    })
  );

  router.get(
    '/jobs',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
      const rawState = typeof req.query.state === 'string' ? req.query.state : undefined;
      const state =
        rawState && MEDIA_JOB_STATES.includes(rawState as MediaJobState) ? (rawState as MediaJobState) : undefined;
      const jobs = await repo.listRenderJobs(req.authUser!.id, { projectId, state });
      res.json({ jobs });
    })
  );

  router.get(
    '/jobs/:jobId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const job = await repo.getRenderJobById(req.authUser!.id, String(req.params.jobId));
      if (!job) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Render job not found' });
        return;
      }
      const [outputAsset, thumbnailAsset, subtitleSidecarAsset] = await Promise.all([
        job.outputAssetId ? repo.getMediaAssetById(req.authUser!.id, job.outputAssetId) : Promise.resolve(null),
        job.thumbnailAssetId ? repo.getMediaAssetById(req.authUser!.id, job.thumbnailAssetId) : Promise.resolve(null),
        job.subtitleSidecarAssetId
          ? repo.getMediaAssetById(req.authUser!.id, job.subtitleSidecarAssetId)
          : Promise.resolve(null)
      ]);
      res.json({ job, outputAsset, thumbnailAsset, subtitleSidecarAsset });
    })
  );

  router.post(
    '/jobs',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(CreateRenderJobSchema, req.body, res);
      if (!payload) return;

      const project = await repo.getVideoProjectById(req.authUser!.id, payload.projectId);
      if (!project) {
        res.status(404).json({ error: 'PROJECT_NOT_FOUND', message: 'Referenced video project not found' });
        return;
      }

      // Resolve all referenced assets strictly scoped to the authenticated owner
      const referencedIds = new Set<string>();
      for (const s of payload.scenes) {
        referencedIds.add(s.visualAssetId);
        if (s.audioAssetId) referencedIds.add(s.audioAssetId);
      }
      if (payload.audio.backgroundMusicAssetId) referencedIds.add(payload.audio.backgroundMusicAssetId);
      if (payload.subtitles.subtitleAssetId) referencedIds.add(payload.subtitles.subtitleAssetId);

      const assetsById = new Map<string, MediaAssetRecord>();
      for (const id of referencedIds) {
        const asset = await repo.getMediaAssetById(req.authUser!.id, id);
        if (asset) assetsById.set(id, asset);
      }

      let built;
      try {
        built = buildServerRenderManifest({
          channelId: project.channelId,
          input: payload,
          assetsById
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'INVALID_MANIFEST';
        const code = msg.includes(':') ? msg.split(':')[0] : 'INVALID_MANIFEST';
        res.status(code === 'RESOURCE_LIMIT_EXCEEDED' ? 429 : 400).json({ error: code, message: msg });
        return;
      }

      const storageSummary = await buildStorageUsageSummary(repo, storage);
      const profileSpec = RENDER_PROFILES[payload.profile];

      // Block if storage quota is exhausted OR active concurrent render jobs exceed zero-cost cap
      const activeCount = await repo.countActiveRenderJobs(req.authUser!.id);
      const cannotFitSingle = storage.maxSingleFileBytes < Math.min(profileSpec.maxOutputBytes, 1024);

      if (storageSummary.quotaExceeded || cannotFitSingle) {
        const { job } = await repo.createRenderJob({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          idempotencyKey: payload.idempotencyKey,
          state: 'BLOCKED',
          profile: payload.profile,
          format: payload.format,
          outputOrigin: built.manifest.outputOrigin,
          manifest: built.manifest,
          inputAssetIds: built.inputAssetIds,
          errorCode: 'STORAGE_QUOTA_EXCEEDED',
          errorMessage: storageSummary.pausedReason ?? 'Storage provider quota cannot accept render output',
          stageLabel: 'Blocked (storage quota)'
        });
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'RENDER_BLOCKED_STORAGE_QUOTA',
          severity: 'high',
          source: 'renders_api',
          ipAddress: req.ip ?? null,
          details: { projectId: project.id, jobId: job.id, provider: storage.providerName }
        });
        res.status(429).json({ error: 'STORAGE_QUOTA_EXCEEDED', message: job.errorMessage, job });
        return;
      }

      if (activeCount >= profileSpec.maxConcurrentJobs) {
        const { job } = await repo.createRenderJob({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          idempotencyKey: payload.idempotencyKey,
          state: 'BLOCKED',
          profile: payload.profile,
          format: payload.format,
          outputOrigin: built.manifest.outputOrigin,
          manifest: built.manifest,
          inputAssetIds: built.inputAssetIds,
          errorCode: 'CONCURRENCY_LIMIT_REACHED',
          errorMessage: `Zero-cost worker limit reached (${activeCount}/${profileSpec.maxConcurrentJobs} active render job). Wait or cancel before queuing another.`,
          stageLabel: 'Paused (concurrency cap)'
        });
        res.status(429).json({ error: 'CONCURRENCY_LIMIT_REACHED', message: job.errorMessage, job });
        return;
      }

      // Check idempotency before creating task
      const existingList = await repo.listRenderJobs(req.authUser!.id, { projectId: project.id });
      const existingByKey = existingList.find((j) => j.idempotencyKey === payload.idempotencyKey);
      if (existingByKey) {
        res.status(200).json({ job: existingByKey, deduplicated: true });
        return;
      }

      const { task } = await repo.createTask(req.authUser!.id, {
        channelId: project.channelId,
        objective: `FFmpeg ${payload.format} render (${payload.profile.toUpperCase()}) for ${project.title}`,
        triggerSource: 'video_render_job',
        idempotencyKey: `task-${payload.idempotencyKey}`,
        skillRefs: [],
        resourceReqs: { requiresFfmpeg: true, maxDurationSec: profileSpec.timeoutSec }
      });

      const { job, created } = await repo.createRenderJob({
        userId: req.authUser!.id,
        channelId: project.channelId,
        projectId: project.id,
        taskId: task.id,
        idempotencyKey: payload.idempotencyKey,
        state: 'QUEUED',
        profile: payload.profile,
        format: payload.format,
        outputOrigin: built.manifest.outputOrigin,
        manifest: built.manifest,
        inputAssetIds: built.inputAssetIds,
        stageLabel: 'Queued for cloud FFmpeg worker'
      });

      res.status(created ? 201 : 200).json({ job, task, deduplicated: !created });
    })
  );

  router.post(
    '/jobs/:jobId/cancel',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const existing = await repo.getRenderJobById(req.authUser!.id, String(req.params.jobId));
      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Render job not found' });
        return;
      }
      try {
        const updated = await repo.transitionRenderJob(req.authUser!.id, existing.id, 'CANCELLED', {
          actor: req.authUser!.id,
          note: 'Cancelled by owner',
          stageLabel: 'Cancelled by owner'
        });
        if (updated) {
          await cleanupOrphanedRenderOutputs(repo, storage, updated);
        }
        if (existing.taskId) {
          await repo
            .transitionTask(existing.taskId, 'CANCELLED', {
              eventName: 'RENDER_JOB_CANCELLED',
              cancelledAt: new Date().toISOString()
            })
            .catch(() => {});
        }
        res.json({ job: updated });
      } catch (err) {
        res.status(409).json({
          error: 'INVALID_TRANSITION',
          message: err instanceof Error ? err.message : 'Cannot cancel render job in current state'
        });
      }
    })
  );

  router.post(
    '/jobs/:jobId/retry',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const existing = await repo.getRenderJobById(req.authUser!.id, String(req.params.jobId));
      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Render job not found' });
        return;
      }
      if (existing.retryCount >= existing.maxRetries) {
        res.status(409).json({ error: 'MAX_RETRIES_EXCEEDED', message: 'Max retry limit reached for render job' });
        return;
      }
      const storageSummary = await buildStorageUsageSummary(repo, storage);
      if (storageSummary.quotaExceeded) {
        res.status(429).json({ error: 'STORAGE_QUOTA_EXCEEDED', message: storageSummary.pausedReason });
        return;
      }
      try {
        const updated = await repo.transitionRenderJob(req.authUser!.id, existing.id, 'QUEUED', {
          actor: req.authUser!.id,
          note: 'Manually requeued by owner',
          stageLabel: 'Queued for retry',
          errorCode: null,
          errorMessage: null,
          incrementRetry: true
        });
        if (existing.taskId) {
          const pairedTask = await repo.getTaskById(req.authUser!.id, existing.taskId);
          if (pairedTask && (pairedTask.state === 'FAILED' || pairedTask.state === 'BLOCKED')) {
            await repo.transitionTask(existing.taskId, 'RETRY_PENDING', { eventName: 'RENDER_MANUAL_RETRY' }).catch(() => {});
            await repo.transitionTask(existing.taskId, 'QUEUED', { eventName: 'RENDER_REQUEUED' }).catch(() => {});
          }
        }
        res.json({ job: updated });
      } catch (err) {
        res.status(409).json({
          error: 'INVALID_TRANSITION',
          message: err instanceof Error ? err.message : 'Cannot retry render job in current state'
        });
      }
    })
  );

  return router;
}
