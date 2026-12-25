import type {
  StoryboardScene,
  SubtitleCue,
  SubtitleFormat,
  SubtitleValidationReport
} from '@autotube/shared';

const DEVANAGARI_PATTERN = /[\u0900-\u097F]/;

export function formatTimestamp(ms: number, format: SubtitleFormat): string {
  const safeMs = Math.max(0, Math.round(ms));
  const hours = Math.floor(safeMs / 3_600_000);
  const minutes = Math.floor((safeMs % 3_600_000) / 60_000);
  const seconds = Math.floor((safeMs % 60_000) / 1000);
  const millis = safeMs % 1000;
  const sep = format === 'srt' ? ',' : '.';
  return (
    String(hours).padStart(2, '0') +
    ':' +
    String(minutes).padStart(2, '0') +
    ':' +
    String(seconds).padStart(2, '0') +
    sep +
    String(millis).padStart(3, '0')
  );
}

export function parseTimestampToMs(raw: string, format: SubtitleFormat): number | null {
  const trimmed = raw.trim();
  const re =
    format === 'srt'
      ? /^(\d{2}):(\d{2}):(\d{2}),(\d{3})$/
      : /^(?:(\d{2}):)?(\d{2}):(\d{2})\.(\d{3})$/;
  const match = trimmed.match(re);
  if (!match) return null;
  const hours = match[1] ? Number.parseInt(match[1], 10) : 0;
  const minutes = Number.parseInt(match[2]!, 10);
  const seconds = Number.parseInt(match[3]!, 10);
  const millis = Number.parseInt(match[4]!, 10);
  if (minutes >= 60 || seconds >= 60) return null;
  return hours * 3_600_000 + minutes * 60_000 + seconds * 1000 + millis;
}

export function generateSrt(cues: SubtitleCue[]): string {
  return (
    cues
      .map((cue, idx) => {
        const text = cue.text.normalize('NFC').trim();
        return `${idx + 1}\n${formatTimestamp(cue.startMs, 'srt')} --> ${formatTimestamp(cue.endMs, 'srt')}\n${text}`;
      })
      .join('\n\n') + '\n'
  );
}

export function generateVtt(cues: SubtitleCue[]): string {
  const body = cues
    .map((cue, idx) => {
      const text = cue.text.normalize('NFC').trim();
      return `${idx + 1}\n${formatTimestamp(cue.startMs, 'vtt')} --> ${formatTimestamp(cue.endMs, 'vtt')}\n${text}`;
    })
    .join('\n\n');
  return `WEBVTT\n\n${body}\n`;
}

export function parseSubtitles(rawContent: string, format: SubtitleFormat): {
  cues: SubtitleCue[];
  errors: string[];
} {
  const errors: string[] = [];
  const normalized = rawContent.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').normalize('NFC').trim();
  if (!normalized) {
    return { cues: [], errors: ['Subtitle content is empty'] };
  }

  let body = normalized;
  if (format === 'vtt') {
    if (!body.startsWith('WEBVTT')) {
      errors.push('VTT file must begin with WEBVTT header');
      return { cues: [], errors };
    }
    const firstBreak = body.indexOf('\n\n');
    body = firstBreak >= 0 ? body.slice(firstBreak + 2).trim() : '';
  }

  const blocks = body
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const cues: SubtitleCue[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const lines = blocks[i]!.split('\n').map((l) => l.trimEnd());
    let timeLineIdx = 0;
    let index = cues.length + 1;

    if (/^\d+$/.test(lines[0]!.trim())) {
      index = Number.parseInt(lines[0]!.trim(), 10);
      timeLineIdx = 1;
    }
    const timeLine = lines[timeLineIdx];
    if (!timeLine || !timeLine.includes('-->')) {
      errors.push(`Block ${i + 1}: Missing timestamp line ("-->")`);
      continue;
    }

    const [startRaw, endRaw] = timeLine.split('-->');
    const startMs = parseTimestampToMs(startRaw ?? '', format);
    // Strip optional VTT cue settings after end timestamp
    const endToken = (endRaw ?? '').trim().split(/\s+/)[0] ?? '';
    const endMs = parseTimestampToMs(endToken, format);
    if (startMs === null || endMs === null) {
      errors.push(`Block ${i + 1}: Invalid ${format.toUpperCase()} timestamp format "${timeLine}"`);
      continue;
    }

    const textLines = lines.slice(timeLineIdx + 1).map((l) => l.trim()).filter(Boolean);
    const text = textLines.join('\n').trim();
    if (!text) {
      errors.push(`Block ${i + 1}: Subtitle cue text is empty`);
      continue;
    }
    if (text.includes('\uFFFD')) {
      errors.push(`Block ${i + 1}: Contains Unicode replacement character (encoding corruption)`);
    }

    cues.push({ index, startMs, endMs, text });
  }

  return { cues, errors };
}

