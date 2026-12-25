import { Router } from 'express';
import type { AiProviderGateway } from '../ai/aiGateway.js';
import type { StorageRepository } from '../db/types.js';
import type { StructuredLogger } from '../security/logger.js';
import {
  requireOwnerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import { asyncRoute } from './helpers.js';

export function createAiRouter(options: {
  repo: StorageRepository;
  logger: StructuredLogger;
  gateway: AiProviderGateway;
}): Router {
  const { repo, logger, gateway } = options;
  const router = Router();
  router.use(requireOwnerAuth(repo, logger));

  router.get(
    '/providers',
    asyncRoute(async (_req, res) => {
      const status = await gateway.listProviderStatuses();
      res.json(status);
    })
  );

  router.get(
    '/usage',
    asyncRoute(async (req, res) => {
      const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50;
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 50;
      const usage = await repo.listAiUsage(limit);
      res.json({ usage });
    })
  );

  router.post(
    '/providers/:providerId/clear-block',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const providerId = String(req.params.providerId);
      const cleared = await repo.clearAiProviderBlock(providerId);
      if (!cleared) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'No provider block record found' });
        return;
      }
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'AI_PROVIDER_BLOCK_CLEARED',
        severity: 'medium',
        source: 'ai_gateway_api',
        ipAddress: req.ip ?? null,
        details: { providerId, clearedByUserId: req.authUser!.id }
      });
      res.json({ providerState: cleared });
    })
  );

  return router;
}
