import crypto from 'node:crypto';
import {
  YOUTUBE_QUOTA_COSTS,
  YOUTUBE_UPLOAD_SCOPE,
  YoutubeMetadataSchema,
  type AutopilotPolicy,
  type ChannelRecord,
  type MediaAssetRecord,
  type RenderJobRecord,
  type UploadPreconditionCheck,
  type UploadPreconditionReport,
  type YoutubeMetadataInput,
  type YoutubeUploadJobRecord
} from '@autotube/shared';
import type { AppConfig } from '../config.js';
import { computeUploadApprovalSnapshotHash } from '../db/mappers.js';
import type { StorageRepository } from '../db/types.js';
import { decryptSecret, encryptSecret } from '../security/crypto.js';
import type { StructuredLogger } from '../security/logger.js';
import { safeRecordSecurityEvent } from '../security/shield.js';
import type { ArtifactStorageAdapter } from '../storage/artifactStorage.js';
import {
  getLocalPartsInTz,
  GoogleYouTubeService,
  OAuthServiceError,
  zonedDateTimeToUtcMs,
  type FetchLike
} from './googleYouTubeService.js';

export const YOUTUBE_THUMBNAIL_MAX_BYTES = 2 * 1024 * 1024;
const YOUTUBE_RESUMABLE_VIDEOS_URL =
  'https://youtube.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status';
const YOUTUBE_THUMBNAILS_SET_URL = 'https://youtube.googleapis.com/upload/youtube/v3/thumbnails/set';
const YOUTUBE_VIDEOS_LIST_URL = 'https://www.googleapis.com/youtube/v3/videos';

/** Converts YYYY-MM-DD + HH:mm in an IANA timezone to a validated future UTC ISO-8601 timestamp. */
export function convertScheduleToUtcIso(
  scheduledDate: string,
  scheduledTime: string,
  timeZone: string,
  nowMs = Date.now()
): string {
  const [yStr, mStr, dStr] = scheduledDate.split('-');
  const [hStr, minStr] = scheduledTime.split(':');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const hour = Number(hStr);
  const minute = Number(minStr);

  const probe = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    throw new OAuthServiceError(400, 'INVALID_SCHEDULE_DATE', 'Invalid calendar date or time for schedule');
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
  } catch {
    throw new OAuthServiceError(400, 'INVALID_TIMEZONE', `Unsupported IANA timezone: ${timeZone}`);
  }

  const finalUtcMs = zonedDateTimeToUtcMs(year, month, day, hour, minute, 0, timeZone);

  if (finalUtcMs <= nowMs + 60_000) {
    throw new OAuthServiceError(
      400,
      'PAST_SCHEDULE_DATE',
      'Scheduled publication timestamp must be at least 1 minute in the future'
    );
  }

  return new Date(finalUtcMs).toISOString();
}

export function evaluateAutopilotEligibility(params: {
  channel: ChannelRecord;
  policy: AutopilotPolicy;
  metadata: YoutubeMetadataInput;
  renderJob: RenderJobRecord;
  dailyCount: number;
  weeklyCount: number;
  now?: Date;
}): { allowed: boolean; reasons: string[] } {
  const { channel, policy, metadata, renderJob, dailyCount, weeklyCount } = params;
  const now = params.now ?? new Date();
  const reasons: string[] = [];

  if (channel.publishingMode !== 'autopilot') {
    reasons.push('Channel publishingMode is not set to autopilot');
  }
  if (!policy.enabled) {
    reasons.push('Autopilot policy is disabled');
  }
  if (!channel.automationActive) {
    reasons.push(`Channel automation is paused${channel.pausedReason ? `: ${channel.pausedReason}` : ''}`);
  }
  if (dailyCount >= policy.maxVideosPerDay) {
    reasons.push(`Autopilot daily upload limit reached (${dailyCount}/${policy.maxVideosPerDay})`);
  }
  if (weeklyCount >= policy.maxVideosPerWeek) {
    reasons.push(`Autopilot weekly upload limit reached (${weeklyCount}/${policy.maxVideosPerWeek})`);
  }
  if (renderJob.manifest.totalExpectedDurationSec > policy.approvalExceptions.maxAutoPublishDurationSec) {
    reasons.push(
      `Video duration (${renderJob.manifest.totalExpectedDurationSec}s) exceeds Autopilot maxAutoPublishDurationSec (${policy.approvalExceptions.maxAutoPublishDurationSec}s)`
    );
  }
  if (metadata.privacyStatus === 'public' && policy.approvalExceptions.requireManualForPublic) {
    reasons.push('Autopilot policy requires manual owner approval before publishing public visibility');
  }
  if (policy.allowedTopics.length === 0) {
    if (policy.approvalExceptions.requireManualForNewTopics) {
      reasons.push('Autopilot allowedTopics list is empty while requireManualForNewTopics is enabled');
    }
  } else {
    const titleLower = metadata.title.toLowerCase();
    const matched = policy.allowedTopics.some((t) => titleLower.includes(t.toLowerCase()));
    if (!matched && policy.approvalExceptions.requireManualForNewTopics) {
      reasons.push('Video title does not match configured Autopilot allowedTopics');
    }
  }

  if (policy.permittedWindows.length > 0) {
    const inWindow = policy.permittedWindows.some((w) => {
      const lp = getLocalPartsInTz(now, w.timezone);
      return w.daysOfWeek.includes(lp.dayOfWeek) && lp.hour >= w.startHourLocal && lp.hour < w.endHourLocal;
    });
    if (!inWindow) {
      reasons.push('Current time is outside Autopilot permitted publishing windows');
    }
  }

  return { allowed: reasons.length === 0, reasons };
}

export class YouTubeUploadProvider {
  private readonly config: AppConfig;
  private readonly repo: StorageRepository;
  private readonly logger: StructuredLogger;
  private readonly storage: ArtifactStorageAdapter;
  private readonly youtubeService: GoogleYouTubeService;
  private readonly fetchImpl: FetchLike;

