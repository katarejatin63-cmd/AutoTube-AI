import {
  ALLOWED_CREDENTIAL_CALLERS,
  INTEGRATION_CATALOGUE,
  type AllowedCredentialCaller,
  type InfrastructureSecretStatus,
  type IntegrationCatalogueEntry,
  type IntegrationConnectionState,
  type StoreCredentialInput,
  type StoredCredentialSummary
} from '@autotube/shared';
import type { AppConfig } from '../config.js';
import type { StorageRepository } from '../db/types.js';
import {
  decryptSecretWithKeyring,
  encryptSecretWithVersion,
  rotateEncryptedSecret
} from '../security/crypto.js';
import type { StructuredLogger } from '../security/logger.js';
import { safeRecordSecurityEvent } from '../security/shield.js';
import type { FetchLike } from '../integrations/googleYouTubeService.js';

export class CredentialVaultError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const BLOCKED_UPLOAD_EXTENSIONS = ['.zip', '.tar', '.gz', '.env', '.sh', '.ps1', '.bat', '.exe', '.dll', '.js', '.ts'];

export const INFRASTRUCTURE_ENV_KEYS = new Set([
  'DATABASE_URL',
  'TOKEN_ENCRYPTION_KEY',
  'WORKER_SHARED_SECRET',
  'SCHEDULER_SHARED_SECRET',
  'OWNER_BOOTSTRAP_SECRET',
  'GITHUB_DISPATCH_TOKEN',
  'SUPABASE_SERVICE_KEY',
  'B2_APP_KEY'
]);

export interface ParsedCredentialSecret {
  kind: 'api_key' | 'google_oauth_client';
  apiKey?: string;
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
  maskedIdentifier: string;
  lastFour: string | null;
}

function maskSecretValue(raw: string): { maskedIdentifier: string; lastFour: string | null } {
  const clean = raw.trim();
  if (clean.length <= 4) {
    return { maskedIdentifier: '••••', lastFour: null };
  }
  const lastFour = clean.slice(-4);
  const prefix = clean.length > 10 ? clean.slice(0, 4) : '';
  return {
    maskedIdentifier: prefix ? `${prefix}••••${lastFour}` : `••••${lastFour}`,
    lastFour
  };
}

export function getCatalogueEntry(integrationId: string): IntegrationCatalogueEntry | null {
  return INTEGRATION_CATALOGUE.find((e) => e.id === integrationId) ?? null;
}

/**
 * Strictly parses explicitly supported credential upload formats without retaining temp files
 * or executing/loading arbitrary environment files.
 */
