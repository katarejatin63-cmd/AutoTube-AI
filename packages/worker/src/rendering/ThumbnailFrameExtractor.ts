import fs from 'node:fs/promises';
import path from 'node:path';
import { executeFfmpegArgs } from './FFmpegExecutor.js';
import { computeFileSha256 } from './RenderOutputManager.js';

export interface ExtractedThumbnailResult {
  fileName: string;
  filePath: string;
  sizeBytes: number;
  sha256: string;
  offsetSec: number;
  originNote: string;
}

/**
 * Extracts a real PNG poster frame directly from the rendered MP4 video.
 * Explicitly labeled as derived from the rendered video (NOT an AI-generated thumbnail).
 */
export async function extractThumbnailFrame(params: {
  workDir: string;
  videoFileName: string;
  outputFileName: string;
  durationSec: number;
  requestedOffsetSec?: number;
  timeoutMs?: number;
}): Promise<ExtractedThumbnailResult> {
  const safeOffset = Math.min(
    Math.max(0, params.requestedOffsetSec ?? Math.min(1.0, params.durationSec * 0.25)),
    Math.max(0, params.durationSec - 0.1)
  );

  await executeFfmpegArgs({
    cwd: params.workDir,
    timeoutMs: params.timeoutMs ?? 20_000,
    args: [
      '-y',
      '-ss',
      safeOffset.toFixed(2),
      '-i',
      params.videoFileName,
      '-frames:v',
      '1',
      '-q:v',
      '2',
      params.outputFileName
    ]
  });

  const fullPath = path.join(params.workDir, params.outputFileName);
  const stat = await fs.stat(fullPath);
  if (stat.size <= 100) {
    throw new Error('THUMBNAIL_EXTRACTION_FAILED: Extracted poster PNG is unexpectedly empty');
  }
  const { sha256, sizeBytes } = await computeFileSha256(fullPath);

  return {
    fileName: params.outputFileName,
    filePath: fullPath,
    sizeBytes,
    sha256,
    offsetSec: Number(safeOffset.toFixed(2)),
    originNote: 'Poster frame extracted directly from rendered MP4 (NOT an AI-generated thumbnail).'
  };
}
