import { useState } from 'react';
import { Pause, Play, Plus, XCircle } from 'lucide-react';
import type { ChannelRecord, TaskRecord } from '@autotube/shared';
import { apiClient } from '../apiClient';

interface AutomationViewProps {
  channels: ChannelRecord[];
  tasks: TaskRecord[];
  onRefresh: () => Promise<void>;
}

export function AutomationView({ channels, tasks, onRefresh }: AutomationViewProps) {
  const [selectedChannelId, setSelectedChannelId] = useState<string>(channels[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handlePause(channelId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiClient.pauseAutomation(channelId, 'Paused manually from Automation Control');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pause failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleResume(channelId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiClient.resumeAutomation(channelId);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Resume blocked');
    } finally {
      setBusy(false);
    }
  }

  async function handleQueueProbeTask(triggerSource: 'system_probe' | 'synthetic_ffmpeg_test') {
    setBusy(true);
    setError(null);
    try {
      await apiClient.createTask({
        channelId: selectedChannelId || null,
        objective:
          triggerSource === 'synthetic_ffmpeg_test'
            ? 'Render synthetic multi-scene MP4 and validate with FFprobe'
            : 'Verify cloud worker heartbeat and FFmpeg availability',
        triggerSource,
        idempotencyKey: `${triggerSource}-${Date.now()}`,
        resourceReqs: { requiresFfmpeg: true, maxDurationSec: 60 }
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to queue task');
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelTask(taskId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiClient.cancelTask(taskId);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel task');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {error && <div className="alert err">{error}</div>}

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Channel Automation Controls</h3>
          <div className="row-actions">
            {channels.length > 0 && (
              <select
                value={selectedChannelId}
                onChange={(e) => setSelectedChannelId(e.target.value)}
                style={{
                  background: 'var(--bg-root)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-primary)',
                  borderRadius: 7,
                  padding: '6px 10px'
                }}
              >
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.channelName}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void handleQueueProbeTask('system_probe')}
            >
              <Plus size={14} /> Queue Worker Probe
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void handleQueueProbeTask('synthetic_ffmpeg_test')}
            >
              <Plus size={14} /> Queue FFmpeg Validation
            </button>
          </div>
        </div>

        {channels.length === 0 ? (
          <p className="muted">Configure a channel in Connected Channels first to control channel automation.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Channel</th>
                  <th>Publishing Mode</th>
                  <th>Automation State</th>
                  <th>Reason / Note</th>
                  <th>Controls</th>
                </tr>
              </thead>
              <tbody>
                {channels.map((ch) => (
                  <tr key={ch.id}>
                    <td style={{ fontWeight: 600 }}>{ch.channelName}</td>
                    <td>
                      <span className="badge accent">{ch.publishingMode}</span>
                    </td>
                    <td>
                      <span className={`badge ${ch.automationActive ? 'ok' : 'warn'}`}>
                        {ch.automationActive ? 'ACTIVE' : 'PAUSED'}
                      </span>
                    </td>
                    <td className="muted">{ch.pausedReason ?? '—'}</td>
                    <td>
                      <div className="row-actions">
                        {ch.automationActive ? (
                          <button
                            type="button"
                            className="btn danger"
                            disabled={busy}
                            onClick={() => void handlePause(ch.id)}
                          >
                            <Pause size={13} /> Pause
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={() => void handleResume(ch.id)}
                          >
                            <Play size={13} /> Resume
                          </button>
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

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Persistent Orchestrator Task Queue ({tasks.length})</h3>
        </div>
        {tasks.length === 0 ? (
          <p className="muted">No tasks queued yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>State</th>
                  <th>Objective</th>
                  <th>Trigger</th>
                  <th>Idempotency Key</th>
                  <th>Updated</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((task) => {
                  const canCancel = task.state !== 'CANCELLED' && task.state !== 'ANALYZED';
                  return (
                    <tr key={task.id}>
                      <td>
                        <span
                          className={`badge ${
                            task.state === 'ANALYZED' || task.state === 'PUBLISHED'
                              ? 'ok'
                              : task.state === 'FAILED' || task.state === 'BLOCKED'
                              ? 'err'
                              : 'accent'
                          }`}
                        >
                          {task.state}
                        </span>
                      </td>
                      <td>
                        <div>{task.objective}</div>
                        {task.errorInfo && (
                          <div style={{ color: 'var(--status-err)', fontSize: 12 }}>{task.errorInfo}</div>
                        )}
                      </td>
                      <td className="mono">{task.triggerSource}</td>
                      <td className="mono">{task.idempotencyKey}</td>
                      <td className="mono">{new Date(task.updatedAt).toLocaleString()}</td>
                      <td>
                        {canCancel && (
                          <button
                            type="button"
                            className="btn danger"
                            disabled={busy}
                            onClick={() => void handleCancelTask(task.id)}
                          >
                            <XCircle size={13} /> Cancel
                          </button>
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
    </div>
  );
}
