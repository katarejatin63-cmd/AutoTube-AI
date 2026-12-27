import type { NextFunction, Response } from 'express';
import {
  ROLE_PERMISSION_MATRIX,
  type ShieldPermission,
  type ShieldPrincipalRole
} from '@autotube/shared';
import type { StorageRepository } from '../db/types.js';
import type { StructuredLogger } from './logger.js';
import { safeRecordSecurityEvent, type AuthenticatedRequest } from './shield.js';

export function hasShieldPermission(role: ShieldPrincipalRole, permission: ShieldPermission): boolean {
  return ROLE_PERMISSION_MATRIX[role].includes(permission);
}

/**
 * Centralized permission boundary middleware even for single-owner V1.
 * Expects req.authUser to be set by requireOwnerAuth() (maps to 'owner').
 */
export function requirePermission(
  permission: ShieldPermission,
  repo: StorageRepository,
  logger: StructuredLogger
) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const role: ShieldPrincipalRole | null = req.authUser ? 'owner' : null;
    if (!role || !hasShieldPermission(role, permission)) {
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'PERMISSION_DENIED',
        severity: 'high',
        source: 'autotube_shield_rbac',
        ipAddress: req.ip ?? null,
        details: {
          permission,
          path: req.path,
          method: req.method,
          actor: req.authUser?.id ?? 'anonymous',
          correlationId: req.correlationId
        }
      });
      res.status(403).json({
        error: 'PERMISSION_DENIED',
        message: `Required permission "${permission}" denied by AutoTube Shield`
      });
      return;
    }
    next();
  };
}
