import fs from 'node:fs/promises';
import type { FfprobeQaCheck, FfprobeQaReport, RenderManifest } from '@autotube/shared';
import { executeFfprobeArgs } from './FFmpegExecutor.js';
import { computeFileSha256 } from './RenderOutputManager.js';

function parseFrameRate(raw?: string): number {
  if (!raw) return 0;
  if (raw.includes('/')) {
    const [num, den] = raw.split('/').map((s) => Number.parseFloat(s));
    if (num && den && den > 0) return Number((num / den).toFixed(2));
  }
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? Number(parsed.toFixed(2)) : 0;
}

function formatAspectRatio(width: number, height: number): string {
  if (width <= 0 || height <= 0) return '0:0';
  const r = width / height;
  if (Math.abs(r - 16 / 9) <= 0.05) return '16:9';
  if (Math.abs(r - 9 / 16) <= 0.05) return '9:16';
  return `${width}:${height}`;
}

export async function validateRenderedVideoWithFfprobe(params: {
  workDir: string;
  fileName: string;
  fullPath: string;
  manifest: RenderManifest;
  subtitleFontResolved?: string | null;
  hindiFontVerified?: boolean;
}): Promise<FfprobeQaReport> {
  const checks: FfprobeQaCheck[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const probedAt = new Date().toISOString();

  const record = (name: string, passed: boolean, expected: string, actual: string, message: string) => {
    checks.push({ name, passed, expected, actual, message });
    if (!passed) errors.push(`${name}: ${message} (expected=${expected}, actual=${actual})`);
  };

  let sizeBytes = 0;
  let sha256: string | null = null;
  try {
    const stat = await fs.stat(params.fullPath);
    sizeBytes = stat.size;
    record('file_exists', stat.size > 0, '> 0 bytes', `${stat.size} bytes`, 'Rendered MP4 must exist and be non-empty');
    if (stat.size > 0) {
      const hashInfo = await computeFileSha256(params.fullPath);
      sha256 = hashInfo.sha256;
    }
  } catch {
    record('file_exists', false, 'file present', 'missing', 'Rendered MP4 file does not exist');
    return {
      passed: false,
      fileExists: false,
      sizeBytes: 0,
      containerFormat: null,
      hasVideoStream: false,
      hasAudioStream: false,
      videoCodec: null,
      audioCodec: null,
      width: 0,
      height: 0,
      aspectRatio: '0:0',
      fps: 0,
      durationSec: 0,
      audioDurationSec: null,
      avSyncDriftSec: null,
      expectedWidth: params.manifest.resolution.width,
      expectedHeight: params.manifest.resolution.height,
      expectedDurationSec: params.manifest.totalExpectedDurationSec,
      durationDriftSec: -params.manifest.totalExpectedDurationSec,
      subtitleExpected: Boolean(params.manifest.subtitles.subtitleAssetId && params.manifest.subtitles.burnIn),
      subtitleFontResolved: params.subtitleFontResolved ?? null,
      subtitleLanguage: params.manifest.subtitles.language,
      hindiFontVerified: Boolean(params.hindiFontVerified),
      sha256: null,
      checks,
      errors,
      warnings,
      probedAt
    };
  }

  record(
    'output_size_limit',
    sizeBytes <= params.manifest.resourceLimits.maxOutputBytes,
    `<= ${params.manifest.resourceLimits.maxOutputBytes} bytes`,
    `${sizeBytes} bytes`,
    'Output size must stay within configured profile/storage limit'
  );

  let rawProbe = '';
  try {
    rawProbe = await executeFfprobeArgs({
      cwd: params.workDir,
      args: ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', params.fileName]
    });
  } catch (err) {
    record('ffprobe_readable', false, 'valid media', 'unreadable', err instanceof Error ? err.message : 'FFprobe failed');
    return {
      passed: false,
      fileExists: true,
      sizeBytes,
      containerFormat: null,
      hasVideoStream: false,
      hasAudioStream: false,
      videoCodec: null,
      audioCodec: null,
      width: 0,
      height: 0,
      aspectRatio: '0:0',
      fps: 0,
      durationSec: 0,
      audioDurationSec: null,
      avSyncDriftSec: null,
      expectedWidth: params.manifest.resolution.width,
      expectedHeight: params.manifest.resolution.height,
      expectedDurationSec: params.manifest.totalExpectedDurationSec,
      durationDriftSec: -params.manifest.totalExpectedDurationSec,
      subtitleExpected: Boolean(params.manifest.subtitles.subtitleAssetId && params.manifest.subtitles.burnIn),
      subtitleFontResolved: params.subtitleFontResolved ?? null,
      subtitleLanguage: params.manifest.subtitles.language,
      hindiFontVerified: Boolean(params.hindiFontVerified),
      sha256,
      checks,
      errors,
      warnings,
      probedAt
    };
  }

  const parsed = JSON.parse(rawProbe) as {
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
      duration?: string;
    }>;
    format?: { format_name?: string; duration?: string };
  };

  const streams = parsed.streams ?? [];
  const video = streams.find((s) => s.codec_type === 'video');
  const audio = streams.find((s) => s.codec_type === 'audio');
  const containerFormat = parsed.format?.format_name ?? null;
  const durationSec = Number(Number.parseFloat(parsed.format?.duration ?? '0').toFixed(2));
  const videoDurationSec = video?.duration ? Number.parseFloat(video.duration) : durationSec;
  const audioDurationSec = audio?.duration ? Number(Number.parseFloat(audio.duration).toFixed(2)) : null;
  const width = video?.width ?? 0;
  const height = video?.height ?? 0;
  const fps = parseFrameRate(video?.avg_frame_rate && video.avg_frame_rate !== '0/0' ? video.avg_frame_rate : video?.r_frame_rate);
  const aspectRatio = formatAspectRatio(width, height);
  const avSyncDriftSec = audioDurationSec !== null ? Number(Math.abs(videoDurationSec - audioDurationSec).toFixed(2)) : null;
  const durationDriftSec = Number((durationSec - params.manifest.totalExpectedDurationSec).toFixed(2));

  record(
    'container_mp4',
    Boolean(containerFormat && containerFormat.includes('mp4')),
    'mp4',
    containerFormat ?? 'none',
    'Output container must be MP4'
  );
  record('video_stream', Boolean(video), 'present', video ? 'present' : 'missing', 'Video stream required');
  record(
    'video_codec',
    video?.codec_name === 'h264',
    'h264',
    video?.codec_name ?? 'missing',
    'Video codec must be H.264'
  );

  const audioRequired = !params.manifest.audio.allowSilentPreview || params.manifest.scenes.some((s) => s.audioAssetId) || Boolean(params.manifest.audio.backgroundMusicAssetId);
  if (audioRequired) {
    record('audio_stream', Boolean(audio), 'present', audio ? 'present' : 'missing', 'Audio stream required');
    record(
      'audio_codec',
      audio?.codec_name === 'aac',
      'aac',
      audio?.codec_name ?? 'missing',
      'Audio codec must be AAC'
    );
  }

  record(
    'resolution',
    width === params.manifest.resolution.width && height === params.manifest.resolution.height,
    `${params.manifest.resolution.width}x${params.manifest.resolution.height}`,
    `${width}x${height}`,
    'Output resolution must match RenderManifest'
  );

  const expectedAspect = params.manifest.format === 'landscape' ? '16:9' : '9:16';
  record('aspect_ratio', aspectRatio === expectedAspect, expectedAspect, aspectRatio, 'Aspect ratio must match format');

  record(
    'fps',
    Math.abs(fps - params.manifest.fps) <= 1.0,
    `${params.manifest.fps} fps`,
    `${fps} fps`,
    'Frame rate must match RenderManifest'
  );

  const maxDurDrift = Math.max(0.75, params.manifest.totalExpectedDurationSec * 0.12);
  record(
    'duration_match',
    Math.abs(durationDriftSec) <= maxDurDrift,
    `${params.manifest.totalExpectedDurationSec}s (±${maxDurDrift.toFixed(2)}s)`,
    `${durationSec}s`,
    'Output duration must match RenderManifest'
  );

  if (avSyncDriftSec !== null) {
    record(
      'av_sync',
      avSyncDriftSec <= 0.6,
      '<= 0.60s drift',
      `${avSyncDriftSec.toFixed(2)}s drift`,
      'Audio and video stream durations must remain synchronized'
    );
  }

  if (params.manifest.subtitles.subtitleAssetId && params.manifest.subtitles.burnIn && !params.subtitleFontResolved) {
    warnings.push('Subtitle font resolution metadata was absent during FFprobe check.');
  }

  return {
    passed: errors.length === 0,
    fileExists: true,
    sizeBytes,
    containerFormat,
    hasVideoStream: Boolean(video),
    hasAudioStream: Boolean(audio),
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    width,
    height,
    aspectRatio,
    fps,
    durationSec,
    audioDurationSec,
    avSyncDriftSec,
    expectedWidth: params.manifest.resolution.width,
    expectedHeight: params.manifest.resolution.height,
    expectedDurationSec: params.manifest.totalExpectedDurationSec,
    durationDriftSec,
    subtitleExpected: Boolean(params.manifest.subtitles.subtitleAssetId && params.manifest.subtitles.burnIn),
    subtitleFontResolved: params.subtitleFontResolved ?? null,
    subtitleLanguage: params.manifest.subtitles.language,
    hindiFontVerified: Boolean(params.hindiFontVerified),
    sha256,
    checks,
    errors,
    warnings,
    probedAt
  };
}
