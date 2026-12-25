import zlib from 'node:zlib';
import type {
  AudioNormalizationMetadata,
  MediaAssetType,
  MediaProviderDescriptor,
  MediaValidationReport,
  PrepareSubtitleInput,
  SubtitleCue,
  SubtitleFormat,
  VisualGenerationInput,
  VisualGenerationOutput,
  VoiceGenerationInput,
  VoiceGenerationOutput
} from '@autotube/shared';
import {
  MAX_INLINE_AUDIO_BYTES,
  MAX_INLINE_SUBTITLE_BYTES,
  MAX_INLINE_VISUAL_BYTES,
  parseWavHeader,
  validateAndSanitizeMediaBuffer
} from './mediaSecurity.js';
import { buildSceneAlignedSubtitles, generateSrt, generateVtt, validateSubtitles } from './subtitleEngine.js';

export interface VoiceGenerationProvider {
  readonly descriptor: MediaProviderDescriptor;
  generateNarration(input: VoiceGenerationInput): Promise<VoiceGenerationOutput>;
}

export interface VisualGenerationProvider {
  readonly descriptor: MediaProviderDescriptor;
  generateVisual(input: VisualGenerationInput): Promise<VisualGenerationOutput>;
}

export interface SubtitleProvider {
  readonly descriptor: MediaProviderDescriptor;
  prepareSubtitles(input: {
    scenes: Array<{ narration: string; estimatedDurationSec: number }>;
    cues?: SubtitleCue[];
    rawContent?: string;
    format: SubtitleFormat;
    narrationDurationMs?: number;
    origin: PrepareSubtitleInput['origin'];
  }): Promise<{
    ok: boolean;
    providerId: string;
    content?: string;
    cues?: SubtitleCue[];
    encoding?: 'utf-8';
    errorCode?: string;
    message?: string;
    asrPerformed: false;
  }>;
}

export interface AudioProcessingProvider {
  readonly descriptor: MediaProviderDescriptor;
  analyzeAudio(buffer: Buffer, mimeType: string): Promise<{
    durationMs: number | null;
    sampleRateHz: number | null;
    channels: number | null;
    normalization: AudioNormalizationMetadata;
  }>;
}

export interface MediaValidationProvider {
  readonly descriptor: MediaProviderDescriptor;
  validateBuffer(params: {
    mediaType: MediaAssetType;
    buffer: Buffer;
    filename: string;
    declaredMimeType: string;
    maxBytesOverride?: number;
    narrationDurationMs?: number;
  }): {
    report: MediaValidationReport;
    sanitizedBuffer: Buffer;
    canonicalExtension: string;
    canonicalMimeType: string | null;
  };
}

export class NullVoiceProvider implements VoiceGenerationProvider {
  public readonly descriptor: MediaProviderDescriptor = {
    providerId: 'null_voice_provider',
    name: 'No Zero-Cost TTS Provider Configured',
    kind: 'voice',
    availabilityState: 'BLOCKED',
    costPolicy: 'INR_0_FREE_ONLY',
    supportedFormats: ['wav', 'mp3'],
    supportedLanguagesOrTypes: ['Hindi', 'English', 'Hinglish'],
    resourceRequirements: {
      requiresFfmpeg: false,
      requiresCloudWorker: true,
      maxSingleFileBytes: MAX_INLINE_AUDIO_BYTES,
      estimatedMemoryMb: 512
    },
    executionTimeoutMs: 120_000,
    errorStates: ['VOICE_PROVIDER_NOT_CONFIGURED', 'MEDIA_PROVIDER_UNAVAILABLE', 'STORAGE_QUOTA_EXCEEDED'],
    verificationRequirements: [
      'Compliant zero-cost TTS engine verified (e.g., open-source Piper/Kokoro on remote cloud worker)',
      'Valid WAV/MP3 header and non-zero duration confirmed'
    ],
    note: 'Honest unavailable default. Live AI voice synthesis is BLOCKED under INR 0 policy; synthetic tone fixtures are NOT speech.'
  };

  async generateNarration(): Promise<VoiceGenerationOutput> {
    return {
      ok: false,
      providerId: this.descriptor.providerId,
      origin: 'UNAVAILABLE',
      errorCode: 'VOICE_PROVIDER_NOT_CONFIGURED',
      message:
        'No compliant zero-cost TTS provider is configured. Upload owner audio (WAV/MP3) or explicitly run a labeled ORIGINAL_FIXTURE tone test.'
    };
  }
}

