import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Cpu,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Slash,
  Trash2
} from 'lucide-react';
import type {
  AiProviderStatus,
  ChannelRecord,
  SkillCategory,
  SkillExecutionRecord,
  SkillRecord
} from '@autotube/shared';
import { apiClient, ApiClientError } from '../apiClient';

interface SkillsManagerViewProps {
  channels: ChannelRecord[];
}

const SKILL_CATEGORIES: Array<{ value: SkillCategory; label: string }> = [
  { value: 'research', label: 'Research' },
  { value: 'topic_discovery', label: 'Topic Discovery' },
  { value: 'content_strategy', label: 'Content Strategy' },
  { value: 'scriptwriting', label: 'Scriptwriting' },
  { value: 'storytelling', label: 'Storytelling' },
  { value: 'youtube_seo', label: 'YouTube SEO' },
  { value: 'title_generation', label: 'Title Generation' },
  { value: 'thumbnail_planning', label: 'Thumbnail Planning' },
  { value: 'fact_checking', label: 'Fact Checking' },
  { value: 'video_production_planning', label: 'Video Production Planning' },
  { value: 'subtitle_preparation', label: 'Subtitle Preparation' },
  { value: 'content_quality_evaluation', label: 'Content Quality Evaluation' },
  { value: 'analytics_interpretation', label: 'Analytics Interpretation' }
];

function securityBadgeClass(status: SkillRecord['securityStatus']): string {
  switch (status) {
    case 'inspected_safe_declarative':
      return 'ok';
    case 'rejected_malicious':
      return 'err';
    case 'missing_license':
    case 'disabled_executable_unsupported':
    case 'unverified':
    default:
      return 'warn';
  }
}

