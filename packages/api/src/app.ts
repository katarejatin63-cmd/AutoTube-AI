import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { redactString, type HealthStatusResponse } from '@autotube/shared';
import type { AppConfig } from './config.js';
import type { StorageRepository } from './db/types.js';
import { GoogleYouTubeService, type FetchLike } from './integrations/googleYouTubeService.js';
import { CredentialVaultService } from './integrations/credentialVault.js';
import { ProviderSelectionEngine } from './integrations/providerSelectionEngine.js';
import { YouTubeUploadProvider } from './integrations/youtubeUploadProvider.js';
import { YouTubeAnalyticsService } from './analytics/youtubeAnalyticsService.js';
import { AiProviderGateway } from './ai/aiGateway.js';
import type { AiInferenceProvider } from './ai/providerAdapter.js';
import type { DnsLookupFn, ResearchFetchLike } from './research/researchEngine.js';
import { createAiRouter } from './routes/ai.js';
import { createAnalyticsRouter } from './routes/analytics.js';
import { createAuthRouter } from './routes/auth.js';
import { createBrainRouter } from './routes/brain.js';
import { createChannelsRouter } from './routes/channels.js';
import { createContentRouter } from './routes/content.js';
import { createIntegrationsRouter } from './routes/integrations.js';
import { createMediaRouter } from './routes/media.js';
import { createPrivacyRouter } from './routes/privacy.js';
import { createPublishingRouter } from './routes/publishing.js';
import { createRendersRouter } from './routes/renders.js';
import { asyncRoute } from './routes/helpers.js';
import { createSchedulerRouter } from './routes/scheduler.js';
import { createShieldRouter } from './routes/shield.js';
import { createSkillsRouter } from './routes/skills.js';
import { createTasksRouter } from './routes/tasks.js';
import { createWorkersRouter } from './routes/workers.js';
import { createYoutubeRouter } from './routes/youtube.js';
import type { MediaProviderRegistry } from './media/providers.js';
import { createArtifactStorageAdapter, type ArtifactStorageAdapter } from './storage/artifactStorage.js';
import type { SkillFetchLike } from './skills/githubSkillInspector.js';
import { EmergencyControlService } from './security/emergencyControl.js';
import { StructuredLogger } from './security/logger.js';
import { NetworkProtectionService } from './security/networkProtection.js';
import { ThreatMonitorService } from './security/threatMonitor.js';
import {
  attachCorrelationAndLogging,
  createShieldRateLimiters,
  requireOwnerAuth,
  safeRecordSecurityEvent,
  type AuthenticatedRequest
} from './security/shield.js';

export class CorsOriginError extends Error {
  public readonly origin: string;
  constructor(origin: string) {
    super(`Origin ${origin} is not permitted by AutoTube Shield CORS policy`);
    this.name = 'CorsOriginError';
    this.origin = origin;
  }
}

export interface CreateAppOptions {
  config: AppConfig;
  repo: StorageRepository;
  logger?: StructuredLogger;
  fetchImpl?: FetchLike;
  skillFetchImpl?: SkillFetchLike;
  researchFetchImpl?: ResearchFetchLike;
  researchDnsLookupImpl?: DnsLookupFn;
  aiFetchImpl?: typeof fetch;
  aiProvider?: AiInferenceProvider;
  aiProviders?: AiInferenceProvider[];
  aiSleepImpl?: (ms: number) => Promise<void>;
  artifactStorage?: ArtifactStorageAdapter;
  mediaProviders?: MediaProviderRegistry;
}

