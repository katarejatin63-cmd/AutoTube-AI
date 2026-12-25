import type { SubtitleStylePreset } from '@autotube/shared';
import { findHindiCapableFont } from './FFmpegExecutor.js';
import { escapeFfmpegFilterPath } from './RenderOutputManager.js';

const DEVANAGARI_REGEX = /[\u0900-\u097F]/;

interface ParsedCue {
  startMs: number;
  endMs: number;
  text: string;
}

function parseTimestamp(raw: string): number | null {
  const m = raw.trim().match(/^(?:(\d{2}):)?(\d{2}):(\d{2})[,.](\d{3})$/);
  if (!m) return null;
  const h = m[1] ? Number.parseInt(m[1], 10) : 0;
  const min = Number.parseInt(m[2]!, 10);
  const sec = Number.parseInt(m[3]!, 10);
  const ms = Number.parseInt(m[4]!, 10);
  return h * 3_600_000 + min * 60_000 + sec * 1000 + ms;
}

function formatAssTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const h = Math.floor(safe / 3_600_000);
  const m = Math.floor((safe % 3_600_000) / 60_000);
  const s = Math.floor((safe % 60_000) / 1000);
  const cs = Math.floor((safe % 1000) / 10);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function parseRawSrtOrVttCues(rawContent: string): ParsedCue[] {
  const clean = rawContent.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').normalize('NFC').trim();
  const body = clean.startsWith('WEBVTT')
    ? clean.slice(clean.indexOf('\n\n') >= 0 ? clean.indexOf('\n\n') + 2 : clean.length).trim()
    : clean;
  if (!body) return [];

  const blocks = body.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const cues: ParsedCue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx < 0) continue;
    const [startRaw, endRaw] = lines[timeIdx]!.split('-->');
    const startMs = parseTimestamp(startRaw ?? '');
    const endToken = (endRaw ?? '').trim().split(/\s+/)[0] ?? '';
    const endMs = parseTimestamp(endToken);
    const text = lines
      .slice(timeIdx + 1)
      .join(' ')
      .replace(/[{}\\]/g, '')
      .trim();
    if (startMs !== null && endMs !== null && endMs > startMs && text) {
      cues.push({ startMs, endMs, text });
    }
  }
  return cues;
}

function wrapSubtitleText(text: string, maxChars: number): string {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (Array.from(next).length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 3).join('\\N');
}

export interface SubtitleComposeResult {
  assContent: string;
  containsDevanagari: boolean;
  fontResolved: string;
  fontPath: string | null;
  filterSegment: string;
  cueCount: number;
}

/**
 * Converts UTF-8 SRT/VTT captions into styled ASS format for libass rendering.
 * Verifies Hindi/Devanagari font availability explicitly and REFUSES to silently
 * fall back to unreadable missing-glyph boxes when Devanagari text is present.
 */
export async function composeStyledAssSubtitles(params: {
  rawSubtitleText: string;
  width: number;
  height: number;
  style: SubtitleStylePreset;
  fontNameOverride?: string | null;
  explicitFontPath?: string | null;
  marginVOverride?: number;
  assFileName: string;
  hasAssFilter: boolean;
}): Promise<SubtitleComposeResult> {
  if (!params.hasAssFilter) {
    throw new Error('SUBTITLE_FILTER_UNAVAILABLE: FFmpeg build lacks libass "ass" filter required for styled subtitles');
  }

  const cues = parseRawSrtOrVttCues(params.rawSubtitleText);
  if (cues.length === 0) {
    throw new Error('INVALID_SUBTITLE_CONTENT: Subtitle file contains zero valid cues');
  }

  const containsDevanagari = cues.some((c) => DEVANAGARI_REGEX.test(c.text));
  const resolvedHindiFont = await findHindiCapableFont(params.explicitFontPath);

  if (containsDevanagari && !resolvedHindiFont) {
    throw new Error(
      'HINDI_FONT_UNAVAILABLE: Subtitle contains Hindi/Devanagari text, but no Devanagari-capable font was found on this worker (install fonts-noto-core on Linux or configure font path).'
    );
  }

  const fontName = params.fontNameOverride?.trim() || resolvedHindiFont?.name || 'Sans';
  const isVertical = params.height > params.width;
  const fontSize = Math.max(
    26,
    Math.round(params.height * (isVertical ? 0.036 : 0.052))
  );
  const marginV =
    params.marginVOverride ??
    Math.round(params.height * (params.style === 'shorts_center' ? 0.24 : isVertical ? 0.14 : 0.07));
  const maxChars = isVertical ? 28 : 48;

  const borderStyle = params.style === 'bold_box' ? 3 : 1;
  const outline = params.style === 'bold_box' ? 14 : 3;
  const shadow = params.style === 'bold_box' ? 0 : 2;
  const backColour = params.style === 'bold_box' ? '&H80090B10' : '&H64000000';
  const alignment = params.style === 'shorts_center' ? 5 : 2;

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    `PlayResX: ${params.width}`,
    `PlayResY: ${params.height}`,
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${fontName},${fontSize},&H00FFFFFF,&H0000FFFF,&H00090B10,${backColour},1,0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},${alignment},40,40,${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'
  ];

  const events = cues.map((cue) => {
    const wrapped = wrapSubtitleText(cue.text, maxChars);
    return `Dialogue: 0,${formatAssTime(cue.startMs)},${formatAssTime(cue.endMs)},Default,,0,0,0,,${wrapped}`;
  });

  const assContent = [...header, ...events, ''].join('\n');
  const safeAssRef = escapeFfmpegFilterPath(params.assFileName);

  return {
    assContent,
    containsDevanagari,
    fontResolved: fontName,
    fontPath: resolvedHindiFont?.path ?? null,
    filterSegment: `ass='${safeAssRef}'`,
    cueCount: cues.length
  };
}
