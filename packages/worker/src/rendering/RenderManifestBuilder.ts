import {
  RENDER_PROFILES,
  RenderManifestSchema,
  type CreateRenderJobInput,
  type MediaAssetOrigin,
  type RenderManifest,
  type RenderOutputOrigin,
  type RenderSceneSpec
} from '@autotube/shared';

export interface AssetDescriptorForManifest {
  id: string;
  mediaType: 'audio' | 'visual' | 'subtitle';
  origin: MediaAssetOrigin;
  sizeBytes: number;
  mimeType: string;
  validationStatus: 'pending' | 'valid' | 'invalid';
}

export function deriveRenderOutputOrigin(origins: MediaAssetOrigin[]): RenderOutputOrigin {
  const unique = new Set(origins.filter((o) => o !== 'UNAVAILABLE'));
  if (unique.size === 0) return 'OWNER_UPLOADED';
  if (unique.size === 1) {
    const only = Array.from(unique)[0]!;
    if (only === 'ORIGINAL_FIXTURE') return 'ORIGINAL_FIXTURE';
    if (only === 'OWNER_UPLOADED') return 'OWNER_UPLOADED';
    if (only === 'EXTERNAL_LICENSED') return 'EXTERNAL_LICENSED';
    if (only === 'AI_GENERATED') return 'AI_GENERATED';
  }
  if (unique.has('ORIGINAL_FIXTURE')) {
    return 'ORIGINAL_FIXTURE';
  }
  return 'MIXED_SOURCE';
}

function isAspectRatioCompatible(
  width: number,
  height: number,
  format: 'landscape' | 'vertical'
): boolean {
  const ratio = width / height;
  if (format === 'landscape') {
    return Math.abs(ratio - 16 / 9) <= 0.05;
  }
  return Math.abs(ratio - 9 / 16) <= 0.05;
}

export function validateAndBuildRenderManifest(params: {
  channelId: string;
  input: CreateRenderJobInput;
  assetMap: Map<string, AssetDescriptorForManifest>;
}): RenderManifest {
  const profileSpec = RENDER_PROFILES[params.input.profile];
  const defaultRes = params.input.format === 'landscape' ? profileSpec.landscape : profileSpec.vertical;
  const resolution = params.input.resolution ?? defaultRes;

  if (resolution.width % 2 !== 0 || resolution.height % 2 !== 0) {
    throw new Error('INVALID_MANIFEST: Resolution width and height must be even numbers for H.264 yuv420p');
  }
  if (!isAspectRatioCompatible(resolution.width, resolution.height, params.input.format)) {
    throw new Error(
      `INVALID_MANIFEST: Resolution ${resolution.width}x${resolution.height} does not match ${params.input.format} aspect ratio`
    );
  }
  if (resolution.width > defaultRes.width || resolution.height > defaultRes.height) {
    throw new Error(
      `RESOURCE_LIMIT_EXCEEDED: Requested resolution ${resolution.width}x${resolution.height} exceeds ${profileSpec.name.toUpperCase()} profile limit (${defaultRes.width}x${defaultRes.height})`
    );
  }

  const orderedScenes = [...params.input.scenes].sort((a, b) => a.order - b.order);
  const origins: MediaAssetOrigin[] = [];
  let hasAnyNarration = false;
  let totalRawDurationSec = 0;
  let totalOverlapSec = 0;

  const builtScenes: RenderSceneSpec[] = orderedScenes.map((scene, idx) => {
    const visual = params.assetMap.get(scene.visualAssetId);
    if (!visual || visual.mediaType !== 'visual' || visual.validationStatus !== 'valid') {
      throw new Error(`INVALID_ASSET_REFERENCE: Scene "${scene.sceneId}" references missing or invalid visual asset`);
    }
    if (visual.sizeBytes > profileSpec.maxInputAssetBytes) {
      throw new Error(
        `RESOURCE_LIMIT_EXCEEDED: Visual asset ${visual.id} exceeds ${profileSpec.name.toUpperCase()} input limit`
      );
    }
    origins.push(visual.origin);

    if (scene.audioAssetId) {
      const audio = params.assetMap.get(scene.audioAssetId);
      if (!audio || audio.mediaType !== 'audio' || audio.validationStatus !== 'valid') {
        throw new Error(`INVALID_ASSET_REFERENCE: Scene "${scene.sceneId}" references missing or invalid audio asset`);
      }
      if (audio.sizeBytes > profileSpec.maxInputAssetBytes) {
        throw new Error(
          `RESOURCE_LIMIT_EXCEEDED: Audio asset ${audio.id} exceeds ${profileSpec.name.toUpperCase()} input limit`
        );
      }
      origins.push(audio.origin);
      hasAnyNarration = true;
    }

    const maxTrans = Math.min(scene.transitionDurationSec, scene.durationSec * 0.35);
    const transDur = scene.transition === 'none' ? 0 : Number(maxTrans.toFixed(2));
    totalRawDurationSec += scene.durationSec;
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

  if (!hasAnyNarration && !params.input.audio.allowSilentPreview) {
    throw new Error(
      'MISSING_NARRATION: At least one narration/audio asset is required unless allowSilentPreview is explicitly enabled'
    );
  }

  if (params.input.audio.backgroundMusicAssetId) {
    const music = params.assetMap.get(params.input.audio.backgroundMusicAssetId);
    if (!music || music.mediaType !== 'audio' || music.validationStatus !== 'valid') {
      throw new Error('INVALID_ASSET_REFERENCE: Background music asset missing or invalid');
    }
    origins.push(music.origin);
  }

  if (params.input.subtitles.subtitleAssetId) {
    const sub = params.assetMap.get(params.input.subtitles.subtitleAssetId);
    if (!sub || sub.mediaType !== 'subtitle' || sub.validationStatus !== 'valid') {
      throw new Error('INVALID_ASSET_REFERENCE: Subtitle asset missing or invalid');
    }
    origins.push(sub.origin);
  }

  const totalExpectedDurationSec = Number(Math.max(1, totalRawDurationSec - totalOverlapSec).toFixed(2));
  if (totalExpectedDurationSec > profileSpec.maxDurationSec) {
    throw new Error(
      `RESOURCE_LIMIT_EXCEEDED: Total expected duration (${totalExpectedDurationSec}s) exceeds ${profileSpec.name.toUpperCase()} limit (${profileSpec.maxDurationSec}s)`
    );
  }

  const manifest: RenderManifest = {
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
    outputOrigin: deriveRenderOutputOrigin(origins)
  };

  return RenderManifestSchema.parse(manifest);
}

export function extractManifestInputAssetIds(manifest: RenderManifest): string[] {
  const ids = new Set<string>();
  for (const s of manifest.scenes) {
    ids.add(s.visualAssetId);
    if (s.audioAssetId) ids.add(s.audioAssetId);
  }
  if (manifest.audio.backgroundMusicAssetId) ids.add(manifest.audio.backgroundMusicAssetId);
  if (manifest.subtitles.subtitleAssetId) ids.add(manifest.subtitles.subtitleAssetId);
  return Array.from(ids);
}
