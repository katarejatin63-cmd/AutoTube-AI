import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RENDER_PROFILES } from '@autotube/shared';
import { runWorkerCycle } from './index.js';
import { executeFfmpegArgs, probeFfmpegCapabilities } from './rendering/FFmpegExecutor.js';
import { validateRenderedVideoWithFfprobe } from './rendering/FFprobeValidator.js';
import { validateAndBuildRenderManifest } from './rendering/RenderManifestBuilder.js';
import { executeStoryboardRender } from './rendering/RenderOrchestrator.js';
import { createJobWorkspace } from './rendering/RenderOutputManager.js';
import { composeStyledAssSubtitles } from './rendering/SubtitleComposer.js';
import { createSolidSceneBmp, createTwoToneWav } from './syntheticRender.js';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const CHANNEL_ID = '22222222-2222-4222-8222-222222222222';
const VIS_1 = '33333333-3333-4333-8333-333333333331';
const VIS_2 = '33333333-3333-4333-8333-333333333332';
const AUD_1 = '44444444-4444-4444-8444-444444444441';
const MUSIC_1 = '44444444-4444-4444-8444-444444444442';
const SUB_1 = '55555555-5555-4555-8555-555555555551';

describe('Phase 6: Cloud FFmpeg Rendering Engine & FFprobe QA Validator', () => {
  it('probes FFmpeg 9.1 capabilities, codecs, filters, and Devanagari Hindi font', async () => {
    const caps = await probeFfmpegCapabilities();
    expect(caps.ffmpegAvailable).toBe(true);
    expect(caps.ffprobeAvailable).toBe(true);
    expect(caps.hasLibx264).toBe(true);
    expect(caps.hasAac).toBe(true);
    expect(caps.hasAssFilter).toBe(true);
    expect(caps.hasXfadeFilter).toBe(true);
    expect(caps.hasZoompanFilter).toBe(true);
    expect(caps.hasLoudnormFilter).toBe(true);
    expect(caps.hindiFont).not.toBeNull();
  });

  it('renders a real Landscape 16:9 Hindi-subtitled MP4 with crossfade, zoom, music mix, watermark, poster PNG & passes FFprobe QA', async () => {
    const img1 = createSolidSceneBmp(1280, 720, [14, 24, 48], [59, 130, 246]);
    const img2 = createSolidSceneBmp(1280, 720, [32, 16, 54], [139, 92, 246]);
    const narr = createTwoToneWav(2.5, 44100);
    const bgMusic = createTwoToneWav(2.0, 22050);

    const hindiSrt = [
      '1',
      '00:00:00,100 --> 00:00:02,000',
      'नमस्ते! यह ऑटो-ट्यूब हिंदी उपशीर्षक परीक्षण है।',
      '',
      '2',
      '00:00:02,100 --> 00:00:04,200',
      'आदित्य-L1 और अंतरिक्ष विज्ञान — 16:9 Landscape',
      ''
    ].join('\n');

    const assetMap = new Map([
      [VIS_1, { id: VIS_1, mediaType: 'visual' as const, origin: 'ORIGINAL_FIXTURE' as const, sizeBytes: img1.byteLength, mimeType: 'image/bmp', validationStatus: 'valid' as const }],
      [VIS_2, { id: VIS_2, mediaType: 'visual' as const, origin: 'ORIGINAL_FIXTURE' as const, sizeBytes: img2.byteLength, mimeType: 'image/bmp', validationStatus: 'valid' as const }],
      [AUD_1, { id: AUD_1, mediaType: 'audio' as const, origin: 'ORIGINAL_FIXTURE' as const, sizeBytes: narr.byteLength, mimeType: 'audio/wav', validationStatus: 'valid' as const }],
      [MUSIC_1, { id: MUSIC_1, mediaType: 'audio' as const, origin: 'ORIGINAL_FIXTURE' as const, sizeBytes: bgMusic.byteLength, mimeType: 'audio/wav', validationStatus: 'valid' as const }],
      [SUB_1, { id: SUB_1, mediaType: 'subtitle' as const, origin: 'ORIGINAL_FIXTURE' as const, sizeBytes: Buffer.byteLength(hindiSrt, 'utf8'), mimeType: 'application/x-subrip', validationStatus: 'valid' as const }]
    ]);

    const manifest = validateAndBuildRenderManifest({
      channelId: CHANNEL_ID,
      assetMap,
      input: {
        projectId: PROJECT_ID,
        format: 'landscape',
        profile: 'eco',
        fps: 30,
        scenes: [
          {
            sceneId: 'scene-001',
            order: 0,
            visualAssetId: VIS_1,
            audioAssetId: AUD_1,
            durationSec: 2.5,
            motion: 'zoom_in',
            onScreenText: 'AutoTube AI — Hindi Scene 1',
            transition: 'fade',
            transitionDurationSec: 0.3
          },
          {
            sceneId: 'scene-002',
            order: 1,
            visualAssetId: VIS_2,
            audioAssetId: AUD_1,
            durationSec: 2.5,
            motion: 'pan_right',
            onScreenText: 'Crossfade & Audio Mix',
            transition: 'crossfade',
            transitionDurationSec: 0.4
          }
        ],
        audio: {
          allowSilentPreview: false,
          backgroundMusicAssetId: MUSIC_1,
          backgroundMusicVolume: 0.12,
          normalizeLoudness: true,
          targetLufs: -16,
          fadeInSec: 0.2,
          fadeOutSec: 0.3
        },
        subtitles: {
          subtitleAssetId: SUB_1,
          burnIn: true,
          keepSidecar: true,
          style: 'bold_box',
          language: 'Hindi'
        },
        branding: {
          channelWatermarkText: 'Vigyan Bharat (Test)',
          showTitleCard: false,
          accentColorHex: '#6366f1'
        },
        thumbnail: { extractPoster: true },
        idempotencyKey: 'test-landscape-1'
      }
    });

    const result = await executeStoryboardRender({
      jobId: 'landscape-hindi-test',
      manifest,
      inputs: {
        visualBuffers: new Map([
          [VIS_1, { ext: 'bmp', data: img1 }],
          [VIS_2, { ext: 'bmp', data: img2 }]
        ]),
        audioBuffers: new Map([
          [AUD_1, { ext: 'wav', data: narr }],
          [MUSIC_1, { ext: 'wav', data: bgMusic }]
        ]),
        subtitleText: hindiSrt,
        subtitleFormat: 'srt'
      }
    });

    expect(result.errorMessage).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(result.outputBuffer!.byteLength).toBeGreaterThan(5000);
    expect(result.outputSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(result.thumbnail!.buffer.byteLength).toBeGreaterThan(1000);
    expect(result.subtitleSidecar!.buffer.toString('utf8')).toContain('नमस्ते');

    const qa = result.ffprobeReport!;
    expect(qa.passed).toBe(true);
    expect(qa.width).toBe(1280);
    expect(qa.height).toBe(720);
    expect(qa.aspectRatio).toBe('16:9');
    expect(qa.videoCodec).toBe('h264');
    expect(qa.audioCodec).toBe('aac');
    expect(qa.hindiFontVerified).toBe(true);
    expect(qa.durationSec).toBeGreaterThanOrEqual(4.0);
    expect(qa.durationSec).toBeLessThanOrEqual(5.2);
    expect(result.resourceUsage.isRemoteCloudExecution).toBe(false);
  }, 60_000);

  it('renders a real Vertical 9:16 YouTube Shorts MP4 from landscape source without stretching + Hindi shorts_center subtitles', async () => {
    // Deliberately feed 1280x720 landscape source into 720x1280 vertical render
    const landscapeImg = createSolidSceneBmp(1280, 720, [15, 23, 42], [236, 72, 153]);
    const narr = createTwoToneWav(3, 22050);
    const vtt = [
      'WEBVTT',
      '',
      '1',
      '00:00:00.100 --> 00:00:02.700',
      'हिंदी शॉर्ट्स परीक्षण — 9:16 Vertical',
      ''
    ].join('\n');

    const assetMap = new Map([
      [VIS_1, { id: VIS_1, mediaType: 'visual' as const, origin: 'ORIGINAL_FIXTURE' as const, sizeBytes: landscapeImg.byteLength, mimeType: 'image/bmp', validationStatus: 'valid' as const }],
      [AUD_1, { id: AUD_1, mediaType: 'audio' as const, origin: 'ORIGINAL_FIXTURE' as const, sizeBytes: narr.byteLength, mimeType: 'audio/wav', validationStatus: 'valid' as const }],
      [SUB_1, { id: SUB_1, mediaType: 'subtitle' as const, origin: 'ORIGINAL_FIXTURE' as const, sizeBytes: Buffer.byteLength(vtt, 'utf8'), mimeType: 'text/vtt', validationStatus: 'valid' as const }]
    ]);

    const manifest = validateAndBuildRenderManifest({
      channelId: CHANNEL_ID,
      assetMap,
      input: {
        projectId: PROJECT_ID,
        format: 'vertical',
        profile: 'eco',
        fps: 30,
        scenes: [
          {
            sceneId: 'short-001',
            order: 0,
            visualAssetId: VIS_1,
            audioAssetId: AUD_1,
            durationSec: 3,
            motion: 'zoom_out',
            transition: 'fade',
            transitionDurationSec: 0.3
          }
        ],
        audio: {
          allowSilentPreview: false,
          backgroundMusicVolume: 0,
          normalizeLoudness: false,
          targetLufs: -16,
          fadeInSec: 0.2,
          fadeOutSec: 0.2
        },
        subtitles: {
          subtitleAssetId: SUB_1,
          burnIn: true,
          keepSidecar: true,
          style: 'shorts_center',
          language: 'Hindi'
        },
        branding: { showTitleCard: false, accentColorHex: '#ec4899' },
        thumbnail: { extractPoster: true },
        idempotencyKey: 'test-vertical-1'
      }
    });

    const result = await executeStoryboardRender({
      jobId: 'vertical-hindi-test',
      manifest,
      inputs: {
        visualBuffers: new Map([[VIS_1, { ext: 'bmp', data: landscapeImg }]]),
        audioBuffers: new Map([[AUD_1, { ext: 'wav', data: narr }]]),
        subtitleText: vtt,
        subtitleFormat: 'vtt'
      }
    });

    expect(result.errorMessage).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(result.ffprobeReport!.width).toBe(720);
    expect(result.ffprobeReport!.height).toBe(1280);
    expect(result.ffprobeReport!.aspectRatio).toBe('9:16');
    expect(result.ffprobeReport!.hindiFontVerified).toBe(true);
    expect(result.thumbnail!.buffer.byteLength).toBeGreaterThan(1000);
  }, 60_000);

  it('rejects command injection, path traversal, missing narration, invalid manifests, missing Hindi font, corrupted MP4, and aborts cleanly', async () => {
    // 1. Null-byte injection blocked
    await expect(
      executeFfmpegArgs({ args: ['-i', 'bad\0file.mp4'], cwd: os.tmpdir(), timeoutMs: 2000 })
    ).rejects.toThrow(/COMMAND_INJECTION_BLOCKED/);

    // 2. Path traversal inside workspace blocked & cleaned up
    const ws = await createJobWorkspace('sec-test');
    expect(() => ws.resolveSafe('../escape.mp4')).toThrow(/PATH_TRAVERSAL_BLOCKED/);
    expect(() => ws.resolveSafe('sub/escape.mp4')).toThrow(/PATH_TRAVERSAL_BLOCKED/);
    await ws.cleanup();
    await expect(fs.stat(ws.workDir)).rejects.toThrow();

    // 3. Missing Hindi font fails explicitly (never renders tofu boxes silently)
    await expect(
      composeStyledAssSubtitles({
        rawSubtitleText: '1\n00:00:00,000 --> 00:00:02,000\nहिंदी परीक्षण',
        width: 1280,
        height: 720,
        style: 'clean_bottom',
        explicitFontPath: path.join(os.tmpdir(), 'nonexistent-hindi-font-xyz.ttf'),
        assFileName: 'captions.ass',
        hasAssFilter: true
      })
    ).rejects.toThrow(/HINDI_FONT_UNAVAILABLE/);

    // 4. Corrupted MP4 rejected by FFprobeValidator
    const badWs = await createJobWorkspace('corrupt-test');
    const badPath = await badWs.writeFile('corrupt.mp4', Buffer.from('NOT A VALID MP4 VIDEO'));
    const badQa = await validateRenderedVideoWithFfprobe({
      workDir: badWs.workDir,
      fileName: 'corrupt.mp4',
      fullPath: badPath,
      manifest: {
        version: '1.0',
        projectId: PROJECT_ID,
        channelId: CHANNEL_ID,
        format: 'landscape',
        profile: 'eco',
        resolution: { width: 1280, height: 720 },
        fps: 30,
        scenes: [
          {
            sceneId: 's1',
            order: 0,
            visualAssetId: VIS_1,
            durationSec: 2,
            motion: 'static',
            transition: 'none',
            transitionDurationSec: 0,
            assetOrigin: 'ORIGINAL_FIXTURE'
          }
        ],
        audio: { allowSilentPreview: false, backgroundMusicVolume: 0, normalizeLoudness: false, targetLufs: -16, fadeInSec: 0, fadeOutSec: 0 },
        subtitles: { burnIn: false, keepSidecar: false, style: 'clean_bottom', language: 'English' },
        branding: { showTitleCard: false, accentColorHex: '#6366f1' },
        thumbnail: { extractPoster: false },
        resourceLimits: {
          maxDurationSec: RENDER_PROFILES.eco.maxDurationSec,
          maxInputAssetBytes: RENDER_PROFILES.eco.maxInputAssetBytes,
          maxOutputBytes: RENDER_PROFILES.eco.maxOutputBytes,
          timeoutSec: RENDER_PROFILES.eco.timeoutSec,
          maxConcurrentJobs: 1
        },
        totalExpectedDurationSec: 2,
        outputOrigin: 'ORIGINAL_FIXTURE'
      }
    });
    expect(badQa.passed).toBe(false);
    await badWs.cleanup();

    // 5. Manifest rejects missing narration & mismatched resolution
    const tinyMap = new Map([
      [VIS_1, { id: VIS_1, mediaType: 'visual' as const, origin: 'ORIGINAL_FIXTURE' as const, sizeBytes: 1000, mimeType: 'image/png', validationStatus: 'valid' as const }]
    ]);
    expect(() =>
      validateAndBuildRenderManifest({
        channelId: CHANNEL_ID,
        assetMap: tinyMap,
        input: {
          projectId: PROJECT_ID,
          format: 'landscape',
          profile: 'eco',
          fps: 30,
          scenes: [{ sceneId: 's1', order: 0, visualAssetId: VIS_1, durationSec: 3, motion: 'static', transition: 'none', transitionDurationSec: 0 }],
          audio: { allowSilentPreview: false, backgroundMusicVolume: 0, normalizeLoudness: true, targetLufs: -16, fadeInSec: 0.2, fadeOutSec: 0.2 },
          subtitles: { burnIn: false, keepSidecar: false, style: 'clean_bottom', language: 'English' },
          branding: { showTitleCard: false, accentColorHex: '#6366f1' },
          thumbnail: { extractPoster: false },
          idempotencyKey: 'no-audio-fail'
        }
      })
    ).toThrow(/MISSING_NARRATION/);

    expect(() =>
      validateAndBuildRenderManifest({
        channelId: CHANNEL_ID,
        assetMap: tinyMap,
        input: {
          projectId: PROJECT_ID,
          format: 'landscape',
          profile: 'eco',
          resolution: { width: 720, height: 1280 },
          fps: 30,
          scenes: [{ sceneId: 's1', order: 0, visualAssetId: VIS_1, durationSec: 3, motion: 'static', transition: 'none', transitionDurationSec: 0 }],
          audio: { allowSilentPreview: true, backgroundMusicVolume: 0, normalizeLoudness: true, targetLufs: -16, fadeInSec: 0.2, fadeOutSec: 0.2 },
          subtitles: { burnIn: false, keepSidecar: false, style: 'clean_bottom', language: 'English' },
          branding: { showTitleCard: false, accentColorHex: '#6366f1' },
          thumbnail: { extractPoster: false },
          idempotencyKey: 'bad-aspect-fail'
        }
      })
    ).toThrow(/INVALID_MANIFEST/);
  });

  it('recovers cleanly from asset download checksum mismatch and interrupted output upload during render worker cycle', async () => {
    const img1 = createSolidSceneBmp(320, 180, [10, 20, 30], [80, 120, 200]);
    const narr = createTwoToneWav(2, 22050);
    const assetMap = new Map([
      [VIS_1, { id: VIS_1, mediaType: 'visual' as const, origin: 'ORIGINAL_FIXTURE' as const, sizeBytes: img1.byteLength, mimeType: 'image/bmp', validationStatus: 'valid' as const }],
      [AUD_1, { id: AUD_1, mediaType: 'audio' as const, origin: 'ORIGINAL_FIXTURE' as const, sizeBytes: narr.byteLength, mimeType: 'audio/wav', validationStatus: 'valid' as const }]
    ]);
    const manifest = validateAndBuildRenderManifest({
      channelId: CHANNEL_ID,
      assetMap,
      input: {
        projectId: PROJECT_ID,
        format: 'landscape',
        profile: 'eco',
        fps: 30,
        scenes: [{ sceneId: 'sc-1', order: 0, visualAssetId: VIS_1, audioAssetId: AUD_1, durationSec: 2, motion: 'static', transition: 'none', transitionDurationSec: 0 }],
        audio: { allowSilentPreview: false, backgroundMusicVolume: 0, normalizeLoudness: false, targetLufs: -16, fadeInSec: 0.1, fadeOutSec: 0.1 },
        subtitles: { burnIn: false, keepSidecar: false, style: 'clean_bottom', language: 'English' },
        branding: { showTitleCard: false, accentColorHex: '#6366f1' },
        thumbnail: { extractPoster: false },
        idempotencyKey: 'worker-fail-recovery-1'
      }
    });

    const completions: Array<Record<string, unknown>> = [];
    let corruptAsset = true;
    const srv = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (req.url === '/api/v1/workers/heartbeat') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ worker: { workerId: body.workerId, environment: body.environment, capabilities: body.capabilities, status: 'online', lastSeenAt: new Date().toISOString(), startedAt: new Date().toISOString(), ffmpegVersion: body.ffmpegVersion } }));
          return;
        }
        if (req.url === '/api/v1/workers/render-jobs/lease') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ job: { id: 'job-fail-1', userId: 'u1', channelId: CHANNEL_ID, projectId: PROJECT_ID, taskId: null, idempotencyKey: 'k1', state: 'PROCESSING', profile: 'eco', format: 'landscape', outputOrigin: 'ORIGINAL_FIXTURE', manifest, inputAssetIds: [VIS_1, AUD_1], retryCount: 0, maxRetries: 2, stateHistory: [], isRemoteCloudVerified: false, stageLabel: 'PROCESSING', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } }));
          return;
        }
        if (req.url?.includes(`/assets/${VIS_1}`)) {
          res.setHeader('Content-Type', 'image/bmp');
          res.setHeader('X-AutoTube-Asset-Ext', 'bmp');
          res.setHeader('X-AutoTube-Asset-Sha256', corruptAsset ? '0'.repeat(64) : crypto.createHash('sha256').update(img1).digest('hex'));
          res.end(img1);
          return;
        }
        if (req.url?.includes(`/assets/${AUD_1}`)) {
          res.setHeader('Content-Type', 'audio/wav');
          res.setHeader('X-AutoTube-Asset-Ext', 'wav');
          res.end(narr);
          return;
        }
        if (req.url?.endsWith('/upload-output')) {
          res.statusCode = 502;
          res.end('Upstream storage gateway interruption');
          return;
        }
        if (req.url?.endsWith('/complete')) {
          completions.push(body);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ job: { id: 'job-fail-1', state: body.retryable ? 'QUEUED' : body.state } }));
          return;
        }
        res.statusCode = 200;
        res.end('{}');
      });
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    try {
      const addr = srv.address() as { port: number };
      const res1 = await runWorkerCycle({ apiBaseUrl: `http://127.0.0.1:${addr.port}`, workerSecret: 'w-sec', workerId: 'w-1' });
      expect(res1.finalState).toBe('QUEUED');
      expect(completions[0]!.state).toBe('FAILED');
      expect(completions[0]!.retryable).toBe(true);
      expect(String(completions[0]!.errorMessage)).toContain('checksum mismatch');

      // Second attempt: asset valid, upload fails with 502 -> reports retryable failure cleanly without READY
      corruptAsset = false;
      const res2 = await runWorkerCycle({ apiBaseUrl: `http://127.0.0.1:${addr.port}`, workerSecret: 'w-sec', workerId: 'w-1' });
      expect(res2.finalState).toBe('QUEUED');
      expect(completions[1]!.state).toBe('FAILED');
      expect(String(completions[1]!.errorMessage)).toContain('502');
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }, 30_000);
});
