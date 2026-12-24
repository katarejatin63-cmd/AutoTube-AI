import { Shield } from 'lucide-react';
import type { SecurityEventRecord } from '@autotube/shared';

interface ShieldViewProps {
  shieldStatus: Record<string, string>;
  events: SecurityEventRecord[];
}

export function ShieldView({ shieldStatus, events }: ShieldViewProps) {
  return (
    <div>
      <div className="grid-metrics">
        <div className="card">
          <div className="metric-label">Firewall Mode</div>
          <div className="metric-value" style={{ fontSize: 16 }}>
            {shieldStatus.mode ?? 'baseline_active'}
          </div>
          <div className="metric-sub">Phase 1 active defense; Phase 9 WAF dashboard pending</div>
        </div>
        <div className="card">
          <div className="metric-label">Network Layer</div>
          <div className="metric-value" style={{ fontSize: 15 }}>
            {shieldStatus.networkLayer ?? 'helmet_cors_rate_limit'}
          </div>
          <div className="metric-sub">100 KB payload cap, origin whitelist</div>
        </div>
        <div className="card">
          <div className="metric-label">Skill Isolation Policy</div>
          <div className="metric-value" style={{ fontSize: 15 }}>
            {shieldStatus.skillIsolationMode ?? 'declarative_only'}
          </div>
          <div className="metric-sub">Unrestricted executable scripts disabled</div>
        </div>
        <div className="card">
          <div className="metric-label">Recorded Events</div>
          <div className="metric-value">{events.length}</div>
          <div className="metric-sub">Live SECURITY_EVENTS rows</div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Shield size={16} /> Security & Audit Event Log
          </h3>
        </div>
        {events.length === 0 ? (
          <p className="muted">No security events recorded yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Severity</th>
                  <th>Event Type</th>
                  <th>Source</th>
                  <th>Details (Redacted)</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => (
                  <tr key={ev.id}>
                    <td className="mono">{new Date(ev.timestamp).toLocaleString()}</td>
                    <td>
                      <span
                        className={`badge ${
                          ev.severity === 'high' || ev.severity === 'critical'
                            ? 'err'
                            : ev.severity === 'medium'
                            ? 'warn'
                            : 'ok'
                        }`}
                      >
                        {ev.severity}
                      </span>
                    </td>
                    <td className="mono">{ev.eventType}</td>
                    <td className="mono">{ev.source}</td>
                    <td className="mono">{JSON.stringify(ev.details)}</td>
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
