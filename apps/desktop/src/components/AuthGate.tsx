import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Edit3, RefreshCw, Save, Server, ShieldAlert } from 'lucide-react';
import type { CloudHealthDiagnostics, UserSummary } from '@autotube/shared';
import logoSvg from '../../assets/branding/logo.svg';
import { apiClient, setApiBaseUrl, verifyCloudHealth } from '../apiClient';

interface AuthGateProps {
  apiUrl: string;
  allowInsecureLocalhost: boolean;
  lastVerifiedAt: string | null;
  healthDiag: CloudHealthDiagnostics | null;
  initialized: boolean;
  onConfigSaved: (nextUrl: string, diag: CloudHealthDiagnostics) => Promise<void>;
  onRetryHealth: () => Promise<void>;
  onAuthenticated: (user: UserSummary) => void;
}

function statusPillClass(state: string): string {
  if (state === 'CONNECTED' || state === 'CONFIGURED') return 'ok';
  if (state === 'NOT_CONFIGURED' || state === 'UNKNOWN') return 'warn';
  return 'err';
}

export function AuthGate({
  apiUrl,
  allowInsecureLocalhost,
  lastVerifiedAt,
  healthDiag,
  initialized,
  onConfigSaved,
  onRetryHealth,
  onAuthenticated
}: AuthGateProps) {
  const [serverInput, setServerInput] = useState(apiUrl);
  const [editing, setEditing] = useState(!apiUrl);
  const [pendingConfirmHost, setPendingConfirmHost] = useState<string | null>(null);
  const [previewDiag, setPreviewDiag] = useState<CloudHealthDiagnostics | null>(null);
  const [checking, setChecking] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [bootstrapToken, setBootstrapToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setServerInput(apiUrl);
    if (!apiUrl) setEditing(true);
  }, [apiUrl]);

  const activeDiag = previewDiag ?? healthDiag;
  const isApiHealthy = Boolean(
    apiUrl &&
      !editing &&
      healthDiag &&
      healthDiag.healthy &&
      healthDiag.cloudApiState === 'CONNECTED' &&
      healthDiag.databaseState === 'CONNECTED'
  );

  function extractHostname(raw: string): string | null {
    try {
      return new URL(raw.trim()).hostname.toLowerCase();
    } catch {
      return null;
    }
  }

  async function handleVerifyEndpoint() {
    setError(null);
    setNotice(null);
    setChecking(true);
    try {
      const diag = await verifyCloudHealth(serverInput.trim());
      setPreviewDiag(diag);
      if (diag.healthy) {
        setNotice(`Verified autotube-cloud-api v${diag.apiVersion ?? 'unknown'} cleanly. Click Save Configuration to activate.`);
      } else {
        setError(diag.errorMessage ?? 'Cloud API health verification failed.');
      }
    } finally {
      setChecking(false);
    }
  }

  async function commitSaveUrl(forceConfirmed = false) {
    setError(null);
    setNotice(null);
    const oldHost = apiUrl ? extractHostname(apiUrl) : null;
    const newHost = extractHostname(serverInput);

    if (oldHost && newHost && oldHost !== newHost && !forceConfirmed) {
      setPendingConfirmHost(newHost);
      return;
    }

    setChecking(true);
    try {
      const saved = await setApiBaseUrl(serverInput.trim());
      if (!saved.ok) {
        setError(saved.errorMessage ?? 'Invalid Cloud API URL.');
        setPendingConfirmHost(null);
        return;
      }
      const diag = await verifyCloudHealth(saved.apiBaseUrl);
      setPreviewDiag(null);
      setPendingConfirmHost(null);
      setEditing(false);
      if (saved.tokenCleared) {
        setNotice(`Switched Cloud API endpoint to ${saved.apiBaseUrl}. Previous session tokens were cleared for security.`);
      }
      await onConfigSaved(saved.apiBaseUrl, diag);
    } finally {
      setChecking(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isApiHealthy) {
      setError('Sign-in is disabled until a valid HTTPS Cloud API endpoint passes health verification.');
      return;
    }
    setError(null);
    setSubmitting(true);
    const submittedPassword = password;
    try {
      const res = initialized
        ? await apiClient.login({ email: email.trim(), password: submittedPassword })
        : await apiClient.bootstrapOwner({
            email: email.trim(),
            password: submittedPassword,
            displayName: displayName.trim() || undefined,
            bootstrapToken: bootstrapToken.trim()
          });
      setPassword('');
      setBootstrapToken('');
      if (window.autotubeDesktop?.completeOnboarding) {
        await window.autotubeDesktop.completeOnboarding();
      }
      onAuthenticated(res.user);
    } catch (err) {
      // Never retain password after failed attempt; preserve email for convenience
      setPassword('');
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card" style={{ maxWidth: 560 }}>
        <div className="brand-header" style={{ paddingLeft: 0 }}>
          <img
            src={logoSvg}
            alt="AutoTube AI logo"
            style={{ width: 44, height: 44, borderRadius: 10, display: 'block', flexShrink: 0 }}
          />
          <div>
            <div className="brand-title">AUTOTUBE AI</div>
            <div className="brand-sub">Autonomous YouTube Intelligence &amp; Video Production • v0.1.0</div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
          <span className={`badge ${apiUrl ? 'ok' : 'warn'}`}>
            {apiUrl && <CheckCircle2 size={11} />} 1. Cloud Setup
          </span>
          <span className={`badge ${isApiHealthy ? 'ok' : 'warn'}`}>
            {isApiHealthy && <CheckCircle2 size={11} />} 2. Verify Health
          </span>
          <span className="badge">3. Owner Auth</span>
        </div>

        {/* Startup Connectivity Status Dashboard */}
        <div className="card" style={{ marginBottom: 14, padding: 12, background: 'var(--bg-root)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="mono muted" style={{ fontSize: 11 }}>CLOUD API</span>
              <span className={`badge ${statusPillClass(activeDiag?.cloudApiState ?? (apiUrl ? 'UNKNOWN' : 'NOT_CONFIGURED'))}`}>
                {activeDiag?.cloudApiState ?? (apiUrl ? 'UNKNOWN' : 'NOT_CONFIGURED')}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="mono muted" style={{ fontSize: 11 }}>DATABASE</span>
              <span className={`badge ${statusPillClass(activeDiag?.databaseState ?? 'UNKNOWN')}`}>
                {activeDiag?.databaseState ?? 'UNKNOWN'}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="mono muted" style={{ fontSize: 11 }}>WORKER</span>
              <span className={`badge ${statusPillClass(activeDiag?.workerState ?? 'UNKNOWN')}`}>
                {activeDiag?.workerState ?? 'UNKNOWN'}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="mono muted" style={{ fontSize: 11 }}>SCHEDULER</span>
              <span className={`badge ${statusPillClass(activeDiag?.schedulerState ?? 'UNKNOWN')}`}>
                {activeDiag?.schedulerState ?? 'UNKNOWN'}
              </span>
            </div>
          </div>
          {(activeDiag?.apiVersion || lastVerifiedAt) && (
            <div className="mono muted" style={{ fontSize: 11, marginTop: 8 }}>
              API Version: {activeDiag?.apiVersion ?? '—'} • Last Verified:{' '}
              {lastVerifiedAt ? new Date(lastVerifiedAt).toLocaleString() : 'Never'}
            </div>
          )}
        </div>

        {/* Cloud Configuration Box */}
        <div className="card" style={{ marginBottom: 16, padding: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontWeight: 600, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Server size={14} /> Cloud API Configuration
            </span>
            {apiUrl && !editing && (
              <button type="button" className="btn" onClick={() => setEditing(true)}>
                <Edit3 size={12} /> Configure Cloud API
              </button>
            )}
          </div>

          {!apiUrl && (
            <div className="alert info" style={{ marginBottom: 10 }}>
              <strong>CLOUD API NOT CONFIGURED.</strong> Enter your deployed HTTPS AutoTube API URL (illustrative example: <code className="mono">https://api.example.com</code>). Production never falls back to localhost.
            </div>
          )}

          {editing ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <div className="field">
                <label>
                  Deployed Cloud API URL {allowInsecureLocalhost ? '(dev localhost HTTP explicitly enabled)' : '(HTTPS required)'}
                </label>
                <input
                  value={serverInput}
                  onChange={(e) => {
                    setServerInput(e.target.value);
                    setPendingConfirmHost(null);
                  }}
                  placeholder="https://api.example.com"
                />
              </div>

              {pendingConfirmHost && (
                <div className="alert err" style={{ marginBottom: 4 }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 600 }}>
                    <AlertTriangle size={14} /> Confirm Hostname Change
                  </div>
                  <div style={{ marginTop: 4, fontSize: 12 }}>
                    Switch Cloud API host to <code className="mono">{pendingConfirmHost}</code>? Stored auth tokens for the previous host will be cleared immediately.
                  </div>
                  <div className="row-actions" style={{ marginTop: 8 }}>
                    <button type="button" className="btn primary" disabled={checking} onClick={() => void commitSaveUrl(true)}>
                      Confirm &amp; Save
                    </button>
                    <button type="button" className="btn" onClick={() => setPendingConfirmHost(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="row-actions">
                <button type="button" className="btn" disabled={checking} onClick={() => void handleVerifyEndpoint()}>
                  <RefreshCw size={13} /> {checking ? 'Verifying...' : 'Verify Connection'}
                </button>
                <button type="button" className="btn primary" disabled={checking} onClick={() => void commitSaveUrl(false)}>
                  <Save size={13} /> Save Configuration
                </button>
                {apiUrl && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setServerInput(apiUrl);
                      setPreviewDiag(null);
                      setPendingConfirmHost(null);
                      setEditing(false);
                    }}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span className="mono" style={{ wordBreak: 'break-all' }}>{apiUrl}</span>
              <button type="button" className="btn" disabled={checking} onClick={() => void onRetryHealth()}>
                <RefreshCw size={13} /> Retry
              </button>
            </div>
          )}
        </div>

        {notice && <div className="alert info">{notice}</div>}
        {(error || (activeDiag && !activeDiag.healthy && activeDiag.errorMessage)) && (
          <div className="alert err">
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 600 }}>
              <ShieldAlert size={14} /> {activeDiag?.errorCode ?? 'CONFIGURATION_ERROR'}
            </div>
            <div style={{ marginTop: 4 }}>{error ?? activeDiag?.errorMessage}</div>
          </div>
        )}

        <h2 style={{ fontSize: 17, margin: '0 0 6px' }}>
          {initialized ? 'Owner Sign In' : 'Initialize Owner Account'}
        </h2>
        <p className="muted" style={{ margin: '0 0 14px', fontSize: 12 }}>
          The desktop app never runs a local production backend or hidden renderer. Sign-in stays disabled until a verified Cloud API is healthy.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: 12 }}>
          {!initialized && (
            <>
              <div className="field">
                <label>Provisioning Token (OWNER_BOOTSTRAP_SECRET)</label>
                <input
                  type="password"
                  required
                  disabled={!isApiHealthy || submitting}
                  value={bootstrapToken}
                  onChange={(e) => setBootstrapToken(e.target.value)}
                  placeholder="Server provisioning token"
                />
              </div>
              <div className="field">
                <label>Owner Name (optional)</label>
                <input
                  disabled={!isApiHealthy || submitting}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Channel Owner"
                />
              </div>
            </>
          )}
          <div className="field">
            <label>Email</label>
            <input
              type="email"
              required
              disabled={!isApiHealthy || submitting}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@example.com"
            />
          </div>
          <div className="field">
            <label>Password</label>
            <input
              type="password"
              required
              minLength={initialized ? 1 : 12}
              disabled={!isApiHealthy || submitting}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={initialized ? 'Enter password' : 'Minimum 12 characters'}
            />
          </div>
          <button type="submit" className="btn primary" disabled={!isApiHealthy || submitting}>
            {submitting ? 'Authenticating...' : initialized ? 'Sign In' : 'Create Owner Account'}
          </button>
        </form>
      </div>
    </div>
  );
}
