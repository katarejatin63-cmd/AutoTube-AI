import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createStorageRepository } from './db/factory.js';
import {
  buildSafeMediaObjectKey,
  parseJpegDimensions,
  parseMp3Header,
  parsePngDimensions,
  parseWavHeader,
  parseWebpDimensions,
  sanitizeAndInspectSvg,
  sanitizeFilenameAndExtension,
  validateAndSanitizeMediaBuffer
} from './media/mediaSecurity.js';
import {
  createDefaultMediaProviderRegistry,
  generateSyntheticTestPngFixture,
  generateSyntheticTestSvgFixture,
  generateSyntheticToneWavFixture,
  NullSubtitleProvider,
  NullVisualProvider,
  NullVoiceProvider
} from './media/providers.js';
import {
  buildSceneAlignedSubtitles,
  generateSrt,
  generateVtt,
  validateSubtitles
} from './media/subtitleEngine.js';
import { LocalTempArtifactStorage } from './storage/artifactStorage.js';

function makePhase5Config(overrides: Partial<NodeJS.ProcessEnv> = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    STORAGE_DRIVER: 'sqlite',
    SQLITE_PATH: overrides.SQLITE_PATH ?? ':memory:',
    ALLOWED_ORIGINS: 'http://localhost:5173',
    OWNER_BOOTSTRAP_SECRET: 'test-bootstrap-secret-32-chars-min',
    WORKER_SHARED_SECRET: 'test-worker-secret-32-chars-minimum',
    SCHEDULER_SHARED_SECRET: 'test-scheduler-secret-32-chars-min',
    TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    RATE_LIMIT_MAX_REQUESTS: '500',
    AUTH_RATE_LIMIT_MAX_REQUESTS: '50',
    ...overrides
  });
}

function makeMinimalJpeg(width = 160, height = 90): Buffer {
  // Minimal valid JPEG SOI + SOF0 marker + EOI header for dimension sniffing
  const buf = Buffer.alloc(17);
  buf[0] = 0xff;
  buf[1] = 0xd8; // SOI
  buf[2] = 0xff;
  buf[3] = 0xc0; // SOF0
  buf.writeUInt16BE(11, 4); // length
  buf[6] = 8; // precision
  buf.writeUInt16BE(height, 7);
  buf.writeUInt16BE(width, 9);
  buf[11] = 1; // components
  buf[12] = 1;
  buf[13] = 0x11;
  buf[14] = 0;
  buf[15] = 0xff;
  buf[16] = 0xd9; // EOI
  return buf;
}

function makeMinimalWebpLossless(width = 200, height = 100): Buffer {
  const buf = Buffer.alloc(28);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(20, 4);
  buf.write('WEBP', 8, 'ascii');
  buf.write('VP8L', 12, 'ascii');
  buf.writeUInt32LE(8, 16);
  buf[20] = 0x2f; // VP8L signature byte
  const bits = ((height - 1) << 14) | (width - 1);
  buf.writeUInt32LE(bits >>> 0, 21);
  return buf;
}

function makeMinimalMp3Frame(bytes = 417): Buffer {
  // MPEG1 Layer III, 128kbps (idx 9), 44100Hz (idx 0), Mono (mode 3)
  const buf = Buffer.alloc(bytes, 0xaa);
  buf[0] = 0xff;
  buf[1] = 0xfb;
  buf[2] = 0x90;
  buf[3] = 0xc0;
  return buf;
}

async function bootstrapProject(app: ReturnType<typeof createApp>, bootstrapSecret: string) {
  const boot = await request(app)
    .post('/api/v1/auth/bootstrap')
    .set('X-Bootstrap-Token', bootstrapSecret)
    .send({ email: 'owner@autotube.local', password: 'StrongPassword#2026' });
  const token = boot.body.token as string;
  const chRes = await request(app)
    .post('/api/v1/channels')
    .set('Authorization', `Bearer ${token}`)
    .send({
      channelName: 'Vigyan Bharat',
      niche: 'Space Science',
      targetAudience: 'Students',
      language: 'Hindi',
      preferredDurationSec: 180
    });
  const channelId = chRes.body.channel.id as string;
  const projRes = await request(app)
    .post(`/api/v1/content/${channelId}/projects`)
    .set('Authorization', `Bearer ${token}`)
    .send({ title: 'Aditya-L1 Mission Media Test', durationSec: 120 });
  const projectId = projRes.body.project.id as string;
  return { token, channelId, projectId, userId: boot.body.user.id as string };
}

