import { PostgresRepository } from './postgresRepository.js';
import { SqliteDevRepository } from './sqliteRepository.js';
import type { StorageRepository } from './types.js';

export interface StorageConfig {
  driver: 'postgres' | 'sqlite';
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
  return new SqliteDevRepository(config.sqlitePath ?? './data/autotube-dev.sqlite');
}
