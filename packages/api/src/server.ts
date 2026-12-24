import 'dotenv/config';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createStorageRepository } from './db/factory.js';
import { StructuredLogger } from './security/logger.js';

async function start(): Promise<void> {
  const logger = new StructuredLogger();
  const config = loadConfig();
  const repo = createStorageRepository({
    driver: config.storageDriver,
    databaseUrl: config.databaseUrl,
    sqlitePath: config.sqlitePath
  });

  await repo.initialize();
  const health = await repo.ping();
  logger.info('database_initialized', { driver: health.driver, connected: health.connected });

  if (config.nodeEnv === 'development' && config.storageDriver === 'sqlite') {
    logger.warn('running_with_local_sqlite_dev_fallback', {
      note: 'Configure STORAGE_DRIVER=postgres and DATABASE_URL for Supabase/Neon cloud persistence.'
    });
  }

  const app = createApp({ config, repo, logger });
  const server = app.listen(config.port, '127.0.0.1', () => {
    logger.info('autotube_api_listening', { port: config.port, env: config.nodeEnv });
  });

  const shutdown = async (signal: string) => {
    logger.info('shutting_down', { signal });
    server.close(async () => {
      await repo.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('Failed to start AutoTube Cloud API:', err instanceof Error ? err.message : err);
  process.exit(1);
});
