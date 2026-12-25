import type { RenderAudioConfig, RenderSceneSpec } from '@autotube/shared';

export interface AudioComposeResult {
  extraInputArgs: string[];
  filterChain: string;
  outputLabel: string | null;
  hasAudioOutput: boolean;
}

/**
 * Composes scene-level narration tracks (or silent pads for explicit allowSilentPreview)
 * separately from an optional licensed background music bed so music never overpowers narration.
 */
export function buildAudioCompositionChain(params: {
  nextInputIndex: number;
  scenes: RenderSceneSpec[];
  audioInputPathBySceneIndex: Map<number, string>;
  musicFilePath?: string | null;
  audioConfig: RenderAudioConfig;
  totalDurationSec: number;
  hasLoudnorm: boolean;
}): AudioComposeResult {
  const extraInputArgs: string[] = [];
  const steps: string[] = [];
  let cursorIdx = params.nextInputIndex;

  const hasAnySceneAudio = params.audioInputPathBySceneIndex.size > 0;
  if (!hasAnySceneAudio && !params.musicFilePath && !params.audioConfig.allowSilentPreview) {
    throw new Error('MISSING_NARRATION: Audio composition refused without narration or allowSilentPreview=true');
  }

  // Build scene-aligned narration track (padded with silence only when explicitly allowed/scene-specific)
  const sceneAudioLabels: string[] = [];
  for (let i = 0; i < params.scenes.length; i++) {
    const scene = params.scenes[i]!;
    const sceneAudioPath = params.audioInputPathBySceneIndex.get(i);
    const dur = Math.max(0.5, scene.durationSec);
    const label = `sa${i}`;
    if (sceneAudioPath) {
      const idx = cursorIdx++;
      extraInputArgs.push('-i', sceneAudioPath);
      steps.push(
        `[${idx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur=${dur.toFixed(2)},atrim=duration=${dur.toFixed(2)},asetpts=PTS-STARTPTS[${label}]`
      );
    } else {
      steps.push(
        `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${dur.toFixed(2)},asetpts=PTS-STARTPTS[${label}]`
      );
    }
    sceneAudioLabels.push(`[${label}]`);
  }

  const narrationLabel = 'anarr';
  if (sceneAudioLabels.length === 1) {
    steps.push(`${sceneAudioLabels[0]}anull[${narrationLabel}]`);
  } else {
    steps.push(`${sceneAudioLabels.join('')}concat=n=${sceneAudioLabels.length}:v=0:a=1[${narrationLabel}]`);
  }

  let currentLabel = narrationLabel;
  const totalDur = Math.max(1, params.totalDurationSec);

  // Normalize narration track BEFORE mixing music so narration leads clearly
  if (hasAnySceneAudio && params.audioConfig.normalizeLoudness && params.hasLoudnorm) {
    const normLabel = 'anorm';
    const targetI = Math.min(-10, Math.max(-24, params.audioConfig.targetLufs));
    steps.push(`[${currentLabel}]loudnorm=I=${targetI}:TP=-1.5:LRA=11[${normLabel}]`);
    currentLabel = normLabel;
  }

  // Mix optional licensed background music track separately at capped low volume (0..0.35)
  if (params.musicFilePath) {
    const mIdx = cursorIdx++;
    const safeVol = Math.min(0.35, Math.max(0, params.audioConfig.backgroundMusicVolume));
    extraInputArgs.push('-stream_loop', '-1', '-i', params.musicFilePath);
    const fadeOutStart = Math.max(0, totalDur - Math.max(0.5, params.audioConfig.fadeOutSec)).toFixed(2);
    steps.push(
      `[${mIdx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=duration=${totalDur.toFixed(2)},asetpts=PTS-STARTPTS,volume=${safeVol.toFixed(3)},afade=t=in:st=0:d=0.50,afade=t=out:st=${fadeOutStart}:d=0.50[musicbed]`,
      `[${currentLabel}][musicbed]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[amixed]`
    );
    currentLabel = 'amixed';
  }

  // Final audio trim + fades aligned strictly to total expected video duration
  const fin = Math.min(params.audioConfig.fadeInSec, totalDur * 0.25);
  const fout = Math.min(params.audioConfig.fadeOutSec, totalDur * 0.25);
  const foutStart = Math.max(0, totalDur - fout).toFixed(2);
  const finalLabel = 'aout';
  steps.push(
    `[${currentLabel}]atrim=duration=${totalDur.toFixed(2)},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=${fin.toFixed(2)},afade=t=out:st=${foutStart}:d=${fout.toFixed(2)}[${finalLabel}]`
  );

  return {
    extraInputArgs,
    filterChain: steps.join(';'),
    outputLabel: finalLabel,
    hasAudioOutput: true
  };
}