export function parseCredentialUploadFile(input: {
  filename: string;
  format: 'google_oauth_client_json' | 'service_api_key_json';
  contentBase64: string;
  expectedFormat: IntegrationCatalogueEntry['supportedUploadFormat'];
}): ParsedCredentialSecret {
  const lowerName = input.filename.toLowerCase();
  if (BLOCKED_UPLOAD_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
    throw new CredentialVaultError(
      400,
      'UNSUPPORTED_CREDENTIAL_FILE_EXTENSION',
      `Refused credential file "${input.filename}". Arbitrary archives, scripts, and .env files are strictly prohibited.`
    );
  }
  if (!lowerName.endsWith('.json')) {
    throw new CredentialVaultError(400, 'INVALID_CREDENTIAL_FILE_FORMAT', 'Only explicitly supported .json credential files are allowed');
  }
  if (!input.expectedFormat || input.expectedFormat !== input.format) {
    throw new CredentialVaultError(
      400,
      'CREDENTIAL_FILE_FORMAT_MISMATCH',
      `Integration expects format "${input.expectedFormat ?? 'none'}", received "${input.format}"`
    );
  }

  const maxBytes = input.format === 'google_oauth_client_json' ? 32 * 1024 : 8 * 1024;
  const rawBuf = Buffer.from(input.contentBase64, 'base64');
  if (rawBuf.byteLength === 0 || rawBuf.byteLength > maxBytes) {
    throw new CredentialVaultError(400, 'INVALID_CREDENTIAL_FILE_SIZE', `Credential JSON exceeds ${maxBytes} byte safety limit`);
  }
  if (rawBuf.includes(0x00)) {
    throw new CredentialVaultError(400, 'BINARY_FILE_REJECTED', 'Credential upload contains binary null bytes');
  }
  const text = rawBuf.toString('utf8');
  if (text.startsWith('PK\x03\x04')) {
    throw new CredentialVaultError(400, 'ZIP_ARCHIVE_REJECTED', 'ZIP archives are strictly prohibited');
  }

  let parsed: Record<string, unknown>;
  try {
    const val = JSON.parse(text) as unknown;
    if (!val || typeof val !== 'object' || Array.isArray(val)) {
      throw new Error('Expected JSON object');
    }
    parsed = val as Record<string, unknown>;
  } catch {
    throw new CredentialVaultError(400, 'MALFORMED_CREDENTIAL_JSON', 'Uploaded credential file is not valid JSON');
  }

  if ('refresh_token' in parsed) {
    throw new CredentialVaultError(
      400,
      'OAUTH_FLOW_REQUIRED',
      'Do not upload raw refresh tokens. Use the official Google OAuth authorization flow instead.'
    );
  }

  if (input.format === 'google_oauth_client_json') {
    const block = (parsed.installed ?? parsed.web) as Record<string, unknown> | undefined;
    if (!block || typeof block !== 'object') {
      throw new CredentialVaultError(
        400,
        'INVALID_GOOGLE_OAUTH_JSON',
        'Google OAuth client JSON must contain an "installed" or "web" object'
      );
    }
    if ('refresh_token' in block) {
      throw new CredentialVaultError(400, 'OAUTH_FLOW_REQUIRED', 'Do not upload refresh tokens inside OAuth client files.');
    }
    const clientId = typeof block.client_id === 'string' ? block.client_id.trim() : '';
    const clientSecret = typeof block.client_secret === 'string' ? block.client_secret.trim() : '';
    if (!clientId.endsWith('.apps.googleusercontent.com') || clientSecret.length < 8) {
      throw new CredentialVaultError(
        400,
        'INVALID_GOOGLE_OAUTH_JSON',
        'Google OAuth JSON must contain valid client_id (*.apps.googleusercontent.com) and client_secret'
      );
    }
    const redirectUris = Array.isArray(block.redirect_uris) ? block.redirect_uris : [];
    const redirectUri = typeof redirectUris[0] === 'string' ? redirectUris[0] : undefined;
    const masked = maskSecretValue(clientSecret);
    return {
      kind: 'google_oauth_client',
      clientId,
      clientSecret,
      redirectUri,
      maskedIdentifier: `oauth:${clientId.slice(0, 12)}… (${masked.maskedIdentifier})`,
      lastFour: masked.lastFour
    };
  }

  const keys = Object.keys(parsed);
  if (keys.some((k) => !['apiKey', 'label'].includes(k))) {
    throw new CredentialVaultError(
      400,
      'UNEXPECTED_CREDENTIAL_FIELDS',
      'service_api_key_json may contain only "apiKey" and optional "label"'
    );
  }
  const apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '';
  if (apiKey.length < 8 || apiKey.length > 4096) {
    throw new CredentialVaultError(400, 'INVALID_API_KEY_FIELD', 'apiKey must be between 8 and 4096 characters');
  }
  const masked = maskSecretValue(apiKey);
  return {
    kind: 'api_key',
    apiKey,
    maskedIdentifier: masked.maskedIdentifier,
    lastFour: masked.lastFour
  };
}

