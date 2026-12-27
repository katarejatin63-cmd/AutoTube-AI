import {
  FEATURE_DEPENDENCY_MAP,
  INTEGRATION_CATALOGUE,
  type IntegrationConnectionState,
  type IntegrationPricingClassification,
  type ProviderSelectionPolicyInput,
  type ProviderSelectionPolicyRecord,
  type ProviderSwitchEventRecord
} from '@autotube/shared';
import type { AppConfig } from '../config.js';
import type { StorageRepository } from '../db/types.js';
import type { StructuredLogger } from '../security/logger.js';
import { safeRecordSecurityEvent } from '../security/shield.js';
import { getCatalogueEntry, getInfrastructureSecretStatuses } from './credentialVault.js';

export interface ProviderEvaluationDecision {
  selectedProviderId: string | null;
  previousProviderId: string | null;
  switched: boolean;
  blockedReason: string | null;
  checks: Array<{ providerId: string; eligible: boolean; reason: string; pricing: IntegrationPricingClassification }>;
  switchEvent: ProviderSwitchEventRecord | null;
}

const HEALTHY_STATES: ReadonlySet<IntegrationConnectionState> = new Set([
  'CONNECTED',
  'NOT_REQUIRED',
  'CONFIGURED_UNVERIFIED'
]);

const PERMITTED_ZERO_COST_PRICING: ReadonlySet<IntegrationPricingClassification> = new Set([
  'VERIFIED_FREE',
  'FREE_WITH_LIMITS'
]);

export class ProviderSelectionEngine {
  private readonly config: AppConfig;
  private readonly repo: StorageRepository;
  private readonly logger: StructuredLogger;

  constructor(params: { config: AppConfig; repo: StorageRepository; logger: StructuredLogger }) {
    this.config = params.config;
    this.repo = params.repo;
    this.logger = params.logger;
  }

  private async getLiveStateForIntegration(
    userId: string,
    integrationId: string
  ): Promise<{ state: IntegrationConnectionState; quotaState: string; ownerAuthorized: boolean; pricing: IntegrationPricingClassification }> {
    const entry = getCatalogueEntry(integrationId);
    if (!entry) {
      return { state: 'NOT_CONFIGURED', quotaState: 'unknown', ownerAuthorized: false, pricing: 'UNKNOWN' };
    }
    if (entry.pricingClassification === 'PAID' || entry.pricingClassification === 'UNKNOWN') {
      return { state: 'BLOCKED_BY_POLICY', quotaState: 'blocked', ownerAuthorized: false, pricing: entry.pricingClassification };
    }
    if (entry.secretKind === 'no_secret_required') {
      return { state: 'NOT_REQUIRED', quotaState: 'ok', ownerAuthorized: true, pricing: entry.pricingClassification };
    }
    if (entry.secretKind === 'infrastructure_secret') {
      const infra = getInfrastructureSecretStatuses(this.config);
      if (entry.id === 'postgres_database') {
        const db = infra.find((i) => i.envVar === 'DATABASE_URL')!;
        return { state: db.healthState, quotaState: 'ok', ownerAuthorized: true, pricing: entry.pricingClassification };
      }
      if (entry.id === 'cloud_workers_dispatch') {
        const w = infra.find((i) => i.envVar === 'WORKER_SHARED_SECRET')!;
        const gh = infra.find((i) => i.envVar === 'GITHUB_DISPATCH_TOKEN')!;
        return {
          state: w.configured && gh.configured ? 'CONFIGURED_UNVERIFIED' : 'NOT_CONFIGURED',
          quotaState: 'ok',
          ownerAuthorized: true,
          pricing: entry.pricingClassification
        };
      }
      if (entry.id === 'supabase_storage') {
        const ok = Boolean(this.config.artifactStorage.supabaseUrl && this.config.artifactStorage.supabaseServiceKey);
        return { state: ok ? 'CONFIGURED_UNVERIFIED' : 'NOT_CONFIGURED', quotaState: 'ok', ownerAuthorized: true, pricing: entry.pricingClassification };
      }
      if (entry.id === 'backblaze_b2') {
        const ok = Boolean(this.config.artifactStorage.b2KeyId && this.config.artifactStorage.b2AppKey && this.config.artifactStorage.b2BucketId);
        return { state: ok ? 'CONFIGURED_UNVERIFIED' : 'NOT_CONFIGURED', quotaState: 'ok', ownerAuthorized: true, pricing: entry.pricingClassification };
      }
    }

    // Stored integration credential check
    const cred = await this.repo.getIntegrationCredentialSummary(userId, integrationId);
    if (!cred) {
      if (entry.id === 'google_youtube_oauth' && this.config.googleOAuth.clientId && this.config.googleOAuth.clientSecret) {
        return { state: 'REQUIRES_AUTHORIZATION', quotaState: 'ok', ownerAuthorized: true, pricing: entry.pricingClassification };
      }
      return { state: 'NOT_CONFIGURED', quotaState: 'unknown', ownerAuthorized: false, pricing: entry.pricingClassification };
    }
    if (cred.expiresAt && Date.parse(cred.expiresAt) <= Date.now()) {
      return { state: 'EXPIRED', quotaState: cred.quotaState, ownerAuthorized: cred.ownerAuthorized, pricing: cred.pricingClassification };
    }
    return {
      state: cred.healthState,
      quotaState: cred.quotaState,
      ownerAuthorized: cred.ownerAuthorized,
      pricing: cred.pricingClassification
    };
  }

