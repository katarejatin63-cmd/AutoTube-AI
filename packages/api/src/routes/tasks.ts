import { Router } from 'express';
import { CreateTaskSchema, TASK_STATES, type TaskState } from '@autotube/shared';
import type { StorageRepository } from '../db/types.js';
import type { StructuredLogger } from '../security/logger.js';
import { requireOwnerAuth, type AuthenticatedRequest } from '../security/shield.js';
import { asyncRoute, parseBody } from './helpers.js';

export function createTasksRouter(repo: StorageRepository, logger: StructuredLogger): Router {
  const router = Router();
  router.use(requireOwnerAuth(repo, logger));

  router.get(
    '/',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const rawState = typeof req.query.state === 'string' ? req.query.state : undefined;
      if (rawState && !TASK_STATES.includes(rawState as TaskState)) {
        res.status(400).json({ error: 'INVALID_STATE_FILTER', message: 'Unknown task state filter' });
        return;
      }
      const tasks = await repo.listTasksByUser(req.authUser!.id, rawState as TaskState | undefined);
      res.json({ tasks });
    })
  );

  router.post(
    '/',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(CreateTaskSchema, req.body, res);
      if (!payload) return;

      if (payload.channelId) {
        const channel = await repo.getChannelById(req.authUser!.id, payload.channelId);
        if (!channel) {
          res.status(404).json({ error: 'CHANNEL_NOT_FOUND', message: 'Referenced channel does not exist' });
          return;
        }
      }

      const result = await repo.createTask(req.authUser!.id, payload);
      res.status(result.created ? 201 : 200).json({ task: result.task, deduplicated: !result.created });
    })
  );

  router.post(
    '/:id/cancel',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const existing = await repo.getTaskById(req.authUser!.id, String(req.params.id));
      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Task not found' });
        return;
      }
      try {
        const updated = await repo.transitionTask(existing.id, 'CANCELLED', {
          eventName: 'CANCELLED_BY_OWNER',
          cancelledAt: new Date().toISOString(),
          verificationEvidence: { cancelledBy: req.authUser!.id }
        });
        res.json({ task: updated });
      } catch (err) {
        res.status(409).json({
          error: 'INVALID_TRANSITION',
          message: err instanceof Error ? err.message : 'Cannot cancel task in current state'
        });
      }
    })
  );

  return router;
}
