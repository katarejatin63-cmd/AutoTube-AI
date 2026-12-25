import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import type { RenderJobRecord, TaskRecord, WorkerHeartbeatRecord, YoutubeUploadJobRecord } from '@autotube/shared';
import { probeFfmpegCapabilities } from './rendering/FFmpegExecutor.js';
import { executeStoryboardRender } from './rendering/RenderOrchestrator.js';
import { runSyntheticRenderTest } from './syntheticRender.js';

const execFileAsync = promisify(execFile);

export interface MediaProbeResult {
  ffmpegAvailable: boolean;
  ffmpegVersion: string | null;
  ffprobeAvailable: boolean;
}

export async function probeMediaBinaries(): Promise<MediaProbeResult> {
  const probe = async (bin: string): Promise<string | null> => {
    try {
      const { stdout } = await execFileAsync(bin, ['-version'], { timeout: 5_000, shell: false });
      const firstLine = stdout.split(/\r?\n/)[0]?.trim() ?? null;
      return firstLine || null;
    } catch {
      return null;
    }
  };

  const [ffmpegVersion, ffprobeVersion] = await Promise.all([probe('ffmpeg'), probe('ffprobe')]);
  return {
    ffmpegAvailable: Boolean(ffmpegVersion),
    ffmpegVersion,
    ffprobeAvailable: Boolean(ffprobeVersion)
  };
}

export interface WorkerCycleConfig {
  apiBaseUrl: string;
  workerSecret: string;
  workerId?: string;
  environment?: string;
  leaseSeconds?: number;
}

async function workerFetch<T>(
  config: WorkerCycleConfig,
  endpoint: string,
  body: Record<string, unknown>
): Promise<T> {
  const res = await fetch(`${config.apiBaseUrl.replace(/\/$/, '')}${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Worker-Token': config.workerSecret
    },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Worker API ${endpoint} failed (${res.status}): ${text}`);
  }
  return (await res.json()) as T;
}

