import { useState, type FormEvent } from 'react';
import { Server, RefreshCw, CheckCircle2 } from 'lucide-react';
import type { HealthStatusResponse, UserSummary } from '@autotube/shared';
import logoSvg from '../../assets/branding/logo.svg';
import { apiClient, setApiBaseUrl } from '../apiClient';

interface AuthGateProps {
  apiUrl: string;
  health: HealthStatusResponse | null;
  healthError: string | null;
  initialized: boolean;
  onApiUrlChanged: (nextUrl: string) => Promise<void>;
  onAuthenticated: (user: UserSummary) => void;
}

export function AuthGate({
  apiUrl,
  health,
  healthError,
  initialized,
  onApiUrlChanged,
  onAuthenticated
}: AuthGateProps) {
  const [serverInput, setServerInput] = useState(apiUrl);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [bootstrapToken, setBootstrapToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSaveServer() {
    setError(null);
    try {
      const saved = await setApiBaseUrl(serverInput);
      await onApiUrlChanged(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid API URL');
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = initialized
        ? await apiClient.login({ email, password })
        : await apiClient.bootstrapOwner({
            email,
            password,
            displayName: displayName.trim() || undefined,
            bootstrapToken: bootstrapToken.trim()
          });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="brand-header" style={{ paddingLeft: 0 }}>
          <img
            src={logoSvg}
            alt="AutoTube AI logo"
            style={{ width: 42, height: 42, borderRadius: 10, display: 'block', flexShrink: 0 }}
          />
          <div>
            <div className="brand-title">AUTOTUBE AI</div>
            <div className="brand-sub">Autonomous YouTube Intelligence &amp; Video Production • v0.1.0</div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
          <span className="badge accent">1. Configure Cloud API</span>
          <span className={`badge ${health?.database.connected ? 'ok' : 'warn'}`}>
            {health?.database.connected && <CheckCircle2 size={11} />} 2. Verify Connection
          </span>
          <span className="badge">3. Owner Auth</span>
        </div>

        <div className="card" style={{ marginBottom: 16, padding: 12 }}>
          <div className="field">
            <label>Cloud API Endpoint</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                value={serverInput}
                onChange={(e) => setServerInput(e.target.value)}
                placeholder="http://127.0.0.1:4000"
                style={{ flex: 1 }}
              />
              <button type="button" className="btn" onClick={() => void handleSaveServer()}>
                <RefreshCw size={14} /> Check
              </button>
            </div>
          </div>
          <div style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center' }}>
            <Server size={14} className="muted" />
            {health ? (
              <span className={`badge ${health.database.connected ? 'ok' : 'err'}`}>
                API {health.status.toUpperCase()} • DB: {health.database.driver} (
                {health.database.connected ? 'connected' : 'disconnected'})
              </span>
            ) : (
              <span className="badge err">API Unreachable{healthError ? `: ${healthError}` : ''}</span>
            )}
          </div>
        </div>

        <h2 style={{ fontSize: 17, margin: '0 0 6px' }}>
          {initialized ? 'Owner Sign In' : 'Initialize Owner Account'}
        </h2>
        <p className="muted" style={{ margin: '0 0 16px', fontSize: 13 }}>
          {initialized
            ? 'Authenticate against your AutoTube Cloud API to manage channels and automation. The desktop app never runs a local production backend or hidden local renderer.'
            : 'Create the single V1 primary owner account. Password requires at least 12 characters.'}
        </p>

        {error && <div className="alert err">{error}</div>}

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: 12 }}>
          {!initialized && (
            <>
              <div className="field">
                <label>Provisioning Token (OWNER_BOOTSTRAP_SECRET)</label>
                <input
                  type="password"
                  required
                  value={bootstrapToken}
                  onChange={(e) => setBootstrapToken(e.target.value)}
                  placeholder="Server provisioning token"
                />
              </div>
              <div className="field">
                <label>Owner Name (optional)</label>
                <input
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
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={initialized ? 'Enter password' : 'Minimum 12 characters'}
            />
          </div>
          <button
            type="submit"
            className="btn primary"
            disabled={submitting || !health?.database.connected}
            style={{ justifyContent: 'center', marginTop: 4 }}
          >
            {submitting ? 'Verifying...' : initialized ? 'Sign In' : 'Create Owner Account'}
          </button>
        </form>
      </div>
    </div>
  );
}
