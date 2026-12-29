import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Link2Off,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2
} from 'lucide-react';
import type { ChannelConfigInput, ChannelRecord, ConnectionStatus, VideoFormat } from '@autotube/shared';
import { apiClient, openExternalOAuthUrl, type YoutubeOAuthConfigStatus } from '../apiClient';

interface ChannelsViewProps {
  channels: ChannelRecord[];
  onRefresh: () => Promise<void>;
}

const DEFAULT_FORM: ChannelConfigInput = {
  channelName: '',
  channelUrl: '',
  niche: 'Science and Physics',
  mainTopics: ['Astrophysics', 'Modern Physics'],
  subtopics: ['Quantum Mechanics', 'Cosmology'],
  targetAudience: 'Students',
  audienceLevel: 'students',
  language: 'Hindi',
  secondaryLanguages: ['English'],
  videoFormats: ['16:9'],
  preferredDurationSec: 480,
  narrationStyle: 'Engaging explanatory documentary',
  storytellingStructure: 'Hook -> Curiosity Gap -> Core Concept -> Real Example -> Takeaways',
  voicePreference: 'Natural Hindi narration',
  visualStyle: 'Cinematic scientific illustrations',
  branding: {
    tagline: '',
    colorPalette: 'Dark slate with blue & violet accents',
    watermarkText: ''
  },
  publishingFrequency: '3 videos per week',
  preferredTimes: ['18:00 IST'],
  contentRestrictions: ['No unverified claims', 'No copyrighted video clips'],
  topicsToAvoid: [],
  publishingMode: 'approval',
  profileSource: 'manual_profile'
};

function profileSourceLabel(source: ChannelRecord['profileSource']): string {
  switch (source) {
    case 'verified_youtube':
      return 'Verified Live YouTube Channel';
    case 'dev_fixture':
      return 'Development Fixture';
    case 'manual_profile':
    default:
      return 'Manually Configured Profile';
  }
}