export function SkillsManagerView({ channels }: SkillsManagerViewProps) {
  const [providerStatus, setProviderStatus] = useState<AiProviderStatus | null>(null);
  const [skills, setSkills] = useState<SkillRecord[]>([]);
  const [executions, setExecutions] = useState<SkillExecutionRecord[]>([]);
  const [selectedSkillId, setSelectedSkillId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Registration form
  const [repoUrl, setRepoUrl] = useState('');
  const [commitRef, setCommitRef] = useState('');
  const [skillPath, setSkillPath] = useState('');
  const [category, setCategory] = useState<SkillCategory>('research');
  const [registering, setRegistering] = useState(false);

  // Execution sandbox test form
  const [execSkillId, setExecSkillId] = useState('');
  const [execChannelId, setExecChannelId] = useState<string>(channels[0]?.id ?? '');
  const [execInput, setExecInput] = useState('');
  const [executing, setExecuting] = useState(false);
  const [execResultText, setExecResultText] = useState<string | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSkillsData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [provRes, skillsRes, execRes] = await Promise.all([
        apiClient.getAiProviderStatus(),
        apiClient.listSkills(),
        apiClient.listSkillExecutions(undefined, 25)
      ]);
      setProviderStatus(provRes.provider);
      setSkills(skillsRes.skills);
      setExecutions(execRes.executions);
      const firstActive = skillsRes.skills.find((s) => s.active);
      if (firstActive && !execSkillId) {
        setExecSkillId(firstActive.id);
      }
      if (!selectedSkillId && skillsRes.skills[0]) {
        setSelectedSkillId(skillsRes.skills[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI Skills Manager data');
    } finally {
      setLoading(false);
    }
  }, [execSkillId, selectedSkillId]);

  useEffect(() => {
    void loadSkillsData();
  }, [loadSkillsData]);

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setRegistering(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.registerSkill({
        repositoryUrl: repoUrl.trim(),
        commitRef: commitRef.trim() || undefined,
        skillPath: skillPath.trim() || undefined,
        category
      });
      setSelectedSkillId(res.skill.id);
      setRepoUrl('');
      setCommitRef('');
      setSkillPath('');
      await loadSkillsData();
      setNotice(
        `Registered ${res.skill.skillName}@${res.skill.pinnedCommit.slice(0, 7)} — ${res.policyDecision.reason}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Skill registration failed');
    } finally {
      setRegistering(false);
    }
  }

  async function handleActivate(skillId: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.activateSkill(skillId);
      setExecSkillId(res.skill.id);
      await loadSkillsData();
      setNotice(`Activated declarative skill "${res.skill.skillName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Skill activation blocked by AutoTube Shield');
    }
  }

  async function handleDeactivate(skillId: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.deactivateSkill(skillId);
      await loadSkillsData();
      setNotice(`Deactivated "${res.skill.skillName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to deactivate skill');
    }
  }

  async function handleDelete(skillId: string) {
    setError(null);
    setNotice(null);
    try {
      await apiClient.deleteSkill(skillId);
      if (selectedSkillId === skillId) setSelectedSkillId(null);
      await loadSkillsData();
      setNotice('Skill removed from registry.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete skill');
    }
  }

  async function handleExecuteSkill(e: FormEvent) {
    e.preventDefault();
    if (!execSkillId || !execInput.trim()) return;
    setExecuting(true);
    setError(null);
    setNotice(null);
    setExecResultText(null);
    try {
      const res = await apiClient.executeSkill(execSkillId, {
        channelId: execChannelId || null,
        taskInput: execInput.trim()
      });
      setExecResultText(
        `${res.inference.isFixture ? '[FIXTURE] ' : ''}${res.inference.outputText ?? 'Completed'}`
      );
      await loadSkillsData();
      setNotice(`Executed declarative skill via ${res.provider.name}.`);
    } catch (err) {
      await loadSkillsData();
      if (err instanceof ApiClientError) {
        setError(`[${err.code}] ${err.message}`);
      } else {
        setError(err instanceof Error ? err.message : 'Skill execution failed');
      }
    } finally {
      setExecuting(false);
    }
  }

  const selectedSkill = skills.find((s) => s.id === selectedSkillId) ?? null;
  const activeDeclarativeSkills = skills.filter(
    (s) => s.active && s.executionMode === 'declarative_prompt_only'
  );

  return (
    <div>
      {error && (
        <div className="alert err" style={{ marginBottom: 14 }}>
          {error}
        </div>
      )}
      {notice && (
        <div className="alert ok" style={{ marginBottom: 14 }}>
          {notice}
        </div>
      )}

      {providerStatus && (
        <div
          className={`alert ${providerStatus.configured ? 'ok' : 'warn'}`}
          style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <div>
            <strong>AI Inference Adapter:</strong> {providerStatus.name} (
            {providerStatus.availabilityState ?? providerStatus.mode}) • Budget Policy:{' '}
            <span className="mono">{providerStatus.costPolicy}</span>
            {!providerStatus.configured && (
              <div style={{ fontSize: 12, marginTop: 4 }}>
                Live AI inference is <strong>BLOCKED</strong> pending an independently verified, compliant zero-cost provider. Skill registration and static inspection remain available, while execution honestly returns <span className="mono">AI_PROVIDER_NOT_CONFIGURED</span>.
              </div>
            )}
          </div>
          <button type="button" className="btn" onClick={() => void loadSkillsData()} disabled={loading}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Cpu size={16} />
            <h3 className="card-title">Register & Inspect GitHub AI Skill</h3>
          </div>
          <span className="badge accent">Untrusted Input Policy: Declarative Only (No Docker)</span>
        </div>

        <form onSubmit={(e) => void handleRegister(e)} style={{ display: 'grid', gap: 12 }}>
          <div className="form-grid">
            <div className="field">
              <label>GitHub Repository URL</label>
              <input
                required
                type="url"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder="https://github.com/owner/repo"
              />
            </div>
            <div className="field">
              <label>Category</label>
              <select value={category} onChange={(e) => setCategory(e.target.value as SkillCategory)}>
                {SKILL_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Pinned Commit / Tag (optional — pins HEAD SHA if omitted)</label>
              <input
                value={commitRef}
                onChange={(e) => setCommitRef(e.target.value)}
                placeholder="40-char SHA or branch/tag"
              />
            </div>
            <div className="field">
              <label>Subpath to SKILL.md (optional)</label>
              <input
                value={skillPath}
                onChange={(e) => setSkillPath(e.target.value)}
                placeholder="skills/seo/SKILL.md"
              />
            </div>
          </div>
          <div>
            <button type="submit" className="btn primary" disabled={registering}>
              <Plus size={14} /> {registering ? 'Inspecting Repository...' : 'Inspect & Register GitHub Skill'}
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Skill Library ({skills.length})</h3>
        </div>
        {skills.length === 0 ? (
          <p className="muted">
            No GitHub AI skills registered yet. Register a repository above to inspect its license, dependencies, permissions, and pinned commit.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Skill & Revision</th>
                  <th>Category</th>
                  <th>License</th>
                  <th>Security & Execution Mode</th>
                  <th>State</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {skills.map((s) => {
                  const canActivate =
                    s.securityStatus === 'inspected_safe_declarative' &&
                    s.executionMode === 'declarative_prompt_only' &&
                    s.licenseVerified;

                  return (
                    <tr key={s.id}>
                      <td>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: '2px 8px', fontWeight: 600 }}
                          onClick={() => setSelectedSkillId(s.id)}
                        >
                          {s.skillName}
                        </button>
                        <div className="mono muted" style={{ fontSize: 11, marginTop: 4 }}>
                          commit: {s.pinnedCommit.slice(0, 12)} • {s.repositoryUrl}
                        </div>
                      </td>
                      <td className="mono">{s.category}</td>
                      <td>
                        <span className={`badge ${s.licenseVerified ? 'ok' : 'warn'}`}>{s.license}</span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <span className={`badge ${securityBadgeClass(s.securityStatus)}`}>
                            {s.securityStatus}
                          </span>
                          <span className="badge mono">{s.executionMode}</span>
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${s.active ? 'ok' : 'warn'}`}>
                          {s.active ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions">
                          {!s.active ? (
                            <button
                              type="button"
                              className="btn primary"
                              title={
                                canActivate
                                  ? 'Activate declarative skill'
                                  : 'Blocked by AutoTube Shield (clickable to test enforcement)'
                              }
                              onClick={() => void handleActivate(s.id)}
                            >
                              {canActivate ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />} Activate
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn"
                              onClick={() => void handleDeactivate(s.id)}
                            >
                              <Slash size={13} /> Deactivate
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn danger"
                            onClick={() => void handleDelete(s.id)}
                          >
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

      {selectedSkill && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">
              Security & Manifest Inspection: {selectedSkill.skillName} ({selectedSkill.pinnedCommit.slice(0, 12)})
            </h3>
            <span className={`badge ${securityBadgeClass(selectedSkill.securityStatus)}`}>
              {selectedSkill.securityStatus}
            </span>
          </div>
          <div className="mono muted" style={{ fontSize: 12, marginBottom: 10 }}>
            Manifest format: {selectedSkill.manifest.format} ({selectedSkill.manifest.skillPath}) • Inspected{' '}
            {selectedSkill.inspectionReport.inspectedFilesCount} file(s) (
            {selectedSkill.inspectionReport.inspectedBytes} bytes) • Required permissions:{' '}
            {selectedSkill.requiredPermissions.length > 0
              ? selectedSkill.requiredPermissions.join(', ')
              : 'none'}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            <span className={`badge ${selectedSkill.inspectionReport.hasExecutableCode ? 'warn' : 'ok'}`}>
              Executable Code: {selectedSkill.inspectionReport.hasExecutableCode ? 'YES' : 'NO'}
            </span>
            <span className={`badge ${selectedSkill.inspectionReport.hasShellCommands ? 'err' : 'ok'}`}>
              Shell Calls: {selectedSkill.inspectionReport.hasShellCommands ? 'DETECTED' : 'NONE'}
            </span>
            <span className={`badge ${selectedSkill.inspectionReport.hasNetworkAccess ? 'warn' : 'ok'}`}>
              Network Access: {selectedSkill.inspectionReport.hasNetworkAccess ? 'DETECTED' : 'NONE'}
            </span>
            <span className={`badge ${selectedSkill.inspectionReport.hasFileSystemAccess ? 'warn' : 'ok'}`}>
              File System Access: {selectedSkill.inspectionReport.hasFileSystemAccess ? 'DETECTED' : 'NONE'}
            </span>
            <span className={`badge ${selectedSkill.inspectionReport.hasEnvAccess ? 'err' : 'ok'}`}>
              Env/Secret Access: {selectedSkill.inspectionReport.hasEnvAccess ? 'DETECTED' : 'NONE'}
            </span>
            <span className={`badge ${selectedSkill.inspectionReport.hasInstallScripts ? 'err' : 'ok'}`}>
              Install Scripts: {selectedSkill.inspectionReport.hasInstallScripts ? 'DETECTED' : 'NONE'}
            </span>
            <span className={`badge ${selectedSkill.inspectionReport.hasPromptOverrideRisk ? 'err' : 'ok'}`}>
              Prompt Override Risk: {selectedSkill.inspectionReport.hasPromptOverrideRisk ? 'DETECTED' : 'NONE'}
            </span>
          </div>

          {selectedSkill.dependencies.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <strong style={{ fontSize: 12 }}>Detected Dependencies ({selectedSkill.dependencies.length}):</strong>
              <div className="mono muted" style={{ fontSize: 11, marginTop: 4 }}>
                {selectedSkill.dependencies.map((d) => `${d.name}@${d.version} (${d.source})`).join(', ')}
              </div>
            </div>
          )}

          {selectedSkill.inspectionReport.findings.length > 0 && (
            <div className="table-wrap" style={{ marginBottom: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>Severity</th>
                    <th>Category</th>
                    <th>File</th>
                    <th>Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedSkill.inspectionReport.findings.map((f, idx) => (
                    <tr key={`${f.file}-${idx}`}>
                      <td>
                        <span className={`badge ${f.severity === 'critical' ? 'err' : f.severity === 'warning' ? 'warn' : 'accent'}`}>
                          {f.severity}
                        </span>
                      </td>
                      <td className="mono">{f.category}</td>
                      <td className="mono">{f.file}</td>
                      <td>{f.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div>
            <strong style={{ fontSize: 12 }}>Pinned Revision Change History:</strong>
            <ul className="mono muted" style={{ fontSize: 11, marginTop: 6, paddingLeft: 18 }}>
              {selectedSkill.changeHistory.map((h, i) => (
                <li key={`${h.pinnedCommit}-${i}`}>
                  {new Date(h.timestamp).toLocaleString()} — {h.action} ({h.pinnedCommit.slice(0, 12)}) — {h.note}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Declarative Skill Adapter Test & Execution History ({executions.length})</h3>
        </div>
        <form onSubmit={(e) => void handleExecuteSkill(e)} style={{ display: 'grid', gap: 10, marginBottom: 14 }}>
          <div className="form-grid">
            <div className="field">
              <label>Active Declarative Skill</label>
              <select value={execSkillId} onChange={(e) => setExecSkillId(e.target.value)} required>
                <option value="">Select active declarative skill...</option>
                {activeDeclarativeSkills.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.skillName} ({s.pinnedCommit.slice(0, 7)})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Channel Context (optional — confirmed memories only)</label>
              <select value={execChannelId} onChange={(e) => setExecChannelId(e.target.value)}>
                <option value="">No channel bound</option>
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.channelName}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Task Input</label>
              <input
                required
                value={execInput}
                onChange={(e) => setExecInput(e.target.value)}
                placeholder="e.g., Suggest metadata keywords for black hole thermodynamics"
              />
            </div>
          </div>
          <div>
            <button
              type="submit"
              className="btn primary"
              disabled={executing || !execSkillId}
            >
              <Play size={14} /> {executing ? 'Running via Provider Adapter...' : 'Run Declarative Skill'}
            </button>
          </div>
        </form>

        {execResultText && (
          <div className="alert ok" style={{ marginBottom: 12, whiteSpace: 'pre-wrap' }}>
            <CheckCircle2 size={14} /> {execResultText}
          </div>
        )}

        {executions.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Executed At</th>
                  <th>Skill ID</th>
                  <th>Provider</th>
                  <th>Status</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {executions.map((ex) => (
                  <tr key={ex.id}>
                    <td className="mono">{new Date(ex.executedAt).toLocaleString()}</td>
                    <td className="mono">{ex.skillId.slice(0, 8)}...</td>
                    <td className="mono">{ex.providerId}</td>
                    <td>
                      <span
                        className={`badge ${
                          ex.status === 'completed'
                            ? 'ok'
                            : ex.status === 'blocked'
                            ? 'err'
                            : 'warn'
                        }`}
                      >
                        {ex.status}
                      </span>
                    </td>
                    <td className="muted" style={{ fontSize: 12 }}>
                      {ex.errorMessage ?? String(ex.outputPayload.outputText ?? 'OK').slice(0, 140)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
