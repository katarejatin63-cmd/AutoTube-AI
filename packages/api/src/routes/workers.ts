import crypto from 'node:crypto';
import express, { Router } from 'express';
import {
  type FfprobeQaReport,
  type RenderResourceUsage,
  WorkerHeartbeatSchema,
  WorkerLeaseRequestSchema,
  WorkerMediaJobCompleteSchema,
  WorkerMediaJobHeartbeatSchema,
  WorkerMediaJobLeaseSchema,
  WorkerRenderJobCompleteSchema,
  WorkerRenderJobHeartbeatSchema,
  WorkerRenderJobLeaseSchema,
  WorkerRenderOutputUploadSchema,
  WorkerTaskCompletionSchema,
  WorkerTaskHeartbeatSchema
} from '@autotube/shared';
import type { AppConfig } from '../config.js';
import type { StorageRepository } from '../db/types.js';
import type { YouTubeUploadProvider } from '../integrations/youtubeUploadProvider.js';
import { buildSafeMediaObjectKey } from '../media/mediaSecurity.js';
import { cleanupOrphanedRenderOutputs } from '../rendering/renderManifestService.js';
import type { StructuredLogger } from '../security/logger.js';
import {
  requireOwnerAuth,
  requireWorkerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import type { ArtifactStorageAdapter } from '../storage/artifactStorage.js';
import { asyncRoute, parseBody } from './helpers.js';

export function createWorkersRouter(
  config: AppConfig,
  repo: StorageRepository,
  logger: StructuredLogger,
  storage?: ArtifactStorageAdapter,
  uploadProvider?: YouTubeUploadProvider
): Router {
  const router = Router();
  const ownerAuth = requireOwnerAuth(repo, logger);
  const workerAuth = requireWorkerAuth(config, repo, logger);

  router.get(
    '/',
    ownerAuth,
    asyncRoute(async (_req, res) => {
      const workers = await repo.listWorkers();
      res.json({ workers });
    })
  );

  router.post(
    '/heartbeat',
    workerAuth,
    asyncRoute(async (req, res) => {
      const payload = parseBody(WorkerHeartbeatSchema, req.body, res);
      if (!payload) return;
      const worker = await repo.upsertWorkerHeartbeat(payload);
      res.json({ worker });
    })
  );

  router.post(
    '/lease',
    workerAuth,
    asyncRoute(async (req, res) => {
      const payload = parseBody(WorkerLeaseRequestSchema, req.body, res);
      if (!payload) return;
      await repo.reclaimExpiredLeases();
      const task = await repo.claimNextQueuedTask(payload.workerId, payload.leaseSeconds);
      res.json({ task });
    })
  );

  router.post(
    '/tasks/:id/heartbeat',
    workerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(WorkerTaskHeartbeatSchema, req.body, res);
      if (!payload) return;

      const outcome = await repo.renewTaskLease(
        String(req.params.id),
        payload.workerId,
        payload.leaseSeconds,
        payload.progressNote
      );

      if (outcome.status === 'not_found') {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Task not found' });
        return;
      }
      if (outcome.status === 'lease_ownership_mismatch') {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'UNAUTHORIZED_LEASE_MUTATION',
          severity: 'high',
          source: 'worker_lease_heartbeat',
          ipAddress: req.ip ?? null,
          details: { taskId: String(req.params.id), workerId: payload.workerId, currentOwner: outcome.currentOwner }
        });
        res.status(403).json({
          error: 'LEASE_OWNERSHIP_MISMATCH',
          message: 'Worker does not own active lease for this task'
        });
        return;
      }
      if (outcome.status === 'invalid_state') {
        res.status(409).json({
          error: 'INVALID_STATE',
          message: `Cannot renew lease for task in state ${outcome.currentState}`
        });
        return;
      }

      res.json({ task: outcome.task });
    })
  );

  router.post(
    '/tasks/:id/complete',
    workerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(WorkerTaskCompletionSchema, req.body, res);
      if (!payload) return;

      const outcome = await repo.completeLeasedTask(
        String(req.params.id),
        payload.workerId,
        payload.status,
        {
          retryable: payload.retryable,
          verificationEvidence: payload.verificationEvidence,
          errorInfo: payload.errorInfo ?? null
        }
      );

      if (outcome.status === 'not_found') {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Task not found' });
        return;
      }
      if (outcome.status === 'lease_ownership_mismatch') {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'UNAUTHORIZED_LEASE_MUTATION',
          severity: 'high',
          source: 'worker_lease_complete',
          ipAddress: req.ip ?? null,
          details: { taskId: String(req.params.id), workerId: payload.workerId, currentOwner: outcome.currentOwner }
        });
        res.status(403).json({
          error: 'LEASE_OWNERSHIP_MISMATCH',
          message: 'Worker does not own active lease for this task'
        });
        return;
      }
      if (outcome.status === 'invalid_state') {
        res.status(409).json({
          error: 'INVALID_STATE',
          message: `Cannot complete task in state ${outcome.currentState}`
        });
        return;
      }

      res.json({ task: outcome.task });
    })
  );

  // Phase 5A: Worker Media Job Lease, Heartbeat & Completion
  router.post(
    '/media-jobs/lease',
    workerAuth,
    asyncRoute(async (req, res) => {
      const payload = parseBody(WorkerMediaJobLeaseSchema, req.body, res);
      if (!payload) return;
      await repo.reclaimExpiredMediaJobLeases();
      const job = await repo.claimNextQueuedMediaJob(payload.workerId, payload.leaseSeconds);
      res.json({ job });
    })
  );

  router.post(
    '/media-jobs/:id/heartbeat',
    workerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(WorkerMediaJobHeartbeatSchema, req.body, res);
      if (!payload) return;
      const outcome = await repo.renewMediaJobLease(
        String(req.params.id),
        payload.workerId,
        payload.leaseSeconds,
        payload.progressNote
      );
      if (outcome.status === 'not_found') {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Media job not found' });
        return;
      }
      if (outcome.status === 'lease_ownership_mismatch') {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'UNAUTHORIZED_LEASE_MUTATION',
          severity: 'high',
          source: 'worker_media_lease_heartbeat',
          ipAddress: req.ip ?? null,
          details: { jobId: String(req.params.id), workerId: payload.workerId, currentOwner: outcome.currentOwner }
        });
        res.status(403).json({ error: 'LEASE_OWNERSHIP_MISMATCH', message: 'Worker does not own active media lease' });
        return;
      }
      if (outcome.status === 'invalid_state') {
        res.status(409).json({ error: 'INVALID_STATE', message: `Cannot renew lease in state ${outcome.currentState}` });
        return;
      }
      res.json({ job: outcome.job });
    })
  );

  router.post(
    '/media-jobs/:id/complete',
    workerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(WorkerMediaJobCompleteSchema, req.body, res);
      if (!payload) return;
      const outcome = await repo.completeLeasedMediaJob(
        String(req.params.id),
        payload.workerId,
        payload.state,
        {
          outputAssetId: payload.outputAssetId ?? null,
          retryable: payload.retryable,
          errorCode: payload.errorCode ?? null,
          errorMessage: payload.errorMessage ?? null,
          verificationReport: payload.verificationReport
        }
      );
      if (outcome.status === 'not_found') {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Media job not found' });
        return;
      }
      if (outcome.status === 'lease_ownership_mismatch') {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'UNAUTHORIZED_LEASE_MUTATION',
          severity: 'high',
          source: 'worker_media_lease_complete',
          ipAddress: req.ip ?? null,
          details: { jobId: String(req.params.id), workerId: payload.workerId, currentOwner: outcome.currentOwner }
        });
        res.status(403).json({ error: 'LEASE_OWNERSHIP_MISMATCH', message: 'Worker does not own active media lease' });
        return;
      }
      if (outcome.status === 'missing_valid_output') {
        res.status(400).json({
          error: 'MISSING_VALID_OUTPUT',
          message: 'Media job cannot be marked READY without an existing validated outputAssetId'
        });
        return;
      }
      if (outcome.status === 'invalid_state') {
        res.status(409).json({ error: 'INVALID_STATE', message: `Cannot complete media job in state ${outcome.currentState}` });
        return;
      }
      res.json({ job: outcome.job });
    })
  );

  // Phase 6: Worker Cloud FFmpeg Render Job Lease, Scoped Asset Fetch, Output Upload & QA Completion
  router.post(
    '/render-jobs/lease',
    workerAuth,
    asyncRoute(async (req, res) => {
      const payload = parseBody(WorkerRenderJobLeaseSchema, req.body, res);
      if (!payload) return;
      await repo.reclaimExpiredRenderJobLeases();
      const job = await repo.claimNextQueuedRenderJob(payload.workerId, payload.leaseSeconds);
      res.json({ job });
    })
  );

  router.post(
    '/render-jobs/:id/heartbeat',
    workerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(WorkerRenderJobHeartbeatSchema, req.body, res);
      if (!payload) return;
      const outcome = await repo.renewRenderJobLease(
        String(req.params.id),
        payload.workerId,
        payload.leaseSeconds,
        payload.stageLabel
      );
      if (outcome.status === 'not_found') {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Render job not found' });
        return;
      }
      if (outcome.status === 'lease_ownership_mismatch') {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'UNAUTHORIZED_LEASE_MUTATION',
          severity: 'high',
          source: 'worker_render_lease_heartbeat',
          ipAddress: req.ip ?? null,
          details: { jobId: String(req.params.id), workerId: payload.workerId, currentOwner: outcome.currentOwner }
        });
        res.status(403).json({ error: 'LEASE_OWNERSHIP_MISMATCH', message: 'Worker does not own active render lease' });
        return;
      }
      if (outcome.status === 'lease_expired') {
        res.status(409).json({ error: 'LEASE_EXPIRED', message: `Render lease expired at ${outcome.expiredAt}` });
        return;
      }
      if (outcome.status === 'invalid_state') {
        res.status(409).json({ error: 'INVALID_STATE', message: `Cannot renew render lease in state ${outcome.currentState}` });
        return;
      }
      res.json({ job: outcome.job });
    })
  );

  router.get(
    '/render-jobs/:id/assets/:assetId',
    workerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      if (!storage) {
        res.status(503).json({ error: 'STORAGE_UNAVAILABLE', message: 'Artifact storage adapter not configured' });
        return;
      }
      const workerId = String(req.header('x-worker-id') ?? req.query.workerId ?? '');
      const job = await repo.getRenderJobByIdInternal(String(req.params.id));
      if (!job) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Render job not found' });
        return;
      }
      if ((job.state !== 'PROCESSING' && job.state !== 'VALIDATING') || !workerId || job.workerId !== workerId) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'UNAUTHORIZED_WORKER_ASSET_ACCESS',
          severity: 'high',
          source: 'worker_render_asset_download',
          ipAddress: req.ip ?? null,
          details: { jobId: job.id, workerId, currentOwner: job.workerId }
        });
        res.status(403).json({ error: 'LEASE_OWNERSHIP_MISMATCH', message: 'Worker does not own active lease for asset download' });
        return;
      }
      if (job.leaseExpiresAt && Date.parse(job.leaseExpiresAt) < Date.now()) {
        res.status(409).json({ error: 'LEASE_EXPIRED', message: `Render lease expired at ${job.leaseExpiresAt}` });
        return;
      }
      const assetId = String(req.params.assetId);
      if (!job.inputAssetIds.includes(assetId)) {
        res.status(403).json({ error: 'ASSET_NOT_IN_MANIFEST', message: 'Requested asset is not declared in render manifest' });
        return;
      }
      const asset = await repo.getMediaAssetById(job.userId, assetId);
      if (!asset) {
        res.status(404).json({ error: 'ASSET_NOT_FOUND', message: 'Manifest asset not found' });
        return;
      }
      const data = await storage.readObject(asset.objectKey);
      const actualSha = crypto.createHash('sha256').update(data).digest('hex');
      if (actualSha !== asset.checksumSha256) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'STORAGE_CHECKSUM_MISMATCH',
          severity: 'high',
          source: 'worker_render_asset_download',
          ipAddress: req.ip ?? null,
          details: { jobId: job.id, assetId: asset.id, expectedSha: asset.checksumSha256, actualSha }
        });
        res.status(500).json({ error: 'STORAGE_INTEGRITY_ERROR', message: 'Stored input asset checksum mismatch' });
        return;
      }
      res.setHeader('Content-Type', asset.mimeType);
      res.setHeader('X-AutoTube-Asset-Ext', asset.fileExtension);
      res.setHeader('X-AutoTube-Asset-Sha256', asset.checksumSha256);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(data);
    })
  );

  router.post(
    '/render-jobs/:id/upload-output',
    workerAuth,
    express.json({ limit: '65mb' }),
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      if (!storage) {
        res.status(503).json({ error: 'STORAGE_UNAVAILABLE', message: 'Artifact storage adapter not configured' });
        return;
      }
      const payload = parseBody(WorkerRenderOutputUploadSchema, req.body, res);
      if (!payload) return;
      const job = await repo.getRenderJobByIdInternal(String(req.params.id));
      if (!job) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Render job not found' });
        return;
      }
      if ((job.state !== 'PROCESSING' && job.state !== 'VALIDATING') || job.workerId !== payload.workerId) {
        res.status(403).json({ error: 'LEASE_OWNERSHIP_MISMATCH', message: 'Worker does not own active render lease' });
        return;
      }
      if (job.leaseExpiresAt && Date.parse(job.leaseExpiresAt) < Date.now()) {
        res.status(409).json({ error: 'LEASE_EXPIRED', message: `Render lease expired at ${job.leaseExpiresAt}` });
        return;
      }

      const data = Buffer.from(payload.contentBase64, 'base64');
      if (data.byteLength === 0) {
        res.status(400).json({ error: 'EMPTY_OUTPUT', message: 'Uploaded render output is empty' });
        return;
      }
      if (data.byteLength > job.manifest.resourceLimits.maxOutputBytes) {
        res.status(413).json({ error: 'MEDIA_FILE_TOO_LARGE', message: 'Output exceeds manifest maxOutputBytes cap' });
        return;
      }
      const actualSha = crypto.createHash('sha256').update(data).digest('hex');
      if (actualSha !== payload.checksumSha256) {
        res.status(400).json({ error: 'CHECKSUM_MISMATCH', message: 'Uploaded bytes do not match declared SHA-256' });
        return;
      }

      // Magic byte validation for MP4 (ftyp box) & PNG outputs
      if (payload.mimeType === 'video/mp4' && (data.byteLength < 12 || data.toString('ascii', 4, 8) !== 'ftyp')) {
        res.status(400).json({ error: 'INVALID_MP4_OUTPUT', message: 'Uploaded MP4 lacks valid ftyp container box' });
        return;
      }
      if (
        payload.mimeType === 'image/png' &&
        (data.byteLength < 8 || !data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
      ) {
        res.status(400).json({ error: 'INVALID_PNG_OUTPUT', message: 'Uploaded thumbnail PNG signature invalid' });
        return;
      }

      const ext =
        payload.mimeType === 'video/mp4'
          ? 'mp4'
          : payload.mimeType === 'image/png'
          ? 'png'
          : payload.mimeType === 'text/vtt'
          ? 'vtt'
          : 'srt';
      const mediaType = payload.mimeType === 'video/mp4' ? 'visual' : payload.mimeType === 'image/png' ? 'visual' : 'subtitle';
      const storageCategory =
        payload.kind === 'rendered_video'
          ? 'rendered_video'
          : payload.kind === 'video_preview'
          ? 'video_preview'
          : payload.kind === 'thumbnail'
          ? 'thumbnail'
          : 'subtitle_asset';

      const objectKey = buildSafeMediaObjectKey({
        userId: job.userId,
        projectId: job.projectId,
        mediaType,
        extension: ext
      });

      let storedObj;
      try {
        storedObj = await storage.putObject({
          category: storageCategory,
          objectKey,
          data,
          mimeType: payload.mimeType,
          projectId: job.projectId,
          taskId: job.taskId
        });
      } catch (err) {
        res.status(429).json({
          error: 'STORAGE_QUOTA_EXCEEDED',
          message: err instanceof Error ? err.message : 'Storage quota prevented uploading output'
        });
        return;
      }

      const origin =
        job.outputOrigin === 'MIXED_SOURCE' ? 'OWNER_UPLOADED' : job.outputOrigin;
      const asset = await repo.createMediaAsset({
        userId: job.userId,
        channelId: job.channelId,
        projectId: job.projectId,
        storyboardId: job.manifest.storyboardId ?? null,
        scriptVersionId: job.manifest.scriptVersionId ?? null,
        sceneId: payload.kind,
        mediaType,
        assetRole: payload.kind,
        title:
          payload.kind === 'rendered_video'
            ? `Rendered MP4 (${job.format} ${job.profile.toUpperCase()})`
            : payload.kind === 'thumbnail'
            ? 'Poster Frame (Derived from Rendered Video)'
            : payload.kind === 'subtitle_sidecar'
            ? 'Render Subtitle Sidecar'
            : 'Render Preview MP4',
        storageProvider: storage.providerName,
        objectKey: storedObj.objectKey,
        storageObjectId: storedObj.id,
        mimeType: payload.mimeType,
        fileExtension: ext,
        sizeBytes: storedObj.sizeBytes,
        checksumSha256: storedObj.checksumSha256,
        origin,
        providerId: 'ffmpeg_cloud_worker',
        license: 'Derived from validated project assets',
        retrievedAt: new Date().toISOString(),
        validationStatus: 'valid',
        status: 'ready',
        metadata: {
          renderJobId: job.id,
          kind: payload.kind,
          derivedFromVideo: payload.kind === 'thumbnail',
          isAiThumbnail: false
        },
        expiresAt: storedObj.expiresAt
      });

      res.status(201).json({ asset, checksumSha256: storedObj.checksumSha256 });
    })
  );

  router.post(
    '/render-jobs/:id/complete',
    workerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(WorkerRenderJobCompleteSchema, req.body, res);
      if (!payload) return;
      const outcome = await repo.completeLeasedRenderJob(
        String(req.params.id),
        payload.workerId,
        payload.state,
        {
          retryable: payload.retryable,
          outputAssetId: payload.outputAssetId ?? null,
          previewAssetId: payload.previewAssetId ?? null,
          thumbnailAssetId: payload.thumbnailAssetId ?? null,
          subtitleSidecarAssetId: payload.subtitleSidecarAssetId ?? null,
          outputChecksumSha256: payload.outputChecksumSha256 ?? null,
          ffprobeReport: (payload.ffprobeReport ?? null) as unknown as FfprobeQaReport | null,
          resourceUsage: (payload.resourceUsage ?? null) as unknown as RenderResourceUsage | null,
          errorCode: payload.errorCode ?? null,
          errorMessage: payload.errorMessage ?? null,
          stageLabel: payload.stageLabel
        }
      );
      if (outcome.status === 'not_found') {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Render job not found' });
        return;
      }
      if (outcome.status === 'lease_ownership_mismatch') {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'UNAUTHORIZED_LEASE_MUTATION',
          severity: 'high',
          source: 'worker_render_lease_complete',
          ipAddress: req.ip ?? null,
          details: { jobId: String(req.params.id), workerId: payload.workerId, currentOwner: outcome.currentOwner }
        });
        res.status(403).json({ error: 'LEASE_OWNERSHIP_MISMATCH', message: 'Worker does not own active render lease' });
        return;
      }
      if (outcome.status === 'lease_expired') {
        res.status(409).json({ error: 'LEASE_EXPIRED', message: `Render lease expired at ${outcome.expiredAt}` });
        return;
      }
      if (outcome.status === 'qa_validation_required') {
        res.status(400).json({ error: 'QA_VALIDATION_REQUIRED', message: outcome.reason });
        return;
      }
      if (outcome.status === 'invalid_state') {
        res.status(409).json({ error: 'INVALID_STATE', message: `Cannot complete render job in state ${outcome.currentState}` });
        return;
      }

      if (outcome.job.state === 'FAILED' || outcome.job.state === 'BLOCKED') {
        await cleanupOrphanedRenderOutputs(repo, storage, outcome.job);
      }

      if (outcome.job.taskId) {
        if (outcome.job.state === 'QUEUED') {
          await repo
            .completeLeasedTask(outcome.job.taskId, payload.workerId, 'FAILED', {
              retryable: true,
              errorInfo: outcome.job.errorMessage ?? 'Render failed; requeued for retry'
            })
            .catch(() => {});
        } else {
          const taskTarget =
            outcome.job.state === 'READY' ? 'ANALYZED' : outcome.job.state === 'BLOCKED' ? 'BLOCKED' : 'FAILED';
          const taskSync = await repo
            .completeLeasedTask(outcome.job.taskId, payload.workerId, taskTarget, {
              retryable: false,
              verificationEvidence: {
                renderJobId: outcome.job.id,
                outputChecksumSha256: outcome.job.outputChecksumSha256,
                isRemoteCloudVerified: outcome.job.isRemoteCloudVerified
              },
              errorInfo: outcome.job.errorMessage
            })
            .catch(() => null);
          if (!taskSync || taskSync.status !== 'updated') {
            await repo
              .transitionTask(outcome.job.taskId, taskTarget, {
                eventName: `RENDER_${outcome.job.state}`,
                verificationEvidence: {
                  renderJobId: outcome.job.id,
                  outputChecksumSha256: outcome.job.outputChecksumSha256,
                  isRemoteCloudVerified: outcome.job.isRemoteCloudVerified
                },
                errorInfo: outcome.job.errorMessage
              })
              .catch(() => {});
          }
        }
      }
      res.json({ job: outcome.job });
    })
  );

  // Phase 7: Worker Cloud YouTube Upload Job Lease & Server-Vaulted Resumable Execution
  router.post(
    '/upload-jobs/lease',
    workerAuth,
    asyncRoute(async (req, res) => {
      const payload = parseBody(WorkerLeaseRequestSchema, req.body, res);
      if (!payload) return;
      await repo.reclaimExpiredUploadJobLeases();
      const job = await repo.claimNextQueuedUploadJob(payload.workerId, payload.leaseSeconds);
      res.json({ job });
    })
  );

  router.post(
    '/upload-jobs/:id/process',
    workerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      if (!uploadProvider) {
        res.status(503).json({ error: 'UPLOAD_PROVIDER_UNAVAILABLE', message: 'YouTube upload provider not configured' });
        return;
      }
      const payload = parseBody(WorkerLeaseRequestSchema, req.body, res);
      if (!payload) return;

      const job = await repo.getYoutubeUploadJobByIdInternal(String(req.params.id));
      if (!job) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'YouTube upload job not found' });
        return;
      }
      if (job.workerId !== payload.workerId) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'UNAUTHORIZED_LEASE_MUTATION',
          severity: 'high',
          source: 'worker_upload_process',
          ipAddress: req.ip ?? null,
          details: { jobId: job.id, workerId: payload.workerId, currentOwner: job.workerId }
        });
        res.status(403).json({ error: 'LEASE_OWNERSHIP_MISMATCH', message: 'Worker does not own active upload lease' });
        return;
      }
      if (job.leaseExpiresAt && Date.parse(job.leaseExpiresAt) < Date.now()) {
        res.status(409).json({ error: 'LEASE_EXPIRED', message: `Upload lease expired at ${job.leaseExpiresAt}` });
        return;
      }

      const result = await uploadProvider.executeResumableUpload({
        userId: job.userId,
        jobId: job.id,
        workerId: payload.workerId
      });
      res.json(result);
    })
  );

  return router;
}
