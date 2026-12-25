import 'dotenv/config';
import { redactString } from '@autotube/shared';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createStorageRepository } from './db/factory.js';
import { StructuredLogger } from './security/logger.js';

async function start(): Promise<void> {
  const logger = new StructuredLogger();
  const config = loadConfig();
  const repo = createStorageRepository({
    driver: config.storageDriver,
    nodeEnv: config.nodeEnv,
    databaseUrl: config.databaseUrl,
    sqlitePath: config.sqlitePath
  });

  await repo.initialize();
  const health = await repo.ping();
  logger.info('database_initialized', {
    driver: health.driver,
    connected: health.connected,
    env: config.nodeEnv
  });

  if (!health.connected) {
    throw new Error(`Database ping failed on startup: ${health.error ?? 'unknown error'}`);
  }

  if (config.storageDriver === 'sqlite') {
    logger.warn('running_with_local_sqlite_dev_fallback', {
      note: 'SQLite is permitted only in development/test. Production requires STORAGE_DRIVER=postgres and DATABASE_URL.'
    });
  }

  const app = createApp({ config, repo, logger });
  const server = app.listen(config.port, config.host, () => {
    logger.info('autotube_api_listening', {
      host: config.host,
      port: config.port,
      env: config.nodeEnv
    });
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
  console.error('Failed to start AutoTube Cloud API:', redactString(err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
