import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Brain,
  Calendar,
  Clapperboard,
  Cpu,
  Film,
  LayoutDashboard,
  LogOut,
  RefreshCw,
  Settings,
  Shield,
  Sparkles,
  Youtube
} from 'lucide-react';
import type {
  DashboardOverviewResponse,
  HealthStatusResponse,
  SecurityEventRecord,
  TaskRecord,
  UserSummary
} from '@autotube/shared';
import { apiClient, ApiClientError, getApiBaseUrl, setApiBaseUrl } from './apiClient';
import { AuthGate } from './components/AuthGate';
import { AutomationView } from './components/AutomationView';
import { ChannelsView } from './components/ChannelsView';
import { PhaseModuleNotice } from './components/PhaseModuleNotice';
import { ShieldView } from './components/ShieldView';
import type { NavSection } from './types';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  phaseBadge?: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'channels', label: 'Connected Channels', icon: Youtube },
  { id: 'channel_brain', label: 'Channel Brain', phaseBadge: 'P3', icon: Brain },
  { id: 'content_planner', label: 'AI Content Planner', phaseBadge: 'P3', icon: Sparkles },
  { id: 'video_studio', label: 'Video Studio', phaseBadge: 'P4-6', icon: Clapperboard },
  { id: 'video_library', label: 'Video Library', phaseBadge: 'P6-7', icon: Film },
  { id: 'calendar', label: 'Publishing Calendar', phaseBadge: 'P7', icon: Calendar },
  { id: 'automation', label: 'Automation Control', icon: Activity },
  { id: 'analytics', label: 'Analytics', phaseBadge: 'P8', icon: BarChart3 },
  { id: 'skills', label: 'AI Skills Manager', phaseBadge: 'P3', icon: Cpu },
  { id: 'shield', label: 'AutoTube Shield', icon: Shield },
  { id: 'settings', label: 'Settings', icon: Settings }
];

