import type { RuntimeEnvironment } from '../config.js';
import { PostgresRepository } from './postgresRepository.js';
import { SqliteDevRepository } from './sqliteRepository.js';
import type { StorageRepository } from './types.js';

export interface StorageConfig {
  driver: 'postgres' | 'sqlite';
  nodeEnv?: RuntimeEnvironment;
  databaseUrl?: string;
  sqlitePath?: string;
}

export function createStorageRepository(config: StorageConfig): StorageRepository {
  if (config.driver === 'postgres') {
    if (!config.databaseUrl) {
      throw new Error('DATABASE_URL is required when STORAGE_DRIVER=postgres');
    }
    return new PostgresRepository(config.databaseUrl);
  }

  if (config.nodeEnv && config.nodeEnv !== 'development' && config.nodeEnv !== 'test') {
    throw new Error(`SQLite storage repository is prohibited in NODE_ENV=${config.nodeEnv}`);
  }

  return new SqliteDevRepository(config.sqlitePath ?? './data/autotube-dev.sqlite');
}
