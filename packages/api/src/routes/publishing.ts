import { Router } from 'express';
import {
  ApproveUploadSchema,
  AutopilotPolicySchema,
  CreateUploadJobSchema,
  SchedulePublicationSchema,
  TERMINAL_UPLOAD_JOB_STATES,
  TriggerUploadExecutionSchema,
  UPLOAD_JOB_STATES,
  UpdateUploadMetadataSchema,
  YOUTUBE_UPLOAD_SCOPE,
  type UploadJobState
} from '@autotube/shared';
import type { StorageRepository } from '../db/types.js';
import { computeUploadApprovalSnapshotHash } from '../db/mappers.js';
import { GoogleYouTubeService, OAuthServiceError } from '../integrations/googleYouTubeService.js';
import {
  convertScheduleToUtcIso,
  evaluateAutopilotEligibility,
  YouTubeUploadProvider
} from '../integrations/youtubeUploadProvider.js';
import type { StructuredLogger } from '../security/logger.js';
import {
  requireOwnerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import { asyncRoute, parseBody } from './helpers.js';

export interface CreatePublishingRouterOptions {
  repo: StorageRepository;
  logger: StructuredLogger;
  youtubeService: GoogleYouTubeService;
  uploadProvider: YouTubeUploadProvider;
}

export function createPublishingRouter({
  repo,
  logger,
  youtubeService,
  uploadProvider
}: CreatePublishingRouterOptions): Router {
  const router = Router();
  router.use(requireOwnerAuth(repo, logger));

  router.get(
    '/quota',
    asyncRoute(async (_req, res) => {
      const [quota, configStatus] = await Promise.all([
        youtubeService.getQuotaSummary(),
        Promise.resolve(youtubeService.getConfigStatus())
      ]);
      res.json({ quota, configStatus });
    })
  );

  router.get(
    '/autopilot/:channelId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channelId = String(req.params.channelId);
      const channel = await repo.getChannelById(req.authUser!.id, channelId);
      if (!channel) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
        return;
      }
      const now = Date.now();
      const [policy, dailyCount, weeklyCount] = await Promise.all([
        repo.getAutopilotPolicy(req.authUser!.id, channelId),
        repo.countChannelUploadsSince(channelId, new Date(now - 24 * 3600_000).toISOString()),
        repo.countChannelUploadsSince(channelId, new Date(now - 7 * 24 * 3600_000).toISOString())
      ]);
      res.json({ channel, policy, usage: { dailyCount, weeklyCount } });
    })
  );

  router.put(
    '/autopilot/:channelId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channelId = String(req.params.channelId);
      const channel = await repo.getChannelById(req.authUser!.id, channelId);
      if (!channel) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
        return;
      }
      const payload = parseBody(AutopilotPolicySchema, req.body, res);
      if (!payload) return;

      if (payload.enabled) {
        if (channel.publishingMode !== 'autopilot') {
          res.status(409).json({
            error: 'AUTOPILOT_MODE_NOT_SELECTED',
            message: 'Channel publishingMode must be set to autopilot before enabling Autopilot policy'
          });
          return;
        }
        if (channel.connectionStatus !== 'CONNECTED' || !channel.channelId) {
          res.status(409).json({
            error: 'REQUIRES_AUTHORIZATION',
            message: 'Autopilot cannot be enabled without a verified Connected YouTube channel'
          });
          return;
        }
        if (!channel.grantedScopes.includes(YOUTUBE_UPLOAD_SCOPE)) {
          res.status(403).json({
            error: 'MISSING_UPLOAD_SCOPE',
            message: `Autopilot requires granted Google OAuth scope ${YOUTUBE_UPLOAD_SCOPE}`
          });
          return;
        }
        const consent = await repo.getUserConsentRecord(req.authUser!.id, channelId);
        if (
          !consent ||
          consent.revokedAt ||
          !consent.youtubeTosAccepted ||
          !consent.googlePrivacyAccepted ||
          !consent.appPrivacyAccepted ||
          !consent.dataScopeAcknowledged ||
          !consent.singleOwnerPersonalAppAcknowledged
        ) {
          res.status(409).json({
            error: 'CONSENT_REQUIRED',
            message:
              'Autopilot requires saved YouTube Terms, Google Privacy Policy, and personal single-owner consent in Privacy & Terms'
          });
          return;
        }
      }

      const saved = await repo.saveAutopilotPolicy(req.authUser!.id, channelId, payload);
      await safeRecordSecurityEvent(repo, logger, {
        eventType: payload.enabled ? 'AUTOPILOT_POLICY_ENABLED' : 'AUTOPILOT_POLICY_UPDATED',
        severity: payload.enabled ? 'medium' : 'info',
        source: 'publishing_api',
        ipAddress: req.ip ?? null,
        details: { channelId, enabled: payload.enabled, maxVideosPerDay: payload.maxVideosPerDay, maxVideosPerWeek: payload.maxVideosPerWeek }
      });
      res.json({ policy: saved });
    })
  );

  router.post(
    '/autopilot/:channelId/pause',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channelId = String(req.params.channelId);
      const existingPolicy = await repo.getAutopilotPolicy(req.authUser!.id, channelId);
      if (!existingPolicy) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
        return;
      }
      const reason =
        typeof req.body?.reason === 'string' && req.body.reason.trim().length > 0
          ? req.body.reason.trim().slice(0, 200)
          : 'Autopilot disabled immediately by owner';
      const updatedPolicy = await repo.saveAutopilotPolicy(req.authUser!.id, channelId, {
        ...existingPolicy,
        enabled: false,
        pausedReason: reason
      });
      const updatedChannel = await repo.setChannelAutomationState(req.authUser!.id, channelId, false, reason);
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'AUTOPILOT_DISABLED_EMERGENCY',
        severity: 'info',
        source: 'publishing_api',
        ipAddress: req.ip ?? null,
        details: { channelId, reason }
      });
      res.json({ channel: updatedChannel, policy: updatedPolicy });
    })
  );

  router.get(
    '/jobs',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channelId = typeof req.query.channelId === 'string' ? req.query.channelId : undefined;
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
      const rawState = typeof req.query.state === 'string' ? req.query.state : undefined;
      const state =
        rawState && UPLOAD_JOB_STATES.includes(rawState as UploadJobState)
          ? (rawState as UploadJobState)
          : undefined;

      const [jobs, schedules] = await Promise.all([
        repo.listYoutubeUploadJobs(req.authUser!.id, { channelId, projectId, state }),
        repo.listYoutubePublicationSchedules(req.authUser!.id, { channelId })
      ]);
      res.json({ jobs, schedules });
    })
  );

  router.get(
    '/jobs/:jobId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const job = await repo.getYoutubeUploadJobById(req.authUser!.id, String(req.params.jobId));
      if (!job) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'YouTube upload job not found' });
        return;
      }
      const [{ report }, schedule, attempts, events, renderJob, outputAsset] = await Promise.all([
        uploadProvider.checkPreconditions({ userId: req.authUser!.id, uploadJob: job }),
        repo.getYoutubePublicationScheduleByUploadJob(job.id),
        repo.listYoutubeUploadAttempts(job.id),
        repo.listYoutubeUploadEvents(job.id),
        repo.getRenderJobById(req.authUser!.id, job.renderJobId),
        repo.getMediaAssetById(req.authUser!.id, job.outputAssetId)
      ]);
      res.json({ job, preconditionReport: report, schedule, attempts, events, renderJob, outputAsset });
    })
  );

  router.post(
    '/jobs',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(CreateUploadJobSchema, req.body, res);
      if (!payload) return;

      const renderJob = await repo.getRenderJobById(req.authUser!.id, payload.renderJobId);
      if (!renderJob) {
        res.status(404).json({ error: 'RENDER_JOB_NOT_FOUND', message: 'Referenced render job not found' });
        return;
      }
      if (renderJob.state !== 'READY' || !renderJob.outputAssetId || !renderJob.ffprobeReport?.passed) {
        res.status(400).json({
          error: 'RENDER_NOT_READY',
          message: 'Video cannot enter publishing queue until FFmpeg render is READY with passing FFprobe QA'
        });
        return;
      }

      const [channel, outputAsset] = await Promise.all([
        repo.getChannelById(req.authUser!.id, renderJob.channelId),
        repo.getMediaAssetById(req.authUser!.id, renderJob.outputAssetId)
      ]);
      if (!channel || !outputAsset) {
        res.status(404).json({ error: 'ASSET_NOT_FOUND', message: 'Channel or rendered output asset missing' });
        return;
      }

      if (payload.metadata.publishAt && Date.parse(payload.metadata.publishAt) <= Date.now() + 60_000) {
        res.status(400).json({
          error: 'PAST_SCHEDULE_DATE',
          message: 'publishAt must be strictly in the future'
        });
        return;
      }

      if (payload.metadata.thumbnailAssetId) {
        const thumb = await repo.getMediaAssetById(req.authUser!.id, payload.metadata.thumbnailAssetId);
        if (!thumb || thumb.validationStatus !== 'valid' || !['image/png', 'image/jpeg'].includes(thumb.mimeType)) {
          res.status(400).json({
            error: 'INVALID_THUMBNAIL_ASSET',
            message: 'Thumbnail must be a validated PNG/JPEG asset owned by this account'
          });
          return;
        }
      }

      const effectiveThumbnailId = payload.metadata.thumbnailAssetId ?? renderJob.thumbnailAssetId ?? null;
      const mergedMetadata = { ...payload.metadata, thumbnailAssetId: effectiveThumbnailId };

      let initialState: UploadJobState = 'WAITING_FOR_APPROVAL';
      let note = 'Created in Approval Mode (waiting for explicit owner approval)';

      if (payload.publishingMode === 'autopilot') {
        const consent = await repo.getUserConsentRecord(req.authUser!.id, channel.id);
        if (
          !consent ||
          consent.revokedAt ||
          !consent.youtubeTosAccepted ||
          !consent.googlePrivacyAccepted ||
          !consent.appPrivacyAccepted ||
          !consent.dataScopeAcknowledged ||
          !consent.singleOwnerPersonalAppAcknowledged
        ) {
          res.status(409).json({
            error: 'CONSENT_REQUIRED',
            message: 'Autopilot upload jobs require active YouTube Terms & Privacy consent'
          });
          return;
        }
        const policy = await repo.getAutopilotPolicy(req.authUser!.id, channel.id);
        const now = new Date();
        const [dailyCount, weeklyCount] = await Promise.all([
          repo.countChannelUploadsSince(channel.id, new Date(now.getTime() - 24 * 3600_000).toISOString()),
          repo.countChannelUploadsSince(channel.id, new Date(now.getTime() - 7 * 24 * 3600_000).toISOString())
        ]);
        const evalRes = policy
          ? evaluateAutopilotEligibility({
              channel,
              policy,
              metadata: mergedMetadata,
              renderJob,
              dailyCount,
              weeklyCount,
              now
            })
          : { allowed: false, reasons: ['Autopilot policy unavailable'] };

        if (!evalRes.allowed) {
          res.status(403).json({
            error: 'AUTOPILOT_NOT_AUTHORIZED',
            message: evalRes.reasons.join('; '),
            reasons: evalRes.reasons
          });
          return;
        }
        initialState = 'QUEUED';
        note = 'Created inside authorized Autopilot policy limits';
      }

      const { job, created } = await repo.createYoutubeUploadJob({
        userId: req.authUser!.id,
        channelId: channel.id,
        verifiedYoutubeChannelId: channel.channelId,
        projectId: renderJob.projectId,
        renderJobId: renderJob.id,
        outputAssetId: outputAsset.id,
        thumbnailAssetId: effectiveThumbnailId,
        idempotencyKey: payload.idempotencyKey,
        state: initialState,
        publishingMode: payload.publishingMode,
        metadata: mergedMetadata,
        totalBytes: outputAsset.sizeBytes,
        chunkSizeBytes: 1_048_576,
        note
      });

      if (created && mergedMetadata.publishAt) {
        const d = new Date(mergedMetadata.publishAt);
        const pad = (n: number) => String(n).padStart(2, '0');
        await repo.upsertYoutubePublicationSchedule({
          userId: req.authUser!.id,
          channelId: channel.id,
          uploadJobId: job.id,
          verifiedYoutubeChannelId: channel.channelId,
          youtubeVideoId: job.youtubeVideoId,
          scheduledDate: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
          scheduledTime: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
          timezone: mergedMetadata.timezone,
          scheduledUtcAt: mergedMetadata.publishAt,
          publicationState: 'pending_upload',
          verificationNotes: 'Awaiting resumable YouTube upload'
        });
      }

      const { report } = await uploadProvider.checkPreconditions({ userId: req.authUser!.id, uploadJob: job });
      res.status(created ? 201 : 200).json({ job, deduplicated: !created, preconditionReport: report });
    })
  );

  router.patch(
    '/jobs/:jobId/metadata',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const existing = await repo.getYoutubeUploadJobById(req.authUser!.id, String(req.params.jobId));
      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Upload job not found' });
        return;
      }
      if (TERMINAL_UPLOAD_JOB_STATES.has(existing.state) || existing.youtubeVideoId) {
        res.status(409).json({
          error: 'METADATA_LOCKED',
          message: 'Metadata revisions cannot change after video upload has been created on YouTube'
        });
        return;
      }
      const payload = parseBody(UpdateUploadMetadataSchema, req.body, res);
      if (!payload) return;

      const updated = await repo.updateYoutubeUploadMetadata(req.authUser!.id, existing.id, payload.metadata);
      if (existing.approvedAt || existing.approvedByUserId || existing.approvalSnapshotHash) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'YOUTUBE_UPLOAD_APPROVAL_INVALIDATED',
          severity: 'medium',
          source: 'publishing_api',
          ipAddress: req.ip ?? null,
          details: {
            uploadJobId: existing.id,
            previousRevision: existing.metadataRevision,
            newRevision: updated?.metadataRevision ?? existing.metadataRevision + 1,
            reason: 'material_metadata_change'
          }
        });
      }
      res.json({ job: updated, approvalInvalidated: Boolean(existing.approvedAt || existing.approvalSnapshotHash) });
    })
  );

  router.post(
    '/jobs/:jobId/schedule',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const existing = await repo.getYoutubeUploadJobById(req.authUser!.id, String(req.params.jobId));
      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Upload job not found' });
        return;
      }
      if (
        existing.state === 'PUBLISHED' ||
        existing.state === 'CANCELLED' ||
        existing.verificationEvidence?.privacyStatus === 'public'
      ) {
        res.status(409).json({
          error: 'ALREADY_PUBLISHED',
          message: `Cannot schedule publication for job in state ${existing.state} or previously published video`
        });
        return;
      }
      const payload = parseBody(SchedulePublicationSchema, req.body, res);
      if (!payload) return;

      let scheduledUtcAt: string;
      try {
        scheduledUtcAt = convertScheduleToUtcIso(payload.scheduledDate, payload.scheduledTime, payload.timezone);
      } catch (err) {
        if (err instanceof OAuthServiceError) {
          res.status(err.statusCode).json({ error: err.code, message: err.message });
          return;
        }
        throw err;
      }

      // Check duplicate publication schedules on the same channel within a 5-minute window
      const channelSchedules = await repo.listYoutubePublicationSchedules(req.authUser!.id, {
        channelId: existing.channelId
      });
      const targetMs = Date.parse(scheduledUtcAt);
      const conflict = channelSchedules.find(
        (s) =>
          s.uploadJobId !== existing.id &&
          s.publicationState !== 'cancelled' &&
          Math.abs(Date.parse(s.scheduledUtcAt) - targetMs) < 5 * 60_000
      );
      if (conflict) {
        res.status(409).json({
          error: 'DUPLICATE_SCHEDULE_WINDOW',
          message: `Another publication is already scheduled near ${conflict.scheduledUtcAt} on this channel`
        });
        return;
      }

      // Official YouTube rule: publishAt requires privacyStatus === 'private'
      const nextMeta = {
        ...existing.metadata,
        privacyStatus: 'private' as const,
        publishAt: scheduledUtcAt,
        timezone: payload.timezone
      };
      const updatedJob = existing.youtubeVideoId
        ? existing
        : await repo.updateYoutubeUploadMetadata(req.authUser!.id, existing.id, nextMeta);
      if (!existing.youtubeVideoId && (existing.approvedAt || existing.approvalSnapshotHash)) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'YOUTUBE_UPLOAD_APPROVAL_INVALIDATED',
          severity: 'medium',
          source: 'publishing_api',
          ipAddress: req.ip ?? null,
          details: {
            uploadJobId: existing.id,
            reason: 'publication_schedule_changed_pre_upload',
            scheduledUtcAt
          }
        });
      }

      const schedule = await repo.upsertYoutubePublicationSchedule({
        userId: req.authUser!.id,
        channelId: existing.channelId,
        uploadJobId: existing.id,
        verifiedYoutubeChannelId: existing.verifiedYoutubeChannelId,
        youtubeVideoId: existing.youtubeVideoId,
        scheduledDate: payload.scheduledDate,
        scheduledTime: payload.scheduledTime,
        timezone: payload.timezone,
        scheduledUtcAt,
        publicationState: existing.youtubeVideoId ? 'scheduled_on_youtube' : 'pending_upload',
        verificationNotes: existing.youtubeVideoId
          ? 'Schedule metadata updated locally; run /verify to confirm YouTube status'
          : 'Configured private+publishAt before upload'
      });

      res.json({ job: updatedJob, schedule });
    })
  );

  router.post(
    '/jobs/:jobId/approve',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const existing = await repo.getYoutubeUploadJobById(req.authUser!.id, String(req.params.jobId));
      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Upload job not found' });
        return;
      }
      const payload = parseBody(ApproveUploadSchema, req.body, res);
      if (!payload) return;

      if (
        payload.expectedMetadataRevision !== undefined &&
        payload.expectedMetadataRevision !== existing.metadataRevision
      ) {
        res.status(409).json({
          error: 'STALE_METADATA_REVISION',
          message: `Metadata changed (expected revision ${payload.expectedMetadataRevision}, actual ${existing.metadataRevision}); review latest summary before approving`
        });
        return;
      }

      const consent = await repo.getUserConsentRecord(req.authUser!.id, existing.channelId);
      if (
        !consent ||
        consent.revokedAt ||
        !consent.youtubeTosAccepted ||
        !consent.googlePrivacyAccepted ||
        !consent.appPrivacyAccepted ||
        !consent.dataScopeAcknowledged ||
        !consent.singleOwnerPersonalAppAcknowledged
      ) {
        res.status(409).json({
          error: 'CONSENT_REQUIRED',
          message:
            'Persistent owner consent (YouTube Terms, Google Privacy Policy, and data disclosures) must be saved before approving uploads'
        });
        return;
      }

      if (existing.state !== 'WAITING_FOR_APPROVAL' && existing.state !== 'BLOCKED') {
        res.status(409).json({
          error: 'INVALID_STATE',
          message: `Only WAITING_FOR_APPROVAL or BLOCKED upload jobs can be approved (current: ${existing.state})`
        });
        return;
      }

      const approvalResult = await repo.approveYoutubeUploadJob(
        req.authUser!.id,
        existing.id,
        new Date().toISOString()
      );
      if (!approvalResult) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Upload job not found' });
        return;
      }
      const { job: approved, approvalToken } = approvalResult;

      // Queue paired cloud worker task so Cloudflare Cron dispatches a worker
      if (!approved.taskId) {
        await repo
          .createTask(req.authUser!.id, {
            channelId: approved.channelId,
            objective: `YouTube resumable upload for "${approved.metadata.title}"`,
            triggerSource: 'youtube_upload_job',
            idempotencyKey: `yt-upload-task-${approved.idempotencyKey}`,
            skillRefs: [],
            resourceReqs: { requiresFfmpeg: false, maxDurationSec: 600 }
          })
          .catch(() => {});
      }

      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'YOUTUBE_UPLOAD_APPROVED',
        severity: 'info',
        source: 'publishing_api',
        ipAddress: req.ip ?? null,
        details: {
          uploadJobId: approved.id,
          channelId: approved.channelId,
          verifiedYoutubeChannelId: approved.verifiedYoutubeChannelId,
          metadataRevision: approved.metadataRevision,
          approvalSnapshotHash: approved.approvalSnapshotHash
        }
      });

      const { report } = await uploadProvider.checkPreconditions({ userId: req.authUser!.id, uploadJob: approved });
      res.json({ job: approved, approvalToken, preconditionReport: report });
    })
  );

  router.post(
    '/jobs/:jobId/upload-now',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const existing = await repo.getYoutubeUploadJobById(req.authUser!.id, String(req.params.jobId));
      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Upload job not found' });
        return;
      }
      const payload = parseBody(TriggerUploadExecutionSchema, req.body ?? {}, res);
      if (!payload) return;

      if (existing.publishingMode === 'approval') {
        const expectedSnapshot = computeUploadApprovalSnapshotHash({
          channelId: existing.channelId,
          verifiedYoutubeChannelId: existing.verifiedYoutubeChannelId,
          renderJobId: existing.renderJobId,
          outputAssetId: existing.outputAssetId,
          thumbnailAssetId: existing.thumbnailAssetId,
          metadata: existing.metadata
        });
        if (
          existing.approvedByUserId !== req.authUser!.id ||
          !existing.approvalSnapshotHash ||
          existing.approvalSnapshotHash !== expectedSnapshot
        ) {
          res.status(403).json({
            error: 'APPROVAL_REQUIRED',
            message: 'Fresh owner approval matching current metadata snapshot is required before uploading'
          });
          return;
        }
        const tokenCheck = await repo.verifyAndConsumeYoutubeUploadApprovalToken(req.authUser!.id, existing.id, {
          approvalToken: payload.approvalToken,
          consume: false
        });
        if (tokenCheck.status === 'replayed' || tokenCheck.status === 'invalid_token') {
          await safeRecordSecurityEvent(repo, logger, {
            eventType: tokenCheck.status === 'replayed' ? 'APPROVAL_TOKEN_REPLAY_BLOCKED' : 'INVALID_APPROVAL_TOKEN',
            severity: 'high',
            source: 'publishing_api',
            ipAddress: req.ip ?? null,
            details: { uploadJobId: existing.id, status: tokenCheck.status }
          });
          res.status(403).json({
            error: tokenCheck.status === 'replayed' ? 'APPROVAL_TOKEN_REPLAYED' : 'INVALID_APPROVAL_TOKEN',
            message:
              tokenCheck.status === 'replayed'
                ? 'Approval token has already been used and cannot be replayed'
                : 'Invalid upload approval token'
          });
          return;
        }
      }

      if (payload.queueOnly) {
        const updated =
          existing.state === 'UPLOAD_INTERRUPTED'
            ? await repo.transitionYoutubeUploadJob(existing.id, 'UPLOAD_RESUMING', {
                actor: req.authUser!.id,
                note: 'Queued for cloud worker resumption',
                chunkSizeBytes: payload.chunkSizeBytes
              })
            : existing;
        res.json({ job: updated, queued: true });
        return;
      }

      try {
        const result = await uploadProvider.executeResumableUpload({
          userId: req.authUser!.id,
          jobId: existing.id,
          workerId: `owner-api-${req.authUser!.id.slice(0, 8)}`,
          approvalToken: payload.approvalToken
        });
        const statusCode = result.job.state === 'BLOCKED' || result.job.state === 'FAILED' ? 409 : 200;
        res.status(statusCode).json(result);
      } catch (err) {
        if (err instanceof OAuthServiceError) {
          res.status(err.statusCode).json({ error: err.code, message: err.message });
          return;
        }
        throw err;
      }
    })
  );

  router.post(
    '/jobs/:jobId/pause',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const existing = await repo.getYoutubeUploadJobById(req.authUser!.id, String(req.params.jobId));
      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Upload job not found' });
        return;
      }
      if (TERMINAL_UPLOAD_JOB_STATES.has(existing.state)) {
        res.status(409).json({ error: 'INVALID_STATE', message: `Cannot pause terminal state ${existing.state}` });
        return;
      }
      const targetState: UploadJobState =
        existing.state === 'UPLOADING' || existing.state === 'UPLOAD_INITIALIZING' || existing.state === 'UPLOAD_RESUMING'
          ? 'UPLOAD_INTERRUPTED'
          : existing.state === 'QUEUED' || existing.state === 'WAITING_FOR_APPROVAL'
          ? 'BLOCKED'
          : existing.state;
      const updated = await repo.transitionYoutubeUploadJob(existing.id, targetState, {
        actor: req.authUser!.id,
        note: 'Paused by owner',
        paused: true,
        workerId: null,
        leaseExpiresAt: null
      });
      res.json({ job: updated });
    })
  );

  router.post(
    '/jobs/:jobId/cancel',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const existing = await repo.getYoutubeUploadJobById(req.authUser!.id, String(req.params.jobId));
      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Upload job not found' });
        return;
      }
      if (existing.state === 'PUBLISHED' || existing.state === 'CANCELLED') {
        res.status(409).json({ error: 'INVALID_STATE', message: `Cannot cancel job in state ${existing.state}` });
        return;
      }
      const updated = await repo.transitionYoutubeUploadJob(existing.id, 'CANCELLED', {
        actor: req.authUser!.id,
        note: 'Cancelled by owner',
        paused: true,
        workerId: null,
        leaseExpiresAt: null
      });
      const sched = await repo.getYoutubePublicationScheduleByUploadJob(existing.id);
      if (sched) {
        await repo.upsertYoutubePublicationSchedule({
          ...sched,
          publicationState: 'cancelled',
          verificationNotes: 'Upload job cancelled by owner'
        });
      }
      res.json({ job: updated });
    })
  );

  router.post(
    '/jobs/:jobId/retry',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const existing = await repo.getYoutubeUploadJobById(req.authUser!.id, String(req.params.jobId));
      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Upload job not found' });
        return;
      }
      if (existing.retryCount >= existing.maxRetries) {
        res.status(409).json({ error: 'MAX_RETRIES_EXCEEDED', message: 'Upload job exceeded max retry count' });
        return;
      }
      const targetState: UploadJobState =
        existing.state === 'UPLOAD_INTERRUPTED' && existing.hasResumableSession
          ? 'UPLOAD_RESUMING'
          : 'QUEUED';
      if (existing.state !== 'FAILED' && existing.state !== 'BLOCKED' && existing.state !== 'UPLOAD_INTERRUPTED') {
        res.status(409).json({ error: 'INVALID_STATE', message: `Cannot retry job in state ${existing.state}` });
        return;
      }
      if (existing.publishingMode === 'approval' && !existing.approvedAt) {
        res.status(403).json({ error: 'APPROVAL_REQUIRED', message: 'Cannot retry unapproved job' });
        return;
      }
      const updated = await repo.transitionYoutubeUploadJob(existing.id, targetState, {
        actor: req.authUser!.id,
        note: existing.hasResumableSession ? 'Resuming interrupted resumable upload' : 'Requeued failed upload',
        paused: false,
        errorCode: null,
        errorMessage: null,
        incrementRetry: true
      });
      res.json({ job: updated });
    })
  );

  router.post(
    '/jobs/:jobId/verify',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      try {
        const verified = await uploadProvider.verifyVideoPublication({
          userId: req.authUser!.id,
          jobId: String(req.params.jobId),
          actor: req.authUser!.id
        });
        const schedule = await repo.getYoutubePublicationScheduleByUploadJob(verified.id);
        res.json({ job: verified, schedule });
      } catch (err) {
        if (err instanceof OAuthServiceError) {
          res.status(err.statusCode).json({ error: err.code, message: err.message });
          return;
        }
        throw err;
      }
    })
  );

  return router;
}