  constructor(params: {
    config: AppConfig;
    repo: StorageRepository;
    logger: StructuredLogger;
    storage: ArtifactStorageAdapter;
    youtubeService: GoogleYouTubeService;
    fetchImpl?: FetchLike;
  }) {
    this.config = params.config;
    this.repo = params.repo;
    this.logger = params.logger;
    this.storage = params.storage;
    this.youtubeService = params.youtubeService;
    this.fetchImpl = params.fetchImpl ?? fetch;
  }

  async checkPreconditions(params: {
    userId: string;
    uploadJob: YoutubeUploadJobRecord;
    now?: Date;
  }): Promise<{ report: UploadPreconditionReport; mp4Buffer: Buffer | null; thumbnailBuffer: Buffer | null }> {
    const { userId, uploadJob } = params;
    const now = params.now ?? new Date();
    const checks: UploadPreconditionCheck[] = [];

    const [channel, renderJob, outputAsset, thumbAsset, quotaSummary, consentRecord] = await Promise.all([
      this.repo.getChannelById(userId, uploadJob.channelId),
      this.repo.getRenderJobById(userId, uploadJob.renderJobId),
      this.repo.getMediaAssetById(userId, uploadJob.outputAssetId),
      uploadJob.thumbnailAssetId
        ? this.repo.getMediaAssetById(userId, uploadJob.thumbnailAssetId)
        : Promise.resolve(null),
      this.youtubeService.getQuotaSummary(),
      this.repo.getUserConsentRecord(userId, uploadJob.channelId)
    ]);

    // 1. Render job READY
    checks.push({
      code: 'RENDER_READY',
      label: 'Render job in READY state',
      passed: Boolean(renderJob && renderJob.state === 'READY'),
      detail: renderJob ? `State=${renderJob.state}` : 'Render job not found'
    });

    // 2. Output file exists in storage
    let mp4Buffer: Buffer | null = null;
    if (outputAsset && outputAsset.validationStatus === 'valid' && outputAsset.status === 'ready') {
      try {
        mp4Buffer = await this.storage.readObject(outputAsset.objectKey);
      } catch {
        mp4Buffer = null;
      }
    }
    checks.push({
      code: 'OUTPUT_FILE_EXISTS',
      label: 'Approved MP4 output file exists in storage',
      passed: Boolean(mp4Buffer && mp4Buffer.byteLength > 0),
      detail: mp4Buffer ? `${mp4Buffer.byteLength} bytes loaded` : 'Output file missing or unreadable'
    });

    // 3. FFprobe QA passed
    checks.push({
      code: 'FFPROBE_QA_PASSED',
      label: 'FFprobe QA validation passed',
      passed: Boolean(renderJob?.ffprobeReport?.passed),
      detail: renderJob?.ffprobeReport?.passed ? 'Passed all FFprobe checks' : 'Missing or failing FFprobe report'
    });

    // 4. SHA-256 checksum matches
    const actualSha = mp4Buffer ? crypto.createHash('sha256').update(mp4Buffer).digest('hex') : null;
    const checksumMatches = Boolean(
      actualSha &&
        outputAsset &&
        renderJob?.outputChecksumSha256 &&
        actualSha === outputAsset.checksumSha256 &&
        actualSha === renderJob.outputChecksumSha256
    );
    checks.push({
      code: 'CHECKSUM_VERIFIED',
      label: 'MP4 SHA-256 checksum matches render QA evidence',
      passed: checksumMatches,
      detail: checksumMatches ? actualSha!.slice(0, 16) + '...' : 'Checksum mismatch or missing'
    });

    // 5. Video ownership & V1 personal single-owner verified
    const ownershipOk = Boolean(
      channel &&
        renderJob &&
        outputAsset &&
        uploadJob.userId === userId &&
        channel.userId === userId &&
        renderJob.userId === userId &&
        outputAsset.userId === userId
    );
    checks.push({
      code: 'OWNERSHIP_VERIFIED',
      label: 'Single-owner matches channel, render job, and asset',
      passed: ownershipOk,
      detail: ownershipOk ? `Owner ${userId}` : 'Ownership verification failed'
    });

    // 6. Metadata, explicit visibility & scheduled publication rules
    const metaParse = YoutubeMetadataSchema.safeParse(uploadJob.metadata);
    const hasExplicitVisibility =
      uploadJob.metadata.privacyStatus === 'private' ||
      uploadJob.metadata.privacyStatus === 'unlisted' ||
      uploadJob.metadata.privacyStatus === 'public';
    const previouslyPublished =
      uploadJob.state === 'PUBLISHED' || uploadJob.verificationEvidence?.privacyStatus === 'public';
    const futureScheduleOk =
      !uploadJob.metadata.publishAt ||
      (!previouslyPublished &&
        uploadJob.metadata.privacyStatus === 'private' &&
        Date.parse(uploadJob.metadata.publishAt) > now.getTime() + 30_000);
    let thumbnailBuffer: Buffer | null = null;
    let thumbOk = true;
    let thumbDetail = 'No custom thumbnail selected';
    if (uploadJob.thumbnailAssetId) {
      if (
        !thumbAsset ||
        thumbAsset.userId !== userId ||
        thumbAsset.validationStatus !== 'valid' ||
        thumbAsset.sizeBytes > YOUTUBE_THUMBNAIL_MAX_BYTES ||
        !['image/png', 'image/jpeg'].includes(thumbAsset.mimeType)
      ) {
        thumbOk = false;
        thumbDetail = 'Thumbnail must be validated PNG/JPEG <= 2 MB';
      } else {
        try {
          thumbnailBuffer = await this.storage.readObject(thumbAsset.objectKey);
          const thumbSha = crypto.createHash('sha256').update(thumbnailBuffer).digest('hex');
          thumbOk = thumbSha === thumbAsset.checksumSha256;
          thumbDetail = thumbOk ? `${thumbAsset.mimeType} (${thumbnailBuffer.byteLength} B)` : 'Thumbnail checksum mismatch';
        } catch {
          thumbOk = false;
          thumbDetail = 'Thumbnail file unreadable in storage';
        }
      }
    }
    checks.push({
      code: 'METADATA_VALID',
      label: 'Metadata, explicit privacyStatus & optional thumbnail conform to YouTube API v3 rules',
      passed: metaParse.success && hasExplicitVisibility && futureScheduleOk && thumbOk,
      detail: !metaParse.success
        ? metaParse.error.issues.map((i) => i.message).join('; ')
        : !hasExplicitVisibility
        ? 'Explicit privacyStatus (private, unlisted, or public) is required'
        : previouslyPublished && uploadJob.metadata.publishAt
        ? 'Scheduled publishAt cannot be set on a previously published video'
        : !futureScheduleOk
        ? 'publishAt requires privacyStatus=private and a valid future timestamp'
        : thumbDetail
    });

    // 7. Channel identity matches authorized YouTube channel
    const channelMatch = Boolean(
      channel &&
        channel.connectionStatus === 'CONNECTED' &&
        channel.profileSource === 'verified_youtube' &&
        channel.channelId &&
        (!uploadJob.verifiedYoutubeChannelId || uploadJob.verifiedYoutubeChannelId === channel.channelId)
    );
    checks.push({
      code: 'CHANNEL_IDENTITY_MATCH',
      label: 'Authorized YouTube channel identity verified',
      passed: channelMatch,
      detail: channelMatch
        ? `Channel ${channel!.channelId} (${channel!.connectionStatus})`
        : `Channel ${channel?.channelId ?? 'unlinked'} status=${channel?.connectionStatus ?? 'missing'}`
    });

    // 8. Required OAuth scope granted
    const scopeOk = Boolean(
      channel &&
        channel.refreshTokenStatus === 'valid' &&
        channel.grantedScopes.includes(YOUTUBE_UPLOAD_SCOPE)
    );
    checks.push({
      code: 'UPLOAD_SCOPE_GRANTED',
      label: `Google OAuth scope ${YOUTUBE_UPLOAD_SCOPE} granted`,
      passed: scopeOk,
      detail: scopeOk ? 'Upload scope & valid refresh token active' : 'REQUIRES_AUTHORIZATION: Missing youtube.upload scope or valid token'
    });

    // 9. Persistent owner consent recorded (YouTube ToS, Google Privacy, data scope)
    const consentOk = Boolean(
      consentRecord &&
        !consentRecord.revokedAt &&
        consentRecord.youtubeTosAccepted &&
        consentRecord.googlePrivacyAccepted &&
        consentRecord.appPrivacyAccepted &&
        consentRecord.dataScopeAcknowledged &&
        consentRecord.singleOwnerPersonalAppAcknowledged
    );
    checks.push({
      code: 'OWNER_CONSENT_RECORDED',
      label: 'Persistent YouTube Terms & Privacy consent recorded',
      passed: consentOk,
      detail: consentOk
        ? `Consent policy ${consentRecord!.policyVersion} recorded at ${consentRecord!.consentedAt}`
        : 'CONSENT_REQUIRED: Owner must accept YouTube Terms of Service, Google Privacy Policy, and data disclosures'
    });

    // 10. Publishing permission, exact approval snapshot & live-publishing policy
    let modeOk = false;
    let modeDetail = '';
    if (channel && renderJob) {
      if (uploadJob.publishingMode === 'approval') {
        const expectedSnapshot = computeUploadApprovalSnapshotHash({
          channelId: uploadJob.channelId,
          verifiedYoutubeChannelId: uploadJob.verifiedYoutubeChannelId,
          renderJobId: uploadJob.renderJobId,
          outputAssetId: uploadJob.outputAssetId,
          thumbnailAssetId: uploadJob.thumbnailAssetId,
          metadata: uploadJob.metadata
        });
        const snapshotMatches =
          Boolean(uploadJob.approvalSnapshotHash) && uploadJob.approvalSnapshotHash === expectedSnapshot;
        modeOk = Boolean(uploadJob.approvedByUserId === userId && uploadJob.approvedAt && snapshotMatches);
        modeDetail = modeOk
          ? `Approved exact snapshot by owner at ${uploadJob.approvedAt}`
          : uploadJob.approvedAt && !snapshotMatches
          ? 'APPROVAL_INVALIDATED: Metadata or target changed after approval; re-approval required'
          : 'Waiting for explicit owner approval';
      } else {
        const policy = await this.repo.getAutopilotPolicy(userId, channel.id);
        const dayAgo = new Date(now.getTime() - 24 * 3600_000).toISOString();
        const weekAgo = new Date(now.getTime() - 7 * 24 * 3600_000).toISOString();
        const [dailyCount, weeklyCount] = await Promise.all([
          this.repo.countChannelUploadsSince(channel.id, dayAgo),
          this.repo.countChannelUploadsSince(channel.id, weekAgo)
        ]);
        if (!policy) {
          modeOk = false;
          modeDetail = 'Autopilot policy not found';
        } else {
          const evalRes = evaluateAutopilotEligibility({
            channel,
            policy,
            metadata: uploadJob.metadata,
            renderJob,
            dailyCount,
            weeklyCount,
            now
          });
          modeOk = evalRes.allowed;
          modeDetail = evalRes.allowed ? 'Autopilot policy checks passed' : evalRes.reasons.join('; ');
        }
      }
    }
    const devPublicBlocked =
      this.config.nodeEnv === 'development' &&
      uploadJob.metadata.privacyStatus === 'public' &&
      !uploadJob.metadata.publishAt;
    const liveAllowed = this.config.youtubeLivePublishingEnabled && !devPublicBlocked;
    checks.push({
      code: 'PUBLISHING_AUTHORIZED',
      label: 'Publishing mode authorization, snapshot digest & live gate active',
      passed: modeOk && liveAllowed,
      detail: !this.config.youtubeLivePublishingEnabled
        ? 'YOUTUBE_LIVE_PUBLISHING_ENABLED is false (REQUIRES_AUTHORIZATION)'
        : devPublicBlocked
        ? 'Public immediate publishing is disabled in NODE_ENV=development'
        : modeDetail
    });

    // 11. Quota & policy clear
    const generalNeeded =
      YOUTUBE_QUOTA_COSTS.videosList + (uploadJob.thumbnailAssetId ? YOUTUBE_QUOTA_COSTS.thumbnailsSet : 0);
    const quotaOk =
      !uploadJob.paused &&
      !quotaSummary.quotaExhausted &&
      quotaSummary.generalDailyUnitsUsed + generalNeeded <= quotaSummary.generalDailyUnitsLimit &&
      quotaSummary.uploadCallsToday + YOUTUBE_QUOTA_COSTS.videosInsertBucketCost <=
        quotaSummary.uploadDailyBucketLimit;
    checks.push({
      code: 'QUOTA_AND_POLICY_CLEAR',
      label: 'YouTube API quota & job pause guardrails clear',
      passed: quotaOk,
      detail: uploadJob.paused
        ? 'Upload job is paused'
        : quotaOk
        ? `General ${quotaSummary.generalDailyUnitsUsed}/${quotaSummary.generalDailyUnitsLimit}, Uploads ${quotaSummary.uploadCallsToday}/${quotaSummary.uploadDailyBucketLimit}`
        : 'YouTube API daily quota limit reached'
    });

    const blockingReasons = checks.filter((c) => !c.passed).map((c) => `${c.code}: ${c.detail}`);
    return {
      report: { eligible: blockingReasons.length === 0, checks, blockingReasons },
      mp4Buffer,
      thumbnailBuffer
    };
  }

