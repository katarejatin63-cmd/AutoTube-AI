import type { SecurityEventRecord, SecurityThreatAlertRecord, ThreatSeverity } from '@autotube/shared';
import type { StorageRepository } from '../db/types.js';

interface ThreatRuleSpec {
  ruleId: string;
  category: string;
  severity: ThreatSeverity;
  title: string;
  eventTypes: string[];
  threshold: number;
  summaryFn: (count: number) => string;
}

/**
 * Deterministic rule-based threat monitoring rules.
 * Explicitly NOT AI/ML anomaly detection.
 */
const THREAT_RULES: ReadonlyArray<ThreatRuleSpec> = [
  {
    ruleId: 'repeated_failed_auth',
    category: 'authentication',
    severity: 'HIGH',
    title: 'Repeated Failed Authentication Attempts',
    eventTypes: ['AUTH_LOGIN_FAILED', 'INVALID_OR_EXPIRED_SESSION'],
    threshold: 3,
    summaryFn: (n) => `${n} failed login or invalid/expired session events detected in recent audit window.`
  },
  {
    ruleId: 'unauthorized_api_access',
    category: 'access_control',
    severity: 'MEDIUM',
    title: 'Unauthorized API Access Attempts',
    eventTypes: ['UNAUTHORIZED_API_ACCESS', 'PERMISSION_DENIED'],
    threshold: 3,
    summaryFn: (n) => `${n} unauthorized API or permission-denied events recorded.`
  },
  {
    ruleId: 'invalid_oauth_state',
    category: 'oauth',
    severity: 'HIGH',
    title: 'Invalid or Replayed OAuth State',
    eventTypes: ['OAUTH_STATE_INVALID', 'OAUTH_CALLBACK_FAILED', 'OAUTH_REFRESH_INVALID_GRANT'],
    threshold: 1,
    summaryFn: (n) => `${n} OAuth state validation or token revocation event(s) detected.`
  },
  {
    ruleId: 'suspicious_skill_activity',
    category: 'ai_skills',
    severity: 'HIGH',
    title: 'Blocked Skill Registration or Execution',
    eventTypes: ['SKILL_INSPECTION_BLOCKED', 'SKILL_NAME_COLLISION_BLOCKED', 'SKILL_EXECUTION_BLOCKED'],
    threshold: 1,
    summaryFn: (n) => `${n} suspicious or policy-blocked GitHub AI skill event(s) detected.`
  },
  {
    ruleId: 'prompt_injection_signals',
    category: 'prompt_injection',
    severity: 'HIGH',
    title: 'Deterministic Prompt-Injection Signal Detected',
    eventTypes: ['PROMPT_INJECTION_SIGNAL_DETECTED'],
    threshold: 1,
    summaryFn: (n) => `${n} untrusted content payload(s) triggered deterministic prompt-injection rules.`
  },
  {
    ruleId: 'worker_lease_manipulation',
    category: 'workers',
    severity: 'CRITICAL',
    title: 'Worker Auth Failure or Lease Manipulation',
    eventTypes: ['UNAUTHORIZED_WORKER_ACCESS', 'UNAUTHORIZED_LEASE_MUTATION', 'UNAUTHORIZED_SCHEDULER_ACCESS'],
    threshold: 1,
    summaryFn: (n) => `${n} unauthorized worker/scheduler auth or lease ownership mismatch event(s) detected.`
  },
  {
    ruleId: 'unexpected_credential_access',
    category: 'credential_vault',
    severity: 'CRITICAL',
    title: 'Denied Credential Vault Access Attempt',
    eventTypes: ['CREDENTIAL_ACCESS_DENIED', 'CREDENTIAL_VAULT_KEY_ROTATED'],
    threshold: 1,
    summaryFn: (n) => `${n} denied vault access or master key rotation event(s) detected.`
  },
  {
    ruleId: 'unusual_request_volume',
    category: 'network',
    severity: 'MEDIUM',
    title: 'Rate Limit or Suspicious Traffic Volume',
    eventTypes: ['RATE_LIMIT_EXCEEDED', 'AUTH_RATE_LIMIT_EXCEEDED', 'HIGH_RISK_RATE_LIMIT_EXCEEDED', 'UNUSUAL_REQUEST_VOLUME', 'IP_BLOCKED_BY_POLICY'],
    threshold: 2,
    summaryFn: (n) => `${n} network blocking or rate-limit event(s) detected.`
  },
  {
    ruleId: 'security_policy_or_deletion',
    category: 'incident_response',
    severity: 'CRITICAL',
    title: 'Emergency Mode or Data Deletion Activity',
    eventTypes: ['SECURITY_EMERGENCY_ACTIVATED', 'OWNER_DATA_DELETED', 'UNAUTHORIZED_BOOTSTRAP_ATTEMPT'],
    threshold: 1,
    summaryFn: (n) => `${n} high-impact emergency, data-deletion, or bootstrap security event(s) recorded.`
  },
  {
    ruleId: 'repeated_upload_failures',
    category: 'publishing',
    severity: 'MEDIUM',
    title: 'Repeated YouTube Upload Failures',
    eventTypes: ['YOUTUBE_UPLOAD_FAILED', 'YOUTUBE_UPLOAD_BLOCKED'],
    threshold: 2,
    summaryFn: (n) => `${n} failed or blocked YouTube upload event(s) detected.`
  }
];

export class ThreatMonitorService {
  private readonly repo: StorageRepository;

  constructor(repo: StorageRepository) {
    this.repo = repo;
  }

  async evaluateEvents(limit = 200): Promise<SecurityThreatAlertRecord[]> {
    const events: SecurityEventRecord[] = await this.repo.listSecurityEvents(limit);
    const results: SecurityThreatAlertRecord[] = [];

    for (const rule of THREAT_RULES) {
      const matched = events.filter((e) => rule.eventTypes.includes(e.eventType));
      if (matched.length >= rule.threshold) {
        const latest = matched[0]!;
        const alert = await this.repo.upsertSecurityThreatAlert({
          ruleId: rule.ruleId,
          category: rule.category,
          severity: rule.severity,
          title: rule.title,
          summary: rule.summaryFn(matched.length),
          occurrenceCount: matched.length,
          actor: latest.source,
          targetResource:
            typeof latest.details.path === 'string'
              ? latest.details.path
              : typeof latest.details.integrationId === 'string'
              ? latest.details.integrationId
              : null,
          evidence: {
            latestEventType: latest.eventType,
            latestTimestamp: latest.timestamp,
            matchedCount: matched.length,
            detectionMode: 'deterministic_rules_only'
          }
        });
        results.push(alert);
      }
    }
    return results;
  }
}