export class NullVisualProvider implements VisualGenerationProvider {
  public readonly descriptor: MediaProviderDescriptor = {
    providerId: 'null_visual_provider',
    name: 'No Zero-Cost AI Image Provider Configured',
    kind: 'visual',
    availabilityState: 'BLOCKED',
    costPolicy: 'INR_0_FREE_ONLY',
    supportedFormats: ['png', 'jpeg', 'webp', 'svg'],
    supportedLanguagesOrTypes: ['illustration', 'diagram', 'chart', 'background', 'text_card'],
    resourceRequirements: {
      requiresFfmpeg: false,
      requiresCloudWorker: true,
      maxSingleFileBytes: MAX_INLINE_VISUAL_BYTES,
      estimatedMemoryMb: 512
    },
    executionTimeoutMs: 120_000,
    errorStates: ['VISUAL_PROVIDER_NOT_CONFIGURED', 'UNSAFE_SVG_REJECTED', 'MEDIA_PROVIDER_UNAVAILABLE'],
    verificationRequirements: [
      'Compliant zero-cost visual generator or licensed source verified',
      'Magic bytes, dimensions, license, and SHA-256 checksum verified'
    ],
    note: 'Honest unavailable default. Live AI image generation is BLOCKED under INR 0 policy; upload owner graphics or external licensed assets with provenance.'
  };

  async generateVisual(): Promise<VisualGenerationOutput> {
    return {
      ok: false,
      providerId: this.descriptor.providerId,
      origin: 'UNAVAILABLE',
      errorCode: 'VISUAL_PROVIDER_NOT_CONFIGURED',
      message:
        'No compliant zero-cost visual generation provider is configured. Upload owner-created or licensed visual assets with provenance.'
    };
  }
}

export class NullSubtitleProvider implements SubtitleProvider {
  public readonly descriptor: MediaProviderDescriptor = {
    providerId: 'null_asr_subtitle_provider',
    name: 'No Automatic Speech Transcription (ASR) Provider Configured',
    kind: 'subtitle',
    availabilityState: 'BLOCKED',
    costPolicy: 'INR_0_FREE_ONLY',
    supportedFormats: ['srt', 'vtt'],
    supportedLanguagesOrTypes: ['Hindi', 'English', 'Hinglish'],
    resourceRequirements: {
      requiresFfmpeg: false,
      requiresCloudWorker: true,
      maxSingleFileBytes: MAX_INLINE_SUBTITLE_BYTES,
      estimatedMemoryMb: 512
    },
    executionTimeoutMs: 60_000,
    errorStates: ['SUBTITLE_ASR_NOT_CONFIGURED', 'INVALID_SUBTITLE_TIMING'],
    verificationRequirements: ['Audio-aligned ASR engine explicitly verified before enabling automatic transcription'],
    note: 'Automatic speech transcription is unavailable. Use script-aligned or manually supplied SRT/VTT preparation instead.'
  };

  async prepareSubtitles() {
    return {
      ok: false,
      providerId: this.descriptor.providerId,
      errorCode: 'SUBTITLE_ASR_NOT_CONFIGURED',
      message:
        'No automatic speech transcription (ASR) provider is configured; supply script text or manual cues explicitly.',
      asrPerformed: false as const
    };
  }
}

export class DeterministicScriptSubtitleProvider implements SubtitleProvider {
  public readonly descriptor: MediaProviderDescriptor = {
    providerId: 'script_aligned_subtitle_prep',
    name: 'Deterministic Script-Aligned SRT/VTT Preparer (No ASR)',
    kind: 'subtitle',
    availabilityState: 'READY',
    costPolicy: 'INR_0_FREE_ONLY',
    supportedFormats: ['srt', 'vtt'],
    supportedLanguagesOrTypes: ['Hindi (Devanagari UTF-8)', 'English', 'Hinglish'],
    resourceRequirements: {
      requiresFfmpeg: false,
      requiresCloudWorker: false,
      maxSingleFileBytes: MAX_INLINE_SUBTITLE_BYTES,
      estimatedMemoryMb: 32
    },
    executionTimeoutMs: 10_000,
    errorStates: ['INVALID_SUBTITLE_TIMING', 'MEDIA_VALIDATION_FAILED'],
    verificationRequirements: ['UTF-8 NFC encoding, valid timestamps, no overlapping cues'],
    note: 'Aligns supplied/storyboard text proportionally across duration. Does NOT perform automatic speech transcription (ASR).'
  };

