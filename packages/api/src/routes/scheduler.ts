import { Router } from 'express';
import type { AppConfig } from '../config.js';
import type { StorageRepository } from '../db/types.js';
import type { StructuredLogger } from '../security/logger.js';
import {
  requireSchedulerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import { createArtifactStorageAdapter } from '../storage/artifactStorage.js';
import { asyncRoute } from './helpers.js';

export function createSchedulerRouter(
  config: AppConfig,
  repo: StorageRepository,
  logger: StructuredLogger
): Router {
  const router = Router();
  const schedulerAuth = requireSchedulerAuth(config, repo, logger);
  const storage = createArtifactStorageAdapter(config, repo);

  router.post(
    '/tick',
    schedulerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const reclaimed = await repo.reclaimExpiredLeases();
      const cleanup = await storage.runCleanup();
      const queuedCount = await repo.countQueuedTasks();

      if (queuedCount === 0) {
        res.json({
          reclaimedCount: reclaimed.length,
          cleanedArtifactsCount: cleanup.deleted,
          queuedCount: 0,
          dispatched: false,
          reason: 'no_queued_tasks'
        });
        return;
      }

      const dayAgo = new Date(Date.now() - 24 * 3600_000).toISOString();
      const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
      const [dailyRuns, monthlyRuns] = await Promise.all([
        repo.countWorkerDispatchRunsSince(dayAgo),
        repo.countWorkerDispatchRunsSince(monthStart)
      ]);

      if (dailyRuns >= config.maxDailyWorkerRuns || monthlyRuns >= config.maxMonthlyWorkerRuns) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'ZERO_COST_QUOTA_EXHAUSTED',
          severity: 'medium',
          source: 'scheduler_tick',
          ipAddress: req.ip ?? null,
          details: {
            dailyRuns,
            maxDailyWorkerRuns: config.maxDailyWorkerRuns,
            monthlyRuns,
            maxMonthlyWorkerRuns: config.maxMonthlyWorkerRuns
          }
        });
        res.status(429).json({
          reclaimedCount: reclaimed.length,
          cleanedArtifactsCount: cleanup.deleted,
          queuedCount,
          dispatched: false,
          reason: 'zero_cost_quota_exhausted',
          quotas: {
            dailyRuns,
            maxDailyWorkerRuns: config.maxDailyWorkerRuns,
            monthlyRuns,
            maxMonthlyWorkerRuns: config.maxMonthlyWorkerRuns
          }
        });
        return;
      }

      const { owner, repo: repoName, workflowId, token } = config.githubDispatch;
      if (!owner || !repoName || !token) {
        res.json({
          reclaimedCount: reclaimed.length,
          cleanedArtifactsCount: cleanup.deleted,
          queuedCount,
          dispatched: false,
          reason: 'github_dispatch_not_configured'
        });
        return;
      }

      const dispatchUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repoName
      )}/actions/workflows/${encodeURIComponent(workflowId)}/dispatches`;

      const ghRes = await fetch(dispatchUrl, {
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
        })
      });

      if (!ghRes.ok) {
        await repo.recordWorkerDispatchRun({
          triggerSource: 'scheduler',
          taskId: null,
          status: 'dispatch_failed',
          details: { httpStatus: ghRes.status }
        });
        res.status(502).json({
          reclaimedCount: reclaimed.length,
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
        reclaimedCount: reclaimed.length,
        cleanedArtifactsCount: cleanup.deleted,
        queuedCount,
        dispatched: true,
        reason: 'workflow_dispatched'
      });
    })
  );

  return router;
}
