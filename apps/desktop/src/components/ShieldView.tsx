import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cpu,
  KeyRound,
  Network,
  RefreshCw,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck
} from 'lucide-react';
import {
  EMERGENCY_RECOVERY_CONFIRM_PHRASE,
  type ActiveSessionSummary,
  type CloudSecurityChecklistItem,
  type CredentialAccessAuditRecord,
  type CredentialHistoryRecord,
  type NetworkProtectionPolicyRecord,
  type SecurityEmergencyStateRecord,
  type SecurityEventRecord,
  type SecurityLayerStatus,
  type SecurityThreatAlertRecord,
  type SkillExecutionRecord,
  type SkillRecord,
  type StoredCredentialSummary,
  type WorkerHeartbeatRecord
} from '@autotube/shared';
import { apiClient } from '../apiClient';

interface ShieldViewProps {
  shieldStatus: Record<string, string>;
  events: SecurityEventRecord[];
  onRefreshDashboard?: () => Promise<void>;
}

type ShieldTab = 'overview' | 'network' | 'credentials' | 'skills' | 'workers' | 'incident';

function stateBadge(status: string): string {
  if (status === 'FUNCTIONALLY_VERIFIED' || status === 'ok' || status === 'allow' || status === 'succeeded' || status === 'resolved') return 'ok';
  if (status === 'IMPLEMENTED' || status === 'UNVERIFIED' || status === 'REQUIRES_AUTHORIZATION' || status === 'acknowledged') return 'warn';
  if (status === 'BLOCKED' || status === 'CRITICAL' || status === 'HIGH' || status === 'critical' || status === 'high' || status === 'deny' || status === 'denied' || status === 'open') return 'err';
  return 'accent';
}

