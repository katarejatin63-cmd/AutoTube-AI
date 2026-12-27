import { Router } from 'express';
import { z } from 'zod';
import {
  CredentialFileUploadSchema,
  FEATURE_DEPENDENCY_MAP,
  INTEGRATION_CATALOGUE,
  ProviderSelectionPolicySchema,
  StoreCredentialInputSchema,
  validateIntegrationCatalogue,
  VaultKeyRotationSchema
} from '@autotube/shared';
import type { AppConfig } from '../config.js';
import type { StorageRepository } from '../db/types.js';
import {
  CredentialVaultError,
  CredentialVaultService,
  getInfrastructureSecretStatuses
} from '../integrations/credentialVault.js';
import type { ProviderSelectionEngine } from '../integrations/providerSelectionEngine.js';
import type { StructuredLogger } from '../security/logger.js';
import {
  requireOwnerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from '../security/shield.js';
import { asyncRoute, parseBody } from './helpers.js';

const ResolveProviderSchema = z.object({
  reason: z.string().trim().max(240).optional(),
  forceSkipProviderIds: z.array(z.string().trim().min(2).max(120)).max(10).default([])
});

export function createIntegrationsRouter(params: {
  config: AppConfig;
  repo: StorageRepository;
  logger: StructuredLogger;
  vault: CredentialVaultService;
  selectionEngine: ProviderSelectionEngine;
}): Router {
  const { config, repo, logger, vault, selectionEngine } = params;
  const router = Router();
  router.use(requireOwnerAuth(repo, logger));

  router.get('/catalogue', (_req, res) => {
    const manifestValidation = validateIntegrationCatalogue(INTEGRATION_CATALOGUE);
    res.json({
      catalogue: INTEGRATION_CATALOGUE,
      dependencyMap: FEATURE_DEPENDENCY_MAP,
      manifestValidation
    });
  });

  router.get(
    '/vault',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      // Strictly returns masked metadata only — ZERO plaintext secrets ever!
      const credentials = await repo.listIntegrationCredentials(req.authUser!.id);
      const infrastructure = getInfrastructureSecretStatuses(config);
      res.json({ credentials, infrastructure });
    })
  );

  router.get(
    '/infrastructure',
    (_req, res) => {
      res.json({ infrastructure: getInfrastructureSecretStatuses(config) });
    }
  );

  router.get(
    '/health',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const [credentials, dependencies] = await Promise.all([
        repo.listIntegrationCredentials(req.authUser!.id),
        selectionEngine.getFeatureDependencyStatuses(req.authUser!.id)
      ]);
      const infrastructure = getInfrastructureSecretStatuses(config);
      res.json({ credentials, infrastructure, dependencies });
    })
  );

  router.get(
    '/dependencies',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const dependencies = await selectionEngine.getFeatureDependencyStatuses(req.authUser!.id);
      res.json({ dependencies });
    })
  );

  router.get(
    '/history',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const [credentialHistory, switchEvents, securityEvents] = await Promise.all([
        repo.listCredentialHistory(req.authUser!.id, 100),
        repo.listProviderSwitchEvents(req.authUser!.id, 100),
        repo.listSecurityEvents(100)
      ]);
      const integrationSecurityEvents = securityEvents.filter((e) =>
        /CREDENTIAL|INTEGRATION|PROVIDER|OAUTH|ANALYTICS|VAULT/i.test(e.eventType)
      );
      res.json({ credentialHistory, switchEvents, securityEvents: integrationSecurityEvents });
    })
  );

  router.get('/pricing', (_req, res) => {
    res.json({
      budgetPolicyInr: 0,
      providers: INTEGRATION_CATALOGUE.map((e) => ({
        id: e.id,
        name: e.name,
        category: e.category,
        pricingClassification: e.pricingClassification,
        lastPricingVerifiedDate: e.lastPricingVerifiedDate,
        freeQuota: e.freeQuota,
        billingRequirements: e.billingRequirements,
        automaticOverageRisk: e.automaticOverageRisk,
        accountEligibilityNote: e.accountEligibilityNote,
        permittedUnderZeroCostPolicy:
          e.pricingClassification === 'VERIFIED_FREE' || e.pricingClassification === 'FREE_WITH_LIMITS'
      }))
    });
  });

  router.post(
    '/vault/rotate-key',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(VaultKeyRotationSchema, req.body, res);
      if (!payload) return;
      const result = await vault.rotateAllVaultKeys({
        userId: req.authUser!.id,
        newKeyHex: payload.newKeyHex,
        newKeyVersion: payload.newKeyVersion,
        ipAddress: req.ip ?? null
      });
      res.json(result);
    })
  );

  router.post(
    '/vault/:integrationId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(StoreCredentialInputSchema, req.body, res);
      if (!payload) return;
      try {
        const credential = await vault.storeCredential({
          userId: req.authUser!.id,
          integrationId: String(req.params.integrationId),
          input: payload,
          ipAddress: req.ip ?? null,
          action: 'created'
        });
        res.status(201).json({ credential });
      } catch (err) {
        if (err instanceof CredentialVaultError) {
          res.status(err.statusCode).json({ error: err.code, message: err.message });
          return;
        }
        throw err;
      }
    })
  );

  router.put(
    '/vault/:integrationId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(StoreCredentialInputSchema, req.body, res);
      if (!payload) return;
      try {
        const credential = await vault.storeCredential({
          userId: req.authUser!.id,
          integrationId: String(req.params.integrationId),
          input: payload,
          ipAddress: req.ip ?? null,
          action: 'replaced'
        });
        res.json({ credential });
      } catch (err) {
        if (err instanceof CredentialVaultError) {
          res.status(err.statusCode).json({ error: err.code, message: err.message });
          return;
        }
        throw err;
      }
    })
  );

  router.post(
    '/vault/:integrationId/upload',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(CredentialFileUploadSchema, req.body, res);
      if (!payload) return;
      try {
        const credential = await vault.storeUploadedCredentialFile({
          userId: req.authUser!.id,
          integrationId: String(req.params.integrationId),
          filename: payload.filename,
          format: payload.format,
          contentBase64: payload.contentBase64,
          expectedVersionNumber: payload.expectedVersionNumber,
          ipAddress: req.ip ?? null
        });
        res.status(201).json({ credential, rawFileRetained: false });
      } catch (err) {
        if (err instanceof CredentialVaultError) {
          res.status(err.statusCode).json({ error: err.code, message: err.message });
          return;
        }
        throw err;
      }
    })
  );

  router.post(
    '/vault/:integrationId/verify',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      try {
        const credential = await vault.verifyCredential({
          userId: req.authUser!.id,
          integrationId: String(req.params.integrationId),
          ipAddress: req.ip ?? null
        });
        res.json({ credential });
      } catch (err) {
        if (err instanceof CredentialVaultError) {
          res.status(err.statusCode).json({ error: err.code, message: err.message });
          return;
        }
        throw err;
      }
    })
  );

  router.post(
    '/vault/:integrationId/disconnect',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const integrationId = String(req.params.integrationId);
      const removed = await repo.deleteIntegrationCredential(
        req.authUser!.id,
        integrationId,
        req.authUser!.id,
        'disconnected'
      );
      if (!removed) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'No stored credential found to disconnect' });
        return;
      }
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'CREDENTIAL_DISCONNECTED',
        severity: 'info',
        source: 'credential_vault',
        ipAddress: req.ip ?? null,
        details: { integrationId }
      });
      res.json({ ok: true, integrationId });
    })
  );

  router.delete(
    '/vault/:integrationId',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const integrationId = String(req.params.integrationId);
      const removed = await repo.deleteIntegrationCredential(
        req.authUser!.id,
        integrationId,
        req.authUser!.id,
        'deleted'
      );
      if (!removed) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'No stored credential found to delete' });
        return;
      }
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'CREDENTIAL_DELETED',
        severity: 'medium',
        source: 'credential_vault',
        ipAddress: req.ip ?? null,
        details: { integrationId }
      });
      res.json({ ok: true, integrationId });
    })
  );

  router.get(
    '/selection',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const [policies, switchEvents] = await Promise.all([
        repo.listProviderSelectionPolicies(req.authUser!.id),
        repo.listProviderSwitchEvents(req.authUser!.id, 50)
      ]);
      res.json({ policies, switchEvents });
    })
  );

  router.get(
    '/selection/:featureKey',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const policy = await repo.getProviderSelectionPolicy(
        req.authUser!.id,
        String(req.params.featureKey)
      );
      res.json({ policy });
    })
  );

  router.put(
    '/selection/:featureKey',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(ProviderSelectionPolicySchema, req.body, res);
      if (!payload) return;
      try {
        const policy = await selectionEngine.savePolicy(
          req.authUser!.id,
          String(req.params.featureKey),
          payload
        );
        await safeRecordSecurityEvent(repo, logger, {
          eventType: 'PROVIDER_SELECTION_POLICY_UPDATED',
          severity: 'info',
          source: 'provider_selection_engine',
          ipAddress: req.ip ?? null,
          details: {
            featureKey: String(req.params.featureKey),
            primaryProviderId: policy.primaryProviderId,
            automaticFailover: policy.automaticFailover,
            backupCount: policy.backupProviders.length
          }
        });
        res.json({ policy });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid provider policy';
        res.status(403).json({ error: 'COST_OR_POLICY_REJECTED', message: msg });
      }
    })
  );

  router.post(
    '/selection/:featureKey/resolve',
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const payload = parseBody(ResolveProviderSchema, req.body ?? {}, res);
      if (!payload) return;
      const decision = await selectionEngine.resolveProviderForFeature({
        userId: req.authUser!.id,
        featureKey: String(req.params.featureKey),
        reason: payload.reason,
        forceSkipProviderIds: payload.forceSkipProviderIds
      });
      res.status(decision.selectedProviderId ? 200 : 409).json(decision);
    })
  );

  return router;
}
