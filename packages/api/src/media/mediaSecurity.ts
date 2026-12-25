import crypto from 'node:crypto';
import {
  redactSensitiveData,
  type AudioNormalizationMetadata,
  type MediaAssetType,
  type MediaValidationReport,
  type SubtitleFormat
} from '@autotube/shared';
import { assertSafePublicUrl } from '../research/researchEngine.js';
import { validateSubtitles } from './subtitleEngine.js';

export const MAX_INLINE_AUDIO_BYTES = 4 * 1024 * 1024;
export const MAX_INLINE_VISUAL_BYTES = 4 * 1024 * 1024;
export const MAX_INLINE_SUBTITLE_BYTES = 512 * 1024;
export const MAX_IMAGE_DIMENSION = 8192;

const EXTENSION_MIME_MAP: Record<string, string[]> = {
  wav: ['audio/wav', 'audio/x-wav', 'audio/wave'],
  mp3: ['audio/mpeg', 'audio/mp3'],
  png: ['image/png'],
  jpg: ['image/jpeg'],
  jpeg: ['image/jpeg'],
  webp: ['image/webp'],
  svg: ['image/svg+xml'],
  srt: ['application/x-subrip', 'text/plain', 'text/srt'],
  vtt: ['text/vtt', 'text/plain']
};

const CANONICAL_MIME_EXT: Record<string, string> = {
  'audio/wav': 'wav',
  'audio/mpeg': 'mp3',
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'application/x-subrip': 'srt',
  'text/vtt': 'vtt'
};

export function sanitizeFilenameAndExtension(rawFilename: string): {
  baseName: string;
  extension: string;
} {
  if (!rawFilename || rawFilename.includes('\0') || rawFilename.includes('..') || rawFilename.includes('/') || rawFilename.includes('\\')) {
    throw new Error('UNSAFE_STORAGE_PATH: Filename contains disallowed path traversal or control characters');
  }
  const trimmed = rawFilename.trim();
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1) {
    throw new Error('MEDIA_VALIDATION_FAILED: Filename must include a valid file extension');
  }
  const rawBase = trimmed.slice(0, dotIdx);
  const rawExt = trimmed.slice(dotIdx + 1).toLowerCase();
  if (!/^[a-z0-9]{2,5}$/.test(rawExt)) {
    throw new Error('MEDIA_VALIDATION_FAILED: Invalid file extension');
  }
  const safeBase = rawBase.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'asset';
  return { baseName: safeBase, extension: rawExt };
}

export function buildSafeMediaObjectKey(params: {
  userId: string;
  projectId: string;
  mediaType: MediaAssetType;
  extension: string;
}): string {
  const safeUser = params.userId.replace(/[^a-zA-Z0-9-]/g, '');
  const safeProject = params.projectId.replace(/[^a-zA-Z0-9-]/g, '');
  const safeExt = params.extension.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!safeUser || !safeProject || !safeExt) {
    throw new Error('UNSAFE_STORAGE_PATH: Invalid object key segments');
  }
  const uniqueId = crypto.randomUUID();
  return `media/${safeUser}/${safeProject}/${params.mediaType}/${uniqueId}.${safeExt}`;
}

export function validateOptionalSourceUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || rawUrl.trim().length === 0) return null;
  const parsed = assertSafePublicUrl(rawUrl);
  return parsed.toString();
}

export function redactMediaMetadata(metadata: Record<string, unknown>): Record<string, unknown> {
  return redactSensitiveData(metadata) as Record<string, unknown>;
}

export interface WavHeaderInfo {
  audioFormat: number;
  channels: number;
  sampleRateHz: number;
  byteRate: number;
  blockAlign: number;
  bitsPerSample: number;
  dataSizeBytes: number;
  durationMs: number;
  normalization: AudioNormalizationMetadata;
}

