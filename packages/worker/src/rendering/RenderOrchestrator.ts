import fs from 'node:fs/promises';
import {
  RENDER_PROFILES,
  type FfprobeQaReport,
  type RenderManifest,
  type RenderResourceUsage
} from '@autotube/shared';
import { buildAudioCompositionChain } from './AudioComposer.js';
import { executeFfmpegArgs, findHindiCapableFont, probeFfmpegCapabilities } from './FFmpegExecutor.js';
import { validateRenderedVideoWithFfprobe } from './FFprobeValidator.js';
import { createJobWorkspace, type JobWorkspace } from './RenderOutputManager.js';
import { buildSceneFilterChain } from './SceneComposer.js';
import { composeStyledAssSubtitles } from './SubtitleComposer.js';
import { extractThumbnailFrame, type ExtractedThumbnailResult } from './ThumbnailFrameExtractor.js';
import { buildVideoTransitionChain } from './TransitionEngine.js';

export interface StagedRenderInputs {
  visualBuffers: Map<string, { ext: string; data: Buffer }>;
  audioBuffers: Map<string, { ext: string; data: Buffer }>;
  subtitleText?: string | null;
  subtitleFormat?: 'srt' | 'vtt' | null;
  explicitFontPath?: string | null;
}

export interface RenderExecutionResult {
  ok: boolean;
  outputBuffer?: Buffer;
  outputSha256?: string;
  thumbnail?: { buffer: Buffer; meta: ExtractedThumbnailResult };
  subtitleSidecar?: { buffer: Buffer; format: 'srt' | 'vtt' };
  ffprobeReport: FfprobeQaReport | null;
  resourceUsage: RenderResourceUsage;
  errorCode?: string;
  errorMessage?: string;
}

/**
 * Coordinates the complete isolated FFmpeg video assembly + FFprobe QA pipeline.
 * Runs purely via argument arrays in a job-scoped temp directory and cleans up safely.
 */