  private async handleAutopilotFailure(userId: string, uploadJob: YoutubeUploadJobRecord, reason: string): Promise<void> {
    const quotaOrAuthPause =
      reason.includes('QUOTA') || reason.includes('REAUTHORIZATION_REQUIRED') || reason.includes('invalid_grant');
    if (quotaOrAuthPause) {
      await this.youtubeService.pauseChannelAutopilotSafely(
        userId,
        uploadJob.channelId,
        `Publishing paused: ${reason}`
      );
    }
    if (uploadJob.publishingMode !== 'autopilot') return;
    const policy = await this.repo.getAutopilotPolicy(userId, uploadJob.channelId);
    const quotaSummary = await this.youtubeService.getQuotaSummary().catch(() => null);
    const repeatedFailures = (quotaSummary?.failedUploadAttemptsToday ?? 0) >= 2;
    if (
      (policy && (policy.failureBehavior === 'pause_autopilot' || policy.failureBehavior === 'retry_then_pause')) ||
      repeatedFailures ||
      quotaOrAuthPause
    ) {
      await this.youtubeService.pauseChannelAutopilotSafely(
        userId,
        uploadJob.channelId,
        `Autopilot paused after upload failure: ${reason}`
      );
      await safeRecordSecurityEvent(this.repo, this.logger, {
        eventType: quotaOrAuthPause ? 'AUTOPILOT_PAUSED_ON_QUOTA_OR_AUTH' : 'AUTOPILOT_PAUSED_ON_FAILURE',
        severity: 'medium',
        source: 'youtube_upload_provider',
        ipAddress: null,
        details: { channelId: uploadJob.channelId, uploadJobId: uploadJob.id, repeatedFailures, reason }
      });
    }
  }