  async prepareSubtitles(input: {
    scenes: Array<{ narration: string; estimatedDurationSec: number }>;
    cues?: SubtitleCue[];
    rawContent?: string;
    format: SubtitleFormat;
    narrationDurationMs?: number;
    origin: PrepareSubtitleInput['origin'];
  }) {
    let content = '';
    if (input.rawContent) {
      content = input.rawContent.replace(/^\uFEFF/, '').normalize('NFC').trim();
    } else if (input.cues && input.cues.length > 0) {
      content = input.format === 'vtt' ? generateVtt(input.cues) : generateSrt(input.cues);
    } else if (input.scenes.length > 0) {
      const built = buildSceneAlignedSubtitles({
        scenes: input.scenes,
        narrationDurationMs: input.narrationDurationMs,
        format: input.format
      });
      content = built.content;
    } else {
      return {
        ok: false,
        providerId: this.descriptor.providerId,
        errorCode: 'INVALID_SUBTITLE_TIMING',
        message: 'Provide raw SRT/VTT content, explicit cues, or storyboard/script scenes.',
        asrPerformed: false as const
      };
    }

    const report = validateSubtitles({
      content,
      format: input.format,
      maxDurationMs: input.narrationDurationMs
    });
    if (!report.valid) {
      return {
        ok: false,
        providerId: this.descriptor.providerId,
        errorCode: 'INVALID_SUBTITLE_TIMING',
        message: report.errors.join('; '),
        asrPerformed: false as const
      };
    }

    return {
      ok: true,
      providerId: this.descriptor.providerId,
      content,
      encoding: 'utf-8' as const,
      asrPerformed: false as const
    };
  }
}

export class LocalAudioProcessingProvider implements AudioProcessingProvider {
  public readonly descriptor: MediaProviderDescriptor = {
    providerId: 'local_audio_metadata_analyzer',
    name: 'PCM/MP3 Header & Loudness Metadata Analyzer',
    kind: 'audio_processing',
    availabilityState: 'READY',
    costPolicy: 'INR_0_FREE_ONLY',
    supportedFormats: ['wav', 'mp3'],
    supportedLanguagesOrTypes: ['metadata', 'sample_rate', 'duration', 'normalization_estimate'],
    resourceRequirements: {
      requiresFfmpeg: false,
      requiresCloudWorker: false,
      maxSingleFileBytes: MAX_INLINE_AUDIO_BYTES,
      estimatedMemoryMb: 32
    },
    executionTimeoutMs: 10_000,
    errorStates: ['MEDIA_VALIDATION_FAILED'],
    verificationRequirements: ['Header parse matches declared MIME and duration > 0'],
    note: 'Measures WAV PCM16 peak/RMS normalization targets (-16 LUFS target) without paid external audio APIs.'
  };

  async analyzeAudio(buffer: Buffer, mimeType: string) {
    if (mimeType === 'audio/wav') {
      const info = parseWavHeader(buffer);
      if (info) {
        return {
          durationMs: info.durationMs,
          sampleRateHz: info.sampleRateHz,
          channels: info.channels,
          normalization: info.normalization
        };
      }
    }
    return {
      durationMs: null,
      sampleRateHz: null,
      channels: null,
      normalization: {
        integratedLufsEstimate: null,
        peakDbfs: null,
        rmsDbfs: null,
        targetLufs: -16,
        recommendedGainDb: null,
        measuredVia: 'unavailable' as const
      }
    };
  }
}

