import type { RenderSceneSpec } from '@autotube/shared';
import { escapeFfmpegFilterPath } from './RenderOutputManager.js';

export interface SceneComposeContext {
  sceneIndex: number;
  inputIndex: number;
  scene: RenderSceneSpec;
  width: number;
  height: number;
  fps: number;
  hasZoompan: boolean;
  hasDrawtext: boolean;
  overlayTextFile?: string | null;
  watermarkTextFile?: string | null;
  fontPath?: string | null;
  accentColorHex: string;
}

/**
 * Composes one visual scene filter chain adapting ANY source aspect ratio to target
 * landscape (16:9) or vertical (9:16) WITHOUT stretching primary subjects:
 * blurred edge fill behind a crisp aspect-preserving foreground layer.
 */
export function buildSceneFilterChain(ctx: SceneComposeContext): {
  filterChain: string;
  outputLabel: string;
} {
  const { width, height, fps, scene, inputIndex, sceneIndex } = ctx;
  const frames = Math.max(1, Math.round(scene.durationSec * fps));
  const labelOut = `sv${sceneIndex}`;

  const steps: string[] = [];

  // Smart non-stretching aspect adaptation (blurred backdrop + fit foreground)
  steps.push(
    `[${inputIndex}:v]fps=${fps},setsar=1,split=2[bg${sceneIndex}][fg${sceneIndex}]`,
    `[bg${sceneIndex}]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},boxblur=16:2[bgb${sceneIndex}]`,
    `[fg${sceneIndex}]scale=${width}:${height}:force_original_aspect_ratio=decrease[fgs${sceneIndex}]`,
    `[bgb${sceneIndex}][fgs${sceneIndex}]overlay=(W-w)/2:(H-h)/2,format=yuv420p[base${sceneIndex}]`
  );

  let currentLabel = `base${sceneIndex}`;

  // Safe numeric-only zoom/pan motions (zero user strings interpolated)
  if (ctx.hasZoompan && scene.motion !== 'static') {
    const zNext = `zp${sceneIndex}`;
    let zpExpr = '';
    if (scene.motion === 'zoom_in') {
      zpExpr = `zoompan=z='min(zoom+0.0012,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${width}x${height}:fps=${fps}`;
    } else if (scene.motion === 'zoom_out') {
      zpExpr = `zoompan=z='if(eq(on,0),1.12,max(zoom-0.0012,1.0))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${width}x${height}:fps=${fps}`;
    } else if (scene.motion === 'pan_left') {
      zpExpr = `zoompan=z=1.08:x='max(0,(iw-iw/zoom)*(1-on/${frames}))':y='ih/2-(ih/zoom/2)':d=1:s=${width}x${height}:fps=${fps}`;
    } else {
      zpExpr = `zoompan=z=1.08:x='min(iw-iw/zoom,(iw-iw/zoom)*(on/${frames}))':y='ih/2-(ih/zoom/2)':d=1:s=${width}x${height}:fps=${fps}`;
    }
    steps.push(`[${currentLabel}]${zpExpr},setsar=1[${zNext}]`);
    currentLabel = zNext;
  }

  // Safe textfile-backed on-screen overlay (defeats FFmpeg filter/command injection completely!)
  if (ctx.hasDrawtext && ctx.overlayTextFile && ctx.fontPath) {
    const ovLabel = `ov${sceneIndex}`;
    const safeTextFile = escapeFfmpegFilterPath(ctx.overlayTextFile);
    const safeFont = escapeFfmpegFilterPath(ctx.fontPath);
    const fontSize = Math.max(20, Math.round(height * 0.042));
    steps.push(
      `[${currentLabel}]drawtext=fontfile='${safeFont}':textfile='${safeTextFile}':expansion=none:fontsize=${fontSize}:fontcolor=white:box=1:boxcolor=0x0f172a@0.78:boxborderw=14:x=(w-text_w)/2:y=h*0.10[${ovLabel}]`
    );
    currentLabel = ovLabel;
  }

  // Safe channel branding watermark (textfile-backed, subtle top-right pill)
  if (ctx.hasDrawtext && ctx.watermarkTextFile && ctx.fontPath) {
    const wmLabel = `wm${sceneIndex}`;
    const safeWmFile = escapeFfmpegFilterPath(ctx.watermarkTextFile);
    const safeFont = escapeFfmpegFilterPath(ctx.fontPath);
    const fontSize = Math.max(16, Math.round(height * 0.025));
    steps.push(
      `[${currentLabel}]drawtext=fontfile='${safeFont}':textfile='${safeWmFile}':expansion=none:fontsize=${fontSize}:fontcolor=white@0.72:x=w-text_w-24:y=20[${wmLabel}]`
    );
    currentLabel = wmLabel;
  }

  // Optional per-scene fade in/out when scene transition is 'fade'
  const dur = Math.max(1, scene.durationSec);
  const fDur = Math.min(0.4, scene.transitionDurationSec > 0 ? scene.transitionDurationSec : 0.35, dur * 0.25);
  if (scene.transition === 'fade') {
    const fadeOutStart = Math.max(0, dur - fDur).toFixed(2);
    steps.push(
      `[${currentLabel}]trim=duration=${dur.toFixed(2)},setpts=PTS-STARTPTS,fade=t=in:st=0:d=${fDur.toFixed(2)},fade=t=out:st=${fadeOutStart}:d=${fDur.toFixed(2)},format=yuv420p[${labelOut}]`
    );
  } else {
    steps.push(
      `[${currentLabel}]trim=duration=${dur.toFixed(2)},setpts=PTS-STARTPTS,format=yuv420p[${labelOut}]`
    );
  }

  return {
    filterChain: steps.join(';'),
    outputLabel: labelOut
  };
}
