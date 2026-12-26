import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ExternalLink, FileCheck2, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import {
  DATA_DELETION_CONFIRM_PHRASE,
  GOOGLE_PRIVACY_POLICY_URL,
  YOUTUBE_READONLY_SCOPE,
  YOUTUBE_TERMS_OF_SERVICE_URL,
  YOUTUBE_UPLOAD_SCOPE,
  type ChannelRecord,
  type DataDeletionCategory,
  type DataDeletionResult,
  type PrivacyInventorySummary,
  type UserConsentRecord,
  type YoutubePrivacyStatus
} from '@autotube/shared';
import { apiClient } from '../apiClient';

interface PrivacyComplianceViewProps {
  channels: ChannelRecord[];
  onRefreshDashboard: () => Promise<void>;
}

const DELETION_CATEGORY_LABELS: Array<{ id: DataDeletionCategory; label: string; detail: string }> = [
  { id: 'oauth_tokens', label: 'Stored OAuth Tokens & Credentials', detail: 'Revokes tokens remotely where configured & clears AES-256-GCM vault.' },
  { id: 'analytics_data', label: 'YouTube Analytics Metrics', detail: 'Removes locally stored channel/video analytics metrics.' },
  { id: 'channel_memory', label: 'Channel Brain Persistent Memory', detail: 'Removes saved niche/audience/topic memory records.' },
  { id: 'scripts_and_projects', label: 'Scripts, Storyboards, Research & Topic Ideas', detail: 'Removes generated/edited project scripts & research caches.' },
  { id: 'media_and_video_assets', label: 'Media Assets & Render Outputs', detail: 'Deletes audio/visual/subtitle/MP4 files from storage & queue tables.' },
  { id: 'publishing_history', label: 'Upload & Publication History', detail: 'Removes completed/blocked/cancelled upload jobs, attempts & schedules.' },
  { id: 'channel_profile', label: 'Channel Profile(s) (Cascades Channel Data)', detail: 'Deletes selected or all local channel profiles entirely.' }
];

