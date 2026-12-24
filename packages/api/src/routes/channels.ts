import { Router } from 'express';
import {
  ChannelConfigInputSchema,
  ChannelConfigUpdateSchema,
  PauseAutomationSchema
} from '@autotube/shared';
import type { StorageRepository } from '../db/types.js';
import type { StructuredLogger } from '../security/logger.js';
import {
  requireOwnerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import { asyncRoute, parseBody } from './helpers.js';

export function createChannelsRouter(repo: StorageRepository, logger: StructuredLogger): Router {
  const router = Router();
  router.use(requireOwnerAuth(repo, logger));

  router.get(
    '/',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channels = await repo.listChannelsByUser(req.authUser!.id);
      res.json({ channels });
    })
  );

  router.get(
    '/:id',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const channel = await repo.getChannelById(req.authUser!.id, String(req.params.id));
      if (!channel) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
        return;
      }
      res.json({ channel });
    })
  );

  router.post(
    '/',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(ChannelConfigInputSchema, req.body, res);
      if (!payload) return;
      const channel = await repo.createChannel(req.authUser!.id, payload);
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'CHANNEL_CREATED',
        severity: 'info',
        source: 'channels_api',
        ipAddress: req.ip ?? null,
        details: { channelId: channel.id, publishingMode: channel.publishingMode }
      });
      res.status(201).json({ channel });
    })
  );

  router.patch(
    '/:id',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(ChannelConfigUpdateSchema, req.body, res);
      if (!payload) return;
      const channel = await repo.updateChannel(req.authUser!.id, String(req.params.id), payload);
      if (!channel) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
        return;
      }
      res.json({ channel });
    })
  );

  router.delete(
    '/:id',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const deleted = await repo.deleteChannel(req.authUser!.id, String(req.params.id));
      if (!deleted) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
        return;
      }
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'CHANNEL_DELETED',
        severity: 'info',
        source: 'channels_api',
        ipAddress: req.ip ?? null,
        details: { channelId: String(req.params.id) }
      });
      res.json({ ok: true });
    })
  );

  router.post(
    '/:id/automation/pause',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(PauseAutomationSchema, req.body ?? {}, res);
      if (!payload) return;
      const channel = await repo.setChannelAutomationState(
        req.authUser!.id,
        String(req.params.id),
        false,
        payload.reason
      );
      if (!channel) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
        return;
      }
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'AUTOMATION_PAUSED',
        severity: 'info',
        source: 'automation_control',
        ipAddress: req.ip ?? null,
        details: { channelId: channel.id, reason: payload.reason }
      });
      res.json({ channel });
    })
  );

  router.post(
    '/:id/automation/resume',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const existing = await repo.getChannelById(req.authUser!.id, String(req.params.id));
      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Channel not found' });
        return;
      }
      if (existing.publishingMode === 'autopilot' && existing.connectionStatus !== 'connected') {
        res.status(409).json({
          error: 'CHANNEL_NOT_AUTHORIZED',
          message: 'Autopilot cannot activate until YouTube OAuth channel authorization is connected (Phase 2).'
        });
        return;
      }
      const channel = await repo.setChannelAutomationState(req.authUser!.id, existing.id, true, null);
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'AUTOMATION_RESUMED',
        severity: 'info',
        source: 'automation_control',
        ipAddress: req.ip ?? null,
        details: { channelId: existing.id, publishingMode: existing.publishingMode }
      });
      res.json({ channel });
    })
  );

  return router;
}
