import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import type { TaskRecord, WorkerHeartbeatRecord } from '@autotube/shared';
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
      const { stdout } = await execFileAsync(bin, ['-version'], { timeout: 5_000 });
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

export async function runWorkerCycle(config: WorkerCycleConfig): Promise<{
  heartbeat: WorkerHeartbeatRecord;
  processedTaskId: string | null;
  finalState: string | null;
}> {
  const workerId = config.workerId ?? `worker-${os.hostname()}`;
  const environment =
    config.environment ??
    (process.env.GITHUB_ACTIONS === 'true' ? 'github-actions-ubuntu' : `${process.platform}-${process.arch}`);
  const leaseSeconds = config.leaseSeconds ?? 300;

  const media = await probeMediaBinaries();
  const capabilities = [
    ...(media.ffmpegAvailable ? ['ffmpeg'] : []),
    ...(media.ffprobeAvailable ? ['ffprobe'] : []),
    'task_probe',
    ...(media.ffmpegAvailable && media.ffprobeAvailable ? ['synthetic_ffmpeg_test'] : [])
  ];

  const { worker: heartbeat } = await workerFetch<{ worker: WorkerHeartbeatRecord }>(
    config,
    '/api/v1/workers/heartbeat',
    {
      workerId,
      environment,
      ffmpegVersion: media.ffmpegVersion,
      capabilities
    }
  );

  const { task } = await workerFetch<{ task: TaskRecord | null }>(config, '/api/v1/workers/lease', {
    workerId,
    leaseSeconds
  });

  if (!task) {
    return { heartbeat, processedTaskId: null, finalState: null };
  }

  if (task.resourceReqs.requiresFfmpeg && !media.ffmpegAvailable) {
    const { task: blocked } = await workerFetch<{ task: TaskRecord }>(
      config,
      `/api/v1/workers/tasks/${task.id}/complete`,
      {
        workerId,
        status: 'BLOCKED',
        retryable: false,
        errorInfo: 'FFmpeg binary not available on worker host',
        verificationEvidence: { media }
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
          ffmpegBinaryDetected: media.ffmpegAvailable,
          ffmpegVersion: media.ffmpegVersion,
          ffprobeAvailable: media.ffprobeAvailable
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
          verificationEvidence: {
            verificationLevels: renderResult.verificationLevels
          }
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
    // Phase 5A cloud worker honesty rule: no paid/unverified TTS, image, or ASR provider may execute silently.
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

  // Phase 6-7 pipeline tasks are not yet implemented; block honestly rather than faking completion
  const { task: blocked } = await workerFetch<{ task: TaskRecord }>(
    config,
    `/api/v1/workers/tasks/${task.id}/complete`,
    {
      workerId,
      status: 'BLOCKED',
      retryable: false,
      errorInfo: 'Production pipeline workers activate in Phases 3-6',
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