export async function executeStoryboardRender(params: {
  jobId: string;
  manifest: RenderManifest;
  inputs: StagedRenderInputs;
  signal?: AbortSignal;
  onStage?: (stageLabel: string) => Promise<void> | void;
}): Promise<RenderExecutionResult> {
  const startWall = Date.now();
  const profile = RENDER_PROFILES[params.manifest.profile];
  const isRemoteCloudExecution = process.env.GITHUB_ACTIONS === 'true' && process.platform === 'linux';
  const executionEnvironment = isRemoteCloudExecution
    ? 'github-actions-ubuntu-latest'
    : `${process.platform}-${process.arch}-local`;

  const caps = await probeFfmpegCapabilities();
  const baseUsage: RenderResourceUsage = {
    wallTimeMs: 0,
    ffmpegVersion: caps.ffmpegVersion,
    encoderUsed: caps.hasLibx264 ? 'libx264' : null,
    audioEncoderUsed: caps.hasAac ? 'aac' : null,
    cpuThreads: profile.threads,
    peakTempBytes: 0,
    outputBytes: 0,
    executionEnvironment,
    isRemoteCloudExecution
  };

  if (!caps.ffmpegAvailable || !caps.ffprobeAvailable || !caps.hasLibx264 || !caps.hasAac) {
    return {
      ok: false,
      ffprobeReport: null,
      resourceUsage: { ...baseUsage, wallTimeMs: Date.now() - startWall },
      errorCode: 'FFMPEG_CAPABILITY_MISSING',
      errorMessage: `Worker lacks required FFmpeg capabilities (ffmpeg=${caps.ffmpegAvailable}, ffprobe=${caps.ffprobeAvailable}, libx264=${caps.hasLibx264}, aac=${caps.hasAac})`
    };
  }

  let workspace: JobWorkspace | null = null;
  try {
    workspace = await createJobWorkspace(params.jobId);
    await params.onStage?.('Staging validated inputs');

    // Write validated scene visuals & audio into isolated job temp dir
    const visualPaths: string[] = [];
    const audioPaths = new Map<number, string>();
    const overlayTextFiles = new Map<number, string>();
    let watermarkTextFile: string | null = null;

    const resolvedOverlayFont = await findHindiCapableFont(params.inputs.explicitFontPath);

    if (params.manifest.branding.channelWatermarkText) {
      watermarkTextFile = 'watermark.txt';
      await workspace.writeFile(watermarkTextFile, params.manifest.branding.channelWatermarkText);
    }

    for (let i = 0; i < params.manifest.scenes.length; i++) {
      const scene = params.manifest.scenes[i]!;
      const visual = params.inputs.visualBuffers.get(scene.visualAssetId);
      if (!visual) {
        throw new Error(`MISSING_STAGED_VISUAL: Visual asset ${scene.visualAssetId} missing for scene ${scene.sceneId}`);
      }
      if (visual.data.byteLength > params.manifest.resourceLimits.maxInputAssetBytes) {
        throw new Error(`RESOURCE_LIMIT_EXCEEDED: Visual asset ${scene.visualAssetId} exceeds profile cap`);
      }
      const safeExt = visual.ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'png';
      const vName = `scene-${i}.${safeExt}`;
      await workspace.writeFile(vName, visual.data);
      visualPaths.push(vName);

      if (scene.audioAssetId) {
        const audio = params.inputs.audioBuffers.get(scene.audioAssetId);
        if (!audio) {
          throw new Error(`MISSING_STAGED_AUDIO: Audio asset ${scene.audioAssetId} missing for scene ${scene.sceneId}`);
        }
        const aExt = audio.ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'wav';
        const aName = `audio-${i}.${aExt}`;
        await workspace.writeFile(aName, audio.data);
        audioPaths.set(i, aName);
      }

      if (scene.onScreenText && resolvedOverlayFont && caps.hasDrawtextFilter) {
        const tName = `overlay-${i}.txt`;
        await workspace.writeFile(tName, scene.onScreenText);
        overlayTextFiles.set(i, tName);
      }
    }

    let musicFileName: string | null = null;
    if (params.manifest.audio.backgroundMusicAssetId) {
      const music = params.inputs.audioBuffers.get(params.manifest.audio.backgroundMusicAssetId);
      if (!music) {
        throw new Error('MISSING_STAGED_MUSIC: Background music asset buffer missing');
      }
      const mExt = music.ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'wav';
      musicFileName = `bg-music.${mExt}`;
      await workspace.writeFile(musicFileName, music.data);
    }

    // Compose scenes + transitions
    await params.onStage?.('Composing scenes, audio & subtitles');
    const ffmpegArgs: string[] = ['-y', '-threads', String(profile.threads)];
    const filterParts: string[] = [];
    const sceneLabels: string[] = [];

    for (let i = 0; i < params.manifest.scenes.length; i++) {
      const scene = params.manifest.scenes[i]!;
      ffmpegArgs.push('-loop', '1', '-t', scene.durationSec.toFixed(2), '-i', visualPaths[i]!);

      const composed = buildSceneFilterChain({
        sceneIndex: i,
        inputIndex: i,
        scene,
        width: params.manifest.resolution.width,
        height: params.manifest.resolution.height,
        fps: params.manifest.fps,
        hasZoompan: caps.hasZoompanFilter,
        hasDrawtext: caps.hasDrawtextFilter,
        overlayTextFile: overlayTextFiles.get(i) ?? null,
        watermarkTextFile,
        fontPath: resolvedOverlayFont?.path ?? null,
        accentColorHex: params.manifest.branding.accentColorHex
      });
      filterParts.push(composed.filterChain);
      sceneLabels.push(composed.outputLabel);
    }

    const transitions = buildVideoTransitionChain({
      sceneLabels,
      scenes: params.manifest.scenes,
      hasXfade: caps.hasXfadeFilter
    });
    if (transitions.filterChain) filterParts.push(transitions.filterChain);

    let videoOutLabel = transitions.outputLabel;

    // Optional styled ASS burned-in subtitles (Hindi/Devanagari font verified strictly!)
    let subtitleFontResolved: string | null = null;
    let hindiFontVerified = false;
    let subtitleSidecar: { buffer: Buffer; format: 'srt' | 'vtt' } | undefined;

    if (params.inputs.subtitleText) {
      const subFmt = params.inputs.subtitleFormat ?? 'srt';
      if (params.manifest.subtitles.keepSidecar) {
        subtitleSidecar = {
          buffer: Buffer.from(params.inputs.subtitleText.normalize('NFC'), 'utf8'),
          format: subFmt
        };
      }
      if (params.manifest.subtitles.burnIn) {
        const subComposed = await composeStyledAssSubtitles({
          rawSubtitleText: params.inputs.subtitleText,
          width: params.manifest.resolution.width,
          height: params.manifest.resolution.height,
          style: params.manifest.subtitles.style,
          fontNameOverride: params.manifest.subtitles.fontName ?? null,
          explicitFontPath: params.inputs.explicitFontPath ?? null,
          marginVOverride: params.manifest.subtitles.marginV,
          assFileName: 'captions.ass',
          hasAssFilter: caps.hasAssFilter
        });
        await workspace.writeFile('captions.ass', Buffer.from(subComposed.assContent, 'utf8'));
        subtitleFontResolved = subComposed.fontResolved;
        hindiFontVerified = subComposed.containsDevanagari ? Boolean(subComposed.fontPath) : true;
        filterParts.push(`[${videoOutLabel}]${subComposed.filterSegment}[vsub]`);
        videoOutLabel = 'vsub';
      }
    }

    // Audio composition (narration + separate licensed music bed)
    const audioComposed = buildAudioCompositionChain({
      nextInputIndex: params.manifest.scenes.length,
      scenes: params.manifest.scenes,
      audioInputPathBySceneIndex: audioPaths,
      musicFilePath: musicFileName,
      audioConfig: params.manifest.audio,
      totalDurationSec: transitions.expectedDurationSec,
      hasLoudnorm: caps.hasLoudnormFilter
    });
    ffmpegArgs.push(...audioComposed.extraInputArgs);
    filterParts.push(audioComposed.filterChain);

    const outputFileName = 'output.mp4';
    ffmpegArgs.push(
      '-filter_complex',
      filterParts.join(';'),
      '-map',
      `[${videoOutLabel}]`,
      '-map',
      `[${audioComposed.outputLabel}]`,
      '-c:v',
      'libx264',
      '-preset',
      profile.preset,
      '-crf',
      String(profile.crf),
      '-pix_fmt',
      'yuv420p',
      '-r',
      String(params.manifest.fps),
      '-c:a',
      'aac',
      '-b:a',
      profile.audioBitrate,
      '-ar',
      '48000',
      '-movflags',
      '+faststart',
      '-t',
      transitions.expectedDurationSec.toFixed(2),
      outputFileName
    );

    await params.onStage?.('Rendering MP4 via FFmpeg');
    const timeoutMs = params.manifest.resourceLimits.timeoutSec * 1000;
    await executeFfmpegArgs({
      args: ffmpegArgs,
      cwd: workspace.workDir,
      timeoutMs,
      signal: params.signal
    });

    await params.onStage?.('Validating output via FFprobe');
    const outputFullPath = workspace.resolveSafe(outputFileName);
    const ffprobeReport = await validateRenderedVideoWithFfprobe({
      workDir: workspace.workDir,
      fileName: outputFileName,
      fullPath: outputFullPath,
      manifest: { ...params.manifest, totalExpectedDurationSec: transitions.expectedDurationSec },
      subtitleFontResolved,
      hindiFontVerified
    });

    const peakTempBytes = await workspace.getPeakBytes();
    if (!ffprobeReport.passed || !ffprobeReport.sha256) {
      return {
        ok: false,
        ffprobeReport,
        resourceUsage: {
          ...baseUsage,
          wallTimeMs: Date.now() - startWall,
          peakTempBytes,
          outputBytes: ffprobeReport.sizeBytes
        },
        errorCode: 'FFPROBE_QA_FAILED',
        errorMessage: ffprobeReport.errors.join('; ') || 'Output failed FFprobe QA verification'
      };
    }

    let thumbnail: { buffer: Buffer; meta: ExtractedThumbnailResult } | undefined;
    if (params.manifest.thumbnail.extractPoster) {
      await params.onStage?.('Extracting poster thumbnail frame');
      const thumbMeta = await extractThumbnailFrame({
        workDir: workspace.workDir,
        videoFileName: outputFileName,
        outputFileName: 'poster.png',
        durationSec: ffprobeReport.durationSec,
        requestedOffsetSec: params.manifest.thumbnail.offsetSec
      });
      const thumbBuf = await fs.readFile(thumbMeta.filePath);
      thumbnail = { buffer: thumbBuf, meta: thumbMeta };
    }

    const outputBuffer = await fs.readFile(outputFullPath);
    return {
      ok: true,
      outputBuffer,
      outputSha256: ffprobeReport.sha256,
      thumbnail,
      subtitleSidecar,
      ffprobeReport,
      resourceUsage: {
        ...baseUsage,
        wallTimeMs: Date.now() - startWall,
        peakTempBytes,
        outputBytes: outputBuffer.byteLength
      }
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const isTimeout = /ETIMEDOUT|timeout|killed/i.test(msg);
    const isFont = msg.includes('HINDI_FONT_UNAVAILABLE');
    const isCap = msg.includes('SUBTITLE_FILTER_UNAVAILABLE');
    return {
      ok: false,
      ffprobeReport: null,
      resourceUsage: { ...baseUsage, wallTimeMs: Date.now() - startWall },
      errorCode: isAbort
        ? 'RENDER_CANCELLED'
        : isTimeout
        ? 'RENDER_TIMEOUT'
        : isFont
        ? 'HINDI_FONT_UNAVAILABLE'
        : isCap
        ? 'FFMPEG_CAPABILITY_MISSING'
        : 'RENDER_EXECUTION_FAILED',
      errorMessage: msg
    };
  } finally {
    await workspace?.cleanup();
  }
}
