import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Calendar,
  CheckCircle2,
  PauseCircle,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Upload,
  XCircle
} from 'lucide-react';
import type {
  AutopilotPolicy,
  ChannelRecord,
  RenderJobRecord,
  UploadPreconditionReport,
  YoutubeMetadataInput,
  YoutubePrivacyStatus,
  YoutubePublicationScheduleRecord,
  YoutubeQuotaSummary,
  YoutubeUploadAttemptRecord,
  YoutubeUploadEventRecord,
  YoutubeUploadJobRecord
} from '@autotube/shared';
import { apiClient, type YoutubeOAuthConfigStatus } from '../apiClient';

interface PublishingCalendarViewProps {
  channels: ChannelRecord[];
  onRefreshDashboard: () => Promise<void>;
}

function uploadBadgeClass(state: YoutubeUploadJobRecord['state']): string {
  if (state === 'PUBLISHED' || state === 'SCHEDULED' || state === 'UPLOADED_PRIVATE') return 'ok';
  if (state === 'FAILED' || state === 'BLOCKED') return 'err';
  if (state === 'WAITING_FOR_APPROVAL' || state === 'UPLOAD_INTERRUPTED' || state === 'CANCELLED') return 'warn';
  return 'accent';
}

export function PublishingCalendarView({ channels, onRefreshDashboard }: PublishingCalendarViewProps) {
  const [selectedChannelId, setSelectedChannelId] = useState(channels[0]?.id ?? '');
  const [quota, setQuota] = useState<YoutubeQuotaSummary | null>(null);
  const [oauthStatus, setOauthStatus] = useState<YoutubeOAuthConfigStatus | null>(null);
  const [autopilotPolicy, setAutopilotPolicy] = useState<AutopilotPolicy | null>(null);
  const [autopilotUsage, setAutopilotUsage] = useState<{ dailyCount: number; weeklyCount: number } | null>(null);
  const [allowedTopicsCsv, setAllowedTopicsCsv] = useState('');

  const [readyRenders, setReadyRenders] = useState<RenderJobRecord[]>([]);
  const [selectedRenderId, setSelectedRenderId] = useState('');
  const [uploadJobs, setUploadJobs] = useState<YoutubeUploadJobRecord[]>([]);
  const [schedules, setSchedules] = useState<YoutubePublicationScheduleRecord[]>([]);
  const [selectedJobId, setSelectedJobId] = useState('');
  const [selectedPreconditions, setSelectedPreconditions] = useState<UploadPreconditionReport | null>(null);
  const [selectedAttempts, setSelectedAttempts] = useState<YoutubeUploadAttemptRecord[]>([]);
  const [selectedEvents, setSelectedEvents] = useState<YoutubeUploadEventRecord[]>([]);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [thumbPreviewUrl, setThumbPreviewUrl] = useState<string | null>(null);

  const [publishingMode, setPublishingMode] = useState<'approval' | 'autopilot'>('approval');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tagsCsv, setTagsCsv] = useState('science,education');
  const [categoryId, setCategoryId] = useState('27');
  const [defaultLanguage, setDefaultLanguage] = useState('hi');
  const [privacyStatus, setPrivacyStatus] = useState<YoutubePrivacyStatus>('private');
  const [playlistId, setPlaylistId] = useState('');
  const [madeForKids, setMadeForKids] = useState(false);

  const [schedDate, setSchedDate] = useState('');
  const [schedTime, setSchedTime] = useState('18:00');
  const [schedTimezone, setSchedTimezone] = useState('Asia/Kolkata');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingApproveJob, setPendingApproveJob] = useState<YoutubeUploadJobRecord | null>(null);
  const [approvalTokens, setApprovalTokens] = useState<Record<string, string>>({});

  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) ?? null,
    [channels, selectedChannelId]
  );
  const selectedJob = useMemo(
    () => uploadJobs.find((j) => j.id === selectedJobId) ?? null,
    [uploadJobs, selectedJobId]
  );

  const loadAll = useCallback(async () => {
    try {
      const [qRes, rRes, jRes] = await Promise.all([
        apiClient.getPublishingQuota(),
        apiClient.listRenderJobs(),
        apiClient.listUploadJobs(selectedChannelId ? { channelId: selectedChannelId } : undefined)
      ]);
      setQuota(qRes.quota);
      setOauthStatus(qRes.configStatus);
      const ready = rRes.jobs.filter(
        (r) => r.state === 'READY' && (!selectedChannelId || r.channelId === selectedChannelId)
      );
      setReadyRenders(ready);
      if (!selectedRenderId && ready[0]?.id) setSelectedRenderId(ready[0].id);
      setUploadJobs(jRes.jobs);
      setSchedules(jRes.schedules);
      if (!selectedJobId && jRes.jobs[0]?.id) setSelectedJobId(jRes.jobs[0].id);

      if (selectedChannelId) {
        const autoRes = await apiClient.getAutopilotPolicy(selectedChannelId);
        setAutopilotPolicy(autoRes.policy);
        setAutopilotUsage(autoRes.usage);
        setAllowedTopicsCsv(autoRes.policy.allowedTopics.join(', '));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed loading publishing data');
    }
  }, [selectedChannelId, selectedJobId, selectedRenderId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const loadJobDetail = useCallback(async (jobId: string) => {
    if (!jobId) return;
    try {
      const detail = await apiClient.getUploadJobDetail(jobId);
      setSelectedPreconditions(detail.preconditionReport);
      setSelectedAttempts(detail.attempts);
      setSelectedEvents(detail.events);

      setTitle(detail.job.metadata.title);
      setDescription(detail.job.metadata.description);
      setTagsCsv(detail.job.metadata.tags.join(', '));
      setCategoryId(detail.job.metadata.categoryId);
      setDefaultLanguage(detail.job.metadata.defaultLanguage);
      setPrivacyStatus(detail.job.metadata.privacyStatus);
      setPlaylistId(detail.job.metadata.playlistId ?? '');
      setMadeForKids(detail.job.metadata.madeForKids);
      setSchedTimezone(detail.job.timezone);

      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
      if (thumbPreviewUrl) URL.revokeObjectURL(thumbPreviewUrl);
      setVideoPreviewUrl(null);
      setThumbPreviewUrl(null);

      if (detail.job.outputAssetId) {
        const bin = await apiClient.fetchMediaAssetContent(detail.job.outputAssetId);
        setVideoPreviewUrl(URL.createObjectURL(new Blob([new Uint8Array(bin.bytes)], { type: bin.mimeType })));
      }
      if (detail.job.thumbnailAssetId) {
        const thumbBin = await apiClient.fetchMediaAssetContent(detail.job.thumbnailAssetId);
        setThumbPreviewUrl(
          URL.createObjectURL(new Blob([new Uint8Array(thumbBin.bytes)], { type: thumbBin.mimeType }))
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed loading upload job details');
    }
  }, [thumbPreviewUrl, videoPreviewUrl]);

  useEffect(() => {
    if (selectedJobId) void loadJobDetail(selectedJobId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedJobId]);

  function buildMetadataFromForm(): YoutubeMetadataInput {
    return {
      title: title.trim() || 'AutoTube Video Draft',
      description: description.trim(),
      tags: tagsCsv
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      categoryId: categoryId.trim() || '27',
      defaultLanguage: defaultLanguage.trim() || 'en',
      privacyStatus,
      timezone: schedTimezone.trim() || 'Asia/Kolkata',
      playlistId: playlistId.trim() || null,
      madeForKids
    };
  }

  async function handleCreateUploadJob(e: FormEvent) {
    e.preventDefault();
    if (!selectedRenderId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.createUploadJob({
        renderJobId: selectedRenderId,
        publishingMode,
        metadata: buildMetadataFromForm(),
        idempotencyKey: `yt-upload-${selectedRenderId}-${Date.now()}`
      });
      setSelectedJobId(res.job.id);
      setNotice(`Created upload job (${res.job.state}). Mode: ${res.job.publishingMode}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create upload job');
    } finally {
      setBusy(false);
    }
  }

  async function runJobAction(fn: () => Promise<unknown>, successMsg: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(successMsg);
      await loadAll();
      if (selectedJobId) await loadJobDetail(selectedJobId);
      await onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed');
      await loadAll();
      if (selectedJobId) await loadJobDetail(selectedJobId);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveAutopilot(e: FormEvent) {
    e.preventDefault();
    if (!selectedChannelId || !autopilotPolicy) return;
    await runJobAction(
      () =>
        apiClient.saveAutopilotPolicy(selectedChannelId, {
          ...autopilotPolicy,
          allowedTopics: allowedTopicsCsv
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        }),
      'Saved Autopilot policy boundaries.'
    );
  }

  return (
    <div>
      {error && <div className="alert err" style={{ marginBottom: 12 }}>{error}</div>}
      {notice && <div className="alert info" style={{ marginBottom: 12 }}>{notice}</div>}

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-header">
          <div>
            <h3 className="card-title">YouTube Publishing Calendar & Quota Governance (Phase 7)</h3>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
              Official YouTube Data API v3 resumable uploads (`videos.insert`), strict Approval / bounded Autopilot modes, and midnight-PT quota enforcement.
            </p>
          </div>
          <button type="button" className="btn" onClick={() => void loadAll()}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        <div className="alert info" style={{ marginTop: 10 }}>
          <ShieldAlert size={14} />{' '}
          {oauthStatus?.livePublishingEnabled
            ? 'Server live publishing flag is enabled — all 10 preconditions & OAuth youtube.upload scope are still strictly enforced.'
            : 'LIVE PUBLISHING DISABLED (REQUIRES_AUTHORIZATION): Set YOUTUBE_LIVE_PUBLISHING_ENABLED=true and authorize youtube.upload OAuth before live YouTube transfers.'}
        </div>

        <div className="form-grid" style={{ marginTop: 12 }}>
          <div className="field">
            <label>Channel</label>
            <select
              value={selectedChannelId}
              onChange={(e) => {
                setSelectedChannelId(e.target.value);
                setSelectedJobId('');
                setSelectedRenderId('');
              }}
            >
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.channelName} ({ch.connectionStatus})
                </option>
              ))}
            </select>
          </div>
          {quota && (
            <div className="field">
              <label>YouTube API v3 Quotas (Midnight PT Reset)</label>
              <input
                readOnly
                value={`General: ${quota.generalDailyUnitsUsed}/${quota.generalDailyUnitsLimit} • Uploads: ${quota.uploadCallsToday}/${quota.uploadDailyBucketLimit} • Fails: ${quota.failedUploadAttemptsToday}`}
              />
            </div>
          )}
          {selectedChannel && (
            <div className="field">
              <label>Upload Scope Status</label>
              <input
                readOnly
                value={
                  selectedChannel.grantedScopes.includes('https://www.googleapis.com/auth/youtube.upload')
                    ? `Granted (${selectedChannel.channelId ?? 'verified'})`
                    : 'REQUIRES_AUTHORIZATION (youtube.upload not granted)'
                }
              />
            </div>
          )}
        </div>
      </div>

      <form className="card" onSubmit={(e) => void handleCreateUploadJob(e)} style={{ marginBottom: 14 }}>
        <h3 className="card-title" style={{ marginBottom: 10 }}>
          Prepare Video Metadata & Upload Job
        </h3>
        <div className="form-grid">
          <div className="field">
            <label>Completed Render (READY + FFprobe QA Passed)</label>
            <select value={selectedRenderId} onChange={(e) => setSelectedRenderId(e.target.value)}>
              {readyRenders.length === 0 && <option value="">No READY renders found for channel</option>}
              {readyRenders.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.format} {r.profile.toUpperCase()} ({r.manifest.resolution.width}×{r.manifest.resolution.height}) • {r.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Publishing Mode</label>
            <select
              value={publishingMode}
              onChange={(e) => setPublishingMode(e.target.value as 'approval' | 'autopilot')}
            >
              <option value="approval">Approval Mode (Default — requires owner approval)</option>
              <option value="autopilot">Autopilot Mode (Inside explicit policy caps)</option>
            </select>
          </div>
          <div className="field">
            <label>Title (max 100 chars, no &lt; or &gt;)</label>
            <input value={title} maxLength={100} required onChange={(e) => setTitle(e.target.value)} placeholder="Video title" />
          </div>
          <div className="field">
            <label>Tags (comma separated, total &lt;= 500 chars)</label>
            <input value={tagsCsv} onChange={(e) => setTagsCsv(e.target.value)} />
          </div>
          <div className="field">
            <label>Category ID / BCP-47 Language</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={categoryId} onChange={(e) => setCategoryId(e.target.value)} style={{ width: 90 }} placeholder="27" />
              <input value={defaultLanguage} onChange={(e) => setDefaultLanguage(e.target.value)} style={{ flex: 1 }} placeholder="hi / en" />
            </div>
          </div>
          <div className="field">
            <label>Privacy Status</label>
            <select value={privacyStatus} onChange={(e) => setPrivacyStatus(e.target.value as YoutubePrivacyStatus)}>
              <option value="private">Private (Required for publishAt scheduling)</option>
              <option value="unlisted">Unlisted</option>
              <option value="public">Public (Blocked in dev; requires authorization)</option>
            </select>
          </div>
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label>Description (max 5000 UTF-8 bytes)</label>
            <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="field">
            <label>Optional Playlist ID</label>
            <input value={playlistId} onChange={(e) => setPlaylistId(e.target.value)} placeholder="PL..." />
          </div>
          <div className="field" style={{ alignSelf: 'end' }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={madeForKids} onChange={(e) => setMadeForKids(e.target.checked)} />
              Made for kids (`selfDeclaredMadeForKids`)
            </label>
          </div>
        </div>

        <div className="row-actions" style={{ marginTop: 12 }}>
          <button type="submit" className="btn primary" disabled={busy || !selectedRenderId}>
            <Upload size={14} /> Create Upload Job
          </button>
          {selectedJob && !selectedJob.youtubeVideoId && selectedJob.state !== 'CANCELLED' && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() =>
                void runJobAction(
                  () => apiClient.updateUploadMetadata(selectedJob.id, buildMetadataFromForm()),
                  'Saved new metadata revision (any prior owner approval has been invalidated).'
                )
              }
            >
              Save Metadata Revision (#{selectedJob.metadataRevision + 1} — invalidates approval)
            </button>
          )}
        </div>
      </form>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3 className="card-title" style={{ marginBottom: 10 }}>Upload Queue & Controls ({uploadJobs.length})</h3>
        {uploadJobs.length === 0 ? (
          <p className="muted">No YouTube upload jobs created yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Title & Mode</th>
                  <th>State & Real Byte Transfer</th>
                  <th>YouTube ID & Verification</th>
                  <th>Controls</th>
                </tr>
              </thead>
              <tbody>
                {uploadJobs.map((j) => {
                  const pct =
                    j.totalBytes > 0 && j.bytesUploaded > 0
                      ? `${Math.min(100, Math.round((j.bytesUploaded / j.totalBytes) * 100))}% (${j.bytesUploaded}/${j.totalBytes} B)`
                      : `0/${j.totalBytes} B`;
                  return (
                    <tr key={j.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{j.metadata.title}</div>
                        <div className="mono muted" style={{ fontSize: 11 }}>
                          {j.publishingMode} • rev {j.metadataRevision} • {j.privacyStatus}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${uploadBadgeClass(j.state)}`}>{j.state}</span>
                        <div className="mono muted" style={{ fontSize: 11, marginTop: 3 }}>
                          Transfer: {pct}
                        </div>
                        {j.errorMessage && (
                          <div style={{ color: 'var(--status-err)', fontSize: 11 }}>{j.errorCode}: {j.errorMessage}</div>
                        )}
                      </td>
                      <td className="mono" style={{ fontSize: 11 }}>
                        <div>{j.youtubeVideoId ?? 'Not created'}</div>
                        <div>{j.isLiveYoutubeVerified ? 'VERIFIED BY VIDEOS.LIST' : 'UNVERIFIED'}</div>
                      </td>
                      <td className="row-actions">
                        <button type="button" className="btn" onClick={() => setSelectedJobId(j.id)}>
                          Inspect
                        </button>
                        {(j.state === 'WAITING_FOR_APPROVAL' || j.state === 'BLOCKED') && (
                          <button
                            type="button"
                            className="btn primary"
                            disabled={busy}
                            onClick={() => {
                              setPendingApproveJob(j);
                              setSelectedJobId(j.id);
                            }}
                          >
                            <CheckCircle2 size={12} /> Review & Approve
                          </button>
                        )}
                        {(j.state === 'QUEUED' || j.state === 'UPLOAD_INTERRUPTED' || j.state === 'UPLOAD_RESUMING') && (
                          <button
                            type="button"
                            className="btn primary"
                            disabled={busy}
                            onClick={() =>
                              void runJobAction(
                                () => apiClient.uploadJobNow(j.id, false, approvalTokens[j.id]),
                                'Executed upload step.'
                              )
                            }
                          >
                            <Play size={12} /> Upload Now
                          </button>
                        )}
                        {(j.state === 'FAILED' || j.state === 'BLOCKED' || j.state === 'UPLOAD_INTERRUPTED') &&
                          j.retryCount < j.maxRetries && (
                            <button
                              type="button"
                              className="btn"
                              disabled={busy}
                              onClick={() => void runJobAction(() => apiClient.retryUploadJob(j.id), 'Retrying upload job.')}
                            >
                              <RotateCcw size={12} /> Retry
                            </button>
                          )}
                        {j.youtubeVideoId && (
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={() => void runJobAction(() => apiClient.verifyUploadJob(j.id), 'Verified video state via videos.list.')}
                          >
                            Verify
                          </button>
                        )}
                        {j.state !== 'PUBLISHED' && j.state !== 'CANCELLED' && (
                          <>
                            <button
                              type="button"
                              className="btn"
                              disabled={busy}
                              onClick={() => void runJobAction(() => apiClient.pauseUploadJob(j.id), 'Paused upload.')}
                            >
                              <PauseCircle size={12} /> Pause
                            </button>
                            <button
                              type="button"
                              className="btn danger"
                              disabled={busy}
                              onClick={() => void runJobAction(() => apiClient.cancelUploadJob(j.id), 'Cancelled upload.')}
                            >
                              <XCircle size={12} /> Cancel
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {pendingApproveJob && (
          <div className="card" style={{ marginTop: 14, border: '1px solid var(--status-info-border)' }}>
            <h4 className="card-title" style={{ marginBottom: 8 }}>
              Explicit Pre-Upload Confirmation Summary (Revision #{pendingApproveJob.metadataRevision})
            </h4>
            <p className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
              Review the exact metadata below before confirming upload approval. Any subsequent material change invalidates this approval.
            </p>
            <div className="table-wrap" style={{ marginBottom: 10 }}>
              <table>
                <tbody>
                  <tr>
                    <td><strong>Target Channel</strong></td>
                    <td className="mono">
                      {channels.find((c) => c.id === pendingApproveJob.channelId)?.verifiedChannelTitle ??
                        channels.find((c) => c.id === pendingApproveJob.channelId)?.channelName ??
                        pendingApproveJob.channelId}{' '}
                      ({pendingApproveJob.verifiedYoutubeChannelId ?? 'UNVERIFIED'})
                    </td>
                  </tr>
                  <tr>
                    <td><strong>Video Title</strong></td>
                    <td>{pendingApproveJob.metadata.title}</td>
                  </tr>
                  <tr>
                    <td><strong>Description</strong></td>
                    <td className="muted">{pendingApproveJob.metadata.description || '(empty)'}</td>
                  </tr>
                  <tr>
                    <td><strong>Thumbnail Asset</strong></td>
                    <td className="mono">{pendingApproveJob.thumbnailAssetId ?? 'Default YouTube frame'}</td>
                  </tr>
                  <tr>
                    <td><strong>Explicit Visibility</strong></td>
                    <td className="mono">{pendingApproveJob.metadata.privacyStatus}</td>
                  </tr>
                  <tr>
                    <td><strong>Publication Schedule</strong></td>
                    <td className="mono">
                      {pendingApproveJob.metadata.publishAt
                        ? `${pendingApproveJob.metadata.publishAt} (${pendingApproveJob.metadata.timezone})`
                        : 'Immediate after upload verification (no publishAt)'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="row-actions">
              <button
                type="button"
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  void runJobAction(async () => {
                    const res = await apiClient.approveUploadJob(
                      pendingApproveJob.id,
                      pendingApproveJob.metadataRevision
                    );
                    if (res.approvalToken) {
                      setApprovalTokens((prev) => ({ ...prev, [pendingApproveJob.id]: res.approvalToken! }));
                    }
                    setPendingApproveJob(null);
                    return res;
                  }, 'Confirmed exact upload summary and approved job.')
                }
              >
                <CheckCircle2 size={14} /> Confirm Exact Summary & Approve Upload
              </button>
              <button type="button" className="btn" onClick={() => setPendingApproveJob(null)}>
                Cancel Review
              </button>
            </div>
          </div>
        )}
      </div>

      {selectedJob && (
        <div className="card" style={{ marginBottom: 14 }}>
          <h3 className="card-title" style={{ marginBottom: 10 }}>
            Preview, Publication Schedule & 10-Point Preconditions ({selectedJob.id.slice(0, 8)}…)
          </h3>

          {(videoPreviewUrl || thumbPreviewUrl) && (
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 12 }}>
              {videoPreviewUrl && (
                <video controls src={videoPreviewUrl} style={{ maxWidth: 420, maxHeight: 260, borderRadius: 6 }} />
              )}
              {thumbPreviewUrl && (
                <img src={thumbPreviewUrl} alt="Thumbnail preview" style={{ maxWidth: 220, maxHeight: 160, borderRadius: 6 }} />
              )}
            </div>
          )}

          <div className="form-grid" style={{ marginBottom: 12 }}>
            <div className="field">
              <label>Schedule Date (YYYY-MM-DD)</label>
              <input type="date" value={schedDate} onChange={(e) => setSchedDate(e.target.value)} />
            </div>
            <div className="field">
              <label>Schedule Time (HH:mm)</label>
              <input type="time" value={schedTime} onChange={(e) => setSchedTime(e.target.value)} />
            </div>
            <div className="field">
              <label>IANA Timezone</label>
              <input value={schedTimezone} onChange={(e) => setSchedTimezone(e.target.value)} placeholder="Asia/Kolkata" />
            </div>
            <div className="field" style={{ alignSelf: 'end' }}>
              <button
                type="button"
                className="btn primary"
                disabled={busy || !schedDate || !schedTime}
                onClick={() =>
                  void runJobAction(
                    () =>
                      apiClient.scheduleUploadPublication(selectedJob.id, {
                        scheduledDate: schedDate,
                        scheduledTime: schedTime,
                        timezone: schedTimezone
                      }),
                    'Scheduled publication time (privacy enforced as private until publishAt).'
                  )
                }
              >
                <Calendar size={14} /> Schedule Publication
              </button>
            </div>
          </div>

          {selectedPreconditions && (
            <div className="table-wrap" style={{ marginBottom: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>Precondition</th>
                    <th>Status</th>
                    <th>Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedPreconditions.checks.map((c) => (
                    <tr key={c.code}>
                      <td className="mono">{c.code}</td>
                      <td>
                        <span className={`badge ${c.passed ? 'ok' : 'err'}`}>{c.passed ? 'PASS' : 'BLOCKED'}</span>
                      </td>
                      <td className="muted">{c.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {selectedAttempts.length > 0 && (
            <p className="muted mono" style={{ fontSize: 11 }}>
              Upload Attempts: {selectedAttempts.length} • Latest status: {selectedAttempts[0]!.status} ({selectedAttempts[0]!.bytesTransferred}/{selectedAttempts[0]!.totalBytes} B) • Audit Events: {selectedEvents.length}
            </p>
          )}
        </div>
      )}

      <div className="card" style={{ marginBottom: 14 }}>
        <h3 className="card-title" style={{ marginBottom: 10 }}>Publication Calendar ({schedules.length})</h3>
        {schedules.length === 0 ? (
          <p className="muted">No scheduled publications configured yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Local Date & Time</th>
                  <th>Timezone</th>
                  <th>UTC Target</th>
                  <th>State</th>
                  <th>YouTube Video ID</th>
                </tr>
              </thead>
              <tbody>
                {schedules.map((s) => (
                  <tr key={s.id}>
                    <td className="mono">{s.scheduledDate} {s.scheduledTime}</td>
                    <td className="mono">{s.timezone}</td>
                    <td className="mono">{s.scheduledUtcAt}</td>
                    <td><span className="badge accent">{s.publicationState}</span></td>
                    <td className="mono">{s.youtubeVideoId ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {autopilotPolicy && selectedChannelId && (
        <form className="card" onSubmit={(e) => void handleSaveAutopilot(e)}>
          <div className="card-header">
            <div>
              <h3 className="card-title">Autopilot Permission Boundaries (Disabled by Default)</h3>
              {autopilotUsage && (
                <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
                  Current Usage: {autopilotUsage.dailyCount}/{autopilotPolicy.maxVideosPerDay} today • {autopilotUsage.weeklyCount}/{autopilotPolicy.maxVideosPerWeek} last 7 days
                </p>
              )}
            </div>
            <button
              type="button"
              className="btn danger"
              disabled={busy}
              onClick={() =>
                void runJobAction(
                  () => apiClient.pauseAutopilotEmergency(selectedChannelId, 'Emergency Pause Autopilot clicked'),
                  'Autopilot disabled and channel automation paused.'
                )
              }
            >
              <PauseCircle size={14} /> Pause Autopilot
            </button>
          </div>

          <div className="form-grid" style={{ marginTop: 10 }}>
            <div className="field">
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={autopilotPolicy.enabled}
                  onChange={(e) => setAutopilotPolicy({ ...autopilotPolicy, enabled: e.target.checked })}
                />
                Enable Autopilot Policy (Requires verified channel + youtube.upload scope)
              </label>
            </div>
            <div className="field">
              <label>Max Videos/Day & Max Videos/Week</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={autopilotPolicy.maxVideosPerDay}
                  onChange={(e) =>
                    setAutopilotPolicy({ ...autopilotPolicy, maxVideosPerDay: Number(e.target.value) || 1 })
                  }
                />
                <input
                  type="number"
                  min={1}
                  max={21}
                  value={autopilotPolicy.maxVideosPerWeek}
                  onChange={(e) =>
                    setAutopilotPolicy({ ...autopilotPolicy, maxVideosPerWeek: Number(e.target.value) || 1 })
                  }
                />
              </div>
            </div>
            <div className="field">
              <label>Allowed Topics (comma separated)</label>
              <input value={allowedTopicsCsv} onChange={(e) => setAllowedTopicsCsv(e.target.value)} placeholder="space, physics, cosmos" />
            </div>
            <div className="field">
              <label>Failure Behavior</label>
              <select
                value={autopilotPolicy.failureBehavior}
                onChange={(e) =>
                  setAutopilotPolicy({
                    ...autopilotPolicy,
                    failureBehavior: e.target.value as AutopilotPolicy['failureBehavior']
                  })
                }
              >
                <option value="pause_autopilot">Pause Autopilot immediately on failure</option>
                <option value="block_and_notify">Block job and notify owner</option>
                <option value="retry_then_pause">Retry then pause Autopilot</option>
              </select>
            </div>
          </div>

          <button type="submit" className="btn primary" disabled={busy} style={{ marginTop: 12 }}>
            Save Autopilot Boundaries
          </button>
        </form>
      )}
    </div>
  );
}
