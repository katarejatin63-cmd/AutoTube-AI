import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileAudio,
  HardDrive,
  Image as ImageIcon,
  RefreshCw,
  ShieldAlert,
  Subtitles,
  Trash2,
  Upload,
  XCircle
} from 'lucide-react';
import type {
  ChannelRecord,
  MediaAssetOrigin,
  MediaAssetRecord,
  MediaJobRecord,
  MediaProviderDescriptor,
  ScriptVersionRecord,
  StorageUsageSummary,
  StoryboardRecord,
  SubtitleFormat,
  SubtitleValidationReport,
  VideoProjectRecord
} from '@autotube/shared';
import { apiClient, ApiClientError } from '../apiClient';

interface MediaStudioViewProps {
  channels: ChannelRecord[];
}

type StudioTab = 'voice' | 'visual' | 'subtitles' | 'jobs';

function originBadgeClass(origin: MediaAssetOrigin): string {
  switch (origin) {
    case 'AI_GENERATED':
      return 'ok';
    case 'OWNER_UPLOADED':
    case 'EXTERNAL_LICENSED':
      return 'accent';
    case 'ORIGINAL_FIXTURE':
      return 'warn';
    case 'UNAVAILABLE':
    default:
      return 'err';
  }
}

function jobBadgeClass(state: MediaJobRecord['state']): string {
  if (state === 'READY') return 'ok';
  if (state === 'FAILED' || state === 'BLOCKED') return 'err';
  if (state === 'CANCELLED') return 'warn';
  return 'accent';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file'));
    reader.readAsDataURL(file);
  });
}

