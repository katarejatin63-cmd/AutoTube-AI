import 'dotenv/config';
import { loadConfig } from '../config.js';
import { createStorageRepository } from './factory.js';

async function main() {
  const cfg = loadConfig();
  const repo = createStorageRepository({
    driver: cfg.storageDriver,
    databaseUrl: cfg.databaseUrl,
    sqlitePath: cfg.sqlitePath
  });
  await repo.initialize();
  const health = await repo.ping();
  console.log(JSON.stringify({ event: 'migration_complete', health }));
  await repo.close();
  if (!health.connected) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Migration failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