export function createApp({
  config,
  repo,
  logger = new StructuredLogger(),
  fetchImpl,
  skillFetchImpl,
  researchFetchImpl,
  researchDnsLookupImpl,
  aiFetchImpl,
  aiProvider,
  aiProviders,
  aiSleepImpl,
  artifactStorage,
  mediaProviders
}: CreateAppOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy !== false) {
    app.set('trust proxy', config.trustProxy);
  }

  const networkProtection = new NetworkProtectionService({ config, repo, logger });
  const threatMonitor = new ThreatMonitorService(repo);
  const emergencyControl = new EmergencyControlService({ repo, logger });

  app.use(attachCorrelationAndLogging(logger));
  app.use(networkProtection.requestFilterMiddleware());
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"]
        }
      }
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (config.allowedOrigins.includes(origin)) {
          networkProtection.recordCorsDecision(origin, false);
          callback(null, true);
          return;
        }
        networkProtection.recordCorsDecision(origin, true);
        callback(new CorsOriginError(origin));
      },
      credentials: false,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Correlation-Id',
        'X-Bootstrap-Token',
        'X-Worker-Token',
        'X-Scheduler-Token'
      ]
    })
  );

  const defaultJsonParser = express.json({ limit: '100kb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    // Allow route-scoped caps for media upload (7 MB) & worker render output upload (65 MB); keep global parser at 100 KB.
    if (
      req.path === '/api/v1/media/assets/upload' ||
      /^\/api\/v1\/workers\/render-jobs\/[^/]+\/upload-output$/.test(req.path)
    ) {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });

  const { globalLimiter, authLimiter } = createShieldRateLimiters(config, repo, logger);
  const oauthLimiter = networkProtection.createEndpointLimiter('oauth', 30);
  const vaultLimiter = networkProtection.createEndpointLimiter('vault', 40);
  const skillsLimiter = networkProtection.createEndpointLimiter('skills', 30);
  const mediaUploadLimiter = networkProtection.createEndpointLimiter('media_upload', 60);
  const publishingLimiter = networkProtection.createEndpointLimiter('publishing', 60);
  const deletionLimiter = networkProtection.createEndpointLimiter('data_deletion', 10);
  const securityLimiter = networkProtection.createEndpointLimiter('security', 60);

  const emergencyGuardByMethod = (
    blockKey: 'newUploads' | 'newCredentialChanges' | 'newSkillExecutions' | 'newExternalIntegrations' | 'newWorkerDispatches',
    blockedMethods: string[]
  ) => {
    const mw = emergencyControl.middleware(blockKey);
    return (req: Request, res: Response, next: NextFunction) => {
      if (blockedMethods.includes(req.method.toUpperCase())) {
        void mw(req as AuthenticatedRequest, res, next);
        return;
      }
      next();
    };
  };

  app.use('/api/', globalLimiter);

  app.get(
    '/api/health',
    asyncRoute(async (_req, res) => {
      const dbHealth = await repo.ping();
      let workerStatus: { status: 'CONNECTED' | 'UNAVAILABLE' | 'UNKNOWN'; activeCount: number } = {
        status: 'UNKNOWN',
        activeCount: 0
      };
      if (dbHealth.connected) {
        try {
          const workers = await repo.listWorkers();
          const activeCutoff = Date.now() - 10 * 60_000;
          const activeCount = workers.filter((w) => Date.parse(w.lastSeenAt) >= activeCutoff).length;
          workerStatus = { status: activeCount > 0 ? 'CONNECTED' : 'UNAVAILABLE', activeCount };
        } catch {
          workerStatus = { status: 'UNKNOWN', activeCount: 0 };
        }
      }
      const schedulerConfigured = Boolean(
        config.schedulerSharedSecret.length >= 32 &&
          config.githubDispatch.owner &&
          config.githubDispatch.repo &&
          config.githubDispatch.token
      );
      const body: HealthStatusResponse = {
        status: dbHealth.connected ? 'ok' : 'degraded',
        service: 'autotube-cloud-api',
        version: '0.1.0',
        database: dbHealth,
        worker: workerStatus,
        scheduler: { status: schedulerConfigured ? 'CONFIGURED' : 'UNAVAILABLE' },
        timestamp: new Date().toISOString()
      };
      res.status(dbHealth.connected ? 200 : 503).json(body);
    })
  );

  const youtubeService = new GoogleYouTubeService(config, repo, logger, fetchImpl);
  const aiGateway = new AiProviderGateway({
    config,
    repo,
    logger,
    aiProvider,
    providers: aiProviders,
    fetchImpl: aiFetchImpl,
    sleepImpl: aiSleepImpl
  });

  app.use('/api/v1/auth', createAuthRouter(config, repo, logger, authLimiter));
  app.use('/api/v1/channels', createChannelsRouter(repo, logger));
  app.use('/api/v1/brain', createBrainRouter(repo, logger));
  app.use('/api/v1/ai', createAiRouter({ repo, logger, gateway: aiGateway }));
  app.use(
    '/api/v1/content',
    createContentRouter({
      repo,
      logger,
      gateway: aiGateway,
      researchFetchImpl,
      researchDnsLookupImpl
    })
  );
  const storageAdapter = artifactStorage ?? createArtifactStorageAdapter(config, repo);
  const uploadProvider = new YouTubeUploadProvider({
    config,
    repo,
    logger,
    storage: storageAdapter,
    youtubeService,
    fetchImpl
  });
  app.use(
    '/api/v1/media',
    (req, res, next) => {
      if (req.method === 'POST' && req.path === '/assets/upload') {
        mediaUploadLimiter(req, res, next);
        return;
      }
      next();
    },
    createMediaRouter({
      config,
      repo,
      logger,
      storage: storageAdapter,
      providers: mediaProviders
    })
  );
  app.use(
    '/api/v1/skills',
    skillsLimiter,
    (req, res, next) => {
      if (req.method === 'POST' && !req.path.endsWith('/deactivate')) {
        void emergencyControl.middleware('newSkillExecutions')(req as AuthenticatedRequest, res, next);
        return;
      }
      next();
    },
    createSkillsRouter({ config, repo, logger, skillFetchImpl, gateway: aiGateway })
  );
  app.use('/api/v1/youtube', oauthLimiter, createYoutubeRouter(repo, logger, youtubeService));
  const analyticsService = new YouTubeAnalyticsService({
    repo,
    youtubeService,
    logger,
    fetchImpl
  });
  const credentialVault = new CredentialVaultService({
    config,
    repo,
    logger,
    fetchImpl
  });
  const selectionEngine = new ProviderSelectionEngine({
    config,
    repo,
    logger
  });
  app.use(
    '/api/v1/analytics',
    createAnalyticsRouter({ repo, logger, analyticsService })
  );
  app.use(
    '/api/v1/integrations',
    (req, res, next) => {
      if (req.path.startsWith('/vault')) {
        vaultLimiter(req, res, () => {
          if (['POST', 'PUT', 'DELETE'].includes(req.method.toUpperCase())) {
            void emergencyControl.middleware('newCredentialChanges')(req as AuthenticatedRequest, res, next);
            return;
          }
          next();
        });
        return;
      }
      next();
    },
    createIntegrationsRouter({
      config,
      repo,
      logger,
      vault: credentialVault,
      selectionEngine
    })
  );
  app.use(
    '/api/v1/privacy',
    (req, res, next) => {
      if (req.method === 'POST' && req.path === '/delete') {
        deletionLimiter(req, res, next);
        return;
      }
      next();
    },
    createPrivacyRouter({ repo, logger, youtubeService, storage: storageAdapter })
  );
  app.use(
    '/api/v1/publishing',
    publishingLimiter,
    emergencyGuardByMethod('newUploads', ['POST', 'PUT', 'PATCH']),
    createPublishingRouter({ repo, logger, youtubeService, uploadProvider })
  );
  app.use('/api/v1/tasks', createTasksRouter(repo, logger));
  app.use('/api/v1/renders', createRendersRouter({ repo, logger, storage: storageAdapter }));
  app.use(
    '/api/v1/workers',
    (req, res, next) => {
      if (
        req.method === 'POST' &&
        (req.path === '/lease' ||
          req.path === '/media-jobs/lease' ||
          req.path === '/render-jobs/lease' ||
          req.path === '/upload-jobs/lease' ||
          /^\/upload-jobs\/[^/]+\/process$/.test(req.path))
      ) {
        void emergencyControl.middleware('newWorkerDispatches')(req as AuthenticatedRequest, res, next);
        return;
      }
      next();
    },
    createWorkersRouter(config, repo, logger, storageAdapter, uploadProvider)
  );
  app.use(
    '/api/v1/scheduler',
    emergencyGuardByMethod('newWorkerDispatches', ['POST']),
    createSchedulerRouter(config, repo, logger, storageAdapter)
  );
  app.use(
    '/api/v1/shield',
    securityLimiter,
    createShieldRouter(repo, logger, { networkProtection, threatMonitor, emergencyControl })
  );

  app.get(
    '/api/v1/overview',
    requireOwnerAuth(repo, logger),
    asyncRoute(async (req: AuthenticatedRequest, res) => {
      const overview = await repo.getOverviewForUser(req.authUser!.id);
      res.json(overview);
    })
  );

  app.use((_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Endpoint not found' });
  });

  app.use(async (err: unknown, req: AuthenticatedRequest, res: Response, _next: NextFunction) => {
    if (err instanceof CorsOriginError) {
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'CORS_ORIGIN_BLOCKED',
        severity: 'high',
        source: 'autotube_shield_cors',
        ipAddress: req.ip ?? null,
        details: { origin: err.origin, path: req.path, correlationId: req.correlationId }
      });
      res.status(403).json({ error: 'CORS_ORIGIN_BLOCKED', message: 'Origin blocked by AutoTube Shield' });
      return;
    }

    if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
      await safeRecordSecurityEvent(repo, logger, {
        eventType: 'MALFORMED_JSON_PAYLOAD',
        severity: 'low',
        source: 'autotube_shield_parser',
        ipAddress: req.ip ?? null,
        details: { path: req.path, correlationId: req.correlationId }
      });
      res.status(400).json({ error: 'INVALID_JSON', message: 'Malformed JSON request body' });
      return;
    }

    const msg = redactString(err instanceof Error ? err.message : 'Unexpected server error');
    logger.error('unhandled_api_error', { error: msg, path: req.path }, req.correlationId);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Internal server error' });
  });

  return app;
}
