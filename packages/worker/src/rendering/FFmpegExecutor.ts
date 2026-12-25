import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface FFmpegCapabilities {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  ffmpegVersion: string | null;
  ffprobeVersion: string | null;
  hasLibx264: boolean;
  hasAac: boolean;
  hasAssFilter: boolean;
  hasSubtitlesFilter: boolean;
  hasXfadeFilter: boolean;
  hasZoompanFilter: boolean;
  hasLoudnormFilter: boolean;
  hasDrawtextFilter: boolean;
  hindiFont: { name: string; path: string } | null;
}

const WINDOWS_HINDI_FONT_CANDIDATES = [
  { name: 'Nirmala UI', path: 'C:\\Windows\\Fonts\\Nirmala.ttf' },
  { name: 'Mangal', path: 'C:\\Windows\\Fonts\\mangal.ttf' },
  { name: 'Aparajita', path: 'C:\\Windows\\Fonts\\aparaj.ttf' },
  { name: 'Kokila', path: 'C:\\Windows\\Fonts\\kokila.ttf' },
  { name: 'Noto Sans Devanagari', path: 'C:\\Windows\\Fonts\\NotoSansDevanagari-Regular.ttf' }
];

const LINUX_HINDI_FONT_CANDIDATES = [
  { name: 'Noto Sans Devanagari', path: '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf' },
  { name: 'Noto Sans Devanagari', path: '/usr/share/fonts/noto/NotoSansDevanagari-Regular.ttf' },
  { name: 'Lohit Devanagari', path: '/usr/share/fonts/truetype/lohit-devanagari/Lohit-Devanagari.ttf' },
  { name: 'FreeSans', path: '/usr/share/fonts/truetype/freefont/FreeSans.ttf' }
];

export async function findHindiCapableFont(explicitPath?: string | null): Promise<{ name: string; path: string } | null> {
  if (explicitPath) {
    try {
      await fs.access(explicitPath);
      return { name: 'Configured Font', path: explicitPath };
    } catch {
      return null;
    }
  }
  const candidates = process.platform === 'win32' ? WINDOWS_HINDI_FONT_CANDIDATES : LINUX_HINDI_FONT_CANDIDATES;
  for (const cand of candidates) {
    try {
      await fs.access(cand.path);
      return cand;
    } catch {
      // continue checking next candidate
    }
  }
  return null;
}

export async function probeFfmpegCapabilities(): Promise<FFmpegCapabilities> {
  const safeExec = async (bin: string, args: string[]): Promise<string> => {
    try {
      const { stdout, stderr } = await execFileAsync(bin, args, {
        timeout: 8_000,
        maxBuffer: 4 * 1024 * 1024,
        shell: false
      });
      return `${stdout}\n${stderr}`;
    } catch {
      return '';
    }
  };

  const [ffVerRaw, fpVerRaw, encodersRaw, filtersRaw, hindiFont] = await Promise.all([
    safeExec('ffmpeg', ['-version']),
    safeExec('ffprobe', ['-version']),
    safeExec('ffmpeg', ['-hide_banner', '-encoders']),
    safeExec('ffmpeg', ['-hide_banner', '-filters']),
    findHindiCapableFont()
  ]);

  const ffmpegVersion = ffVerRaw.split(/\r?\n/)[0]?.trim() || null;
  const ffprobeVersion = fpVerRaw.split(/\r?\n/)[0]?.trim() || null;

  return {
    ffmpegAvailable: Boolean(ffmpegVersion),
    ffprobeAvailable: Boolean(ffprobeVersion),
    ffmpegVersion,
    ffprobeVersion,
    hasLibx264: /\blibx264\b/.test(encodersRaw),
    hasAac: /\baac\b/.test(encodersRaw),
    hasAssFilter: /\bass\b/.test(filtersRaw),
    hasSubtitlesFilter: /\bsubtitles\b/.test(filtersRaw),
    hasXfadeFilter: /\bxfade\b/.test(filtersRaw),
    hasZoompanFilter: /\bzoompan\b/.test(filtersRaw),
    hasLoudnormFilter: /\bloudnorm\b/.test(filtersRaw),
    hasDrawtextFilter: /\bdrawtext\b/.test(filtersRaw),
    hindiFont
  };
}

export async function executeFfmpegArgs(params: {
  args: string[];
  cwd: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<{ stdout: string; stderr: string; wallTimeMs: number }> {
  // Strictly forbid shell execution and reject null bytes in any argument
  for (const arg of params.args) {
    if (arg.includes('\0')) {
      throw new Error('COMMAND_INJECTION_BLOCKED: FFmpeg argument contains null byte');
    }
  }
  const start = Date.now();
  const { stdout, stderr } = await execFileAsync('ffmpeg', params.args, {
    cwd: params.cwd,
    timeout: params.timeoutMs,
    maxBuffer: 12 * 1024 * 1024,
    shell: false,
    signal: params.signal
  });
  return { stdout, stderr, wallTimeMs: Date.now() - start };
}

export async function executeFfprobeArgs(params: {
  args: string[];
  cwd: string;
  timeoutMs?: number;
}): Promise<string> {
  for (const arg of params.args) {
    if (arg.includes('\0')) {
      throw new Error('COMMAND_INJECTION_BLOCKED: FFprobe argument contains null byte');
    }
  }
  const { stdout } = await execFileAsync('ffprobe', params.args, {
    cwd: params.cwd,
    timeout: params.timeoutMs ?? 15_000,
    maxBuffer: 4 * 1024 * 1024,
    shell: false
  });
  return stdout;
}
