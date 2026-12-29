import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clapperboard,
  FileCheck2,
  FileText,
  History,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  XCircle
} from 'lucide-react';
import type {
  AiProviderStatus,
  ChannelRecord,
  ClaimVerificationRecord,
  ContentCandidateRecord,
  GenerationHistoryRecord,
  ResearchSessionRecord,
  ScriptSection,
  ScriptVersionRecord,
  SkillRecord,
  StoryboardRecord,
  VideoProjectRecord
} from '@autotube/shared';
import { apiClient, ApiClientError } from '../apiClient';

interface ContentStudioViewProps {
  channels: ChannelRecord[];
}

function splitLines(raw: string): string[] {
  return raw
    .split(/[\r\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function claimBadgeClass(status: ClaimVerificationRecord['status']): string {
  switch (status) {
    case 'INDEPENDENTLY_VERIFIED':
    case 'MANUALLY_CONFIRMED':
      return 'ok';
    case 'NUMERIC_CONFLICT_DETECTED':
    case 'SOURCE_CONFLICT':
      return 'err';
    case 'SOURCE_OVERLAP_FOUND':
      return 'accent';
    case 'INSUFFICIENT_EVIDENCE':
    default:
      return 'warn';
  }
}

function originBadgeClass(origin: string): string {
  switch (origin) {
    case 'REAL_AI_GENERATED':
      return 'ok';
    case 'MANUALLY_EDITED':
    case 'RESEARCH_ONLY':
      return 'accent';
    case 'AI_PROVIDER_UNAVAILABLE':
      return 'err';
    case 'DETERMINISTIC_FIXTURE':
    case 'AI_PROVIDER_NOT_CONFIGURED':
    default:
      return 'warn';
  }
}

export function ContentStudioView({ channels }: ContentStudioViewProps) {
  const [selectedChannelId, setSelectedChannelId] = useState(channels[0]?.id ?? '');
  const [selectedSkillId, setSelectedSkillId] = useState('');
  const [activeSkills, setActiveSkills] = useState<SkillRecord[]>([]);

  const [gatewayInfo, setGatewayInfo] = useState<{
    activeProviderId: string;
    costPolicy: string;
    limits: NonNullable<AiProviderStatus['limits']>;
    globalUsage: NonNullable<AiProviderStatus['usage']>;
    providers: AiProviderStatus[];
  } | null>(null);

  const [sessions, setSessions] = useState<ResearchSessionRecord[]>([]);
  const [selectedResearchId, setSelectedResearchId] = useState('');
  const [candidates, setCandidates] = useState<ContentCandidateRecord[]>([]);
  const [projects, setProjects] = useState<VideoProjectRecord[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [scriptVersions, setScriptVersions] = useState<ScriptVersionRecord[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [storyboards, setStoryboards] = useState<StoryboardRecord[]>([]);
  const [claims, setClaims] = useState<ClaimVerificationRecord[]>([]);
  const [history, setHistory] = useState<GenerationHistoryRecord[]>([]);

  // Research form
  const [resTopic, setResTopic] = useState('');
  const [resUrls, setResUrls] = useState('');
  const [resRssUrls, setResRssUrls] = useState('');
  const [resRefTitle, setResRefTitle] = useState('');
  const [resRefExcerpt, setResRefExcerpt] = useState('');
  const [synthesizeWithAi, setSynthesizeWithAi] = useState(true);

  // Planner form
  const [genCount, setGenCount] = useState(3);
  const [focusArea, setFocusArea] = useState('');

  // Project / Script form
  const [newProjectTitle, setNewProjectTitle] = useState('');
  const [scriptLanguage, setScriptLanguage] = useState('English');
  const [scriptDurationSec, setScriptDurationSec] = useState(480);
  const [scriptNotes, setScriptNotes] = useState('');

  // Manual Script Edit State
  const [editTitle, setEditTitle] = useState('');
  const [editHook, setEditHook] = useState('');
  const [editSections, setEditSections] = useState<ScriptSection[]>([]);
  const [regenSectionId, setRegenSectionId] = useState('');
  const [regenInstruction, setRegenInstruction] = useState('');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (channels.length > 0 && !channels.some((c) => c.id === selectedChannelId)) {
      setSelectedChannelId(channels[0]!.id);
    }
  }, [channels, selectedChannelId]);

  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) ?? null,
    [channels, selectedChannelId]
  );

  useEffect(() => {
    if (selectedChannel) {
      setScriptLanguage(selectedChannel.language);
      setScriptDurationSec(selectedChannel.preferredDurationSec);
    }
  }, [selectedChannel]);

  const loadWorkspace = useCallback(async () => {
    if (!selectedChannelId) return;
    setError(null);
    try {
      const [gwRes, skillsRes, researchRes, candRes, projRes, histRes] = await Promise.all([
        apiClient.getAiProviders(),
        apiClient.listSkills(),
        apiClient.listResearchSessions(selectedChannelId),
        apiClient.listContentCandidates(selectedChannelId),
        apiClient.listVideoProjects(selectedChannelId),
        apiClient.listGenerationHistory(selectedChannelId)
      ]);
      setGatewayInfo(gwRes);
      setActiveSkills(
        skillsRes.skills.filter((s) => s.active && s.executionMode === 'declarative_prompt_only')
      );
      setSessions(researchRes.sessions);
      setCandidates(candRes.candidates);
      setProjects(projRes.projects);
      setHistory(histRes.history);

      if (!selectedResearchId && researchRes.sessions[0]) {
        setSelectedResearchId(researchRes.sessions[0].id);
      }
      if (!selectedProjectId && projRes.projects[0]) {
        setSelectedProjectId(projRes.projects[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI Content Studio');
    }
  }, [selectedChannelId, selectedResearchId, selectedProjectId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const loadProjectDetails = useCallback(async () => {
    if (!selectedProjectId) {
      setScriptVersions([]);
      setStoryboards([]);
      setClaims([]);
      return;
    }
    try {
      const details = await apiClient.getVideoProjectDetails(selectedProjectId);
      setScriptVersions(details.scriptVersions);
      setStoryboards(details.storyboards);
      setClaims(details.claims);
      const latest = details.scriptVersions[0];
      if (latest && !details.scriptVersions.some((v) => v.id === selectedVersionId)) {
        setSelectedVersionId(latest.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load project details');
    }
  }, [selectedProjectId, selectedVersionId]);

  useEffect(() => {
    void loadProjectDetails();
  }, [loadProjectDetails]);

  const selectedVersion = useMemo(
    () => scriptVersions.find((v) => v.id === selectedVersionId) ?? scriptVersions[0] ?? null,
    [scriptVersions, selectedVersionId]
  );

  useEffect(() => {
    if (!selectedVersion) {
      setEditTitle('');
      setEditHook('');
      setEditSections([]);
      return;
    }
    setEditTitle(selectedVersion.title);
    setEditHook(selectedVersion.hook);
    setEditSections(selectedVersion.sections.map((s) => ({ ...s })));
    if (selectedVersion.sections[0] && !regenSectionId) {
      setRegenSectionId(selectedVersion.sections[0].sectionId);
    }
  }, [selectedVersion, regenSectionId]);

  async function handleClearProviderBlock(providerId: string) {
    setError(null);
    setNotice(null);
    try {
      await apiClient.clearAiProviderBlock(providerId);
      await loadWorkspace();
      setNotice(`Cleared persistent block for ${providerId}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear provider block');
    }
  }

  async function handleRunResearch(e: FormEvent) {
    e.preventDefault();
    if (!selectedChannelId || !resTopic.trim()) return;
    setBusyAction('research');
    setError(null);
    setNotice(null);
    try {
      const existingRefs =
        resRefTitle.trim() && resRefExcerpt.trim()
          ? [{ title: resRefTitle.trim(), excerpt: resRefExcerpt.trim() }]
          : [];
      const res = await apiClient.createResearchSession(selectedChannelId, {
        topic: resTopic.trim(),
        sourceUrls: splitLines(resUrls),
        rssFeedUrls: splitLines(resRssUrls),
        existingReferences: existingRefs,
        synthesizeWithAi,
        skillId: selectedSkillId || undefined
      });
      setSelectedResearchId(res.session.id);
      setResTopic('');
      setResUrls('');
      setResRssUrls('');
      setResRefTitle('');
      setResRefExcerpt('');
      await loadWorkspace();
      setNotice(
        res.synthesisError
          ? `Collected ${res.session.sources.length} source(s); AI synthesis unavailable (${res.synthesisError.code}).`
          : `Research session saved (${res.session.status}) with ${res.session.sources.length} source(s).`
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? `[${err.code}] ${err.message}` : String(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGenerateTopics(e: FormEvent) {
    e.preventDefault();
    if (!selectedChannelId) return;
    setBusyAction('topics');
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.generateContentCandidates(selectedChannelId, {
        count: genCount,
        focusArea: focusArea.trim() || undefined,
        researchSessionId: selectedResearchId || undefined,
        skillId: selectedSkillId || undefined
      });
      await loadWorkspace();
      setNotice(
        `Generated ${res.candidates.length} candidate(s) via ${res.providerId} (${res.modelId})${
          res.isFixture ? ' [FIXTURE]' : ''
        }.`
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? `[${err.code}] ${err.message}` : String(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCandidateDecision(
    candidate: ContentCandidateRecord,
    status: 'approved' | 'rejected'
  ) {
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.updateContentCandidate(selectedChannelId, candidate.id, {
        status,
        createProject: status === 'approved'
      });
      if (res.project) {
        setSelectedProjectId(res.project.id);
      }
      await loadWorkspace();
      setNotice(
        status === 'approved'
          ? `Approved "${candidate.title}" and created draft video project.`
          : `Rejected "${candidate.title}".`
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? `[${err.code}] ${err.message}` : String(err));
    }
  }

  async function handleCreateManualProject(e: FormEvent) {
    e.preventDefault();
    if (!selectedChannelId || !newProjectTitle.trim()) return;
    setError(null);
    try {
      const res = await apiClient.createVideoProject(selectedChannelId, {
        title: newProjectTitle.trim(),
        durationSec: scriptDurationSec,
        format: selectedChannel?.videoFormats[0] ?? '16:9'
      });
      setNewProjectTitle('');
      setSelectedProjectId(res.project.id);
      await loadWorkspace();
      setNotice(`Created draft project "${res.project.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project');
    }
  }

  async function handleGenerateScript() {
    if (!selectedProjectId) return;
    setBusyAction('script');
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.generateScript(selectedProjectId, {
        language: scriptLanguage,
        targetDurationSec: scriptDurationSec,
        researchSessionId: selectedResearchId || undefined,
        additionalInstructions: scriptNotes.trim() || undefined,
        skillId: selectedSkillId || undefined
      });
      setSelectedVersionId(res.scriptVersion.id);
      await loadProjectDetails();
      await loadWorkspace();
      setNotice(
        `Saved script v${res.scriptVersion.versionNumber} (${res.providerId} / ${res.modelId}) and checked ${res.claims.length} factual claim(s).`
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? `[${err.code}] ${err.message}` : String(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRegenerateSection() {
    if (!selectedProjectId || !selectedVersion || !regenSectionId || !regenInstruction.trim()) return;
    setBusyAction('regen');
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.regenerateScriptSection(selectedProjectId, selectedVersion.id, {
        sectionId: regenSectionId,
        instruction: regenInstruction.trim(),
        skillId: selectedSkillId || undefined
      });
      setSelectedVersionId(res.scriptVersion.id);
      setRegenInstruction('');
      await loadProjectDetails();
      setNotice(
        `Saved new draft v${res.scriptVersion.versionNumber} with regenerated section "${regenSectionId}" (prior version preserved).`
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? `[${err.code}] ${err.message}` : String(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveManualRevision() {
    if (!selectedProjectId || !editTitle.trim() || editSections.length === 0) return;
    setBusyAction('save_manual');
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.saveManualScriptVersion(selectedProjectId, {
        title: editTitle.trim(),
        language: scriptLanguage,
        hook: editHook.trim(),
        sections: editSections,
        notes: 'Owner edited revision in AI Content Studio'
      });
      setSelectedVersionId(res.scriptVersion.id);
      await loadProjectDetails();
      setNotice(`Saved manual script revision v${res.scriptVersion.versionNumber}.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? `[${err.code}] ${err.message}` : String(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApproveVersion() {
    if (!selectedProjectId || !selectedVersion) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.approveScriptVersion(selectedProjectId, selectedVersion.id);
      await loadProjectDetails();
      await loadWorkspace();
      setNotice(`Approved script v${res.scriptVersion.versionNumber}. Future edits create new versions.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve script version');
    }
  }

  async function handleGenerateStoryboard() {
    if (!selectedProjectId || !selectedVersion) return;
    setBusyAction('storyboard');
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.generateStoryboard(selectedProjectId, {
        scriptVersionId: selectedVersion.id,
        requestedDurationSec: scriptDurationSec,
        skillId: selectedSkillId || undefined
      });
      await loadProjectDetails();
      setNotice(
        `Generated storyboard (${res.storyboard.scenes.length} scenes, ${res.storyboard.totalEstimatedDurationSec}s, variance ${res.storyboard.durationVariancePct}%).`
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? `[${err.code}] ${err.message}` : String(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReverifyClaims() {
    if (!selectedProjectId || !selectedVersion) return;
    setBusyAction('claims');
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.verifyScriptClaims(selectedProjectId, {
        scriptVersionId: selectedVersion.id,
        researchSessionId: selectedResearchId || undefined
      });
      setClaims(res.claims);
      setNotice(`Verified ${res.claims.length} factual claim(s) via deterministic source overlap.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Claim verification failed');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleResolveClaim(
    claimId: string,
    status: 'MANUALLY_CONFIRMED' | 'INSUFFICIENT_EVIDENCE' | 'SOURCE_CONFLICT'
  ) {
    if (!selectedProjectId) return;
    const note =
      status === 'MANUALLY_CONFIRMED'
        ? 'Manually confirmed by owner against primary source'
        : status === 'SOURCE_CONFLICT'
        ? 'Flagged as source conflict by owner'
        : 'Marked insufficient evidence by owner';
    try {
      await apiClient.updateClaimVerification(selectedProjectId, claimId, {
        status,
        resolutionNote: note
      });
      await loadProjectDetails();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update claim status');
    }
  }

  if (channels.length === 0) {
    return (
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">AI Content Studio</h3>
        </div>
        <p className="muted">
          Create a channel profile in Connected Channels first to run research, topic planning, scriptwriting, and storyboarding.
        </p>
      </div>
    );
  }

  const activeProvider =
    gatewayInfo?.providers.find((p) => p.id === gatewayInfo.activeProviderId) ?? null;
  const currentResearch = sessions.find((s) => s.id === selectedResearchId) ?? null;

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

      {/* AI Provider Gateway Governance Banner */}
      {gatewayInfo && (
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">AI Provider Gateway & Zero-Cost Governance</h3>
              <div className="mono muted" style={{ fontSize: 11, marginTop: 4 }}>
                Budget Policy: {gatewayInfo.costPolicy} • Daily Requests:{' '}
                {gatewayInfo.globalUsage.dailyRequestsUsed} / {gatewayInfo.limits.dailyRequestLimit} • Monthly:{' '}
                {gatewayInfo.globalUsage.monthlyRequestsUsed} / {gatewayInfo.limits.monthlyRequestLimit} • Job Token Cap:{' '}
                {gatewayInfo.limits.maxJobTokens}
              </div>
            </div>
            <div className="row-actions">
              <select
                value={selectedChannelId}
                onChange={(e) => {
                  setSelectedChannelId(e.target.value);
                  setSelectedProjectId('');
                  setSelectedVersionId('');
                  setSelectedResearchId('');
                }}
              >
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    Channel: {ch.channelName} ({ch.language})
                  </option>
                ))}
              </select>
              <select value={selectedSkillId} onChange={(e) => setSelectedSkillId(e.target.value)}>
                <option value="">No Skill Attached</option>
                {activeSkills.map((s) => (
                  <option key={s.id} value={s.id}>
                    Skill: {s.skillName}@{s.pinnedCommit.slice(0, 7)}
                  </option>
                ))}
              </select>
              <button type="button" className="btn" onClick={() => void loadWorkspace()}>
                <RefreshCw size={14} /> Refresh
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {gatewayInfo.providers.map((p) => (
              <div
                key={p.id}
                style={{
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 8,
                  padding: '8px 12px',
                  background: 'var(--bg-elevated)',
                  minWidth: 260,
                  flex: 1
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 12 }}>{p.name}</strong>
                  <span
                    className={`badge ${
                      p.blocked ? 'err' : p.configured ? 'ok' : 'warn'
                    }`}
                  >
                    {p.availabilityState ?? (p.blocked ? 'BLOCKED' : p.configured ? p.mode : 'AI_PROVIDER_NOT_CONFIGURED')}
                  </span>
                </div>
                <div className="mono muted" style={{ fontSize: 11, marginTop: 4 }}>
                  Model: {p.modelId ?? 'unset'} • Eligible Free: {p.freeTierEligible ? 'YES' : 'NO'}
                </div>
                {p.dataHandlingNote && (
                  <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
                    {p.dataHandlingNote}
                  </div>
                )}
                {p.blocked && (
                  <div style={{ marginTop: 6 }}>
                    <div style={{ color: 'var(--status-err)', fontSize: 11, marginBottom: 4 }}>
                      <ShieldAlert size={12} /> {p.blockedReason}
                    </div>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void handleClearProviderBlock(p.id)}
                    >
                      Acknowledge & Clear Block
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {!activeProvider?.configured && (
            <div className="alert warn" style={{ marginTop: 12 }}>
              <AlertTriangle size={14} /> Live AI inference is <strong>BLOCKED</strong>: external provider adapters remain disabled pending independent eligibility and compliance verification. Source collection (<span className="mono">RESEARCH_ONLY</span>), manual script editing (<span className="mono">MANUALLY_EDITED</span>), and deterministic overlap checks remain active; AI endpoints honestly return <span className="mono">AI_PROVIDER_NOT_CONFIGURED</span>.
            </div>
          )}
        </div>
      )}

      {/* Workflow Stage 1: Research Engine */}
      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Search size={16} />
            <h3 className="card-title">1. Source-Aware Research Engine ({sessions.length} sessions)</h3>
          </div>
        </div>
        <form onSubmit={(e) => void handleRunResearch(e)} style={{ display: 'grid', gap: 10 }}>
          <div className="form-grid">
            <div className="field">
              <label>Research Topic</label>
              <input
                required
                value={resTopic}
                onChange={(e) => setResTopic(e.target.value)}
                placeholder="e.g., James Webb Telescope exoplanet atmospheres"
              />
            </div>
            <div className="field">
              <label>Owner-Provided Public URLs (comma/newline separated)</label>
              <input
                value={resUrls}
                onChange={(e) => setResUrls(e.target.value)}
                placeholder="https://science.nasa.gov/..."
              />
            </div>
            <div className="field">
              <label>Permitted RSS / Atom Feed URLs (optional)</label>
              <input
                value={resRssUrls}
                onChange={(e) => setResRssUrls(e.target.value)}
                placeholder="https://.../feed.xml"
              />
            </div>
            <div className="field">
              <label>Existing Reference Title (optional)</label>
              <input
                value={resRefTitle}
                onChange={(e) => setResRefTitle(e.target.value)}
                placeholder="Source paper or note title"
              />
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label>Existing Reference Excerpt (optional — treated as untrusted data)</label>
              <textarea
                rows={2}
                value={resRefExcerpt}
                onChange={(e) => setResRefExcerpt(e.target.value)}
                placeholder="Paste key excerpt from verified reference..."
              />
            </div>
          </div>
          <div className="row-actions" style={{ alignItems: 'center' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <input
                type="checkbox"
                checked={synthesizeWithAi}
                onChange={(e) => setSynthesizeWithAi(e.target.checked)}
              />
              Synthesize facts/conflicts with AI Gateway (when configured)
            </label>
            <button type="submit" className="btn primary" disabled={busyAction === 'research'}>
              <Search size={14} /> {busyAction === 'research' ? 'Collecting Sources...' : 'Run Research Session'}
            </button>
          </div>
        </form>

        {sessions.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <div className="field" style={{ marginBottom: 8 }}>
              <label>Inspect Research Session</label>
              <select value={selectedResearchId} onChange={(e) => setSelectedResearchId(e.target.value)}>
                <option value="">None selected</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.topic} ({s.status}, {s.sources.length} sources)
                  </option>
                ))}
              </select>
            </div>
            {currentResearch && (
              <div className="card" style={{ background: 'var(--bg-elevated)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <strong>Summary:</strong> {currentResearch.summary}
                  </div>
                  <span className={`badge ${originBadgeClass(currentResearch.outputOrigin)}`}>
                    {currentResearch.outputOrigin}
                  </span>
                </div>
                {currentResearch.facts.length > 0 && (
                  <div style={{ fontSize: 12, marginBottom: 6 }}>
                    <strong>Facts:</strong> {currentResearch.facts.join(' • ')}
                  </div>
                )}
                {currentResearch.conflicts.length > 0 && (
                  <div style={{ fontSize: 12, color: 'var(--status-warn)', marginBottom: 6 }}>
                    <strong>Conflicts:</strong> {currentResearch.conflicts.join(' • ')}
                  </div>
                )}
                {currentResearch.limitations.length > 0 && (
                  <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
                    <strong>Limitations:</strong> {currentResearch.limitations.join(' • ')}
                  </div>
                )}
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Source</th>
                        <th>Type</th>
                        <th>Status</th>
                        <th>Published</th>
                        <th>Retrieved</th>
                      </tr>
                    </thead>
                    <tbody>
                      {currentResearch.sources.map((src) => (
                        <tr key={src.id}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{src.title}</div>
                            {src.url && <div className="mono muted" style={{ fontSize: 11 }}>{src.url}</div>}
                            {src.accessNote && <div className="muted" style={{ fontSize: 11 }}>{src.accessNote}</div>}
                          </td>
                          <td className="mono">{src.sourceType}</td>
                          <td>
                            <span className={`badge ${src.accessStatus === 'accessible' || src.accessStatus === 'owner_provided' ? 'ok' : 'err'}`}>
                              {src.accessStatus}
                            </span>
                            {src.outdatedFlag && <span className="badge warn" style={{ marginLeft: 4 }}>OUTDATED</span>}
                          </td>
                          <td className="mono">{src.publishedAt ?? 'unknown'}</td>
                          <td className="mono">{new Date(src.retrievedAt).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Workflow Stage 2: Autonomous Topic Discovery & Approval */}
      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={16} />
            <h3 className="card-title">2. Topic Discovery & Candidate Approval ({candidates.length})</h3>
          </div>
        </div>
        <form onSubmit={(e) => void handleGenerateTopics(e)} className="row-actions" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
          <input
            style={{ width: 70 }}
            type="number"
            min={1}
            max={8}
            value={genCount}
            onChange={(e) => setGenCount(Number.parseInt(e.target.value || '3', 10))}
          />
          <input
            style={{ flex: 1, minWidth: 220 }}
            value={focusArea}
            onChange={(e) => setFocusArea(e.target.value)}
            placeholder="Optional focus area (no fake search-volume stats)"
          />
          <button type="submit" className="btn primary" disabled={busyAction === 'topics'}>
            <Sparkles size={14} /> {busyAction === 'topics' ? 'Requesting Gateway...' : 'Generate Topic Ideas'}
          </button>
        </form>

        {candidates.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Candidate & Angle</th>
                  <th>Rank / Duplicate</th>
                  <th>Complexity / Duration</th>
                  <th>Provider</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {candidates.map((c) => {
                  const isDup = Boolean((c.duplicateCheck as { isNearDuplicate?: boolean }).isNearDuplicate);
                  return (
                    <tr key={c.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{c.title}</div>
                        <div className="muted" style={{ fontSize: 12 }}>{c.mainAngle}</div>
                        <div className="muted" style={{ fontSize: 11 }}>{c.selectionExplanation}</div>
                      </td>
                      <td>
                        <span className="badge accent mono">{Math.round(c.rankingScore * 100)}%</span>{' '}
                        {isDup && <span className="badge err">DUPLICATE</span>}
                        <div className="mono muted" style={{ fontSize: 11, marginTop: 4 }}>{c.status}</div>
                      </td>
                      <td className="mono">
                        {c.estimatedComplexity} • {c.recommendedDurationSec}s
                      </td>
                      <td className="mono muted" style={{ fontSize: 11 }}>
                        <span className={`badge ${originBadgeClass(c.outputOrigin)}`}>{c.outputOrigin}</span>
                        <div style={{ marginTop: 4 }}>{c.providerId ?? 'none'} / {c.modelId ?? '—'}</div>
                      </td>
                      <td>
                        {c.status === 'candidate' && (
                          <div className="row-actions">
                            <button
                              type="button"
                              className="btn primary"
                              onClick={() => void handleCandidateDecision(c, 'approved')}
                            >
                              <CheckCircle2 size={13} /> Approve
                            </button>
                            <button
                              type="button"
                              className="btn danger"
                              onClick={() => void handleCandidateDecision(c, 'rejected')}
                            >
                              <XCircle size={13} /> Reject
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Workflow Stage 3: Script Generation, Versioning & Editing */}
      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileText size={16} />
            <h3 className="card-title">3. Scriptwriting Studio & Immutable Versioning ({projects.length} projects)</h3>
          </div>
          <form onSubmit={(e) => void handleCreateManualProject(e)} className="row-actions">
            <input
              value={newProjectTitle}
              onChange={(e) => setNewProjectTitle(e.target.value)}
              placeholder="New draft project title"
            />
            <button type="submit" className="btn">
              <Plus size={14} /> Create Project
            </button>
          </form>
        </div>

        <div className="form-grid" style={{ marginBottom: 12 }}>
          <div className="field">
            <label>Active Video Project</label>
            <select value={selectedProjectId} onChange={(e) => setSelectedProjectId(e.target.value)}>
              <option value="">Select project...</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.status})
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Script Language</label>
            <select value={scriptLanguage} onChange={(e) => setScriptLanguage(e.target.value)}>
              <option value="English">English</option>
              <option value="Hindi">Hindi</option>
              <option value="Hinglish">Hinglish</option>
            </select>
          </div>
          <div className="field">
            <label>Target Duration (seconds)</label>
            <input
              type="number"
              min={30}
              max={3600}
              value={scriptDurationSec}
              onChange={(e) => setScriptDurationSec(Number.parseInt(e.target.value || '480', 10))}
            />
          </div>
          <div className="field">
            <label>Additional Script Instructions</label>
            <input
              value={scriptNotes}
              onChange={(e) => setScriptNotes(e.target.value)}
              placeholder="Tone, examples, or focus points"
            />
          </div>
        </div>

        <div className="row-actions" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className="btn primary"
            disabled={!selectedProjectId || busyAction === 'script'}
            onClick={() => void handleGenerateScript()}
          >
            <Sparkles size={14} /> {busyAction === 'script' ? 'Generating Script...' : 'Generate Script'}
          </button>
          {scriptVersions.length > 0 && (
            <select value={selectedVersionId} onChange={(e) => setSelectedVersionId(e.target.value)}>
              {scriptVersions.map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.versionNumber} [{v.status}] — {v.language} ({v.wordCount} words, {v.estimatedDurationSec}s)
                </option>
              ))}
            </select>
          )}
          {selectedVersion && selectedVersion.status !== 'approved' && (
            <button type="button" className="btn" onClick={() => void handleApproveVersion()}>
              <CheckCircle2 size={14} /> Approve v{selectedVersion.versionNumber}
            </button>
          )}
        </div>

        {selectedVersion && (
          <div style={{ display: 'grid', gap: 10 }}>
            <div className="mono muted" style={{ fontSize: 11, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className={`badge ${originBadgeClass(selectedVersion.outputOrigin)}`}>
                {selectedVersion.outputOrigin}
              </span>
              <span>
                Version v{selectedVersion.versionNumber} • Status: {selectedVersion.status} • Provider:{' '}
                {selectedVersion.providerId ?? 'none'} ({selectedVersion.modelId ?? '—'})
              </span>
            </div>
            <div className="field">
              <label>Title</label>
              <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
            </div>
            <div className="field">
              <label>Opening Hook</label>
              <textarea rows={2} value={editHook} onChange={(e) => setEditHook(e.target.value)} />
            </div>
            {editSections.map((sec, idx) => (
              <div
                key={sec.sectionId}
                style={{
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 8,
                  padding: 10,
                  background: 'var(--bg-elevated)'
                }}
              >
                <div style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
                  <input
                    style={{ flex: 1 }}
                    value={sec.heading}
                    onChange={(e) => {
                      const next = [...editSections];
                      next[idx] = { ...sec, heading: e.target.value };
                      setEditSections(next);
                    }}
                  />
                  <input
                    style={{ width: 90 }}
                    type="number"
                    min={5}
                    value={sec.estimatedDurationSec}
                    onChange={(e) => {
                      const next = [...editSections];
                      next[idx] = { ...sec, estimatedDurationSec: Number.parseInt(e.target.value || '30', 10) };
                      setEditSections(next);
                    }}
                  />
                </div>
                <textarea
                  rows={3}
                  style={{ width: '100%' }}
                  value={sec.narration}
                  onChange={(e) => {
                    const next = [...editSections];
                    next[idx] = { ...sec, narration: e.target.value };
                    setEditSections(next);
                  }}
                />
              </div>
            ))}
            <div className="row-actions" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn primary"
                disabled={busyAction === 'save_manual'}
                onClick={() => void handleSaveManualRevision()}
              >
                Save New Version (Never Overwrites Approved)
              </button>
              <select value={regenSectionId} onChange={(e) => setRegenSectionId(e.target.value)}>
                {editSections.map((s) => (
                  <option key={s.sectionId} value={s.sectionId}>
                    Section: {s.sectionId}
                  </option>
                ))}
              </select>
              <input
                style={{ flex: 1, minWidth: 200 }}
                value={regenInstruction}
                onChange={(e) => setRegenInstruction(e.target.value)}
                placeholder="Instruction to regenerate selected section..."
              />
              <button
                type="button"
                className="btn"
                disabled={busyAction === 'regen' || !regenInstruction.trim()}
                onClick={() => void handleRegenerateSection()}
              >
                Regenerate Section
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Workflow Stage 4: Storyboard & Claim Verification */}
      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Clapperboard size={16} />
            <h3 className="card-title">4. Structured Storyboard ({storyboards.length})</h3>
          </div>
          <button
            type="button"
            className="btn primary"
            disabled={!selectedVersion || busyAction === 'storyboard'}
            onClick={() => void handleGenerateStoryboard()}
          >
            <Clapperboard size={14} /> {busyAction === 'storyboard' ? 'Generating...' : 'Generate Storyboard'}
          </button>
        </div>
        {storyboards[0] && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              <div className="mono muted" style={{ fontSize: 12 }}>
                Latest Storyboard: {storyboards[0].scenes.length} scene(s) • Total:{' '}
                {storyboards[0].totalEstimatedDurationSec}s vs Requested {storyboards[0].requestedDurationSec}s
                (variance {storyboards[0].durationVariancePct}%) • {storyboards[0].providerId} / {storyboards[0].modelId}
              </div>
              <span className={`badge ${originBadgeClass(storyboards[0].outputOrigin)}`}>
                {storyboards[0].outputOrigin}
              </span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Scene</th>
                    <th>Duration</th>
                    <th>Visual Description & Text</th>
                    <th>Asset Types</th>
                  </tr>
                </thead>
                <tbody>
                  {storyboards[0].scenes.map((sc) => (
                    <tr key={sc.sceneId}>
                      <td>
                        <div className="mono" style={{ fontSize: 11 }}>{sc.sceneId}</div>
                        <div style={{ fontWeight: 600 }}>{sc.sceneTitle}</div>
                      </td>
                      <td className="mono">{sc.estimatedDurationSec}s</td>
                      <td>
                        <div style={{ fontSize: 12 }}>{sc.visualDescription}</div>
                        {sc.onScreenText && (
                          <div className="mono muted" style={{ fontSize: 11 }}>
                            Overlay: {sc.onScreenText}
                          </div>
                        )}
                      </td>
                      <td className="mono">{sc.requiredAssetTypes.join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileCheck2 size={16} />
            <h3 className="card-title">5. Factual Claim Verification ({claims.length})</h3>
          </div>
          <button
            type="button"
            className="btn"
            disabled={!selectedVersion || busyAction === 'claims'}
            onClick={() => void handleReverifyClaims()}
          >
            <FileCheck2 size={14} /> Run Source-Overlap Check
          </button>
        </div>
        {claims.length === 0 ? (
          <p className="muted">
            Deterministic lexical/numeric overlap checks compare claims against retrieved source text — <strong>NOT independent factual verification</strong>.
          </p>
        ) : (
          <div className="table-wrap">
            <div className="muted" style={{ fontSize: 11, marginBottom: 8 }}>
              Note: <span className="mono">SOURCE_OVERLAP_FOUND</span> indicates textual overlap only and is NOT independent factual verification.
            </div>
            <table>
              <thead>
                <tr>
                  <th>Claim</th>
                  <th>Evidence Status</th>
                  <th>Source Evidence</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {claims.map((cl) => (
                  <tr key={cl.id}>
                    <td style={{ fontSize: 12 }}>{cl.claimText}</td>
                    <td>
                      <span className={`badge ${claimBadgeClass(cl.status)}`}>{cl.status}</span>
                    </td>
                    <td className="muted" style={{ fontSize: 11 }}>
                      {cl.supportingSourceUrl && <div className="mono">{cl.supportingSourceUrl}</div>}
                      {cl.evidenceExcerpt ?? cl.resolutionNote ?? 'No source text'}
                    </td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn"
                          onClick={() => void handleResolveClaim(cl.id, 'MANUALLY_CONFIRMED')}
                        >
                          Confirm Manually
                        </button>
                        <button
                          type="button"
                          className="btn danger"
                          onClick={() => void handleResolveClaim(cl.id, 'SOURCE_CONFLICT')}
                        >
                          Flag Conflict
                        </button>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => void handleResolveClaim(cl.id, 'INSUFFICIENT_EVIDENCE')}
                        >
                          Insufficient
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

      {/* Generation History */}
      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={16} />
            <h3 className="card-title">Generation History ({history.length})</h3>
          </div>
        </div>
        {history.length === 0 ? (
          <p className="muted">No research or generation runs recorded yet for this channel.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Operation</th>
                  <th>Origin Status</th>
                  <th>Provider / Model</th>
                  <th>Job Status</th>
                  <th>Error / Note</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="mono">{new Date(h.createdAt).toLocaleString()}</td>
                    <td className="mono">{h.operation}</td>
                    <td>
                      <span className={`badge ${originBadgeClass(h.outputOrigin)}`}>{h.outputOrigin}</span>
                    </td>
                    <td className="mono">
                      {h.providerId ?? 'none'} / {h.modelId ?? '—'}
                    </td>
                    <td>
                      <span className={`badge ${h.status === 'completed' || h.status === 'synthesized' ? 'ok' : h.status === 'failed' ? 'err' : 'warn'}`}>
                        {h.status}
                      </span>
                    </td>
                    <td className="muted" style={{ fontSize: 12 }}>
                      {h.errorCode ? `${h.errorCode}: ${h.errorMessage ?? ''}` : '—'}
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
