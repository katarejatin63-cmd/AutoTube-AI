import { z } from 'zod';

export const SHIELD_FEATURE_STATES = [
  'NOT_STARTED',
  'IN_DEVELOPMENT',
  'IMPLEMENTED',
  'FUNCTIONALLY_VERIFIED',
  'BLOCKED',
  'REQUIRES_AUTHORIZATION',
  'UNVERIFIED'
] as const;
export type ShieldFeatureState = (typeof SHIELD_FEATURE_STATES)[number];

export const SHIELD_PERMISSIONS = [
  'READ_CHANNEL',
  'MODIFY_CHANNEL',
  'READ_ANALYTICS',
  'MANAGE_CREDENTIALS',
  'EXECUTE_AI_SKILL',
  'CREATE_MEDIA_JOB',
  'ACCESS_RENDER_ASSET',
  'APPROVE_UPLOAD',
  'EXECUTE_UPLOAD',
  'MANAGE_AUTOPILOT',
  'MANAGE_SECURITY',
  'DELETE_USER_DATA'
] as const;
export type ShieldPermission = (typeof SHIELD_PERMISSIONS)[number];

export type ShieldPrincipalRole = 'owner' | 'cloud_worker' | 'scheduler';

export const ROLE_PERMISSION_MATRIX: Record<ShieldPrincipalRole, ReadonlyArray<ShieldPermission>> = {
  owner: [...SHIELD_PERMISSIONS],
  cloud_worker: ['ACCESS_RENDER_ASSET', 'EXECUTE_UPLOAD'],
  scheduler: []
};

export const THREAT_SEVERITIES = [
  'INFORMATIONAL',
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL'
] as const;
export type ThreatSeverity = (typeof THREAT_SEVERITIES)[number];

export const ALLOWED_CREDENTIAL_CALLERS = [
  'google_oauth_client',
  'github_health_probe',
  'openrouter_health_probe',
  'gemini_adapter',
  'backup_recovery'
] as const;
export type AllowedCredentialCaller = (typeof ALLOWED_CREDENTIAL_CALLERS)[number];

export const EMERGENCY_RECOVERY_CONFIRM_PHRASE = 'RECOVER AUTOTUBE SHIELD';

export const EmergencyBlocksSchema = z.object({
  newUploads: z.boolean().default(true),
  newCredentialChanges: z.boolean().default(true),
  newSkillExecutions: z.boolean().default(true),
  newExternalIntegrations: z.boolean().default(true),
  newWorkerDispatches: z.boolean().default(true)
});
export type EmergencyBlocks = z.infer<typeof EmergencyBlocksSchema>;

export const ActivateEmergencyModeSchema = z.object({
  reason: z.string().trim().min(5, 'Provide a clear reason for activating Emergency Mode').max(400),
  inProgressPolicy: z.enum(['checkpoint_and_pause', 'cancel_queued']).default('checkpoint_and_pause')
});
export type ActivateEmergencyModeInput = z.infer<typeof ActivateEmergencyModeSchema>;

export const RecoverEmergencyModeSchema = z.object({
  confirmPhrase: z.literal(EMERGENCY_RECOVERY_CONFIRM_PHRASE),
  recoveryNote: z.string().trim().min(5, 'Provide a recovery verification note').max(400)
});
export type RecoverEmergencyModeInput = z.infer<typeof RecoverEmergencyModeSchema>;

export interface SecurityEmergencyStateRecord {
  active: boolean;
  activatedAt: string | null;
  activatedBy: string | null;
  reason: string | null;
  inProgressPolicy: 'checkpoint_and_pause' | 'cancel_queued';
  blocks: EmergencyBlocks;
  pausedAutopilotChannels: number;
  recoveredAt: string | null;
  recoveredBy: string | null;
  recoveryNote: string | null;
  updatedAt: string;
}

export const HighRiskRateLimitsSchema = z.object({
  oauthPerWindow: z.number().int().min(5).max(500).default(30),
  vaultPerWindow: z.number().int().min(5).max(500).default(40),
  skillsPerWindow: z.number().int().min(5).max(500).default(30),
  mediaUploadPerWindow: z.number().int().min(5).max(500).default(60),
  publishingPerWindow: z.number().int().min(5).max(500).default(60),
  dataDeletionPerWindow: z.number().int().min(2).max(100).default(10),
  securityPerWindow: z.number().int().min(5).max(500).default(60)
});

export const NetworkProtectionPolicySchema = z.object({
  ipBlocklist: z.array(z.string().trim().min(3).max(64)).max(100).default([]),
  ipAllowlist: z.array(z.string().trim().min(3).max(64)).max(100).default([]),
  blockedMethods: z.array(z.string().trim().toUpperCase().min(3).max(12)).max(10).default(['TRACE', 'TRACK', 'CONNECT']),
  suspiciousThresholdPerMin: z.number().int().min(5).max(1000).default(60),
  highRiskLimits: HighRiskRateLimitsSchema.default({}),
  requestTimeoutMs: z.number().int().min(5000).max(120000).default(30000)
});
export type NetworkProtectionPolicyInput = z.infer<typeof NetworkProtectionPolicySchema>;

export interface NetworkProtectionPolicyRecord extends NetworkProtectionPolicyInput {
  updatedAt: string;
}

export interface CredentialAccessAuditRecord {
  id: string;
  userId: string;
  credentialId: string;
  requestingService: string;
  accessPurpose: string;
  authorizationDecision: 'allow' | 'deny';
  result: 'succeeded' | 'denied' | 'failed';
  correlationId: string | null;
  createdAt: string;
}

export interface ActiveSessionSummary {
  id: string;
  userId: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  isCurrent: boolean;
}

export interface SecurityThreatAlertRecord {
  id: string;
  ruleId: string;
  category: string;
  severity: ThreatSeverity;
  title: string;
  summary: string;
  occurrenceCount: number;
  actor: string | null;
  targetResource: string | null;
  evidence: Record<string, unknown>;
  status: 'open' | 'acknowledged' | 'resolved';
  detectedAt: string;
  updatedAt: string;
}

export const UpdateThreatAlertStatusSchema = z.object({
  status: z.enum(['open', 'acknowledged', 'resolved'])
});

export interface SecurityLayerStatus {
  layer: 'cloud_network' | 'reverse_proxy_waf' | 'express_api_firewall' | 'application_authorization';
  label: string;
  status: ShieldFeatureState;
  providerScope: string;
  implementedControls: string[];
  limitations: string;
}

export interface CloudSecurityChecklistItem {
  id: string;
  label: string;
  layer: string;
  status: ShieldFeatureState;
  verifiedLocally: boolean;
  verifiedInCloud: boolean;
  freeTierCompatible: boolean;
  note: string;
}

export interface PromptInjectionCheckResult {
  flagged: boolean;
  riskScore: number;
  matchedCategories: string[];
  summary: string;
}