export function getInfrastructureSecretStatuses(config: AppConfig): InfrastructureSecretStatus[] {
  return [
    {
      envVar: 'DATABASE_URL',
      label: 'PostgreSQL Connection URL',
      configured: Boolean(config.databaseUrl),
      healthState: config.storageDriver === 'postgres' && config.databaseUrl ? 'CONNECTED' : config.databaseUrl ? 'CONFIGURED_UNVERIFIED' : 'NOT_CONFIGURED',
      source: 'deployment_secret_manager',
      maskedDisplay: config.databaseUrl ? 'set in deployment env (value hidden)' : 'not set (dev/test SQLite fallback only)',
      rotationNote: 'Rotate database password in Supabase/Neon console and update Render env.'
    },
    {
      envVar: 'TOKEN_ENCRYPTION_KEY',
      label: 'Credential Vault AES-256-GCM Master Key',
      configured: /^[0-9a-fA-F]{64}$/.test(config.tokenEncryptionKey),
      healthState: 'CONNECTED',
      source: 'deployment_secret_manager',
      maskedDisplay: 'set in deployment env (never stored inside vault)',
      rotationNote: 'Use POST /api/v1/integrations/vault/rotate-key during planned rotation with backup.'
    },
    {
      envVar: 'WORKER_SHARED_SECRET',
      label: 'Cloud Worker Authentication Secret',
      configured: config.workerSharedSecret.length >= 32,
      healthState: config.workerSharedSecret.length >= 32 ? 'CONFIGURED_UNVERIFIED' : 'NOT_CONFIGURED',
      source: 'deployment_secret_manager',
      maskedDisplay: config.workerSharedSecret.length >= 32 ? 'set in deployment env (value hidden)' : 'not set',
      rotationNote: 'Rotate in both Render API env and GitHub Actions repository secrets.'
    },
    {
      envVar: 'SCHEDULER_SHARED_SECRET',
      label: 'Cloudflare Cron Dispatch Secret',
      configured: config.schedulerSharedSecret.length >= 32,
      healthState: config.schedulerSharedSecret.length >= 32 ? 'CONFIGURED_UNVERIFIED' : 'NOT_CONFIGURED',
      source: 'deployment_secret_manager',
      maskedDisplay: config.schedulerSharedSecret.length >= 32 ? 'set in deployment env (value hidden)' : 'not set',
      rotationNote: 'Rotate in both Render API env and Cloudflare Worker secret store.'
    },
    {
      envVar: 'OWNER_BOOTSTRAP_SECRET',
      label: 'One-Time Owner Provisioning Secret',
      configured: config.bootstrapSecret.length >= 32,
      healthState: config.bootstrapSecret.length >= 32 ? 'CONNECTED' : 'NOT_CONFIGURED',
      source: 'deployment_secret_manager',
      maskedDisplay: config.bootstrapSecret.length >= 32 ? 'set in deployment env (value hidden)' : 'not set',
      rotationNote: 'Remove or rotate after initial owner account bootstrap.'
    },
    {
      envVar: 'GITHUB_DISPATCH_TOKEN',
      label: 'GitHub Actions Dispatch Token',
      configured: Boolean(config.githubDispatch.token),
      healthState: config.githubDispatch.token ? 'CONFIGURED_UNVERIFIED' : 'NOT_CONFIGURED',
      source: 'deployment_secret_manager',
      maskedDisplay: config.githubDispatch.token ? 'set in deployment env (value hidden)' : 'not set',
      rotationNote: 'Rotate fine-grained PAT (actions:write) inside GitHub Settings -> Tokens.'
    }
  ];
}

export class CredentialVaultService {
  private readonly config: AppConfig;
  private readonly repo: StorageRepository;
  private readonly logger: StructuredLogger;
  private readonly fetchImpl: FetchLike;
  private activeKeyHex: string;
  private activeKeyVersion: string;
  private readonly fallbackKeyring = new Map<string, string>();

  constructor(params: {
    config: AppConfig;
    repo: StorageRepository;
    logger: StructuredLogger;
    fetchImpl?: FetchLike;
    initialKeyVersion?: string;
  }) {
    this.config = params.config;
    this.repo = params.repo;
    this.logger = params.logger;
    this.fetchImpl = params.fetchImpl ?? fetch;
    this.activeKeyHex = params.config.tokenEncryptionKey;
    this.activeKeyVersion = params.initialKeyVersion ?? 'k1';
    this.fallbackKeyring.set('v1', params.config.tokenEncryptionKey);
    this.fallbackKeyring.set(this.activeKeyVersion, params.config.tokenEncryptionKey);
  }