describe('Phase 5A: Voice, Visual Asset, Subtitle & Media Production Infrastructure', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('returns honest BLOCKED/UNAVAILABLE states from default null media providers and never fakes AI generation', async () => {
    const nullVoice = new NullVoiceProvider();
    const nullVisual = new NullVisualProvider();
    const nullAsr = new NullSubtitleProvider();

    expect(nullVoice.descriptor.availabilityState).toBe('BLOCKED');
    expect(nullVisual.descriptor.availabilityState).toBe('BLOCKED');
    expect(nullAsr.descriptor.availabilityState).toBe('BLOCKED');

    const vOut = await nullVoice.generateNarration({
      projectId: '11111111-1111-4111-8111-111111111111',
      sceneId: 'sc-1',
      narrationText: 'Hello space students',
      language: 'Hindi',
      voiceIdentity: 'default',
      format: 'wav',
      targetSampleRateHz: 22050,
      idempotencyKey: 'key-voice-null',
      fixtureMode: false
    });
    expect(vOut.ok).toBe(false);
    expect(vOut.origin).toBe('UNAVAILABLE');
    expect(vOut.errorCode).toBe('VOICE_PROVIDER_NOT_CONFIGURED');

    const imgOut = await nullVisual.generateVisual({
      projectId: '11111111-1111-4111-8111-111111111111',
      sceneId: 'sc-1',
      prompt: 'Solar halo orbit diagram',
      assetRole: 'diagram',
      format: 'png',
      width: 1280,
      height: 720,
      idempotencyKey: 'key-visual-null',
      fixtureMode: false
    });
    expect(imgOut.ok).toBe(false);
    expect(imgOut.origin).toBe('UNAVAILABLE');
    expect(imgOut.errorCode).toBe('VISUAL_PROVIDER_NOT_CONFIGURED');

    const asrOut = await nullAsr.prepareSubtitles();
    expect(asrOut.ok).toBe(false);
    expect(asrOut.asrPerformed).toBe(false);
    expect(asrOut.errorCode).toBe('SUBTITLE_ASR_NOT_CONFIGURED');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-p5a-null-'));
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const config = makePhase5Config();
    const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: ':memory:' });
    await repo.initialize();
    cleanups.push(() => repo.close());
    const storage = new LocalTempArtifactStorage(tmpDir, repo);
    const app = createApp({ config, repo, artifactStorage: storage, mediaProviders: createDefaultMediaProviderRegistry() });
    const { token, projectId } = await bootstrapProject(app, config.bootstrapSecret);

    const provRes = await request(app).get('/api/v1/media/providers').set('Authorization', `Bearer ${token}`);
    expect(provRes.status).toBe(200);
    expect(provRes.body.policy.liveVoiceGeneration).toBe('BLOCKED');
    expect(provRes.body.policy.liveVisualGeneration).toBe('BLOCKED');
    expect(provRes.body.policy.automaticSpeechTranscription).toBe('BLOCKED');
    expect(provRes.body.policy.localAssemblyEnabled).toBe(false);

    const reqVoice = await request(app)
      .post('/api/v1/media/voice/requests')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        sceneId: 'sc-1',
        narrationText: 'नमस्ते विद्यार्थियों, आज हम सौर पवन समझेंगे।',
        language: 'Hindi',
        format: 'wav',
        idempotencyKey: 'voice-honest-block-1'
      });
    expect(reqVoice.status).toBe(503);
    expect(reqVoice.body.error).toBe('VOICE_PROVIDER_NOT_CONFIGURED');
    expect(reqVoice.body.origin).toBe('UNAVAILABLE');
    expect(reqVoice.body.job.state).toBe('BLOCKED');

    const reqVisual = await request(app)
      .post('/api/v1/media/visual/requests')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        sceneId: 'sc-1',
        prompt: 'Sun-Earth L1 orbital geometry diagram',
        format: 'png',
        idempotencyKey: 'visual-honest-block-1'
      });
    expect(reqVisual.status).toBe(503);
    expect(reqVisual.body.error).toBe('VISUAL_PROVIDER_NOT_CONFIGURED');
    expect(reqVisual.body.origin).toBe('UNAVAILABLE');
    expect(reqVisual.body.job.state).toBe('BLOCKED');
  });

  it('validates audio/image headers, rejects MIME spoofing, path traversal, dangerous SVGs, oversized files, and bad source URLs', async () => {
    const wavBuf = generateSyntheticToneWavFixture(2, 22050, 440);
    const wavInfo = parseWavHeader(wavBuf)!;
    expect(wavInfo.sampleRateHz).toBe(22050);
    expect(wavInfo.channels).toBe(1);
    expect(wavInfo.durationMs).toBeGreaterThanOrEqual(1990);
    expect(wavInfo.normalization.measuredVia).toBe('pcm_header_scan');
    expect(wavInfo.normalization.integratedLufsEstimate).not.toBeNull();

    const mp3Info = parseMp3Header(makeMinimalMp3Frame(2000))!;
    expect(mp3Info.sampleRateHz).toBe(44100);
    expect(mp3Info.bitrateKbps).toBe(128);
    expect(mp3Info.durationMs).toBeGreaterThan(0);

    const pngBuf = generateSyntheticTestPngFixture(320, 180);
    expect(parsePngDimensions(pngBuf)).toEqual({ width: 320, height: 180 });
    expect(parseJpegDimensions(makeMinimalJpeg(160, 90))).toEqual({ width: 160, height: 90 });
    expect(parseWebpDimensions(makeMinimalWebpLossless(200, 100))).toEqual({ width: 200, height: 100 });

    // Path traversal blocked
    expect(() => sanitizeFilenameAndExtension('../secret.png')).toThrow(/UNSAFE_STORAGE_PATH/);
    expect(() => sanitizeFilenameAndExtension('dir\\evil.wav')).toThrow(/UNSAFE_STORAGE_PATH/);
    expect(buildSafeMediaObjectKey({ userId: 'u1', projectId: 'p1', mediaType: 'audio', extension: 'wav' })).toMatch(
      /^media\/u1\/p1\/audio\/[0-9a-f-]+\.wav$/
    );

    // Dangerous SVGs rejected
    const badSvgs = [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="10" height="10"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>xss</div></foreignObject></svg>',
      '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/track.png"/></svg>'
    ];
    for (const bad of badSvgs) {
      expect(sanitizeAndInspectSvg(Buffer.from(bad, 'utf8')).safe).toBe(false);
    }

    // MIME spoofing: PNG bytes uploaded as audio/wav
    const spoof = validateAndSanitizeMediaBuffer({
      mediaType: 'audio',
      buffer: pngBuf,
      filename: 'fake.wav',
      declaredMimeType: 'audio/wav'
    });
    expect(spoof.report.valid).toBe(false);
    expect(spoof.report.errors.some((e) => e.includes('MIME_SPOOF_DETECTED'))).toBe(true);

    // Oversized file rejected
    const tooBig = validateAndSanitizeMediaBuffer({
      mediaType: 'visual',
      buffer: pngBuf,
      filename: 'big.png',
      declaredMimeType: 'image/png',
      maxBytesOverride: 100
    });
    expect(tooBig.report.valid).toBe(false);
    expect(tooBig.report.errors.some((e) => e.includes('MEDIA_FILE_TOO_LARGE'))).toBe(true);

    // Route-level checks: reject AI_GENERATED claim on manual upload, unsafe sourceUrl, dangerous SVG, and redact metadata
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-p5a-sec-'));
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const config = makePhase5Config();
    const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: ':memory:' });
    await repo.initialize();
    cleanups.push(() => repo.close());
    const storage = new LocalTempArtifactStorage(tmpDir, repo);
    const app = createApp({ config, repo, artifactStorage: storage });
    const { token, projectId } = await bootstrapProject(app, config.bootstrapSecret);

    const fakeAiUpload = await request(app)
      .post('/api/v1/media/assets/upload')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        sceneId: 'sc-1',
        mediaType: 'visual',
        title: 'Spoofed AI Origin',
        filename: 'test.png',
        declaredMimeType: 'image/png',
        contentBase64: pngBuf.toString('base64'),
        origin: 'AI_GENERATED',
        license: 'Owner'
      });
    expect(fakeAiUpload.status).toBe(400);

    const badUrlUpload = await request(app)
      .post('/api/v1/media/assets/upload')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        sceneId: 'sc-1',
        mediaType: 'visual',
        title: 'Metadata URL',
        filename: 'test.png',
        declaredMimeType: 'image/png',
        contentBase64: pngBuf.toString('base64'),
        origin: 'EXTERNAL_LICENSED',
        sourceUrl: 'http://169.254.169.254/latest/meta-data',
        license: 'CC-BY-4.0'
      });
    expect(badUrlUpload.status).toBe(400);
    expect(badUrlUpload.body.error).toBe('INVALID_SOURCE_URL');

    const badSvgUpload = await request(app)
      .post('/api/v1/media/assets/upload')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        sceneId: 'sc-1',
        mediaType: 'visual',
        title: 'Malicious SVG',
        filename: 'bad.svg',
        declaredMimeType: 'image/svg+xml',
        contentBase64: Buffer.from(badSvgs[0]!, 'utf8').toString('base64'),
        origin: 'OWNER_UPLOADED',
        license: 'Owner'
      });
    expect(badSvgUpload.status).toBe(400);
    expect(badSvgUpload.body.error).toBe('UNSAFE_SVG_REJECTED');

    // Valid SVG upload succeeds, strips comments, redacts secret metadata, and serves with nosniff + attachment
    const safeSvgBuf = generateSyntheticTestSvgFixture('DIAGRAM FIXTURE');
    const okSvg = await request(app)
      .post('/api/v1/media/assets/upload')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        sceneId: 'sc-2',
        mediaType: 'visual',
        title: 'Clean Orbit SVG',
        filename: 'orbit.svg',
        declaredMimeType: 'image/svg+xml',
        contentBase64: safeSvgBuf.toString('base64'),
        origin: 'OWNER_UPLOADED',
        license: 'Owner original',
        metadata: { apiKey: 'AIzaSySECRET_DO_NOT_STORE_1234567890', note: 'Bearer super_secret_token_abc' }
      });
    expect(okSvg.status).toBe(201);
    expect(okSvg.body.asset.width).toBe(640);
    expect(okSvg.body.asset.height).toBe(360);
    expect(JSON.stringify(okSvg.body.asset.metadata)).not.toContain('SECRET_DO_NOT_STORE');
    expect(JSON.stringify(okSvg.body.asset.metadata)).not.toContain('super_secret_token_abc');

    const dlSvg = await request(app)
      .get(`/api/v1/media/assets/${okSvg.body.asset.id}/content`)
      .set('Authorization', `Bearer ${token}`);
    expect(dlSvg.status).toBe(200);
    expect(dlSvg.headers['x-content-type-options']).toBe('nosniff');
    expect(dlSvg.headers['content-disposition']).toContain('attachment');

    // Unauthenticated & cross-user asset access blocked
    const noAuth = await request(app).get(`/api/v1/media/assets/${okSvg.body.asset.id}/content`);
    expect(noAuth.status).toBe(401);

    const otherAsset = await repo.getMediaAssetById('00000000-0000-0000-0000-000000000000', okSvg.body.asset.id);
    expect(otherAsset).toBeNull();
  });

  it('handles Hindi Unicode SRT/VTT generation, parsing, editing, timing validation, and never claims ASR', async () => {
    const hindiText = 'नमस्ते! आदित्य-L1 सूर्य और पृथ्वी के L1 बिंदु पर स्थित है।';
    const aligned = buildSceneAlignedSubtitles({
      scenes: [
        { narration: hindiText, estimatedDurationSec: 5 },
        { narration: 'This point is 1.5 million km from Earth.', estimatedDurationSec: 5 }
      ],
      narrationDurationMs: 10_000,
      format: 'srt'
    });
    const srtReport = validateSubtitles({ content: aligned.content, format: 'srt', maxDurationMs: 10_000 });
    expect(srtReport.valid).toBe(true);
    expect(srtReport.containsDevanagari).toBe(true);
    expect(srtReport.encoding).toBe('utf-8');
    // Splits Hindi narration on "!" into 2 cues + 1 English cue = 3 aligned cues
    expect(srtReport.cueCount).toBe(3);

    const vtt = generateVtt(aligned.cues);
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(validateSubtitles({ content: vtt, format: 'vtt', maxDurationMs: 10_000 }).valid).toBe(true);

    // Overlapping cues rejected
    const overlapping = generateSrt([
      { index: 1, startMs: 0, endMs: 3000, text: 'पहला वाक्य' },
      { index: 2, startMs: 2000, endMs: 5000, text: 'दूसरा वाक्य' }
    ]);
    const overlapReport = validateSubtitles({ content: overlapping, format: 'srt' });
    expect(overlapReport.valid).toBe(false);
    expect(overlapReport.overlaps.length).toBe(1);

    // Duration mismatch warning
    const mismatch = validateSubtitles({ content: aligned.content, format: 'srt', maxDurationMs: 5_000 });
    expect(mismatch.warnings.length).toBeGreaterThanOrEqual(1);

    // API prepare + edit + UTF-8 roundtrip
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-p5a-sub-'));
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const config = makePhase5Config();
    const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: ':memory:' });
    await repo.initialize();
    cleanups.push(() => repo.close());
    const storage = new LocalTempArtifactStorage(tmpDir, repo);
    const app = createApp({ config, repo, artifactStorage: storage });
    const { token, projectId } = await bootstrapProject(app, config.bootstrapSecret);

    const prepRes = await request(app)
      .post('/api/v1/media/subtitles/prepare')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        title: 'Hindi Captions',
        format: 'srt',
        language: 'Hindi',
        origin: 'OWNER_UPLOADED',
        rawContent: aligned.content
      });
    expect(prepRes.status).toBe(201);
    expect(prepRes.body.asrPerformed).toBe(false);
    expect(prepRes.body.asset.encoding).toBe('utf-8');
    expect(prepRes.body.content).toContain('आदित्य-L1');

    const editedSrt = generateSrt([
      { index: 1, startMs: 0, endMs: 4000, text: 'अंतरिक्ष विज्ञान हिंदी उपशीर्षक संपादित।' }
    ]);
    const patchRes = await request(app)
      .patch(`/api/v1/media/subtitles/${prepRes.body.asset.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ rawContent: editedSrt, format: 'srt', language: 'Hindi' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.validationReport.containsDevanagari).toBe(true);
    expect(patchRes.body.asset.cueCount).toBe(1);
  });

  it('runs fixture artifacts, worker media-job leases/retries/cancellations, READY output check, storage quota pause & DB restart persistence', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-p5a-jobs-'));
    const sqlitePath = path.join(tmpDir, 'phase5a.sqlite');
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const config = makePhase5Config({ SQLITE_PATH: sqlitePath });
    const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath });
    await repo.initialize();
    const storage = new LocalTempArtifactStorage(tmpDir, repo);
    const app = createApp({ config, repo, artifactStorage: storage });
    const { token, projectId } = await bootstrapProject(app, config.bootstrapSecret);

    // 1. Explicitly labeled ORIGINAL_FIXTURE voice tone & PNG graphic
    const voiceFix = await request(app)
      .post('/api/v1/media/voice/requests')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        sceneId: 'sc-1',
        narrationText: 'Test fixture audio request',
        language: 'Hindi',
        format: 'wav',
        idempotencyKey: 'fix-voice-1',
        fixtureMode: true
      });
    expect(voiceFix.status).toBe(201);
    expect(voiceFix.body.origin).toBe('ORIGINAL_FIXTURE');
    expect(voiceFix.body.asset.metadata.isSpeech).toBe(false);
    expect(voiceFix.body.job.state).toBe('READY');

    // Duplicate idempotencyKey deduplicates safely
    const dupVoice = await request(app)
      .post('/api/v1/media/voice/requests')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        sceneId: 'sc-1',
        narrationText: 'Duplicate attempt',
        language: 'Hindi',
        format: 'wav',
        idempotencyKey: 'fix-voice-1',
        fixtureMode: true
      });
    expect(dupVoice.status).toBe(200);
    expect(dupVoice.body.deduplicated).toBe(true);

    const visualFix = await request(app)
      .post('/api/v1/media/visual/requests')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        sceneId: 'sc-1',
        prompt: 'Test fixture diagram',
        assetRole: 'diagram',
        format: 'png',
        idempotencyKey: 'fix-visual-1',
        fixtureMode: true
      });
    expect(visualFix.status).toBe(201);
    expect(visualFix.body.origin).toBe('ORIGINAL_FIXTURE');
    expect(visualFix.body.asset.width).toBeGreaterThan(0);

    // 2. Cloud worker media job lease -> heartbeat -> refuse READY without valid asset -> retry -> READY -> cancel
    const queued = await request(app)
      .post('/api/v1/media/voice/requests')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        sceneId: 'sc-2',
        narrationText: 'Queued worker lifecycle check',
        language: 'English',
        format: 'wav',
        idempotencyKey: 'worker-media-job-1',
        queueForWorker: true
      });
    expect(queued.status).toBe(202);
    const jobId = queued.body.job.id as string;

    const leased = await request(app)
      .post('/api/v1/workers/media-jobs/lease')
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'remote-worker-test', leaseSeconds: 120 });
    expect(leased.status).toBe(200);
    expect(leased.body.job.id).toBe(jobId);
    expect(leased.body.job.state).toBe('PROCESSING');

    // Wrong worker cannot renew or complete lease
    const wrongWorker = await request(app)
      .post(`/api/v1/workers/media-jobs/${jobId}/heartbeat`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'attacker-worker', leaseSeconds: 120 });
    expect(wrongWorker.status).toBe(403);

    // Cannot mark READY without valid outputAssetId
    const fakeReady = await request(app)
      .post(`/api/v1/workers/media-jobs/${jobId}/complete`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'remote-worker-test', state: 'READY', verificationReport: {} });
    expect(fakeReady.status).toBe(400);
    expect(fakeReady.body.error).toBe('MISSING_VALID_OUTPUT');

    // Retryable failure requeues automatically
    const failOnce = await request(app)
      .post(`/api/v1/workers/media-jobs/${jobId}/complete`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({
        workerId: 'remote-worker-test',
        state: 'FAILED',
        retryable: true,
        errorCode: 'MEDIA_PROVIDER_UNAVAILABLE',
        errorMessage: 'Transient worker outage'
      });
    expect(failOnce.status).toBe(200);
    expect(failOnce.body.job.state).toBe('QUEUED');
    expect(failOnce.body.job.retryCount).toBe(1);

    // Re-claim and cancel cleanly
    await request(app)
      .post('/api/v1/workers/media-jobs/lease')
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'remote-worker-test', leaseSeconds: 120 });
    const cancelled = await request(app)
      .post(`/api/v1/media/jobs/${jobId}/cancel`)
      .set('Authorization', `Bearer ${token}`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.job.state).toBe('CANCELLED');

    // 3. Storage quota enforcement pauses new uploads/requests honestly
    const tinyStorage = new LocalTempArtifactStorage(path.join(tmpDir, 'tiny'), repo, 10);
    const tinyApp = createApp({ config, repo, artifactStorage: tinyStorage });
    const quotaBlock = await request(tinyApp)
      .post('/api/v1/media/voice/requests')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        sceneId: 'sc-3',
        narrationText: 'Quota test',
        language: 'English',
        format: 'wav',
        idempotencyKey: 'quota-paused-1'
      });
    expect(quotaBlock.status).toBe(429);
    expect(quotaBlock.body.error).toBe('STORAGE_QUOTA_EXCEEDED');
    expect(quotaBlock.body.job.state).toBe('BLOCKED');

    // 4. DB restart persistence check
    await repo.close();
    const repo2 = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath });
    await repo2.initialize();
    cleanups.push(() => repo2.close());
    const app2 = createApp({ config, repo: repo2, artifactStorage: storage });
    const loginRes = await request(app2)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@autotube.local', password: 'StrongPassword#2026' });
    const token2 = loginRes.body.token as string;
    const assetsAfter = await request(app2)
      .get(`/api/v1/media/assets?projectId=${projectId}`)
      .set('Authorization', `Bearer ${token2}`);
    expect(assetsAfter.status).toBe(200);
    expect(assetsAfter.body.assets.length).toBe(2);
    expect(assetsAfter.body.assets.every((a: { origin: string }) => a.origin === 'ORIGINAL_FIXTURE')).toBe(true);
  }, 15000);
});
