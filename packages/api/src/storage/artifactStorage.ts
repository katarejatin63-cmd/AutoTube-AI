import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { StorageAssetCategory } from '@autotube/shared';
import type { AppConfig } from '../config.js';
import type { StorageObjectRecord, StorageRepository } from '../db/types.js';

export const SUPABASE_FREE_MAX_FILE_BYTES = 50 * 1024 * 1024;
export const SUPABASE_FREE_SAFE_TOTAL_BYTES = 900 * 1024 * 1024;
export const B2_FREE_SAFE_TOTAL_BYTES = 9 * 1024 * 1024 * 1024;

export const DEFAULT_CATEGORY_TTL_HOURS: Record<StorageAssetCategory, number> = {
  temp_asset: 24,
  rendered_video: 24 * 7,
  video_preview: 24 * 14,
  thumbnail: 24 * 30,
  audio_asset: 24 * 14,
  visual_asset: 24 * 30,
  subtitle_asset: 24 * 30
};

export interface PutArtifactInput {
  category: StorageAssetCategory;
  objectKey: string;
  data: Buffer;
  mimeType: string;
  taskId?: string | null;
  projectId?: string | null;
  ttlHours?: number;
}

export interface CleanupReport {
  scanned: number;
  deleted: number;
  errors: string[];
}

export interface ArtifactStorageAdapter {
  readonly providerName: string;
  readonly maxSingleFileBytes: number;
  readonly maxTotalBytes: number;
  putObject(input: PutArtifactInput): Promise<StorageObjectRecord>;
  readObject(objectKey: string): Promise<Buffer>;
  deleteObject(objectKey: string): Promise<void>;
  runCleanup(nowIso?: string): Promise<CleanupReport>;
}

function normalizeObjectKey(rawKey: string): string {
  const cleaned = rawKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || !/^[a-zA-Z0-9/_\-.]+$/.test(cleaned)) {
    throw new Error(`Unsafe storage object key rejected: ${rawKey}`);
  }
  return cleaned;
}

function encodeB2Path(cleanKey: string): string {
  return cleanKey
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function computeExpiryIso(category: StorageAssetCategory, ttlHours?: number): string {
  const hours = ttlHours ?? DEFAULT_CATEGORY_TTL_HOURS[category];
  return new Date(Date.now() + hours * 3600_000).toISOString();
}

async function assertWithinTotalQuota(
  repo: StorageRepository,
  providerName: string,
  incomingBytes: number,
  maxTotalBytes: number
): Promise<void> {
  const currentUsage = await repo.getActiveStorageUsageBytes(providerName);
  if (currentUsage + incomingBytes > maxTotalBytes) {
    throw new Error(
      `Zero-cost storage quota exceeded for ${providerName}: ${currentUsage + incomingBytes} > ${maxTotalBytes} bytes`
    );
  }
}

export class LocalTempArtifactStorage implements ArtifactStorageAdapter {
  public readonly providerName = 'local_temp';
  public readonly maxSingleFileBytes = 500 * 1024 * 1024;
  public readonly maxTotalBytes: number;
  private readonly rootDir: string;
  private readonly repo: StorageRepository;

  constructor(rootDir: string, repo: StorageRepository, maxTotalBytes = 900 * 1024 * 1024) {
    this.rootDir = path.resolve(rootDir);
    this.repo = repo;
    this.maxTotalBytes = maxTotalBytes;
  }

  private resolveSafePath(objectKey: string): string {
    const cleanKey = normalizeObjectKey(objectKey);
    const resolved = path.resolve(this.rootDir, cleanKey);
    if (!resolved.startsWith(this.rootDir + path.sep)) {
      throw new Error('Path traversal outside artifact storage root rejected');
    }
    return resolved;
  }

  async putObject(input: PutArtifactInput): Promise<StorageObjectRecord> {
    if (input.data.byteLength > this.maxSingleFileBytes) {
      throw new Error(`File exceeds local_temp single-file limit (${this.maxSingleFileBytes} bytes)`);
    }
    await assertWithinTotalQuota(this.repo, this.providerName, input.data.byteLength, this.maxTotalBytes);

    const cleanKey = normalizeObjectKey(input.objectKey);
    const targetPath = this.resolveSafePath(cleanKey);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, input.data);

    const checksumSha256 = crypto.createHash('sha256').update(input.data).digest('hex');
    return this.repo.recordStorageObject({
      taskId: input.taskId ?? null,
      projectId: input.projectId ?? null,
      category: input.category,
      provider: this.providerName,
      objectKey: cleanKey,
      sizeBytes: input.data.byteLength,
      mimeType: input.mimeType,
      checksumSha256,
      expiresAt: computeExpiryIso(input.category, input.ttlHours)
    });
  }

  async readObject(objectKey: string): Promise<Buffer> {
    const targetPath = this.resolveSafePath(objectKey);
    return fs.readFile(targetPath);
  }

  async deleteObject(objectKey: string): Promise<void> {
    const cleanKey = normalizeObjectKey(objectKey);
    const targetPath = this.resolveSafePath(cleanKey);
    await fs.rm(targetPath, { force: true });
    const record = await this.repo.getStorageObjectByKey(cleanKey);
    if (record && !record.deletedAt) {
      await this.repo.markStorageObjectDeleted(record.id, new Date().toISOString());
    }
  }

  async runCleanup(nowIso = new Date().toISOString()): Promise<CleanupReport> {
    const expired = await this.repo.listExpiredStorageObjects(nowIso);
    let deleted = 0;
    const errors: string[] = [];

    for (const item of expired) {
      if (item.provider !== this.providerName) continue;
      try {
        await this.deleteObject(item.objectKey);
        deleted += 1;
      } catch (err) {
        errors.push(`${item.objectKey}: ${err instanceof Error ? err.message : 'delete failed'}`);
      }
    }
    return { scanned: expired.length, deleted, errors };
  }
}

