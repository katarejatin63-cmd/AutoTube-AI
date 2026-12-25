import type { RenderSceneSpec } from '@autotube/shared';

export interface TransitionComposeResult {
  filterChain: string;
  outputLabel: string;
  expectedDurationSec: number;
}

/**
 * Joins ordered composed scene video labels using either hard cuts/fade-outs (`concat`)
 * or true frame-accurate `xfade` crossfades when supported by FFmpeg.
 */
export function buildVideoTransitionChain(params: {
  sceneLabels: string[];
  scenes: RenderSceneSpec[];
  hasXfade: boolean;
}): TransitionComposeResult {
  const { sceneLabels, scenes, hasXfade } = params;
  if (sceneLabels.length === 0) {
    throw new Error('Cannot compose video transitions with zero scenes');
  }
  if (sceneLabels.length === 1) {
    return {
      filterChain: '',
      outputLabel: sceneLabels[0]!,
      expectedDurationSec: scenes[0]!.durationSec
    };
  }

  const useXfade = hasXfade && scenes.slice(1).some((s) => s.transition === 'crossfade' && s.transitionDurationSec > 0);
  if (!useXfade) {
    const inputs = sceneLabels.map((l) => `[${l}]`).join('');
    const total = scenes.reduce((acc, s) => acc + s.durationSec, 0);
    return {
      filterChain: `${inputs}concat=n=${sceneLabels.length}:v=1:a=0[vconcat]`,
      outputLabel: 'vconcat',
      expectedDurationSec: Number(total.toFixed(2))
    };
  }

  const steps: string[] = [];
  let currentLabel = sceneLabels[0]!;
  let cumulativeDuration = scenes[0]!.durationSec;

  for (let i = 1; i < sceneLabels.length; i++) {
    const nextLabel = sceneLabels[i]!;
    const scene = scenes[i]!;
    const outLabel = i === sceneLabels.length - 1 ? 'vtrans' : `vt${i}`;
    const td =
      scene.transition === 'crossfade' && scene.transitionDurationSec > 0
        ? Math.min(scene.transitionDurationSec, cumulativeDuration * 0.3, scene.durationSec * 0.3)
        : 0.05;
    const offset = Math.max(0.05, cumulativeDuration - td);
    steps.push(
      `[${currentLabel}][${nextLabel}]xfade=transition=fade:duration=${td.toFixed(2)}:offset=${offset.toFixed(2)}[${outLabel}]`
    );
    cumulativeDuration = cumulativeDuration + scene.durationSec - td;
    currentLabel = outLabel;
  }

  return {
    filterChain: steps.join(';'),
    outputLabel: currentLabel,
    expectedDurationSec: Number(cumulativeDuration.toFixed(2))
  };
}