async function openOfficialExternalLink(url: string): Promise<void> {
  if (window.autotubeDesktop?.openExternalPolicyUrl) {
    await window.autotubeDesktop.openExternalPolicyUrl(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function PrivacyComplianceView({ channels, onRefreshDashboard }: PrivacyComplianceViewProps) {
  const [disclosures, setDisclosures] = useState<Awaited<ReturnType<typeof apiClient.getPrivacyDisclosures>> | null>(null);
  const [consent, setConsent] = useState<UserConsentRecord | null>(null);
  const [inventory, setInventory] = useState<PrivacyInventorySummary | null>(null);

  const [selectedChannelId, setSelectedChannelId] = useState<string>('');
  const [youtubeTosAccepted, setYoutubeTosAccepted] = useState(false);
  const [googlePrivacyAccepted, setGooglePrivacyAccepted] = useState(false);
  const [appPrivacyAccepted, setAppPrivacyAccepted] = useState(false);
  const [dataScopeAcknowledged, setDataScopeAcknowledged] = useState(false);
  const [singleOwnerAccepted, setSingleOwnerAccepted] = useState(false);
  const [uploadPermissionGranted, setUploadPermissionGranted] = useState(false);
  const [publishingMode, setPublishingMode] = useState<'approval' | 'autopilot'>('approval');
  const [defaultVisibility, setDefaultVisibility] = useState<YoutubePrivacyStatus>('private');
  const [scheduledAck, setScheduledAck] = useState(true);
  const [retentionDays, setRetentionDays] = useState(90);

  const [selectedDeleteCategories, setSelectedDeleteCategories] = useState<DataDeletionCategory[]>([]);
  const [deleteChannelId, setDeleteChannelId] = useState<string>('');
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [lastDeletionResult, setLastDeletionResult] = useState<DataDeletionResult | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [disc, inv, cons] = await Promise.all([
        apiClient.getPrivacyDisclosures(),
        apiClient.getPrivacyInventory(),
        apiClient.getPrivacyConsent(selectedChannelId || undefined)
      ]);
      setDisclosures(disc);
      setInventory(inv.inventory);
      setConsent(cons.consent);
      if (cons.consent) {
        setYoutubeTosAccepted(cons.consent.youtubeTosAccepted);
        setGooglePrivacyAccepted(cons.consent.googlePrivacyAccepted);
        setAppPrivacyAccepted(cons.consent.appPrivacyAccepted);
        setDataScopeAcknowledged(cons.consent.dataScopeAcknowledged);
        setSingleOwnerAccepted(cons.consent.singleOwnerPersonalAppAcknowledged);
        setUploadPermissionGranted(cons.consent.uploadPermissionGranted);
        setPublishingMode(cons.consent.publishingMode);
        setDefaultVisibility(cons.consent.defaultVisibility);
        setScheduledAck(cons.consent.scheduledPublishingAcknowledged);
        setRetentionDays(cons.consent.retentionDays);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load privacy & compliance data');
    }
  }, [selectedChannelId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeChannel = channels.find((c) => c.id === selectedChannelId) ?? channels[0] ?? null;

  async function handleSaveConsent(e: FormEvent) {
    e.preventDefault();
    if (!youtubeTosAccepted || !googlePrivacyAccepted || !appPrivacyAccepted || !dataScopeAcknowledged || !singleOwnerAccepted) {
      setError('All 5 Terms, Privacy, Data Disclosure, and Single-Owner V1 confirmations must be checked.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const scopes = uploadPermissionGranted
        ? [YOUTUBE_READONLY_SCOPE, YOUTUBE_UPLOAD_SCOPE]
        : [YOUTUBE_READONLY_SCOPE];
      const res = await apiClient.savePrivacyConsent({
        channelId: selectedChannelId || null,
        youtubeTosAccepted: true,
        googlePrivacyAccepted: true,
        appPrivacyAccepted: true,
        dataScopeAcknowledged: true,
        singleOwnerPersonalAppAcknowledged: true,
        requestedScopes: scopes,
        uploadPermissionGranted,
        publishingMode,
        defaultVisibility,
        scheduledPublishingAcknowledged: scheduledAck,
        retentionDays
      });
      setConsent(res.consent);
      setNotice(`Saved persistent consent (${res.consent.policyVersion}) at ${res.consent.consentedAt}.`);
      await loadAll();
      await onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save consent record');
    } finally {
      setBusy(false);
    }
  }

  function toggleCategory(cat: DataDeletionCategory) {
    setSelectedDeleteCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  }

  async function handleDeleteData(e: FormEvent) {
    e.preventDefault();
    if (selectedDeleteCategories.length === 0) {
      setError('Select at least one data category to delete.');
      return;
    }
    if (confirmPhrase !== DATA_DELETION_CONFIRM_PHRASE) {
      setError(`Type "${DATA_DELETION_CONFIRM_PHRASE}" to confirm owner data deletion.`);
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiClient.deleteOwnerData({
        categories: selectedDeleteCategories,
        channelId: deleteChannelId || undefined,
        confirmPhrase,
        reason: deleteReason.trim() || undefined
      });
      setLastDeletionResult(result);
      setConfirmPhrase('');
      setSelectedDeleteCategories([]);
      setNotice('Owner-confirmed data deletion completed cleanly (security audit logs preserved).');
      await loadAll();
      await onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Data deletion failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {error && <div className="alert err" style={{ marginBottom: 12 }}>{error}</div>}
      {notice && <div className="alert info" style={{ marginBottom: 12 }}>{notice}</div>}

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-header">
          <div>
            <h3 className="card-title">YouTube API Terms, Privacy Policy & Disclosures</h3>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
              Policy Version: {disclosures?.policyVersion ?? '—'} • {disclosures?.applicationModel ?? 'Personal single-owner V1 application'}
            </p>
          </div>
          <button type="button" className="btn" onClick={() => void loadAll()}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        <div className="row-actions" style={{ marginTop: 10 }}>
          <button
            type="button"
            className="btn primary"
            onClick={() => void openOfficialExternalLink(YOUTUBE_TERMS_OF_SERVICE_URL)}
          >
            <ExternalLink size={14} /> YouTube Terms of Service ({YOUTUBE_TERMS_OF_SERVICE_URL})
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => void openOfficialExternalLink(GOOGLE_PRIVACY_POLICY_URL)}
          >
            <ExternalLink size={14} /> Google Privacy Policy ({GOOGLE_PRIVACY_POLICY_URL})
          </button>
        </div>

        {disclosures && (
          <div style={{ marginTop: 14, display: 'grid', gap: 10, fontSize: 13 }}>
            <div className="alert info">{disclosures.youtubeApiServicesNotice}</div>
            <div>
              <strong>Data Accessed via YouTube API Services:</strong>
              <ul>
                {disclosures.dataAccessed.map((item) => (
                  <li key={item} className="muted">{item}</li>
                ))}
              </ul>
            </div>
            <div>
              <strong>Requested Google OAuth Scopes (Minimal Least Privilege):</strong>
              <ul>
                {disclosures.requestedOAuthScopes.map((s) => (
                  <li key={s.scope} className="muted">
                    <span className="mono">{s.scope}</span> — {s.purpose}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <strong>Refresh Token & Session Protection:</strong>{' '}
              <span className="muted">{disclosures.tokenProtection}</span>
            </div>
            <div>
              <strong>External Providers Receiving Data:</strong>
              <ul>
                {disclosures.externalProvidersReceivingData.map((p) => (
                  <li key={p} className="muted">{p}</li>
                ))}
              </ul>
            </div>
            <div>
              <strong>Data Retention & External Deletion Limitation:</strong>{' '}
              <span className="muted">{disclosures.dataRetention} {disclosures.externalDeletionLimitation}</span>
            </div>
          </div>
        )}
      </div>

      <form className="card" onSubmit={(e) => void handleSaveConsent(e)} style={{ marginBottom: 14 }}>
        <div className="card-header">
          <div>
            <h3 className="card-title">Persistent Owner Consent & Publishing Review</h3>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
              {consent && !consent.revokedAt
                ? `Active consent recorded on ${consent.consentedAt} (policy ${consent.policyVersion}, ${consent.consentHistory.length} revision(s))`
                : 'Consent not saved or revoked — required before approving uploads or enabling Autopilot.'}
            </p>
          </div>
          <FileCheck2 size={18} />
        </div>

        <div className="form-grid" style={{ marginTop: 12 }}>
          <div className="field">
            <label>Target Channel Scope</label>
            <select value={selectedChannelId} onChange={(e) => setSelectedChannelId(e.target.value)}>
              <option value="">Global Owner Account Default</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.verifiedChannelTitle ?? c.channelName} ({c.channelId ?? 'unverified'})
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Active Channel Review Summary</label>
            <input
              readOnly
              value={
                activeChannel
                  ? `${activeChannel.verifiedChannelTitle ?? activeChannel.channelName} | Scopes: ${activeChannel.grantedScopes.join(', ') || 'none'} | Mode: ${activeChannel.publishingMode}`
                  : 'No channel configured yet'
              }
            />
          </div>
          <div className="field">
            <label>Consented Publishing Mode</label>
            <select value={publishingMode} onChange={(e) => setPublishingMode(e.target.value as 'approval' | 'autopilot')}>
              <option value="approval">Approval Mode (Default — requires explicit per-video confirmation)</option>
              <option value="autopilot">Autopilot Mode (Bounded by explicit policy limits)</option>
            </select>
          </div>
          <div className="field">
            <label>Consented Default Visibility</label>
            <select value={defaultVisibility} onChange={(e) => setDefaultVisibility(e.target.value as YoutubePrivacyStatus)}>
              <option value="private">Private (Required for scheduled publishAt)</option>
              <option value="unlisted">Unlisted</option>
              <option value="public">Public (Blocked in dev)</option>
            </select>
          </div>
          <div className="field">
            <label>Data Retention Period (days, 7–3650)</label>
            <input
              type="number"
              min={7}
              max={3650}
              value={retentionDays}
              onChange={(e) => setRetentionDays(Math.max(7, Math.min(3650, Number(e.target.value) || 90)))}
            />
          </div>
          <div className="field" style={{ alignSelf: 'end' }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={uploadPermissionGranted}
                onChange={(e) => setUploadPermissionGranted(e.target.checked)}
              />
              Consent to request/use `youtube.upload` permission
            </label>
          </div>
        </div>

        <div style={{ display: 'grid', gap: 8, marginTop: 12, fontSize: 13 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={youtubeTosAccepted} onChange={(e) => setYoutubeTosAccepted(e.target.checked)} />
            I have read and agree to the YouTube Terms of Service (https://www.youtube.com/t/terms)
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={googlePrivacyAccepted} onChange={(e) => setGooglePrivacyAccepted(e.target.checked)} />
            I acknowledge Google Privacy Policy (https://policies.google.com/privacy) applies to YouTube API Services
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={appPrivacyAccepted} onChange={(e) => setAppPrivacyAccepted(e.target.checked)} />
            I accept the AutoTube AI Terms of Service, Privacy Policy, and retention schedule ({retentionDays} days)
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={dataScopeAcknowledged} onChange={(e) => setDataScopeAcknowledged(e.target.checked)} />
            I understand what channel metadata, encrypted tokens, renders, and external API calls AutoTube AI processes
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={singleOwnerAccepted} onChange={(e) => setSingleOwnerAccepted(e.target.checked)} />
            I confirm V1 runs strictly as a personal single-owner application on my own authorized YouTube channel(s)
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={scheduledAck} onChange={(e) => setScheduledAck(e.target.checked)} />
            I understand scheduled publications require privacyStatus="private" + publishAt and separate videos.list verification
          </label>
        </div>

        <button type="submit" className="btn primary" disabled={busy} style={{ marginTop: 12 }}>
          <FileCheck2 size={14} /> Save Persistent Consent Record
        </button>
      </form>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3 className="card-title" style={{ marginBottom: 10 }}>Stored Data Inventory & Account Disconnection</h3>
        {inventory ? (
          <div className="table-wrap" style={{ marginBottom: 12 }}>
            <table>
              <tbody>
                <tr>
                  <td>Channel Profiles / Verified Connected</td>
                  <td className="mono">{inventory.channelsCount} total ({inventory.verifiedConnectedChannelsCount} connected)</td>
                  <td>Stored Encrypted OAuth Vaults</td>
                  <td className="mono">{inventory.storedOAuthTokenChannelsCount}</td>
                </tr>
                <tr>
                  <td>Channel Brain Memory / Scripts & Projects</td>
                  <td className="mono">{inventory.channelMemoryCount} memory / {inventory.scriptsAndProjectsCount} scripts+projects</td>
                  <td>Analytics Records</td>
                  <td className="mono">{inventory.analyticsCount}</td>
                </tr>
                <tr>
                  <td>Media Assets / Render Jobs</td>
                  <td className="mono">{inventory.mediaAssetsCount} assets / {inventory.renderJobsCount} renders</td>
                  <td>Upload Jobs & Schedules (Active Locks)</td>
                  <td className="mono">{inventory.uploadJobsCount} jobs / {inventory.schedulesCount} schedules ({inventory.activeUploadLockCount} active)</td>
                </tr>
                <tr>
                  <td>Retained Security Audit Events</td>
                  <td className="mono">{inventory.retainedSecurityAuditCount} preserved</td>
                  <td>Configured Retention Window</td>
                  <td className="mono">{inventory.retentionDays} days</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Loading stored data inventory…</p>
        )}

        <form onSubmit={(e) => void handleDeleteData(e)}>
          <div className="alert warn" style={{ marginBottom: 10 }}>
            <ShieldAlert size={14} /> Deletion removes selected local records immediately and attempts OAuth token revocation via Google when OAuth tokens are selected. Security audit logs are preserved without secrets. Videos already published to YouTube must be removed separately inside YouTube Studio.
          </div>

          <div style={{ display: 'grid', gap: 6, marginBottom: 12 }}>
            {DELETION_CATEGORY_LABELS.map((cat) => (
              <label key={cat.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={selectedDeleteCategories.includes(cat.id)}
                  onChange={() => toggleCategory(cat.id)}
                />
                <span>
                  <strong>{cat.label}:</strong> <span className="muted">{cat.detail}</span>
                </span>
              </label>
            ))}
          </div>

          <div className="form-grid">
            <div className="field">
              <label>Optional Scope Filter (Channel)</label>
              <select value={deleteChannelId} onChange={(e) => setDeleteChannelId(e.target.value)}>
                <option value="">All Owner Data Across Channels</option>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    Only {c.channelName} ({c.channelId ?? 'unlinked'})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Reason (recorded in audit log)</label>
              <input value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="Owner requested data cleanup" />
            </div>
            <div className="field">
              <label>Confirmation Phrase (type: {DATA_DELETION_CONFIRM_PHRASE})</label>
              <input
                value={confirmPhrase}
                onChange={(e) => setConfirmPhrase(e.target.value)}
                placeholder={DATA_DELETION_CONFIRM_PHRASE}
                required
              />
            </div>
          </div>

          <button type="submit" className="btn danger" disabled={busy || selectedDeleteCategories.length === 0} style={{ marginTop: 12 }}>
            <Trash2 size={14} /> Execute Confirmed Data Deletion
          </button>
        </form>

        {lastDeletionResult && (
          <div className="alert info mono" style={{ marginTop: 12, fontSize: 11 }}>
            Deleted: {JSON.stringify(lastDeletionResult.counts)} • Remote Revocations: {JSON.stringify(lastDeletionResult.remoteTokenRevocations)} • Preserved Audit Logs: {lastDeletionResult.preservedAuditEventsCount} • {lastDeletionResult.externalDeletionLimitation}
          </div>
        )}
      </div>
    </div>
  );
}