  private assertEditableIntegration(integrationId: string): IntegrationCatalogueEntry {
    if (INFRASTRUCTURE_ENV_KEYS.has(integrationId) || INFRASTRUCTURE_ENV_KEYS.has(integrationId.toUpperCase())) {
      throw new CredentialVaultError(
        403,
        'INFRASTRUCTURE_SECRET_PROTECTED',
        'Infrastructure secrets cannot be stored inside the Credential Vault or overwritten from the Desktop UI.'
      );
    }
    const entry = getCatalogueEntry(integrationId);
    if (!entry) {
      throw new CredentialVaultError(404, 'INTEGRATION_NOT_FOUND', `Unknown integration id: ${integrationId}`);
    }
    if (entry.secretKind === 'infrastructure_secret') {
      throw new CredentialVaultError(
        403,
        'INFRASTRUCTURE_SECRET_PROTECTED',
        `${entry.name} is an infrastructure secret managed strictly in the cloud deployment secret manager.`
      );
    }
    if (entry.secretKind === 'no_secret_required') {
      throw new CredentialVaultError(400, 'NO_SECRET_REQUIRED', `${entry.name} requires no credentials.`);
    }
    if (entry.pricingClassification === 'PAID' || entry.pricingClassification === 'UNKNOWN') {
      throw new CredentialVaultError(
        403,
        'COST_POLICY_BLOCKED',
        `${entry.name} has pricing classification "${entry.pricingClassification}" and is blocked under the INR 0 budget policy.`
      );
    }
    return entry;
  }

  private resolveInitialHealthState(entry: IntegrationCatalogueEntry): IntegrationConnectionState {
    if (entry.id === 'gemini_free_tier' || entry.id === 'openrouter_free') {
      return this.config.ai.externalProvidersEnabled ? 'CONFIGURED_UNVERIFIED' : 'BLOCKED_BY_POLICY';
    }
    return 'CONFIGURED_UNVERIFIED';
  }

  async storeCredential(params: {
    userId: string;
    integrationId: string;
    input: StoreCredentialInput;
    ipAddress?: string | null;
    action?: 'created' | 'replaced';
  }): Promise<StoredCredentialSummary> {
    const entry = this.assertEditableIntegration(params.integrationId);

    let secretObj: ParsedCredentialSecret;
    if (entry.id === 'google_youtube_oauth' && params.input.clientId && params.input.clientSecret) {
      if (!params.input.clientId.endsWith('.apps.googleusercontent.com')) {
        throw new CredentialVaultError(400, 'INVALID_CLIENT_ID', 'Google OAuth Client ID must end with .apps.googleusercontent.com');
      }
      const masked = maskSecretValue(params.input.clientSecret);
      secretObj = {
        kind: 'google_oauth_client',
        clientId: params.input.clientId,
        clientSecret: params.input.clientSecret,
        redirectUri: params.input.redirectUri,
        maskedIdentifier: `oauth:${params.input.clientId.slice(0, 12)}… (${masked.maskedIdentifier})`,
        lastFour: masked.lastFour
      };
    } else if (params.input.apiKey) {
      const masked = maskSecretValue(params.input.apiKey);
      secretObj = {
        kind: 'api_key',
        apiKey: params.input.apiKey,
        maskedIdentifier: masked.maskedIdentifier,
        lastFour: masked.lastFour
      };
    } else {
      throw new CredentialVaultError(
        400,
        'MISSING_CREDENTIAL_VALUE',
        entry.id === 'google_youtube_oauth'
          ? 'Provide clientId and clientSecret or upload an official Google OAuth client JSON file.'
          : 'Provide a valid apiKey value.'
      );
    }

    const encryptedPayload = encryptSecretWithVersion(
      JSON.stringify(secretObj),
      this.activeKeyHex,
      this.activeKeyVersion
    );
    const initialHealth = this.resolveInitialHealthState(entry);
    const existing = await this.repo.getIntegrationCredentialSummary(params.userId, entry.id);

    const saved = await this.repo.upsertIntegrationCredential({
      userId: params.userId,
      integrationId: entry.id,
      category: entry.category,
      providerName: entry.name,
      secretKind: entry.secretKind,
      maskedIdentifier: secretObj.maskedIdentifier,
      lastFour: secretObj.lastFour,
      encryptedPayload,
      keyVersion: this.activeKeyVersion,
      expectedVersionNumber: params.input.expectedVersionNumber,
      expiresAt: params.input.expiresAt ?? null,
      rotationReminderAt: params.input.rotationReminderAt ?? null,
      healthState: initialHealth,
      pricingClassification: entry.pricingClassification,
      ownerAuthorized: params.input.ownerAuthorized && initialHealth !== 'BLOCKED_BY_POLICY',
      actor: params.userId,
      action: params.action ?? (existing ? 'replaced' : 'created'),
      note: existing ? 'Owner replaced encrypted credential' : 'Owner stored encrypted credential'
    });

    if (saved.status === 'version_conflict') {
      throw new CredentialVaultError(
        409,
        'CONCURRENT_MODIFICATION',
        `Credential version conflict (current version ${saved.currentVersion}); refresh and retry.`
      );
    }

    await safeRecordSecurityEvent(this.repo, this.logger, {
      eventType: existing ? 'CREDENTIAL_REPLACED' : 'CREDENTIAL_STORED',
      severity: 'info',
      source: 'credential_vault',
      ipAddress: params.ipAddress ?? null,
      details: {
        integrationId: entry.id,
        keyVersion: this.activeKeyVersion,
        versionNumber: saved.credential.versionNumber,
        healthState: initialHealth
      }
    });

    return saved.credential;
  }

