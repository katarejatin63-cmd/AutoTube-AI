import crypto from 'node:crypto';
import { Router } from 'express';
import { BootstrapOwnerSchema, LoginSchema } from '@autotube/shared';
import type { AppConfig } from '../config.js';
import type { StorageRepository } from '../db/types.js';
import { generateOpaqueToken, hashPassword, hashToken, verifyPassword } from '../security/crypto.js';
import type { StructuredLogger } from '../security/logger.js';
import {
  requireBootstrapAuth,
  requireOwnerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import { asyncRoute, parseBody } from './helpers.js';

export function createAuthRouter(
  config: AppConfig,
  repo: StorageRepository,
  logger: StructuredLogger,
  authLimiter: ReturnType<typeof import('express-rate-limit').default>
): Router {
  const router = Router();
  const ownerAuth = requireOwnerAuth(repo, logger);
  const bootstrapAuth = requireBootstrapAuth(config, repo, logger);

  router.get(
    '/status',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const userCount = await repo.getUserCount();
      let user = null;
      const authHeader = req.header('authorization');
      if (authHeader?.startsWith('Bearer ')) {
        const raw = authHeader.slice('Bearer '.length).trim();
        if (raw) {
          const valid = await repo.findValidSession(hashToken(raw), new Date().toISOString());
          user = valid?.user ?? null;
        }
      }
      res.json({
        initialized: userCount > 0,
        authenticated: Boolean(user),
        user
      });
    })
  );

  router.post(
    '/bootstrap',
    authLimiter,
    bootstrapAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(BootstrapOwnerSchema, req.body, res);
      if (!payload) return;

      const rawToken = generateOpaqueToken();
      const expiresAt = new Date(Date.now() + config.sessionTtlHours * 3600_000).toISOString();
      const outcome = await repo.bootstrapOwnerIfEmpty({
        userId: crypto.randomUUID(),
        email: payload.email,
        displayName: payload.displayName ?? null,
        passwordHash: hashPassword(payload.password),
        sessionId: crypto.randomUUID(),
        tokenHash: hashToken(rawToken),
        userAgent: req.header('user-agent') ?? null,
        ipAddress: req.ip ?? null,
        expiresAt
      });

      if (outcome.status === 'already_exists') {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'OWNER_BOOTSTRAP_CONFLICT',
          severity: 'high',
          source: 'auth_bootstrap',
          ipAddress: req.ip ?? null,
          details: { attemptedEmail: payload.email, correlationId: req.correlationId }
        });
        res.status(409).json({
          error: 'OWNER_ALREADY_EXISTS',
          message: 'V1 owner account is already initialized. Use /api/v1/auth/login.'
        });
        return;
      }

      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'OWNER_BOOTSTRAPPED',
        severity: 'info',
        source: 'auth_bootstrap',
        ipAddress: req.ip ?? null,
        details: { userId: outcome.user.id, correlationId: req.correlationId }
      });

      res.status(201).json({ token: rawToken, expiresAt, user: outcome.user });
    })
  );

  router.post(
    '/login',
    authLimiter,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(LoginSchema, req.body, res);
      if (!payload) return;

      const user = await repo.findUserByEmail(payload.email);
      if (!user || !verifyPassword(payload.password, user.passwordHash)) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'AUTH_LOGIN_FAILED',
          severity: 'medium',
          source: 'auth_login',
          ipAddress: req.ip ?? null,
          details: { email: payload.email.toLowerCase(), correlationId: req.correlationId }
        });
        res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
        return;
      }

      const rawToken = generateOpaqueToken();
      const expiresAt = new Date(Date.now() + config.sessionTtlHours * 3600_000).toISOString();
      await repo.createSession({
        id: crypto.randomUUID(),
        userId: user.id,
        tokenHash: hashToken(rawToken),
        userAgent: req.header('user-agent') ?? null,
        ipAddress: req.ip ?? null,
        expiresAt
      });

      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'AUTH_LOGIN_SUCCEEDED',
        severity: 'info',
        source: 'auth_login',
        ipAddress: req.ip ?? null,
        details: { userId: user.id, correlationId: req.correlationId }
      });

      res.json({
        token: rawToken,
        expiresAt,
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          authProvider: user.authProvider,
          createdAt: user.createdAt
        }
      });
    })
  );

  router.post(
    '/logout',
    ownerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      if (req.sessionTokenHash) {
        await repo.revokeSession(req.sessionTokenHash, new Date().toISOString());
      }
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'AUTH_LOGOUT',
        severity: 'info',
        source: 'auth_logout',
        ipAddress: req.ip ?? null,
        details: { userId: req.authUser?.id, correlationId: req.correlationId }
      });
      res.json({ ok: true });
    })
  );

  router.get(
    '/me',
    ownerAuth,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      res.json({ user: req.authUser });
    })
  );

  return router;
}