export function MediaStudioView({ channels }: MediaStudioViewProps) {
  const [tab, setTab] = useState<StudioTab>('voice');
  const [selectedChannelId, setSelectedChannelId] = useState(channels[0]?.id ?? '');
  const [projects, setProjects] = useState<VideoProjectRecord[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [scriptVersions, setScriptVersions] = useState<ScriptVersionRecord[]>([]);
  const [storyboards, setStoryboards] = useState<StoryboardRecord[]>([]);

  const [providers, setProviders] = useState<MediaProviderDescriptor[]>([]);
  const [storage, setStorage] = useState<StorageUsageSummary | null>(null);
  const [assets, setAssets] = useState<MediaAssetRecord[]>([]);
  const [jobs, setJobs] = useState<MediaJobRecord[]>([]);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Voice request form
  const [voiceSceneId, setVoiceSceneId] = useState('sc-1');
  const [voiceLanguage, setVoiceLanguage] = useState('Hindi');
  const [voiceFormat, setVoiceFormat] = useState<'wav' | 'mp3'>('wav');
  const [voiceText, setVoiceText] = useState('');
  const [audioUploadFile, setAudioUploadFile] = useState<File | null>(null);
  const [audioUploadTitle, setAudioUploadTitle] = useState('');
  const [audioUploadLicense, setAudioUploadLicense] = useState('Owner recorded / original audio');

  // Visual request & upload form
  const [visualSceneId, setVisualSceneId] = useState('sc-1');
  const [visualRole, setVisualRole] = useState<'illustration' | 'diagram' | 'chart' | 'background' | 'text_card' | 'thumbnail_source'>('illustration');
  const [visualFormat, setVisualFormat] = useState<'png' | 'jpeg' | 'webp' | 'svg'>('png');
  const [visualPrompt, setVisualPrompt] = useState('');
  const [visualUploadFile, setVisualUploadFile] = useState<File | null>(null);
  const [visualUploadTitle, setVisualUploadTitle] = useState('');
  const [visualUploadOrigin, setVisualUploadOrigin] = useState<'OWNER_UPLOADED' | 'EXTERNAL_LICENSED' | 'ORIGINAL_FIXTURE'>('OWNER_UPLOADED');
  const [visualSourceUrl, setVisualSourceUrl] = useState('');
  const [visualLicense, setVisualLicense] = useState('Owner original graphic');

  // Subtitle form & editor
  const [subFormat, setSubFormat] = useState<SubtitleFormat>('srt');
  const [subLanguage, setSubLanguage] = useState('Hindi');
  const [subTitle, setSubTitle] = useState('Project Subtitles');
  const [subRawInput, setSubRawInput] = useState('');
  const [selectedSubId, setSelectedSubId] = useState('');
  const [subEditText, setSubEditText] = useState('');
  const [subValidation, setSubValidation] = useState<SubtitleValidationReport | null>(null);

  // Authenticated blob URLs for previews
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!selectedChannelId && channels[0]?.id) {
      setSelectedChannelId(channels[0].id);
    }
  }, [channels, selectedChannelId]);

  const loadProvidersAndProjects = useCallback(async () => {
    if (!selectedChannelId) return;
    try {
      const [provRes, projRes] = await Promise.all([
        apiClient.listMediaProviders(),
        apiClient.listVideoProjects(selectedChannelId)
      ]);
      setProviders(provRes.providers);
      setStorage(provRes.storage);
      setProjects(projRes.projects);
      if (!selectedProjectId && projRes.projects[0]?.id) {
        setSelectedProjectId(projRes.projects[0].id);
      } else if (selectedProjectId && !projRes.projects.some((p) => p.id === selectedProjectId)) {
        setSelectedProjectId(projRes.projects[0]?.id ?? '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load media providers/projects');
    }
  }, [selectedChannelId, selectedProjectId]);

  const loadProjectMedia = useCallback(async () => {
    if (!selectedProjectId) {
      setAssets([]);
      setJobs([]);
      setScriptVersions([]);
      setStoryboards([]);
      return;
    }
    try {
      const [projDetail, assetRes, jobRes, storageRes] = await Promise.all([
        apiClient.getVideoProjectDetails(selectedProjectId),
        apiClient.listMediaAssets({ projectId: selectedProjectId }),
        apiClient.listMediaJobs(selectedProjectId),
        apiClient.getStorageSummary()
      ]);
      setScriptVersions(projDetail.scriptVersions);
      setStoryboards(projDetail.storyboards);
      setAssets(assetRes.assets);
      setJobs(jobRes.jobs);
      setStorage(storageRes.storage);
      const firstSub = assetRes.assets.find((a) => a.mediaType === 'subtitle');
      if (firstSub && !selectedSubId) {
        setSelectedSubId(firstSub.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load project media');
    }
  }, [selectedProjectId, selectedSubId]);

  useEffect(() => {
    void loadProvidersAndProjects();
  }, [loadProvidersAndProjects]);

  useEffect(() => {
    void loadProjectMedia();
  }, [loadProjectMedia]);

  useEffect(() => {
    return () => {
      Object.values(previewUrls).forEach((u) => URL.revokeObjectURL(u));
    };
  }, [previewUrls]);

  const audioAssets = useMemo(() => assets.filter((a) => a.mediaType === 'audio'), [assets]);
  const visualAssets = useMemo(() => assets.filter((a) => a.mediaType === 'visual'), [assets]);
  const subtitleAssets = useMemo(() => assets.filter((a) => a.mediaType === 'subtitle'), [assets]);
  const voiceProvider = providers.find((p) => p.kind === 'voice');
  const visualProvider = providers.find((p) => p.kind === 'visual');
  const asrProvider = providers.find((p) => p.providerId === 'null_asr_subtitle_provider');

  async function handleLoadPreview(asset: MediaAssetRecord) {
    setError(null);
    try {
      const fetched = await apiClient.fetchMediaAssetContent(asset.id);
      const blob = new Blob([fetched.bytes as Uint8Array<ArrayBuffer>], { type: asset.mimeType });
      const url = URL.createObjectURL(blob);
      setPreviewUrls((prev) => ({ ...prev, [asset.id]: url }));
      if (asset.mediaType === 'subtitle') {
        setSelectedSubId(asset.id);
        setSubEditText(fetched.text);
        setSubValidation(asset.validationReport?.subtitleValidation ?? null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load preview');
    }
  }

  async function handleDeleteAsset(assetId: string) {
    setError(null);
    setBusy(`del-${assetId}`);
    try {
      await apiClient.deleteMediaAsset(assetId);
      setNotice('Media asset deleted.');
      await loadProjectMedia();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete asset');
    } finally {
      setBusy(null);
    }
  }

  async function handleRequestVoice(e: FormEvent, fixtureMode: boolean) {
    e.preventDefault();
    if (!selectedProjectId) return;
    setError(null);
    setNotice(null);
    setBusy(fixtureMode ? 'voice-fixture' : 'voice-request');
    try {
      const res = await apiClient.requestVoiceGeneration({
        projectId: selectedProjectId,
        scriptVersionId: scriptVersions[0]?.id ?? null,
        storyboardId: storyboards[0]?.id ?? null,
        sceneId: voiceSceneId,
        narrationText: voiceText || 'Scene narration placeholder text for request validation.',
        language: voiceLanguage,
        format: voiceFormat,
        idempotencyKey: `voice-${selectedProjectId.slice(0, 8)}-${voiceSceneId}-${Date.now()}`,
        fixtureMode
      });
      setNotice(
        fixtureMode
          ? `Synthetic tone fixture created (${res.origin}) — NOT human speech or AI narration.`
          : `Voice job recorded with origin ${res.origin}.`
      );
      await loadProjectMedia();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(`${err.code}: ${err.message}`);
      } else {
        setError(err instanceof Error ? err.message : 'Voice request failed');
      }
      await loadProjectMedia();
    } finally {
      setBusy(null);
    }
  }

  async function handleUploadAudio(e: FormEvent) {
    e.preventDefault();
    if (!selectedProjectId || !audioUploadFile) return;
    setError(null);
    setNotice(null);
    setBusy('audio-upload');
    try {
      const base64 = await fileToBase64(audioUploadFile);
      await apiClient.uploadMediaAsset({
        projectId: selectedProjectId,
        scriptVersionId: scriptVersions[0]?.id ?? null,
        storyboardId: storyboards[0]?.id ?? null,
        sceneId: voiceSceneId,
        mediaType: 'audio',
        assetRole: 'owner_narration',
        title: audioUploadTitle.trim() || audioUploadFile.name,
        filename: audioUploadFile.name,
        declaredMimeType: audioUploadFile.type || (audioUploadFile.name.endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav'),
        contentBase64: base64,
        origin: 'OWNER_UPLOADED',
        license: audioUploadLicense,
        language: voiceLanguage
      });
      setAudioUploadFile(null);
      setAudioUploadTitle('');
      setNotice('Audio uploaded and validated (OWNER_UPLOADED).');
      await loadProjectMedia();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Audio upload failed');
    } finally {
      setBusy(null);
    }
  }

  async function handleRequestVisual(e: FormEvent, fixtureMode: boolean) {
    e.preventDefault();
    if (!selectedProjectId) return;
    setError(null);
    setNotice(null);
    setBusy(fixtureMode ? 'visual-fixture' : 'visual-request');
    try {
      const res = await apiClient.requestVisualGeneration({
        projectId: selectedProjectId,
        storyboardId: storyboards[0]?.id ?? null,
        sceneId: visualSceneId,
        prompt: visualPrompt || `Scene visual plan for ${visualSceneId}`,
        assetRole: visualRole,
        format: visualFormat,
        idempotencyKey: `visual-${selectedProjectId.slice(0, 8)}-${visualSceneId}-${Date.now()}`,
        fixtureMode
      });
      setNotice(
        fixtureMode
          ? `Original test graphic created (${res.origin}) — NOT AI-generated artwork.`
          : `Visual request recorded (${res.origin}).`
      );
      await loadProjectMedia();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Visual request failed');
      await loadProjectMedia();
    } finally {
      setBusy(null);
    }
  }

  async function handleUploadVisual(e: FormEvent) {
    e.preventDefault();
    if (!selectedProjectId || !visualUploadFile) return;
    setError(null);
    setNotice(null);
    setBusy('visual-upload');
    try {
      const base64 = await fileToBase64(visualUploadFile);
      await apiClient.uploadMediaAsset({
        projectId: selectedProjectId,
        storyboardId: storyboards[0]?.id ?? null,
        sceneId: visualSceneId,
        mediaType: 'visual',
        assetRole: visualRole,
        title: visualUploadTitle.trim() || visualUploadFile.name,
        filename: visualUploadFile.name,
        declaredMimeType: visualUploadFile.type || 'image/png',
        contentBase64: base64,
        origin: visualUploadOrigin,
        sourceUrl: visualSourceUrl.trim() || null,
        license: visualLicense
      });
      setVisualUploadFile(null);
      setVisualUploadTitle('');
      setVisualSourceUrl('');
      setNotice(`Visual uploaded, scanned, and validated (${visualUploadOrigin}).`);
      await loadProjectMedia();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Visual upload failed');
    } finally {
      setBusy(null);
    }
  }

  async function handlePrepareSubtitles(useStoryboardScenes: boolean) {
    if (!selectedProjectId) return;
    setError(null);
    setNotice(null);
    setBusy('sub-prep');
    try {
      const res = await apiClient.prepareSubtitles({
        projectId: selectedProjectId,
        scriptVersionId: scriptVersions[0]?.id ?? null,
        storyboardId: storyboards[0]?.id ?? null,
        sceneId: 'full_video',
        title: subTitle.trim() || 'Subtitles',
        format: subFormat,
        language: subLanguage,
        origin: 'OWNER_UPLOADED',
        useStoryboardScenes,
        rawContent: useStoryboardScenes ? undefined : subRawInput
      });
      setSelectedSubId(res.asset.id);
      setSubEditText(res.content);
      setSubValidation(res.validationReport.subtitleValidation ?? null);
      setNotice('Subtitles prepared and validated (UTF-8; NO automatic speech transcription performed).');
      await loadProjectMedia();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Subtitle preparation failed');
    } finally {
      setBusy(null);
    }
  }

  async function handleSaveSubtitleEdit() {
    if (!selectedSubId || !subEditText.trim()) return;
    setError(null);
    setNotice(null);
    setBusy('sub-save');
    try {
      const res = await apiClient.updateSubtitleAsset(selectedSubId, {
        format: subFormat,
        language: subLanguage,
        rawContent: subEditText
      });
      setSubValidation(res.validationReport);
      setNotice('Subtitle edits saved & re-validated (UTF-8 NFC).');
      await loadProjectMedia();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Subtitle save failed');
    } finally {
      setBusy(null);
    }
  }

  async function handleCancelJob(jobId: string) {
    setError(null);
    try {
      await apiClient.cancelMediaJob(jobId);
      setNotice('Media job cancelled.');
      await loadProjectMedia();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    }
  }

  async function handleRetryJob(jobId: string) {
    setError(null);
    try {
      await apiClient.retryMediaJob(jobId);
      setNotice('Media job requeued.');
      await loadProjectMedia();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed');
    }
  }

  async function handleRunCleanup() {
    setError(null);
    try {
      const res = await apiClient.runStorageCleanup();
      setStorage(res.storage);
      setNotice(`Cleanup scanned ${res.cleanup.scanned} expired object(s), removed ${res.cleanup.deleted}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cleanup failed');
    }
  }

  return (
    <div>
      {/* Top context & Storage Quota strip */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Phase 5A Media Studio — Voice, Visual Assets & Subtitles</h3>
          <button type="button" className="btn" onClick={() => { void loadProvidersAndProjects(); void loadProjectMedia(); }}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>

        <div className="form-grid" style={{ marginBottom: 12 }}>
          <div className="field">
            <label>Channel</label>
            <select value={selectedChannelId} onChange={(e) => { setSelectedChannelId(e.target.value); setSelectedProjectId(''); }}>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>{ch.channelName} ({ch.language})</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Video Project</label>
            <select value={selectedProjectId} onChange={(e) => setSelectedProjectId(e.target.value)}>
              {projects.length === 0 && <option value="">No projects yet (create one in AI Content Studio)</option>}
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.title} ({p.format}, {p.durationSec}s)</option>
              ))}
            </select>
          </div>
        </div>

        <div className="alert warn" style={{ marginBottom: 12, fontSize: 12 }}>
          <ShieldAlert size={14} style={{ marginRight: 6, verticalAlign: 'text-bottom' }} />
          <strong>INR 0 Policy & Honest Status:</strong> Live TTS ({voiceProvider?.availabilityState ?? 'BLOCKED'}), live AI image generation ({visualProvider?.availabilityState ?? 'BLOCKED'}), and automatic speech transcription ({asrProvider?.availabilityState ?? 'BLOCKED'}) remain unconfigured. Full FFmpeg MP4 assembly begins in Phase 6.
        </div>

        {storage && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', fontSize: 12 }}>
            <div className="mono">
              <HardDrive size={13} style={{ marginRight: 6, verticalAlign: 'text-bottom' }} />
              Storage: <strong>{storage.provider}</strong> • {formatBytes(storage.activeBytes)} / {formatBytes(storage.maxTotalBytes)} ({storage.utilizationPct}%) • {storage.objectCount} object(s)
              {storage.quotaExceeded && <span className="badge err" style={{ marginLeft: 8 }}>QUOTA PAUSED</span>}
            </div>
            <button type="button" className="btn" onClick={() => void handleRunCleanup()}>
              Run Expired TTL Cleanup
            </button>
          </div>
        )}
      </div>

      {error && <div className="alert err" style={{ marginBottom: 12 }}>{error}</div>}
      {notice && <div className="alert info" style={{ marginBottom: 12 }}>{notice}</div>}

      {/* Panel Tabs */}
      <div className="row-actions" style={{ marginBottom: 14 }}>
        <button type="button" className={`btn ${tab === 'voice' ? 'primary' : ''}`} onClick={() => setTab('voice')}>
          <FileAudio size={14} /> Voice ({audioAssets.length})
        </button>
        <button type="button" className={`btn ${tab === 'visual' ? 'primary' : ''}`} onClick={() => setTab('visual')}>
          <ImageIcon size={14} /> Visuals ({visualAssets.length})
        </button>
        <button type="button" className={`btn ${tab === 'subtitles' ? 'primary' : ''}`} onClick={() => setTab('subtitles')}>
          <Subtitles size={14} /> Subtitles ({subtitleAssets.length})
        </button>
        <button type="button" className={`btn ${tab === 'jobs' ? 'primary' : ''}`} onClick={() => setTab('jobs')}>
          Jobs & Providers ({jobs.length})
        </button>
      </div>

      {/* VOICE PANEL */}
      {tab === 'voice' && (
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Narration Requests & Owner Audio Upload</h3>
              <span className="badge err">TTS: {voiceProvider?.availabilityState ?? 'BLOCKED'}</span>
            </div>
            <form onSubmit={(e) => void handleRequestVoice(e, false)} className="form-grid" style={{ marginBottom: 12 }}>
              <div className="field">
                <label>Scene ID</label>
                <input value={voiceSceneId} onChange={(e) => setVoiceSceneId(e.target.value)} />
              </div>
              <div className="field">
                <label>Language</label>
                <select value={voiceLanguage} onChange={(e) => setVoiceLanguage(e.target.value)}>
                  <option value="Hindi">Hindi</option>
                  <option value="English">English</option>
                  <option value="Hinglish">Hinglish</option>
                </select>
              </div>
              <div className="field">
                <label>Format</label>
                <select value={voiceFormat} onChange={(e) => setVoiceFormat(e.target.value as 'wav' | 'mp3')}>
                  <option value="wav">WAV (PCM)</option>
                  <option value="mp3">MP3</option>
                </select>
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>Scene Narration Text</label>
                <textarea rows={2} value={voiceText} onChange={(e) => setVoiceText(e.target.value)} placeholder="Enter narration linked to scene..." />
              </div>
              <div className="row-actions" style={{ gridColumn: '1 / -1' }}>
                <button type="submit" className="btn" disabled={!selectedProjectId || busy !== null}>
                  Request TTS (Honest Check)
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={!selectedProjectId || busy !== null}
                  onClick={(e) => void handleRequestVoice(e, true)}
                >
                  Generate Synthetic Tone Fixture (NOT Speech)
                </button>
              </div>
            </form>

            <form onSubmit={(e) => void handleUploadAudio(e)} style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
              <div className="form-grid">
                <div className="field">
                  <label>Upload Owner Audio (WAV/MP3, max 4 MB)</label>
                  <input type="file" accept=".wav,.mp3,audio/wav,audio/mpeg" onChange={(e: ChangeEvent<HTMLInputElement>) => setAudioUploadFile(e.target.files?.[0] ?? null)} />
                </div>
                <div className="field">
                  <label>Title</label>
                  <input value={audioUploadTitle} onChange={(e) => setAudioUploadTitle(e.target.value)} placeholder="e.g. Scene 1 Hindi Narration" />
                </div>
                <div className="field">
                  <label>License / Provenance</label>
                  <input value={audioUploadLicense} onChange={(e) => setAudioUploadLicense(e.target.value)} />
                </div>
              </div>
              <button type="submit" className="btn primary" style={{ marginTop: 10 }} disabled={!selectedProjectId || !audioUploadFile || busy !== null}>
                <Upload size={13} /> Upload & Validate Audio
              </button>
            </form>
          </div>

          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 10 }}>Audio Assets ({audioAssets.length})</h3>
            {audioAssets.length === 0 ? (
              <p className="muted">No audio assets registered for this project yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Asset / Scene</th>
                      <th>Origin</th>
                      <th>Provider / Voice</th>
                      <th>Tech Info</th>
                      <th>Preview & Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audioAssets.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{a.title}</div>
                          <div className="mono muted" style={{ fontSize: 11 }}>{a.sceneId} • {a.language ?? 'unspecified'} • {a.validationStatus}</div>
                        </td>
                        <td><span className={`badge ${originBadgeClass(a.origin)}`}>{a.origin}</span></td>
                        <td className="mono" style={{ fontSize: 11 }}>{a.providerId}<br />{a.voiceIdentity ?? '-'}</td>
                        <td className="mono" style={{ fontSize: 11 }}>
                          {a.fileExtension.toUpperCase()} • {a.durationMs ? `${(a.durationMs / 1000).toFixed(2)}s` : '-'}<br />
                          {a.sampleRateHz ? `${a.sampleRateHz} Hz` : '-'} • {formatBytes(a.sizeBytes)}
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {previewUrls[a.id] ? (
                              <audio controls src={previewUrls[a.id]} style={{ height: 30, maxWidth: 240 }} />
                            ) : (
                              <button type="button" className="btn" onClick={() => void handleLoadPreview(a)}>Load Preview</button>
                            )}
                            <button type="button" className="btn" disabled={busy === `del-${a.id}`} onClick={() => void handleDeleteAsset(a.id)}>
                              <Trash2 size={12} /> Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* VISUAL PANEL */}
      {tab === 'visual' && (
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Visual Asset Requests & Secure Upload (PNG / JPEG / WebP / SVG)</h3>
              <span className="badge err">AI Image: {visualProvider?.availabilityState ?? 'BLOCKED'}</span>
            </div>
            <form onSubmit={(e) => void handleRequestVisual(e, false)} className="form-grid" style={{ marginBottom: 12 }}>
              <div className="field">
                <label>Scene ID</label>
                <input value={visualSceneId} onChange={(e) => setVisualSceneId(e.target.value)} />
              </div>
              <div className="field">
                <label>Role</label>
                <select value={visualRole} onChange={(e) => setVisualRole(e.target.value as typeof visualRole)}>
                  <option value="illustration">Illustration</option>
                  <option value="diagram">Diagram</option>
                  <option value="chart">Chart</option>
                  <option value="background">Background</option>
                  <option value="text_card">Text Card</option>
                  <option value="thumbnail_source">Thumbnail Source</option>
                </select>
              </div>
              <div className="field">
                <label>Format</label>
                <select value={visualFormat} onChange={(e) => setVisualFormat(e.target.value as typeof visualFormat)}>
                  <option value="png">PNG</option>
                  <option value="jpeg">JPEG</option>
                  <option value="webp">WebP</option>
                  <option value="svg">SVG (Sanitized)</option>
                </select>
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>Visual Description / Prompt</label>
                <input value={visualPrompt} onChange={(e) => setVisualPrompt(e.target.value)} placeholder="Describe scene visual..." />
              </div>
              <div className="row-actions" style={{ gridColumn: '1 / -1' }}>
                <button type="submit" className="btn" disabled={!selectedProjectId || busy !== null}>
                  Request AI Visual (Honest Check)
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={!selectedProjectId || busy !== null}
                  onClick={(e) => void handleRequestVisual(e, true)}
                >
                  Generate Original Test Graphic (Fixture)
                </button>
              </div>
            </form>

            <form onSubmit={(e) => void handleUploadVisual(e)} style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
              <div className="form-grid">
                <div className="field">
                  <label>Upload Image (PNG/JPEG/WebP/SVG, max 4 MB)</label>
                  <input type="file" accept=".png,.jpg,.jpeg,.webp,.svg,image/*" onChange={(e: ChangeEvent<HTMLInputElement>) => setVisualUploadFile(e.target.files?.[0] ?? null)} />
                </div>
                <div className="field">
                  <label>Origin</label>
                  <select value={visualUploadOrigin} onChange={(e) => setVisualUploadOrigin(e.target.value as typeof visualUploadOrigin)}>
                    <option value="OWNER_UPLOADED">OWNER_UPLOADED</option>
                    <option value="EXTERNAL_LICENSED">EXTERNAL_LICENSED</option>
                    <option value="ORIGINAL_FIXTURE">ORIGINAL_FIXTURE</option>
                  </select>
                </div>
                <div className="field">
                  <label>Title</label>
                  <input value={visualUploadTitle} onChange={(e) => setVisualUploadTitle(e.target.value)} placeholder="e.g. L1 Orbit Diagram" />
                </div>
                <div className="field">
                  <label>License</label>
                  <input value={visualLicense} onChange={(e) => setVisualLicense(e.target.value)} />
                </div>
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>Source URL (required for EXTERNAL_LICENSED)</label>
                  <input value={visualSourceUrl} onChange={(e) => setVisualSourceUrl(e.target.value)} placeholder="https://commons.wikimedia.org/..." />
                </div>
              </div>
              <button type="submit" className="btn primary" style={{ marginTop: 10 }} disabled={!selectedProjectId || !visualUploadFile || busy !== null}>
                <Upload size={13} /> Upload, Scan & Validate Visual
              </button>
            </form>
          </div>

          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 10 }}>Visual Assets ({visualAssets.length})</h3>
            {visualAssets.length === 0 ? (
              <p className="muted">No visual assets registered for this project yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Preview</th>
                      <th>Asset / Scene</th>
                      <th>Origin & License</th>
                      <th>Dimensions & Hash</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visualAssets.map((v) => (
                      <tr key={v.id}>
                        <td style={{ width: 140 }}>
                          {previewUrls[v.id] ? (
                            <img src={previewUrls[v.id]} alt={v.title} style={{ maxWidth: 130, maxHeight: 78, borderRadius: 4, border: '1px solid var(--border-subtle)', objectFit: 'contain' }} />
                          ) : (
                            <button type="button" className="btn" onClick={() => void handleLoadPreview(v)}>Preview</button>
                          )}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{v.title}</div>
                          <div className="mono muted" style={{ fontSize: 11 }}>{v.sceneId} • {v.assetRole} • {v.mimeType}</div>
                        </td>
                        <td>
                          <span className={`badge ${originBadgeClass(v.origin)}`}>{v.origin}</span>
                          <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{v.license}</div>
                          {v.sourceUrl && <div className="mono muted" style={{ fontSize: 10 }}>{v.sourceUrl}</div>}
                        </td>
                        <td className="mono" style={{ fontSize: 11 }}>
                          {v.width && v.height ? `${v.width}×${v.height}` : 'unknown'} • {formatBytes(v.sizeBytes)}<br />
                          sha256: {v.checksumSha256.slice(0, 12)}…
                        </td>
                        <td>
                          <button type="button" className="btn" disabled={busy === `del-${v.id}`} onClick={() => void handleDeleteAsset(v.id)}>
                            <Trash2 size={12} /> Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTITLES PANEL */}
      {tab === 'subtitles' && (
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Subtitle Preparation (Hindi Unicode / English / Hinglish)</h3>
              <span className="badge err">ASR: BLOCKED (Manual / Script-Aligned Only)</span>
            </div>
            <div className="form-grid" style={{ marginBottom: 10 }}>
              <div className="field">
                <label>Title</label>
                <input value={subTitle} onChange={(e) => setSubTitle(e.target.value)} />
              </div>
              <div className="field">
                <label>Format</label>
                <select value={subFormat} onChange={(e) => setSubFormat(e.target.value as SubtitleFormat)}>
                  <option value="srt">SRT</option>
                  <option value="vtt">WebVTT</option>
                </select>
              </div>
              <div className="field">
                <label>Language</label>
                <select value={subLanguage} onChange={(e) => setSubLanguage(e.target.value)}>
                  <option value="Hindi">Hindi (Devanagari UTF-8)</option>
                  <option value="English">English</option>
                  <option value="Hinglish">Hinglish</option>
                </select>
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>Manual SRT/VTT Content (leave blank if generating from Storyboard scenes)</label>
                <textarea
                  rows={5}
                  className="mono"
                  value={subRawInput}
                  onChange={(e) => setSubRawInput(e.target.value)}
                  placeholder={'1\n00:00:00,000 --> 00:00:03,500\nनमस्ते! आज हम अंतरिक्ष विज्ञान समझेंगे।'}
                />
              </div>
            </div>
            <div className="row-actions">
              <button type="button" className="btn primary" disabled={!selectedProjectId || busy !== null || !subRawInput.trim()} onClick={() => void handlePrepareSubtitles(false)}>
                Validate & Save Manual Subtitles
              </button>
              <button type="button" className="btn" disabled={!selectedProjectId || busy !== null || (storyboards.length === 0 && scriptVersions.length === 0)} onClick={() => void handlePrepareSubtitles(true)}>
                Align From Storyboard / Script (No ASR)
              </button>
            </div>
          </div>

          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 10 }}>Stored Subtitle Tracks ({subtitleAssets.length})</h3>
            {subtitleAssets.length > 0 && (
              <div className="table-wrap" style={{ marginBottom: 12 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Track</th>
                      <th>Origin</th>
                      <th>Format / Encoding</th>
                      <th>Cues / Duration</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subtitleAssets.map((s) => (
                      <tr key={s.id}>
                        <td>{s.title}</td>
                        <td><span className={`badge ${originBadgeClass(s.origin)}`}>{s.origin}</span></td>
                        <td className="mono">{s.subtitleFormat?.toUpperCase()} / {s.encoding ?? 'utf-8'} • {s.language}</td>
                        <td className="mono">{s.cueCount ?? 0} cue(s) • {s.durationMs ? `${(s.durationMs / 1000).toFixed(2)}s` : '-'}</td>
                        <td className="row-actions">
                          <button type="button" className="btn" onClick={() => void handleLoadPreview(s)}>Load / Edit</button>
                          <button type="button" className="btn" onClick={() => void handleDeleteAsset(s.id)}><Trash2 size={12} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {selectedSubId && (
              <div>
                <label style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>Edit Subtitle Content (UTF-8 NFC)</label>
                <textarea
                  rows={8}
                  className="mono"
                  style={{ width: '100%' }}
                  value={subEditText}
                  onChange={(e) => setSubEditText(e.target.value)}
                />
                {subValidation && (
                  <div className={`alert ${subValidation.valid ? 'info' : 'err'}`} style={{ marginTop: 8, fontSize: 12 }}>
                    {subValidation.valid ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}{' '}
                    {subValidation.valid ? 'VALID' : 'INVALID'} • {subValidation.cueCount} cues • {(subValidation.totalDurationMs / 1000).toFixed(2)}s • Devanagari: {subValidation.containsDevanagari ? 'Yes' : 'No'}
                    {subValidation.errors.length > 0 && <div>Errors: {subValidation.errors.join(' | ')}</div>}
                    {subValidation.warnings.length > 0 && <div>Warnings: {subValidation.warnings.join(' | ')}</div>}
                  </div>
                )}
                <button type="button" className="btn primary" style={{ marginTop: 8 }} disabled={busy === 'sub-save'} onClick={() => void handleSaveSubtitleEdit()}>
                  Save & Re-Validate Subtitle Track
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* JOBS & PROVIDERS PANEL */}
      {tab === 'jobs' && (
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 10 }}>Media Providers ({providers.length})</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Kind</th>
                    <th>Status</th>
                    <th>Formats & Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {providers.map((p) => (
                    <tr key={p.providerId}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{p.name}</div>
                        <div className="mono muted" style={{ fontSize: 11 }}>{p.providerId}</div>
                      </td>
                      <td className="mono">{p.kind}</td>
                      <td>
                        <span className={`badge ${p.availabilityState === 'READY' ? 'ok' : 'err'}`}>
                          {p.availabilityState}
                        </span>
                      </td>
                      <td className="muted" style={{ fontSize: 12 }}>
                        <span className="mono">{p.supportedFormats.join(', ')}</span> — {p.note}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 10 }}>Cloud Media Jobs ({jobs.length})</h3>
            {jobs.length === 0 ? (
              <p className="muted">No media jobs recorded for this project.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Job / Scene</th>
                      <th>State</th>
                      <th>Provider</th>
                      <th>Retries</th>
                      <th>Error / Output</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {jobs.map((j) => (
                      <tr key={j.id}>
                        <td className="mono" style={{ fontSize: 11 }}>
                          <strong>{j.jobType}</strong> • {j.sceneId}<br />
                          <span className="muted">{j.id.slice(0, 8)}…</span>
                        </td>
                        <td><span className={`badge ${jobBadgeClass(j.state)}`}>{j.state}</span></td>
                        <td className="mono" style={{ fontSize: 11 }}>{j.providerId}</td>
                        <td className="mono">{j.retryCount}/{j.maxRetries}</td>
                        <td style={{ fontSize: 11 }}>
                          {j.outputAssetId && <span className="badge ok">asset: {j.outputAssetId.slice(0, 8)}…</span>}
                          {j.errorMessage && <span className="muted">{j.errorCode}: {j.errorMessage}</span>}
                        </td>
                        <td className="row-actions">
                          {(j.state === 'FAILED' || j.state === 'BLOCKED') && j.retryCount < j.maxRetries && (
                            <button type="button" className="btn" onClick={() => void handleRetryJob(j.id)}>Retry</button>
                          )}
                          {j.state !== 'READY' && j.state !== 'CANCELLED' && (
                            <button type="button" className="btn" onClick={() => void handleCancelJob(j.id)}>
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
        </div>
      )}
    </div>
  );
}
