import {
  NetworkProtectionPolicySchema,
  type ActiveSessionSummary,
  type CredentialAccessAuditRecord,
  type EmergencyBlocks,
  type NetworkProtectionPolicyRecord,
  type SecurityEmergencyStateRecord,
  type SecurityThreatAlertRecord,
  type ThreatSeverity
} from '@autotube/shared';

function parseJson<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

function toIso(val: unknown): string {
  if (!val) return new Date(0).toISOString();
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function toNullableIso(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

export const DEFAULT_EMERGENCY_BLOCKS: EmergencyBlocks = {
  newUploads: true,
  newCredentialChanges: true,
  newSkillExecutions: true,
  newExternalIntegrations: true,
  newWorkerDispatches: true
};

export function defaultEmergencyState(): SecurityEmergencyStateRecord {
  return {
    active: false,
    activatedAt: null,
    activatedBy: null,
    reason: null,
    inProgressPolicy: 'checkpoint_and_pause',
    blocks: { ...DEFAULT_EMERGENCY_BLOCKS },
    pausedAutopilotChannels: 0,
    recoveredAt: null,
    recoveredBy: null,
    recoveryNote: null,
    updatedAt: new Date(0).toISOString()
  };
}

export function defaultNetworkPolicy(): NetworkProtectionPolicyRecord {
  const defaults = NetworkProtectionPolicySchema.parse({});
  return {
    ...defaults,
    updatedAt: new Date(0).toISOString()
  };
}

export function mapEmergencyStateRow(row: Record<string, unknown> | null | undefined): SecurityEmergencyStateRecord {
  if (!row) return defaultEmergencyState();
  return {
    active: Boolean(row.active),
    activatedAt: toNullableIso(row.activated_at),
    activatedBy: (row.activated_by as string) ?? null,
    reason: (row.reason as string) ?? null,
    inProgressPolicy:
      row.in_progress_policy === 'cancel_queued' ? 'cancel_queued' : 'checkpoint_and_pause',
    blocks: parseJson<EmergencyBlocks>(row.blocks_json, { ...DEFAULT_EMERGENCY_BLOCKS }),
    pausedAutopilotChannels: Number(row.paused_autopilot_channels ?? 0),
    recoveredAt: toNullableIso(row.recovered_at),
    recoveredBy: (row.recovered_by as string) ?? null,
    recoveryNote: (row.recovery_note as string) ?? null,
    updatedAt: toIso(row.updated_at)
  };
}

export function mapNetworkPolicyRow(row: Record<string, unknown> | null | undefined): NetworkProtectionPolicyRecord {
  if (!row) return defaultNetworkPolicy();
  const parsed = NetworkProtectionPolicySchema.parse({
    ipBlocklist: parseJson<string[]>(row.ip_blocklist_json, []),
    ipAllowlist: parseJson<string[]>(row.ip_allowlist_json, []),
    blockedMethods: parseJson<string[]>(row.blocked_methods_json, ['TRACE', 'TRACK', 'CONNECT']),
    suspiciousThresholdPerMin: Number(row.suspicious_threshold_per_min ?? 60),
    highRiskLimits: parseJson<Record<string, number>>(row.high_risk_limits_json, {}),
    requestTimeoutMs: Number(row.request_timeout_ms ?? 30000)
  });
  return {
    ...parsed,
    updatedAt: toIso(row.updated_at)
  };
}

export function mapCredentialAccessAuditRow(row: Record<string, unknown>): CredentialAccessAuditRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    credentialId: String(row.credential_id),
    requestingService: String(row.requesting_service),
    accessPurpose: String(row.access_purpose),
    authorizationDecision: row.authorization_decision === 'allow' ? 'allow' : 'deny',
    result:
      row.result === 'succeeded' || row.result === 'failed' ? row.result : 'denied',
    correlationId: (row.correlation_id as string) ?? null,
    createdAt: toIso(row.created_at)
  };
}

export function mapSessionSummaryRow(
  row: Record<string, unknown>,
  currentTokenHash?: string
): ActiveSessionSummary {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    userAgent: (row.user_agent as string) ?? null,
    ipAddress: (row.ip_address as string) ?? null,
    createdAt: toIso(row.created_at),
    expiresAt: toIso(row.expires_at),
    revokedAt: toNullableIso(row.revoked_at),
    isCurrent: Boolean(currentTokenHash && row.token_hash === currentTokenHash)
  };
}

export function mapThreatAlertRow(row: Record<string, unknown>): SecurityThreatAlertRecord {
  return {
    id: String(row.id),
    ruleId: String(row.rule_id),
    category: String(row.category),
    severity: String(row.severity) as ThreatSeverity,
    title: String(row.title),
    summary: String(row.summary),
    occurrenceCount: Number(row.occurrence_count ?? 1),
    actor: (row.actor as string) ?? null,
    targetResource: (row.target_resource as string) ?? null,
    evidence: parseJson<Record<string, unknown>>(row.evidence_json, {}),
    status:
      row.status === 'acknowledged' || row.status === 'resolved' ? row.status : 'open',
    detectedAt: toIso(row.detected_at),
    updatedAt: toIso(row.updated_at)
  };
}
