import {
  RENDER_PROFILES,
  RenderManifestSchema,
  type CreateRenderJobInput,
  type MediaAssetOrigin,
  type MediaAssetRecord,
  type RenderJobRecord,
  type RenderManifest,
  type RenderOutputOrigin,
  type RenderSceneSpec
} from '@autotube/shared';
import type { StorageRepository } from '../db/types.js';
import type { ArtifactStorageAdapter } from '../storage/artifactStorage.js';

function deriveOutputOrigin(origins: MediaAssetOrigin[]): RenderOutputOrigin {
  const unique = new Set(origins.filter((o) => o !== 'UNAVAILABLE'));
  if (unique.size === 0) return 'OWNER_UPLOADED';
  if (unique.size === 1) {
    const only = Array.from(unique)[0]!;
    if (only === 'ORIGINAL_FIXTURE') return 'ORIGINAL_FIXTURE';
    if (only === 'OWNER_UPLOADED') return 'OWNER_UPLOADED';
    if (only === 'EXTERNAL_LICENSED') return 'EXTERNAL_LICENSED';
    if (only === 'AI_GENERATED') return 'AI_GENERATED';
  }
  if (unique.has('ORIGINAL_FIXTURE')) return 'ORIGINAL_FIXTURE';
  return 'MIXED_SOURCE';
}

function isAspectCompatible(width: number, height: number, format: 'landscape' | 'vertical'): boolean {
  const ratio = width / height;
  return format === 'landscape' ? Math.abs(ratio - 16 / 9) <= 0.05 : Math.abs(ratio - 9 / 16) <= 0.05;
}