export function App() {
  const [section, setSection] = useState<NavSection>('overview');
  const [apiUrl, setApiUrlState] = useState('http://127.0.0.1:4000');
  const [settingsApiInput, setSettingsApiInput] = useState('http://127.0.0.1:4000');
  const [health, setHealth] = useState<HealthStatusResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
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

  const refreshHealthAndAuth = useCallback(async () => {
    setHealthError(null);
    try {
      const h = await apiClient.getHealth();
      setHealth(h);
    } catch (err) {
      setHealth(null);
      setHealthError(err instanceof Error ? err.message : 'Unable to reach Cloud API');
      setLoading(false);
      return;
    }

    try {
      const authStatus = await apiClient.getAuthStatus();
      setInitialized(authStatus.initialized);
      setUser(authStatus.authenticated ? authStatus.user : null);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Auth check failed');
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
      const savedUrl = await getApiBaseUrl();
      setApiUrlState(savedUrl);
      setSettingsApiInput(savedUrl);
      if (window.autotubeDesktop) {
        const info = await window.autotubeDesktop.getRuntimeInfo();
        setRuntimeInfo(info);
      }
      await refreshHealthAndAuth();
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
    const saved = await setApiBaseUrl(settingsApiInput);
    setApiUrlState(saved);
    await refreshHealthAndAuth();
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
        health={health}
        healthError={healthError}
        initialized={initialized}
        onApiUrlChanged={async (nextUrl) => {
          setApiUrlState(nextUrl);
          setSettingsApiInput(nextUrl);
          await refreshHealthAndAuth();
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
          <div className="brand-mark">
            <Shield size={16} />
          </div>
          <div>
            <div className="brand-title">AUTOTUBE AI</div>
            <div className="brand-sub">v0.1.0 • Control Centre</div>
          </div>
        </div>

        <nav className="nav-group">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-btn ${section === item.id ? 'active' : ''}`}
                onClick={() => setSection(item.id)}
              >
                <span className="nav-btn-left">
                  <Icon size={15} />
                  <span>{item.label}</span>
                </span>
                {item.phaseBadge && <span className="phase-tag">{item.phaseBadge}</span>}
              </button>
            );
          })}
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
          <div className="topbar-title">{activeNav?.label}</div>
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
            <ShieldView shieldStatus={shieldData.shieldStatus} events={shieldData.events} />
          )}

          {section === 'channel_brain' && (
            <PhaseModuleNotice
              title="Channel Brain & Persistent Memory"
              phase="Phase 3"
              status="NOT STARTED"
              summary="Channel configuration profiles are active in Connected Channels. Persistent topic memory, semantic duplicate filtering, and provenance-tracked corrections activate in Phase 3."
              plannedCapabilities={[
                'Store confirmed vs AI-inferred channel memory with confidence and timestamps',
                'Block near-duplicate topic generation against published/rejected history',
                'Owner inspection, correction, and deletion controls'
              ]}
            />
          )}

          {section === 'content_planner' && (
            <PhaseModuleNotice
              title="AI Content Planner & Research Engine"
              phase="Phase 3–4"
              status="NOT STARTED"
              summary="Autonomous research, source-evidenced topic ranking, and zero-cost LLM provider routing activate in Phases 3–4."
              plannedCapabilities={[
                'Traceable primary-source URLs and retrieval timestamps (no fabricated stats)',
                'CORTEX Fast Path vs Deep Path routing',
                'Multi-candidate topic scoring against channel identity'
              ]}
            />
          )}

          {section === 'video_studio' && (
            <PhaseModuleNotice
              title="AI Script, Storyboard & FFmpeg Video Studio"
              phase="Phase 4–6"
              status="NOT STARTED"
              summary="All video rendering executes strictly on the Linux/GitHub Actions cloud worker via native FFmpeg—never on your desktop laptop."
              plannedCapabilities={[
                'Structured scene storyboard with Hindi/English/Hinglish narration support',
                'Zero-cost Piper/Kokoro TTS + Wikimedia/NASA/Pexels/SVG visual provenance',
                '16:9 and 9:16 FFmpeg templates, audio normalization, subtitles, and automated QA gates'
              ]}
            />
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
            <PhaseModuleNotice
              title="Publishing Calendar"
              phase="Phase 7"
              status="NOT STARTED"
              summary="Scheduled YouTube publications, upload states, and retry/failure recovery visibility activate in Phase 7."
              plannedCapabilities={[
                'Timezone-aware publication schedule linked to YouTube Data API v3',
                'Idempotent resumable uploads preventing duplicate video publication'
              ]}
            />
          )}

          {section === 'analytics' && (
            <PhaseModuleNotice
              title="Analytics Intelligence Engine"
              phase="Phase 8"
              status="NOT STARTED"
              summary="Official YouTube Analytics metrics and conservative Channel Brain learning loops activate in Phase 8."
              plannedCapabilities={[
                'Report actual API-available metrics with explicit date ranges and sources',
                'No guaranteed views or premature strategy shifts from single outliers'
              ]}
            />
          )}

          {section === 'skills' && (
            <PhaseModuleNotice
              title="GitHub AI Skills Manager"
              phase="Phase 3"
              status="NOT STARTED"
              summary="Audited candidate MIT/Apache-2.0 SKILL.md repositories are documented in SKILLS_REGISTRY.md. Automated inspection and declarative adapter execution activate in Phase 3."
              plannedCapabilities={[
                'Inspect source code, license, network/shell/env calls before import',
                'Pin commit hashes and execute declarative-only prompt skills with zero secret exposure'
              ]}
            />
          )}

          {section === 'settings' && (
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Control Centre & Cloud Connection Settings</h3>
              </div>
              <div className="form-grid" style={{ marginBottom: 16 }}>
                <div className="field">
                  <label>Cloud API Base URL</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      value={settingsApiInput}
                      onChange={(e) => setSettingsApiInput(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <button type="button" className="btn primary" onClick={() => void handleSaveSettingsUrl()}>
                      Save & Test
                    </button>
                  </div>
                </div>
                <div className="field">
                  <label>Zero-Cost Policy</label>
                  <input readOnly value="Hard limit: ₹0 (No paid APIs, no Docker, no auto-billing)" />
                </div>
              </div>

              {runtimeInfo && (
                <div className="alert info mono">
                  Desktop Shell: Electron {runtimeInfo.electronVersion} • {runtimeInfo.platform}/{runtimeInfo.arch} • Local rendering disabled (cloud-only production architecture).
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