  async savePolicy(
    userId: string,
    featureKey: string,
    input: ProviderSelectionPolicyInput
  ): Promise<ProviderSelectionPolicyRecord> {
    const candidates = [
      ...(input.primaryProviderId ? [input.primaryProviderId] : []),
      ...input.backupProviders,
      ...input.allowedProviders,
      ...input.priorityOrder
    ];
    for (const id of candidates) {
      const entry = getCatalogueEntry(id);
      if (!entry) {
        throw new Error(`Unknown provider id in policy: ${id}`);
      }
      if (!PERMITTED_ZERO_COST_PRICING.has(entry.pricingClassification)) {
        throw new Error(
          `Provider "${id}" has pricing "${entry.pricingClassification}" and cannot be approved under the INR 0 budget policy.`
        );
      }
    }
    return this.repo.upsertProviderSelectionPolicy(userId, featureKey, input);
  }

  /**
   * Evaluates authorized free providers for a feature and performs automatic failover
   * strictly among already-configured, verified, free, owner-authorized fallbacks.
   */
  async resolveProviderForFeature(params: {
    userId: string;
    featureKey: string;
    reason?: string;
    forceSkipProviderIds?: string[];
  }): Promise<ProviderEvaluationDecision> {
    const policy = await this.repo.getProviderSelectionPolicy(params.userId, params.featureKey);
    if (!policy) {
      return {
        selectedProviderId: null,
        previousProviderId: null,
        switched: false,
        blockedReason: 'No provider selection policy configured for this feature',
        checks: [],
        switchEvent: null
      };
    }

    const skip = new Set(params.forceSkipProviderIds ?? []);
    const orderedCandidates: string[] = [];
    const pushUnique = (id: string | null | undefined) => {
      if (id && !orderedCandidates.includes(id)) orderedCandidates.push(id);
    };
    pushUnique(policy.primaryProviderId);
    for (const id of policy.priorityOrder) pushUnique(id);
    if (policy.automaticFailover) {
      for (const id of policy.backupProviders) pushUnique(id);
    }

    const checks: ProviderEvaluationDecision['checks'] = [];
    let selected: string | null = null;
    let selectedPricing: IntegrationPricingClassification = 'UNAVAILABLE';

    for (const candidateId of orderedCandidates) {
      const entry = getCatalogueEntry(candidateId);
      if (!entry) {
        checks.push({ providerId: candidateId, eligible: false, reason: 'Unknown provider', pricing: 'UNKNOWN' });
        continue;
      }
      if (!PERMITTED_ZERO_COST_PRICING.has(entry.pricingClassification)) {
        checks.push({
          providerId: candidateId,
          eligible: false,
          reason: `Pricing ${entry.pricingClassification} blocked by INR 0 policy`,
          pricing: entry.pricingClassification
        });
        continue;
      }
      if (policy.allowedProviders.length > 0 && !policy.allowedProviders.includes(candidateId)) {
        checks.push({
          providerId: candidateId,
          eligible: false,
          reason: 'Provider not in owner allowedProviders list',
          pricing: entry.pricingClassification
        });
        continue;
      }
      if (skip.has(candidateId)) {
        checks.push({
          providerId: candidateId,
          eligible: false,
          reason: 'Provider temporarily bypassed due to active failure',
          pricing: entry.pricingClassification
        });
        continue;
      }

      const live = await this.getLiveStateForIntegration(params.userId, candidateId);
      if (!live.ownerAuthorized) {
        checks.push({
          providerId: candidateId,
          eligible: false,
          reason: `Provider not owner-authorized (${live.state})`,
          pricing: live.pricing
        });
        continue;
      }
      if (live.quotaState === 'exhausted' || live.state === 'QUOTA_EXHAUSTED') {
        checks.push({
          providerId: candidateId,
          eligible: false,
          reason: 'Quota exhausted',
          pricing: live.pricing
        });
        continue;
      }
      if (!HEALTHY_STATES.has(live.state)) {
        checks.push({
          providerId: candidateId,
          eligible: false,
          reason: `Provider unhealthy (${live.state})`,
          pricing: live.pricing
        });
        continue;
      }
      if (policy.privacyRequirement === 'zero_external_data' && entry.secretKind !== 'no_secret_required') {
        checks.push({
          providerId: candidateId,
          eligible: false,
          reason: 'Blocked by zero_external_data privacy policy requirement',
          pricing: live.pricing
        });
        continue;
      }

      selected = candidateId;
      selectedPricing = live.pricing;
      checks.push({ providerId: candidateId, eligible: true, reason: `Eligible (${live.state})`, pricing: live.pricing });
      break;
    }

    const previous = policy.activeProviderId;
    const switched = selected !== previous;
    let switchEvent: ProviderSwitchEventRecord | null = null;

    if (switched || !selected) {
      const eventReason = params.reason ?? (!selected ? 'No eligible authorized zero-cost fallback available' : 'Automatic failover selected next eligible authorized free provider');
      switchEvent = await this.repo.recordProviderSwitchEvent({
        userId: params.userId,
        featureKey: params.featureKey,
        previousProviderId: previous,
        newProviderId: selected,
        reason: eventReason,
        costClassification: selectedPricing,
        authorizationDecision: selected ? 'authorized_zero_cost_fallback' : 'blocked_no_authorized_fallback',
        result: selected ? 'switched' : 'paused_blocked'
      });
      await this.repo.upsertProviderSelectionPolicy(params.userId, params.featureKey, {
        primaryProviderId: policy.primaryProviderId,
        backupProviders: policy.backupProviders,
        allowedProviders: policy.allowedProviders,
        priorityOrder: policy.priorityOrder,
        automaticFailover: policy.automaticFailover,
        maxRetries: policy.maxRetries,
        quotaLimit: policy.quotaLimit,
        privacyRequirement: policy.privacyRequirement,
        activeProviderId: selected
      });
      await safeRecordSecurityEvent(this.repo, this.logger, {
        eventType: selected ? 'PROVIDER_FAILOVER_SWITCHED' : 'PROVIDER_FAILOVER_BLOCKED',
        severity: selected ? 'info' : 'medium',
        source: 'provider_selection_engine',
        ipAddress: null,
        details: {
          featureKey: params.featureKey,
          previousProviderId: previous,
          newProviderId: selected,
          costClassification: selectedPricing,
          reason: eventReason
        }
      });
    }

    return {
      selectedProviderId: selected,
      previousProviderId: previous,
      switched,
      blockedReason: selected ? null : 'No eligible authorized zero-cost fallback provider available; feature paused safely.',
      checks,
      switchEvent
    };
  }