  async executeResumableUpload(params: {
    userId: string;
    jobId: string;
    workerId: string;
    interruptAfterChunks?: number;
    approvalToken?: string;
  }): Promise<{ job: YoutubeUploadJobRecord; preconditionReport: UploadPreconditionReport }> {
    const initial = await this.repo.getYoutubeUploadJobById(params.userId, params.jobId);
    if (!initial) {
      throw new OAuthServiceError(404, 'NOT_FOUND', 'YouTube upload job not found');
    }

    const { report, mp4Buffer, thumbnailBuffer } = await this.checkPreconditions({
      userId: params.userId,
      uploadJob: initial
    });

    if (!report.eligible || !mp4Buffer) {
      const needsApprovalOnly =
        report.blockingReasons.length === 1 &&
        (report.blockingReasons[0]!.includes('approval') || report.blockingReasons[0]!.includes('APPROVAL_INVALIDATED'));
      const targetState = needsApprovalOnly ? 'WAITING_FOR_APPROVAL' : 'BLOCKED';
      const updated = await this.repo.transitionYoutubeUploadJob(initial.id, targetState, {
        actor: params.workerId,
        note: report.blockingReasons.join(' | '),
        errorCode: needsApprovalOnly ? 'APPROVAL_REQUIRED' : 'PRECONDITION_FAILED',
        errorMessage: report.blockingReasons.join('; '),
        workerId: null,
        leaseExpiresAt: null,
        verificationEvidence: { preconditionReport: report }
      });
      if (targetState === 'BLOCKED') {
        await this.handleAutopilotFailure(params.userId, initial, report.blockingReasons[0] ?? 'Precondition failed');
      }
      return { job: updated ?? initial, preconditionReport: report };
    }

    if (initial.publishingMode === 'approval') {
      const tokenCheck = await this.repo.verifyAndConsumeYoutubeUploadApprovalToken(params.userId, initial.id, {
        approvalToken: params.approvalToken,
        consume: true
      });
      if (tokenCheck.status === 'invalid_token' || tokenCheck.status === 'replayed') {
        await safeRecordSecurityEvent(this.repo, this.logger, {
          eventType: tokenCheck.status === 'replayed' ? 'APPROVAL_TOKEN_REPLAY_BLOCKED' : 'INVALID_APPROVAL_TOKEN',
          severity: 'high',
          source: 'youtube_upload_provider',
          ipAddress: null,
          details: { uploadJobId: initial.id, status: tokenCheck.status }
        });
        throw new OAuthServiceError(
          403,
          tokenCheck.status === 'replayed' ? 'APPROVAL_TOKEN_REPLAYED' : 'INVALID_APPROVAL_TOKEN',
          tokenCheck.status === 'replayed'
            ? 'Approval token has already been consumed and cannot be replayed'
            : 'Provided upload approval token is invalid'
        );
      }
      if (tokenCheck.status === 'missing') {
        const waiting = await this.repo.transitionYoutubeUploadJob(initial.id, 'WAITING_FOR_APPROVAL', {
          actor: params.workerId,
          note: 'Approval token missing; fresh owner approval required',
          errorCode: 'APPROVAL_REQUIRED',
          errorMessage: 'Fresh owner approval is required before uploading',
          workerId: null,
          leaseExpiresAt: null
        });
        return { job: waiting ?? initial, preconditionReport: report };
      }
    }

    let current = initial;
    if (current.state === 'QUEUED' || current.state === 'UPLOAD_INTERRUPTED') {
      current = (await this.repo.transitionYoutubeUploadJob(current.id, current.hasResumableSession ? 'UPLOAD_RESUMING' : 'VALIDATING', {
        actor: params.workerId,
        note: 'Starting upload precondition and OAuth verification',
        totalBytes: mp4Buffer.byteLength
      }))!;
    }
    if (current.state === 'VALIDATING') {
      current = (await this.repo.transitionYoutubeUploadJob(current.id, 'AUTHORIZING', {
        actor: params.workerId,
        note: 'Acquiring server-side OAuth access token'
      }))!;
    }

    let accessToken: string;
    let verifiedYoutubeChannelId: string;
    try {
      const auth = await this.youtubeService.getAuthorizedAccessToken(
        params.userId,
        current.channelId,
        YOUTUBE_UPLOAD_SCOPE
      );
      accessToken = auth.accessToken;
      verifiedYoutubeChannelId = auth.youtubeChannelId;
      if (current.verifiedYoutubeChannelId && current.verifiedYoutubeChannelId !== verifiedYoutubeChannelId) {
        throw new OAuthServiceError(409, 'CHANNEL_MISMATCH', 'Verified YouTube channel does not match upload job target');
      }
    } catch (err) {
      const code = err instanceof OAuthServiceError ? err.code : 'REQUIRES_AUTHORIZATION';
      const msg = err instanceof Error ? err.message : 'OAuth authorization failed';
      const blocked = (await this.repo.transitionYoutubeUploadJob(current.id, 'BLOCKED', {
        actor: params.workerId,
        note: msg,
        errorCode: code,
        errorMessage: msg,
        workerId: null,
        leaseExpiresAt: null
      }))!;
      await this.handleAutopilotFailure(params.userId, blocked, msg);
      return { job: blocked, preconditionReport: report };
    }

    const totalBytes = mp4Buffer.byteLength;
    const chunkSize = Math.max(262_144, current.chunkSizeBytes || 1_048_576);
    const attempt = await this.repo.recordYoutubeUploadAttempt({
      uploadJobId: current.id,
      attemptNumber: current.retryCount + 1,
      workerId: params.workerId,
      totalBytes
    });

    let sessionUrl: string | null = null;
    let bytesOffset = 0;

    try {
      const encryptedSession = await this.repo.getYoutubeUploadJobEncryptedSession(current.id);
      if (encryptedSession) {
        sessionUrl = decryptSecret(encryptedSession, this.config.tokenEncryptionKey);
        const probeRes = await this.fetchImpl(sessionUrl, {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Length': '0',
            'Content-Range': `bytes */${totalBytes}`
          }
        });
        if (probeRes.status === 308) {
          const rangeHeader = probeRes.headers.get('range');
          if (rangeHeader) {
            const match = /bytes=0-(\d+)/.exec(rangeHeader);
            if (match?.[1]) {
              bytesOffset = Math.min(totalBytes, Number.parseInt(match[1], 10) + 1);
            }
          }
        } else if (probeRes.ok) {
          const doneBody = (await probeRes.json().catch(() => ({}))) as { id?: string };
          if (doneBody.id) {
            bytesOffset = totalBytes;
            return await this.finalizeUploadedVideo({
              userId: params.userId,
              jobId: current.id,
              workerId: params.workerId,
              youtubeVideoId: doneBody.id,
              totalBytes,
              attemptId: attempt.id,
              accessToken,
              thumbnailBuffer,
              thumbnailAssetId: current.thumbnailAssetId,
              report
            });
          }
        } else if (probeRes.status === 404 || probeRes.status === 410) {
          // Session expired on YouTube; reset safely and allocate a new resumable session
          sessionUrl = null;
          bytesOffset = 0;
        }
      }

      if (!sessionUrl) {
        if (current.state !== 'UPLOAD_INITIALIZING') {
          current = (await this.repo.transitionYoutubeUploadJob(current.id, 'UPLOAD_INITIALIZING', {
            actor: params.workerId,
            note: 'Initializing YouTube resumable upload session (videos.insert)'
          }))!;
        }

        await this.youtubeService.assertQuotaAvailable(0, YOUTUBE_QUOTA_COSTS.videosInsertBucketCost);
        const initBody = {
          snippet: {
            title: current.metadata.title,
            description: current.metadata.description,
            tags: current.metadata.tags,
            categoryId: current.metadata.categoryId,
            defaultLanguage: current.metadata.defaultLanguage
          },
          status: {
            privacyStatus: current.metadata.publishAt ? 'private' : current.metadata.privacyStatus,
            ...(current.metadata.publishAt ? { publishAt: current.metadata.publishAt } : {}),
            selfDeclaredMadeForKids: current.metadata.madeForKids
          }
        };

        const initRes = await this.fetchImpl(YOUTUBE_RESUMABLE_VIDEOS_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Length': String(totalBytes),
            'X-Upload-Content-Type': 'video/mp4'
          },
          body: JSON.stringify(initBody)
        });

