import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  ExternalLink,
  Lightbulb,
  RefreshCw,
  TrendingUp,
  XCircle
} from 'lucide-react';
import type { AnalyticsDashboardSummary, ChannelRecord, RetentionPoint } from '@autotube/shared';
import { apiClient, openExternalOAuthUrl } from '../apiClient';

interface AnalyticsViewProps {
  channels: ChannelRecord[];
  onRefreshDashboard: () => Promise<void>;
}

type AnalyticsTab = 'overview' | 'videos' | 'performance' | 'trends';

const ANALYTICS_SCOPE = 'https://www.googleapis.com/auth/yt-analytics.readonly';

function fmtMetric(val: number | null | undefined, suffix = ''): string {
  if (val === null || val === undefined) return 'Unavailable (API)';
  return `${val.toLocaleString()}${suffix}`;
}

function fmtCtr(val: number | null | undefined): string {
  if (val === null || val === undefined) return 'Unavailable (API)';
  return `${(val * 100).toFixed(2)}%`;
}

export function AnalyticsView({ channels, onRefreshDashboard }: AnalyticsViewProps) {
  const [selectedChannelId, setSelectedChannelId] = useState<string>(channels[0]?.id ?? '');
  const [tab, setTab] = useState<AnalyticsTab>('overview');
  const [summary, setSummary] = useState<AnalyticsDashboardSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [startDate, setStartDate] = useState(() => {
    const d = new Date(Date.now() - 28 * 24 * 3600_000);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [incremental, setIncremental] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retentionModal, setRetentionModal] = useState<{
    videoId: string;
    title: string;
    points: RetentionPoint[];
    avg: number | null;
  } | null>(null);

  useEffect(() => {
    if (!selectedChannelId && channels[0]?.id) {
      setSelectedChannelId(channels[0].id);
    }
  }, [channels, selectedChannelId]);

  const loadOverview = useCallback(async (chId: string) => {
    if (!chId) {
      setSummary(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.getAnalyticsOverview(chId);
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load analytics overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview(selectedChannelId);
  }, [selectedChannelId, loadOverview]);

  const selectedChannel = channels.find((c) => c.id === selectedChannelId) ?? null;

  async function handleGrantAnalyticsScope() {
    if (!selectedChannel) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.startYoutubeOAuth(
        selectedChannel.id,
        true,
        selectedChannel.grantedScopes.includes('https://www.googleapis.com/auth/youtube.upload'),
        true
      );
      await openExternalOAuthUrl(res.authorizationUrl);
      setNotice(
        `Opened Google OAuth with ${ANALYTICS_SCOPE} requested. Complete consent in your browser, then return and refresh.`
      );
      await onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start analytics OAuth flow');
    }
  }

  async function handleSync() {
    if (!selectedChannelId) return;
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.syncChannelAnalytics(selectedChannelId, {
        startDate,
        endDate,
        incremental
      });
      setSummary(res.summary);
      setNotice(
        res.deduplicated
          ? `Sync deduplicated (already completed for ${res.syncJob.startDate} to ${res.syncJob.endDate}).`
          : `Analytics sync ${res.syncJob.state}: ${res.syncJob.rowsSynced} row(s), ${res.syncJob.quotaUnitsUsed} quota units.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analytics sync blocked or failed');
      await loadOverview(selectedChannelId);
    } finally {
      setSyncing(false);
    }
  }

  async function handleGenerateInsights() {
    if (!selectedChannelId) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.generateAnalyticsInsights(selectedChannelId);
      setNotice(`Generated ${res.insights.length} deterministic rule-based insight(s). Not AI reasoning.`);
      await loadOverview(selectedChannelId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate insights');
    }
  }

  async function handleConfirmInsight(insightId: string) {
    if (!selectedChannelId) return;
    setError(null);
    try {
      await apiClient.confirmAnalyticsInsight(selectedChannelId, insightId, true);
      setNotice('Insight confirmed and saved to Channel Brain memory (source: verified_analytics_confirmed).');
      await loadOverview(selectedChannelId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm insight');
    }
  }

  async function handleDismissInsight(insightId: string) {
    if (!selectedChannelId) return;
    setError(null);
    try {
      await apiClient.dismissAnalyticsInsight(selectedChannelId, insightId);
      await loadOverview(selectedChannelId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to dismiss insight');
    }
  }

  async function handleLoadRetention(videoId: string) {
    if (!selectedChannelId) return;
    setError(null);
    try {
      const data = await apiClient.getVideoRetention(selectedChannelId, videoId);
      setRetentionModal({
        videoId: data.youtubeVideoId,
        title: data.title,
        points: data.retentionCurve,
        avg: data.audienceWatchRatioAvg
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load retention curve');
    }
  }

  return (
    <div>
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Analytics Intelligence Engine (YouTube Analytics API v2)</h3>
            <div className="muted" style={{ fontSize: 12 }}>
              Official authorized API data only — unavailable metrics remain <code className="mono">null</code> (never faked as 0). No YouTube Studio scraping.
            </div>
          </div>
          <div className="row-actions">
            <select
              value={selectedChannelId}
              onChange={(e) => setSelectedChannelId(e.target.value)}
              style={{
                background: 'var(--bg-root)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 7,
                color: 'var(--text-primary)',
                padding: '7px 10px'
              }}
            >
              {channels.length === 0 && <option value="">No channels configured</option>}
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.channelName} ({ch.connectionStatus})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              disabled={!selectedChannelId || loading}
              onClick={() => void loadOverview(selectedChannelId)}
            >
              <RefreshCw size={13} /> Refresh
            </button>
          </div>
        </div>

        {notice && <div className="alert info">{notice}</div>}
        {error && <div className="alert err">{error}</div>}

        {summary && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 14 }}>
            <span className={`badge ${summary.hasAnalyticsScope ? 'ok' : 'warn'}`}>
              {summary.hasAnalyticsScope ? 'yt-analytics.readonly GRANTED' : 'REQUIRES_AUTHORIZATION (yt-analytics.readonly)'}
            </span>
            <span className={`badge ${summary.dataFreshness === 'fresh' ? 'ok' : summary.dataFreshness === 'mock_fixture' ? 'accent' : 'warn'}`}>
              Freshness: {summary.dataFreshness}
            </span>
            <span className="badge mono">
              Last Sync: {summary.lastSuccessfulSyncAt ? new Date(summary.lastSuccessfulSyncAt).toLocaleString() : 'Never'}
            </span>
            {!summary.hasAnalyticsScope && selectedChannel && (
              <button type="button" className="btn primary" onClick={() => void handleGrantAnalyticsScope()}>
                <ExternalLink size={13} /> Grant Analytics Scope
              </button>
            )}
          </div>
        )}

        <div className="form-grid" style={{ marginBottom: 12 }}>
          <div className="field">
            <label>Start Date (YYYY-MM-DD)</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="field">
            <label>End Date (YYYY-MM-DD)</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          <div className="field" style={{ justifyContent: 'flex-end' }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={incremental}
                onChange={(e) => setIncremental(e.target.checked)}
              />
              Incremental sync
            </label>
          </div>
          <div className="field" style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn primary"
              disabled={!selectedChannelId || syncing}
              onClick={() => void handleSync()}
            >
              <Activity size={13} /> {syncing ? 'Syncing...' : 'Sync Now'}
            </button>
          </div>
        </div>

        <div className="row-actions" style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
          {([
            ['overview', 'Channel Overview', BarChart3],
            ['videos', 'Video Analytics', Activity],
            ['performance', 'Content Performance & Insights', Lightbulb],
            ['trends', 'Trends & Sync History', TrendingUp]
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              className={`btn ${tab === id ? 'primary' : ''}`}
              onClick={() => setTab(id)}
            >
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>
      </div>

      {summary && tab === 'overview' && (
        <>
          <div className="alert info">{summary.unavailableMetricsNote}</div>
          <div className="grid-metrics">
            <div className="card">
              <div className="metric-label">Views</div>
              <div className="metric-value">{fmtMetric(summary.latestSnapshot?.views)}</div>
              <div className="metric-sub">
                {summary.latestSnapshot ? `${summary.latestSnapshot.periodStart} → ${summary.latestSnapshot.periodEnd}` : 'No snapshot yet'}
              </div>
            </div>
            <div className="card">
              <div className="metric-label">Watch Time (Minutes)</div>
              <div className="metric-value">{fmtMetric(summary.latestSnapshot?.estimatedMinutesWatched)}</div>
              <div className="metric-sub">
                Avg duration: {fmtMetric(summary.latestSnapshot?.averageViewDurationSec, 's')}
              </div>
            </div>
            <div className="card">
              <div className="metric-label">Subscribers Change</div>
              <div className="metric-value">
                {summary.latestSnapshot?.subscribersGained !== null && summary.latestSnapshot?.subscribersGained !== undefined
                  ? `+${summary.latestSnapshot.subscribersGained} / -${summary.latestSnapshot.subscribersLost ?? 0}`
                  : 'Unavailable (API)'}
              </div>
              <div className="metric-sub">
                Likes: {fmtMetric(summary.latestSnapshot?.likes)} • Comments: {fmtMetric(summary.latestSnapshot?.comments)}
              </div>
            </div>
            <div className="card">
              <div className="metric-label">Impressions & CTR</div>
              <div className="metric-value" style={{ fontSize: 18 }}>
                {fmtMetric(summary.latestSnapshot?.impressions)}
              </div>
              <div className="metric-sub">
                CTR: {fmtCtr(summary.latestSnapshot?.impressionCtr)} (Reporting API bulk job required)
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Channel Snapshots</h3>
            </div>
            {summary.snapshots.length === 0 ? (
              <p className="muted">No analytics snapshots stored yet. Authorize <code className="mono">yt-analytics.readonly</code> and run Sync Now.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Period</th>
                      <th>Views</th>
                      <th>Minutes</th>
                      <th>Avg Dur (s)</th>
                      <th>Subs (+/-)</th>
                      <th>Impressions</th>
                      <th>CTR</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.snapshots.map((s) => (
                      <tr key={s.id}>
                        <td className="mono">{s.periodStart} → {s.periodEnd}</td>
                        <td className="mono">{fmtMetric(s.views)}</td>
                        <td className="mono">{fmtMetric(s.estimatedMinutesWatched)}</td>
                        <td className="mono">{fmtMetric(s.averageViewDurationSec)}</td>
                        <td className="mono">
                          {s.subscribersGained !== null ? `+${s.subscribersGained}/-${s.subscribersLost ?? 0}` : 'Unavailable'}
                        </td>
                        <td className="mono">{fmtMetric(s.impressions)}</td>
                        <td className="mono">{fmtCtr(s.impressionCtr)}</td>
                        <td><span className="badge mono">{s.verificationStatus}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {summary && tab === 'videos' && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Video Analytics Comparison ({summary.videos.length})</h3>
          </div>
          {summary.videos.length === 0 ? (
            <p className="muted">No per-video analytics records synced yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Video</th>
                    <th>Views</th>
                    <th>Watch (min)</th>
                    <th>Avg Dur (s)</th>
                    <th>Retention Avg</th>
                    <th>Likes / Comments / Shares</th>
                    <th>Impressions / CTR</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.videos.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{v.title}</div>
                        <div className="mono muted" style={{ fontSize: 11 }}>{v.youtubeVideoId}</div>
                      </td>
                      <td className="mono">{fmtMetric(v.views)}</td>
                      <td className="mono">{fmtMetric(v.estimatedMinutesWatched)}</td>
                      <td className="mono">{fmtMetric(v.averageViewDurationSec)}</td>
                      <td className="mono">
                        {v.audienceWatchRatioAvg !== null ? `${(v.audienceWatchRatioAvg * 100).toFixed(1)}%` : 'Unavailable'}
                      </td>
                      <td className="mono">
                        {fmtMetric(v.likes)} / {fmtMetric(v.comments)} / {fmtMetric(v.shares)}
                      </td>
                      <td className="mono">
                        {fmtMetric(v.impressions)} / {fmtCtr(v.impressionCtr)}
                      </td>
                      <td><span className="badge mono">{v.verificationStatus}</span></td>
                      <td>
                        <button type="button" className="btn" onClick={() => void handleLoadRetention(v.youtubeVideoId)}>
                          Retention
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {retentionModal && (
            <div className="card" style={{ marginTop: 14, background: 'var(--bg-root)' }}>
              <div className="card-header">
                <h4 className="card-title">Audience Retention Curve — {retentionModal.title}</h4>
                <button type="button" className="btn" onClick={() => setRetentionModal(null)}>Close</button>
              </div>
              {retentionModal.points.length === 0 ? (
                <p className="muted">No elapsedVideoTimeRatio retention curve points returned for this video.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="mono muted">
                    Average watch ratio: {retentionModal.avg !== null ? `${(retentionModal.avg * 100).toFixed(1)}%` : 'Unavailable'}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 110, padding: '8px 4px', border: '1px solid var(--border-subtle)', borderRadius: 8 }}>
                    {retentionModal.points.map((pt, idx) => {
                      const pct = Math.max(2, Math.min(100, Math.round((pt.audienceWatchRatio ?? 0) * 100)));
                      return (
                        <div
                          key={idx}
                          title={`${Math.round(pt.elapsedVideoTimeRatio * 100)}% elapsed → ${((pt.audienceWatchRatio ?? 0) * 100).toFixed(1)}% retained`}
                          style={{
                            flex: 1,
                            height: `${pct}%`,
                            background: 'linear-gradient(180deg, #3b82f6, #8b5cf6)',
                            borderRadius: '3px 3px 0 0'
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {summary && tab === 'performance' && (
        <>
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Deterministic Content Insights (Rule-Based — Not AI Reasoning)</h3>
                <div className="muted" style={{ fontSize: 12 }}>
                  Requires minimum sample thresholds (≥ 3 videos) before proposing strategy suggestions. Correlation ≠ causation.
                </div>
              </div>
              <button
                type="button"
                className="btn primary"
                disabled={!selectedChannelId}
                onClick={() => void handleGenerateInsights()}
              >
                <Lightbulb size={13} /> Generate Deterministic Insights
              </button>
            </div>

            {summary.insights.length === 0 ? (
              <p className="muted">No insights generated yet.</p>
            ) : (
              <div style={{ display: 'grid', gap: 12 }}>
                {summary.insights.map((ins) => (
                  <div key={ins.id} className="card" style={{ background: 'var(--bg-root)', marginTop: 0 }}>
                    <div className="card-header">
                      <div>
                        <strong>{ins.title}</strong>
                        <div className="row-actions" style={{ marginTop: 6 }}>
                          <span className="badge accent">
                            {ins.isDeterministic ? 'DETERMINISTIC RULE-BASED' : 'AI'}
                          </span>
                          <span className="badge mono">sample: {ins.sampleSize}</span>
                          <span className="badge mono">confidence: {ins.confidenceLabel}</span>
                          <span className={`badge ${ins.status === 'confirmed' ? 'ok' : ins.status === 'dismissed' ? 'err' : 'warn'}`}>
                            {ins.status}
                          </span>
                        </div>
                      </div>
                      {ins.status === 'proposed' && (
                        <div className="row-actions">
                          <button type="button" className="btn primary" onClick={() => void handleConfirmInsight(ins.id)}>
                            <CheckCircle2 size={13} /> Confirm to Channel Brain
                          </button>
                          <button type="button" className="btn danger" onClick={() => void handleDismissInsight(ins.id)}>
                            <XCircle size={13} /> Dismiss
                          </button>
                        </div>
                      )}
                    </div>
                    <p style={{ margin: '6px 0' }}>{ins.summary}</p>
                    {ins.suggestedTopic && (
                      <div className="mono muted" style={{ fontSize: 12 }}>Suggested topic: {ins.suggestedTopic}</div>
                    )}
                    <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>{ins.correlationWarning}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Topic, Format & Language Breakdowns</h3>
            </div>
            <div className="form-grid">
              <div>
                <h4 className="metric-label">Topics</h4>
                {summary.contentBreakdown.topTopics.length === 0 ? (
                  <p className="muted">No tagged video topics yet.</p>
                ) : (
                  <table>
                    <thead><tr><th>Topic</th><th>Videos</th><th>Avg Views</th></tr></thead>
                    <tbody>
                      {summary.contentBreakdown.topTopics.map((t) => (
                        <tr key={t.topic}><td>{t.topic}</td><td className="mono">{t.videos}</td><td className="mono">{fmtMetric(t.avgViews)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              <div>
                <h4 className="metric-label">Formats</h4>
                {summary.contentBreakdown.byFormat.length === 0 ? (
                  <p className="muted">No format metadata yet.</p>
                ) : (
                  <table>
                    <thead><tr><th>Format</th><th>Videos</th><th>Avg Views</th></tr></thead>
                    <tbody>
                      {summary.contentBreakdown.byFormat.map((f) => (
                        <tr key={f.format}><td>{f.format}</td><td className="mono">{f.videos}</td><td className="mono">{fmtMetric(f.avgViews)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              <div>
                <h4 className="metric-label">Languages</h4>
                {summary.contentBreakdown.byLanguage.length === 0 ? (
                  <p className="muted">No language metadata yet.</p>
                ) : (
                  <table>
                    <thead><tr><th>Language</th><th>Videos</th><th>Avg Views</th></tr></thead>
                    <tbody>
                      {summary.contentBreakdown.byLanguage.map((l) => (
                        <tr key={l.language}><td>{l.language}</td><td className="mono">{l.videos}</td><td className="mono">{fmtMetric(l.avgViews)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {summary && tab === 'trends' && (
        <>
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Analytics Sync History ({summary.syncJobs.length})</h3>
            </div>
            {summary.syncJobs.length === 0 ? (
              <p className="muted">No sync jobs recorded yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Mode</th>
                      <th>Period</th>
                      <th>State</th>
                      <th>Rows</th>
                      <th>Quota</th>
                      <th>Error</th>
                      <th>Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.syncJobs.map((j) => (
                      <tr key={j.id}>
                        <td className="mono">{j.syncMode}</td>
                        <td className="mono">{j.startDate} → {j.endDate}</td>
                        <td><span className={`badge ${j.state === 'COMPLETED' ? 'ok' : j.state === 'BLOCKED' ? 'warn' : 'err'}`}>{j.state}</span></td>
                        <td className="mono">{j.rowsSynced}</td>
                        <td className="mono">{j.quotaUnitsUsed}</td>
                        <td className="muted">{j.errorMessage ?? '—'}</td>
                        <td className="mono">{new Date(j.createdAt).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Historical Metric Samples ({summary.dailyHistory.length})</h3>
            </div>
            {summary.dailyHistory.length === 0 ? (
              <p className="muted">No historical samples recorded yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Period</th>
                      <th>Video</th>
                      <th>Metric</th>
                      <th>Value</th>
                      <th>Source API</th>
                      <th>Freshness</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.dailyHistory.slice(0, 60).map((h) => (
                      <tr key={h.id}>
                        <td className="mono">{h.reportingPeriodStart}</td>
                        <td className="mono">{h.youtubeVideoId ?? 'CHANNEL'}</td>
                        <td className="mono">{h.metricName}</td>
                        <td className="mono">{fmtMetric(h.metricValue)}</td>
                        <td className="mono">{h.sourceApi}</td>
                        <td className="mono">{h.dataFreshness}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