  async storeUploadedCredentialFile(params: {
    userId: string;
    integrationId: string;
    filename: string;
    format: 'google_oauth_client_json' | 'service_api_key_json';
    contentBase64: string;
    expectedVersionNumber?: number;
    ipAddress?: string | null;
  }): Promise<StoredCredentialSummary> {
    const entry = this.assertEditableIntegration(params.integrationId);
    const parsed = parseCredentialUploadFile({
      filename: params.filename,
      format: params.format,
      contentBase64: params.contentBase64,
      expectedFormat: entry.supportedUploadFormat
    });
    const encryptedPayload = encryptSecretWithVersion(
      JSON.stringify(parsed),
      this.activeKeyHex,
      this.activeKeyVersion
    );
    const initialHealth = this.resolveInitialHealthState(entry);
    const existing = await this.repo.getIntegrationCredentialSummary(params.userId, entry.id);

    const saved = await this.repo.upsertIntegrationCredential({
      userId: params.userId,
      integrationId: entry.id,
      category: entry.category,
      providerName: entry.name,
      secretKind: entry.secretKind,
      maskedIdentifier: parsed.maskedIdentifier,
      lastFour: parsed.lastFour,
      encryptedPayload,
      keyVersion: this.activeKeyVersion,
      expectedVersionNumber: params.expectedVersionNumber,
      expiresAt: null,
      rotationReminderAt: null,
      healthState: initialHealth,
      pricingClassification: entry.pricingClassification,
      ownerAuthorized: initialHealth !== 'BLOCKED_BY_POLICY',
      actor: params.userId,
      action: existing ? 'replaced' : 'created',
      note: `Imported validated ${params.format} credential file (raw file discarded)`
    });

    if (saved.status === 'version_conflict') {
      throw new CredentialVaultError(
        409,
        'CONCURRENT_MODIFICATION',
        `Credential version conflict (current version ${saved.currentVersion}); refresh and retry.`
      );
    }

    await safeRecordSecurityEvent(this.repo, this.logger, {
      eventType: 'CREDENTIAL_FILE_IMPORTED',
      severity: 'info',
      source: 'credential_vault',
      ipAddress: params.ipAddress ?? null,
      details: {
        integrationId: entry.id,
        format: params.format,
        keyVersion: this.activeKeyVersion,
        versionNumber: saved.credential.versionNumber
      }
    });

    return saved.credential;
  }

