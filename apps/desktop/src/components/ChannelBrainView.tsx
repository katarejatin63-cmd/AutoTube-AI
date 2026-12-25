import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Edit3,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2
} from 'lucide-react';
import type {
  ChannelConfigInput,
  ChannelMemoryRecord,
  ChannelRecord,
  MemoryCategory,
  MemoryConfirmationStatus,
  TopicIdeaRecord,
  TopicIdeaStatus,
  TopicSimilarityCheckResult
} from '@autotube/shared';
import { apiClient, ApiClientError } from '../apiClient';

interface ChannelBrainViewProps {
  channels: ChannelRecord[];
  onRefresh: () => Promise<void>;
}

const MEMORY_CATEGORIES: Array<{ value: MemoryCategory; label: string }> = [
  { value: 'channel_identity', label: 'Channel Identity' },
  { value: 'content_preferences', label: 'Content Preferences' },
  { value: 'audience_preferences', label: 'Audience Preferences' },
  { value: 'previous_topics', label: 'Previous Topics' },
  { value: 'approved_content', label: 'Approved Content' },
  { value: 'rejected_content', label: 'Rejected Content' },
  { value: 'published_video_history', label: 'Published Video History' },
  { value: 'user_corrections', label: 'User Corrections' },
  { value: 'production_preferences', label: 'Production Preferences' },
  { value: 'content_strategy_decisions', label: 'Content Strategy Decisions' }
];

const CONFIRMATION_STATUSES: Array<{ value: MemoryConfirmationStatus; label: string }> = [
  { value: 'confirmed', label: 'Confirmed (Owner Verified)' },
  { value: 'ai_assumed', label: 'AI Assumed' },
  { value: 'inferred', label: 'Inferred Preference' },
  { value: 'unverified', label: 'Unverified' }
];