        await this.repo.recordApiQuotaUsage({
          provider: 'youtube_videos_insert_bucket',
          operation: 'videos.insert.resumable_init',
          units: YOUTUBE_QUOTA_COSTS.videosInsertBucketCost,
          channelProfileId: current.channelId,
          httpStatus: initRes.status
        });

        if (!initRes.ok) {
          const errText = await initRes.text().catch(() => '');
          await this.repo.finishYoutubeUploadAttempt(attempt.id, {
            bytesTransferred: 0,
            httpStatus: initRes.status,
            status: 'failed',
            errorCode: initRes.status === 403 ? 'YOUTUBE_PERMISSION_OR_QUOTA' : 'UPLOAD_INIT_FAILED',
            errorMessage: `videos.insert init failed (${initRes.status}): ${errText.slice(0, 200)}`
          });
          const failedState = initRes.status === 401 || initRes.status === 403 ? 'BLOCKED' : 'FAILED';
          const updated = (await this.repo.transitionYoutubeUploadJob(current.id, failedState, {
            actor: params.workerId,
            note: `videos.insert initialization failed (${initRes.status})`,
            errorCode: initRes.status === 403 ? 'YOUTUBE_PERMISSION_OR_QUOTA' : 'UPLOAD_INIT_FAILED',
            errorMessage: `YouTube upload initialization failed (${initRes.status})`,
            incrementRetry: true,
            workerId: null,
            leaseExpiresAt: null
          }))!;
          await this.handleAutopilotFailure(params.userId, updated, updated.errorMessage ?? 'init failed');
          return { job: updated, preconditionReport: report };
        }

