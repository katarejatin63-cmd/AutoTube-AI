import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Brain,
  Calendar,
  Clapperboard,
  Cpu,
  FileCheck2,
  Film,
  KeyRound,
  LayoutDashboard,
  LogOut,
  RefreshCw,
  Settings,
  Shield,
  Sparkles,
  Youtube
} from 'lucide-react';
import type {
  CloudHealthDiagnostics,
  DashboardOverviewResponse,
  HealthStatusResponse,
  SecurityEventRecord,
  TaskRecord,
  UserSummary
} from '@autotube/shared';
import { apiClient, ApiClientError, getDesktopConfig, setApiBaseUrl, verifyCloudHealth } from './apiClient';
import logoSvg from '../assets/branding/logo.svg';
import { AuthGate } from './components/AuthGate';
import { AutomationView } from './components/AutomationView';
import { ChannelBrainView } from './components/ChannelBrainView';
import { ChannelsView } from './components/ChannelsView';
import { ContentStudioView } from './components/ContentStudioView';
import { AnalyticsView } from './components/AnalyticsView';
import { IntegrationsCenterView } from './components/IntegrationsCenterView';
import { MediaStudioView } from './components/MediaStudioView';
import { PublishingCalendarView } from './components/PublishingCalendarView';
import { PrivacyComplianceView } from './components/PrivacyComplianceView';
import { VideoStudioView } from './components/VideoStudioView';
import { PhaseModuleNotice } from './components/PhaseModuleNotice';
import { ShieldView } from './components/ShieldView';
import { SkillsManagerView } from './components/SkillsManagerView';
import type { NavSection } from './types';

type NavGroupId = 'workspace' | 'production' | 'operations' | 'system';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  phaseBadge?: string;
  icon: typeof LayoutDashboard;
  group: NavGroupId;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'workspace' },
  { id: 'channels', label: 'Connected Channels', icon: Youtube, group: 'workspace' },
  { id: 'channel_brain', label: 'Channel Brain', icon: Brain, group: 'workspace' },
  { id: 'content_planner', label: 'AI Content Studio', icon: Sparkles, group: 'production' },
  { id: 'media_studio', label: 'Media Studio', phaseBadge: 'P5A', icon: Clapperboard, group: 'production' },
  { id: 'video_studio', label: 'Video Studio', phaseBadge: 'P6', icon: Film, group: 'production' },
  { id: 'video_library', label: 'Video Library', phaseBadge: 'P6-7', icon: Film, group: 'production' },
  { id: 'calendar', label: 'Publishing Calendar', phaseBadge: 'P7', icon: Calendar, group: 'production' },
  { id: 'automation', label: 'Automation Control', icon: Activity, group: 'operations' },
  { id: 'analytics', label: 'Analytics', phaseBadge: 'P8', icon: BarChart3, group: 'operations' },
  { id: 'integrations', label: 'Integrations & Credentials', phaseBadge: 'P8', icon: KeyRound, group: 'operations' },
  { id: 'skills', label: 'AI Skills Manager', icon: Cpu, group: 'system' },
  { id: 'shield', label: 'AutoTube Shield', icon: Shield, group: 'system' },
  { id: 'privacy', label: 'Privacy & Terms', phaseBadge: 'P7.1', icon: FileCheck2, group: 'system' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'system' }
];

const NAV_GROUPS: Array<{ id: NavGroupId; label: string }> = [
  { id: 'workspace', label: 'Workspace' },
  { id: 'production', label: 'Create & Publish' },
  { id: 'operations', label: 'Operations' },
  { id: 'system', label: 'System' }
];