export function validateSubtitles(params: {
  content: string;
  format: SubtitleFormat;
  maxDurationMs?: number;
}): SubtitleValidationReport {
  const { cues, errors } = parseSubtitles(params.content, params.format);
  const warnings: string[] = [];
  const overlaps: Array<{ prevIndex: number; nextIndex: number }> = [];

  let prevEnd = -1;
  let prevIndex = -1;
  let totalDurationMs = 0;
  let containsDevanagari = false;

  for (const cue of cues) {
    if (DEVANAGARI_PATTERN.test(cue.text)) {
      containsDevanagari = true;
    }
    if (cue.endMs <= cue.startMs) {
      errors.push(`Cue ${cue.index}: End timestamp (${cue.endMs}ms) must be after start timestamp (${cue.startMs}ms)`);
    }
    if (prevEnd > cue.startMs) {
      overlaps.push({ prevIndex, nextIndex: cue.index });
      errors.push(`Cue ${cue.index}: Overlaps previous cue ${prevIndex} (${cue.startMs}ms < ${prevEnd}ms)`);
    }
    const maxLineLen = Math.max(...cue.text.split('\n').map((l) => Array.from(l).length));
    if (maxLineLen > 64) {
      warnings.push(`Cue ${cue.index}: Line length (${maxLineLen} chars) may wrap heavily on 9:16/16:9 screens`);
    }
    if (cue.endMs > totalDurationMs) totalDurationMs = cue.endMs;
    prevEnd = cue.endMs;
    prevIndex = cue.index;
  }

  let durationMismatchMs: number | null = null;
  if (typeof params.maxDurationMs === 'number' && params.maxDurationMs > 0) {
    durationMismatchMs = totalDurationMs - params.maxDurationMs;
    if (totalDurationMs > params.maxDurationMs + 1000) {
      warnings.push(
        `Subtitle track ends ${durationMismatchMs}ms past provided narration duration (${params.maxDurationMs}ms)`
      );
    }
  }

  if (cues.length === 0 && errors.length === 0) {
    errors.push('No valid subtitle cues found');
  }

  return {
    valid: errors.length === 0,
    format: params.format,
    encoding: 'utf-8',
    cueCount: cues.length,
    totalDurationMs,
    containsDevanagari,
    overlaps,
    durationMismatchMs,
    errors,
    warnings
  };
}

export function buildSceneAlignedSubtitles(params: {
  scenes: Array<Pick<StoryboardScene, 'narration' | 'estimatedDurationSec'>>;
  narrationDurationMs?: number;
  format: SubtitleFormat;
}): { cues: SubtitleCue[]; content: string } {
  const totalRequestedMs =
    params.narrationDurationMs ??
    Math.max(
      1000,
      params.scenes.reduce((acc, s) => acc + s.estimatedDurationSec * 1000, 0)
    );
  const weightSum = Math.max(
    1,
    params.scenes.reduce((acc, s) => acc + Math.max(1, s.estimatedDurationSec), 0)
  );

  const cues: SubtitleCue[] = [];
  let cursorMs = 0;

  for (let i = 0; i < params.scenes.length; i++) {
    const scene = params.scenes[i]!;
    const shareMs =
      i === params.scenes.length - 1
        ? Math.max(500, totalRequestedMs - cursorMs)
        : Math.max(500, Math.round((Math.max(1, scene.estimatedDurationSec) / weightSum) * totalRequestedMs));

    const cleanNarration = scene.narration.normalize('NFC').replace(/\s+/g, ' ').trim();
    const parts = cleanNarration
      .split(/(?<=[.!?।])\s+/)
      .map((p) => p.trim())
      .filter(Boolean);
    const segments = parts.length > 0 ? parts : [cleanNarration];
    const totalChars = Math.max(1, segments.reduce((acc, s) => acc + s.length, 0));

    let segCursor = cursorMs;
    for (let j = 0; j < segments.length; j++) {
      const seg = segments[j]!;
      const segMs =
        j === segments.length - 1
          ? Math.max(250, cursorMs + shareMs - segCursor)
          : Math.max(250, Math.round((seg.length / totalChars) * shareMs));
      const startMs = segCursor;
      const endMs = Math.min(cursorMs + shareMs, startMs + segMs - (j < segments.length - 1 ? 40 : 0));
      cues.push({
        index: cues.length + 1,
        startMs,
        endMs: Math.max(startMs + 200, endMs),
        text: seg.slice(0, 480)
      });
      segCursor = Math.max(endMs + 10, segCursor + segMs);
    }

    cursorMs += shareMs;
  }

  const content = params.format === 'vtt' ? generateVtt(cues) : generateSrt(cues);
  return { cues, content };
}
