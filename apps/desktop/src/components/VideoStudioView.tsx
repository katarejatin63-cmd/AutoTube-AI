import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Clapperboard,
  Download,
  Film,
  Play,
  RefreshCw,
  ShieldAlert,
  XCircle
} from 'lucide-react';
import type {
  ChannelRecord,
  MediaAssetRecord,
  RenderFormat,
  RenderJobRecord,
  RenderProfileName,
  RenderProfileSpec,
  RenderTransition,
  SceneMotion,
  StoryboardRecord,
  SubtitleStylePreset,
  VideoProjectRecord
} from '@autotube/shared';
import { apiClient, ApiClientError } from '../apiClient';

interface VideoStudioViewProps {
  channels: ChannelRecord[];
}

interface DraftSceneRow {
  sceneId: string;
  visualAssetId: string;
  audioAssetId: string;
  durationSec: number;
  motion: SceneMotion;
  transition: RenderTransition;
  transitionDurationSec: number;
  onScreenText: string;
}

function stateBadge(state: RenderJobRecord['state']): string {
  if (state === 'READY') return 'ok';
  if (state === 'FAILED' || state === 'BLOCKED') return 'err';
  if (state === 'CANCELLED') return 'warn';
  return 'accent';
}

export function VideoStudioView({ channels }: VideoStudioViewProps) {
  const [selectedChannelId, setSelectedChannelId] = useState(channels[0]?.id ?? '');
  const [projects, setProjects] = useState<VideoProjectRecord[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [storyboards, setStoryboards] = useState<StoryboardRecord[]>([]);
  const [assets, setAssets] = useState<MediaAssetRecord[]>([]);
  const [profiles, setProfiles] = useState<RenderProfileSpec[]>([]);
  const [jobs, setJobs] = useState<RenderJobRecord[]>([]);
  const [selectedJobId, setSelectedJobId] = useState('');
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [thumbPreviewUrl, setThumbPreviewUrl] = useState<string | null>(null);

  const [format, setFormat] = useState<RenderFormat>('landscape');
  const [profile, setProfile] = useState<RenderProfileName>('eco');
  const [fps, setFps] = useState<24 | 25 | 30>(30);
  const [allowSilentPreview, setAllowSilentPreview] = useState(false);
  const [bgMusicAssetId, setBgMusicAssetId] = useState('');
  const [bgMusicVolume, setBgMusicVolume] = useState(0.12);
  const [normalizeLoudness, setNormalizeLoudness] = useState(true);
  const [subtitleAssetId, setSubtitleAssetId] = useState('');
  const [burnInSubs, setBurnInSubs] = useState(true);
  const [subStyle, setSubStyle] = useState<SubtitleStylePreset>('clean_bottom');
  const [subLanguage, setSubLanguage] = useState('Hindi');
  const [watermarkText, setWatermarkText] = useState('');
  const [draftScenes, setDraftScenes] = useState<DraftSceneRow[]>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const visualAssets = useMemo(() => assets.filter((a) => a.mediaType === 'visual' && a.mimeType !== 'video/mp4'), [assets]);
  const audioAssets = useMemo(() => assets.filter((a) => a.mediaType === 'audio'), [assets]);
  const subtitleAssets = useMemo(() => assets.filter((a) => a.mediaType === 'subtitle'), [assets]);
  const selectedJob = useMemo(() => jobs.find((j) => j.id === selectedJobId) ?? null, [jobs, selectedJobId]);

  const loadBase = useCallback(async () => {
    if (!selectedChannelId) return;
    try {
      const [profRes, projRes] = await Promise.all([
        apiClient.listRenderProfiles(),
        apiClient.listVideoProjects(selectedChannelId)
      ]);
      setProfiles(profRes.profiles);
      setProjects(projRes.projects);
      if (!selectedProjectId && projRes.projects[0]?.id) {
        setSelectedProjectId(projRes.projects[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed loading render profiles/projects');
    }
  }, [selectedChannelId, selectedProjectId]);

  const loadProjectData = useCallback(async () => {
    if (!selectedProjectId) return;
    try {
      const [detail, assetRes, jobRes] = await Promise.all([
        apiClient.getVideoProjectDetails(selectedProjectId),
        apiClient.listMediaAssets({ projectId: selectedProjectId }),
        apiClient.listRenderJobs(selectedProjectId)
      ]);
      setStoryboards(detail.storyboards);
      setAssets(assetRes.assets);
      setJobs(jobRes.jobs);
      if (!selectedJobId && jobRes.jobs[0]?.id) setSelectedJobId(jobRes.jobs[0].id);

      if (draftScenes.length === 0 && detail.storyboards[0]) {
        const vis = assetRes.assets.filter((a) => a.mediaType === 'visual' && a.mimeType !== 'video/mp4');
        const aud = assetRes.assets.filter((a) => a.mediaType === 'audio');
        setDraftScenes(
          detail.storyboards[0].scenes.slice(0, 6).map((sc, idx) => ({
            sceneId: sc.sceneId.replace(/[^a-zA-Z0-9_-]/g, '_') || `sc-${idx + 1}`,
            visualAssetId: vis[idx % Math.max(1, vis.length)]?.id ?? '',
            audioAssetId: aud[idx % Math.max(1, aud.length)]?.id ?? '',
            durationSec: Math.min(30, Math.max(2, sc.estimatedDurationSec)),
            motion: 'static',
            transition: idx === 0 ? 'fade' : 'crossfade',
            transitionDurationSec: 0.4,
            onScreenText: sc.onScreenText ?? ''
          }))
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed loading project render data');
    }
  }, [selectedProjectId, selectedJobId, draftScenes.length]);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  useEffect(() => {
    void loadProjectData();
  }, [loadProjectData]);

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
      if (thumbPreviewUrl) URL.revokeObjectURL(thumbPreviewUrl);
    };
  }, [videoPreviewUrl, thumbPreviewUrl]);

  function addBlankScene() {
    setDraftScenes((prev) => [
      ...prev,
      {
        sceneId: `sc-${prev.length + 1}`,
        visualAssetId: visualAssets[0]?.id ?? '',
        audioAssetId: audioAssets[0]?.id ?? '',
        durationSec: 4,
        motion: 'zoom_in',
        transition: prev.length === 0 ? 'fade' : 'crossfade',
        transitionDurationSec: 0.4,
        onScreenText: ''
      }
    ]);
  }

  function updateScene(idx: number, patch: Partial<DraftSceneRow>) {
    setDraftScenes((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  function moveScene(idx: number, dir: -1 | 1) {
    setDraftScenes((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item!);
      return copy;
    });
  }

  async function handleCreateRenderJob(e: FormEvent) {
    e.preventDefault();
    if (!selectedProjectId || draftScenes.length === 0) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.createRenderJob({
        projectId: selectedProjectId,
        storyboardId: storyboards[0]?.id ?? null,
        format,
        profile,
        fps,
        scenes: draftScenes.map((s, order) => ({
          sceneId: s.sceneId,
          order,
          visualAssetId: s.visualAssetId,
          audioAssetId: s.audioAssetId || null,
          durationSec: s.durationSec,
          motion: s.motion,
          transition: s.transition,
          transitionDurationSec: s.transitionDurationSec,
          onScreenText: s.onScreenText.trim() || null
        })),
        audio: {
          allowSilentPreview,
          backgroundMusicAssetId: bgMusicAssetId || null,
          backgroundMusicVolume: bgMusicVolume,
          normalizeLoudness,
          targetLufs: -16,
          fadeInSec: 0.3,
          fadeOutSec: 0.5
        },
        subtitles: {
          subtitleAssetId: subtitleAssetId || null,
          burnIn: burnInSubs,
          keepSidecar: true,
          style: subStyle,
          language: subLanguage
        },
        branding: {
          channelWatermarkText: watermarkText.trim() || null,
          showTitleCard: false,
          accentColorHex: '#6366f1'
        },
        thumbnail: { extractPoster: true },
        idempotencyKey: `render-${selectedProjectId.slice(0, 8)}-${format}-${profile}-${Date.now()}`
      });
      setSelectedJobId(res.job.id);
      setNotice(`Render job ${res.job.id.slice(0, 8)}… queued for cloud FFmpeg worker (${res.job.stageLabel}).`);
      await loadProjectData();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Render job creation failed');
    } finally {
      setBusy(false);
    }
  }

  async function handlePreviewCompletedVideo(job: RenderJobRecord) {
    setError(null);
    try {
      if (job.outputAssetId) {
        const vid = await apiClient.fetchMediaAssetContent(job.outputAssetId);
        const url = URL.createObjectURL(new Blob([vid.bytes as Uint8Array<ArrayBuffer>], { type: 'video/mp4' }));
        setVideoPreviewUrl(url);
      }
      if (job.thumbnailAssetId) {
        const th = await apiClient.fetchMediaAssetContent(job.thumbnailAssetId);
        const tUrl = URL.createObjectURL(new Blob([th.bytes as Uint8Array<ArrayBuffer>], { type: 'image/png' }));
        setThumbPreviewUrl(tUrl);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
    }
  }

  async function handleCancel(jobId: string) {
    try {
      await apiClient.cancelRenderJob(jobId);
      setNotice('Render job cancelled.');
      await loadProjectData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    }
  }

  async function handleRetry(jobId: string) {
    try {
      await apiClient.retryRenderJob(jobId);
      setNotice('Render job requeued.');
      await loadProjectData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed');
    }
  }

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="card">
        <div className="card-header">
          <h3 className="card-title"><Clapperboard size={16} style={{ marginRight: 6, verticalAlign: 'text-bottom' }} />Cloud FFmpeg Video Studio (Phase 6)</h3>
          <button type="button" className="btn" onClick={() => { void loadBase(); void loadProjectData(); }}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
        <div className="alert warn" style={{ fontSize: 12, marginBottom: 12 }}>
          <ShieldAlert size={13} style={{ marginRight: 6, verticalAlign: 'text-bottom' }} />
          <strong>Cloud-Only Architecture (₹0 Policy):</strong> Rendering executes exclusively on cloud FFmpeg workers (remote GitHub Actions runner status: <strong>UNVERIFIED</strong> locally). Poster frames are extracted from the rendered MP4 (NOT AI-generated thumbnails).
        </div>
        <div className="form-grid">
          <div className="field">
            <label>Channel</label>
            <select value={selectedChannelId} onChange={(e) => { setSelectedChannelId(e.target.value); setSelectedProjectId(''); setDraftScenes([]); }}>
              {channels.map((c) => <option key={c.id} value={c.id}>{c.channelName}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Video Project</label>
            <select value={selectedProjectId} onChange={(e) => { setSelectedProjectId(e.target.value); setDraftScenes([]); }}>
              {projects.length === 0 && <option value="">No projects yet</option>}
              {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </div>
        </div>
      </div>

      {error && <div className="alert err">{error}</div>}
      {notice && <div className="alert info">{notice}</div>}

      <form onSubmit={(e) => void handleCreateRenderJob(e)} className="card">
        <div className="card-header">
          <h3 className="card-title">Render Manifest Configuration</h3>
          <button type="button" className="btn" onClick={addBlankScene}>+ Add Scene</button>
        </div>
        <div className="form-grid" style={{ marginBottom: 12 }}>
          <div className="field">
            <label>Format</label>
            <select value={format} onChange={(e) => setFormat(e.target.value as RenderFormat)}>
              <option value="landscape">Landscape (16:9)</option>
              <option value="vertical">Vertical / Shorts (9:16)</option>
            </select>
          </div>
          <div className="field">
            <label>Resource Profile</label>
            <select value={profile} onChange={(e) => setProfile(e.target.value as RenderProfileName)}>
              {profiles.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.label} — {format === 'landscape' ? `${p.landscape.width}×${p.landscape.height}` : `${p.vertical.width}×${p.vertical.height}`}
                </option>
              ))}
              {profiles.length === 0 && (
                <>
                  <option value="eco">ECO</option>
                  <option value="standard">STANDARD</option>
                </>
              )}
            </select>
          </div>
          <div className="field">
            <label>FPS</label>
            <select value={fps} onChange={(e) => setFps(Number(e.target.value) as 24 | 25 | 30)}>
              <option value={30}>30 FPS</option>
              <option value={25}>25 FPS</option>
              <option value={24}>24 FPS</option>
            </select>
          </div>
          <div className="field">
            <label>Subtitle Track (Optional)</label>
            <select value={subtitleAssetId} onChange={(e) => setSubtitleAssetId(e.target.value)}>
              <option value="">None</option>
              {subtitleAssets.map((s) => <option key={s.id} value={s.id}>{s.title} ({s.subtitleFormat?.toUpperCase()}, {s.language})</option>)}
            </select>
          </div>
          <div className="field">
            <label>Subtitle Style / Language</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <select value={subStyle} onChange={(e) => setSubStyle(e.target.value as SubtitleStylePreset)} style={{ flex: 1 }}>
                <option value="clean_bottom">Clean Bottom</option>
                <option value="bold_box">Bold Box</option>
                <option value="shorts_center">Shorts Center</option>
              </select>
              <select value={subLanguage} onChange={(e) => setSubLanguage(e.target.value)} style={{ flex: 1 }}>
                <option value="Hindi">Hindi</option>
                <option value="English">English</option>
                <option value="Hinglish">Hinglish</option>
              </select>
            </div>
          </div>
          <div className="field">
            <label>Background Music (Licensed Audio)</label>
            <select value={bgMusicAssetId} onChange={(e) => setBgMusicAssetId(e.target.value)}>
              <option value="">None</option>
              {audioAssets.map((a) => <option key={a.id} value={a.id}>{a.title} ({a.origin})</option>)}
            </select>
          </div>
          <div className="field">
            <label>Music Volume ({Math.round(bgMusicVolume * 100)}%)</label>
            <input type="range" min={0} max={0.35} step={0.01} value={bgMusicVolume} onChange={(e) => setBgMusicVolume(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>Channel Watermark Text</label>
            <input value={watermarkText} onChange={(e) => setWatermarkText(e.target.value)} placeholder="Optional branding label" />
          </div>
        </div>

        <div className="row-actions" style={{ marginBottom: 12, fontSize: 12, flexWrap: 'wrap' }}>
          <label><input type="checkbox" checked={burnInSubs} onChange={(e) => setBurnInSubs(e.target.checked)} /> Burn-in styled ASS subtitles</label>
          <label><input type="checkbox" checked={normalizeLoudness} onChange={(e) => setNormalizeLoudness(e.target.checked)} /> EBU R128 loudnorm (-16 LUFS)</label>
          <label><input type="checkbox" checked={allowSilentPreview} onChange={(e) => setAllowSilentPreview(e.target.checked)} /> Allow silent visual preview (no narration)</label>
        </div>

        {draftScenes.length > 0 && (
          <div className="table-wrap" style={{ marginBottom: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>Order / Scene</th>
                  <th>Visual Asset</th>
                  <th>Audio Asset</th>
                  <th>Dur (s)</th>
                  <th>Motion / Transition</th>
                  <th>Overlay Text</th>
                </tr>
              </thead>
              <tbody>
                {draftScenes.map((sc, idx) => (
                  <tr key={`${sc.sceneId}-${idx}`}>
                    <td className="mono" style={{ fontSize: 11 }}>
                      <button type="button" className="btn" style={{ padding: '2px 5px' }} onClick={() => moveScene(idx, -1)}>↑</button>{' '}
                      <button type="button" className="btn" style={{ padding: '2px 5px' }} onClick={() => moveScene(idx, 1)}>↓</button>{' '}
                      <input value={sc.sceneId} style={{ width: 68 }} onChange={(e) => updateScene(idx, { sceneId: e.target.value })} />
                    </td>
                    <td>
                      <select value={sc.visualAssetId} onChange={(e) => updateScene(idx, { visualAssetId: e.target.value })}>
                        <option value="">Select visual...</option>
                        {visualAssets.map((v) => <option key={v.id} value={v.id}>{v.title} ({v.origin})</option>)}
                      </select>
                    </td>
                    <td>
                      <select value={sc.audioAssetId} onChange={(e) => updateScene(idx, { audioAssetId: e.target.value })}>
                        <option value="">None / silent pad</option>
                        {audioAssets.map((a) => <option key={a.id} value={a.id}>{a.title} ({a.origin})</option>)}
                      </select>
                    </td>
                    <td><input type="number" min={1} max={300} style={{ width: 60 }} value={sc.durationSec} onChange={(e) => updateScene(idx, { durationSec: Number(e.target.value) })} /></td>
                    <td>
                      <select value={sc.motion} onChange={(e) => updateScene(idx, { motion: e.target.value as SceneMotion })}>
                        <option value="static">static</option>
                        <option value="zoom_in">zoom_in</option>
                        <option value="zoom_out">zoom_out</option>
                        <option value="pan_left">pan_left</option>
                        <option value="pan_right">pan_right</option>
                      </select>{' '}
                      <select value={sc.transition} onChange={(e) => updateScene(idx, { transition: e.target.value as RenderTransition })}>
                        <option value="fade">fade</option>
                        <option value="crossfade">crossfade</option>
                        <option value="none">none</option>
                      </select>
                    </td>
                    <td><input value={sc.onScreenText} placeholder="Optional overlay" onChange={(e) => updateScene(idx, { onScreenText: e.target.value })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <button type="submit" className="btn primary" disabled={!selectedProjectId || draftScenes.length === 0 || busy}>
          <Film size={14} /> {busy ? 'Queuing...' : 'Queue Cloud Render Job'}
        </button>
      </form>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 10 }}>Render Job Queue ({jobs.length})</h3>
        {jobs.length === 0 ? (
          <p className="muted">No render jobs queued yet for this project.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Job / Format</th>
                  <th>State & Stage</th>
                  <th>Origin</th>
                  <th>Cloud Verified</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={j.id}>
                    <td className="mono" style={{ fontSize: 11 }}>
                      <strong>{j.format}</strong> ({j.profile.toUpperCase()})<br />
                      {j.manifest.resolution.width}×{j.manifest.resolution.height} • {j.id.slice(0, 8)}…
                    </td>
                    <td>
                      <span className={`badge ${stateBadge(j.state)}`}>{j.state}</span>
                      <div className="muted" style={{ fontSize: 11, marginTop: 3 }}>{j.stageLabel}</div>
                    </td>
                    <td><span className="badge warn">{j.outputOrigin}</span></td>
                    <td className="mono" style={{ fontSize: 11 }}>
                      {j.isRemoteCloudVerified ? 'REMOTE GHA' : 'UNVERIFIED'}
                    </td>
                    <td className="row-actions">
                      <button type="button" className="btn" onClick={() => setSelectedJobId(j.id)}>Details / QA</button>
                      {j.state === 'READY' && (
                        <>
                          <button type="button" className="btn primary" onClick={() => { setSelectedJobId(j.id); void handlePreviewCompletedVideo(j); }}>
                            <Play size={12} /> Preview
                          </button>
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={() => {
                              setBusy(true);
                              setError(null);
                              setNotice(null);
                              void apiClient
                                .createUploadJob({
                                  renderJobId: j.id,
                                  publishingMode: 'approval',
                                  metadata: {
                                    title: `${projects.find((p) => p.id === j.projectId)?.title ?? 'AutoTube Video'} (${j.format})`.slice(0, 100),
                                    description: 'Prepared from AutoTube Video Studio render.',
                                    tags: ['autotube'],
                                    categoryId: '27',
                                    defaultLanguage: 'hi',
                                    privacyStatus: 'private',
                                    timezone: 'Asia/Kolkata',
                                    thumbnailAssetId: j.thumbnailAssetId,
                                    madeForKids: false
                                  },
                                  idempotencyKey: `vs-pub-${j.id}`
                                })
                                .then((res) => {
                                  setNotice(`Queued in Publishing Calendar (${res.job.state}). Open Publishing Calendar to review & approve.`);
                                })
                                .catch((err) => {
                                  setError(err instanceof Error ? err.message : 'Failed sending to publishing queue');
                                })
                                .finally(() => setBusy(false));
                            }}
                          >
                            Send to Publishing
                          </button>
                        </>
                      )}
                      {(j.state === 'FAILED' || j.state === 'BLOCKED') && j.retryCount < j.maxRetries && (
                        <button type="button" className="btn" onClick={() => void handleRetry(j.id)}>Retry</button>
                      )}
                      {j.state !== 'READY' && j.state !== 'CANCELLED' && (
                        <button type="button" className="btn" onClick={() => void handleCancel(j.id)}>
                          <XCircle size={12} /> Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedJob && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Render Details & FFprobe QA Report ({selectedJob.id.slice(0, 8)}…)</h3>
            {videoPreviewUrl && (
              <a className="btn" href={videoPreviewUrl} download={`render-${selectedJob.id.slice(0, 8)}.mp4`}>
                <Download size={13} /> Download MP4
              </a>
            )}
          </div>
          {videoPreviewUrl && (
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 14 }}>
              <video controls src={videoPreviewUrl} style={{ maxWidth: 480, maxHeight: 320, borderRadius: 6, border: '1px solid var(--border-subtle)' }} />
              {thumbPreviewUrl && (
                <div>
                  <div className="muted" style={{ fontSize: 11, marginBottom: 4 }}>Extracted Poster Frame (NOT AI Thumbnail)</div>
                  <img src={thumbPreviewUrl} alt="Extracted poster frame" style={{ maxWidth: 240, maxHeight: 200, borderRadius: 6, border: '1px solid var(--border-subtle)' }} />
                </div>
              )}
            </div>
          )}
          {selectedJob.errorMessage && (
            <div className="alert err" style={{ marginBottom: 10 }}>{selectedJob.errorCode}: {selectedJob.errorMessage}</div>
          )}
          {selectedJob.ffprobeReport && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>QA Check</th>
                    <th>Status</th>
                    <th>Expected</th>
                    <th>Actual</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedJob.ffprobeReport.checks.map((c) => (
                    <tr key={c.name}>
                      <td className="mono">{c.name}</td>
                      <td>
                        <span className={`badge ${c.passed ? 'ok' : 'err'}`}>
                          {c.passed ? <CheckCircle2 size={11} /> : <XCircle size={11} />} {c.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="mono">{c.expected}</td>
                      <td className="mono">{c.actual}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
