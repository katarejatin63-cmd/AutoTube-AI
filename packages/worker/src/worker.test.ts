import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { probeMediaBinaries, runWorkerCycle } from './index.js';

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
    expect(typeof result.ffmpegAvailable).toBe('boolean');
    expect(typeof result.ffprobeAvailable).toBe('boolean');
  });

  it('executes heartbeat, leases a system_probe task, and completes with verification evidence', async () => {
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
                id: 'task-1',
                channelId: null,
                objective: 'Probe worker',
                triggerSource: 'system_probe',
                state: 'RUNNING',
                idempotencyKey: 'probe-1',
                skillRefs: [],
                resourceReqs: { requiresFfmpeg: false, maxDurationSec: 30 },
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
        if (req.url === '/api/v1/workers/tasks/task-1/complete') {
          completedBody = body;
          res.end(JSON.stringify({ task: { id: 'task-1', state: body.status } }));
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

    expect(result.processedTaskId).toBe('task-1');
    expect(result.finalState).toBe('ANALYZED');
    expect(completedBody).not.toBeNull();
  });
});