export function ShieldView({ shieldStatus, events: fallbackEvents, onRefreshDashboard }: ShieldViewProps) {
  const [tab, setTab] = useState<ShieldTab>('overview');
  const [emergency, setEmergency] = useState<SecurityEmergencyStateRecord | null>(null);
  const [layers, setLayers] = useState<SecurityLayerStatus[]>([]);
  const [metrics, setMetrics] = useState<Record<string, number>>({});
  const [permissions, setPermissions] = useState<string[]>([]);
  const [alerts, setAlerts] = useState<SecurityThreatAlertRecord[]>([]);
  const [recentEvents, setRecentEvents] = useState<SecurityEventRecord[]>(fallbackEvents);
  const [detectionDisclosure, setDetectionDisclosure] = useState('');

  const [networkPolicy, setNetworkPolicy] = useState<NetworkProtectionPolicyRecord | null>(null);
  const [networkMetrics, setNetworkMetrics] = useState<{
    totalRequestsObserved: number;
    blockedIpRequests: number;
    blockedMethodRequests: number;
    rateLimitedRequests: number;
    suspiciousOriginHits: number;
    timedOutRequests: number;
    recentOrigins: Array<{ origin: string; blocked: boolean; count: number; lastSeenAt: string }>;
  } | null>(null);
  const [blockedEvents, setBlockedEvents] = useState<SecurityEventRecord[]>([]);
  const [ipBlockInput, setIpBlockInput] = useState('');
  const [ipAllowInput, setIpAllowInput] = useState('');
  const [methodsInput, setMethodsInput] = useState('TRACE, TRACK, CONNECT');
  const [timeoutInput, setTimeoutInput] = useState(30000);

  const [credentials, setCredentials] = useState<StoredCredentialSummary[]>([]);
  const [accessAudits, setAccessAudits] = useState<CredentialAccessAuditRecord[]>([]);
  const [credHistory, setCredHistory] = useState<CredentialHistoryRecord[]>([]);
  const [keyDisclosure, setKeyDisclosure] = useState('');

  const [skills, setSkills] = useState<SkillRecord[]>([]);
  const [disabledExecCount, setDisabledExecCount] = useState(0);
  const [skillExecutions, setSkillExecutions] = useState<SkillExecutionRecord[]>([]);
  const [skillEvents, setSkillEvents] = useState<SecurityEventRecord[]>([]);

  const [workers, setWorkers] = useState<WorkerHeartbeatRecord[]>([]);
  const [workerEvents, setWorkerEvents] = useState<SecurityEventRecord[]>([]);
  const [sessions, setSessions] = useState<ActiveSessionSummary[]>([]);
  const [checklist, setChecklist] = useState<CloudSecurityChecklistItem[]>([]);

  const [emergencyReason, setEmergencyReason] = useState('');
  const [emergencyPolicy, setEmergencyPolicy] = useState<'checkpoint_and_pause' | 'cancel_queued'>('checkpoint_and_pause');
  const [recoveryPhrase, setRecoveryPhrase] = useState('');
  const [recoveryNote, setRecoveryNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [ov, net, cred, sk, wk, ses, chk, al] = await Promise.all([
        apiClient.getShieldOverview(),
        apiClient.getShieldNetwork(),
        apiClient.getShieldCredentials(),
        apiClient.getShieldSkills(),
        apiClient.getShieldWorkers(),
        apiClient.listShieldSessions(),
        apiClient.getShieldChecklist(),
        apiClient.listShieldAlerts()
      ]);
      setEmergency(ov.emergency);
      setLayers(ov.layers);
      setMetrics(ov.metrics);
      setPermissions(ov.permissions);
      setRecentEvents(ov.recentEvents);
      setDetectionDisclosure(ov.detectionDisclosure);

      setNetworkPolicy(net.policy);
      setNetworkMetrics(net.metrics);
      setBlockedEvents(net.recentBlockedEvents);
      setIpBlockInput(net.policy.ipBlocklist.join(', '));
      setIpAllowInput(net.policy.ipAllowlist.join(', '));
      setMethodsInput(net.policy.blockedMethods.join(', '));
      setTimeoutInput(net.policy.requestTimeoutMs);

      setCredentials(cred.credentials);
      setAccessAudits(cred.accessAudits);
      setCredHistory(cred.history);
      setKeyDisclosure(cred.keyStorageDisclosure);

      setSkills(sk.skills);
      setDisabledExecCount(sk.disabledExecutableCount);
      setSkillExecutions(sk.executions);
      setSkillEvents(sk.securityEvents);

      setWorkers(wk.workers);
      setWorkerEvents(wk.securityEvents);
      setSessions(ses.sessions);
      setChecklist(chk.checklist);
      setAlerts(al.alerts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AutoTube Shield telemetry');
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleSaveNetworkPolicy() {
    if (!networkPolicy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiClient.saveShieldNetworkPolicy({
        ipBlocklist: ipBlockInput.split(',').map((s) => s.trim()).filter(Boolean),
        ipAllowlist: ipAllowInput.split(',').map((s) => s.trim()).filter(Boolean),
        blockedMethods: methodsInput.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
        suspiciousThresholdPerMin: networkPolicy.suspiciousThresholdPerMin,
        highRiskLimits: networkPolicy.highRiskLimits,
        requestTimeoutMs: timeoutInput
      });
      setNotice('Saved Express API Firewall network policy.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save network policy');
    } finally {
      setBusy(false);
    }
  }

  async function handleEvaluateAlerts() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.evaluateShieldAlerts();
      setAlerts(res.alerts);
      setNotice(`Evaluated deterministic threat rules: ${res.alerts.length} alert(s) active/updated.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to evaluate alerts');
    } finally {
      setBusy(false);
    }
  }

  async function handleAlertStatus(alertId: string, status: 'acknowledged' | 'resolved') {
    setBusy(true);
    setError(null);
    try {
      await apiClient.updateShieldAlertStatus(alertId, status);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update alert status');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeSession(sessionId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiClient.revokeShieldSession(sessionId);
      setNotice('Session revoked.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke session');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeOthers() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.revokeOtherShieldSessions();
      setNotice(`Revoked ${res.revokedCount} other active session(s).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke other sessions');
    } finally {
      setBusy(false);
    }
  }

  async function handleActivateEmergency() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.activateEmergencyMode({
        reason: emergencyReason.trim(),
        inProgressPolicy: emergencyPolicy
      });
      setEmergencyReason('');
      setNotice(`EMERGENCY MODE ACTIVATED. Paused Autopilot on ${res.emergency.pausedAutopilotChannels} channel(s).`);
      await loadAll();
      if (onRefreshDashboard) await onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to activate Emergency Mode');
    } finally {
      setBusy(false);
    }
  }

  async function handleRecoverEmergency() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiClient.recoverEmergencyMode({
        confirmPhrase: recoveryPhrase.trim(),
        recoveryNote: recoveryNote.trim()
      });
      setRecoveryPhrase('');
      setRecoveryNote('');
      setNotice('Emergency Mode cleared. Autopilot remains paused on all channels until manually re-enabled.');
      await loadAll();
      if (onRefreshDashboard) await onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recovery rejected');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {emergency?.active && (
        <div className="alert err" style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600 }}>
          <ShieldAlert size={18} />
          <span>
            EMERGENCY MODE ACTIVE — New uploads, credential changes, skill executions, and worker dispatches are BLOCKED ({emergency.reason}).
          </span>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Shield size={16} /> AutoTube Shield — Advanced Security & Threat Protection
            </h3>
            <div className="muted" style={{ fontSize: 12 }}>
              Mode: <span className="mono">{shieldStatus.mode ?? (emergency?.active ? 'emergency_mode_active' : 'advanced_active')}</span> • {detectionDisclosure || 'Deterministic rules only (not AI anomaly detection).'}
            </div>
          </div>
          <button type="button" className="btn" onClick={() => void loadAll()}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>

        {notice && <div className="alert info">{notice}</div>}
        {error && <div className="alert err">{error}</div>}

        <div className="row-actions">
          {([
            ['overview', 'Security Overview', ShieldCheck],
            ['network', 'Network Protection', Network],
            ['credentials', 'Credential Protection', KeyRound],
            ['skills', 'AI Skill Security', Cpu],
            ['workers', 'Worker & Sessions', Server],
            ['incident', 'Incident Response', AlertTriangle]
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

      {tab === 'overview' && (
        <>
          <div className="grid-metrics" style={{ marginTop: 14 }}>
            <div className="card">
              <div className="metric-label">Open Threat Alerts</div>
              <div className="metric-value">{metrics.openAlertsCount ?? 0}</div>
              <div className="metric-sub">Deterministic rule detections</div>
            </div>
            <div className="card">
              <div className="metric-label">Failed Auth Attempts</div>
              <div className="metric-value">{metrics.failedAuthCount ?? 0}</div>
              <div className="metric-sub">Recent audit window</div>
            </div>
            <div className="card">
              <div className="metric-label">Denied Vault Accesses</div>
              <div className="metric-value">{metrics.credentialAccessDeniedCount ?? 0}</div>
              <div className="metric-sub">{metrics.storedCredentialsCount ?? 0} stored credential(s)</div>
            </div>
            <div className="card">
              <div className="metric-label">Disabled Executable Skills</div>
              <div className="metric-value">{metrics.disabledExecutableSkillsCount ?? 0}</div>
              <div className="metric-sub">Out of {metrics.registeredSkillsCount ?? 0} registered</div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Security Layer Honesty Matrix</h3>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Layer</th><th>Status</th><th>Scope</th><th>Known Limitations</th></tr></thead>
                <tbody>
                  {layers.map((l) => (
                    <tr key={l.layer}>
                      <td><strong>{l.label}</strong></td>
                      <td><span className={`badge ${stateBadge(l.status)}`}>{l.status}</span></td>
                      <td className="mono muted" style={{ fontSize: 11 }}>{l.providerScope}</td>
                      <td className="muted" style={{ fontSize: 12 }}>{l.limitations}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Centralized Owner Permission Boundaries (V1 Single-Owner)</h3>
            </div>
            <div className="row-actions">
              {permissions.map((perm) => (
                <span key={perm} className="badge mono">{perm}</span>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Recent Security Audit Events ({recentEvents.length})</h3>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Severity</th><th>Event Type</th><th>Source</th><th>Details (Redacted)</th></tr></thead>
                <tbody>
                  {recentEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="mono">{new Date(ev.timestamp).toLocaleString()}</td>
                      <td><span className={`badge ${stateBadge(ev.severity)}`}>{ev.severity}</span></td>
                      <td className="mono">{ev.eventType}</td>
                      <td className="mono">{ev.source}</td>
                      <td className="mono muted" style={{ fontSize: 11 }}>{JSON.stringify(ev.details)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === 'network' && (
        <>
          <div className="grid-metrics" style={{ marginTop: 14 }}>
            <div className="card"><div className="metric-label">Requests Observed</div><div className="metric-value">{networkMetrics?.totalRequestsObserved ?? 0}</div></div>
            <div className="card"><div className="metric-label">Blocked IPs</div><div className="metric-value">{networkMetrics?.blockedIpRequests ?? 0}</div></div>
            <div className="card"><div className="metric-label">Blocked Methods</div><div className="metric-value">{networkMetrics?.blockedMethodRequests ?? 0}</div></div>
            <div className="card"><div className="metric-label">Rate-Limit Hits</div><div className="metric-value">{networkMetrics?.rateLimitedRequests ?? 0}</div></div>
          </div>

          <div className="card">
            <div className="card-header"><h3 className="card-title">Express API Firewall Policy</h3></div>
            <div className="form-grid" style={{ marginBottom: 12 }}>
              <div className="field">
                <label>IP Blocklist (comma-separated)</label>
                <input value={ipBlockInput} onChange={(e) => setIpBlockInput(e.target.value)} placeholder="e.g., 203.0.113.10" />
              </div>
              <div className="field">
                <label>IP Allowlist (empty = allow any non-blocked)</label>
                <input value={ipAllowInput} onChange={(e) => setIpAllowInput(e.target.value)} placeholder="leave empty unless restricting" />
              </div>
              <div className="field">
                <label>Blocked HTTP Methods</label>
                <input value={methodsInput} onChange={(e) => setMethodsInput(e.target.value)} />
              </div>
              <div className="field">
                <label>Request Timeout (ms)</label>
                <input type="number" min={5000} max={120000} value={timeoutInput} onChange={(e) => setTimeoutInput(Number(e.target.value))} />
              </div>
            </div>
            <button type="button" className="btn primary" disabled={busy} onClick={() => void handleSaveNetworkPolicy()}>
              Save Network Policy
            </button>
          </div>

          <div className="card">
            <div className="card-header"><h3 className="card-title">Cloud Security Configuration Checklist</h3></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Control</th><th>Layer</th><th>Status</th><th>Local</th><th>Cloud</th><th>Note</th></tr></thead>
                <tbody>
                  {checklist.map((item) => (
                    <tr key={item.id}>
                      <td><strong>{item.label}</strong></td>
                      <td className="mono">{item.layer}</td>
                      <td><span className={`badge ${stateBadge(item.status)}`}>{item.status}</span></td>
                      <td className="mono">{item.verifiedLocally ? 'YES' : 'NO'}</td>
                      <td className="mono">{item.verifiedInCloud ? 'YES' : 'UNVERIFIED'}</td>
                      <td className="muted" style={{ fontSize: 12 }}>{item.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header"><h3 className="card-title">Recent Blocked / Suspicious Events ({blockedEvents.length})</h3></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Event</th><th>Source</th><th>Details</th></tr></thead>
                <tbody>
                  {blockedEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="mono">{new Date(ev.timestamp).toLocaleString()}</td>
                      <td className="mono">{ev.eventType}</td>
                      <td className="mono">{ev.source}</td>
                      <td className="mono muted" style={{ fontSize: 11 }}>{JSON.stringify(ev.details)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === 'credentials' && (
        <>
          <div className="alert info" style={{ marginTop: 14 }}>{keyDisclosure}</div>
          <div className="card">
            <div className="card-header"><h3 className="card-title">Credential Vault Status ({credentials.length})</h3></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Integration</th><th>Masked ID</th><th>Key Ver</th><th>Health</th><th>Expires</th></tr></thead>
                <tbody>
                  {credentials.map((c) => (
                    <tr key={c.id}>
                      <td>{c.providerName}</td>
                      <td className="mono">{c.maskedIdentifier}</td>
                      <td className="mono">{c.keyVersion}</td>
                      <td><span className={`badge ${stateBadge(c.healthState)}`}>{c.healthState}</span></td>
                      <td className="mono">{c.expiresAt ? new Date(c.expiresAt).toLocaleDateString() : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header"><h3 className="card-title">Scoped Credential Access Audit ({accessAudits.length})</h3></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Credential ID</th><th>Service</th><th>Purpose</th><th>Decision</th><th>Result</th></tr></thead>
                <tbody>
                  {accessAudits.map((a) => (
                    <tr key={a.id}>
                      <td className="mono">{new Date(a.createdAt).toLocaleString()}</td>
                      <td className="mono">{a.credentialId}</td>
                      <td className="mono">{a.requestingService}</td>
                      <td className="muted">{a.accessPurpose}</td>
                      <td><span className={`badge ${stateBadge(a.authorizationDecision)}`}>{a.authorizationDecision}</span></td>
                      <td><span className={`badge ${stateBadge(a.result)}`}>{a.result}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header"><h3 className="card-title">Lifecycle & Rotation History ({credHistory.length})</h3></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Integration</th><th>Action</th><th>Key Ver</th><th>Note</th></tr></thead>
                <tbody>
                  {credHistory.slice(0, 25).map((h) => (
                    <tr key={h.id}>
                      <td className="mono">{new Date(h.createdAt).toLocaleString()}</td>
                      <td className="mono">{h.integrationId}</td>
                      <td className="mono">{h.action}</td>
                      <td className="mono">{h.keyVersion ?? '—'}</td>
                      <td className="muted">{h.note ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === 'skills' && (
        <>
          <div className="alert info" style={{ marginTop: 14 }}>
            Policy: <strong>declarative_prompt_only_no_docker</strong> • Executable third-party skills remain permanently disabled ({disabledExecCount} blocked). No Docker or child-process sandbox claims.
          </div>
          <div className="card">
            <div className="card-header"><h3 className="card-title">Registered GitHub AI Skills ({skills.length})</h3></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Skill</th><th>Commit</th><th>License</th><th>Mode</th><th>Security Status</th></tr></thead>
                <tbody>
                  {skills.map((s) => (
                    <tr key={s.id}>
                      <td><strong>{s.skillName}</strong></td>
                      <td className="mono">{s.pinnedCommit.slice(0, 10)}</td>
                      <td className="mono">{s.license}</td>
                      <td className="mono">{s.executionMode}</td>
                      <td><span className={`badge ${s.securityStatus === 'inspected_safe_declarative' ? 'ok' : 'err'}`}>{s.securityStatus}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header"><h3 className="card-title">Skill & Prompt-Injection Events ({skillEvents.length})</h3></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Event</th><th>Details</th></tr></thead>
                <tbody>
                  {skillEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="mono">{new Date(ev.timestamp).toLocaleString()}</td>
                      <td className="mono">{ev.eventType}</td>
                      <td className="mono muted" style={{ fontSize: 11 }}>{JSON.stringify(ev.details)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header"><h3 className="card-title">Recent Skill Executions ({skillExecutions.length})</h3></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Skill</th><th>Provider</th><th>Status</th></tr></thead>
                <tbody>
                  {skillExecutions.slice(0, 20).map((ex) => (
                    <tr key={ex.id}>
                      <td className="mono">{new Date(ex.executedAt).toLocaleString()}</td>
                      <td className="mono">{ex.skillId.slice(0, 8)}</td>
                      <td className="mono">{ex.providerId}</td>
                      <td className="mono">{ex.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === 'workers' && (
        <>
          <div className="card" style={{ marginTop: 14 }}>
            <div className="card-header"><h3 className="card-title">Registered Cloud Worker Identities ({workers.length})</h3></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Worker ID</th><th>Environment</th><th>FFmpeg</th><th>Capabilities</th><th>Last Seen</th></tr></thead>
                <tbody>
                  {workers.map((w) => (
                    <tr key={w.workerId}>
                      <td className="mono">{w.workerId}</td>
                      <td className="mono">{w.environment}</td>
                      <td className="mono">{w.ffmpegVersion ?? 'none'}</td>
                      <td className="mono">{w.capabilities.join(', ')}</td>
                      <td className="mono">{new Date(w.lastSeenAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Owner Sessions ({sessions.length})</h3>
              <button type="button" className="btn danger" disabled={busy} onClick={() => void handleRevokeOthers()}>
                Revoke All Other Sessions
              </button>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>IP</th><th>Created</th><th>Expires</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {sessions.map((s) => (
                    <tr key={s.id}>
                      <td className="mono">{s.ipAddress ?? '—'} {s.isCurrent ? '(current)' : ''}</td>
                      <td className="mono">{new Date(s.createdAt).toLocaleString()}</td>
                      <td className="mono">{new Date(s.expiresAt).toLocaleString()}</td>
                      <td><span className={`badge ${s.revokedAt ? 'err' : 'ok'}`}>{s.revokedAt ? 'REVOKED' : 'ACTIVE'}</span></td>
                      <td>
                        {!s.revokedAt && !s.isCurrent && (
                          <button type="button" className="btn danger" disabled={busy} onClick={() => void handleRevokeSession(s.id)}>
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header"><h3 className="card-title">Worker & Lease Security Events ({workerEvents.length})</h3></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Event</th><th>Source</th><th>Details</th></tr></thead>
                <tbody>
                  {workerEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="mono">{new Date(ev.timestamp).toLocaleString()}</td>
                      <td className="mono">{ev.eventType}</td>
                      <td className="mono">{ev.source}</td>
                      <td className="mono muted" style={{ fontSize: 11 }}>{JSON.stringify(ev.details)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === 'incident' && (
        <>
          <div className="card" style={{ marginTop: 14 }}>
            <div className="card-header">
              <h3 className="card-title">Emergency Security Mode</h3>
              <span className={`badge ${emergency?.active ? 'err' : 'ok'}`}>
                {emergency?.active ? 'ACTIVE — SYSTEM LOCKED' : 'STANDBY — NORMAL'}
              </span>
            </div>
            {!emergency?.active ? (
              <div className="form-grid" style={{ alignItems: 'end' }}>
                <div className="field">
                  <label>Reason for Activation (min 5 chars)</label>
                  <input
                    value={emergencyReason}
                    onChange={(e) => setEmergencyReason(e.target.value)}
                    placeholder="e.g., Suspicious OAuth activity detected"
                  />
                </div>
                <div className="field">
                  <label>In-Progress Job Policy</label>
                  <select value={emergencyPolicy} onChange={(e) => setEmergencyPolicy(e.target.value as typeof emergencyPolicy)}>
                    <option value="checkpoint_and_pause">checkpoint_and_pause</option>
                    <option value="cancel_queued">cancel_queued</option>
                  </select>
                </div>
                <button
                  type="button"
                  className="btn danger"
                  disabled={busy || emergencyReason.trim().length < 5}
                  onClick={() => void handleActivateEmergency()}
                >
                  <ShieldAlert size={13} /> Activate Emergency Mode
                </button>
              </div>
            ) : (
              <div className="form-grid" style={{ alignItems: 'end' }}>
                <div className="field">
                  <label>Type exactly: <code className="mono">{EMERGENCY_RECOVERY_CONFIRM_PHRASE}</code></label>
                  <input value={recoveryPhrase} onChange={(e) => setRecoveryPhrase(e.target.value)} />
                </div>
                <div className="field">
                  <label>Recovery Verification Note</label>
                  <input value={recoveryNote} onChange={(e) => setRecoveryNote(e.target.value)} placeholder="Keys rotated & sessions audited" />
                </div>
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy || recoveryPhrase.trim() !== EMERGENCY_RECOVERY_CONFIRM_PHRASE || recoveryNote.trim().length < 5}
                  onClick={() => void handleRecoverEmergency()}
                >
                  <ShieldCheck size={13} /> Recover Normal Operation
                </button>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Deterministic Threat Alerts ({alerts.length})</h3>
              <button type="button" className="btn primary" disabled={busy} onClick={() => void handleEvaluateAlerts()}>
                <Activity size={13} /> Evaluate Rules Now
              </button>
            </div>
            {alerts.length === 0 ? (
              <p className="muted">No deterministic threat alerts recorded yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Severity</th><th>Rule</th><th>Count</th><th>Summary</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>
                    {alerts.map((a) => (
                      <tr key={a.id}>
                        <td><span className={`badge ${stateBadge(a.severity)}`}>{a.severity}</span></td>
                        <td className="mono">{a.ruleId}</td>
                        <td className="mono">{a.occurrenceCount}</td>
                        <td>{a.summary}</td>
                        <td><span className={`badge ${stateBadge(a.status)}`}>{a.status}</span></td>
                        <td>
                          <div className="row-actions">
                            {a.status === 'open' && (
                              <button type="button" className="btn" disabled={busy} onClick={() => void handleAlertStatus(a.id, 'acknowledged')}>Ack</button>
                            )}
                            {a.status !== 'resolved' && (
                              <button type="button" className="btn" disabled={busy} onClick={() => void handleAlertStatus(a.id, 'resolved')}>Resolve</button>
                            )}
                          </div>
                        </td>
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