function parseCsv(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function profileSourceBadge(source: ChannelRecord['profileSource']): { label: string; cls: string } {
  switch (source) {
    case 'verified_youtube':
      return { label: 'Verified Live YouTube Channel', cls: 'ok' };
    case 'dev_fixture':
      return { label: 'Development Fixture (Not Live OAuth)', cls: 'warn' };
    case 'manual_profile':
    default:
      return { label: 'Manually Configured Profile', cls: 'accent' };
  }
}

function confirmationBadgeClass(status: MemoryConfirmationStatus): string {
  switch (status) {
    case 'confirmed':
      return 'ok';
    case 'inferred':
      return 'accent';
    case 'ai_assumed':
    case 'unverified':
    default:
      return 'warn';
  }
}

export function ChannelBrainView({ channels, onRefresh }: ChannelBrainViewProps) {
  const [selectedChannelId, setSelectedChannelId] = useState<string>(channels[0]?.id ?? '');

  useEffect(() => {
    if (channels.length > 0 && !channels.some((c) => c.id === selectedChannelId)) {
      setSelectedChannelId(channels[0]!.id);
    }
  }, [channels, selectedChannelId]);

  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) ?? null,
    [channels, selectedChannelId]
  );

  // Editable Brain profile state
  const [niche, setNiche] = useState('');
  const [mainTopicsCsv, setMainTopicsCsv] = useState('');
  const [subtopicsCsv, setSubtopicsCsv] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [audienceLevel, setAudienceLevel] = useState<ChannelConfigInput['audienceLevel']>('general');
  const [language, setLanguage] = useState('English');
  const [secondaryLanguagesCsv, setSecondaryLanguagesCsv] = useState('');
  const [narrationStyle, setNarrationStyle] = useState('');
  const [storytellingStructure, setStorytellingStructure] = useState('');
  const [visualStyle, setVisualStyle] = useState('');
  const [preferredDurationSec, setPreferredDurationSec] = useState(480);
  const [publishingFrequency, setPublishingFrequency] = useState('');
  const [restrictionsCsv, setRestrictionsCsv] = useState('');
  const [avoidCsv, setAvoidCsv] = useState('');
  const [brandTagline, setBrandTagline] = useState('');
  const [brandPalette, setBrandPalette] = useState('Dark slate with blue & violet accents');
  const [brandWatermark, setBrandWatermark] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Memory & Topics state
  const [memories, setMemories] = useState<ChannelMemoryRecord[]>([]);
  const [topics, setTopics] = useState<TopicIdeaRecord[]>([]);
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterConfirmation, setFilterConfirmation] = useState<string>('all');
  const [loadingBrain, setLoadingBrain] = useState(false);

  // New Memory form
  const [newMemCategory, setNewMemCategory] = useState<MemoryCategory>('content_preferences');
  const [newMemStatus, setNewMemStatus] = useState<MemoryConfirmationStatus>('confirmed');
  const [newMemConfidence, setNewMemConfidence] = useState(1);
  const [newMemSummary, setNewMemSummary] = useState('');
  const [newMemSource, setNewMemSource] = useState('owner_manual');

  // Correction modal/inline form
  const [correctingId, setCorrectingId] = useState<string | null>(null);
  const [correctSummary, setCorrectSummary] = useState('');
  const [correctStatus, setCorrectStatus] = useState<MemoryConfirmationStatus>('confirmed');
  const [correctReason, setCorrectReason] = useState('');

  // Topic duplicate check + creation
  const [candidateTopic, setCandidateTopic] = useState('');
  const [topicStatus, setTopicStatus] = useState<TopicIdeaStatus>('candidate');
  const [topicNotes, setTopicNotes] = useState('');
  const [similarityResult, setSimilarityResult] = useState<TopicSimilarityCheckResult | null>(null);
  const [avoidedWarnings, setAvoidedWarnings] = useState<string[]>([]);
  const [pendingOverride, setPendingOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedChannel) return;
    setNiche(selectedChannel.niche);
    setMainTopicsCsv(selectedChannel.mainTopics.join(', '));
    setSubtopicsCsv(selectedChannel.subtopics.join(', '));
    setTargetAudience(selectedChannel.targetAudience);
    setAudienceLevel(selectedChannel.audienceLevel as ChannelConfigInput['audienceLevel']);
    setLanguage(selectedChannel.language);
    setSecondaryLanguagesCsv(selectedChannel.secondaryLanguages.join(', '));
    setNarrationStyle(selectedChannel.narrationStyle);
    setStorytellingStructure(selectedChannel.storytellingStructure);
    setVisualStyle(selectedChannel.visualStyle);
    setPreferredDurationSec(selectedChannel.preferredDurationSec);
    setPublishingFrequency(selectedChannel.publishingFrequency);
    setRestrictionsCsv(selectedChannel.contentRestrictions.join(', '));
    setAvoidCsv(selectedChannel.topicsToAvoid.join(', '));
    setBrandTagline(selectedChannel.branding.tagline ?? '');
    setBrandPalette(selectedChannel.branding.colorPalette ?? 'Dark slate with blue & violet accents');
    setBrandWatermark(selectedChannel.branding.watermarkText ?? '');
  }, [selectedChannel]);

  const loadBrainData = useCallback(async () => {
    if (!selectedChannelId) return;
    setLoadingBrain(true);
    setError(null);
    try {
      const [memRes, topicRes] = await Promise.all([
        apiClient.listChannelMemory(selectedChannelId, {
          category: filterCategory === 'all' ? undefined : (filterCategory as MemoryCategory),
          confirmationStatus:
            filterConfirmation === 'all'
              ? undefined
              : (filterConfirmation as MemoryConfirmationStatus)
        }),
        apiClient.listTopics(selectedChannelId)
      ]);
      setMemories(memRes.memories);
      setTopics(topicRes.topics);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Channel Brain data');
    } finally {
      setLoadingBrain(false);
    }
  }, [selectedChannelId, filterCategory, filterConfirmation]);

  useEffect(() => {
    void loadBrainData();
  }, [loadBrainData]);

  async function handleSaveBrainProfile(e: FormEvent) {
    e.preventDefault();
    if (!selectedChannel) return;
    setSavingProfile(true);
    setError(null);
    setNotice(null);
    try {
      await apiClient.updateChannel(selectedChannel.id, {
        niche,
        mainTopics: parseCsv(mainTopicsCsv),
        subtopics: parseCsv(subtopicsCsv),
        targetAudience,
        audienceLevel,
        language,
        secondaryLanguages: parseCsv(secondaryLanguagesCsv),
        narrationStyle,
        storytellingStructure,
        visualStyle,
        preferredDurationSec,
        publishingFrequency,
        contentRestrictions: parseCsv(restrictionsCsv),
        topicsToAvoid: parseCsv(avoidCsv),
        branding: {
          tagline: brandTagline.trim(),
          colorPalette: brandPalette.trim() || 'Dark slate with blue & violet accents',
          watermarkText: brandWatermark.trim()
        }
      });
      await onRefresh();
      setNotice('Channel Brain identity and storytelling configuration saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update Channel Brain profile');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAddMemory(e: FormEvent) {
    e.preventDefault();
    if (!selectedChannelId || !newMemSummary.trim()) return;
    setError(null);
    setNotice(null);
    try {
      await apiClient.createChannelMemory(selectedChannelId, {
        category: newMemCategory,
        content: { summary: newMemSummary.trim() },
        source: newMemSource.trim() || 'owner_manual',
        confidence: newMemConfidence,
        confirmationStatus: newMemStatus
      });
      setNewMemSummary('');
      await loadBrainData();
      setNotice('Persistent memory item saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add channel memory');
    }
  }

  function openCorrectForm(mem: ChannelMemoryRecord) {
    setCorrectingId(mem.id);
    const existingText =
      typeof mem.content.summary === 'string'
        ? mem.content.summary
        : typeof mem.content.topic === 'string'
        ? mem.content.topic
        : JSON.stringify(mem.content);
    setCorrectSummary(existingText);
    setCorrectStatus('confirmed');
    setCorrectReason('');
  }

  async function handleSubmitCorrection(e: FormEvent) {
    e.preventDefault();
    if (!selectedChannelId || !correctingId) return;
    setError(null);
    setNotice(null);
    try {
      await apiClient.correctChannelMemory(selectedChannelId, correctingId, {
        content: { summary: correctSummary.trim() },
        confirmationStatus: correctStatus,
        reason: correctReason.trim()
      });
      setCorrectingId(null);
      setCorrectReason('');
      await loadBrainData();
      setNotice('Memory corrected with immutable history entry preserved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to correct channel memory');
    }
  }

  async function handleDeleteMemory(memoryId: string) {
    if (!selectedChannelId) return;
    setError(null);
    try {
      await apiClient.deleteChannelMemory(selectedChannelId, memoryId);
      await loadBrainData();
      setNotice('Channel memory entry deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete memory');
    }
  }

  async function handleCheckSimilarity() {
    if (!selectedChannelId || !candidateTopic.trim()) return;
    setError(null);
    setNotice(null);
    setPendingOverride(false);
    try {
      const res = await apiClient.checkTopicSimilarity(selectedChannelId, candidateTopic.trim());
      setSimilarityResult(res.checkResult);
      setAvoidedWarnings(res.avoidedTopicWarnings);
      setPendingOverride(res.checkResult.isNearDuplicate);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Similarity check failed');
    }
  }

  async function handleRecordTopic(e: FormEvent, forceOverride = false) {
    e.preventDefault();
    if (!selectedChannelId || !candidateTopic.trim()) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.recordTopicIdea(selectedChannelId, {
        topic: candidateTopic.trim(),
        status: topicStatus,
        notes: topicNotes.trim() || undefined,
        overrideDuplicate: forceOverride,
        overrideReason: forceOverride ? overrideReason.trim() : undefined
      });
      setCandidateTopic('');
      setTopicNotes('');
      setOverrideReason('');
      setPendingOverride(false);
      setSimilarityResult(res.checkResult);
      setAvoidedWarnings(res.avoidedTopicWarnings);
      await loadBrainData();
      setNotice(`Topic recorded (${res.idea.status}).`);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'DUPLICATE_TOPIC_DETECTED') {
        const check = err.details?.checkResult as TopicSimilarityCheckResult | undefined;
        const avoids = (err.details?.avoidedTopicWarnings as string[] | undefined) ?? [];
        if (check) setSimilarityResult(check);
        setAvoidedWarnings(avoids);
        setPendingOverride(true);
        setError(err.message);
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to record topic');
    }
  }

  async function handleDeleteTopic(ideaId: string) {
    if (!selectedChannelId) return;
    setError(null);
    try {
      await apiClient.deleteTopicIdea(selectedChannelId, ideaId);
      await loadBrainData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete topic');
    }
  }

  if (channels.length === 0) {
    return (
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Channel Brain & Persistent Memory</h3>
        </div>
        <p className="muted">
          Create a channel profile in Connected Channels first so Channel Brain can bind niche strategy, memory, and topic deduplication to it.
        </p>
      </div>
    );
  }

  const sourceBadge = selectedChannel ? profileSourceBadge(selectedChannel.profileSource) : null;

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

      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Brain size={16} />
            <h3 className="card-title">Active Channel Identity</h3>
            {sourceBadge && <span className={`badge ${sourceBadge.cls}`}>{sourceBadge.label}</span>}
          </div>
          <div className="row-actions">
            <select
              value={selectedChannelId}
              onChange={(e) => {
                setSelectedChannelId(e.target.value);
                setSimilarityResult(null);
                setPendingOverride(false);
              }}
            >
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.channelName} ({ch.language})
                </option>
              ))}
            </select>
            <button type="button" className="btn" onClick={() => void loadBrainData()} disabled={loadingBrain}>
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        </div>

        <form onSubmit={(e) => void handleSaveBrainProfile(e)} style={{ display: 'grid', gap: 14 }}>
          <div className="form-grid">
            <div className="field">
              <label>Channel Niche</label>
              <input value={niche} onChange={(e) => setNiche(e.target.value)} required />
            </div>
            <div className="field">
              <label>Main Topics (comma-separated)</label>
              <input
                value={mainTopicsCsv}
                onChange={(e) => setMainTopicsCsv(e.target.value)}
                placeholder="Physics, Spaceflight, Scientific Method"
              />
            </div>
            <div className="field">
              <label>Subtopics (comma-separated)</label>
              <input value={subtopicsCsv} onChange={(e) => setSubtopicsCsv(e.target.value)} />
            </div>
            <div className="field">
              <label>Target Audience</label>
              <input value={targetAudience} onChange={(e) => setTargetAudience(e.target.value)} required />
            </div>
            <div className="field">
              <label>Audience Knowledge Level</label>
              <select
                value={audienceLevel}
                onChange={(e) => setAudienceLevel(e.target.value as ChannelConfigInput['audienceLevel'])}
              >
                <option value="beginner">Beginner</option>
                <option value="students">Students</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
                <option value="general">General</option>
              </select>
            </div>
            <div className="field">
              <label>Preferred Language</label>
              <input value={language} onChange={(e) => setLanguage(e.target.value)} required />
            </div>
            <div className="field">
              <label>Secondary Languages (comma-separated)</label>
              <input
                value={secondaryLanguagesCsv}
                onChange={(e) => setSecondaryLanguagesCsv(e.target.value)}
                placeholder="English, Hinglish"
              />
            </div>
            <div className="field">
              <label>Preferred Duration (sec)</label>
              <input
                type="number"
                min={30}
                max={3600}
                value={preferredDurationSec}
                onChange={(e) => setPreferredDurationSec(Number.parseInt(e.target.value || '480', 10))}
              />
            </div>
            <div className="field">
              <label>Narration Style</label>
              <input value={narrationStyle} onChange={(e) => setNarrationStyle(e.target.value)} />
            </div>
            <div className="field">
              <label>Preferred Storytelling Structure</label>
              <input
                value={storytellingStructure}
                onChange={(e) => setStorytellingStructure(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Visual Style Preferences</label>
              <input value={visualStyle} onChange={(e) => setVisualStyle(e.target.value)} />
            </div>
            <div className="field">
              <label>Publishing Frequency</label>
              <input value={publishingFrequency} onChange={(e) => setPublishingFrequency(e.target.value)} />
            </div>
            <div className="field">
              <label>Branding Tagline</label>
              <input
                value={brandTagline}
                onChange={(e) => setBrandTagline(e.target.value)}
                placeholder="Clear science without hype"
              />
            </div>
            <div className="field">
              <label>Branding Palette</label>
              <input
                value={brandPalette}
                onChange={(e) => setBrandPalette(e.target.value)}
                placeholder="Dark slate with blue & violet accents"
              />
            </div>
            <div className="field">
              <label>Branding Watermark Text</label>
              <input
                value={brandWatermark}
                onChange={(e) => setBrandWatermark(e.target.value)}
                placeholder="Watermark text"
              />
            </div>
            <div className="field">
              <label>Content Restrictions (comma-separated)</label>
              <input value={restrictionsCsv} onChange={(e) => setRestrictionsCsv(e.target.value)} />
            </div>
            <div className="field">
              <label>Topics to Avoid (comma-separated)</label>
              <input value={avoidCsv} onChange={(e) => setAvoidCsv(e.target.value)} />
            </div>
          </div>
          <div>
            <button type="submit" className="btn primary" disabled={savingProfile}>
              <Save size={14} /> {savingProfile ? 'Saving Brain Profile...' : 'Save Channel Brain Profile'}
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Duplicate Topic Detector & Topic History ({topics.length})</h3>
            <div className="muted" style={{ fontSize: 12 }}>
              Comparison Method: deterministic lexical similarity (semantic embedding adapter: NOT_CONFIGURED)
            </div>
          </div>
        </div>

        <form onSubmit={(e) => void handleRecordTopic(e, pendingOverride)} style={{ display: 'grid', gap: 12 }}>
          <div className="form-grid">
            <div className="field">
              <label>Candidate Topic</label>
              <input
                required
                value={candidateTopic}
                onChange={(e) => {
                  setCandidateTopic(e.target.value);
                  setPendingOverride(false);
                }}
                placeholder="e.g., How Black Holes Evaporate via Hawking Radiation"
              />
            </div>
            <div className="field">
              <label>Decision Status</label>
              <select value={topicStatus} onChange={(e) => setTopicStatus(e.target.value as TopicIdeaStatus)}>
                <option value="candidate">Candidate</option>
                <option value="approved">Approved (syncs to memory)</option>
                <option value="rejected">Rejected (syncs to memory)</option>
                <option value="published">Published History (syncs to memory)</option>
              </select>
            </div>
            <div className="field">
              <label>Notes (optional)</label>
              <input
                value={topicNotes}
                onChange={(e) => setTopicNotes(e.target.value)}
                placeholder="Rationale or target angle"
              />
            </div>
          </div>

          {pendingOverride && (
            <div className="alert warn" style={{ display: 'grid', gap: 8 }}>
              <div>
                <AlertTriangle size={14} /> Near-duplicate detected against existing channel topics/memory. Provide an explicit override reason to record anyway:
              </div>
              <input
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Reason for overriding similarity warning (min 3 chars)"
              />
            </div>
          )}

          <div className="row-actions">
            <button type="button" className="btn" onClick={() => void handleCheckSimilarity()}>
              <Search size={14} /> Check Topic Similarity
            </button>
            <button type="submit" className="btn primary">
              <Plus size={14} /> {pendingOverride ? 'Confirm Override & Record Topic' : 'Record Topic'}
            </button>
          </div>
        </form>

        {avoidedWarnings.length > 0 && (
          <div className="alert warn" style={{ marginTop: 12 }}>
            Avoided-topic warning: matches configured restriction terms ({avoidedWarnings.join(', ')}).
          </div>
        )}

        {similarityResult && (
          <div className="card" style={{ marginTop: 12, background: 'var(--bg-elevated)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <strong style={{ fontSize: 13 }}>
                Similarity Analysis: {similarityResult.isNearDuplicate ? 'NEAR-DUPLICATE FLAGGED' : 'CLEAR / UNIQUE'}
              </strong>
              <span className={`badge ${similarityResult.isNearDuplicate ? 'err' : 'ok'}`}>
                {similarityResult.comparisonMethod}
              </span>
            </div>
            <div className="mono muted" style={{ fontSize: 11, marginBottom: 8 }}>
              Normalized tokens: &ldquo;{similarityResult.normalizedCandidate}&rdquo; • Repetition count:{' '}
              {similarityResult.repetitionCount} • Threshold: {similarityResult.threshold} • Semantic adapter:{' '}
              {similarityResult.semanticAdapterStatus}
            </div>
            {similarityResult.matches.length === 0 ? (
              <div className="muted" style={{ fontSize: 12 }}>
                No matching previous topics found in topic history or channel memory.
              </div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Existing Topic</th>
                      <th>Source</th>
                      <th>Status</th>
                      <th>Similarity</th>
                      <th>Matched Terms</th>
                    </tr>
                  </thead>
                  <tbody>
                    {similarityResult.matches.map((m) => (
                      <tr key={`${m.sourceType}-${m.topicId}`}>
                        <td>{m.existingTopic}</td>
                        <td className="mono">{m.sourceType}</td>
                        <td>
                          <span className="badge">{m.status}</span>
                        </td>
                        <td className="mono">{Math.round(m.similarityScore * 100)}%</td>
                        <td className="mono muted">{m.matchedTerms.join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {topics.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table>
              <thead>
                <tr>
                  <th>Topic</th>
                  <th>Status</th>
                  <th>Niche Alignment</th>
                  <th>Override</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {topics.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{t.topic}</div>
                      {t.notes && <div className="muted" style={{ fontSize: 12 }}>{t.notes}</div>}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          t.status === 'approved' || t.status === 'published'
                            ? 'ok'
                            : t.status === 'rejected'
                            ? 'err'
                            : 'accent'
                        }`}
                      >
                        {t.status}
                      </span>
                    </td>
                    <td className="mono">{Math.round(t.relevanceScore * 100)}% (lexical)</td>
                    <td className="muted" style={{ fontSize: 12 }}>
                      {t.duplicateOverride ? `Overridden: ${t.overrideReason ?? 'yes'}` : '—'}
                    </td>
                    <td>
                      <button type="button" className="btn danger" onClick={() => void handleDeleteTopic(t.id)}>
                        <Trash2 size={13} /> Delete
                      </button>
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
          <h3 className="card-title">Persistent Channel Memory ({memories.length})</h3>
          <div className="row-actions">
            <select value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)}>
              <option value="all">All Categories</option>
              {MEMORY_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <select value={filterConfirmation} onChange={(e) => setFilterConfirmation(e.target.value)}>
              <option value="all">All Provenance States</option>
              {CONFIRMATION_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <form onSubmit={(e) => void handleAddMemory(e)} style={{ display: 'grid', gap: 10, marginBottom: 16 }}>
          <div className="form-grid">
            <div className="field">
              <label>Category</label>
              <select
                value={newMemCategory}
                onChange={(e) => setNewMemCategory(e.target.value as MemoryCategory)}
              >
                {MEMORY_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Confirmation Status</label>
              <select
                value={newMemStatus}
                onChange={(e) => setNewMemStatus(e.target.value as MemoryConfirmationStatus)}
              >
                {CONFIRMATION_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Source / Confidence (0..1)</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  value={newMemSource}
                  onChange={(e) => setNewMemSource(e.target.value)}
                  style={{ flex: 1 }}
                />
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.1}
                  value={newMemConfidence}
                  onChange={(e) => setNewMemConfidence(Number.parseFloat(e.target.value || '1'))}
                  style={{ width: 84 }}
                />
              </div>
            </div>
            <div className="field">
              <label>Memory Fact / Preference</label>
              <input
                required
                value={newMemSummary}
                onChange={(e) => setNewMemSummary(e.target.value)}
                placeholder="e.g., Avoid clickbait thumbnails; prefer chalkboard physics diagrams"
              />
            </div>
          </div>
          <div>
            <button type="submit" className="btn primary">
              <Plus size={14} /> Add Channel Memory
            </button>
          </div>
        </form>

        {correctingId && (
          <form
            onSubmit={(e) => void handleSubmitCorrection(e)}
            className="card"
            style={{ marginBottom: 14, background: 'var(--bg-elevated)' }}
          >
            <div className="card-header">
              <strong style={{ fontSize: 13 }}>Correct Stored Memory</strong>
              <button type="button" className="btn" onClick={() => setCorrectingId(null)}>
                Cancel
              </button>
            </div>
            <div className="form-grid" style={{ marginBottom: 10 }}>
              <div className="field">
                <label>Corrected Content</label>
                <input
                  required
                  value={correctSummary}
                  onChange={(e) => setCorrectSummary(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Confirmation Status</label>
                <select
                  value={correctStatus}
                  onChange={(e) => setCorrectStatus(e.target.value as MemoryConfirmationStatus)}
                >
                  {CONFIRMATION_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Correction Reason (audit log)</label>
                <input
                  required
                  minLength={2}
                  value={correctReason}
                  onChange={(e) => setCorrectReason(e.target.value)}
                  placeholder="Why is this being corrected?"
                />
              </div>
            </div>
            <button type="submit" className="btn primary">
              <CheckCircle2 size={14} /> Save Correction
            </button>
          </form>
        )}

        {memories.length === 0 ? (
          <p className="muted">No stored memory entries match the active filters.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Content</th>
                  <th>Provenance & Confidence</th>
                  <th>Correction History</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {memories.map((m) => (
                  <tr key={m.id}>
                    <td className="mono">{m.category}</td>
                    <td>
                      <div>
                        {typeof m.content.summary === 'string'
                          ? m.content.summary
                          : typeof m.content.topic === 'string'
                          ? m.content.topic
                          : JSON.stringify(m.content)}
                      </div>
                      <div className="mono muted" style={{ fontSize: 11 }}>
                        Updated: {new Date(m.updatedAt).toLocaleString()}
                      </div>
                    </td>
                    <td>
                      <span className={`badge ${confirmationBadgeClass(m.confirmationStatus)}`}>
                        {m.confirmationStatus}
                      </span>
                      <div className="mono muted" style={{ fontSize: 11, marginTop: 4 }}>
                        src: {m.source} • conf: {m.confidence}
                      </div>
                    </td>
                    <td className="mono muted" style={{ fontSize: 11 }}>
                      {m.correctionHistory.length === 0
                        ? 'Unmodified'
                        : `${m.correctionHistory.length} correction(s) — last: ${m.correctionHistory[m.correctionHistory.length - 1]!.reason}`}
                    </td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="btn" onClick={() => openCorrectForm(m)}>
                          <Edit3 size={13} /> Correct
                        </button>
                        <button
                          type="button"
                          className="btn danger"
                          onClick={() => void handleDeleteMemory(m.id)}
                        >
                          <Trash2 size={13} /> Delete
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
    </div>
  );
}
