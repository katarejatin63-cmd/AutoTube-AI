import { Router } from 'express';
import { StartYoutubeOAuthSchema } from '@autotube/shared';
import type { StorageRepository } from '../db/types.js';
import { GoogleYouTubeService, OAuthServiceError } from '../integrations/googleYouTubeService.js';
import type { StructuredLogger } from '../security/logger.js';
import { requireOwnerAuth, type AuthenticatedRequest } from '../security/shield.js';
import { asyncRoute, parseBody } from './helpers.js';

function renderCallbackHtml(title: string, message: string, success: boolean): string {
  const safeTitle = title.replace(/[<>&"]/g, '');
  const safeMsg = message.replace(/[<>&"]/g, '');
  const accent = success ? '#10b981' : '#ef4444';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>AutoTube AI — ${safeTitle}</title>
  <style>
    body { margin:0; font-family: system-ui, sans-serif; background:#090b10; color:#eef2ff; display:grid; place-items:center; min-height:100vh; }
    .box { max-width:480px; background:#121723; border:1px solid #212b40; border-radius:12px; padding:24px; }
    h1 { font-size:18px; margin:0 0 10px; color:${accent}; }
    p { color:#9aa7c2; font-size:14px; line-height:1.5; margin:0; }
  </style>
</head>
<body>
  <div class="box">
    <h1>${safeTitle}</h1>
    <p>${safeMsg}</p>
  </div>
</body>
</html>`;
}

export function createYoutubeRouter(
  repo: StorageRepository,
  logger: StructuredLogger,
  youtubeService: GoogleYouTubeService
): Router {
  const router = Router();
  const ownerAuth = requireOwnerAuth(repo, logger);

  router.get(
    '/oauth/config-status',
    ownerAuth,
    asyncRoute(async (_req, res) => {
      const configStatus = youtubeService.getConfigStatus();
      const quota = await youtubeService.getQuotaSummary();
      res.json({ ...configStatus, quota });
    })
  );

  router.post(
    '/oauth/start',
    ownerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(StartYoutubeOAuthSchema, req.body, res);
      if (!payload) return;

      try {
        const result = await youtubeService.startAuthorization(
          req.authUser!.id,
          payload.channelProfileId,
          payload.forceConsent,
          payload.includeUploadScope,
          payload.includeAnalyticsScope
        );
        res.json(result);
      } catch (err) {
        if (err instanceof OAuthServiceError) {
          res.status(err.statusCode).json({ error: err.code, message: err.message });
          return;
        }
        throw err;
      }
    })
  );

  // Google redirects the system browser here; security is enforced via single-use cryptographic state
  router.get(
    '/oauth/callback',
    asyncRoute(async (req, res) => {
      const state = typeof req.query.state === 'string' ? req.query.state : undefined;
      const code = typeof req.query.code === 'string' ? req.query.code : undefined;
      const error = typeof req.query.error === 'string' ? req.query.error : undefined;

      try {
        const { channel } = await youtubeService.handleCallback({
          state,
          code,
          error,
          ipAddress: req.ip ?? null
        });
        res
          .status(200)
          .type('html')
          .send(
            renderCallbackHtml(
              'YouTube Authorization Verified',
              `Verified channel "${channel.verifiedChannelTitle ?? channel.channelName}" (${channel.channelId ?? 'unknown'}). You may close this browser tab and return to AutoTube AI.`,
              true
            )
          );
      } catch (err) {
        const status = err instanceof OAuthServiceError ? err.statusCode : 503;
        const message =
          err instanceof OAuthServiceError
            ? err.message
            : 'Unable to complete OAuth connection due to temporary storage or server failure.';
        res
          .status(status)
          .type('html')
          .send(renderCallbackHtml('YouTube Authorization Failed', message, false));
      }
    })
  );

  router.post(
    '/channels/:id/verify',
    ownerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const forceRefresh = Boolean(req.body?.forceRefresh);
      try {
        const result = await youtubeService.verifyChannelConnection(
          req.authUser!.id,
          String(req.params.id),
          { forceRefresh }
        );
        const quota = await youtubeService.getQuotaSummary();
        res.json({ ...result, quota });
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
    '/channels/:id/disconnect',
    ownerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      try {
        const result = await youtubeService.disconnectChannel(req.authUser!.id, String(req.params.id));
        res.json(result);
      } catch (err) {
        if (err instanceof OAuthServiceError) {
          res.status(err.statusCode).json({ error: err.code, message: err.message });
          return;
        }
        throw err;
      }
    })
  );

  return router;
}