const NAV_DESCRIPTIONS: Record<NavSection, string> = {
  overview: 'A clear view of channel health, production activity, and system readiness.',
  channels: 'Connect and verify the YouTube channels that power your workspace.',
  channel_brain: 'Shape the topics, memory, and guardrails that guide each channel.',
  content_planner: 'Research topics, develop scripts, and move ideas through production.',
  media_studio: 'Prepare voice, visual assets, subtitles, and media production jobs.',
  video_studio: 'Create render manifests and monitor video production readiness.',
  video_library: 'Review the videos and production artifacts created for your channels.',
  calendar: 'Review approvals, schedules, and upcoming publishing activity.',
  automation: 'Manage bounded worker activity and channel automation controls.',
  analytics: 'Understand channel performance using authorized YouTube analytics data.',
  integrations: 'Review credential health and configure verified provider connections.',
  skills: 'Inspect the approved AI skills available to your content workflows.',
  shield: 'Monitor AutoTube Shield events, policies, and emergency controls.',
  privacy: 'Review the consent, privacy, and YouTube policy commitments in this app.',
  settings: 'Configure the verified Cloud API connection and desktop runtime behavior.'
};

export function App() {
  const [section, setSection] = useState<NavSection>('overview');
  const [apiUrl, setApiUrlState] = useState('');
  const [settingsApiInput, setSettingsApiInput] = useState('');
  const [allowInsecureLocalhost, setAllowInsecureLocalhost] = useState(false);
  const [lastVerifiedAt, setLastVerifiedAt] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthStatusResponse | null>(null);
  const [healthDiag, setHealthDiag] = useState<CloudHealthDiagnostics | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [initialized, setInitialized] = useState(true);
  const [user, setUser] = useState<UserSummary | null>(null);
  const [overview, setOverview] = useState<DashboardOverviewResponse | null>(null);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [shieldData, setShieldData] = useState<{
    shieldStatus: Record<string, string>;
    events: SecurityEventRecord[];
  }>({ shieldStatus: {}, events: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [runtimeInfo, setRuntimeInfo] = useState<Record<string, string> | null>(null);

  const refreshHealthAndAuth = useCallback(async (overrideUrl?: string) => {
    const diag = await verifyCloudHealth(overrideUrl);
    setHealthDiag(diag);
    if (diag.healthy && diag.checkedAt) {
      setLastVerifiedAt(diag.checkedAt);
    }

    if (!diag.healthy || !diag.service) {
      setHealth(null);
      setUser(null);
      setLoading(false);
      return;
    }

    setHealth({
      status: diag.healthy ? 'ok' : 'degraded',
      service: diag.service,
      version: diag.apiVersion ?? 'unknown',
      database: {
        driver: diag.databaseDriver === 'postgres' ? 'postgres' : 'sqlite-dev',
        connected: diag.databaseState === 'CONNECTED',
        error: null
      },
      worker: {
        status: diag.workerState === 'CONNECTED' || diag.workerState === 'UNAVAILABLE' ? diag.workerState : 'UNKNOWN',
        activeCount: 0
      },
      scheduler: {
        status: diag.schedulerState === 'CONFIGURED' || diag.schedulerState === 'UNAVAILABLE' ? diag.schedulerState : 'UNKNOWN'
      },
      timestamp: diag.checkedAt
    });

    try {
      const authStatus = await apiClient.getAuthStatus();
      setInitialized(authStatus.initialized);
      setUser(authStatus.authenticated ? authStatus.user : null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshDashboardData = useCallback(async () => {
    if (!user) return;
    setLoadError(null);
    try {
      const [ov, taskRes, shieldRes] = await Promise.all([
        apiClient.getOverview(),
        apiClient.listTasks(),
        apiClient.listShieldEvents(50)
      ]);
      setOverview(ov);
      setTasks(taskRes.tasks);
      setShieldData(shieldRes);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        setUser(null);
        return;
      }
      setLoadError(err instanceof Error ? err.message : 'Failed to load data from Cloud API');
    }
  }, [user]);

  useEffect(() => {
    void (async () => {
      const cfg = await getDesktopConfig();
      setApiUrlState(cfg.apiBaseUrl);
      setSettingsApiInput(cfg.apiBaseUrl);
      setAllowInsecureLocalhost(cfg.allowInsecureLocalhost);
      setLastVerifiedAt(cfg.lastVerifiedAt ?? null);
      if (window.autotubeDesktop) {
        const info = await window.autotubeDesktop.getRuntimeInfo();
        setRuntimeInfo(info);
      }
      if (cfg.apiBaseUrl) {
        await refreshHealthAndAuth(cfg.apiBaseUrl);
      } else {
        setHealthDiag(await verifyCloudHealth(''));
        setLoading(false);
      }
    })();
  }, [refreshHealthAndAuth]);

  useEffect(() => {
    if (user) {
      void refreshDashboardData();
    }
  }, [user, refreshDashboardData]);

  async function handleLogout() {
    await apiClient.logout();
    setUser(null);
    setOverview(null);
    setTasks([]);
  }

  async function handleSaveSettingsUrl() {
    setSettingsError(null);
    setSettingsNotice(null);
    const saved = await setApiBaseUrl(settingsApiInput);
    if (!saved.ok) {
      setSettingsError(saved.errorMessage ?? 'Invalid Cloud API URL.');
      return;
    }
    setApiUrlState(saved.apiBaseUrl);
    if (saved.tokenCleared) {
      setUser(null);
      setOverview(null);
      setTasks([]);
      setSettingsNotice(`Switched Cloud API host to ${saved.apiBaseUrl}. Sign in again on the verified host.`);
    } else {
      setSettingsNotice(`Saved Cloud API endpoint ${saved.apiBaseUrl}.`);
    }
    await refreshHealthAndAuth(saved.apiBaseUrl);
  }

  if (loading) {
    return (
      <div className="auth-wrap">
        <div className="card">Connecting to AutoTube Cloud API...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        apiUrl={apiUrl}
        allowInsecureLocalhost={allowInsecureLocalhost}
        lastVerifiedAt={lastVerifiedAt}
        healthDiag={healthDiag}
        initialized={initialized}
        onConfigSaved={async (nextUrl, diag) => {
          setApiUrlState(nextUrl);
          setSettingsApiInput(nextUrl);
          setHealthDiag(diag);
          await refreshHealthAndAuth(nextUrl);
        }}
        onRetryHealth={async () => {
          await refreshHealthAndAuth(apiUrl);
        }}
        onAuthenticated={(loggedInUser) => {
          setUser(loggedInUser);
        }}
      />
    );
  }

  const activeNav = NAV_ITEMS.find((item) => item.id === section);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-header">
          <img
            src={logoSvg}
            alt="AutoTube AI logo"
            style={{ width: 34, height: 34, borderRadius: 8, display: 'block', flexShrink: 0 }}
          />
          <div>
            <div className="brand-title">AUTOTUBE AI</div>
            <div className="brand-sub">v0.1.0 • Control Centre</div>
          </div>
        </div>

        <nav className="nav-group" aria-label="Primary navigation">
          {NAV_GROUPS.map((group) => (
            <div className="nav-section" key={group.id}>
              <div className="nav-section-label">{group.label}</div>
              {NAV_ITEMS.filter((item) => item.group === group.id).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`nav-btn ${section === item.id ? 'active' : ''}`}
                    onClick={() => setSection(item.id)}
                    aria-current={section === item.id ? 'page' : undefined}
                  >
                    <span className="nav-btn-left">
                      <Icon size={15} />
                      <span>{item.label}</span>
                    </span>
                    {item.phaseBadge && <span className="phase-tag">{item.phaseBadge}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div style={{ marginTop: 'auto', paddingTop: 14, borderTop: '1px solid var(--border-subtle)' }}>
          <div className="muted" style={{ fontSize: 12, padding: '0 8px 8px' }}>
            {user.email}
          </div>
          <button type="button" className="nav-btn" onClick={() => void handleLogout()}>
            <span className="nav-btn-left">
              <LogOut size={15} />
              <span>Sign Out</span>
            </span>
          </button>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-copy">
            <div className="topbar-title">{activeNav?.label}</div>
            <div className="topbar-description">
              {activeNav ? NAV_DESCRIPTIONS[activeNav.id] : 'AutoTube AI workspace'}
            </div>
          </div>
          <div className="topbar-status">
            {health ? (
              <span className={`badge ${health.database.connected ? 'ok' : 'err'}`}>
                Cloud API: {health.status.toUpperCase()} • DB: {health.database.driver} (
                {health.database.connected ? 'connected' : 'offline'})
              </span>
            ) : (
              <span className="badge err">API Offline</span>
            )}
            <button
              type="button"
              className="btn"
              onClick={() => {
                void refreshHealthAndAuth();
                void refreshDashboardData();
              }}
            >
              <RefreshCw size={13} /> Refresh
            </button>
          </div>
        </header>

        <main className="content-scroll">
          {loadError && <div className="alert err">{loadError}</div>}

          {section === 'overview' && overview && (
            <>
              <div className="grid-metrics">
                <div className="card">
                  <div className="metric-label">Configured Channels</div>
                  <div className="metric-value">{overview.channels.length}</div>
                  <div className="metric-sub">
                    {overview.channels.filter((c) => c.connectionStatus === 'CONNECTED').length} OAuth connected
                  </div>
                </div>
                <div className="card">
                  <div className="metric-label">Task Queue</div>
                  <div className="metric-value">
                    {overview.taskSummary.queued + overview.taskSummary.running}
                  </div>
                  <div className="metric-sub">
                    {overview.taskSummary.queued} queued • {overview.taskSummary.running} running
                  </div>
                </div>
                <div className="card">
                  <div className="metric-label">Registered Cloud Workers</div>
                  <div className="metric-value">{overview.workers.length}</div>
                  <div className="metric-sub">
                    {overview.workers.filter((w) => w.ffmpegVersion).length} with FFmpeg verified
                  </div>
                </div>
                <div className="card">
                  <div className="metric-label">AutoTube Shield Events</div>
                  <div className="metric-value">{overview.recentSecurityEventsCount}</div>
                  <div className="metric-sub">Recorded audit & block events</div>
                </div>
              </div>

              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">Cloud Worker Health</h3>
                </div>
                {overview.workers.length === 0 ? (
                  <p className="muted">
                    No cloud worker has checked in yet. Run <code className="mono">pnpm worker:once</code> or dispatch the GitHub Actions worker workflow to register a worker heartbeat.
                  </p>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Worker ID</th>
                          <th>Environment</th>
                          <th>FFmpeg</th>
                          <th>Capabilities</th>
                          <th>Last Seen</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.workers.map((w) => (
                          <tr key={w.workerId}>
                            <td className="mono">{w.workerId}</td>
                            <td className="mono">{w.environment}</td>
                            <td className="mono">{w.ffmpegVersion ?? 'Not detected'}</td>
                            <td className="mono">{w.capabilities.join(', ')}</td>
                            <td className="mono">{new Date(w.lastSeenAt).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">System Module Readiness</h3>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Module</th>
                        <th>Phase</th>
                        <th>Status</th>
                        <th>Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.moduleStatuses.map((mod) => (
                        <tr key={mod.module}>
                          <td style={{ fontWeight: 600 }}>{mod.module}</td>
                          <td className="mono">{mod.phase}</td>
                          <td>
                            <span
                              className={`badge ${
                                mod.status === 'IMPLEMENTED' || mod.status === 'FUNCTIONALLY VERIFIED'
                                  ? 'ok'
                                  : 'warn'
                              }`}
                            >
                              {mod.status}
                            </span>
                          </td>
                          <td className="muted">{mod.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {section === 'channels' && overview && (
            <ChannelsView channels={overview.channels} onRefresh={refreshDashboardData} />
          )}

          {section === 'automation' && overview && (
            <AutomationView
              channels={overview.channels}
              tasks={tasks}
              onRefresh={refreshDashboardData}
            />
          )}

          {section === 'shield' && (
            <ShieldView
              shieldStatus={shieldData.shieldStatus}
              events={shieldData.events}
              onRefreshDashboard={refreshDashboardData}
            />
          )}

          {section === 'privacy' && (
            <PrivacyComplianceView
              channels={overview?.channels ?? []}
              onRefreshDashboard={refreshDashboardData}
            />
          )}

          {section === 'channel_brain' && overview && (
            <ChannelBrainView channels={overview.channels} onRefresh={refreshDashboardData} />
          )}

          {section === 'content_planner' && (
            <ContentStudioView channels={overview?.channels ?? []} />
          )}

          {section === 'media_studio' && (
            <MediaStudioView channels={overview?.channels ?? []} />
          )}

          {section === 'video_studio' && (
            <VideoStudioView channels={overview?.channels ?? []} />
          )}

          {section === 'video_library' && (
            <PhaseModuleNotice
              title="Video Library & Previews"
              phase="Phase 6–7"
              status="NOT STARTED"
              summary="Rendered MP4 previews, thumbnails, metadata, and QA reports will appear here for owner review in Phase 6–7."
              plannedCapabilities={[
                'Stream cloud-rendered MP4 preview directly from storage',
                'Inspect scene-level asset licenses and QA validation evidence',
                'Approve, edit metadata, or reject before YouTube upload'
              ]}
            />
          )}

          {section === 'calendar' && (
            <PublishingCalendarView
              channels={overview?.channels ?? []}
              onRefreshDashboard={refreshDashboardData}
            />
          )}

          {section === 'analytics' && (
            <AnalyticsView
              channels={overview?.channels ?? []}
              onRefreshDashboard={refreshDashboardData}
            />
          )}

          {section === 'integrations' && <IntegrationsCenterView />}

          {section === 'skills' && (
            <SkillsManagerView channels={overview?.channels ?? []} />
          )}

          {section === 'settings' && (
            <>
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">Control Centre &amp; Cloud Connection Settings</h3>
                </div>
                {settingsNotice && <div className="alert info">{settingsNotice}</div>}
                {settingsError && <div className="alert err">{settingsError}</div>}
                <div className="form-grid" style={{ marginBottom: 16 }}>
                  <div className="field">
                    <label>Cloud API Base URL {allowInsecureLocalhost ? '(dev localhost allowed)' : '(HTTPS required)'}</label>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        value={settingsApiInput}
                        onChange={(e) => setSettingsApiInput(e.target.value)}
                        placeholder="https://api.example.com"
                        style={{ flex: 1 }}
                      />
                      <button type="button" className="btn primary" onClick={() => void handleSaveSettingsUrl()}>
                        Save &amp; Test
                      </button>
                    </div>
                  </div>
                  <div className="field">
                    <label>Zero-Cost Policy</label>
                    <input readOnly value="Hard limit: ₹0 (No paid APIs, no Docker, no auto-billing)" />
                  </div>
                </div>
                <div className="alert info">
                  Cloud-only execution architecture: AI inference, media generation, FFmpeg rendering, scheduling, and YouTube uploads execute exclusively through the configured cloud API and workers.
                </div>
              </div>

              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">About AutoTube AI &amp; Release Information</h3>
                </div>
                <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 16 }}>
                  <img src={logoSvg} alt="AutoTube AI" style={{ width: 64, height: 64, borderRadius: 14 }} />
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '0.03em' }}>AUTOTUBE AI</div>
                    <div className="muted">Autonomous YouTube Intelligence &amp; Video Production</div>
                    <div className="mono muted" style={{ fontSize: 12, marginTop: 4 }}>
                      Version: {runtimeInfo?.appVersion ?? '0.1.0'} • App ID: {runtimeInfo?.appId ?? 'com.autotubeai.desktop'} • Publisher: katarejatin63-cmd
                    </div>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <tbody>
                      <tr><td className="muted">Electron / Chromium</td><td className="mono">{runtimeInfo ? `Electron ${runtimeInfo.electronVersion} / Chromium ${runtimeInfo.chromeVersion}` : 'Browser preview mode'}</td></tr>
                      <tr><td className="muted">Platform / Architecture</td><td className="mono">{runtimeInfo ? `${runtimeInfo.platform} / ${runtimeInfo.arch}` : 'web'}</td></tr>
                      <tr><td className="muted">Packaging Mode</td><td className="mono">{runtimeInfo ? (runtimeInfo.packaged === 'true' ? 'Installed NSIS Windows App' : 'Development Build') : 'Browser'}</td></tr>
                      <tr><td className="muted">Code Signing Status</td><td className="mono">Unsigned (INR 0 budget — no EV/OV cert purchased; SmartScreen warning may appear)</td></tr>
                      <tr><td className="muted">User Data Directory</td><td className="mono">{runtimeInfo?.userDataPath ?? 'Browser localStorage (dev only)'}</td></tr>
                      <tr><td className="muted">Update Strategy</td><td className="muted">Manual verified installer updates via GitHub Releases (no unverified auto-downloader/executor). User data is preserved across upgrades.</td></tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
