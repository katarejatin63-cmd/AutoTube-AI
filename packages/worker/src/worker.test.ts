import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { probeMediaBinaries, runWorkerCycle } from './index.js';
import { runSyntheticRenderTest } from './syntheticRender.js';

describe('@autotube/worker', () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const srv = servers.pop();
      if (srv) await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it('probes local FFmpeg binaries without throwing', async () => {
    const result = await probeMediaBinaries();
    expect(result.ffmpegAvailable).toBe(true);
    expect(result.ffprobeAvailable).toBe(true);
    expect(result.ffmpegVersion).toContain('ffmpeg');
  });

  it('renders a real multi-scene subtitled MP4 and validates streams/duration/resolution with FFprobe', async () => {
    const renderResult = await runSyntheticRenderTest({ keepOutput: false });

    expect(renderResult.error).toBeNull();
    expect(renderResult.verificationLevels.ffmpegBinaryDetected).toBe(true);
    expect(renderResult.verificationLevels.ffmpegCommandExecuted).toBe(true);
    expect(renderResult.verificationLevels.actualVideoRendered).toBe(true);
    // Running locally on Windows is explicitly NOT cloud rendering
    expect(renderResult.verificationLevels.cloudRenderingExecuted).toBe(false);

    expect(renderResult.probeSummary).not.toBeNull();
    expect(renderResult.probeSummary?.fileExists).toBe(true);
    expect(renderResult.probeSummary?.sizeBytes).toBeGreaterThan(1000);
    expect(renderResult.probeSummary?.width).toBe(1280);
    expect(renderResult.probeSummary?.height).toBe(720);
    expect(renderResult.probeSummary?.videoCodec).toBe('h264');
    expect(renderResult.probeSummary?.audioCodec).toBe('aac');
    expect(renderResult.probeSummary?.durationSec).toBeGreaterThanOrEqual(3.5);
    expect(renderResult.probeSummary?.durationSec).toBeLessThanOrEqual(4.5);
  }, 30_000);

  it('executes heartbeat, leases a synthetic_ffmpeg_test task, renews lease, and completes with FFprobe evidence', async () => {
    let completedBody: Record<string, unknown> | null = null;
    let heartbeatRenewed = false;
    const srv = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        res.setHeader('Content-Type', 'application/json');
        if (req.url === '/api/v1/workers/heartbeat') {
          res.end(
            JSON.stringify({
              worker: {
                workerId: body.workerId,
                environment: body.environment,
                ffmpegVersion: body.ffmpegVersion,
                capabilities: body.capabilities,
                status: 'online',
                lastSeenAt: new Date().toISOString(),
                startedAt: new Date().toISOString()
              }
            })
          );
          return;
        }
        if (req.url === '/api/v1/workers/lease') {
          res.end(
            JSON.stringify({
              task: {
                id: 'task-synth-1',
                channelId: null,
                objective: 'Synthetic FFmpeg verification',
                triggerSource: 'synthetic_ffmpeg_test',
                state: 'RUNNING',
                idempotencyKey: 'synth-1',
                skillRefs: [],
                resourceReqs: { requiresFfmpeg: true, maxDurationSec: 60 },
                permissionState: 'authorized_owner',
                retryCount: 0,
                maxRetries: 3,
                verificationMethod: 'worker_evidence',
                resultEvidence: null,
                errorInfo: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              }
            })
          );
          return;
        }
        if (req.url === '/api/v1/workers/tasks/task-synth-1/heartbeat') {
          heartbeatRenewed = true;
          res.end(JSON.stringify({ task: { id: 'task-synth-1', state: 'RUNNING' } }));
          return;
        }
        if (req.url === '/api/v1/workers/tasks/task-synth-1/complete') {
          completedBody = body;
          res.end(JSON.stringify({ task: { id: 'task-synth-1', state: body.status } }));
          return;
        }
        res.statusCode = 404;
        res.end('{}');
      });
    });

    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    servers.push(srv);
    const addr = srv.address();
    if (!addr || typeof addr === 'string') throw new Error('Invalid server address');

    const result = await runWorkerCycle({
      apiBaseUrl: `http://127.0.0.1:${addr.port}`,
      workerSecret: 'secret-token',
      workerId: 'test-worker-1',
      environment: 'test-env'
    });

    expect(heartbeatRenewed).toBe(true);
    expect(result.processedTaskId).toBe('task-synth-1');
    expect(result.finalState).toBe('ANALYZED');
    expect(completedBody).not.toBeNull();
    const evidence = (completedBody as unknown as { verificationEvidence: Record<string, unknown> }).verificationEvidence;
    expect((evidence.verificationLevels as Record<string, boolean>).actualVideoRendered).toBe(true);
  }, 30_000);

  it('honestly marks unconfigured media_voice_job tasks as BLOCKED instead of fabricating speech', async () => {
    let completedBody: Record<string, unknown> | null = null;
    const srv = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        res.setHeader('Content-Type', 'application/json');
        if (req.url === '/api/v1/workers/heartbeat') {
          res.end(
            JSON.stringify({
              worker: {
                workerId: body.workerId,
                environment: body.environment,
                ffmpegVersion: body.ffmpegVersion,
                capabilities: body.capabilities,
                status: 'online',
                lastSeenAt: new Date().toISOString(),
                startedAt: new Date().toISOString()
              }
            })
          );
          return;
        }
        if (req.url === '/api/v1/workers/lease') {
          res.end(
            JSON.stringify({
              task: {
                id: 'task-media-voice-1',
                channelId: null,
                objective: 'Cloud voice generation',
                triggerSource: 'media_voice_job',
                state: 'RUNNING',
                idempotencyKey: 'mv-1',
                skillRefs: [],
                resourceReqs: { requiresFfmpeg: false, maxDurationSec: 60 },
                permissionState: 'authorized_owner',
                retryCount: 0,
                maxRetries: 3,
                verificationMethod: 'worker_evidence',
                resultEvidence: null,
                errorInfo: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              }
            })
          );
          return;
        }
        if (req.url === '/api/v1/workers/tasks/task-media-voice-1/complete') {
          completedBody = body;
          res.end(JSON.stringify({ task: { id: 'task-media-voice-1', state: body.status } }));
          return;
        }
        res.statusCode = 404;
        res.end('{}');
      });
    });

    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    servers.push(srv);
    const addr = srv.address();
    if (!addr || typeof addr === 'string') throw new Error('Invalid server address');

    const result = await runWorkerCycle({
      apiBaseUrl: `http://127.0.0.1:${addr.port}`,
      workerSecret: 'secret-token',
      workerId: 'test-worker-media',
      environment: 'test-env'
    });

    expect(result.finalState).toBe('BLOCKED');
    const evidence = (completedBody as unknown as { verificationEvidence: Record<string, unknown> }).verificationEvidence;
    expect(evidence.providerConfigured).toBe(false);
    expect(evidence.cloudGenerationVerified).toBe(false);
  }, 15_000);

  it('runWorkerCycle claims leased Phase 7 YouTube upload jobs and triggers /process', async () => {
    let processPayload: Record<string, unknown> | null = null;
    const srv = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
        res.setHeader('Content-Type', 'application/json');
        if (req.url === '/api/v1/workers/heartbeat') {
          res.end(
            JSON.stringify({
              worker: {
                workerId: body.workerId,
                environment: body.environment,
                ffmpegVersion: body.ffmpegVersion ?? null,
                capabilities: body.capabilities,
                lastHeartbeatAt: new Date().toISOString()
              }
            })
          );
          return;
        }
        if (req.url === '/api/v1/workers/render-jobs/lease') {
          res.end(JSON.stringify({ job: null }));
          return;
        }
        if (req.url === '/api/v1/workers/upload-jobs/lease') {
          res.end(
            JSON.stringify({
              job: {
                id: 'upload-job-worker-1',
                state: 'UPLOAD_INITIALIZING'
              }
            })
          );
          return;
        }
        if (req.url === '/api/v1/workers/upload-jobs/upload-job-worker-1/process') {
          processPayload = body;
          res.end(
            JSON.stringify({
              job: {
                id: 'upload-job-worker-1',
                state: 'UPLOADED_PRIVATE',
                youtubeVideoId: 'yt_mock_worker_1'
              }
            })
          );
          return;
        }
        res.statusCode = 404;
        res.end('{}');
      });
    });

    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    servers.push(srv);
    const addr = srv.address();
    if (!addr || typeof addr === 'string') throw new Error('Invalid server address');

    const result = await runWorkerCycle({
      apiBaseUrl: `http://127.0.0.1:${addr.port}`,
      workerSecret: 'secret-token',
      workerId: 'test-worker-upload',
      environment: 'test-env',
      leaseSeconds: 300
    });

    expect(result.processedTaskId).toBe('upload-job-worker-1');
    expect(result.finalState).toBe('UPLOADED_PRIVATE');
    expect(processPayload).toEqual({
      workerId: 'test-worker-upload',
      leaseSeconds: 600
    });
  }, 15_000);
});