  /**
   * Scoped backend-only secret decryption. NEVER call from any GET route, renderer, or AI skill context.
   * Logs every allow/deny access decision in credential_access_audit (ZERO secret values).
   */
  async getDecryptedCredentialInternal(
    userId: string,
    integrationId: string,
    caller: {
      requestingService: string;
      accessPurpose: string;
      correlationId?: string | null;
    } = { requestingService: 'google_oauth_client', accessPurpose: 'backend_connector_access' }
  ): Promise<{ secret: ParsedCredentialSecret; summary: StoredCredentialSummary } | null> {
    const isAllowedCaller = (ALLOWED_CREDENTIAL_CALLERS as ReadonlyArray<string>).includes(
      caller.requestingService
    );
    if (!isAllowedCaller) {
      await this.repo.recordCredentialAccessAudit({
        userId,
        credentialId: integrationId,
        requestingService: caller.requestingService,
        accessPurpose: caller.accessPurpose,
        authorizationDecision: 'deny',
        result: 'denied',
        correlationId: caller.correlationId ?? null
      });
      await safeRecordSecurityEvent(this.repo, this.logger, {
        eventType: 'CREDENTIAL_ACCESS_DENIED',
        severity: 'critical',
        source: 'credential_vault_isolation',
        ipAddress: null,
        details: {
          integrationId,
          requestingService: caller.requestingService,
          accessPurpose: caller.accessPurpose,
          correlationId: caller.correlationId ?? null
        }
      });
      throw new CredentialVaultError(
        403,
        'CREDENTIAL_ACCESS_DENIED',
        `Caller "${caller.requestingService}" is strictly prohibited from reading decrypted vault credentials`
      );
    }

    const row = await this.repo.getIntegrationCredentialWithSecret(userId, integrationId);
    if (!row) return null;
    if (!row.summary.ownerAuthorized || row.summary.healthState === 'BLOCKED_BY_POLICY') {
      await this.repo.recordCredentialAccessAudit({
        userId,
        credentialId: integrationId,
        requestingService: caller.requestingService as AllowedCredentialCaller,
        accessPurpose: caller.accessPurpose,
        authorizationDecision: 'deny',
        result: 'denied',
        correlationId: caller.correlationId ?? null
      });
      throw new CredentialVaultError(403, 'CREDENTIAL_NOT_AUTHORIZED', `Credential ${integrationId} is blocked or unauthorized`);
    }
    try {
      const { plaintext } = decryptSecretWithKeyring(row.encryptedPayload, this.activeKeyHex, this.fallbackKeyring);
      await this.repo.recordCredentialAccessAudit({
        userId,
        credentialId: integrationId,
        requestingService: caller.requestingService,
        accessPurpose: caller.accessPurpose,
        authorizationDecision: 'allow',
        result: 'succeeded',
        correlationId: caller.correlationId ?? null
      });
      return {
        secret: JSON.parse(plaintext) as ParsedCredentialSecret,
        summary: row.summary
      };
    } catch (err) {
      await this.repo.recordCredentialAccessAudit({
        userId,
        credentialId: integrationId,
        requestingService: caller.requestingService,
        accessPurpose: caller.accessPurpose,
        authorizationDecision: 'allow',
        result: 'failed',
        correlationId: caller.correlationId ?? null
      });
      throw err;
    }
  }

