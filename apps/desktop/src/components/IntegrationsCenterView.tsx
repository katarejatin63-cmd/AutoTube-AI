import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import {
  Activity,
  CheckCircle2,
  Coins,
  ExternalLink,
  GitBranch,
  History,
  KeyRound,
  Layers,
  Lock,
  RefreshCw,
  Shield,
  Trash2,
  Upload
} from 'lucide-react';
import type {
  CredentialHistoryRecord,
  FeatureDependencyDefinition,
  InfrastructureSecretStatus,
  IntegrationCatalogueEntry,
  ProviderSelectionPolicyRecord,
  ProviderSwitchEventRecord,
  SecurityEventRecord,
  StoredCredentialSummary
} from '@autotube/shared';
import { apiClient, openOfficialProviderUrl } from '../apiClient';

type CenterTab =
  | 'catalogue'
  | 'vault'
  | 'health'
  | 'failover'
  | 'history'
  | 'dependencies'
  | 'audit'
  | 'pricing';

function stateBadge(state: string): string {
  if (state === 'CONNECTED' || state === 'NOT_REQUIRED' || state === 'READY') return 'ok';
  if (state === 'CONFIGURED_UNVERIFIED' || state === 'REQUIRES_AUTHORIZATION' || state === 'NOT_CONFIGURED') return 'warn';
  if (state === 'INVALID_CREDENTIAL' || state === 'EXPIRED' || state === 'REVOKED' || state === 'BLOCKED_BY_POLICY' || state === 'QUOTA_EXHAUSTED' || state === 'BLOCKED') return 'err';
  return 'accent';
}

function pricingBadge(pricing: string): string {
  if (pricing === 'VERIFIED_FREE' || pricing === 'FREE_WITH_LIMITS') return 'ok';
  if (pricing === 'PAID' || pricing === 'UNKNOWN' || pricing === 'UNAVAILABLE') return 'err';
  return 'warn';
}

