import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface FfmpegVerificationLevels {
  ffmpegBinaryDetected: boolean;
  ffmpegCommandExecuted: boolean;
  actualVideoRendered: boolean;
  cloudRenderingExecuted: boolean;
}

export interface FfprobeValidationSummary {
  fileExists: boolean;
  sizeBytes: number;
  width: number;
  height: number;
  videoCodec: string;
  audioCodec: string;
  durationSec: number;
  streamCount: number;
}

export interface SyntheticRenderResult {
  verificationLevels: FfmpegVerificationLevels;
  probeSummary: FfprobeValidationSummary | null;
  outputPath: string | null;
  error: string | null;
}

/**
 * Generates an uncompressed 24-bit BMP image buffer (zero external image dependencies).
 */
export function createSolidSceneBmp(
  width: number,
  height: number,
  baseRgb: [number, number, number],
  accentRgb: [number, number, number]
): Buffer {
  const rowStride = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowStride * height;
  const fileSize = 54 + pixelBytes;
  const buf = Buffer.alloc(fileSize);

  // BITMAPFILEHEADER (14 bytes)
  buf.write('BM', 0, 'ascii');
  buf.writeUInt32LE(fileSize, 2);
  buf.writeUInt32LE(54, 10);

  // BITMAPINFOHEADER (40 bytes)
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22);
  buf.writeUInt16LE(1, 26); // planes
  buf.writeUInt16LE(24, 28); // bpp
  buf.writeUInt32LE(pixelBytes, 34);

  const [br, bg, bb] = baseRgb;
  const [ar, ag, ab] = accentRgb;
  const bandTop = Math.floor(height * 0.38);
  const bandBottom = Math.floor(height * 0.62);

  for (let y = 0; y < height; y++) {
    const rowOffset = 54 + y * rowStride;
    const inBand = y >= bandTop && y <= bandBottom;
    for (let x = 0; x < width; x++) {
      const px = rowOffset + x * 3;
      const inCenterBar = inBand && x >= Math.floor(width * 0.15) && x <= Math.floor(width * 0.85);
      // BMP stores BGR
      buf[px] = inCenterBar ? ab : bb;
      buf[px + 1] = inCenterBar ? ag : bg;
      buf[px + 2] = inCenterBar ? ar : br;
    }
  }

  return buf;
}

/**
 * Generates a 16-bit mono PCM WAV buffer containing two distinct frequency tones
 * representing Scene 1 and Scene 2 audio tracks.
 */
export function createTwoToneWav(durationSec = 4, sampleRate = 44100): Buffer {
  const numSamples = Math.floor(durationSec * sampleRate);
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // Byte rate
  buf.writeUInt16LE(2, 32); // Block align
  buf.writeUInt16LE(16, 34); // Bits per sample
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);

  const halfSamples = Math.floor(numSamples / 2);
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const freq = i < halfSamples ? 440 : 523.25;
    const sample = Math.round(Math.sin(2 * Math.PI * freq * t) * 9000);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

export async function runSyntheticRenderTest(options?: {
  keepOutput?: boolean;
  workDir?: string;
}): Promise<SyntheticRenderResult> {
  const levels: FfmpegVerificationLevels = {
    ffmpegBinaryDetected: false,
    ffmpegCommandExecuted: false,
    actualVideoRendered: false,
    cloudRenderingExecuted: false
  };

  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 5_000 });
    await execFileAsync('ffprobe', ['-version'], { timeout: 5_000 });
    levels.ffmpegBinaryDetected = true;
  } catch (err) {
    return {
      verificationLevels: levels,
      probeSummary: null,
      outputPath: null,
      error: `FFmpeg/FFprobe binary unavailable: ${err instanceof Error ? err.message : String(err)}`
    };
  }

  const workDir = options?.workDir ?? (await fs.mkdtemp(path.join(os.tmpdir(), 'autotube-synth-')));
  const keepOutput = options?.keepOutput ?? false;
  const outputPath = path.join(workDir, 'output.mp4');

  try {
    await Promise.all([
      fs.writeFile(path.join(workDir, 'scene1.bmp'), createSolidSceneBmp(1280, 720, [14, 24, 48], [59, 130, 246])),
      fs.writeFile(path.join(workDir, 'scene2.bmp'), createSolidSceneBmp(1280, 720, [24, 18, 48], [139, 92, 246])),
      fs.writeFile(path.join(workDir, 'narration.wav'), createTwoToneWav(4)),
      fs.writeFile(
        path.join(workDir, 'captions.srt'),
        [
          '1',
          '00:00:00,100 --> 00:00:01,900',
          'AutoTube AI Scene 1: Synthetic Video Verification',
          '',
          '2',
          '00:00:02,100 --> 00:00:03,900',
          'AutoTube AI Scene 2: FFmpeg + FFprobe Pipeline',
          ''
        ].join('\n'),
        'utf8'
      )
    ]);

    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-loop',
        '1',
        '-t',
        '2',
        '-i',
        'scene1.bmp',
        '-loop',
        '1',
        '-t',
        '2',
        '-i',
        'scene2.bmp',
        '-i',
        'narration.wav',
        '-filter_complex',
        '[0:v]scale=1280:720,fps=30,format=yuv420p[v0];[1:v]scale=1280:720,fps=30,format=yuv420p[v1];[v0][v1]concat=n=2:v=1:a=0,subtitles=captions.srt[vout]',
        '-map',
        '[vout]',
        '-map',
        '2:a',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-shortest',
        '-movflags',
        '+faststart',
        'output.mp4'
      ],
      { cwd: workDir, timeout: 60_000 }
    );
    levels.ffmpegCommandExecuted = true;

    const stat = await fs.stat(outputPath);
    const { stdout: probeStdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', 'output.mp4'],
      { cwd: workDir, timeout: 10_000 }
    );

    const parsed = JSON.parse(probeStdout) as {
      streams?: Array<{
        codec_type?: string;
        codec_name?: string;
        width?: number;
        height?: number;
      }>;
      format?: { duration?: string };
    };

    const streams = parsed.streams ?? [];
    const videoStream = streams.find((s) => s.codec_type === 'video');
    const audioStream = streams.find((s) => s.codec_type === 'audio');
    const durationSec = Number.parseFloat(parsed.format?.duration ?? '0');

    if (
      stat.size <= 0 ||
      !videoStream ||
      !audioStream ||
      videoStream.width !== 1280 ||
      videoStream.height !== 720 ||
      durationSec < 3.5 ||
      durationSec > 4.5
    ) {
      return {
        verificationLevels: levels,
        probeSummary: null,
        outputPath: keepOutput ? outputPath : null,
        error: `FFprobe validation failed: streams=${streams.length}, duration=${durationSec}`
      };
    }

    levels.actualVideoRendered = true;
    levels.cloudRenderingExecuted = process.env.GITHUB_ACTIONS === 'true' && process.platform === 'linux';

    return {
      verificationLevels: levels,
      probeSummary: {
        fileExists: true,
        sizeBytes: stat.size,
        width: videoStream.width,
        height: videoStream.height,
        videoCodec: videoStream.codec_name ?? 'unknown',
        audioCodec: audioStream.codec_name ?? 'unknown',
        durationSec,
        streamCount: streams.length
      },
      outputPath: keepOutput ? outputPath : null,
      error: null
    };
  } catch (err) {
    return {
      verificationLevels: levels,
      probeSummary: null,
      outputPath: keepOutput ? outputPath : null,
      error: err instanceof Error ? err.message : String(err)
    };
  } finally {
    if (!keepOutput) {
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
