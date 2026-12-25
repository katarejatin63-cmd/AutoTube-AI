import { Router } from 'express';
import {
  WorkerHeartbeatSchema,
  WorkerLeaseRequestSchema,
  WorkerMediaJobCompleteSchema,
  WorkerMediaJobHeartbeatSchema,
  WorkerMediaJobLeaseSchema,
  WorkerTaskCompletionSchema,
  WorkerTaskHeartbeatSchema
} from '@autotube/shared';
import type { AppConfig } from '../config.js';
import type { StorageRepository } from '../db/types.js';
import type { StructuredLogger } from '../security/logger.js';
import {
  requireOwnerAuth,
  requireWorkerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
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

  return router;
}