export function IntegrationsCenterView() {
  const [tab, setTab] = useState<CenterTab>('catalogue');
  const [catalogue, setCatalogue] = useState<IntegrationCatalogueEntry[]>([]);
  const [manifestValid, setManifestValid] = useState(true);
  const [credentials, setCredentials] = useState<StoredCredentialSummary[]>([]);
  const [infrastructure, setInfrastructure] = useState<InfrastructureSecretStatus[]>([]);
  const [dependencies, setDependencies] = useState<Array<{
    featureKey: string;
    label: string;
    description: string;
    status: string;
    missingIntegrations: string[];
    requiredStates: Array<{ integrationId: string; state: string }>;
    optionalStates: Array<{ integrationId: string; state: string }>;
  }>>([]);
  const [dependencyMap, setDependencyMap] = useState<FeatureDependencyDefinition[]>([]);
  const [credentialHistory, setCredentialHistory] = useState<CredentialHistoryRecord[]>([]);
  const [switchEvents, setSwitchEvents] = useState<ProviderSwitchEventRecord[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEventRecord[]>([]);
  const [policies, setPolicies] = useState<ProviderSelectionPolicyRecord[]>([]);
  const [pricingRows, setPricingRows] = useState<Array<{
    id: string;
    name: string;
    category: string;
    pricingClassification: string;
    lastPricingVerifiedDate: string;
    freeQuota: string;
    billingRequirements: string;
    automaticOverageRisk: string;
    accountEligibilityNote: string;
    permittedUnderZeroCostPolicy: boolean;
  }>>([]);

  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [secretInputMap, setSecretInputMap] = useState<Record<string, { apiKey?: string; clientId?: string; clientSecret?: string; expiresAt?: string }>>({});
  const [rotateKeyHex, setRotateKeyHex] = useState('');
  const [rotateKeyVersion, setRotateKeyVersion] = useState('k2');
  const [selectedFeature, setSelectedFeature] = useState('ai_script_generation');
  const [policyPrimary, setPolicyPrimary] = useState('');
  const [policyBackups, setPolicyBackups] = useState('');
  const [policyAllowed, setPolicyAllowed] = useState('');
  const [policyAutoFailover, setPolicyAutoFailover] = useState(false);
  const [policyPrivacy, setPolicyPrivacy] = useState<'zero_external_data' | 'no_training_preferred' | 'standard_free_tier'>('zero_external_data');
  const [policyMaxRetries, setPolicyMaxRetries] = useState(2);
  const [resolveResult, setResolveResult] = useState<{
    selectedProviderId: string | null;
    blockedReason: string | null;
    checks: Array<{ providerId: string; eligible: boolean; reason: string; pricing: string }>;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [catRes, vaultRes, healthRes, histRes, selRes, priceRes] = await Promise.all([
        apiClient.getIntegrationCatalogue(),
        apiClient.getCredentialVault(),
        apiClient.getIntegrationHealth(),
        apiClient.getIntegrationHistory(),
        apiClient.listProviderSelectionPolicies(),
        apiClient.getIntegrationPricing()
      ]);
      setCatalogue(catRes.catalogue);
      setDependencyMap(catRes.dependencyMap);
      setManifestValid(catRes.manifestValidation.valid);
      setCredentials(vaultRes.credentials);
      setInfrastructure(vaultRes.infrastructure);
      setDependencies(healthRes.dependencies);
      setCredentialHistory(histRes.credentialHistory);
      setSwitchEvents(histRes.switchEvents);
      setSecurityEvents(histRes.securityEvents);
      setPolicies(selRes.policies);
      setPricingRows(priceRes.providers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Integrations & Credential Center');
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const existing = policies.find((p) => p.featureKey === selectedFeature);
    if (existing) {
      setPolicyPrimary(existing.primaryProviderId ?? '');
      setPolicyBackups(existing.backupProviders.join(', '));
      setPolicyAllowed(existing.allowedProviders.join(', '));
      setPolicyAutoFailover(existing.automaticFailover);
      setPolicyPrivacy(existing.privacyRequirement);
      setPolicyMaxRetries(existing.maxRetries);
    } else {
      setPolicyPrimary('');
      setPolicyBackups('');
      setPolicyAllowed('');
      setPolicyAutoFailover(false);
      setPolicyPrivacy('zero_external_data');
      setPolicyMaxRetries(2);
    }
  }, [selectedFeature, policies]);

  async function handleSaveSecret(entry: IntegrationCatalogueEntry) {
    const draft = secretInputMap[entry.id] ?? {};
    const existing = credentials.find((c) => c.integrationId === entry.id);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await apiClient.storeCredential(
        entry.id,
        {
          apiKey: draft.apiKey || undefined,
          clientId: draft.clientId || undefined,
          clientSecret: draft.clientSecret || undefined,
          expiresAt: draft.expiresAt ? new Date(draft.expiresAt).toISOString() : undefined,
          expectedVersionNumber: existing?.versionNumber,
          ownerAuthorized: true
        },
        Boolean(existing)
      );
      // Clear sensitive input immediately from React state
      setSecretInputMap((prev) => ({ ...prev, [entry.id]: {} }));
      setNotice(`Encrypted and stored credential for ${entry.name} (${saved.credential.maskedIdentifier}, version ${saved.credential.keyVersion}).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to store credential');
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadFile(entry: IntegrationCatalogueEntry, e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !entry.supportedUploadFormat) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      const contentBase64 = btoa(binary);
      const existing = credentials.find((c) => c.integrationId === entry.id);
      const res = await apiClient.uploadCredentialFile(entry.id, {
        filename: file.name,
        format: entry.supportedUploadFormat,
        contentBase64,
        expectedVersionNumber: existing?.versionNumber
      });
      setNotice(`Imported ${file.name} securely (raw file retained: ${String(res.rawFileRetained)}). Masked: ${res.credential.maskedIdentifier}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Credential JSON import rejected');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(integrationId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.verifyCredential(integrationId);
      setNotice(`Health probe for ${integrationId}: ${res.credential.healthState} (${res.credential.lastErrorMessage ?? 'OK'}).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect(integrationId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiClient.disconnectCredential(integrationId);
      setNotice(`Disconnected and cleared stored secret for ${integrationId}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disconnect credential');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(integrationId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiClient.deleteCredential(integrationId);
      setNotice(`Deleted stored credential for ${integrationId}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete credential');
    } finally {
      setBusy(false);
    }
  }

  async function handleRotateKey() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const keyHex = rotateKeyHex.trim();
    const version = rotateKeyVersion.trim();
    setRotateKeyHex('');
    try {
      const res = await apiClient.rotateVaultKey({ newKeyHex: keyHex, newKeyVersion: version });
      setNotice(`Vault key rotated to ${res.newKeyVersion}: ${res.rotatedCount} rotated, ${res.failedIds.length} failed.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Key rotation failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePolicy() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiClient.saveProviderSelectionPolicy(selectedFeature, {
        primaryProviderId: policyPrimary.trim() || null,
        backupProviders: policyBackups.split(',').map((s) => s.trim()).filter(Boolean),
        allowedProviders: policyAllowed.split(',').map((s) => s.trim()).filter(Boolean),
        priorityOrder: policyBackups.split(',').map((s) => s.trim()).filter(Boolean),
        automaticFailover: policyAutoFailover,
        maxRetries: policyMaxRetries,
        privacyRequirement: policyPrivacy
      });
      setNotice(`Saved zero-cost provider selection policy for "${selectedFeature}".`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Policy rejected');
    } finally {
      setBusy(false);
    }
  }

  async function handleResolveProvider() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.resolveProviderSelection(selectedFeature, {
        reason: 'Owner manual evaluation from Integrations Center'
      });
      setResolveResult(res);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No eligible free provider available');
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  const categories = ['all', ...Array.from(new Set(catalogue.map((e) => e.category)))];
  const filteredCatalogue = categoryFilter === 'all' ? catalogue : catalogue.filter((e) => e.category === categoryFilter);

  return (
    <div>
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">INTEGRATIONS & CREDENTIALS — Zero-Cost Credential Center</h3>
            <div className="muted" style={{ fontSize: 12 }}>
              Allowlisted official links only • Key-versioned AES-256-GCM vault • Infrastructure secrets strictly read-only • INR 0 spending cap enforced.
            </div>
          </div>
          <div className="row-actions">
            <span className={`badge ${manifestValid ? 'ok' : 'err'}`}>
              Manifest: {manifestValid ? 'ALLOWLIST VERIFIED' : 'INVALID'}
            </span>
            <button type="button" className="btn" onClick={() => void loadAll()}>
              <RefreshCw size={13} /> Refresh
            </button>
          </div>
        </div>

        {notice && <div className="alert info">{notice}</div>}
        {error && <div className="alert err">{error}</div>}

        <div className="row-actions">
          {([
            ['catalogue', 'Integration Catalogue', Layers],
            ['vault', 'Credential Vault', KeyRound],
            ['health', 'Connection Health', Activity],
            ['failover', 'Automatic Failover', GitBranch],
            ['history', 'Credential History', History],
            ['dependencies', 'Feature Dependencies', CheckCircle2],
            ['audit', 'Security Audit', Shield],
            ['pricing', 'Pricing & Quotas', Coins]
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

      {tab === 'catalogue' && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Allowlisted Integration Catalogue ({filteredCatalogue.length})</h3>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              style={{
                background: 'var(--bg-root)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 7,
                color: 'var(--text-primary)',
                padding: '6px 10px'
              }}
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <div style={{ display: 'grid', gap: 12 }}>
            {filteredCatalogue.map((entry) => {
              const stored = credentials.find((c) => c.integrationId === entry.id);
              const blockedByCost = entry.pricingClassification === 'PAID' || entry.pricingClassification === 'UNKNOWN';
              const isEditable = entry.secretKind !== 'infrastructure_secret' && entry.secretKind !== 'no_secret_required' && !blockedByCost;
              const draft = secretInputMap[entry.id] ?? {};

              return (
                <div key={entry.id} className="card" style={{ background: 'var(--bg-root)', marginTop: 0 }}>
                  <div className="card-header">
                    <div>
                      <strong>{entry.name}</strong>
                      <div className="row-actions" style={{ marginTop: 5 }}>
                        <span className="badge mono">{entry.category}</span>
                        <span className={`badge ${pricingBadge(entry.pricingClassification)}`}>
                          {entry.pricingClassification}
                        </span>
                        <span className={`badge ${stateBadge(stored?.healthState ?? (entry.secretKind === 'no_secret_required' ? 'NOT_REQUIRED' : blockedByCost ? 'BLOCKED_BY_POLICY' : 'NOT_CONFIGURED'))}`}>
                          {stored?.healthState ?? (entry.secretKind === 'no_secret_required' ? 'NOT_REQUIRED' : blockedByCost ? 'BLOCKED_BY_POLICY' : entry.secretKind === 'infrastructure_secret' ? 'ENV_ONLY' : 'NOT_CONFIGURED')}
                        </span>
                        {stored && <span className="badge mono">{stored.maskedIdentifier} (v:{stored.keyVersion})</span>}
                      </div>
                    </div>
                  </div>

                  <p className="muted" style={{ margin: '6px 0', fontSize: 13 }}>{entry.whyNeeded}</p>
                  <div className="mono muted" style={{ fontSize: 11, marginBottom: 8 }}>
                    Features: {entry.dependentFeatures.join(', ')} • Free Quota: {entry.freeQuota} • Last Verified: {entry.lastPricingVerifiedDate}
                  </div>
                  <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
                    <strong>Restrictions:</strong> {entry.usageRestrictions} | <strong>Billing:</strong> {entry.billingRequirements}
                  </div>

                  <div className="row-actions" style={{ marginBottom: 10 }}>
                    <button type="button" className="btn" onClick={() => void openOfficialProviderUrl(entry.officialLinks.getCredentials.url)}>
                      <ExternalLink size={12} /> Get Credentials
                    </button>
                    <button type="button" className="btn" onClick={() => void openOfficialProviderUrl(entry.officialLinks.documentation.url)}>
                      <ExternalLink size={12} /> Documentation
                    </button>
                    <button type="button" className="btn" onClick={() => void openOfficialProviderUrl(entry.officialLinks.pricing.url)}>
                      <ExternalLink size={12} /> Pricing
                    </button>
                    {entry.officialLinks.termsAndPrivacy.map((link) => (
                      <button
                        key={link.url}
                        type="button"
                        className="btn"
                        onClick={() => void openOfficialProviderUrl(link.url)}
                      >
                        <ExternalLink size={12} /> {link.supportedProduct}
                      </button>
                    ))}
                  </div>

                  {entry.secretKind === 'infrastructure_secret' && (
                    <div className="alert info" style={{ marginBottom: 0 }}>
                      <Lock size={12} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                      Managed exclusively in cloud deployment secret manager (never stored inside Credential Vault or Desktop UI).
                    </div>
                  )}

                  {blockedByCost && (
                    <div className="alert err" style={{ marginBottom: 0 }}>
                      Blocked under INR 0 policy ({entry.pricingClassification}). Cannot be stored or activated.
                    </div>
                  )}

                  {isEditable && (
                    <div className="form-grid" style={{ alignItems: 'end', borderTop: '1px solid var(--border-subtle)', paddingTop: 10 }}>
                      {entry.id === 'google_youtube_oauth' ? (
                        <>
                          <div className="field">
                            <label>OAuth Client ID</label>
                            <input
                              type="text"
                              placeholder="123456.apps.googleusercontent.com"
                              value={draft.clientId ?? ''}
                              onChange={(e) => setSecretInputMap((prev) => ({ ...prev, [entry.id]: { ...draft, clientId: e.target.value } }))}
                            />
                          </div>
                          <div className="field">
                            <label>OAuth Client Secret (masked)</label>
                            <input
                              type="password"
                              autoComplete="new-password"
                              placeholder="Enter secret (encrypted server-side)"
                              value={draft.clientSecret ?? ''}
                              onChange={(e) => setSecretInputMap((prev) => ({ ...prev, [entry.id]: { ...draft, clientSecret: e.target.value } }))}
                            />
                          </div>
                        </>
                      ) : (
                        <div className="field">
                          <label>API Key / Token (masked)</label>
                          <input
                            type="password"
                            autoComplete="new-password"
                            placeholder="Paste credential (encrypted server-side)"
                            value={draft.apiKey ?? ''}
                            onChange={(e) => setSecretInputMap((prev) => ({ ...prev, [entry.id]: { ...draft, apiKey: e.target.value } }))}
                          />
                        </div>
                      )}
                      <div className="row-actions">
                        <button type="button" className="btn primary" disabled={busy} onClick={() => void handleSaveSecret(entry)}>
                          <KeyRound size={13} /> {stored ? 'Replace Secret' : 'Encrypt & Store'}
                        </button>
                        {entry.supportedUploadFormat && (
                          <label className="btn" style={{ cursor: 'pointer' }}>
                            <Upload size={13} /> Upload JSON
                            <input
                              type="file"
                              accept=".json,application/json"
                              style={{ display: 'none' }}
                              onChange={(e) => void handleUploadFile(entry, e)}
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'vault' && (
        <>
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Encrypted Integration Credentials ({credentials.length})</h3>
            </div>
            {credentials.length === 0 ? (
              <p className="muted">No user-supplied integration credentials stored yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Integration</th>
                      <th>Masked ID</th>
                      <th>Key Ver / Rev</th>
                      <th>Health</th>
                      <th>Pricing</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {credentials.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <strong>{c.providerName}</strong>
                          <div className="mono muted" style={{ fontSize: 11 }}>{c.integrationId}</div>
                        </td>
                        <td className="mono">{c.maskedIdentifier}</td>
                        <td className="mono">{c.keyVersion} / #{c.versionNumber}</td>
                        <td><span className={`badge ${stateBadge(c.healthState)}`}>{c.healthState}</span></td>
                        <td><span className={`badge ${pricingBadge(c.pricingClassification)}`}>{c.pricingClassification}</span></td>
                        <td>
                          <div className="row-actions">
                            <button type="button" className="btn" disabled={busy} onClick={() => void handleVerify(c.integrationId)}>Verify</button>
                            <button type="button" className="btn" disabled={busy} onClick={() => void handleDisconnect(c.integrationId)}>Disconnect</button>
                            <button type="button" className="btn danger" disabled={busy} onClick={() => void handleDelete(c.integrationId)}>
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

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Infrastructure Secrets (Read-Only — Deployment Env Manager)</h3>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Env Variable</th><th>Purpose</th><th>State</th><th>Status</th><th>Rotation Guidance</th></tr>
                </thead>
                <tbody>
                  {infrastructure.map((inf) => (
                    <tr key={inf.envVar}>
                      <td className="mono">{inf.envVar}</td>
                      <td>{inf.label}</td>
                      <td><span className={`badge ${stateBadge(inf.healthState)}`}>{inf.healthState}</span></td>
                      <td className="mono muted">{inf.maskedDisplay}</td>
                      <td className="muted" style={{ fontSize: 12 }}>{inf.rotationNote}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Vault Master Key Rotation (AES-256-GCM)</h3>
            </div>
            <div className="form-grid" style={{ alignItems: 'end' }}>
              <div className="field">
                <label>New 256-bit Hex Key (64 hex chars — cleared immediately)</label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={rotateKeyHex}
                  onChange={(e) => setRotateKeyHex(e.target.value)}
                  placeholder="64 hexadecimal characters"
                />
              </div>
              <div className="field">
                <label>New Key Version Label</label>
                <input value={rotateKeyVersion} onChange={(e) => setRotateKeyVersion(e.target.value)} placeholder="k2" />
              </div>
              <button
                type="button"
                className="btn danger"
                disabled={busy || rotateKeyHex.trim().length !== 64}
                onClick={() => void handleRotateKey()}
              >
                <KeyRound size={13} /> Rotate Vault Encryption Key
              </button>
            </div>
          </div>
        </>
      )}

      {tab === 'health' && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">12-State Connection Health Dashboard</h3>
          </div>
          <div className="grid-metrics">
            {dependencies.map((d) => (
              <div key={d.featureKey} className="card" style={{ background: 'var(--bg-root)', marginTop: 0 }}>
                <div className="metric-label">{d.label}</div>
                <div style={{ marginTop: 6 }}>
                  <span className={`badge ${stateBadge(d.status)}`}>{d.status}</span>
                </div>
                <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>
                  {d.missingIntegrations.length > 0 ? `Missing: ${d.missingIntegrations.join(', ')}` : 'All required integrations ready'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'failover' && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Zero-Cost Provider Selection & Automatic Failover</h3>
          </div>
          <div className="form-grid" style={{ marginBottom: 12 }}>
            <div className="field">
              <label>Feature</label>
              <select value={selectedFeature} onChange={(e) => setSelectedFeature(e.target.value)}>
                {dependencyMap.map((f) => (
                  <option key={f.featureKey} value={f.featureKey}>{f.label} ({f.featureKey})</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Primary Provider ID</label>
              <input value={policyPrimary} onChange={(e) => setPolicyPrimary(e.target.value)} placeholder="e.g., openrouter_free" />
            </div>
            <div className="field">
              <label>Backup Providers (comma-separated)</label>
              <input value={policyBackups} onChange={(e) => setPolicyBackups(e.target.value)} placeholder="e.g., gemini_free_tier" />
            </div>
            <div className="field">
              <label>Allowed Providers (optional allowlist)</label>
              <input value={policyAllowed} onChange={(e) => setPolicyAllowed(e.target.value)} placeholder="leave empty for catalogue free" />
            </div>
            <div className="field">
              <label>Privacy Requirement</label>
              <select value={policyPrivacy} onChange={(e) => setPolicyPrivacy(e.target.value as typeof policyPrivacy)}>
                <option value="zero_external_data">zero_external_data</option>
                <option value="no_training_preferred">no_training_preferred</option>
                <option value="standard_free_tier">standard_free_tier</option>
              </select>
            </div>
            <div className="field">
              <label>Max Retries</label>
              <input type="number" min={0} max={5} value={policyMaxRetries} onChange={(e) => setPolicyMaxRetries(Number(e.target.value))} />
            </div>
          </div>

          <div className="row-actions" style={{ marginBottom: 14 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={policyAutoFailover} onChange={(e) => setPolicyAutoFailover(e.target.checked)} />
              Enable automatic failover across approved free backups only
            </label>
            <button type="button" className="btn primary" disabled={busy} onClick={() => void handleSavePolicy()}>Save Policy</button>
            <button type="button" className="btn" disabled={busy} onClick={() => void handleResolveProvider()}>Evaluate & Resolve</button>
          </div>

          {resolveResult && (
            <div className="alert info">
              <strong>Selected:</strong> {resolveResult.selectedProviderId ?? 'NONE (Safely Paused)'} {resolveResult.blockedReason ? `— ${resolveResult.blockedReason}` : ''}
              <ul style={{ margin: '6px 0 0 18px' }}>
                {resolveResult.checks.map((ck) => (
                  <li key={ck.providerId} className="mono">{ck.providerId}: {ck.eligible ? 'ELIGIBLE' : 'SKIPPED'} ({ck.pricing}) — {ck.reason}</li>
                ))}
              </ul>
            </div>
          )}

          <h4 className="metric-label" style={{ marginTop: 14 }}>Switch & Failover Audit Log ({switchEvents.length})</h4>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Time</th><th>Feature</th><th>From → To</th><th>Cost</th><th>Decision</th><th>Reason</th></tr></thead>
              <tbody>
                {switchEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="mono">{new Date(ev.createdAt).toLocaleString()}</td>
                    <td className="mono">{ev.featureKey}</td>
                    <td className="mono">{ev.previousProviderId ?? 'none'} → {ev.newProviderId ?? 'none'}</td>
                    <td className="mono">{ev.costClassification}</td>
                    <td><span className="badge mono">{ev.result}</span></td>
                    <td className="muted">{ev.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Credential Lifecycle History ({credentialHistory.length})</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Time</th><th>Integration</th><th>Action</th><th>Masked</th><th>Key Ver</th><th>State</th><th>Note</th></tr></thead>
              <tbody>
                {credentialHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="mono">{new Date(h.createdAt).toLocaleString()}</td>
                    <td className="mono">{h.integrationId}</td>
                    <td className="mono">{h.action}</td>
                    <td className="mono">{h.maskedIdentifier ?? '—'}</td>
                    <td className="mono">{h.keyVersion ?? '—'}</td>
                    <td className="mono">{h.healthState ?? '—'}</td>
                    <td className="muted">{h.note ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'dependencies' && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Feature Dependency Map</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Feature</th><th>Required Integrations</th><th>Optional Integrations</th><th>Status</th><th>Missing</th></tr></thead>
              <tbody>
                {dependencies.map((d) => (
                  <tr key={d.featureKey}>
                    <td><strong>{d.label}</strong><div className="muted" style={{ fontSize: 12 }}>{d.description}</div></td>
                    <td className="mono">{d.requiredStates.map((r) => `${r.integrationId} (${r.state})`).join(', ')}</td>
                    <td className="mono">{d.optionalStates.map((o) => `${o.integrationId} (${o.state})`).join(', ') || '—'}</td>
                    <td><span className={`badge ${stateBadge(d.status)}`}>{d.status}</span></td>
                    <td className="mono">{d.missingIntegrations.join(', ') || 'None'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Integration & Credential Security Audit Events ({securityEvents.length})</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Time</th><th>Event</th><th>Severity</th><th>Source</th><th>Details (Redacted)</th></tr></thead>
              <tbody>
                {securityEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="mono">{new Date(ev.timestamp).toLocaleString()}</td>
                    <td className="mono">{ev.eventType}</td>
                    <td><span className={`badge ${ev.severity === 'high' || ev.severity === 'critical' ? 'err' : ev.severity === 'medium' ? 'warn' : 'ok'}`}>{ev.severity}</span></td>
                    <td className="mono">{ev.source}</td>
                    <td className="mono muted" style={{ fontSize: 11 }}>{JSON.stringify(ev.details)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'pricing' && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Provider Pricing & Zero-Cost Governance (Hard Cap: ₹0)</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Provider</th><th>Pricing</th><th>Verified Date</th><th>Free Quota</th><th>Overage Risk</th><th>Policy</th></tr></thead>
              <tbody>
                {pricingRows.map((p) => (
                  <tr key={p.id}>
                    <td><strong>{p.name}</strong><div className="mono muted" style={{ fontSize: 11 }}>{p.billingRequirements}</div></td>
                    <td><span className={`badge ${pricingBadge(p.pricingClassification)}`}>{p.pricingClassification}</span></td>
                    <td className="mono">{p.lastPricingVerifiedDate}</td>
                    <td className="muted">{p.freeQuota}</td>
                    <td className="mono">{p.automaticOverageRisk}</td>
                    <td><span className={`badge ${p.permittedUnderZeroCostPolicy ? 'ok' : 'err'}`}>{p.permittedUnderZeroCostPolicy ? 'PERMITTED' : 'BLOCKED'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
