import { Router } from 'express';
import {
  ActivateEmergencyModeSchema,
  NetworkProtectionPolicySchema,
  RecoverEmergencyModeSchema,
  ROLE_PERMISSION_MATRIX,
  UpdateThreatAlertStatusSchema
} from '@autotube/shared';
import type { StorageRepository } from '../db/types.js';
import type { EmergencyControlService } from '../security/emergencyControl.js';
import type { StructuredLogger } from '../security/logger.js';
import type { NetworkProtectionService } from '../security/networkProtection.js';
import { requirePermission } from '../security/permissions.js';
import {
  requireOwnerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import type { ThreatMonitorService } from '../security/threatMonitor.js';
import { asyncRoute, parseBody } from './helpers.js';

export function createShieldRouter(
  repo: StorageRepository,
  logger: StructuredLogger,
  extras?: {
    networkProtection?: NetworkProtectionService;
    threatMonitor?: ThreatMonitorService;
    emergencyControl?: EmergencyControlService;
  }
): Router {
  const router = Router();
  router.use(requireOwnerAuth(repo, logger));
  const manageSecurity = requirePermission('MANAGE_SECURITY', repo, logger);

  router.get(
    '/events',
    asyncRoute(async (req, res) => {
      const limitParam = Number.parseInt(String(req.query.limit ?? '50'), 10);
      const limit = Number.isFinite(limitParam) ? Math.max(1, Math.min(limitParam, 200)) : 50;
      const severityFilter = typeof req.query.severity === 'string' ? req.query.severity.toLowerCase() : null;
      const eventTypeFilter = typeof req.query.eventType === 'string' ? req.query.eventType.toUpperCase() : null;
      let events = await repo.listSecurityEvents(limit);
      if (severityFilter) {
        events = events.filter((e) => e.severity.toLowerCase() === severityFilter);
      }
      if (eventTypeFilter) {
        events = events.filter((e) => e.eventType.toUpperCase().includes(eventTypeFilter));
      }
      const emergency = extras?.emergencyControl ? await extras.emergencyControl.getState() : null;
      res.json({
        shieldStatus: {
          mode: emergency?.active ? 'emergency_mode_active' : 'advanced_active',
          networkLayer: 'helmet_cors_ip_method_timeout_ratelimit',
          applicationLayer: 'rbac_scrypt_session_aes256gcm_zod_redaction',
          skillIsolationMode: 'declarative_only_injection_guarded',
          cloudFirewallStatus: 'UNVERIFIED'
        },
        events
      });
    })
  );

  router.get(
    '/overview',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const [events, alerts, emergency, credentials, skills, workers, sessions, accessAudits] = await Promise.all([
        repo.listSecurityEvents(100),
        repo.listSecurityThreatAlerts(50),
        extras?.emergencyControl ? extras.emergencyControl.getState() : repo.getEmergencySecurityState(),
        repo.listIntegrationCredentials(req.authUser!.id),
        repo.listSkills(),
        repo.listWorkers(),
        repo.listUserSessions(req.authUser!.id, req.sessionTokenHash),
        repo.listCredentialAccessAudits(req.authUser!.id, 50)
      ]);
      const failedAuthCount = events.filter(
        (e) => e.eventType === 'AUTH_LOGIN_FAILED' || e.eventType === 'INVALID_OR_EXPIRED_SESSION'
      ).length;
      const openAlertsCount = alerts.filter((a) => a.status === 'open').length;

      res.json({
        emergency,
        layers: extras?.networkProtection?.getLayerStatuses() ?? [],
        metrics: {
          totalEvents: events.length,
          openAlertsCount,
          failedAuthCount,
          activeSessionsCount: sessions.filter((s) => !s.revokedAt && Date.parse(s.expiresAt) > Date.now()).length,
          storedCredentialsCount: credentials.length,
          expiringCredentialsCount: credentials.filter(
            (c) => c.expiresAt && Date.parse(c.expiresAt) - Date.now() < 7 * 24 * 3600_000
          ).length,
          credentialAccessDeniedCount: accessAudits.filter((a) => a.authorizationDecision === 'deny').length,
          registeredSkillsCount: skills.length,
          disabledExecutableSkillsCount: skills.filter((s) => s.executionMode !== 'declarative_prompt_only').length,
          registeredWorkersCount: workers.length
        },
        permissions: ROLE_PERMISSION_MATRIX.owner,
        recentAlerts: alerts.slice(0, 10),
        recentEvents: events.slice(0, 25),
        detectionDisclosure: 'Deterministic rule-based monitoring only (NOT AI/ML anomaly detection).'
      });
    })
  );

  router.get(
    '/network',
    asyncRoute(async (_req, res) => {
      const policy = extras?.networkProtection
        ? await extras.networkProtection.getPolicy(true)
        : await repo.getNetworkProtectionPolicy();
      const events = await repo.listSecurityEvents(100);
      const blockedEvents = events.filter((e) =>
        ['CORS_ORIGIN_BLOCKED', 'IP_BLOCKED_BY_POLICY', 'HTTP_METHOD_BLOCKED', 'RATE_LIMIT_EXCEEDED', 'AUTH_RATE_LIMIT_EXCEEDED', 'HIGH_RISK_RATE_LIMIT_EXCEEDED', 'UNUSUAL_REQUEST_VOLUME'].includes(e.eventType)
      );
      res.json({
        policy,
        metrics: extras?.networkProtection?.getMetrics() ?? null,
        layers: extras?.networkProtection?.getLayerStatuses() ?? [],
        recentBlockedEvents: blockedEvents.slice(0, 30)
      });
    })
  );

  router.put(
    '/network/policy',
    manageSecurity,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(NetworkProtectionPolicySchema, req.body, res);
      if (!payload) return;
      const saved = await repo.saveNetworkProtectionPolicy(payload);
      extras?.networkProtection?.invalidatePolicyCache();
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'NETWORK_SECURITY_POLICY_UPDATED',
        severity: 'high',
        source: 'autotube_shield_network',
        ipAddress: req.ip ?? null,
        details: {
          ipBlocklistCount: saved.ipBlocklist.length,
          ipAllowlistCount: saved.ipAllowlist.length,
          blockedMethods: saved.blockedMethods,
          requestTimeoutMs: saved.requestTimeoutMs
        }
      });
      res.json({ policy: saved });
    })
  );

  router.get(
    '/credentials',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const [credentials, accessAudits, history] = await Promise.all([
        repo.listIntegrationCredentials(req.authUser!.id),
        repo.listCredentialAccessAudits(req.authUser!.id, 100),
        repo.listCredentialHistory(req.authUser!.id, 50)
      ]);
      res.json({
        credentials,
        accessAudits,
        history,
        keyStorageDisclosure:
          'TOKEN_ENCRYPTION_KEY is stored strictly outside the Credential Vault in deployment env.'
      });
    })
  );

  router.get(
    '/skills',
    asyncRoute(async (_req, res) => {
      const [skills, executions, events] = await Promise.all([
        repo.listSkills(),
        repo.listSkillExecutions(undefined, 50),
        repo.listSecurityEvents(100)
      ]);
      const skillEvents = events.filter((e) =>
        /SKILL_|PROMPT_INJECTION/.test(e.eventType)
      );
      res.json({
        skills,
        disabledExecutableCount: skills.filter((s) => s.executionMode !== 'declarative_prompt_only').length,
        executionPolicy: 'declarative_prompt_only_no_docker',
        executions,
        securityEvents: skillEvents.slice(0, 40)
      });
    })
  );

  router.get(
    '/workers',
    asyncRoute(async (_req, res) => {
      const [workers, events] = await Promise.all([
        repo.listWorkers(),
        repo.listSecurityEvents(100)
      ]);
      const workerEvents = events.filter((e) =>
        /WORKER|LEASE|SCHEDULER/.test(e.eventType)
      );
      res.json({
        workers,
        securityEvents: workerEvents.slice(0, 40)
      });
    })
  );

  router.get(
    '/sessions',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const sessions = await repo.listUserSessions(req.authUser!.id, req.sessionTokenHash);
      res.json({ sessions });
    })
  );

  router.post(
    '/sessions/:sessionId/revoke',
    manageSecurity,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const ok = await repo.revokeSessionById(
        req.authUser!.id,
        String(req.params.sessionId),
        new Date().toISOString()
      );
      if (!ok) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Active session not found' });
        return;
      }
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'SESSION_REVOKED_BY_OWNER',
        severity: 'medium',
        source: 'autotube_shield_sessions',
        ipAddress: req.ip ?? null,
        details: { revokedSessionId: String(req.params.sessionId) }
      });
      res.json({ ok: true });
    })
  );

  router.post(
    '/sessions/revoke-others',
    manageSecurity,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      if (!req.sessionTokenHash) {
        res.status(400).json({ error: 'NO_ACTIVE_SESSION', message: 'Cannot determine current session' });
        return;
      }
      const revokedCount = await repo.revokeOtherSessions(
        req.authUser!.id,
        req.sessionTokenHash,
        new Date().toISOString()
      );
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'OTHER_SESSIONS_REVOKED',
        severity: 'high',
        source: 'autotube_shield_sessions',
        ipAddress: req.ip ?? null,
        details: { revokedCount }
      });
      res.json({ ok: true, revokedCount });
    })
  );

  router.get(
    '/alerts',
    asyncRoute(async (_req, res) => {
      const alerts = await repo.listSecurityThreatAlerts(100);
      res.json({ alerts, detectionMode: 'deterministic_rules_only' });
    })
  );

  router.post(
    '/alerts/evaluate',
    manageSecurity,
    asyncRoute(async (_req, res) => {
      if (!extras?.threatMonitor) {
        res.status(503).json({ error: 'THREAT_MONITOR_UNAVAILABLE', message: 'Threat monitor not wired' });
        return;
      }
      const alerts = await extras.threatMonitor.evaluateEvents(200);
      res.json({ alerts, evaluatedAt: new Date().toISOString(), detectionMode: 'deterministic_rules_only' });
    })
  );

  router.post(
    '/alerts/:alertId/status',
    manageSecurity,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(UpdateThreatAlertStatusSchema, req.body, res);
      if (!payload) return;
      const updated = await repo.updateSecurityThreatAlertStatus(String(req.params.alertId), payload.status);
      if (!updated) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Threat alert not found' });
        return;
      }
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'THREAT_ALERT_STATUS_UPDATED',
        severity: 'info',
        source: 'autotube_shield_alerts',
        ipAddress: req.ip ?? null,
        details: { alertId: updated.id, ruleId: updated.ruleId, status: payload.status }
      });
      res.json({ alert: updated });
    })
  );

  router.get(
    '/emergency',
    asyncRoute(async (_req, res) => {
      const state = extras?.emergencyControl
        ? await extras.emergencyControl.getState()
        : await repo.getEmergencySecurityState();
      res.json({ emergency: state });
    })
  );

  router.post(
    '/emergency/activate',
    manageSecurity,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      if (!extras?.emergencyControl) {
        res.status(503).json({ error: 'EMERGENCY_CONTROL_UNAVAILABLE', message: 'Emergency control not wired' });
        return;
      }
      const payload = parseBody(ActivateEmergencyModeSchema, req.body, res);
      if (!payload) return;
      const state = await extras.emergencyControl.activate({
        userId: req.authUser!.id,
        reason: payload.reason,
        inProgressPolicy: payload.inProgressPolicy,
        ipAddress: req.ip ?? null
      });
      res.json({ emergency: state });
    })
  );

  router.post(
    '/emergency/recover',
    manageSecurity,
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      if (!extras?.emergencyControl) {
        res.status(503).json({ error: 'EMERGENCY_CONTROL_UNAVAILABLE', message: 'Emergency control not wired' });
        return;
      }
      const payload = parseBody(RecoverEmergencyModeSchema, req.body, res);
      if (!payload) return;
      const state = await extras.emergencyControl.recover({
        userId: req.authUser!.id,
        confirmPhrase: payload.confirmPhrase,
        recoveryNote: payload.recoveryNote,
        ipAddress: req.ip ?? null
      });
      res.json({ emergency: state });
    })
  );

  router.get('/checklist', (_req, res) => {
    res.json({
      checklist: extras?.networkProtection?.getCloudSecurityChecklist() ?? [],
      layers: extras?.networkProtection?.getLayerStatuses() ?? []
    });
  });

  return router;
}