  async getFeatureDependencyStatuses(userId: string) {
    const out = [];
    for (const def of FEATURE_DEPENDENCY_MAP) {
      const reqStatuses = await Promise.all(
        def.requiredIntegrations.map(async (id) => {
          const entry = INTEGRATION_CATALOGUE.find((e) => e.id === id);
          const live = await this.getLiveStateForIntegration(userId, id);
          return { id, name: entry?.name ?? id, ...live, credentialsUrl: entry?.officialLinks.getCredentials.url ?? null };
        })
      );
      const optStatuses = await Promise.all(
        def.optionalIntegrations.map(async (id) => {
          const entry = INTEGRATION_CATALOGUE.find((e) => e.id === id);
          const live = await this.getLiveStateForIntegration(userId, id);
          return { id, name: entry?.name ?? id, ...live, credentialsUrl: entry?.officialLinks.getCredentials.url ?? null };
        })
      );
      const missingRequired = reqStatuses.filter((r) => !HEALTHY_STATES.has(r.state));
      out.push({
        ...def,
        available: missingRequired.length === 0,
        status: missingRequired.length === 0 ? 'AVAILABLE' : 'BLOCKED',
        missingRequired: missingRequired.map((m) => m.id),
        requiredDetails: reqStatuses,
        optionalDetails: optStatuses
      });
    }
    return out;
  }
}
