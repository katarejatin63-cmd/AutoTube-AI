import { useState, type FormEvent } from 'react';
import { Plus, Trash2, Edit3, AlertCircle } from 'lucide-react';
import type { ChannelConfigInput, ChannelRecord, VideoFormat } from '@autotube/shared';
import { apiClient } from '../apiClient';

interface ChannelsViewProps {
  channels: ChannelRecord[];
  onRefresh: () => Promise<void>;
}

const DEFAULT_FORM: ChannelConfigInput = {
  channelName: '',
  channelUrl: '',
  niche: 'Science and Physics',
  subtopics: ['Astrophysics', 'Quantum Mechanics'],
  targetAudience: 'Students',
  audienceLevel: 'students',
  language: 'Hindi',
  secondaryLanguages: ['English'],
  videoFormats: ['16:9'],
  preferredDurationSec: 480,
  narrationStyle: 'Engaging explanatory documentary',
  voicePreference: 'Natural Hindi narration',
  visualStyle: 'Cinematic scientific illustrations',
  publishingFrequency: '3 videos per week',
  preferredTimes: ['18:00 IST'],
  contentRestrictions: ['No unverified claims', 'No copyrighted video clips'],
  topicsToAvoid: [],
  publishingMode: 'approval'
};

function parseCsv(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function ChannelsView({ channels, onRefresh }: ChannelsViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(channels.length === 0);
  const [form, setForm] = useState<ChannelConfigInput>(DEFAULT_FORM);
  const [subtopicsText, setSubtopicsText] = useState(DEFAULT_FORM.subtopics.join(', '));
  const [restrictionsText, setRestrictionsText] = useState(DEFAULT_FORM.contentRestrictions.join(', '));
  const [avoidText, setAvoidText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startNew() {
    setEditingId(null);
    setForm(DEFAULT_FORM);
    setSubtopicsText(DEFAULT_FORM.subtopics.join(', '));
    setRestrictionsText(DEFAULT_FORM.contentRestrictions.join(', '));
    setAvoidText('');
    setError(null);
    setShowForm(true);
  }

  function startEdit(ch: ChannelRecord) {
    setEditingId(ch.id);
    setForm({
      channelName: ch.channelName,
      channelUrl: ch.channelUrl ?? '',
      niche: ch.niche,
      subtopics: ch.subtopics,
      targetAudience: ch.targetAudience,
      audienceLevel: ch.audienceLevel as ChannelConfigInput['audienceLevel'],
      language: ch.language,
      secondaryLanguages: ch.secondaryLanguages,
      videoFormats: ch.videoFormats,
      preferredDurationSec: ch.preferredDurationSec,
      narrationStyle: ch.narrationStyle,
      voicePreference: ch.voicePreference,
      visualStyle: ch.visualStyle,
      publishingFrequency: ch.publishingFrequency,
      preferredTimes: ch.preferredTimes,
      contentRestrictions: ch.contentRestrictions,
      topicsToAvoid: ch.topicsToAvoid,
      publishingMode: ch.publishingMode
    });
    setSubtopicsText(ch.subtopics.join(', '));
    setRestrictionsText(ch.contentRestrictions.join(', '));
    setAvoidText(ch.topicsToAvoid.join(', '));
    setError(null);
    setShowForm(true);
  }

  function toggleFormat(fmt: VideoFormat) {
    const exists = form.videoFormats.includes(fmt);
    const next = exists ? form.videoFormats.filter((f) => f !== fmt) : [...form.videoFormats, fmt];
    if (next.length > 0) {
      setForm({ ...form, videoFormats: next });
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload: ChannelConfigInput = {
        ...form,
        subtopics: parseCsv(subtopicsText),
        contentRestrictions: parseCsv(restrictionsText),
        topicsToAvoid: parseCsv(avoidText)
      };
      if (editingId) {
        await apiClient.updateChannel(editingId, payload);
      } else {
        await apiClient.createChannel(payload);
      }
      setShowForm(false);
      setEditingId(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save channel');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    try {
      await apiClient.deleteChannel(id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete channel');
    }
  }

  return (
    <div>
      <div className="alert info" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <AlertCircle size={16} />
        <span>
          <strong>YouTube OAuth Status (Phase 2):</strong> Channel profiles are persisted in the Cloud API database. Live Google OAuth channel authorization activates in Phase 2.
        </span>
      </div>

      {error && <div className="alert err">{error}</div>}

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Configured YouTube Channels ({channels.length})</h3>
          <button type="button" className="btn primary" onClick={startNew}>
            <Plus size={14} /> Add Channel Profile
          </button>
        </div>

        {channels.length === 0 ? (
          <p className="muted">No channel profiles configured yet. Create your first channel personality below.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Channel</th>
                  <th>Niche & Language</th>
                  <th>Format & Duration</th>
                  <th>Mode</th>
                  <th>OAuth Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {channels.map((ch) => (
                  <tr key={ch.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{ch.channelName}</div>
                      <div className="muted" style={{ fontSize: 12 }}>{ch.targetAudience} ({ch.audienceLevel})</div>
                    </td>
                    <td>
                      <div>{ch.niche}</div>
                      <div className="muted" style={{ fontSize: 12 }}>{ch.language} • {ch.publishingFrequency}</div>
                    </td>
                    <td className="mono">
                      {ch.videoFormats.join(', ')} • {Math.round(ch.preferredDurationSec / 60)}m
                    </td>
                    <td>
                      <span className="badge accent">{ch.publishingMode}</span>
                    </td>
                    <td>
                      <span className={`badge ${ch.connectionStatus === 'connected' ? 'ok' : 'warn'}`}>
                        {ch.connectionStatus}
                      </span>
                    </td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="btn" onClick={() => startEdit(ch)}>
                          <Edit3 size={13} /> Edit
                        </button>
                        <button type="button" className="btn danger" onClick={() => void handleDelete(ch.id)}>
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

      {showForm && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">{editingId ? 'Edit Channel Profile' : 'New Channel Profile'}</h3>
            <button type="button" className="btn" onClick={() => setShowForm(false)}>
              Cancel
            </button>
          </div>
          <form onSubmit={(e) => void handleSave(e)} style={{ display: 'grid', gap: 14 }}>
            <div className="form-grid">
              <div className="field">
                <label>Channel Name</label>
                <input
                  required
                  value={form.channelName}
                  onChange={(e) => setForm({ ...form, channelName: e.target.value })}
                  placeholder="e.g., Vigyan Cosmos Hindi"
                />
              </div>
              <div className="field">
                <label>Channel URL (optional)</label>
                <input
                  value={form.channelUrl}
                  onChange={(e) => setForm({ ...form, channelUrl: e.target.value })}
                  placeholder="https://youtube.com/@..."
                />
              </div>
              <div className="field">
                <label>Niche</label>
                <input
                  required
                  value={form.niche}
                  onChange={(e) => setForm({ ...form, niche: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Target Audience</label>
                <input
                  required
                  value={form.targetAudience}
                  onChange={(e) => setForm({ ...form, targetAudience: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Audience Level</label>
                <select
                  value={form.audienceLevel}
                  onChange={(e) =>
                    setForm({ ...form, audienceLevel: e.target.value as ChannelConfigInput['audienceLevel'] })
                  }
                >
                  <option value="beginner">Beginner</option>
                  <option value="students">Students</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                  <option value="general">General</option>
                </select>
              </div>
              <div className="field">
                <label>Primary Language</label>
                <input
                  required
                  value={form.language}
                  onChange={(e) => setForm({ ...form, language: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Preferred Duration (seconds)</label>
                <input
                  type="number"
                  min={30}
                  max={3600}
                  value={form.preferredDurationSec}
                  onChange={(e) =>
                    setForm({ ...form, preferredDurationSec: Number.parseInt(e.target.value || '480', 10) })
                  }
                />
              </div>
              <div className="field">
                <label>Publishing Frequency</label>
                <input
                  value={form.publishingFrequency}
                  onChange={(e) => setForm({ ...form, publishingFrequency: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Narration Style</label>
                <input
                  value={form.narrationStyle}
                  onChange={(e) => setForm({ ...form, narrationStyle: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Voice Preference</label>
                <input
                  value={form.voicePreference}
                  onChange={(e) => setForm({ ...form, voicePreference: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Visual Style</label>
                <input
                  value={form.visualStyle}
                  onChange={(e) => setForm({ ...form, visualStyle: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Publishing Mode</label>
                <select
                  value={form.publishingMode}
                  onChange={(e) =>
                    setForm({ ...form, publishingMode: e.target.value as 'approval' | 'autopilot' })
                  }
                >
                  <option value="approval">Approval Mode (Default)</option>
                  <option value="autopilot">Autopilot Mode (Requires OAuth in Phase 2)</option>
                </select>
              </div>
            </div>

            <div className="form-grid">
              <div className="field">
                <label>Video Formats</label>
                <div className="row-actions" style={{ marginTop: 4 }}>
                  <button
                    type="button"
                    className={`btn ${form.videoFormats.includes('16:9') ? 'primary' : ''}`}
                    onClick={() => toggleFormat('16:9')}
                  >
                    16:9 Landscape
                  </button>
                  <button
                    type="button"
                    className={`btn ${form.videoFormats.includes('9:16') ? 'primary' : ''}`}
                    onClick={() => toggleFormat('9:16')}
                  >
                    9:16 Vertical
                  </button>
                </div>
              </div>
              <div className="field">
                <label>Subtopics (comma-separated)</label>
                <input value={subtopicsText} onChange={(e) => setSubtopicsText(e.target.value)} />
              </div>
              <div className="field">
                <label>Content Restrictions (comma-separated)</label>
                <input value={restrictionsText} onChange={(e) => setRestrictionsText(e.target.value)} />
              </div>
              <div className="field">
                <label>Topics to Avoid (comma-separated)</label>
                <input value={avoidText} onChange={(e) => setAvoidText(e.target.value)} />
              </div>
            </div>

            <div className="row-actions">
              <button type="submit" className="btn primary" disabled={saving}>
                {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Channel Profile'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