async function workerDownloadAsset(
  config: WorkerCycleConfig,
  renderJobId: string,
  workerId: string,
  assetId: string
): Promise<{ data: Buffer; ext: string; sha256: string | null }> {
  const res = await fetch(
    `${config.apiBaseUrl.replace(/\/$/, '')}/api/v1/workers/render-jobs/${renderJobId}/assets/${assetId}`,
    {
      method: 'GET',
      headers: {
        'X-Worker-Token': config.workerSecret,
        'X-Worker-Id': workerId
      }
    }
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed downloading manifest asset ${assetId} (${res.status}): ${text}`);
  }
  const data = Buffer.from(await res.arrayBuffer());
  const expectedSha = res.headers.get('x-autotube-asset-sha256');
  const actualSha = crypto.createHash('sha256').update(data).digest('hex');
  if (expectedSha && expectedSha !== actualSha) {
    throw new Error(`Downloaded asset ${assetId} checksum mismatch`);
  }
  return {
    data,
    ext: res.headers.get('x-autotube-asset-ext') ?? 'bin',
    sha256: actualSha
  };
}

export async function processLeasedRenderJob(
  config: WorkerCycleConfig,
  workerId: string,
  job: RenderJobRecord,
  leaseSeconds: number
): Promise<string> {
  const sendStage = async (stageLabel: string) => {
    await workerFetch(config, `/api/v1/workers/render-jobs/${job.id}/heartbeat`, {
      workerId,
      leaseSeconds,
      stageLabel
    }).catch(() => {});
  };

  try {
    await sendStage('Downloading manifest-scoped assets');
    const visualBuffers = new Map<string, { ext: string; data: Buffer }>();
    const audioBuffers = new Map<string, { ext: string; data: Buffer }>();
    let subtitleText: string | null = null;
    let subtitleFormat: 'srt' | 'vtt' | null = null;

    const visualIds = new Set(job.manifest.scenes.map((s) => s.visualAssetId));
    const audioIds = new Set<string>();
    for (const s of job.manifest.scenes) {
      if (s.audioAssetId) audioIds.add(s.audioAssetId);
    }
    if (job.manifest.audio.backgroundMusicAssetId) {
      audioIds.add(job.manifest.audio.backgroundMusicAssetId);
    }

    for (const id of visualIds) {
      const dl = await workerDownloadAsset(config, job.id, workerId, id);
      visualBuffers.set(id, { ext: dl.ext, data: dl.data });
    }
    for (const id of audioIds) {
      const dl = await workerDownloadAsset(config, job.id, workerId, id);
      audioBuffers.set(id, { ext: dl.ext, data: dl.data });
    }
    if (job.manifest.subtitles.subtitleAssetId) {
      const dl = await workerDownloadAsset(config, job.id, workerId, job.manifest.subtitles.subtitleAssetId);
      subtitleText = dl.data.toString('utf8');
      subtitleFormat = dl.ext === 'vtt' ? 'vtt' : 'srt';
    }

    const result = await executeStoryboardRender({
      jobId: job.id,
      manifest: job.manifest,
      inputs: { visualBuffers, audioBuffers, subtitleText, subtitleFormat },
      onStage: sendStage
    });

    if (!result.ok || !result.outputBuffer || !result.outputSha256 || !result.ffprobeReport) {
      const { job: updated } = await workerFetch<{ job: RenderJobRecord }>(
        config,
        `/api/v1/workers/render-jobs/${job.id}/complete`,
        {
          workerId,
          state: result.errorCode === 'HINDI_FONT_UNAVAILABLE' || result.errorCode === 'FFMPEG_CAPABILITY_MISSING' ? 'BLOCKED' : 'FAILED',
          retryable: result.errorCode === 'RENDER_EXECUTION_FAILED' || result.errorCode === 'RENDER_TIMEOUT',
          ffprobeReport: result.ffprobeReport ?? null,
          resourceUsage: result.resourceUsage,
          errorCode: result.errorCode ?? 'RENDER_FAILED',
          errorMessage: result.errorMessage ?? 'Rendering failed',
          stageLabel: `Failed (${result.errorCode ?? 'RENDER_FAILED'})`
        }
      );
      return updated.state;
    }

    await sendStage('Uploading verified MP4 & artifacts');
    const mp4Upload = await workerFetch<{ asset: { id: string }; checksumSha256: string }>(
      config,
      `/api/v1/workers/render-jobs/${job.id}/upload-output`,
      {
        workerId,
        kind: 'rendered_video',
        filename: `render-${job.id.slice(0, 8)}.mp4`,
        mimeType: 'video/mp4',
        checksumSha256: result.outputSha256,
        contentBase64: result.outputBuffer.toString('base64')
      }
    );

    let thumbnailAssetId: string | null = null;
    if (result.thumbnail) {
      const thumbUpload = await workerFetch<{ asset: { id: string } }>(
        config,
        `/api/v1/workers/render-jobs/${job.id}/upload-output`,
        {
          workerId,
          kind: 'thumbnail',
          filename: `poster-${job.id.slice(0, 8)}.png`,
          mimeType: 'image/png',
          checksumSha256: result.thumbnail.meta.sha256,
          contentBase64: result.thumbnail.buffer.toString('base64')
        }
      );
      thumbnailAssetId = thumbUpload.asset.id;
    }

    let subtitleSidecarAssetId: string | null = null;
    if (result.subtitleSidecar) {
      const subSha = crypto.createHash('sha256').update(result.subtitleSidecar.buffer).digest('hex');
      const subUpload = await workerFetch<{ asset: { id: string } }>(
        config,
        `/api/v1/workers/render-jobs/${job.id}/upload-output`,
        {
          workerId,
          kind: 'subtitle_sidecar',
          filename: `captions-${job.id.slice(0, 8)}.${result.subtitleSidecar.format}`,
          mimeType: result.subtitleSidecar.format === 'vtt' ? 'text/vtt' : 'application/x-subrip',
          checksumSha256: subSha,
          contentBase64: result.subtitleSidecar.buffer.toString('base64')
        }
      );
      subtitleSidecarAssetId = subUpload.asset.id;
    }

    const { job: finalJob } = await workerFetch<{ job: RenderJobRecord }>(
      config,
      `/api/v1/workers/render-jobs/${job.id}/complete`,
      {
        workerId,
        state: 'READY',
        outputAssetId: mp4Upload.asset.id,
        thumbnailAssetId,
        subtitleSidecarAssetId,
        outputChecksumSha256: mp4Upload.checksumSha256,
        ffprobeReport: result.ffprobeReport,
        resourceUsage: result.resourceUsage,
        stageLabel: 'Ready (FFprobe QA Passed)'
      }
    );
    return finalJob.state;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const { job: failedJob } = await workerFetch<{ job: RenderJobRecord }>(
      config,
      `/api/v1/workers/render-jobs/${job.id}/complete`,
      {
        workerId,
        state: 'FAILED',
        retryable: true,
        errorCode: 'WORKER_RENDER_ERROR',
        errorMessage: msg,
        stageLabel: 'Failed (worker error)'
      }
    );
    return failedJob.state;
  }
}

export async function runWorkerCycle(config: WorkerCycleConfig): Promise<{
  heartbeat: WorkerHeartbeatRecord;
  processedTaskId: string | null;
  finalState: string | null;
}> {
  const workerId = config.workerId ?? `worker-${os.hostname()}`;
  const environment =
    config.environment ??
    (process.env.GITHUB_ACTIONS === 'true' ? 'github-actions-ubuntu-latest' : `${process.platform}-${process.arch}`);
  const leaseSeconds = config.leaseSeconds ?? 300;

  const caps = await probeFfmpegCapabilities();
  const capabilities = [
    ...(caps.ffmpegAvailable ? ['ffmpeg'] : []),
    ...(caps.ffprobeAvailable ? ['ffprobe'] : []),
    ...(caps.hasLibx264 ? ['libx264'] : []),
    ...(caps.hasAac ? ['aac'] : []),
    ...(caps.hasAssFilter ? ['ass_subtitles'] : []),
    ...(caps.hasXfadeFilter ? ['xfade'] : []),
    ...(caps.hasZoompanFilter ? ['zoompan'] : []),
    ...(caps.hindiFont ? ['hindi_font'] : []),
    'task_probe',
    ...(caps.ffmpegAvailable && caps.ffprobeAvailable ? ['synthetic_ffmpeg_test', 'video_render_ffmpeg'] : [])
  ];

  const { worker: heartbeat } = await workerFetch<{ worker: WorkerHeartbeatRecord }>(
    config,
    '/api/v1/workers/heartbeat',
    {
      workerId,
      environment,
      ffmpegVersion: caps.ffmpegVersion,
      capabilities
    }
  );

  // Check for queued Phase 6 FFmpeg render jobs first (if endpoint supported)
  try {
    const renderLease = await workerFetch<{ job: RenderJobRecord | null }>(
      config,
      '/api/v1/workers/render-jobs/lease',
      { workerId, leaseSeconds: Math.max(leaseSeconds, 600) }
    );
    if (renderLease?.job) {
      const finalState = await processLeasedRenderJob(config, workerId, renderLease.job, Math.max(leaseSeconds, 600));
      return { heartbeat, processedTaskId: renderLease.job.id, finalState };
    }
  } catch {
    // Backwards-compatible with older mock task-only test harnesses that return 404 for render-jobs/lease
  }

  // Check for queued Phase 7 YouTube upload jobs next (if endpoint supported)
  try {
    const uploadLease = await workerFetch<{ job: YoutubeUploadJobRecord | null }>(
      config,
      '/api/v1/workers/upload-jobs/lease',
      { workerId, leaseSeconds: Math.max(leaseSeconds, 600) }
    );
    if (uploadLease?.job) {
      const processed = await workerFetch<{ job: YoutubeUploadJobRecord }>(
        config,
        `/api/v1/workers/upload-jobs/${uploadLease.job.id}/process`,
        { workerId, leaseSeconds: Math.max(leaseSeconds, 600) }
      );
      return { heartbeat, processedTaskId: uploadLease.job.id, finalState: processed.job.state };
    }
  } catch {
    // Backwards-compatible with older mock harnesses returning 404 for upload-jobs/lease
  }

  const { task } = await workerFetch<{ task: TaskRecord | null }>(config, '/api/v1/workers/lease', {
    workerId,
    leaseSeconds
  });

  if (!task) {
    return { heartbeat, processedTaskId: null, finalState: null };
  }

  if (task.resourceReqs.requiresFfmpeg && !caps.ffmpegAvailable) {
    const { task: blocked } = await workerFetch<{ task: TaskRecord }>(
      config,
      `/api/v1/workers/tasks/${task.id}/complete`,
      {
        workerId,
        status: 'BLOCKED',
        retryable: false,
        errorInfo: 'FFmpeg binary not available on worker host',
        verificationEvidence: { caps }
      }
    );
    return { heartbeat, processedTaskId: task.id, finalState: blocked.state };
  }

  if (task.triggerSource === 'system_probe') {
    const { task: done } = await workerFetch<{ task: TaskRecord }>(
      config,
      `/api/v1/workers/tasks/${task.id}/complete`,
      {
        workerId,
        status: 'ANALYZED',
        verificationEvidence: {
          probeVerifiedAt: new Date().toISOString(),
          environment,
          ffmpegBinaryDetected: caps.ffmpegAvailable,
          ffmpegVersion: caps.ffmpegVersion,
          ffprobeAvailable: caps.ffprobeAvailable,
          hindiFontAvailable: Boolean(caps.hindiFont)
        }
      }
    );
    return { heartbeat, processedTaskId: task.id, finalState: done.state };
  }

  if (task.triggerSource === 'synthetic_ffmpeg_test') {
    await workerFetch<{ task: TaskRecord }>(config, `/api/v1/workers/tasks/${task.id}/heartbeat`, {
      workerId,
      leaseSeconds,
      progressNote: 'Starting synthetic multi-scene FFmpeg render'
    });

    const renderResult = await runSyntheticRenderTest({ keepOutput: false });
    if (!renderResult.verificationLevels.actualVideoRendered) {
      const { task: failed } = await workerFetch<{ task: TaskRecord }>(
        config,
        `/api/v1/workers/tasks/${task.id}/complete`,
        {
          workerId,
          status: 'FAILED',
          retryable: true,
          errorInfo: renderResult.error ?? 'Synthetic FFmpeg validation failed',
          verificationEvidence: { verificationLevels: renderResult.verificationLevels }
        }
      );
      return { heartbeat, processedTaskId: task.id, finalState: failed.state };
    }

    const { task: done } = await workerFetch<{ task: TaskRecord }>(
      config,
      `/api/v1/workers/tasks/${task.id}/complete`,
      {
        workerId,
        status: 'ANALYZED',
        verificationEvidence: {
          verificationLevels: renderResult.verificationLevels,
          probeSummary: renderResult.probeSummary,
          environment
        }
      }
    );
    return { heartbeat, processedTaskId: task.id, finalState: done.state };
  }

  if (
    task.triggerSource === 'media_voice_job' ||
    task.triggerSource === 'media_visual_job' ||
    task.triggerSource === 'media_subtitle_job'
  ) {
    const { task: blocked } = await workerFetch<{ task: TaskRecord }>(
      config,
      `/api/v1/workers/tasks/${task.id}/complete`,
      {
        workerId,
        status: 'BLOCKED',
        retryable: false,
        errorInfo:
          task.triggerSource === 'media_subtitle_job'
            ? 'No automatic speech transcription (ASR) provider configured on cloud worker; use script-aligned SRT/VTT prep.'
            : 'No compliant zero-cost TTS/visual generation provider configured on cloud worker.',
        verificationEvidence: {
          triggerSource: task.triggerSource,
          environment,
          providerConfigured: false,
          cloudGenerationVerified: false
        }
      }
    );
    return { heartbeat, processedTaskId: task.id, finalState: blocked.state };
  }

  // video_render_job tasks are paired with video_render_jobs; mark honestly if orphaned without a render job row
  const { task: blocked } = await workerFetch<{ task: TaskRecord }>(
    config,
    `/api/v1/workers/tasks/${task.id}/complete`,
    {
      workerId,
      status: 'BLOCKED',
      retryable: false,
      errorInfo:
        task.triggerSource === 'video_render_job'
          ? 'Paired render job already handled or unavailable in render queue.'
          : 'Publishing/analytics pipeline activates in Phases 7-8.',
      verificationEvidence: { triggerSource: task.triggerSource }
    }
  );
  return { heartbeat, processedTaskId: task.id, finalState: blocked.state };
}

async function main(): Promise<void> {
  await import('dotenv/config');
  const apiBaseUrl = process.env.AUTOTUBE_API_URL ?? 'http://127.0.0.1:4000';
  const workerSecret = process.env.WORKER_SHARED_SECRET;
  if (!workerSecret) {
    throw new Error('WORKER_SHARED_SECRET is required to run cloud worker');
  }

  const runOnce = process.argv.includes('--once');
  const intervalMs = Number.parseInt(process.env.WORKER_POLL_INTERVAL_MS ?? '30000', 10);

  do {
    const result = await runWorkerCycle({
      apiBaseUrl,
      workerSecret,
      workerId: process.env.WORKER_ID,
      environment: process.env.WORKER_ENVIRONMENT
    });
    console.log(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        event: 'worker_cycle_complete',
        workerId: result.heartbeat.workerId,
        processedTaskId: result.processedTaskId,
        finalState: result.finalState
      })
    );
    if (runOnce) break;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  } while (true);
}

const isEntrypoint = process.argv[1]?.endsWith('index.js') || process.argv[1]?.endsWith('index.ts');
if (isEntrypoint) {
  main().catch((err) => {
    console.error('Worker fatal error:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