function parseCsv(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function statusBadgeClass(status: ConnectionStatus): string {
  switch (status) {
    case 'CONNECTED':
      return 'ok';
    case 'AUTHORIZATION_PENDING':
    case 'TOKEN_REFRESH_REQUIRED':
      return 'accent';
    case 'REAUTHORIZATION_REQUIRED':
    case 'PERMISSION_DENIED':
    case 'PROVIDER_UNAVAILABLE':
    case 'ERROR':
      return 'err';
    case 'DISCONNECTED':
    default:
      return 'warn';
  }
}

export function ChannelsView({ channels, onRefresh }: ChannelsViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(channels.length === 0);
  const [form, setForm] = useState<ChannelConfigInput>(DEFAULT_FORM);
  const [subtopicsText, setSubtopicsText] = useState(DEFAULT_FORM.subtopics.join(', '));
  const [restrictionsText, setRestrictionsText] = useState(DEFAULT_FORM.contentRestrictions.join(', '));
  const [avoidText, setAvoidText] = useState('');
  const [saving, setSaving] = useState(false);
  const [oauthBusyId, setOauthBusyId] = useState<string | null>(null);
  const [oauthStatus, setOauthStatus] = useState<YoutubeOAuthConfigStatus | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOAuthConfigStatus = useCallback(async () => {
    try {
      const cfg = await apiClient.getYoutubeOAuthConfigStatus();
      setOauthStatus(cfg);
    } catch {
      setOauthStatus(null);
    }
  }, []);

  useEffect(() => {
    void loadOAuthConfigStatus();
  }, [loadOAuthConfigStatus]);

  const hasPendingAuth = channels.some((c) => c.connectionStatus === 'AUTHORIZATION_PENDING');

  useEffect(() => {
    if (!hasPendingAuth) return;
    const timer = setInterval(() => {
      void onRefresh();
      void loadOAuthConfigStatus();
    }, 4000);
    return () => clearInterval(timer);
  }, [hasPendingAuth, onRefresh, loadOAuthConfigStatus]);

  function startNew() {
    setEditingId(null);
    setForm(DEFAULT_FORM);
    setSubtopicsText(DEFAULT_FORM.subtopics.join(', '));
    setRestrictionsText(DEFAULT_FORM.contentRestrictions.join(', '));
    setAvoidText('');
    setError(null);
    setShowForm(true);
  }

  function startEdit(ch: ChannelRecord) {
    setEditingId(ch.id);
    setForm({
      channelName: ch.channelName,
      channelUrl: ch.channelUrl ?? '',
      niche: ch.niche,
      mainTopics: ch.mainTopics,
      subtopics: ch.subtopics,
      targetAudience: ch.targetAudience,
      audienceLevel: ch.audienceLevel as ChannelConfigInput['audienceLevel'],
      language: ch.language,
      secondaryLanguages: ch.secondaryLanguages,
      videoFormats: ch.videoFormats,
      preferredDurationSec: ch.preferredDurationSec,
      narrationStyle: ch.narrationStyle,
      storytellingStructure: ch.storytellingStructure,
      voicePreference: ch.voicePreference,
      visualStyle: ch.visualStyle,
      branding: ch.branding,
      publishingFrequency: ch.publishingFrequency,
      preferredTimes: ch.preferredTimes,
      contentRestrictions: ch.contentRestrictions,
      topicsToAvoid: ch.topicsToAvoid,
      publishingMode: ch.publishingMode,
      profileSource: ch.profileSource
    });
    setSubtopicsText(ch.subtopics.join(', '));
    setRestrictionsText(ch.contentRestrictions.join(', '));
    setAvoidText(ch.topicsToAvoid.join(', '));
    setError(null);
    setShowForm(true);
  }

  function toggleFormat(fmt: VideoFormat) {
    const exists = form.videoFormats.includes(fmt);
    const next = exists ? form.videoFormats.filter((f) => f !== fmt) : [...form.videoFormats, fmt];
    if (next.length > 0) {
      setForm({ ...form, videoFormats: next });
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload: ChannelConfigInput = {
        ...form,
        subtopics: parseCsv(subtopicsText),
        contentRestrictions: parseCsv(restrictionsText),
        topicsToAvoid: parseCsv(avoidText)
      };
      if (editingId) {
        await apiClient.updateChannel(editingId, payload);
      } else {
        await apiClient.createChannel(payload);
      }
      setShowForm(false);
      setEditingId(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save channel');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    try {
      await apiClient.deleteChannel(id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete channel');
    }
  }

  async function handleConnectYoutube(
    ch: ChannelRecord,
    includeUploadScope = false,
    includeAnalyticsScope = false
  ) {
    setOauthBusyId(ch.id);
    setError(null);
    setNotice(null);
    try {
      const forceConsent =
        includeUploadScope ||
        includeAnalyticsScope ||
        ch.connectionStatus === 'REAUTHORIZATION_REQUIRED' ||
        ch.connectionStatus === 'PERMISSION_DENIED' ||
        ch.refreshTokenStatus !== 'valid';
      const res = await apiClient.startYoutubeOAuth(
        ch.id,
        forceConsent,
        includeUploadScope,
        includeAnalyticsScope
      );
      await openExternalOAuthUrl(res.authorizationUrl);
      const scopeLabel = [
        'read',
        includeUploadScope ? 'upload' : null,
        includeAnalyticsScope ? 'analytics' : null
      ]
        .filter(Boolean)
        .join(' + ');
      setNotice(
        `Opened Google authorization (${scopeLabel} scopes) in your browser for "${ch.channelName}". Complete consent there and click Refresh Status once redirected.`
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start Google OAuth flow');
    } finally {
      setOauthBusyId(null);
    }
  }

  async function handleVerifyYoutube(ch: ChannelRecord) {
    setOauthBusyId(ch.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.verifyYoutubeChannel(ch.id, false);
      setNotice(
        `Verified channel "${res.channel.verifiedChannelTitle ?? res.channel.channelName}" (${res.channel.channelId})${
          res.refreshedToken ? ' after refreshing access token.' : '.'
        }`
      );
      await onRefresh();
      await loadOAuthConfigStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Channel verification failed');
      await onRefresh();
    } finally {
      setOauthBusyId(null);
    }
  }

  async function handleDisconnectYoutube(ch: ChannelRecord) {
    setOauthBusyId(ch.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.disconnectYoutubeChannel(ch.id);
      setNotice(
        `Disconnected "${ch.channelName}". Local encrypted tokens cleared and automation paused (Google remote revocation: ${
          res.remoteRevoked ? 'confirmed' : 'local-only fallback'
        }).`
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Disconnect failed');
    } finally {
      setOauthBusyId(null);
    }
  }

  return (
    <div>
      {oauthStatus && !oauthStatus.configured && (
        <div className="alert err" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <AlertCircle size={16} />
          <span>
            <strong>Google OAuth Status — REQUIRES AUTHORIZATION / SERVER CONFIG:</strong> Set{' '}
            <code className="mono">GOOGLE_CLIENT_ID</code>, <code className="mono">GOOGLE_CLIENT_SECRET</code>, and{' '}
            <code className="mono">GOOGLE_REDIRECT_URI</code> on the Cloud API server to connect a live YouTube account.
          </span>
        </div>
      )}

      {oauthStatus?.configured && oauthStatus.testingMode && (
        <div className="alert info" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <AlertCircle size={16} />
          <span>
            <strong>Google OAuth Testing Mode Active:</strong> Refresh tokens issued in Testing mode expire after 7 days; only listed test users can authorize. AutoTube AI handles reauthorization gracefully when tokens expire.
          </span>
        </div>
      )}

      {notice && (
        <div className="alert info" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <CheckCircle2 size={16} />
          <span>{notice}</span>
        </div>
      )}

      {error && <div className="alert err">{error}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Connected YouTube Channels ({channels.length})</h3>
            {oauthStatus && (
              <div className="muted mono" style={{ fontSize: 11, marginTop: 4 }}>
                Required Scope: {oauthStatus.requiredScopes.join(', ')} • YouTube API Daily Quota:{' '}
                {oauthStatus.quota.dailyUnitsUsed} / {oauthStatus.quota.dailyUnitsLimit} units
              </div>
            )}
          </div>
          <div className="row-actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                void onRefresh();
                void loadOAuthConfigStatus();
              }}
            >
              <RefreshCw size={14} /> Refresh Status
            </button>
            <button type="button" className="btn primary" onClick={startNew}>
              <Plus size={14} /> Add Channel Profile
            </button>
          </div>
        </div>

        {channels.length === 0 ? (
          <p className="muted">No channel profiles configured yet. Create your first channel personality below.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Profile & Strategy</th>
                  <th>Authoritative YouTube Identity</th>
                  <th>Connection & Token Health</th>
                  <th>Mode</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {channels.map((ch) => {
                  const isConnected = ch.connectionStatus === 'CONNECTED';
                  const hasTokens =
                    isConnected ||
                    ch.connectionStatus === 'TOKEN_REFRESH_REQUIRED' ||
                    ch.connectionStatus === 'PROVIDER_UNAVAILABLE';
                  const isBusy = oauthBusyId === ch.id;

                  return (
                    <tr key={ch.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{ch.channelName}</div>
                        <div className="muted" style={{ fontSize: 12 }}>
                          {ch.niche} • {ch.language} • {ch.videoFormats.join(', ')}
                        </div>
                        <div style={{ marginTop: 4 }}>
                          <span
                            className={`badge ${
                              ch.profileSource === 'verified_youtube'
                                ? 'ok'
                                : ch.profileSource === 'dev_fixture'
                                ? 'warn'
                                : 'accent'
                            }`}
                          >
                            {profileSourceLabel(ch.profileSource)}
                          </span>
                        </div>
                      </td>
                      <td>
                        {ch.channelId ? (
                          <div>
                            <div style={{ fontWeight: 600 }}>{ch.verifiedChannelTitle ?? ch.channelName}</div>
                            <div className="mono muted" style={{ fontSize: 11 }}>
                              ID: {ch.channelId}
                              {ch.verifiedChannelHandle ? ` (${ch.verifiedChannelHandle})` : ''}
                            </div>
                          </div>
                        ) : (
                          <span className="muted">Not verified via YouTube API</span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div>
                            <span className={`badge ${statusBadgeClass(ch.connectionStatus)}`}>
                              {ch.connectionStatus}
                            </span>{' '}
                            <span className="badge mono">refresh:{ch.refreshTokenStatus}</span>
                          </div>
                          {ch.grantedScopes.length > 0 && (
                            <div className="mono muted" style={{ fontSize: 11 }}>
                              Scopes: {ch.grantedScopes.join(', ')}
                            </div>
                          )}
                          {ch.lastVerifiedAt && (
                            <div className="mono muted" style={{ fontSize: 11 }}>
                              Verified: {new Date(ch.lastVerifiedAt).toLocaleString()}
                            </div>
                          )}
                          {ch.oauthErrorMessage && (
                            <div style={{ color: 'var(--status-err)', fontSize: 11 }}>{ch.oauthErrorMessage}</div>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className="badge accent">{ch.publishingMode}</span>
                      </td>
                      <td>
                        <div className="row-actions">
                          {!isConnected && (
                            <button
                              type="button"
                              className="btn primary"
                              disabled={isBusy || !oauthStatus?.configured}
                              title={
                                oauthStatus?.configured
                                  ? 'Open Google OAuth authorization in browser'
                                  : 'Configure GOOGLE_CLIENT_ID / SECRET / REDIRECT_URI on server first'
                              }
                              onClick={() => void handleConnectYoutube(ch, false)}
                            >
                              <ExternalLink size={13} />{' '}
                              {ch.connectionStatus === 'REAUTHORIZATION_REQUIRED'
                                ? 'Reauthorize'
                                : 'Connect YouTube'}
                            </button>
                          )}
                          {isConnected &&
                            !ch.grantedScopes.includes('https://www.googleapis.com/auth/youtube.upload') && (
                              <button
                                type="button"
                                className="btn primary"
                                disabled={isBusy || !oauthStatus?.configured}
                                onClick={() => void handleConnectYoutube(ch, true, ch.grantedScopes.includes('https://www.googleapis.com/auth/yt-analytics.readonly'))}
                              >
                                <ExternalLink size={13} /> Grant Upload Scope
                              </button>
                            )}
                          {isConnected &&
                            !ch.grantedScopes.includes('https://www.googleapis.com/auth/yt-analytics.readonly') && (
                              <button
                                type="button"
                                className="btn"
                                disabled={isBusy || !oauthStatus?.configured}
                                onClick={() =>
                                  void handleConnectYoutube(
                                    ch,
                                    ch.grantedScopes.includes('https://www.googleapis.com/auth/youtube.upload'),
                                    true
                                  )
                                }
                              >
                                <ExternalLink size={13} /> Grant Analytics Scope
                              </button>
                            )}
                          {hasTokens && (
                            <button
                              type="button"
                              className="btn"
                              disabled={isBusy}
                              onClick={() => void handleVerifyYoutube(ch)}
                            >
                              <ShieldCheck size={13} /> Verify
                            </button>
                          )}
                          {(hasTokens || ch.channelId) && (
                            <button
                              type="button"
                              className="btn danger"
                              disabled={isBusy}
                              onClick={() => void handleDisconnectYoutube(ch)}
                            >
                              <Link2Off size={13} /> Disconnect
                            </button>
                          )}
                          <button type="button" className="btn" onClick={() => startEdit(ch)}>
                            <Edit3 size={13} /> Edit
                          </button>
                          <button type="button" className="btn danger" onClick={() => void handleDelete(ch.id)}>
                            <Trash2 size={13} /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showForm && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">{editingId ? 'Edit Channel Profile' : 'New Channel Profile'}</h3>
            <button type="button" className="btn" onClick={() => setShowForm(false)}>
              Cancel
            </button>
          </div>
          <form onSubmit={(e) => void handleSave(e)} style={{ display: 'grid', gap: 14 }}>
            <div className="form-grid">
              <div className="field">
                <label>Channel Name</label>
                <input
                  required
                  value={form.channelName}
                  onChange={(e) => setForm({ ...form, channelName: e.target.value })}
                  placeholder="e.g., Vigyan Cosmos Hindi"
                />
              </div>
              <div className="field">
                <label>Channel URL (reference only — OAuth verifies ID)</label>
                <input
                  value={form.channelUrl}
                  onChange={(e) => setForm({ ...form, channelUrl: e.target.value })}
                  placeholder="https://youtube.com/@..."
                />
              </div>
              <div className="field">
                <label>Niche</label>
                <input
                  required
                  value={form.niche}
                  onChange={(e) => setForm({ ...form, niche: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Target Audience</label>
                <input
                  required
                  value={form.targetAudience}
                  onChange={(e) => setForm({ ...form, targetAudience: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Audience Level</label>
                <select
                  value={form.audienceLevel}
                  onChange={(e) =>
                    setForm({ ...form, audienceLevel: e.target.value as ChannelConfigInput['audienceLevel'] })
                  }
                >
                  <option value="beginner">Beginner</option>
                  <option value="students">Students</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                  <option value="general">General</option>
                </select>
              </div>
              <div className="field">
                <label>Primary Language</label>
                <input
                  required
                  value={form.language}
                  onChange={(e) => setForm({ ...form, language: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Preferred Duration (seconds)</label>
                <input
                  type="number"
                  min={30}
                  max={3600}
                  value={form.preferredDurationSec}
                  onChange={(e) =>
                    setForm({ ...form, preferredDurationSec: Number.parseInt(e.target.value || '480', 10) })
                  }
                />
              </div>
              <div className="field">
                <label>Publishing Frequency</label>
                <input
                  value={form.publishingFrequency}
                  onChange={(e) => setForm({ ...form, publishingFrequency: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Narration Style</label>
                <input
                  value={form.narrationStyle}
                  onChange={(e) => setForm({ ...form, narrationStyle: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Voice Preference</label>
                <input
                  value={form.voicePreference}
                  onChange={(e) => setForm({ ...form, voicePreference: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Visual Style</label>
                <input
                  value={form.visualStyle}
                  onChange={(e) => setForm({ ...form, visualStyle: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Publishing Mode</label>
                <select
                  value={form.publishingMode}
                  onChange={(e) =>
                    setForm({ ...form, publishingMode: e.target.value as 'approval' | 'autopilot' })
                  }
                >
                  <option value="approval">Approval Mode (Default)</option>
                  <option value="autopilot">Autopilot Mode (Requires CONNECTED OAuth)</option>
                </select>
              </div>
            </div>

            <div className="form-grid">
              <div className="field">
                <label>Video Formats</label>
                <div className="row-actions" style={{ marginTop: 4 }}>
                  <button
                    type="button"
                    className={`btn ${form.videoFormats.includes('16:9') ? 'primary' : ''}`}
                    onClick={() => toggleFormat('16:9')}
                  >
                    16:9 Landscape
                  </button>
                  <button
                    type="button"
                    className={`btn ${form.videoFormats.includes('9:16') ? 'primary' : ''}`}
                    onClick={() => toggleFormat('9:16')}
                  >
                    9:16 Vertical
                  </button>
                </div>
              </div>
              <div className="field">
                <label>Subtopics (comma-separated)</label>
                <input value={subtopicsText} onChange={(e) => setSubtopicsText(e.target.value)} />
              </div>
              <div className="field">
                <label>Content Restrictions (comma-separated)</label>
                <input value={restrictionsText} onChange={(e) => setRestrictionsText(e.target.value)} />
              </div>
              <div className="field">
                <label>Topics to Avoid (comma-separated)</label>
                <input value={avoidText} onChange={(e) => setAvoidText(e.target.value)} />
              </div>
            </div>

            <div className="row-actions">
              <button type="submit" className="btn primary" disabled={saving}>
                {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Channel Profile'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
