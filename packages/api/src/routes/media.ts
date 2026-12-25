import crypto from 'node:crypto';
import express, { Router } from 'express';
import {
  MEDIA_JOB_STATES,
  PrepareSubtitleInputSchema,
  UpdateSubtitleAssetSchema,
  UploadMediaAssetSchema,
  VisualGenerationInputSchema,
  VoiceGenerationInputSchema,
  type MediaAssetType,
  type MediaJobState,
  type StorageUsageSummary
} from '@autotube/shared';
import type { AppConfig } from '../config.js';
import type { StorageRepository } from '../db/types.js';
import {
  buildSafeMediaObjectKey,
  MAX_INLINE_SUBTITLE_BYTES,
  redactMediaMetadata,
  validateOptionalSourceUrl
} from '../media/mediaSecurity.js';
import {
  createDefaultMediaProviderRegistry,
  generateSyntheticTestPngFixture,
  generateSyntheticTestSvgFixture,
  generateSyntheticToneWavFixture,
  type MediaProviderRegistry
} from '../media/providers.js';
import { validateSubtitles } from '../media/subtitleEngine.js';
import type { StructuredLogger } from '../security/logger.js';
import {
  requireOwnerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import type { ArtifactStorageAdapter } from '../storage/artifactStorage.js';
import { asyncRoute, parseBody } from './helpers.js';

export interface CreateMediaRouterOptions {
  config: AppConfig;
  repo: StorageRepository;
  logger: StructuredLogger;
  storage: ArtifactStorageAdapter;
  providers?: MediaProviderRegistry;
}

export async function buildStorageUsageSummary(
  repo: StorageRepository,
  storage: ArtifactStorageAdapter
): Promise<StorageUsageSummary> {
  const [activeBytes, objectCount] = await Promise.all([
    repo.getActiveStorageUsageBytes(storage.providerName),
    repo.getActiveStorageObjectCount(storage.providerName)
  ]);
  const quotaExceeded = activeBytes >= storage.maxTotalBytes;
  return {
    provider: storage.providerName,
    activeBytes,
    maxTotalBytes: storage.maxTotalBytes,
    maxSingleFileBytes: storage.maxSingleFileBytes,
    objectCount,
    utilizationPct: storage.maxTotalBytes > 0 ? Number(((activeBytes / storage.maxTotalBytes) * 100).toFixed(2)) : 0,
    quotaExceeded,
    pausedReason: quotaExceeded
      ? `Zero-cost storage quota reached for ${storage.providerName}; new media jobs paused until cleanup.`
      : null
  };
}

export function createMediaRouter({
  repo,
  logger,
  storage,
  providers = createDefaultMediaProviderRegistry()
}: CreateMediaRouterOptions): Router {
  const router = Router();
  router.use(requireOwnerAuth(repo, logger));

  router.get(
    '/providers',
    asyncRoute(async (_req, res) => {
      const storageSummary = await buildStorageUsageSummary(repo, storage);
      res.json({
        providers: providers.listDescriptors(),
        storage: storageSummary,
        policy: {
          costLimitInr: 0,
          liveVoiceGeneration: providers.voice.descriptor.availabilityState,
          liveVisualGeneration: providers.visual.descriptor.availabilityState,
          automaticSpeechTranscription: providers.subtitleAsr.descriptor.availabilityState,
          localAssemblyEnabled: false
        }
      });
    })
  );

  router.get(
    '/storage/summary',
    asyncRoute(async (_req, res) => {
      const summary = await buildStorageUsageSummary(repo, storage);
      res.json({ storage: summary });
    })
  );

  router.post(
    '/storage/cleanup',
    asyncRoute(async (_req, res) => {
      const report = await storage.runCleanup();
      const summary = await buildStorageUsageSummary(repo, storage);
      res.json({ cleanup: report, storage: summary });
    })
  );

  router.get(
    '/assets',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
      const channelId = typeof req.query.channelId === 'string' ? req.query.channelId : undefined;
      const rawType = typeof req.query.mediaType === 'string' ? req.query.mediaType : undefined;
      const mediaType =
        rawType === 'audio' || rawType === 'visual' || rawType === 'subtitle' ? (rawType as MediaAssetType) : undefined;
      const assets = await repo.listMediaAssets(req.authUser!.id, { projectId, channelId, mediaType });
      res.json({ assets });
    })
  );

  router.get(
    '/assets/:assetId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const asset = await repo.getMediaAssetById(req.authUser!.id, String(req.params.assetId));
      if (!asset) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Media asset not found' });
        return;
      }
      res.json({ asset });
    })
  );

  router.get(
    '/assets/:assetId/content',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const asset = await repo.getMediaAssetById(req.authUser!.id, String(req.params.assetId));
      if (!asset) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'UNAUTHORIZED_ASSET_ACCESS',
          severity: 'medium',
          source: 'media_asset_download',
          ipAddress: req.ip ?? null,
          details: { assetId: String(req.params.assetId), userId: req.authUser!.id }
        });
        res.status(404).json({ error: 'NOT_FOUND', message: 'Media asset not found' });
        return;
      }
      const data = await storage.readObject(asset.objectKey);
      const actualSha = crypto.createHash('sha256').update(data).digest('hex');
      if (actualSha !== asset.checksumSha256) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'STORAGE_CHECKSUM_MISMATCH',
          severity: 'high',
          source: 'media_asset_download',
          ipAddress: req.ip ?? null,
          details: { assetId: asset.id, expectedSha: asset.checksumSha256, actualSha }
        });
        res.status(500).json({
          error: 'STORAGE_INTEGRITY_ERROR',
          message: 'Stored artifact checksum does not match registered SHA-256'
        });
        return;
      }
      res.setHeader('Content-Type', asset.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      // Force attachment disposition on SVG downloads to prevent active document execution
      if (asset.mimeType === 'image/svg+xml') {
        res.setHeader('Content-Disposition', `attachment; filename="${asset.id}.svg"`);
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      }
      res.send(data);
    })
  );

  router.post(
    '/assets/upload',
    express.json({ limit: '7mb' }),
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(UploadMediaAssetSchema, req.body, res);
      if (!payload) return;

      const project = await repo.getVideoProjectById(req.authUser!.id, payload.projectId);
      if (!project) {
        res.status(404).json({ error: 'PROJECT_NOT_FOUND', message: 'Referenced project not found' });
        return;
      }

      if (payload.origin === 'EXTERNAL_LICENSED' && !payload.sourceUrl) {
        res.status(400).json({
          error: 'MISSING_PROVENANCE',
          message: 'EXTERNAL_LICENSED assets require a verified public sourceUrl'
        });
        return;
      }

      let safeSourceUrl: string | null = null;
      try {
        safeSourceUrl = validateOptionalSourceUrl(payload.sourceUrl);
      } catch (err) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'MEDIA_SOURCE_URL_REJECTED',
          severity: 'high',
          source: 'media_upload',
          ipAddress: req.ip ?? null,
          details: { error: err instanceof Error ? err.message : 'invalid url' }
        });
        res.status(400).json({
          error: 'INVALID_SOURCE_URL',
          message: err instanceof Error ? err.message : 'Unsafe or invalid sourceUrl'
        });
        return;
      }

      let rawBuf: Buffer;
      try {
        const cleanB64 = payload.contentBase64.replace(/^data:[^;]+;base64,/i, '').trim();
        rawBuf = Buffer.from(cleanB64, 'base64');
      } catch {
        res.status(400).json({ error: 'INVALID_BASE64', message: 'Malformed base64 media payload' });
        return;
      }

      const validation = providers.validator.validateBuffer({
        mediaType: payload.mediaType,
        buffer: rawBuf,
        filename: payload.filename,
        declaredMimeType: payload.declaredMimeType
      });

      if (!validation.report.valid || !validation.canonicalMimeType) {
        const firstErr = validation.report.errors[0] ?? 'MEDIA_VALIDATION_FAILED';
        const isSecurityBlock =
          firstErr.includes('MIME_SPOOF_DETECTED') ||
          firstErr.includes('UNSAFE_SVG_REJECTED') ||
          firstErr.includes('UNSAFE_STORAGE_PATH');
        await safeRecordSecurityEvent(repo, logger, {
          eventType: isSecurityBlock ? 'MEDIA_UPLOAD_SECURITY_REJECTED' : 'MEDIA_UPLOAD_INVALID',
          severity: isSecurityBlock ? 'high' : 'low',
          source: 'autotube_shield_media',
          ipAddress: req.ip ?? null,
          details: { filename: payload.filename, errors: validation.report.errors }
        });
        res.status(400).json({
          error: firstErr.includes(':') ? firstErr.split(':')[0] : 'MEDIA_VALIDATION_FAILED',
          message: validation.report.errors.join('; '),
          validationReport: validation.report
        });
        return;
      }

      const objectKey = buildSafeMediaObjectKey({
        userId: req.authUser!.id,
        projectId: project.id,
        mediaType: payload.mediaType,
        extension: validation.canonicalExtension
      });

      const category =
        payload.mediaType === 'audio'
          ? 'audio_asset'
          : payload.mediaType === 'visual'
          ? 'visual_asset'
          : 'subtitle_asset';

      let storedObj;
      try {
        storedObj = await storage.putObject({
          category,
          objectKey,
          data: validation.sanitizedBuffer,
          mimeType: validation.canonicalMimeType,
          projectId: project.id
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Storage write failed';
        const isQuota = /quota|limit/i.test(msg);
        await safeRecordSecurityEvent(repo, logger, {
          eventType: isQuota ? 'STORAGE_QUOTA_EXCEEDED' : 'STORAGE_WRITE_FAILED',
          severity: isQuota ? 'high' : 'medium',
          source: 'media_upload',
          ipAddress: req.ip ?? null,
          details: { projectId: project.id, provider: storage.providerName, error: msg }
        });
        res.status(isQuota ? 429 : 503).json({
          error: isQuota ? 'STORAGE_QUOTA_EXCEEDED' : 'STORAGE_UNAVAILABLE',
          message: msg
        });
        return;
      }

      const asset = await repo.createMediaAsset({
        userId: req.authUser!.id,
        channelId: project.channelId,
        projectId: project.id,
        scriptVersionId: payload.scriptVersionId ?? null,
        storyboardId: payload.storyboardId ?? null,
        sceneId: payload.sceneId,
        mediaType: payload.mediaType,
        assetRole: payload.assetRole,
        title: payload.title,
        storageProvider: storage.providerName,
        objectKey: storedObj.objectKey,
        storageObjectId: storedObj.id,
        mimeType: validation.canonicalMimeType,
        fileExtension: validation.canonicalExtension,
        sizeBytes: storedObj.sizeBytes,
        checksumSha256: storedObj.checksumSha256,
        origin: payload.origin,
        providerId: payload.origin === 'OWNER_UPLOADED' ? 'owner_upload' : payload.origin === 'EXTERNAL_LICENSED' ? 'external_licensed' : 'local_fixture_upload',
        sourceUrl: safeSourceUrl,
        license: payload.license,
        retrievedAt: new Date().toISOString(),
        language: payload.language ?? null,
        voiceIdentity: payload.voiceIdentity ?? null,
        durationMs: validation.report.durationMs,
        sampleRateHz: validation.report.sampleRateHz,
        channels: validation.report.channels,
        normalizationMeta: validation.report.normalization ?? null,
        width: validation.report.width,
        height: validation.report.height,
        subtitleFormat: validation.report.subtitleValidation?.format ?? null,
        encoding: validation.report.subtitleValidation?.encoding ?? null,
        cueCount: validation.report.subtitleValidation?.cueCount ?? null,
        validationStatus: 'valid',
        validationReport: validation.report,
        status: 'ready',
        metadata: redactMediaMetadata(payload.metadata),
        expiresAt: storedObj.expiresAt
      });

      await repo.recordMediaGenerationHistory({
        userId: req.authUser!.id,
        channelId: project.channelId,
        projectId: project.id,
        mediaAssetId: asset.id,
        operation: `${payload.mediaType}_upload`,
        providerId: asset.providerId,
        origin: asset.origin,
        status: 'ready',
        details: { mimeType: asset.mimeType, sizeBytes: asset.sizeBytes, sanitizedSvg: validation.report.sanitizedSvg }
      });

      res.status(201).json({ asset, validationReport: validation.report });
    })
  );

  router.delete(
    '/assets/:assetId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const asset = await repo.getMediaAssetById(req.authUser!.id, String(req.params.assetId));
      if (!asset) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Media asset not found' });
        return;
      }
      await storage.deleteObject(asset.objectKey).catch(() => {});
      await repo.markMediaAssetDeleted(req.authUser!.id, asset.id, new Date().toISOString());
      res.json({ ok: true, assetId: asset.id });
    })
  );

  router.post(
    '/voice/requests',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(VoiceGenerationInputSchema, req.body, res);
      if (!payload) return;

      const project = await repo.getVideoProjectById(req.authUser!.id, payload.projectId);
      if (!project) {
        res.status(404).json({ error: 'PROJECT_NOT_FOUND', message: 'Referenced project not found' });
        return;
      }

      const storageSummary = await buildStorageUsageSummary(repo, storage);
      if (storageSummary.quotaExceeded) {
        const { job } = await repo.createMediaJob({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          scriptVersionId: payload.scriptVersionId ?? null,
          storyboardId: payload.storyboardId ?? null,
          sceneId: payload.sceneId,
          jobType: 'voice',
          state: 'BLOCKED',
          idempotencyKey: payload.idempotencyKey,
          providerId: providers.voice.descriptor.providerId,
          requestedFormat: payload.format,
          requestedLanguage: payload.language,
          inputPayload: { sceneId: payload.sceneId, language: payload.language, fixtureMode: payload.fixtureMode },
          errorCode: 'STORAGE_QUOTA_EXCEEDED',
          errorMessage: storageSummary.pausedReason
        });
        res.status(429).json({ error: 'STORAGE_QUOTA_EXCEEDED', message: storageSummary.pausedReason, job });
        return;
      }

      const queueForWorker = Boolean((req.body as Record<string, unknown>)?.queueForWorker);

      // Explicit test fixture mode ONLY — generates labeled synthetic tone WAV (NOT speech, NOT AI_GENERATED)
      if (payload.fixtureMode) {
        const { job, created } = await repo.createMediaJob({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          scriptVersionId: payload.scriptVersionId ?? null,
          storyboardId: payload.storyboardId ?? null,
          sceneId: payload.sceneId,
          jobType: 'voice',
          state: 'QUEUED',
          idempotencyKey: payload.idempotencyKey,
          providerId: 'synthetic_fixture_tone_generator',
          requestedFormat: 'wav',
          requestedLanguage: payload.language,
          inputPayload: {
            sceneId: payload.sceneId,
            language: payload.language,
            fixtureMode: true,
            note: 'Synthetic test tone ONLY — NOT human speech or AI-generated narration'
          }
        });
        if (!created) {
          res.status(200).json({ job, deduplicated: true, origin: 'ORIGINAL_FIXTURE' });
          return;
        }
        if (queueForWorker) {
          const { task } = await repo.createTask(req.authUser!.id, {
            channelId: project.channelId,
            objective: `Voice fixture job for scene ${payload.sceneId}`,
            triggerSource: 'media_voice_job',
            idempotencyKey: `task-${payload.idempotencyKey}`,
            skillRefs: [],
            resourceReqs: { requiresFfmpeg: false, maxDurationSec: 120 }
          });
          res.status(202).json({ job, task, deduplicated: false, origin: 'ORIGINAL_FIXTURE' });
          return;
        }

        await repo.transitionMediaJob(req.authUser!.id, job.id, 'PROCESSING', { actor: 'fixture_harness' });
        const wavBuf = generateSyntheticToneWavFixture(2, payload.targetSampleRateHz <= 48000 ? payload.targetSampleRateHz : 22050, 440);
        const validation = providers.validator.validateBuffer({
          mediaType: 'audio',
          buffer: wavBuf,
          filename: `fixture-${payload.sceneId}.wav`,
          declaredMimeType: 'audio/wav'
        });
        const objectKey = buildSafeMediaObjectKey({
          userId: req.authUser!.id,
          projectId: project.id,
          mediaType: 'audio',
          extension: 'wav'
        });
        const storedObj = await storage.putObject({
          category: 'audio_asset',
          objectKey,
          data: validation.sanitizedBuffer,
          mimeType: 'audio/wav',
          projectId: project.id
        });
        const asset = await repo.createMediaAsset({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          scriptVersionId: payload.scriptVersionId ?? null,
          storyboardId: payload.storyboardId ?? null,
          sceneId: payload.sceneId,
          mediaType: 'audio',
          assetRole: 'narration_fixture',
          title: `Synthetic Tone Fixture (${payload.sceneId}) — NOT Speech`,
          storageProvider: storage.providerName,
          objectKey: storedObj.objectKey,
          storageObjectId: storedObj.id,
          mimeType: 'audio/wav',
          fileExtension: 'wav',
          sizeBytes: storedObj.sizeBytes,
          checksumSha256: storedObj.checksumSha256,
          origin: 'ORIGINAL_FIXTURE',
          providerId: 'synthetic_fixture_tone_generator',
          license: 'Original generated test fixture (CC0)',
          retrievedAt: new Date().toISOString(),
          language: payload.language,
          voiceIdentity: 'synthetic_440hz_sine_tone_not_speech',
          durationMs: validation.report.durationMs,
          sampleRateHz: validation.report.sampleRateHz,
          channels: validation.report.channels,
          normalizationMeta: validation.report.normalization ?? null,
          validationStatus: 'valid',
          validationReport: validation.report,
          status: 'ready',
          metadata: { isSpeech: false, isFixture: true, note: 'Synthetic test tone for pipeline validation only' },
          expiresAt: storedObj.expiresAt
        });
        await repo.transitionMediaJob(req.authUser!.id, job.id, 'VALIDATING', { actor: 'autotube_media_validator' });
        const readyJob = await repo.transitionMediaJob(req.authUser!.id, job.id, 'READY', {
          actor: 'autotube_media_validator',
          outputAssetId: asset.id,
          verificationReport: validation.report as unknown as Record<string, unknown>
        });
        await repo.recordMediaGenerationHistory({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          mediaJobId: job.id,
          mediaAssetId: asset.id,
          operation: 'voice_fixture_generated',
          providerId: asset.providerId,
          origin: 'ORIGINAL_FIXTURE',
          status: 'ready',
          details: { isSpeech: false, durationMs: asset.durationMs }
        });
        res.status(201).json({ job: readyJob, asset, origin: 'ORIGINAL_FIXTURE', deduplicated: false });
        return;
      }

      if (queueForWorker) {
        const { task } = await repo.createTask(req.authUser!.id, {
          channelId: project.channelId,
          objective: `Cloud voice job (${payload.language}) for scene ${payload.sceneId}`,
          triggerSource: 'media_voice_job',
          idempotencyKey: `task-${payload.idempotencyKey}`,
          skillRefs: [],
          resourceReqs: { requiresFfmpeg: false, maxDurationSec: 300 }
        });
        const { job, created } = await repo.createMediaJob({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          scriptVersionId: payload.scriptVersionId ?? null,
          storyboardId: payload.storyboardId ?? null,
          sceneId: payload.sceneId,
          taskId: task.id,
          jobType: 'voice',
          state: 'QUEUED',
          idempotencyKey: payload.idempotencyKey,
          providerId: providers.voice.descriptor.providerId,
          requestedFormat: payload.format,
          requestedLanguage: payload.language,
          inputPayload: { sceneId: payload.sceneId, language: payload.language, narrationChars: payload.narrationText.length }
        });
        res.status(created ? 202 : 200).json({ job, task, deduplicated: !created, origin: 'UNAVAILABLE' });
        return;
      }

      const outcome = await providers.voice.generateNarration(payload);
      if (!outcome.ok) {
        const { job } = await repo.createMediaJob({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          scriptVersionId: payload.scriptVersionId ?? null,
          storyboardId: payload.storyboardId ?? null,
          sceneId: payload.sceneId,
          jobType: 'voice',
          state: 'BLOCKED',
          idempotencyKey: payload.idempotencyKey,
          providerId: outcome.providerId,
          requestedFormat: payload.format,
          requestedLanguage: payload.language,
          inputPayload: { sceneId: payload.sceneId, language: payload.language, narrationChars: payload.narrationText.length },
          errorCode: outcome.errorCode ?? 'VOICE_PROVIDER_NOT_CONFIGURED',
          errorMessage: outcome.message ?? 'Voice provider unavailable'
        });
        await repo.recordMediaGenerationHistory({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          mediaJobId: job.id,
          operation: 'voice_generation_request',
          providerId: outcome.providerId,
          origin: 'UNAVAILABLE',
          status: 'blocked',
          errorCode: outcome.errorCode ?? 'VOICE_PROVIDER_NOT_CONFIGURED',
          errorMessage: outcome.message ?? null
        });
        res.status(503).json({
          error: outcome.errorCode ?? 'VOICE_PROVIDER_NOT_CONFIGURED',
          message: outcome.message,
          origin: 'UNAVAILABLE',
          job
        });
        return;
      }

      res.status(200).json({ ok: true, outcome });
    })
  );

  router.post(
    '/visual/requests',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(VisualGenerationInputSchema, req.body, res);
      if (!payload) return;

      const project = await repo.getVideoProjectById(req.authUser!.id, payload.projectId);
      if (!project) {
        res.status(404).json({ error: 'PROJECT_NOT_FOUND', message: 'Referenced project not found' });
        return;
      }

      const storageSummary = await buildStorageUsageSummary(repo, storage);
      if (storageSummary.quotaExceeded) {
        const { job } = await repo.createMediaJob({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          storyboardId: payload.storyboardId ?? null,
          sceneId: payload.sceneId,
          jobType: 'visual',
          state: 'BLOCKED',
          idempotencyKey: payload.idempotencyKey,
          providerId: providers.visual.descriptor.providerId,
          requestedFormat: payload.format,
          inputPayload: { sceneId: payload.sceneId, assetRole: payload.assetRole },
          errorCode: 'STORAGE_QUOTA_EXCEEDED',
          errorMessage: storageSummary.pausedReason
        });
        res.status(429).json({ error: 'STORAGE_QUOTA_EXCEEDED', message: storageSummary.pausedReason, job });
        return;
      }

      if (payload.fixtureMode) {
        const { job, created } = await repo.createMediaJob({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          storyboardId: payload.storyboardId ?? null,
          sceneId: payload.sceneId,
          jobType: 'visual',
          state: 'QUEUED',
          idempotencyKey: payload.idempotencyKey,
          providerId: 'synthetic_fixture_graphic_generator',
          requestedFormat: payload.format === 'svg' ? 'svg' : 'png',
          inputPayload: { sceneId: payload.sceneId, assetRole: payload.assetRole, fixtureMode: true }
        });
        if (!created) {
          res.status(200).json({ job, deduplicated: true, origin: 'ORIGINAL_FIXTURE' });
          return;
        }
        await repo.transitionMediaJob(req.authUser!.id, job.id, 'PROCESSING', { actor: 'fixture_harness' });
        const useSvg = payload.format === 'svg';
        const buf = useSvg
          ? generateSyntheticTestSvgFixture(`TEST FIXTURE: ${payload.sceneId}`, Math.min(payload.width, 1280), Math.min(payload.height, 720))
          : generateSyntheticTestPngFixture(Math.min(payload.width, 640), Math.min(payload.height, 360));
        const ext = useSvg ? 'svg' : 'png';
        const mime = useSvg ? 'image/svg+xml' : 'image/png';
        const validation = providers.validator.validateBuffer({
          mediaType: 'visual',
          buffer: buf,
          filename: `fixture-${payload.sceneId}.${ext}`,
          declaredMimeType: mime
        });
        const objectKey = buildSafeMediaObjectKey({
          userId: req.authUser!.id,
          projectId: project.id,
          mediaType: 'visual',
          extension: ext
        });
        const storedObj = await storage.putObject({
          category: 'visual_asset',
          objectKey,
          data: validation.sanitizedBuffer,
          mimeType: mime,
          projectId: project.id
        });
        const asset = await repo.createMediaAsset({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          storyboardId: payload.storyboardId ?? null,
          sceneId: payload.sceneId,
          mediaType: 'visual',
          assetRole: payload.assetRole,
          title: `Original Test Graphic (${payload.sceneId}) — Fixture`,
          storageProvider: storage.providerName,
          objectKey: storedObj.objectKey,
          storageObjectId: storedObj.id,
          mimeType: mime,
          fileExtension: ext,
          sizeBytes: storedObj.sizeBytes,
          checksumSha256: storedObj.checksumSha256,
          origin: 'ORIGINAL_FIXTURE',
          providerId: 'synthetic_fixture_graphic_generator',
          license: 'Original generated test fixture (CC0)',
          retrievedAt: new Date().toISOString(),
          width: validation.report.width,
          height: validation.report.height,
          validationStatus: 'valid',
          validationReport: validation.report,
          status: 'ready',
          metadata: { isAiGenerated: false, isFixture: true },
          expiresAt: storedObj.expiresAt
        });
        await repo.transitionMediaJob(req.authUser!.id, job.id, 'VALIDATING', { actor: 'autotube_media_validator' });
        const readyJob = await repo.transitionMediaJob(req.authUser!.id, job.id, 'READY', {
          actor: 'autotube_media_validator',
          outputAssetId: asset.id,
          verificationReport: validation.report as unknown as Record<string, unknown>
        });
        await repo.recordMediaGenerationHistory({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          mediaJobId: job.id,
          mediaAssetId: asset.id,
          operation: 'visual_fixture_generated',
          providerId: asset.providerId,
          origin: 'ORIGINAL_FIXTURE',
          status: 'ready'
        });
        res.status(201).json({ job: readyJob, asset, origin: 'ORIGINAL_FIXTURE', deduplicated: false });
        return;
      }

      const outcome = await providers.visual.generateVisual(payload);
      if (!outcome.ok) {
        const { job } = await repo.createMediaJob({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          storyboardId: payload.storyboardId ?? null,
          sceneId: payload.sceneId,
          jobType: 'visual',
          state: 'BLOCKED',
          idempotencyKey: payload.idempotencyKey,
          providerId: outcome.providerId,
          requestedFormat: payload.format,
          inputPayload: { sceneId: payload.sceneId, assetRole: payload.assetRole, promptLength: payload.prompt.length },
          errorCode: outcome.errorCode ?? 'VISUAL_PROVIDER_NOT_CONFIGURED',
          errorMessage: outcome.message ?? 'Visual provider unavailable'
        });
        await repo.recordMediaGenerationHistory({
          userId: req.authUser!.id,
          channelId: project.channelId,
          projectId: project.id,
          mediaJobId: job.id,
          operation: 'visual_generation_request',
          providerId: outcome.providerId,
          origin: 'UNAVAILABLE',
          status: 'blocked',
          errorCode: outcome.errorCode ?? 'VISUAL_PROVIDER_NOT_CONFIGURED',
          errorMessage: outcome.message ?? null
        });
        res.status(503).json({
          error: outcome.errorCode ?? 'VISUAL_PROVIDER_NOT_CONFIGURED',
          message: outcome.message,
          origin: 'UNAVAILABLE',
          job
        });
        return;
      }

      res.status(200).json({ ok: true, outcome });
    })
  );

  router.post(
    '/subtitles/prepare',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(PrepareSubtitleInputSchema, req.body, res);
      if (!payload) return;

      const project = await repo.getVideoProjectById(req.authUser!.id, payload.projectId);
      if (!project) {
        res.status(404).json({ error: 'PROJECT_NOT_FOUND', message: 'Referenced project not found' });
        return;
      }

      let scenes: Array<{ narration: string; estimatedDurationSec: number }> = [];
      if (payload.useStoryboardScenes) {
        const storyboards = await repo.listStoryboards(project.id);
        const sb = payload.storyboardId
          ? storyboards.find((s) => s.id === payload.storyboardId)
          : storyboards[0];
        if (sb) {
          scenes = sb.scenes.map((s) => ({ narration: s.narration, estimatedDurationSec: s.estimatedDurationSec }));
        } else if (payload.scriptVersionId) {
          const sv = await repo.getScriptVersionById(project.id, payload.scriptVersionId);
          if (sv) {
            scenes = sv.sections.map((s) => ({ narration: s.narration, estimatedDurationSec: s.estimatedDurationSec }));
          }
        }
      }

      const prep = await providers.subtitleScript.prepareSubtitles({
        scenes,
        cues: payload.cues,
        rawContent: payload.rawContent,
        format: payload.format,
        narrationDurationMs: payload.narrationDurationMs,
        origin: payload.origin
      });

      if (!prep.ok || !prep.content) {
        res.status(400).json({
          error: prep.errorCode ?? 'INVALID_SUBTITLE_TIMING',
          message: prep.message ?? 'Subtitle preparation failed',
          asrPerformed: false
        });
        return;
      }

      const subBuf = Buffer.from(prep.content.normalize('NFC'), 'utf8');
      if (subBuf.byteLength > MAX_INLINE_SUBTITLE_BYTES) {
        res.status(413).json({ error: 'MEDIA_FILE_TOO_LARGE', message: 'Subtitle exceeds 512 KB cap' });
        return;
      }
      const validation = providers.validator.validateBuffer({
        mediaType: 'subtitle',
        buffer: subBuf,
        filename: `subtitles.${payload.format}`,
        declaredMimeType: payload.format === 'vtt' ? 'text/vtt' : 'application/x-subrip',
        narrationDurationMs: payload.narrationDurationMs
      });

      if (!validation.report.valid) {
        res.status(400).json({
          error: 'INVALID_SUBTITLE_TIMING',
          message: validation.report.errors.join('; '),
          validationReport: validation.report
        });
        return;
      }

      const objectKey = buildSafeMediaObjectKey({
        userId: req.authUser!.id,
        projectId: project.id,
        mediaType: 'subtitle',
        extension: payload.format
      });

      let storedObj;
      try {
        storedObj = await storage.putObject({
          category: 'subtitle_asset',
          objectKey,
          data: validation.sanitizedBuffer,
          mimeType: payload.format === 'vtt' ? 'text/vtt' : 'application/x-subrip',
          projectId: project.id
        });
      } catch (err) {
        res.status(429).json({
          error: 'STORAGE_QUOTA_EXCEEDED',
          message: err instanceof Error ? err.message : 'Storage quota exceeded'
        });
        return;
      }

      const asset = await repo.createMediaAsset({
        userId: req.authUser!.id,
        channelId: project.channelId,
        projectId: project.id,
        scriptVersionId: payload.scriptVersionId ?? null,
        storyboardId: payload.storyboardId ?? null,
        sceneId: payload.sceneId,
        mediaType: 'subtitle',
        assetRole: 'captions',
        title: payload.title,
        storageProvider: storage.providerName,
        objectKey: storedObj.objectKey,
        storageObjectId: storedObj.id,
        mimeType: payload.format === 'vtt' ? 'text/vtt' : 'application/x-subrip',
        fileExtension: payload.format,
        sizeBytes: storedObj.sizeBytes,
        checksumSha256: storedObj.checksumSha256,
        origin: payload.origin,
        providerId: prep.providerId,
        license: payload.license,
        retrievedAt: new Date().toISOString(),
        language: payload.language,
        durationMs: validation.report.durationMs,
        subtitleFormat: payload.format,
        encoding: 'utf-8',
        cueCount: validation.report.subtitleValidation?.cueCount ?? null,
        validationStatus: 'valid',
        validationReport: validation.report,
        status: 'ready',
        metadata: {
          asrPerformed: false,
          containsDevanagari: validation.report.subtitleValidation?.containsDevanagari ?? false
        },
        expiresAt: storedObj.expiresAt
      });

      await repo.recordMediaGenerationHistory({
        userId: req.authUser!.id,
        channelId: project.channelId,
        projectId: project.id,
        mediaAssetId: asset.id,
        operation: 'subtitle_prepared',
        providerId: prep.providerId,
        origin: payload.origin,
        status: 'ready',
        details: { format: payload.format, cueCount: asset.cueCount, asrPerformed: false }
      });

      res.status(201).json({
        asset,
        content: validation.sanitizedBuffer.toString('utf8'),
        validationReport: validation.report,
        asrPerformed: false
      });
    })
  );

  router.patch(
    '/subtitles/:assetId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const existing = await repo.getMediaAssetById(req.authUser!.id, String(req.params.assetId));
      if (!existing || existing.mediaType !== 'subtitle') {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Subtitle asset not found' });
        return;
      }
      const payload = parseBody(UpdateSubtitleAssetSchema, req.body, res);
      if (!payload) return;

      const format = payload.format ?? existing.subtitleFormat ?? 'srt';
      const normalized = payload.rawContent.replace(/^\uFEFF/, '').normalize('NFC');
      const report = validateSubtitles({
        content: normalized,
        format,
        maxDurationMs: payload.narrationDurationMs
      });
      if (!report.valid) {
        res.status(400).json({
          error: 'INVALID_SUBTITLE_TIMING',
          message: report.errors.join('; '),
          validationReport: report
        });
        return;
      }

      const buf = Buffer.from(normalized, 'utf8');
      const mimeType = format === 'vtt' ? 'text/vtt' : 'application/x-subrip';
      const storedObj = await storage.putObject({
        category: 'subtitle_asset',
        objectKey: existing.objectKey,
        data: buf,
        mimeType,
        projectId: existing.projectId
      });
      const checksumSha256 = crypto.createHash('sha256').update(buf).digest('hex');

      const updated = await repo.updateMediaAsset(req.authUser!.id, existing.id, {
        title: payload.title,
        sizeBytes: buf.byteLength,
        checksumSha256,
        mimeType,
        fileExtension: format,
        language: payload.language ?? existing.language,
        durationMs: report.totalDurationMs,
        subtitleFormat: format,
        encoding: 'utf-8',
        cueCount: report.cueCount,
        validationStatus: 'valid',
        validationReport: {
          valid: true,
          mediaType: 'subtitle',
          detectedMimeType: mimeType,
          declaredMimeType: mimeType,
          declaredExtension: format,
          sizeBytes: storedObj.sizeBytes,
          width: null,
          height: null,
          durationMs: report.totalDurationMs,
          sampleRateHz: null,
          channels: null,
          bitsPerSample: null,
          sanitizedSvg: false,
          subtitleValidation: report,
          errors: [],
          warnings: report.warnings,
          validatedAt: new Date().toISOString()
        },
        status: 'ready',
        metadata: {
          ...existing.metadata,
          asrPerformed: false,
          containsDevanagari: report.containsDevanagari,
          lastEditedByOwnerAt: new Date().toISOString()
        }
      });

      res.json({ asset: updated, content: normalized, validationReport: report });
    })
  );

  router.get(
    '/jobs',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
      const rawState = typeof req.query.state === 'string' ? req.query.state : undefined;
      const state =
        rawState && MEDIA_JOB_STATES.includes(rawState as MediaJobState) ? (rawState as MediaJobState) : undefined;
      const jobs = await repo.listMediaJobs(req.authUser!.id, { projectId, state });
      res.json({ jobs });
    })
  );

  router.post(
    '/jobs/:jobId/cancel',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const job = await repo.getMediaJobById(req.authUser!.id, String(req.params.jobId));
      if (!job) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Media job not found' });
        return;
      }
      try {
        const updated = await repo.transitionMediaJob(req.authUser!.id, job.id, 'CANCELLED', {
          actor: req.authUser!.id,
          note: 'Cancelled by owner'
        });
        if (job.taskId) {
          await repo
            .transitionTask(job.taskId, 'CANCELLED', {
              eventName: 'MEDIA_JOB_CANCELLED',
              cancelledAt: new Date().toISOString()
            })
            .catch(() => {});
        }
        res.json({ job: updated });
      } catch (err) {
        res.status(409).json({
          error: 'INVALID_TRANSITION',
          message: err instanceof Error ? err.message : 'Cannot cancel job in current state'
        });
      }
    })
  );

  router.post(
    '/jobs/:jobId/retry',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const job = await repo.getMediaJobById(req.authUser!.id, String(req.params.jobId));
      if (!job) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Media job not found' });
        return;
      }
      if (job.retryCount >= job.maxRetries) {
        res.status(409).json({ error: 'MAX_RETRIES_EXCEEDED', message: 'Retry limit reached for this media job' });
        return;
      }
      const storageSummary = await buildStorageUsageSummary(repo, storage);
      if (storageSummary.quotaExceeded) {
        res.status(429).json({ error: 'STORAGE_QUOTA_EXCEEDED', message: storageSummary.pausedReason });
        return;
      }
      try {
        const updated = await repo.transitionMediaJob(req.authUser!.id, job.id, 'QUEUED', {
          actor: req.authUser!.id,
          note: 'Manually requeued by owner',
          errorCode: null,
          errorMessage: null,
          incrementRetry: true
        });
        res.json({ job: updated });
      } catch (err) {
        res.status(409).json({
          error: 'INVALID_TRANSITION',
          message: err instanceof Error ? err.message : 'Cannot retry job in current state'
        });
      }
    })
  );

  router.get(
    '/history',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channelId = typeof req.query.channelId === 'string' ? req.query.channelId : undefined;
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
      const limit = Number.parseInt(String(req.query.limit ?? '50'), 10);
      const history = await repo.listMediaGenerationHistory(req.authUser!.id, {
        channelId,
        projectId,
        limit: Number.isFinite(limit) ? limit : 50
      });
      res.json({ history });
    })
  );

  return router;
}
