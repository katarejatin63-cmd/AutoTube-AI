import { Router } from 'express';
import { WorkerHeartbeatSchema, WorkerTaskCompletionSchema } from '@autotube/shared';
import type { AppConfig } from '../config.js';
import type { StorageRepository } from '../db/types.js';
import type { StructuredLogger } from '../security/logger.js';
import { requireOwnerAuth, requireWorkerAuth } from '../security/shield.js';
import { asyncRoute, parseBody } from './helpers.js';

export function createWorkersRouter(
  config: AppConfig,
  repo: StorageRepository,
  logger: StructuredLogger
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
      const workerId = typeof req.body?.workerId === 'string' ? req.body.workerId.trim() : '';
      if (workerId.length < 3) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'workerId is required' });
        return;
      }
      const task = await repo.claimNextQueuedTask(workerId);
      res.json({ task });
    })
  );

  router.post(
    '/tasks/:id/complete',
    workerAuth,
    asyncRoute(async (req, res) => {
      const payload = parseBody(WorkerTaskCompletionSchema, req.body, res);
      if (!payload) return;
      try {
        const updated = await repo.transitionTask(String(req.params.id), payload.status, {
          eventName: `WORKER_${payload.status}`,
          verificationEvidence: {
            workerId: payload.workerId,
            ...payload.verificationEvidence
          },
          resultEvidence: payload.verificationEvidence,
          errorInfo: payload.errorInfo ?? null
        });
        if (!updated) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Task not found' });
          return;
        }
        res.json({ task: updated });
      } catch (err) {
        res.status(409).json({
          error: 'INVALID_TRANSITION',
          message: err instanceof Error ? err.message : 'Invalid state transition'
        });
      }
    })
  );

  return router;
}