export class SupabaseArtifactStorage implements ArtifactStorageAdapter {
  public readonly providerName = 'supabase';
  public readonly maxSingleFileBytes = SUPABASE_FREE_MAX_FILE_BYTES;
  public readonly maxTotalBytes: number;
  private readonly url: string | null;
  private readonly serviceKey: string | null;
  private readonly bucket: string;
  private readonly repo: StorageRepository;

  constructor(
    options: { url: string | null; serviceKey: string | null; bucket: string; maxTotalBytes?: number },
    repo: StorageRepository
  ) {
    this.url = options.url;
    this.serviceKey = options.serviceKey;
    this.bucket = options.bucket;
    this.maxTotalBytes = Math.min(options.maxTotalBytes ?? SUPABASE_FREE_SAFE_TOTAL_BYTES, SUPABASE_FREE_SAFE_TOTAL_BYTES);
    this.repo = repo;
  }

  private assertConfigured(): { url: string; serviceKey: string } {
    if (!this.url || !this.serviceKey) {
      throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for Supabase artifact storage');
    }
    return { url: this.url.replace(/\/$/, ''), serviceKey: this.serviceKey };
  }

  async putObject(input: PutArtifactInput): Promise<StorageObjectRecord> {
    if (input.data.byteLength > this.maxSingleFileBytes) {
      throw new Error(
        `File size (${input.data.byteLength} bytes) exceeds Supabase Free 50 MB single-file upload limit (${this.maxSingleFileBytes} bytes)`
      );
    }
    await assertWithinTotalQuota(this.repo, this.providerName, input.data.byteLength, this.maxTotalBytes);

    const cleanKey = normalizeObjectKey(input.objectKey);
    const { url, serviceKey } = this.assertConfigured();
    const res = await fetch(`${url}/storage/v1/object/${this.bucket}/${cleanKey}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': input.mimeType,
        'x-upsert': 'true'
      },
      body: new Uint8Array(input.data),
      signal: AbortSignal.timeout(30_000)
    });
    if (!res.ok) {
      throw new Error(`Supabase storage upload failed (${res.status})`);
    }

    const checksumSha256 = crypto.createHash('sha256').update(input.data).digest('hex');
    return this.repo.recordStorageObject({
      taskId: input.taskId ?? null,
      projectId: input.projectId ?? null,
      category: input.category,
      provider: this.providerName,
      objectKey: cleanKey,
      sizeBytes: input.data.byteLength,
      mimeType: input.mimeType,
      checksumSha256,
      expiresAt: computeExpiryIso(input.category, input.ttlHours)
    });
  }

  async readObject(objectKey: string): Promise<Buffer> {
    const cleanKey = normalizeObjectKey(objectKey);
    const { url, serviceKey } = this.assertConfigured();
    const res = await fetch(`${url}/storage/v1/object/authenticated/${this.bucket}/${cleanKey}`, {
      headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
      signal: AbortSignal.timeout(30_000)
    });
    if (!res.ok) throw new Error(`Supabase storage download failed (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }

  async deleteObject(objectKey: string): Promise<void> {
    const cleanKey = normalizeObjectKey(objectKey);
    const { url, serviceKey } = this.assertConfigured();
    const res = await fetch(`${url}/storage/v1/object/${this.bucket}/${cleanKey}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
      signal: AbortSignal.timeout(30_000)
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`Supabase storage delete failed (${res.status})`);
    }
    const record = await this.repo.getStorageObjectByKey(cleanKey);
    if (record && !record.deletedAt) {
      await this.repo.markStorageObjectDeleted(record.id, new Date().toISOString());
    }
  }

  async runCleanup(nowIso = new Date().toISOString()): Promise<CleanupReport> {
    const expired = await this.repo.listExpiredStorageObjects(nowIso);
    let deleted = 0;
    const errors: string[] = [];
    for (const item of expired) {
      if (item.provider !== this.providerName) continue;
      try {
        await this.deleteObject(item.objectKey);
        deleted += 1;
      } catch (err) {
        errors.push(`${item.objectKey}: ${err instanceof Error ? err.message : 'delete failed'}`);
      }
    }
    return { scanned: expired.length, deleted, errors };
  }
}

export class BackblazeB2ArtifactStorage implements ArtifactStorageAdapter {
  public readonly providerName = 'backblaze_b2';
  public readonly maxSingleFileBytes = 2 * 1024 * 1024 * 1024;
  public readonly maxTotalBytes: number;
  private readonly keyId: string | null;
  private readonly appKey: string | null;
  private readonly bucketId: string | null;
  private readonly bucketName: string | null;
  private readonly repo: StorageRepository;

  constructor(
    options: {
      keyId: string | null;
      appKey: string | null;
      bucketId: string | null;
      bucketName: string | null;
      maxTotalBytes?: number;
    },
    repo: StorageRepository
  ) {
    this.keyId = options.keyId;
    this.appKey = options.appKey;
    this.bucketId = options.bucketId;
    this.bucketName = options.bucketName;
    this.maxTotalBytes = Math.min(options.maxTotalBytes ?? B2_FREE_SAFE_TOTAL_BYTES, B2_FREE_SAFE_TOTAL_BYTES);
    this.repo = repo;
  }

  private async authorize(): Promise<{
    apiUrl: string;
    downloadUrl: string;
    authorizationToken: string;
    bucketId: string;
    bucketName: string;
  }> {
    if (!this.keyId || !this.appKey || !this.bucketId || !this.bucketName) {
      throw new Error('B2_KEY_ID, B2_APPLICATION_KEY, B2_BUCKET_ID, and B2_BUCKET_NAME are required');
    }
    const creds = Buffer.from(`${this.keyId}:${this.appKey}`, 'utf8').toString('base64');
    const res = await fetch('https://api.backblazeb2.com/b2api/v2/b2_authorize_account', {
      headers: { Authorization: `Basic ${creds}` },
      signal: AbortSignal.timeout(30_000)
    });
    if (!res.ok) throw new Error(`Backblaze B2 auth failed (${res.status})`);
    const body = (await res.json()) as {
      apiUrl: string;
      downloadUrl: string;
      authorizationToken: string;
    };
    return {
      ...body,
      bucketId: this.bucketId,
      bucketName: this.bucketName
    };
  }

  async putObject(input: PutArtifactInput): Promise<StorageObjectRecord> {
    if (input.data.byteLength > this.maxSingleFileBytes) {
      throw new Error(`File exceeds Backblaze B2 single-file guard (${this.maxSingleFileBytes} bytes)`);
    }
    await assertWithinTotalQuota(this.repo, this.providerName, input.data.byteLength, this.maxTotalBytes);

    const cleanKey = normalizeObjectKey(input.objectKey);
    const encodedKey = encodeB2Path(cleanKey);
    const auth = await this.authorize();
    const uploadUrlRes = await fetch(`${auth.apiUrl}/b2api/v2/b2_get_upload_url`, {
      method: 'POST',
      headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ bucketId: auth.bucketId }),
      signal: AbortSignal.timeout(30_000)
    });
    if (!uploadUrlRes.ok) throw new Error(`B2 get_upload_url failed (${uploadUrlRes.status})`);
    const uploadTarget = (await uploadUrlRes.json()) as { uploadUrl: string; authorizationToken: string };

    const sha1 = crypto.createHash('sha1').update(input.data).digest('hex');
    const sha256 = crypto.createHash('sha256').update(input.data).digest('hex');
    const putRes = await fetch(uploadTarget.uploadUrl, {
      method: 'POST',
      headers: {
        Authorization: uploadTarget.authorizationToken,
        'X-Bz-File-Name': encodedKey,
        'Content-Type': input.mimeType,
        'Content-Length': String(input.data.byteLength),
        'X-Bz-Content-Sha1': sha1
      },
      body: new Uint8Array(input.data),
      signal: AbortSignal.timeout(60_000)
    });
    if (!putRes.ok) throw new Error(`B2 upload failed (${putRes.status})`);

    return this.repo.recordStorageObject({
      taskId: input.taskId ?? null,
      projectId: input.projectId ?? null,
      category: input.category,
      provider: this.providerName,
      objectKey: cleanKey,
      sizeBytes: input.data.byteLength,
      mimeType: input.mimeType,
      checksumSha256: sha256,
      expiresAt: computeExpiryIso(input.category, input.ttlHours)
    });
  }

  async readObject(objectKey: string): Promise<Buffer> {
    const cleanKey = normalizeObjectKey(objectKey);
    const auth = await this.authorize();
    const res = await fetch(`${auth.downloadUrl}/file/${auth.bucketName}/${encodeB2Path(cleanKey)}`, {
      headers: { Authorization: auth.authorizationToken },
      signal: AbortSignal.timeout(60_000)
    });
    if (!res.ok) throw new Error(`B2 download failed (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }

  async deleteObject(objectKey: string): Promise<void> {
    const cleanKey = normalizeObjectKey(objectKey);
    const auth = await this.authorize();
    const listRes = await fetch(`${auth.apiUrl}/b2api/v2/b2_list_file_names`, {
      method: 'POST',
      headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ bucketId: auth.bucketId, prefix: cleanKey, maxFileCount: 10 }),
      signal: AbortSignal.timeout(30_000)
    });
    if (listRes.ok) {
      const listBody = (await listRes.json()) as {
        files: Array<{ fileId: string; fileName: string }>;
      };
      for (const file of listBody.files) {
        if (file.fileName === cleanKey) {
          await fetch(`${auth.apiUrl}/b2api/v2/b2_delete_file_version`, {
            method: 'POST',
            headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileName: file.fileName, fileId: file.fileId }),
            signal: AbortSignal.timeout(30_000)
          });
        }
      }
    }
    const record = await this.repo.getStorageObjectByKey(cleanKey);
    if (record && !record.deletedAt) {
      await this.repo.markStorageObjectDeleted(record.id, new Date().toISOString());
    }
  }

