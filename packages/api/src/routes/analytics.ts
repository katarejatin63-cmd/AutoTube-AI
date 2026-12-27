import { Router } from 'express';
import { z } from 'zod';
import { AnalyticsSyncRequestSchema } from '@autotube/shared';
import type { YouTubeAnalyticsService } from '../analytics/youtubeAnalyticsService.js';
import type { StorageRepository } from '../db/types.js';
import { OAuthServiceError } from '../integrations/googleYouTubeService.js';
import type { StructuredLogger } from '../security/logger.js';
import {
  requireOwnerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import { asyncRoute, parseBody } from './helpers.js';

const InsightActionSchema = z.object({
  confirmToChannelBrain: z.boolean().default(true)
});

export function createAnalyticsRouter(params: {
  repo: StorageRepository;
  logger: StructuredLogger;
  analyticsService: YouTubeAnalyticsService;
}): Router {
  const { repo, logger, analyticsService } = params;
  const router = Router();
  router.use(requireOwnerAuth(repo, logger));

  router.get(
    '/:channelId/overview',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      try {
        const summary = await analyticsService.getDashboardSummary(
          req.authUser!.id,
          String(req.params.channelId)
        );
        res.json(summary);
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
    '/:channelId/sync',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(AnalyticsSyncRequestSchema, req.body ?? {}, res);
      if (!payload) return;
      try {
        const result = await analyticsService.syncChannelAnalytics({
          userId: req.authUser!.id,
          channelId: String(req.params.channelId),
          request: payload,
          syncMode: payload.incremental ? 'incremental' : 'manual'
        });
        const statusCode =
          result.syncJob.state === 'BLOCKED' || result.syncJob.state === 'FAILED' ? 409 : 200;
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
    '/:channelId/insights/generate',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channelId = String(req.params.channelId);
      const ch = await repo.getChannelById(req.authUser!.id, channelId);
      if (!ch) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
        return;
      }
      const insights = await analyticsService.generateDeterministicInsights(req.authUser!.id, channelId);
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'ANALYTICS_INSIGHTS_GENERATED',
        severity: 'info',
        source: 'analytics_api',
        ipAddress: req.ip ?? null,
        details: { channelId, count: insights.length, deterministic: true }
      });
      res.status(201).json({ insights });
    })
  );

  router.post(
    '/:channelId/insights/:insightId/confirm',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channelId = String(req.params.channelId);
      const insightId = String(req.params.insightId);
      const payload = parseBody(InsightActionSchema, req.body ?? {}, res);
      if (!payload) return;

      const updated = await repo.updateAnalyticsInsightStatus(
        req.authUser!.id,
        channelId,
        insightId,
        'confirmed'
      );
      if (!updated) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Analytics insight not found' });
        return;
      }

      let memory = null;
      if (payload.confirmToChannelBrain) {
        memory = await repo.createChannelMemory(channelId, {
          category: 'content_strategy_decisions',
          content: {
            insightId: updated.id,
            title: updated.title,
            summary: updated.summary,
            suggestedTopic: updated.suggestedTopic,
            sampleSize: updated.sampleSize,
            isDeterministic: updated.isDeterministic,
            correlationWarning: updated.correlationWarning
          },
          source: 'verified_analytics_confirmed',
          confidence: updated.confidenceLabel === 'moderate' ? 0.7 : updated.confidenceLabel === 'low' ? 0.5 : 0.2,
          confirmationStatus: 'confirmed'
        });
      }

      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'ANALYTICS_INSIGHT_CONFIRMED',
        severity: 'info',
        source: 'analytics_api',
        ipAddress: req.ip ?? null,
        details: { channelId, insightId, savedToChannelBrain: Boolean(memory) }
      });

      res.json({ insight: updated, memory });
    })
  );

  router.post(
    '/:channelId/insights/:insightId/dismiss',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const updated = await repo.updateAnalyticsInsightStatus(
        req.authUser!.id,
        String(req.params.channelId),
        String(req.params.insightId),
        'dismissed'
      );
      if (!updated) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Analytics insight not found' });
        return;
      }
      res.json({ insight: updated });
    })
  );

  router.get(
    '/:channelId/reports',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const reports = await repo.listAnalyticsReports(req.authUser!.id, String(req.params.channelId));
      res.json({ reports });
    })
  );

  router.get(
    '/:channelId/videos/:videoId/retention',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const videos = await repo.listVideoAnalytics(req.authUser!.id, String(req.params.channelId));
      const video = videos.find((v) => v.youtubeVideoId === String(req.params.videoId));
      if (!video) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Video analytics record not found' });
        return;
      }
      res.json({
        youtubeVideoId: video.youtubeVideoId,
        title: video.title,
        audienceWatchRatioAvg: video.audienceWatchRatioAvg,
        retentionCurve: video.retentionCurve,
        verificationStatus: video.verificationStatus
      });
    })
  );

  return router;
}