export function buildServerRenderManifest(params: {
  channelId: string;
  input: CreateRenderJobInput;
  assetsById: Map<string, MediaAssetRecord>;
}): { manifest: RenderManifest; inputAssetIds: string[] } {
  const profileSpec = RENDER_PROFILES[params.input.profile];
  const defaultRes = params.input.format === 'landscape' ? profileSpec.landscape : profileSpec.vertical;
  const resolution = params.input.resolution ?? defaultRes;

  if (resolution.width % 2 !== 0 || resolution.height % 2 !== 0) {
    throw new Error('INVALID_MANIFEST: Resolution dimensions must be even integers for H.264 yuv420p');
  }
  if (!isAspectCompatible(resolution.width, resolution.height, params.input.format)) {
    throw new Error(
      `INVALID_MANIFEST: Resolution ${resolution.width}x${resolution.height} does not match ${params.input.format} format`
    );
  }
  if (resolution.width > defaultRes.width || resolution.height > defaultRes.height) {
    throw new Error(
      `RESOURCE_LIMIT_EXCEEDED: Resolution ${resolution.width}x${resolution.height} exceeds ${profileSpec.name.toUpperCase()} max ${defaultRes.width}x${defaultRes.height}`
    );
  }

  const ordered = [...params.input.scenes].sort((a, b) => a.order - b.order);
  const origins: MediaAssetOrigin[] = [];
  const inputAssetIds = new Set<string>();
  let hasNarration = false;
  let totalRawSec = 0;
  let totalOverlapSec = 0;

  const builtScenes: RenderSceneSpec[] = ordered.map((scene, idx) => {
    const visual = params.assetsById.get(scene.visualAssetId);
    if (!visual || visual.mediaType !== 'visual' || visual.validationStatus !== 'valid' || visual.status !== 'ready') {
      throw new Error(`INVALID_ASSET_REFERENCE: Scene "${scene.sceneId}" references missing or invalid visual asset`);
    }
    if (visual.sizeBytes > profileSpec.maxInputAssetBytes) {
      throw new Error(`RESOURCE_LIMIT_EXCEEDED: Visual asset ${visual.id} exceeds profile input cap`);
    }
    inputAssetIds.add(visual.id);
    origins.push(visual.origin);

    if (scene.audioAssetId) {
      const audio = params.assetsById.get(scene.audioAssetId);
      if (!audio || audio.mediaType !== 'audio' || audio.validationStatus !== 'valid' || audio.status !== 'ready') {
        throw new Error(`INVALID_ASSET_REFERENCE: Scene "${scene.sceneId}" references missing or invalid audio asset`);
      }
      if (audio.sizeBytes > profileSpec.maxInputAssetBytes) {
        throw new Error(`RESOURCE_LIMIT_EXCEEDED: Audio asset ${audio.id} exceeds profile input cap`);
      }
      inputAssetIds.add(audio.id);
      origins.push(audio.origin);
      hasNarration = true;
    }

    const maxTrans = Math.min(scene.transitionDurationSec, scene.durationSec * 0.35);
    const transDur = scene.transition === 'none' ? 0 : Number(maxTrans.toFixed(2));
    totalRawSec += scene.durationSec;
    if (idx > 0 && scene.transition === 'crossfade' && transDur > 0) {
      totalOverlapSec += transDur;
    }

    return {
      sceneId: scene.sceneId,
      order: idx,
      visualAssetId: scene.visualAssetId,
      audioAssetId: scene.audioAssetId ?? null,
      durationSec: scene.durationSec,
      motion: scene.motion,
      onScreenText: scene.onScreenText ?? null,
      transition: scene.transition,
      transitionDurationSec: transDur,
      subtitleRef: scene.subtitleRef ?? null,
      assetOrigin: visual.origin
    };
  });

  if (!hasNarration && !params.input.audio.allowSilentPreview) {
    throw new Error(
      'MISSING_NARRATION: At least one valid narration/audio asset is required unless allowSilentPreview is explicitly enabled'
    );
  }

  if (params.input.audio.backgroundMusicAssetId) {
    const music = params.assetsById.get(params.input.audio.backgroundMusicAssetId);
    if (!music || music.mediaType !== 'audio' || music.validationStatus !== 'valid' || music.status !== 'ready') {
      throw new Error('INVALID_ASSET_REFERENCE: Background music asset missing or invalid');
    }
    inputAssetIds.add(music.id);
    origins.push(music.origin);
  }

  if (params.input.subtitles.subtitleAssetId) {
    const sub = params.assetsById.get(params.input.subtitles.subtitleAssetId);
    if (!sub || sub.mediaType !== 'subtitle' || sub.validationStatus !== 'valid' || sub.status !== 'ready') {
      throw new Error('INVALID_ASSET_REFERENCE: Subtitle asset missing or invalid');
    }
    inputAssetIds.add(sub.id);
    origins.push(sub.origin);
  }

  const totalExpectedDurationSec = Number(Math.max(1, totalRawSec - totalOverlapSec).toFixed(2));
  if (totalExpectedDurationSec > profileSpec.maxDurationSec) {
    throw new Error(
      `RESOURCE_LIMIT_EXCEEDED: Expected duration ${totalExpectedDurationSec}s exceeds ${profileSpec.name.toUpperCase()} max ${profileSpec.maxDurationSec}s`
    );
  }

  const manifest = RenderManifestSchema.parse({
    version: '1.0',
    projectId: params.input.projectId,
    channelId: params.channelId,
    storyboardId: params.input.storyboardId ?? null,
    scriptVersionId: params.input.scriptVersionId ?? null,
    format: params.input.format,
    profile: params.input.profile,
    resolution,
    fps: params.input.fps,
    scenes: builtScenes,
    audio: params.input.audio,
    subtitles: params.input.subtitles,
    branding: params.input.branding,
    thumbnail: params.input.thumbnail,
    resourceLimits: {
      maxDurationSec: profileSpec.maxDurationSec,
      maxInputAssetBytes: profileSpec.maxInputAssetBytes,
      maxOutputBytes: profileSpec.maxOutputBytes,
      timeoutSec: profileSpec.timeoutSec,
      maxConcurrentJobs: profileSpec.maxConcurrentJobs
    },
    totalExpectedDurationSec,
    outputOrigin: deriveOutputOrigin(origins)
  });

  return { manifest, inputAssetIds: Array.from(inputAssetIds) };
}

/**
 * Deletes uncommitted worker-uploaded render artifacts (MP4/poster/subtitle sidecar)
 * when a render job fails terminally, is blocked, or is cancelled without reaching READY.
 */
export async function cleanupOrphanedRenderOutputs(
  repo: StorageRepository,
  storage: ArtifactStorageAdapter | undefined,
  job: RenderJobRecord
): Promise<number> {
  if (!storage || job.state === 'READY') return 0;
  const projectAssets = await repo.listMediaAssets(job.userId, { projectId: job.projectId });
  const nowIso = new Date().toISOString();
  let removed = 0;

  for (const asset of projectAssets) {
    const taggedJobId =
      typeof asset.metadata?.renderJobId === 'string' ? asset.metadata.renderJobId : null;
    if (taggedJobId !== job.id) continue;
    await storage.deleteObject(asset.objectKey).catch(() => {});
    await repo.markMediaAssetDeleted(job.userId, asset.id, nowIso).catch(() => {});
    removed++;
  }
  return removed;
}