        const locationHeader = initRes.headers.get('location');
        if (!locationHeader) {
          throw new OAuthServiceError(502, 'MISSING_RESUMABLE_SESSION', 'YouTube omitted resumable Location header');
        }
        sessionUrl = locationHeader;
        const encryptedSessionUri = encryptSecret(sessionUrl, this.config.tokenEncryptionKey);
        current = (await this.repo.transitionYoutubeUploadJob(current.id, 'UPLOADING', {
          actor: params.workerId,
          note: 'Resumable upload session stored securely; streaming MP4 chunks',
          resumableSessionEncrypted: encryptedSessionUri,
          bytesUploaded: 0,
          totalBytes
        }))!;
      } else {
        current = (await this.repo.transitionYoutubeUploadJob(current.id, 'UPLOADING', {
          actor: params.workerId,
          note: `Resuming upload from byte ${bytesOffset}/${totalBytes}`,
          bytesUploaded: bytesOffset,
          totalBytes
        }))!;
      }

      let chunksSentThisAttempt = 0;
      let youtubeVideoId: string | null = current.youtubeVideoId;

      while (bytesOffset < totalBytes && !youtubeVideoId) {
        if (
          params.interruptAfterChunks !== undefined &&
          chunksSentThisAttempt >= params.interruptAfterChunks
        ) {
          await this.repo.finishYoutubeUploadAttempt(attempt.id, {
            bytesTransferred: bytesOffset,
            httpStatus: 308,
            status: 'interrupted',
            errorCode: 'UPLOAD_INTERRUPTED',
            errorMessage: `Upload paused/interrupted at ${bytesOffset}/${totalBytes} bytes`
          });
          const interrupted = (await this.repo.transitionYoutubeUploadJob(current.id, 'UPLOAD_INTERRUPTED', {
            actor: params.workerId,
            note: `Interrupted cleanly at ${bytesOffset}/${totalBytes} bytes (resumable)`,
            bytesUploaded: bytesOffset,
            errorCode: 'UPLOAD_INTERRUPTED',
            errorMessage: `Transfer interrupted at ${bytesOffset}/${totalBytes} bytes; ready to resume`,
            workerId: null,
            leaseExpiresAt: null
          }))!;
          return { job: interrupted, preconditionReport: report };
        }

        const end = Math.min(bytesOffset + chunkSize, totalBytes) - 1;
        const slice = mp4Buffer.subarray(bytesOffset, end + 1);
        const putRes = await this.fetchImpl(sessionUrl, {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Length': String(slice.byteLength),
            'Content-Range': `bytes ${bytesOffset}-${end}/${totalBytes}`,
            'Content-Type': 'video/mp4'
          },
          body: new Uint8Array(slice)
        });

        chunksSentThisAttempt++;

        if (putRes.status === 308) {
          const rangeHeader = putRes.headers.get('range');
          if (rangeHeader) {
            const match = /bytes=0-(\d+)/.exec(rangeHeader);
            bytesOffset = match?.[1] ? Number.parseInt(match[1], 10) + 1 : end + 1;
          } else {
            bytesOffset = end + 1;
          }
          current = (await this.repo.transitionYoutubeUploadJob(current.id, 'UPLOADING', {
            actor: params.workerId,
            note: `Uploaded ${bytesOffset}/${totalBytes} bytes`,
            bytesUploaded: bytesOffset
          }))!;
          continue;
        }

        if (putRes.ok) {
          const doneJson = (await putRes.json().catch(() => ({}))) as { id?: string };
          if (!doneJson.id) {
            throw new OAuthServiceError(502, 'MISSING_VIDEO_ID', 'YouTube completed upload without returning video ID');
          }
          youtubeVideoId = doneJson.id;
          bytesOffset = totalBytes;
          break;
        }

        // Handle transient 5xx / 429 vs fatal 4xx
        const transient = putRes.status === 429 || putRes.status >= 500;
        await this.repo.finishYoutubeUploadAttempt(attempt.id, {
          bytesTransferred: bytesOffset,
          httpStatus: putRes.status,
          status: transient ? 'interrupted' : 'failed',
          errorCode: `YOUTUBE_HTTP_${putRes.status}`,
          errorMessage: `Chunk upload failed at ${bytesOffset}/${totalBytes} with HTTP ${putRes.status}`
        });
        const nextErrState = transient ? 'UPLOAD_INTERRUPTED' : 'FAILED';
        const interruptedOrFailed = (await this.repo.transitionYoutubeUploadJob(current.id, nextErrState, {
          actor: params.workerId,
          note: `Upload halted with HTTP ${putRes.status} at ${bytesOffset}/${totalBytes}`,
          bytesUploaded: bytesOffset,
          errorCode: `YOUTUBE_HTTP_${putRes.status}`,
          errorMessage: `Chunk PUT failed with HTTP ${putRes.status}`,
          incrementRetry: true,
          workerId: null,
          leaseExpiresAt: null
        }))!;
        if (nextErrState === 'FAILED') {
          await this.handleAutopilotFailure(params.userId, interruptedOrFailed, interruptedOrFailed.errorMessage ?? 'upload failed');
        }
        return { job: interruptedOrFailed, preconditionReport: report };
      }

      if (!youtubeVideoId) {
        throw new OAuthServiceError(502, 'MISSING_VIDEO_ID', 'Upload completed without a verified YouTube video ID');
      }

      return await this.finalizeUploadedVideo({
        userId: params.userId,
        jobId: current.id,
        workerId: params.workerId,
        youtubeVideoId,
        totalBytes,
        attemptId: attempt.id,
        accessToken,
        thumbnailBuffer,
        thumbnailAssetId: current.thumbnailAssetId,
        report
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected upload error';
      const isQuotaOrAuthBlock =
        err instanceof OAuthServiceError &&
        (err.code.includes('QUOTA') || err.code === 'REAUTHORIZATION_REQUIRED' || err.code === 'MISSING_UPLOAD_SCOPE');
      await this.repo.finishYoutubeUploadAttempt(attempt.id, {
        bytesTransferred: bytesOffset,
        httpStatus: err instanceof OAuthServiceError ? err.statusCode : null,
        status: isQuotaOrAuthBlock ? 'failed' : 'interrupted',
        errorCode: err instanceof OAuthServiceError ? err.code : 'UPLOAD_NETWORK_ERROR',
        errorMessage: msg
      });
      const nextErrState = isQuotaOrAuthBlock ? 'BLOCKED' : 'UPLOAD_INTERRUPTED';
      const transitioned = (await this.repo.transitionYoutubeUploadJob(current.id, nextErrState, {
        actor: params.workerId,
        note: isQuotaOrAuthBlock ? msg : `Network error during transfer; resumable state preserved`,
        bytesUploaded: bytesOffset,
        errorCode: err instanceof OAuthServiceError ? err.code : 'UPLOAD_NETWORK_ERROR',
        errorMessage: msg,
        incrementRetry: true,
        workerId: null,
        leaseExpiresAt: null
      }))!;
      if (isQuotaOrAuthBlock) {
        await this.handleAutopilotFailure(params.userId, transitioned, msg);
      }
      return { job: transitioned, preconditionReport: report };
    }
  }

  private async finalizeUploadedVideo(params: {
    userId: string;
    jobId: string;
    workerId: string;
    youtubeVideoId: string;
    totalBytes: number;
    attemptId: string;
    accessToken: string;
    thumbnailBuffer: Buffer | null;
    thumbnailAssetId: string | null;
    report: UploadPreconditionReport;
  }): Promise<{ job: YoutubeUploadJobRecord; preconditionReport: UploadPreconditionReport }> {
    await this.repo.finishYoutubeUploadAttempt(params.attemptId, {
      bytesTransferred: params.totalBytes,
      httpStatus: 200,
      status: 'completed'
    });

    // Store YouTube video ID immediately and clear encrypted resumable URI
    let current = (await this.repo.transitionYoutubeUploadJob(params.jobId, 'UPLOAD_VERIFICATION', {
      actor: params.workerId,
      note: `Video created on YouTube (${params.youtubeVideoId}); running post-upload verification`,
      youtubeVideoId: params.youtubeVideoId,
      resumableSessionEncrypted: null,
      bytesUploaded: params.totalBytes
    }))!;

    let thumbnailUploaded = false;
    let thumbnailWarning: string | null = null;
    if (params.thumbnailBuffer && params.thumbnailAssetId) {
      try {
        await this.youtubeService.assertQuotaAvailable(YOUTUBE_QUOTA_COSTS.thumbnailsSet, 0);
        const thumbRes = await this.fetchImpl(
          `${YOUTUBE_THUMBNAILS_SET_URL}?videoId=${encodeURIComponent(params.youtubeVideoId)}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${params.accessToken}`,
              'Content-Type': 'image/png'
            },
            body: new Uint8Array(params.thumbnailBuffer)
          }
        );
        await this.repo.recordApiQuotaUsage({
          provider: 'youtube_data_api_v3',
          operation: 'thumbnails.set',
          units: YOUTUBE_QUOTA_COSTS.thumbnailsSet,
          channelProfileId: current.channelId,
          httpStatus: thumbRes.status
        });
        thumbnailUploaded = thumbRes.ok;
        if (!thumbRes.ok) thumbnailWarning = `thumbnails.set HTTP ${thumbRes.status}`;
      } catch (err) {
        thumbnailWarning = err instanceof Error ? err.message : 'Thumbnail upload skipped';
      }
    }

    const playlistWarning = current.metadata.playlistId
      ? 'PLAYLIST_SCOPE_NOT_GRANTED: youtube.upload scope authorizes video/thumbnail upload only; playlist assignment requires explicit playlist scope.'
      : null;

    const verified = await this.verifyVideoPublication({
      userId: params.userId,
      jobId: current.id,
      actor: params.workerId,
      extraEvidence: {
        thumbnailUploaded,
        thumbnailWarning,
        playlistWarning,
        preconditionReport: params.report
      }
    });
    return { job: verified, preconditionReport: params.report };
  }

  /**
   * Queries official YouTube Data API v3 `videos.list?part=status,processingDetails`
   * to confirm actual upload/schedule/publication status instead of assuming HTTP 200 means published.
   */
  async verifyVideoPublication(params: {
    userId: string;
    jobId: string;
    actor: string;
    extraEvidence?: Record<string, unknown>;
  }): Promise<YoutubeUploadJobRecord> {
    const job = await this.repo.getYoutubeUploadJobById(params.userId, params.jobId);
    if (!job || !job.youtubeVideoId) {
      throw new OAuthServiceError(404, 'VIDEO_ID_MISSING', 'Cannot verify publication without a YouTube video ID');
    }

    const { accessToken } = await this.youtubeService.getAuthorizedAccessToken(
      params.userId,
      job.channelId,
      YOUTUBE_UPLOAD_SCOPE
    );
    await this.youtubeService.assertQuotaAvailable(YOUTUBE_QUOTA_COSTS.videosList, 0);

    const res = await this.fetchImpl(
      `${YOUTUBE_VIDEOS_LIST_URL}?part=status,processingDetails&id=${encodeURIComponent(job.youtubeVideoId)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` }
      }
    );
    await this.repo.recordApiQuotaUsage({
      provider: 'youtube_data_api_v3',
      operation: 'videos.list',
      units: YOUTUBE_QUOTA_COSTS.videosList,
      channelProfileId: job.channelId,
      httpStatus: res.status
    });

    if (!res.ok) {
      throw new OAuthServiceError(502, 'YOUTUBE_VERIFY_FAILED', `videos.list verification failed (${res.status})`);
    }

    const body = (await res.json()) as {
      items?: Array<{
        id?: string;
        status?: {
          uploadStatus?: string;
          privacyStatus?: string;
          publishAt?: string;
          rejectionReason?: string;
        };
        processingDetails?: {
          processingStatus?: string;
        };
      }>;
    };
    const item = body.items?.[0];
    if (!item) {
      throw new OAuthServiceError(404, 'YOUTUBE_VIDEO_NOT_FOUND', 'Uploaded video ID not returned by videos.list');
    }

    const uploadStatus = item.status?.uploadStatus ?? 'uploaded';
    const privacyStatus = item.status?.privacyStatus ?? 'private';
    const publishAt = item.status?.publishAt ?? job.scheduledPublishAt ?? null;
    const processingStatus = item.processingDetails?.processingStatus ?? 'processing';

    const evidence = {
      ...(job.verificationEvidence ?? {}),
      ...(params.extraEvidence ?? {}),
      verifiedAt: new Date().toISOString(),
      youtubeVideoId: job.youtubeVideoId,
      uploadStatus,
      privacyStatus,
      publishAt,
      processingStatus,
      rejectionReason: item.status?.rejectionReason ?? null
    };

    let targetState: YoutubeUploadJobRecord['state'];
    let schedState: 'scheduled_on_youtube' | 'published' | 'pending_upload' | 'failed';
    if (uploadStatus === 'rejected' || uploadStatus === 'failed') {
      targetState = 'FAILED';
      schedState = 'failed';
    } else if (privacyStatus === 'public') {
      targetState = 'PUBLISHED';
      schedState = 'published';
    } else if (privacyStatus === 'private' && publishAt) {
      targetState = 'SCHEDULED';
      schedState = 'scheduled_on_youtube';
    } else {
      // Never assume a private/unlisted upload has automatically become scheduled or public
      targetState = 'UPLOADED_PRIVATE';
      schedState = 'pending_upload';
    }

    const updated = (await this.repo.transitionYoutubeUploadJob(job.id, targetState, {
      actor: params.actor,
      note: `YouTube verification: uploadStatus=${uploadStatus}, privacyStatus=${privacyStatus}, publishAt=${publishAt ?? 'none'}`,
      verificationEvidence: evidence,
      isLiveYoutubeVerified: targetState === 'UPLOADED_PRIVATE' || targetState === 'SCHEDULED' || targetState === 'PUBLISHED',
      workerId: null,
      leaseExpiresAt: null,
      ...(targetState === 'FAILED'
        ? {
            errorCode: 'YOUTUBE_UPLOAD_REJECTED',
            errorMessage: item.status?.rejectionReason ?? `Upload status=${uploadStatus}`
          }
        : { errorCode: null, errorMessage: null })
    }))!;

    const existingSchedule = await this.repo.getYoutubePublicationScheduleByUploadJob(job.id);
    if (existingSchedule || publishAt) {
      const refIso = publishAt ?? new Date().toISOString();
      const lp = getLocalPartsInTz(new Date(refIso), job.timezone);
      const pad = (n: number) => String(n).padStart(2, '0');
      await this.repo.upsertYoutubePublicationSchedule({
        userId: params.userId,
        channelId: job.channelId,
        uploadJobId: job.id,
        verifiedYoutubeChannelId: job.verifiedYoutubeChannelId,
        youtubeVideoId: job.youtubeVideoId,
        scheduledDate: existingSchedule?.scheduledDate ?? `${lp.year}-${pad(lp.month)}-${pad(lp.day)}`,
        scheduledTime: existingSchedule?.scheduledTime ?? `${pad(lp.hour)}:${pad(lp.minute)}`,
        timezone: existingSchedule?.timezone ?? job.timezone,
        scheduledUtcAt: existingSchedule?.scheduledUtcAt ?? refIso,
        publicationState: schedState,
        lastCheckedAt: new Date().toISOString(),
        verificationNotes: `uploadStatus=${uploadStatus}, privacyStatus=${privacyStatus}`
      });
    }

    return updated;
  }
}