  async verifyCredential(params: {
    userId: string;
    integrationId: string;
    ipAddress?: string | null;
  }): Promise<StoredCredentialSummary> {
    const entry = getCatalogueEntry(params.integrationId);
    if (!entry) {
      throw new CredentialVaultError(404, 'INTEGRATION_NOT_FOUND', `Unknown integration id: ${params.integrationId}`);
    }
    const row = await this.repo.getIntegrationCredentialWithSecret(params.userId, params.integrationId);
    if (!row) {
      throw new CredentialVaultError(404, 'CREDENTIAL_NOT_CONFIGURED', 'No stored credential found for this integration');
    }

    // Check expiration metadata before making outbound calls
    if (row.summary.expiresAt && Date.parse(row.summary.expiresAt) <= Date.now()) {
      return (await this.repo.updateIntegrationCredentialHealth({
        userId: params.userId,
        integrationId: params.integrationId,
        healthState: 'EXPIRED',
        errorCategory: 'credential_expired',
        errorMessage: 'Stored credential has passed its expiration timestamp',
        markVerified: true,
        markFailure: true,
        actor: params.userId,
        note: 'Expired credential detected prior to provider probe'
      }))!;
    }

    if (entry.id === 'gemini_free_tier' || entry.id === 'openrouter_free') {
      if (!this.config.ai.externalProvidersEnabled) {
        return (await this.repo.updateIntegrationCredentialHealth({
          userId: params.userId,
          integrationId: params.integrationId,
          healthState: 'BLOCKED_BY_POLICY',
          errorCategory: 'compliance_gate',
          errorMessage: 'External AI inference providers remain disabled pending compliance eligibility verification (Phase 4.1)',
          markVerified: true,
          actor: params.userId,
          note: 'Blocked by AI_EXTERNAL_PROVIDERS_VERIFIED=false'
        }))!;
      }
    }

    let secret: ParsedCredentialSecret;
    try {
      const dec = decryptSecretWithKeyring(row.encryptedPayload, this.activeKeyHex, this.fallbackKeyring);
      secret = JSON.parse(dec.plaintext) as ParsedCredentialSecret;
    } catch {
      return (await this.repo.updateIntegrationCredentialHealth({
        userId: params.userId,
        integrationId: params.integrationId,
        healthState: 'ROTATION_REQUIRED',
        errorCategory: 'vault_decryption_failed',
        errorMessage: 'Stored secret cannot be decrypted with active key; rotate or replace credential',
        markVerified: true,
        markFailure: true,
        actor: params.userId,
        note: 'Vault decryption failure'
      }))!;
    }

    const started = Date.now();
    let healthState: IntegrationConnectionState = 'CONFIGURED_UNVERIFIED';
    let quotaState = 'ok';
    let errorCategory: string | null = null;
    let errorMessage: string | null = null;

    if (entry.id === 'github_skills_token' && secret.apiKey) {
      try {
        const res = await this.fetchImpl('https://api.github.com/rate_limit', {
          headers: { Authorization: `Bearer ${secret.apiKey}`, 'User-Agent': 'AutoTube-AI-HealthProbe' }
        });
        if (res.status === 401 || res.status === 403) {
          healthState = res.headers.get('x-ratelimit-remaining') === '0' ? 'QUOTA_EXHAUSTED' : 'INVALID_CREDENTIAL';
          quotaState = healthState === 'QUOTA_EXHAUSTED' ? 'exhausted' : 'unknown';
          errorCategory = healthState.toLowerCase();
          errorMessage = `GitHub API returned HTTP ${res.status}`;
        } else if (res.ok) {
          healthState = 'CONNECTED';
          const rem = res.headers.get('x-ratelimit-remaining');
          quotaState = rem === '0' ? 'exhausted' : 'ok';
        } else {
          healthState = 'PROVIDER_UNAVAILABLE';
          errorCategory = `http_${res.status}`;
          errorMessage = `GitHub API returned HTTP ${res.status}`;
        }
      } catch {
        healthState = 'PROVIDER_UNAVAILABLE';
        errorCategory = 'network_error';
        errorMessage = 'GitHub API unreachable';
      }
    } else if (entry.id === 'openrouter_free' && secret.apiKey) {
      try {
        const res = await this.fetchImpl('https://openrouter.ai/api/v1/auth/key', {
          headers: { Authorization: `Bearer ${secret.apiKey}` }
        });
        if (res.status === 401 || res.status === 403) {
          healthState = 'INVALID_CREDENTIAL';
          errorCategory = 'invalid_api_key';
          errorMessage = `OpenRouter returned HTTP ${res.status}`;
        } else if (res.status === 402 || res.status === 429) {
          healthState = res.status === 429 ? 'QUOTA_EXHAUSTED' : 'BLOCKED_BY_POLICY';
          quotaState = 'exhausted';
          errorCategory = res.status === 402 ? 'billing_blocked' : 'rate_limited';
          errorMessage = `OpenRouter returned HTTP ${res.status}`;
        } else if (res.ok) {
          healthState = 'CONNECTED';
        } else {
          healthState = 'PROVIDER_UNAVAILABLE';
          errorCategory = `http_${res.status}`;
          errorMessage = `OpenRouter returned HTTP ${res.status}`;
        }
      } catch {
        healthState = 'PROVIDER_UNAVAILABLE';
        errorCategory = 'network_error';
        errorMessage = 'OpenRouter API unreachable';
      }
    } else if (entry.id === 'google_youtube_oauth' && secret.clientId && secret.clientSecret) {
      healthState = 'REQUIRES_AUTHORIZATION';
      errorCategory = 'oauth_consent_pending';
      errorMessage = 'OAuth client credentials stored cleanly. Complete user OAuth authorization in Connected Channels.';
    } else {
      healthState = 'CONFIGURED_UNVERIFIED';
      errorCategory = 'no_non_destructive_probe';
      errorMessage = 'Credential format valid and encrypted; provider health check pending live enablement.';
    }

    const updated = (await this.repo.updateIntegrationCredentialHealth({
      userId: params.userId,
      integrationId: params.integrationId,
      healthState,
      quotaState,
      errorCategory,
      errorMessage,
      markVerified: true,
      markSuccessOp: healthState === 'CONNECTED',
      markFailure: healthState === 'INVALID_CREDENTIAL' || healthState === 'PROVIDER_UNAVAILABLE' || healthState === 'QUOTA_EXHAUSTED',
      latencyMs: Date.now() - started,
      actor: params.userId,
      note: `Health probe result: ${healthState}`
    }))!;

    await safeRecordSecurityEvent(this.repo, this.logger, {
      eventType: 'INTEGRATION_HEALTH_CHECKED',
      severity: healthState === 'INVALID_CREDENTIAL' ? 'medium' : 'info',
      source: 'credential_vault',
      ipAddress: params.ipAddress ?? null,
      details: { integrationId: params.integrationId, healthState, quotaState }
    });

    return updated;
  }

