import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import type { UserSummary } from '@autotube/shared';
import type { AppConfig } from '../config.js';
import type { StorageRepository } from '../db/types.js';
import { constantTimeEquals, hashToken } from './crypto.js';
import type { StructuredLogger } from './logger.js';

export interface AuthenticatedRequest extends Request {
  correlationId?: string;
  authUser?: UserSummary;
  sessionTokenHash?: string;
}

function getClientIp(req: Request): string | null {
  return req.ip ?? req.socket.remoteAddress ?? null;
}

export function attachCorrelationAndLogging(logger: StructuredLogger) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const rawHeader = req.header('x-correlation-id');
    const correlationId =
      rawHeader && /^[A-Za-z0-9\-_]{8,64}$/.test(rawHeader) ? rawHeader : crypto.randomUUID();
    req.correlationId = correlationId;
    res.setHeader('X-Correlation-Id', correlationId);

    const startedAt = Date.now();
    res.on('finish', () => {
      logger.info(
        'http_request',
        {
          method: req.method,
          path: req.path,
          statusCode: res.statusCode,
          durationMs: Date.now() - startedAt
        },
        correlationId
      );
    });
    next();
  };
}

export function createShieldRateLimiters(config: AppConfig, repo: StorageRepository, logger: StructuredLogger) {
  const globalLimiter = rateLimit({
    windowMs: config.rateLimitWindowMs,
    max: config.rateLimitMaxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    handler: async (req: AuthenticatedRequest, res) => {
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'RATE_LIMIT_EXCEEDED',
        severity: 'medium',
        source: 'autotube_shield_global_rate_limit',
        ipAddress: getClientIp(req),
        details: { path: req.path, method: req.method, correlationId: req.correlationId }
      });
      res.status(429).json({
        error: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests; blocked by AutoTube Shield'
      });
    }
  });

  const authLimiter = rateLimit({
    windowMs: config.rateLimitWindowMs,
    max: config.authRateLimitMaxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    handler: async (req: AuthenticatedRequest, res) => {
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'AUTH_RATE_LIMIT_EXCEEDED',
        severity: 'high',
        source: 'autotube_shield_auth_rate_limit',
        ipAddress: getClientIp(req),
        details: { path: req.path, method: req.method, correlationId: req.correlationId }
      });
      res.status(429).json({
        error: 'AUTH_RATE_LIMIT_EXCEEDED',
        message: 'Too many authentication attempts; blocked by AutoTube Shield'
      });
    }
  });

  return { globalLimiter, authLimiter };
}

export function requireOwnerAuth(repo: StorageRepository, logger: StructuredLogger) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'UNAUTHORIZED_API_ACCESS',
        severity: 'medium',
        source: 'autotube_shield_auth',
        ipAddress: getClientIp(req),
        details: { path: req.path, reason: 'missing_bearer_token', correlationId: req.correlationId }
      });
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Valid owner bearer session required' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Empty bearer token' });
      return;
    }

    try {
      const tokenHash = hashToken(token);
      const sessionMatch = await repo.findValidSession(tokenHash, new Date().toISOString());
      if (!sessionMatch) {
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'INVALID_OR_EXPIRED_SESSION',
          severity: 'medium',
          source: 'autotube_shield_auth',
          ipAddress: getClientIp(req),
          details: { path: req.path, correlationId: req.correlationId }
        });
        res.status(401).json({ error: 'UNAUTHORIZED', message: 'Invalid or expired session' });
        return;
      }

      req.authUser = sessionMatch.user;
      req.sessionTokenHash = tokenHash;
      next();
    } catch (err) {
      logger.error('auth_session_lookup_failed', { error: err }, req.correlationId);
      res.status(503).json({
        error: 'DATABASE_UNAVAILABLE',
        message: 'Unable to verify session due to database connectivity failure'
      });
    }
  };
}

export function requireWorkerAuth(config: AppConfig, repo: StorageRepository, logger: StructuredLogger) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const workerToken = req.header('x-worker-token');
    if (!workerToken || !constantTimeEquals(workerToken, config.workerSharedSecret)) {
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'UNAUTHORIZED_WORKER_ACCESS',
        severity: 'high',
        source: 'autotube_shield_worker_auth',
        ipAddress: getClientIp(req),
        details: { path: req.path, correlationId: req.correlationId }
      });
      res.status(403).json({ error: 'FORBIDDEN', message: 'Invalid worker authentication token' });
      return;
    }
    next();
  };
}

export function requireSchedulerAuth(config: AppConfig, repo: StorageRepository, logger: StructuredLogger) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const schedulerToken = req.header('x-scheduler-token');
    if (!schedulerToken || !constantTimeEquals(schedulerToken, config.schedulerSharedSecret)) {
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'UNAUTHORIZED_SCHEDULER_ACCESS',
        severity: 'high',
        source: 'autotube_shield_scheduler_auth',
        ipAddress: getClientIp(req),
        details: { path: req.path, correlationId: req.correlationId }
      });
      res.status(403).json({ error: 'FORBIDDEN', message: 'Invalid scheduler authentication token' });
      return;
    }
    next();
  };
}

export function requireBootstrapAuth(config: AppConfig, repo: StorageRepository, logger: StructuredLogger) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const bootstrapToken = req.header('x-bootstrap-token');
    if (!bootstrapToken || !constantTimeEquals(bootstrapToken, config.bootstrapSecret)) {
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'UNAUTHORIZED_BOOTSTRAP_ATTEMPT',
        severity: 'critical',
        source: 'autotube_shield_bootstrap_auth',
        ipAddress: getClientIp(req),
        details: { path: req.path, correlationId: req.correlationId }
      });
      res.status(403).json({
        error: 'UNAUTHORIZED_BOOTSTRAP',
        message: 'Valid provisioning token (X-Bootstrap-Token) is required to initialize owner account'
      });
      return;
    }
    next();
  };
}

export async function safeRecordSecurityEvent(
  repo: StorageRepository,
  logger: StructuredLogger,
  input: {
    eventType: string;
    severity: 'info' | 'low' | 'medium' | 'high' | 'critical';
    source: string;
    ipAddress: string | null;
    details: Record<string, unknown>;
  }
): Promise<void> {
  try {
    await repo.recordSecurityEvent(input);
  } catch (err) {
    logger.warn('failed_to_persist_security_event', {
      eventType: input.eventType,
      error: err instanceof Error ? err.message : 'unknown'
    });
  }
}
