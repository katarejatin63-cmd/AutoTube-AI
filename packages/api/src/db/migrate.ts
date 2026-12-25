import 'dotenv/config';
import { redactString } from '@autotube/shared';
import { loadConfig } from '../config.js';
import { createStorageRepository } from './factory.js';

async function main() {
  const cfg = loadConfig();
  const repo = createStorageRepository({
    driver: cfg.storageDriver,
    nodeEnv: cfg.nodeEnv,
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
  console.error('Migration failed:', redactString(err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