export class LocalMediaValidationProvider implements MediaValidationProvider {
  public readonly descriptor: MediaProviderDescriptor = {
    providerId: 'autotube_media_validator',
    name: 'AutoTube Shield Media & Security Validator',
    kind: 'validation',
    availabilityState: 'READY',
    costPolicy: 'INR_0_FREE_ONLY',
    supportedFormats: ['wav', 'mp3', 'png', 'jpeg', 'webp', 'svg', 'srt', 'vtt'],
    supportedLanguagesOrTypes: ['magic_bytes', 'dimensions', 'svg_sanitization', 'subtitle_timing'],
    resourceRequirements: {
      requiresFfmpeg: false,
      requiresCloudWorker: false,
      maxSingleFileBytes: MAX_INLINE_VISUAL_BYTES,
      estimatedMemoryMb: 32
    },
    executionTimeoutMs: 10_000,
    errorStates: ['MIME_SPOOF_DETECTED', 'UNSAFE_SVG_REJECTED', 'MEDIA_FILE_TOO_LARGE', 'MEDIA_VALIDATION_FAILED'],
    verificationRequirements: ['Magic bytes, extension cross-check, size caps, SVG XSS scan'],
    note: 'Never trusts client-supplied MIME types; rejects spoofed files and active SVG payloads.'
  };

  validateBuffer(params: {
    mediaType: MediaAssetType;
    buffer: Buffer;
    filename: string;
    declaredMimeType: string;
    maxBytesOverride?: number;
    narrationDurationMs?: number;
  }) {
    return validateAndSanitizeMediaBuffer(params);
  }
}

/**
 * Original synthetic fixture generators strictly for automated testing & pipeline validation.
 * NEVER claim outputs as AI-generated speech or AI-generated imagery.
 */
export function generateSyntheticToneWavFixture(durationSec = 2, sampleRateHz = 22050, frequencyHz = 440): Buffer {
  const numSamples = Math.max(100, Math.floor(durationSec * sampleRateHz));
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRateHz, 24);
  buf.writeUInt32LE(sampleRateHz * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * frequencyHz * i) / sampleRateHz) * 8000);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

export function generateSyntheticTestPngFixture(
  width = 320,
  height = 180,
  rgb: [number, number, number] = [30, 58, 138]
): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 3;
      const stripe = y > height * 0.42 && y < height * 0.58 && x > width * 0.15 && x < width * 0.85;
      raw[px] = stripe ? 139 : rgb[0];
      raw[px + 1] = stripe ? 92 : rgb[1];
      raw[px + 2] = stripe ? 246 : rgb[2];
    }
  }
  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', compressed), pngChunk('IEND', Buffer.alloc(0))]);
}

export function generateSyntheticTestSvgFixture(label = 'ORIGINAL TEST FIXTURE', width = 640, height = 360): Buffer {
  const escaped = label.replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#0f172a"/>
  <rect x="40" y="40" width="${width - 80}" height="${height - 80}" rx="12" fill="#1e293b" stroke="#6366f1" stroke-width="2"/>
  <text x="${Math.round(width / 2)}" y="${Math.round(height / 2)}" fill="#e2e8f0" font-family="sans-serif" font-size="24" text-anchor="middle">${escaped}</text>
</svg>`;
  return Buffer.from(svg, 'utf8');
}

export interface MediaProviderRegistry {
  voice: VoiceGenerationProvider;
  visual: VisualGenerationProvider;
  subtitleAsr: SubtitleProvider;
  subtitleScript: SubtitleProvider;
  audioProcessor: AudioProcessingProvider;
  validator: MediaValidationProvider;
  listDescriptors(): MediaProviderDescriptor[];
}

export function createDefaultMediaProviderRegistry(
  overrides?: Partial<Omit<MediaProviderRegistry, 'listDescriptors'>>
): MediaProviderRegistry {
  const registry = {
    voice: overrides?.voice ?? new NullVoiceProvider(),
    visual: overrides?.visual ?? new NullVisualProvider(),
    subtitleAsr: overrides?.subtitleAsr ?? new NullSubtitleProvider(),
    subtitleScript: overrides?.subtitleScript ?? new DeterministicScriptSubtitleProvider(),
    audioProcessor: overrides?.audioProcessor ?? new LocalAudioProcessingProvider(),
    validator: overrides?.validator ?? new LocalMediaValidationProvider()
  };
  return {
    ...registry,
    listDescriptors: () => [
      registry.voice.descriptor,
      registry.visual.descriptor,
      registry.subtitleAsr.descriptor,
      registry.subtitleScript.descriptor,
      registry.audioProcessor.descriptor,
      registry.validator.descriptor
    ]
  };
}
