import { Router } from 'express';
import {
  AUTOTUBE_POLICY_VERSION,
  ConsentAcceptanceInputSchema,
  DeleteOwnerDataInputSchema,
  GOOGLE_PRIVACY_POLICY_URL,
  YOUTUBE_READONLY_SCOPE,
  YOUTUBE_TERMS_OF_SERVICE_URL,
  YOUTUBE_UPLOAD_SCOPE
} from '@autotube/shared';
import type { StorageRepository } from '../db/types.js';
import type { GoogleYouTubeService } from '../integrations/googleYouTubeService.js';
import type { StructuredLogger } from '../security/logger.js';
import {
  requireOwnerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import type { ArtifactStorageAdapter } from '../storage/artifactStorage.js';
import { asyncRoute, parseBody } from './helpers.js';

export interface CreatePrivacyRouterOptions {
  repo: StorageRepository;
  logger: StructuredLogger;
  youtubeService: GoogleYouTubeService;
  storage: ArtifactStorageAdapter;
}

export function createPrivacyRouter({
  repo,
  logger,
  youtubeService,
  storage
}: CreatePrivacyRouterOptions): Router {
  const router = Router();
  const ownerAuth = requireOwnerAuth(repo, logger);

  // Publicly inspectable compliance disclosures (contains zero secrets or owner PII)
  router.get('/disclosures', (_req, res) => {
    res.json({
      policyVersion: AUTOTUBE_POLICY_VERSION,
      applicationModel: 'Personal single-owner V1 deployment (not a shared multi-tenant OAuth SaaS upload service)',
      externalLinks: {
        youtubeTermsOfService: YOUTUBE_TERMS_OF_SERVICE_URL,
        googlePrivacyPolicy: GOOGLE_PRIVACY_POLICY_URL
      },
      youtubeApiServicesNotice:
        'AutoTube AI uses YouTube API Services solely to verify channel ownership, upload owner-authorized videos/thumbnails, and verify upload/scheduling status.',
      dataAccessed: [
        'Verified YouTube Channel ID, channel title, custom handle, thumbnail URL, and subscriber count via channels.list (mine=true)',
        'Owner-authored upload metadata (title, description, tags, category, language, privacyStatus, optional publishAt)',
        'Post-upload video status and processing details via videos.list (part=status,processingDetails)'
      ],
      requestedOAuthScopes: [
        {
          scope: YOUTUBE_READONLY_SCOPE,
          purpose: 'Baseline read-only verification of connected YouTube channel identity (channels.list?mine=true).'
        },
        {
          scope: YOUTUBE_UPLOAD_SCOPE,
          purpose: 'Incremental permission requested only to execute owner-approved resumable videos.insert and thumbnails.set uploads.'
        }
      ],
      tokenProtection:
        'OAuth refresh tokens, access tokens, and resumable session URIs are encrypted at rest with AES-256-GCM on the Cloud API server and are never exposed to the Electron renderer, frontend bundles, AI skills, or logs.',
      storedData: [
        'Channel configuration profiles, Channel Brain persistent memory, scripts, storyboards, and local render assets',
        'Encrypted Google OAuth vault credentials (when authorized) and YouTube upload job/schedule state',
        'Redacted AutoTube Shield security audit logs (retained for integrity and incident forensics)'
      ],
      processingPurpose:
        'To execute the owner-configured video planning, FFmpeg rendering, approval workflow, scheduled publishing, and safety guardrails.',
      externalProvidersReceivingData: [
        'Google LLC / YouTube Data API v3 (OAuth tokens, authoritative channel query, owner-approved video & thumbnail uploads)',
        'Configured Cloud Database & Storage Adapters (Supabase/Neon PostgreSQL and private artifact storage such as Backblaze B2 when provisioned)',
        'GitHub Actions & Cloudflare Worker Cron (ephemeral rendering execution & lightweight schedule dispatch when provisioned; zero OAuth secrets sent to browser)'
      ],
      dataRetention:
        'Operational content, cached tokens, and upload history follow the owner-configured retention window (default 90 days) and can be inspected or selectively deleted at any time. Security audit logs remain preserved without secrets.',
      externalDeletionLimitation:
        'Deleting data or disconnecting inside AutoTube AI removes locally stored records and attempts remote OAuth token revocation via https://oauth2.googleapis.com/revoke, but does not automatically delete videos or data already hosted inside YouTube or Google LLC systems.'
    });
  });

  router.get(
    '/consent',
    ownerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channelId = typeof req.query.channelId === 'string' ? req.query.channelId : undefined;
      const consent = await repo.getUserConsentRecord(req.authUser!.id, channelId);
      res.json({
        consent,
        youtubeTermsOfServiceUrl: YOUTUBE_TERMS_OF_SERVICE_URL,
        googlePrivacyPolicyUrl: GOOGLE_PRIVACY_POLICY_URL,
        policyVersion: AUTOTUBE_POLICY_VERSION
      });
    })
  );

  router.put(
    '/consent',
    ownerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(ConsentAcceptanceInputSchema, req.body, res);
      if (!payload) return;

      if (payload.channelId) {
        const ch = await repo.getChannelById(req.authUser!.id, payload.channelId);
        if (!ch) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Channel profile not found' });
          return;
        }
      }

      const consent = await repo.upsertUserConsentRecord(req.authUser!.id, {
        ...payload,
        policyVersion: AUTOTUBE_POLICY_VERSION
      });

      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'OWNER_CONSENT_RECORDED',
        severity: 'info',
        source: 'privacy_api',
        ipAddress: req.ip ?? null,
        details: {
          channelId: consent.channelId,
          policyVersion: consent.policyVersion,
          requestedScopes: consent.requestedScopes,
          uploadPermissionGranted: consent.uploadPermissionGranted,
          publishingMode: consent.publishingMode,
          defaultVisibility: consent.defaultVisibility,
          retentionDays: consent.retentionDays
        }
      });

      res.json({ consent });
    })
  );

  router.get(
    '/inventory',
    ownerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const [inventory, channels, consent] = await Promise.all([
        repo.getPrivacyInventory(req.authUser!.id),
        repo.listChannelsByUser(req.authUser!.id),
        repo.getUserConsentRecord(req.authUser!.id)
      ]);
      res.json({
        inventory,
        channels: channels.map((c) => ({
          id: c.id,
          channelName: c.channelName,
          channelId: c.channelId,
          connectionStatus: c.connectionStatus,
          grantedScopes: c.grantedScopes,
          publishingMode: c.publishingMode,
          automationActive: c.automationActive
        })),
        consent
      });
    })
  );

  router.post(
    '/delete',
    ownerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(DeleteOwnerDataInputSchema, req.body, res);
      if (!payload) return;

      if (payload.channelId) {
        const ch = await repo.getChannelById(req.authUser!.id, payload.channelId);
        if (!ch) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Channel profile not found' });
          return;
        }
      }

      const remoteTokenRevocations: Array<{ channelId: string; remoteRevoked: boolean }> = [];
      if (payload.categories.includes('oauth_tokens') || payload.categories.includes('channel_profile')) {
        const targetChannels = payload.channelId
          ? [await repo.getChannelById(req.authUser!.id, payload.channelId)].filter(Boolean)
          : await repo.listChannelsByUser(req.authUser!.id);
        for (const ch of targetChannels) {
          if (!ch) continue;
          try {
            const disc = await youtubeService.disconnectChannel(req.authUser!.id, ch.id);
            remoteTokenRevocations.push({ channelId: ch.id, remoteRevoked: disc.remoteRevoked });
          } catch {
            remoteTokenRevocations.push({ channelId: ch.id, remoteRevoked: false });
          }
        }
      }

      const deletion = await repo.deleteOwnerData(req.authUser!.id, {
        categories: payload.categories,
        channelId: payload.channelId
      });

      let storageObjectsRemoved = 0;
      for (const key of deletion.deletedObjectKeys) {
        await storage.deleteObject(key).catch(() => {});
        storageObjectsRemoved++;
      }

      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'OWNER_DATA_DELETION_EXECUTED',
        severity: 'medium',
        source: 'privacy_api',
        ipAddress: req.ip ?? null,
        details: {
          categories: payload.categories,
          channelId: payload.channelId ?? null,
          reason: payload.reason ?? 'Owner initiated data deletion',
          counts: deletion.counts,
          storageObjectsRemoved,
          preservedAuditEventsCount: deletion.preservedAuditEventsCount
        }
      });

      res.json({
        deletedCategories: payload.categories,
        counts: { ...deletion.counts, storageObjectsRemoved },
        remoteTokenRevocations,
        preservedAuditEventsCount: deletion.preservedAuditEventsCount,
        externalDeletionLimitation:
          'Local records and encrypted OAuth credentials have been deleted (and token revocation attempted where configured). Any videos or analytics hosted externally on YouTube remain under your Google/YouTube account until removed directly in YouTube Studio.'
      });
    })
  );

  return router;
}
