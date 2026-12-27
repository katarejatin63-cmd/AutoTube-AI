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
import { StructuredLogger } from './security/logger.js';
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

  app.use(attachCorrelationAndLogging(logger));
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
          callback(null, true);
          return;
        }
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
  app.use('/api/', globalLimiter);

  app.get(
    '/api/health',
    asyncRoute(async (_req, res) => {
      const dbHealth = await repo.ping();
      const body: HealthStatusResponse = {
        status: dbHealth.connected ? 'ok' : 'degraded',
        service: 'autotube-cloud-api',
        version: '0.1.0',
        database: dbHealth,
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
    createMediaRouter({
      config,
      repo,
      logger,
      storage: storageAdapter,
      providers: mediaProviders
    })
  );
  app.use('/api/v1/skills', createSkillsRouter({ config, repo, logger, skillFetchImpl, gateway: aiGateway }));
  app.use('/api/v1/youtube', createYoutubeRouter(repo, logger, youtubeService));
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
    createPrivacyRouter({ repo, logger, youtubeService, storage: storageAdapter })
  );
  app.use(
    '/api/v1/publishing',
    createPublishingRouter({ repo, logger, youtubeService, uploadProvider })
  );
  app.use('/api/v1/tasks', createTasksRouter(repo, logger));
  app.use('/api/v1/renders', createRendersRouter({ repo, logger, storage: storageAdapter }));
  app.use('/api/v1/workers', createWorkersRouter(config, repo, logger, storageAdapter, uploadProvider));
  app.use('/api/v1/scheduler', createSchedulerRouter(config, repo, logger, storageAdapter));
  app.use('/api/v1/shield', createShieldRouter(repo, logger));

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