export function parseWavHeader(buf: Buffer): WavHeaderInfo | null {
  if (buf.length < 44) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }

  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRateHz = 0;
  let byteRate = 0;
  let blockAlign = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSizeBytes = 0;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const chunkDataStart = offset + 8;

    if (chunkId === 'fmt ' && chunkSize >= 16 && chunkDataStart + 16 <= buf.length) {
      audioFormat = buf.readUInt16LE(chunkDataStart);
      channels = buf.readUInt16LE(chunkDataStart + 2);
      sampleRateHz = buf.readUInt32LE(chunkDataStart + 4);
      byteRate = buf.readUInt32LE(chunkDataStart + 8);
      blockAlign = buf.readUInt16LE(chunkDataStart + 12);
      bitsPerSample = buf.readUInt16LE(chunkDataStart + 14);
    } else if (chunkId === 'data') {
      dataOffset = chunkDataStart;
      dataSizeBytes = Math.min(chunkSize, Math.max(0, buf.length - chunkDataStart));
      break;
    }

    offset = chunkDataStart + chunkSize + (chunkSize % 2);
  }

  if (sampleRateHz <= 0 || channels <= 0 || byteRate <= 0 || dataOffset < 0 || dataSizeBytes <= 0) {
    return null;
  }

  const durationMs = Math.round((dataSizeBytes / byteRate) * 1000);
  let normalization: AudioNormalizationMetadata = {
    integratedLufsEstimate: null,
    peakDbfs: null,
    rmsDbfs: null,
    targetLufs: -16,
    recommendedGainDb: null,
    measuredVia: 'unavailable'
  };

  // Measure actual PCM16 peak & RMS levels deterministically for normalization metadata
  if (audioFormat === 1 && bitsPerSample === 16 && dataSizeBytes >= 2) {
    const sampleCount = Math.floor(dataSizeBytes / 2);
    const stride = Math.max(1, Math.floor(sampleCount / 20_000));
    let peak = 0;
    let sumSq = 0;
    let measured = 0;
    for (let i = 0; i < sampleCount; i += stride) {
      const sample = buf.readInt16LE(dataOffset + i * 2) / 32768;
      const abs = Math.abs(sample);
      if (abs > peak) peak = abs;
      sumSq += sample * sample;
      measured++;
    }
    if (measured > 0) {
      const rms = Math.sqrt(sumSq / measured);
      const peakDbfs = peak > 0 ? Number((20 * Math.log10(peak)).toFixed(2)) : -96;
      const rmsDbfs = rms > 0 ? Number((20 * Math.log10(rms)).toFixed(2)) : -96;
      const approxLufs = Number((rmsDbfs - 0.691).toFixed(2));
      normalization = {
        integratedLufsEstimate: approxLufs,
        peakDbfs,
        rmsDbfs,
        targetLufs: -16,
        recommendedGainDb: Number((-16 - approxLufs).toFixed(2)),
        measuredVia: 'pcm_header_scan'
      };
    }
  }

  return {
    audioFormat,
    channels,
    sampleRateHz,
    byteRate,
    blockAlign,
    bitsPerSample,
    dataSizeBytes,
    durationMs,
    normalization
  };
}

export interface Mp3HeaderInfo {
  sampleRateHz: number;
  channels: number;
  bitrateKbps: number;
  durationMs: number;
}

const MPEG1_L3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MPEG1_SAMPLE_RATES = [44100, 48000, 32000, 0];
const MPEG2_L3_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const MPEG2_SAMPLE_RATES = [22050, 24000, 16000, 0];

export function parseMp3Header(buf: Buffer): Mp3HeaderInfo | null {
  if (buf.length < 4) return null;
  let offset = 0;

  // Skip ID3v2 tag if present
  if (buf.length >= 10 && buf.toString('ascii', 0, 3) === 'ID3') {
    const tagSize =
      ((buf[6]! & 0x7f) << 21) |
      ((buf[7]! & 0x7f) << 14) |
      ((buf[8]! & 0x7f) << 7) |
      (buf[9]! & 0x7f);
    offset = 10 + tagSize;
  }

  while (offset + 4 <= buf.length && offset < 65536) {
    const b0 = buf[offset]!;
    const b1 = buf[offset + 1]!;
    const b2 = buf[offset + 2]!;
    const b3 = buf[offset + 3]!;
    if (b0 === 0xff && (b1 & 0xe0) === 0xe0) {
      const versionBits = (b1 >> 3) & 0x03;
      const layerBits = (b1 >> 1) & 0x03;
      const bitrateIdx = (b2 >> 4) & 0x0f;
      const sampleRateIdx = (b2 >> 2) & 0x03;
      const channelMode = (b3 >> 6) & 0x03;

      if (versionBits !== 1 && layerBits === 1 && bitrateIdx > 0 && bitrateIdx < 15 && sampleRateIdx < 3) {
        const isMpeg1 = versionBits === 3;
        const bitrateKbps = isMpeg1 ? MPEG1_L3_BITRATES[bitrateIdx]! : MPEG2_L3_BITRATES[bitrateIdx]!;
        const sampleRateHz = isMpeg1 ? MPEG1_SAMPLE_RATES[sampleRateIdx]! : MPEG2_SAMPLE_RATES[sampleRateIdx]!;
        if (bitrateKbps > 0 && sampleRateHz > 0) {
          const audioBytes = Math.max(1, buf.length - offset);
          const durationMs = Math.round((audioBytes * 8) / bitrateKbps);
          return {
            sampleRateHz,
            channels: channelMode === 3 ? 1 : 2,
            bitrateKbps,
            durationMs
          };
        }
      }
    }
    offset++;
  }
  return null;
}