  async rotateAllVaultKeys(params: {
    userId: string;
    newKeyHex: string;
    newKeyVersion: string;
    ipAddress?: string | null;
  }): Promise<{ rotatedCount: number; failedIds: string[]; newKeyVersion: string }> {
    const summaries = await this.repo.listIntegrationCredentials(params.userId);
    const oldKeyHex = this.activeKeyHex;
    let rotatedCount = 0;
    const failedIds: string[] = [];

    for (const s of summaries) {
      const full = await this.repo.getIntegrationCredentialWithSecret(params.userId, s.integrationId);
      if (!full) continue;
      try {
        const reEncrypted = rotateEncryptedSecret(
          full.encryptedPayload,
          oldKeyHex,
          params.newKeyHex,
          params.newKeyVersion
        );
        await this.repo.upsertIntegrationCredential({
          userId: params.userId,
          integrationId: s.integrationId,
          category: s.category,
          providerName: s.providerName,
          secretKind: s.secretKind,
          maskedIdentifier: s.maskedIdentifier,
          lastFour: s.lastFour,
          encryptedPayload: reEncrypted,
          keyVersion: params.newKeyVersion,
          expiresAt: s.expiresAt,
          rotationReminderAt: s.rotationReminderAt,
          healthState: s.healthState,
          pricingClassification: s.pricingClassification,
          ownerAuthorized: s.ownerAuthorized,
          actor: params.userId,
          action: 'key_rotated',
          note: `Re-encrypted vault secret from ${s.keyVersion} to ${params.newKeyVersion}`
        });
        rotatedCount++;
      } catch {
        failedIds.push(s.integrationId);
      }
    }

    this.fallbackKeyring.set(this.activeKeyVersion, oldKeyHex);
    this.fallbackKeyring.set(params.newKeyVersion, params.newKeyHex);
    this.activeKeyHex = params.newKeyHex;
    this.activeKeyVersion = params.newKeyVersion;

    await safeRecordSecurityEvent(this.repo, this.logger, {
      eventType: 'CREDENTIAL_VAULT_KEY_ROTATED',
      severity: 'high',
      source: 'credential_vault',
      ipAddress: params.ipAddress ?? null,
      details: { rotatedCount, failedCount: failedIds.length, newKeyVersion: params.newKeyVersion }
    });

    return { rotatedCount, failedIds, newKeyVersion: params.newKeyVersion };
  }
}
