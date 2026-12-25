import { Router } from 'express';
import type { AppConfig } from '../config.js';
import type { StorageRepository } from '../db/types.js';
import { cleanupOrphanedRenderOutputs } from '../rendering/renderManifestService.js';
import type { StructuredLogger } from '../security/logger.js';
import {
  requireSchedulerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import { createArtifactStorageAdapter, type ArtifactStorageAdapter } from '../storage/artifactStorage.js';
import { asyncRoute } from './helpers.js';

export function createSchedulerRouter(
  config: AppConfig,
  repo: StorageRepository,
  logger: StructuredLogger,
  artifactStorage?: ArtifactStorageAdapter
): Router {
  const router = Router();
  const schedulerAuth = requireSchedulerAuth(config, repo, logger);
  const storage = artifactStorage ?? createArtifactStorageAdapter(config, repo);

  router.post(
    '/tick',
    schedulerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const [reclaimedTasks, reclaimedMediaCount, reclaimedRenderJobs, reclaimedUploadJobs] = await Promise.all([
        repo.reclaimExpiredLeases(),
        repo.reclaimExpiredMediaJobLeases(),
        repo.reclaimExpiredRenderJobLeases(),
        repo.reclaimExpiredUploadJobLeases()
      ]);
      for (const renderJob of reclaimedRenderJobs) {
        if (renderJob.state === 'FAILED') {
          await cleanupOrphanedRenderOutputs(repo, storage, renderJob);
        }
      }

      const cleanup = await storage.runCleanup();
      const [queuedTasksCount, queuedRenderJobsCount, queuedUploadJobsCount] = await Promise.all([
        repo.countQueuedTasks(),
        repo.countQueuedRenderJobs(),
        repo.countQueuedUploadJobs()
      ]);
      const queuedCount = Math.max(queuedTasksCount, queuedRenderJobsCount, queuedUploadJobsCount);
      const reclaimedCount =
        reclaimedTasks.length + reclaimedMediaCount + reclaimedRenderJobs.length + reclaimedUploadJobs.length;

      if (queuedCount === 0) {
        res.json({
          reclaimedCount,
          cleanedArtifactsCount: cleanup.deleted,
          queuedCount: 0,
          dispatched: false,
          reason: 'no_queued_tasks'
        });
        return;
      }

      const dayAgo = new Date(Date.now() - 24 * 3600_000).toISOString();
      const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
      const [dailyRuns, monthlyRuns, monthlyMinutesUsed] = await Promise.all([
        repo.countWorkerDispatchRunsSince(dayAgo),
        repo.countWorkerDispatchRunsSince(monthStart),
        repo.estimateMonthlyWorkerMinutesSince(monthStart)
      ]);

      if (
        dailyRuns >= config.maxDailyWorkerRuns ||
        monthlyRuns >= config.maxMonthlyWorkerRuns ||
        monthlyMinutesUsed >= config.maxMonthlyWorkerMinutes
      ) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'ZERO_COST_QUOTA_EXHAUSTED',
          severity: 'medium',
          source: 'scheduler_tick',
          ipAddress: req.ip ?? null,
          details: {
            dailyRuns,
            maxDailyWorkerRuns: config.maxDailyWorkerRuns,
            monthlyRuns,
            maxMonthlyWorkerRuns: config.maxMonthlyWorkerRuns,
            monthlyMinutesUsed,
            maxMonthlyWorkerMinutes: config.maxMonthlyWorkerMinutes
          }
        });
        res.status(429).json({
          reclaimedCount,
          cleanedArtifactsCount: cleanup.deleted,
          queuedCount,
          dispatched: false,
          reason: 'zero_cost_quota_exhausted',
          quotas: {
            dailyRuns,
            maxDailyWorkerRuns: config.maxDailyWorkerRuns,
            monthlyRuns,
            maxMonthlyWorkerRuns: config.maxMonthlyWorkerRuns,
            monthlyMinutesUsed,
            maxMonthlyWorkerMinutes: config.maxMonthlyWorkerMinutes
          }
        });
        return;
      }

      const { owner, repo: repoName, workflowId, token } = config.githubDispatch;
      if (!owner || !repoName || !token) {
        res.json({
          reclaimedCount,
          cleanedArtifactsCount: cleanup.deleted,
          queuedCount,
          dispatched: false,
          reason: 'github_dispatch_not_configured'
        });
        return;
      }

      // Duplicate dispatch protection: avoid firing redundant GitHub Actions runs when a worker lease
      // is already active or a recent dispatch occurred within the cooldown window.
      const [activeLease, latestDispatchAt] = await Promise.all([
        repo.hasActiveWorkerLease(),
        repo.getLatestWorkerDispatchAt()
      ]);
      const cooldownMs = config.schedulerDispatchCooldownSec * 1000;
      const inCooldown =
        Boolean(latestDispatchAt) && Date.now() - Date.parse(latestDispatchAt!) < cooldownMs;

      if (activeLease || inCooldown) {
        logger.info('scheduler_dispatch_deduplicated', {
          activeLease,
          inCooldown,
          queuedCount
        }, req.correlationId);
        res.json({
          reclaimedCount,
          cleanedArtifactsCount: cleanup.deleted,
          queuedCount,
          dispatched: false,
          reason: 'dispatch_already_in_flight'
        });
        return;
      }

      const dispatchUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repoName
      )}/actions/workflows/${encodeURIComponent(workflowId)}/dispatches`;

      let ghRes: Response;
      try {
        ghRes = await fetch(dispatchUrl, {
          method: 'POST',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${token}`,
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'AutoTube-AI-Scheduler/0.1'
          },
          body: JSON.stringify({
            ref: 'main',
            inputs: { reason: 'scheduler' }
          }),
          signal: AbortSignal.timeout(15_000)
        });
      } catch (err) {
        await repo.recordWorkerDispatchRun({
          triggerSource: 'scheduler',
          taskId: null,
          status: 'dispatch_failed',
          details: { error: err instanceof Error ? err.message : 'GitHub dispatch request failed' }
        });
        res.status(502).json({
          reclaimedCount,
          cleanedArtifactsCount: cleanup.deleted,
          queuedCount,
          dispatched: false,
          reason: 'github_dispatch_network_error'
        });
        return;
      }

      if (!ghRes.ok) {
        await repo.recordWorkerDispatchRun({
          triggerSource: 'scheduler',
          taskId: null,
          status: 'dispatch_failed',
          details: { httpStatus: ghRes.status }
        });
        res.status(502).json({
          reclaimedCount,
          cleanedArtifactsCount: cleanup.deleted,
          queuedCount,
          dispatched: false,
          reason: `github_dispatch_http_${ghRes.status}`
        });
        return;
      }

      await repo.recordWorkerDispatchRun({
        triggerSource: 'scheduler',
        taskId: null,
        status: 'dispatched',
        details: { queuedCount, workflowId }
      });

      res.json({
        reclaimedCount,
        cleanedArtifactsCount: cleanup.deleted,
        queuedCount,
        dispatched: true,
        reason: 'workflow_dispatched'
      });
    })
  );

  return router;
}
