import { Router } from 'express';
import type { StorageRepository } from '../db/types.js';
import type { StructuredLogger } from '../security/logger.js';
import { requireOwnerAuth } from '../security/shield.js';
import { asyncRoute } from './helpers.js';

export function createShieldRouter(repo: StorageRepository, logger: StructuredLogger): Router {
  const router = Router();
  router.use(requireOwnerAuth(repo, logger));

  router.get(
    '/events',
    asyncRoute(async (req, res) => {
      const limitParam = Number.parseInt(String(req.query.limit ?? '50'), 10);
      const limit = Number.isFinite(limitParam) ? limitParam : 50;
      const events = await repo.listSecurityEvents(limit);
      res.json({
        shieldStatus: {
          mode: 'baseline_active',
          networkLayer: 'helmet_cors_rate_limit',
          applicationLayer: 'scrypt_session_zod_redaction',
          skillIsolationMode: 'declarative_only'
        },
        events
      });
    })
  );

  return router;
}