export function parsePngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.subarray(0, 8).equals(sig)) return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width <= 0 || height <= 0) return null;
  return { width, height };
}

export function parseJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return null;
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = buf[offset + 1]!;
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (offset + 4 > buf.length) break;
    const len = buf.readUInt16BE(offset + 2);
    if (len < 2) return null;
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)) {
      if (offset + 9 <= buf.length) {
        const height = buf.readUInt16BE(offset + 5);
        const width = buf.readUInt16BE(offset + 7);
        if (width > 0 && height > 0) return { width, height };
      }
      return null;
    }
    offset += 2 + len;
  }
  return null;
}

export function parseWebpDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 25) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X' && buf.length >= 30) {
    const width = 1 + buf.readUIntLE(24, 3);
    const height = 1 + buf.readUIntLE(27, 3);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    if (buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      const width = buf.readUInt16LE(26) & 0x3fff;
      const height = buf.readUInt16LE(28) & 0x3fff;
      return width > 0 && height > 0 ? { width, height } : null;
    }
  }
  if (chunk === 'VP8L' && buf.length >= 25 && buf[20] === 0x2f) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

const DANGEROUS_SVG_PATTERNS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /<!DOCTYPE|<!ENTITY/i, reason: 'XML DOCTYPE/ENTITY declarations (XXE risk) are forbidden in SVG' },
  { pattern: /<script\b/i, reason: '<script> tags are forbidden in SVG' },
  { pattern: /<foreignObject\b/i, reason: '<foreignObject> tags are forbidden in SVG' },
  { pattern: /<(?:iframe|object|embed|applet|link|meta)\b/i, reason: 'Active embedded HTML tags are forbidden in SVG' },
  { pattern: /\bon[a-z]+\s*=/i, reason: 'Inline event handlers (on*=) are forbidden in SVG' },
  { pattern: /(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/i, reason: 'Active script/HTML URIs are forbidden in SVG' },
  { pattern: /expression\s*\(/i, reason: 'CSS expression() is forbidden in SVG' },
  { pattern: /(?:xlink:)?href\s*=\s*["'](?!#)/i, reason: 'External/non-fragment href references are forbidden in SVG' },
  { pattern: /\burl\s*\(\s*["']?(?!#)/i, reason: 'External CSS url() references are forbidden in SVG' }
];

export function sanitizeAndInspectSvg(rawBuffer: Buffer): {
  safe: boolean;
  sanitizedBuffer?: Buffer;
  width: number | null;
  height: number | null;
  errors: string[];
} {
  const errors: string[] = [];
  if (rawBuffer.includes(0x00)) {
    return { safe: false, width: null, height: null, errors: ['SVG contains binary null bytes'] };
  }
  const text = rawBuffer.toString('utf8').trim();
  if (!/<svg\b[^>]*>/i.test(text) || !/<\/svg\s*>/i.test(text)) {
    return { safe: false, width: null, height: null, errors: ['Content does not contain a valid <svg> root element'] };
  }

  for (const check of DANGEROUS_SVG_PATTERNS) {
    if (check.pattern.test(text)) {
      errors.push(`UNSAFE_SVG_REJECTED: ${check.reason}`);
    }
  }
  if (errors.length > 0) {
    return { safe: false, width: null, height: null, errors };
  }

  // Strip XML comments & processing instructions to keep stored SVG minimal and predictable
  const cleaned = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?(?!xml\b)[\s\S]*?\?>/gi, '')
    .trim();

  const openTagMatch = cleaned.match(/<svg\b[^>]*>/i);
  const openTag = openTagMatch?.[0] ?? '';
  const widthAttr = openTag.match(/\bwidth\s*=\s*["'](\d+(?:\.\d+)?)(?:px)?["']/i);
  const heightAttr = openTag.match(/\bheight\s*=\s*["'](\d+(?:\.\d+)?)(?:px)?["']/i);
  const viewBoxAttr = openTag.match(/\bviewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*["']/i);

  const width = widthAttr ? Math.round(Number(widthAttr[1])) : viewBoxAttr ? Math.round(Number(viewBoxAttr[1])) : null;
  const height = heightAttr ? Math.round(Number(heightAttr[1])) : viewBoxAttr ? Math.round(Number(viewBoxAttr[2])) : null;

  return {
    safe: true,
    sanitizedBuffer: Buffer.from(cleaned, 'utf8'),
    width: width && width > 0 ? width : null,
    height: height && height > 0 ? height : null,
    errors: []
  };
}

export function detectActualMimeType(buf: Buffer, extension: string): string | null {
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') {
    return 'audio/wav';
  }
  if (
    buf.length >= 4 &&
    (buf.toString('ascii', 0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1]! & 0xe0) === 0xe0))
  ) {
    return 'audio/mpeg';
  }
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (extension === 'svg') {
    if (!buf.includes(0x00) && /<svg\b/i.test(buf.toString('utf8'))) {
      return 'image/svg+xml';
    }
    return null;
  }
  if (extension === 'vtt' || extension === 'srt') {
    if (buf.includes(0x00)) return null;
    const text = buf.toString('utf8').replace(/^\uFEFF/, '').trim();
    if (/^WEBVTT\b/.test(text)) return 'text/vtt';
    if (/\d{2}:\d{2}:\d{2},\d{3}\s+-->\s+\d{2}:\d{2}:\d{2},\d{3}/.test(text)) {
      return 'application/x-subrip';
    }
    return null;
  }
  return null;
}

export function validateAndSanitizeMediaBuffer(params: {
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
} {
  const nowIso = new Date().toISOString();
  const errors: string[] = [];
  const warnings: string[] = [];

  let extension = '';
  try {
    extension = sanitizeFilenameAndExtension(params.filename).extension;
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Invalid filename');
  }

  const maxLimit =
    params.maxBytesOverride ??
    (params.mediaType === 'audio'
      ? MAX_INLINE_AUDIO_BYTES
      : params.mediaType === 'visual'
      ? MAX_INLINE_VISUAL_BYTES
      : MAX_INLINE_SUBTITLE_BYTES);

  if (params.buffer.byteLength === 0) {
    errors.push('MEDIA_VALIDATION_FAILED: Uploaded file is empty');
  }
  if (params.buffer.byteLength > maxLimit) {
    errors.push(`MEDIA_FILE_TOO_LARGE: File size (${params.buffer.byteLength} bytes) exceeds limit (${maxLimit} bytes)`);
  }

  const detectedMime = extension ? detectActualMimeType(params.buffer, extension) : null;
  const declaredClean = params.declaredMimeType.trim().toLowerCase().split(';')[0]!;
  const allowedForExt = extension ? EXTENSION_MIME_MAP[extension] ?? [] : [];

  if (extension && allowedForExt.length === 0) {
    errors.push(`MEDIA_VALIDATION_FAILED: Unsupported file extension ".${extension}"`);
  } else if (extension && !allowedForExt.includes(declaredClean)) {
    errors.push(`MIME_SPOOF_DETECTED: Declared MIME "${declaredClean}" does not match extension ".${extension}"`);
  }

  if (!detectedMime) {
    errors.push('MIME_SPOOF_DETECTED: Actual binary signature does not match any supported media format');
  } else if (extension && !allowedForExt.includes(detectedMime)) {
    errors.push(
      `MIME_SPOOF_DETECTED: Actual file signature ("${detectedMime}") does not match extension ".${extension}"`
    );
  }

  // Ensure mediaType matches detected format category
  if (detectedMime) {
    const isAudio = detectedMime.startsWith('audio/');
    const isVisual = detectedMime.startsWith('image/');
    const isSub = detectedMime === 'text/vtt' || detectedMime === 'application/x-subrip';
    if (
      (params.mediaType === 'audio' && !isAudio) ||
      (params.mediaType === 'visual' && !isVisual) ||
      (params.mediaType === 'subtitle' && !isSub)
    ) {
      errors.push(
        `MIME_SPOOF_DETECTED: Detected format "${detectedMime}" does not match requested mediaType "${params.mediaType}"`
      );
    }
  }

  let width: number | null = null;
  let height: number | null = null;
  let durationMs: number | null = null;
  let sampleRateHz: number | null = null;
  let channels: number | null = null;
  let bitsPerSample: number | null = null;
  let sanitizedSvg = false;
  let sanitizedBuffer = params.buffer;
  let normalization: AudioNormalizationMetadata | undefined;
  let subtitleValidation: MediaValidationReport['subtitleValidation'];

  if (detectedMime === 'audio/wav') {
    const wav = parseWavHeader(params.buffer);
    if (!wav) {
      errors.push('MEDIA_VALIDATION_FAILED: Malformed WAV header or missing fmt/data chunk');
    } else {
      durationMs = wav.durationMs;
      sampleRateHz = wav.sampleRateHz;
      channels = wav.channels;
      bitsPerSample = wav.bitsPerSample;
      normalization = wav.normalization;
      if (sampleRateHz < 8000 || sampleRateHz > 96000) {
        errors.push(`MEDIA_VALIDATION_FAILED: Unsupported WAV sample rate ${sampleRateHz} Hz`);
      }
      if (durationMs <= 0) {
        errors.push('MEDIA_VALIDATION_FAILED: WAV duration must be > 0 ms');
      }
    }
  } else if (detectedMime === 'audio/mpeg') {
    const mp3 = parseMp3Header(params.buffer);
    if (!mp3) {
      errors.push('MEDIA_VALIDATION_FAILED: Malformed MP3 frame header');
    } else {
      durationMs = mp3.durationMs;
      sampleRateHz = mp3.sampleRateHz;
      channels = mp3.channels;
      warnings.push('MP3 duration is header-estimated; FFprobe verification recommended on cloud worker.');
    }
  } else if (detectedMime === 'image/png') {
    const dims = parsePngDimensions(params.buffer);
    if (!dims) {
      errors.push('MEDIA_VALIDATION_FAILED: Malformed PNG IHDR header');
    } else {
      width = dims.width;
      height = dims.height;
    }
  } else if (detectedMime === 'image/jpeg') {
    const dims = parseJpegDimensions(params.buffer);
    if (!dims) {
      errors.push('MEDIA_VALIDATION_FAILED: Malformed JPEG SOF dimensions');
    } else {
      width = dims.width;
      height = dims.height;
    }
  } else if (detectedMime === 'image/webp') {
    const dims = parseWebpDimensions(params.buffer);
    if (!dims) {
      errors.push('MEDIA_VALIDATION_FAILED: Malformed WebP dimensions header');
    } else {
      width = dims.width;
      height = dims.height;
    }
  } else if (detectedMime === 'image/svg+xml') {
    const svgRes = sanitizeAndInspectSvg(params.buffer);
    if (!svgRes.safe || !svgRes.sanitizedBuffer) {
      errors.push(...svgRes.errors);
    } else {
      sanitizedSvg = true;
      sanitizedBuffer = svgRes.sanitizedBuffer;
      width = svgRes.width;
      height = svgRes.height;
    }
  } else if (detectedMime === 'application/x-subrip' || detectedMime === 'text/vtt') {
    const fmt: SubtitleFormat = detectedMime === 'text/vtt' ? 'vtt' : 'srt';
    const text = params.buffer.toString('utf8').replace(/^\uFEFF/, '');
    if (/<script\b|javascript:/i.test(text)) {
      errors.push('MEDIA_VALIDATION_FAILED: Disallowed HTML/script content in subtitle file');
    }
    const subCheck = validateSubtitles({
      content: text,
      format: fmt,
      maxDurationMs: params.narrationDurationMs
    });
    subtitleValidation = subCheck;
    durationMs = subCheck.totalDurationMs;
    if (!subCheck.valid) {
      errors.push(...subCheck.errors);
    }
    warnings.push(...subCheck.warnings);
    sanitizedBuffer = Buffer.from(text.normalize('NFC'), 'utf8');
  }

  if (width !== null && height !== null && (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION)) {
    errors.push(`MEDIA_VALIDATION_FAILED: Image dimensions ${width}x${height} exceed ${MAX_IMAGE_DIMENSION}px safety limit`);
  }

  const canonicalExtension = detectedMime ? CANONICAL_MIME_EXT[detectedMime] ?? extension : extension;
  return {
    report: {
      valid: errors.length === 0,
      mediaType: params.mediaType,
      detectedMimeType: detectedMime,
      declaredMimeType: declaredClean,
      declaredExtension: extension || null,
      sizeBytes: sanitizedBuffer.byteLength,
      width,
      height,
      durationMs,
      sampleRateHz,
      channels,
      bitsPerSample,
      sanitizedSvg,
      subtitleValidation,
      normalization,
      errors,
      warnings,
      validatedAt: nowIso
    },
    sanitizedBuffer,
    canonicalExtension,
    canonicalMimeType: detectedMime
  };
}