  async runCleanup(nowIso = new Date().toISOString()): Promise<CleanupReport> {
    const expired = await this.repo.listExpiredStorageObjects(nowIso);
    let deleted = 0;
    const errors: string[] = [];
    for (const item of expired) {
      if (item.provider !== this.providerName) continue;
      try {
        await this.deleteObject(item.objectKey);
        deleted += 1;
      } catch (err) {
        errors.push(`${item.objectKey}: ${err instanceof Error ? err.message : 'delete failed'}`);
      }
    }
    return { scanned: expired.length, deleted, errors };
  }
}

export class UnconfiguredCloudStorageAdapter implements ArtifactStorageAdapter {
  public readonly providerName = 'unconfigured_cloud_storage';
  public readonly maxSingleFileBytes = 0;
  public readonly maxTotalBytes = 0;

  async putObject(): Promise<StorageObjectRecord> {
    throw new Error('CLOUD_STORAGE_NOT_CONFIGURED: Configure supabase or backblaze_b2 private storage in production (local_temp is prohibited on Cloudflare Workers).');
  }
  async readObject(): Promise<Buffer> {
    throw new Error('CLOUD_STORAGE_NOT_CONFIGURED: Private cloud storage adapter is not configured.');
  }
  async deleteObject(): Promise<void> {
    throw new Error('CLOUD_STORAGE_NOT_CONFIGURED: Private cloud storage adapter is not configured.');
  }
  async runCleanup(): Promise<CleanupReport> {
    return { scanned: 0, deleted: 0, errors: ['CLOUD_STORAGE_NOT_CONFIGURED'] };
  }
}

export function createArtifactStorageAdapter(
  config: AppConfig,
  repo: StorageRepository
): ArtifactStorageAdapter {
  switch (config.artifactStorage.provider) {
    case 'supabase':
      return new SupabaseArtifactStorage(
        {
          url: config.artifactStorage.supabaseUrl,
          serviceKey: config.artifactStorage.supabaseServiceKey,
          bucket: config.artifactStorage.supabaseBucket,
          maxTotalBytes: config.artifactStorage.maxTotalBytes
        },
        repo
      );
    case 'backblaze_b2':
      return new BackblazeB2ArtifactStorage(
        {
          keyId: config.artifactStorage.b2KeyId,
          appKey: config.artifactStorage.b2AppKey,
          bucketId: config.artifactStorage.b2BucketId,
          bucketName: config.artifactStorage.b2BucketName,
          maxTotalBytes: config.artifactStorage.maxTotalBytes
        },
        repo
      );
    case 'local_temp':
    default:
      if (config.nodeEnv === 'production') {
        return new UnconfiguredCloudStorageAdapter();
      }
      return new LocalTempArtifactStorage(
        config.artifactStorage.localRoot,
        repo,
        config.artifactStorage.maxTotalBytes
      );
  }
}
