import type { NextFunction, Response } from 'express';
import {
  EMERGENCY_RECOVERY_CONFIRM_PHRASE,
  type EmergencyBlocks,
  type SecurityEmergencyStateRecord
} from '@autotube/shared';
import type { StorageRepository } from '../db/types.js';
import { DEFAULT_EMERGENCY_BLOCKS } from '../db/phase9Mappers.js';
import type { StructuredLogger } from './logger.js';
import { safeRecordSecurityEvent, type AuthenticatedRequest } from './shield.js';

export type EmergencyBlockKey = keyof EmergencyBlocks;

export class EmergencyControlService {
  private readonly repo: StorageRepository;
  private readonly logger: StructuredLogger;

  constructor(params: { repo: StorageRepository; logger: StructuredLogger }) {
    this.repo = params.repo;
    this.logger = params.logger;
  }

  async getState(): Promise<SecurityEmergencyStateRecord> {
    return this.repo.getEmergencySecurityState();
  }

  async activate(params: {
    userId: string;
    reason: string;
    inProgressPolicy: 'checkpoint_and_pause' | 'cancel_queued';
    ipAddress?: string | null;
  }): Promise<SecurityEmergencyStateRecord> {
    const pausedAutopilotChannels = await this.repo.pauseAllAutopilotForUser(
      params.userId,
      `EMERGENCY_MODE: ${params.reason}`
    );

    const state = await this.repo.saveEmergencySecurityState({
      active: true,
      activatedAt: new Date().toISOString(),
      activatedBy: params.userId,
      reason: params.reason,
      inProgressPolicy: params.inProgressPolicy,
      blocks: { ...DEFAULT_EMERGENCY_BLOCKS },
      pausedAutopilotChannels,
      recoveredAt: null,
      recoveredBy: null,
      recoveryNote: null
    });

    await safeRecordSecurityEvent(this.repo, this.logger, {
      eventType: 'SECURITY_EMERGENCY_ACTIVATED',
      severity: 'critical',
      source: 'autotube_shield_emergency',
      ipAddress: params.ipAddress ?? null,
      details: {
        activatedBy: params.userId,
        pausedAutopilotChannels,
        inProgressPolicy: params.inProgressPolicy,
        reason: params.reason
      }
    });

    return state;
  }

  async recover(params: {
    userId: string;
    confirmPhrase: string;
    recoveryNote: string;
    ipAddress?: string | null;
  }): Promise<SecurityEmergencyStateRecord> {
    if (params.confirmPhrase !== EMERGENCY_RECOVERY_CONFIRM_PHRASE) {
      throw new Error(`Confirmation phrase must equal "${EMERGENCY_RECOVERY_CONFIRM_PHRASE}"`);
    }
    const existing = await this.repo.getEmergencySecurityState();
    const state = await this.repo.saveEmergencySecurityState({
      active: false,
      activatedAt: existing.activatedAt,
      activatedBy: existing.activatedBy,
      reason: existing.reason,
      inProgressPolicy: existing.inProgressPolicy,
      blocks: { ...DEFAULT_EMERGENCY_BLOCKS },
      pausedAutopilotChannels: existing.pausedAutopilotChannels,
      recoveredAt: new Date().toISOString(),
      recoveredBy: params.userId,
      recoveryNote: params.recoveryNote
    });

    await safeRecordSecurityEvent(this.repo, this.logger, {
      eventType: 'SECURITY_EMERGENCY_RECOVERED',
      severity: 'high',
      source: 'autotube_shield_emergency',
      ipAddress: params.ipAddress ?? null,
      details: {
        recoveredBy: params.userId,
        recoveryNote: params.recoveryNote,
        autopilotRemainsPausedUntilOwnerReenables: true
      }
    });

    return state;
  }

  middleware(blockKey: EmergencyBlockKey) {
    return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
      try {
        const state = await this.repo.getEmergencySecurityState();
        if (state.active && state.blocks[blockKey]) {
          await safeRecordSecurityEvent(this.repo, this.logger, {
            eventType: 'EMERGENCY_MODE_ACTION_BLOCKED',
            severity: 'high',
            source: 'autotube_shield_emergency',
            ipAddress: req.ip ?? null,
            details: {
              blockKey,
              path: req.path,
              method: req.method,
              reason: state.reason
            }
          });
          res.status(423).json({
            error: 'EMERGENCY_MODE_ACTIVE',
            message: `Action blocked while AutoTube Shield Emergency Mode is active (${blockKey}). Owner recovery required.`
          });
          return;
        }
        next();
      } catch {
        // Fail closed when emergency state cannot be verified safely
        res.status(503).json({
          error: 'SECURITY_STATE_UNAVAILABLE',
          message: 'Unable to verify Emergency Mode state; action paused safely.'
        });
      }
    };
  }
}
