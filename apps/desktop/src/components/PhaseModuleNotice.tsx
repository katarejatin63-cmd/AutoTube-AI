interface PhaseModuleNoticeProps {
  title: string;
  phase: string;
  status: string;
  summary: string;
  plannedCapabilities: string[];
}

export function PhaseModuleNotice({
  title,
  phase,
  status,
  summary,
  plannedCapabilities
}: PhaseModuleNoticeProps) {
  return (
    <div className="card">
      <div className="card-header">
        <h3 className="card-title">{title}</h3>
        <div className="row-actions">
          <span className="badge accent">{phase}</span>
          <span className="badge warn">{status}</span>
        </div>
      </div>
      <p className="muted">{summary}</p>
      <ul style={{ color: 'var(--text-secondary)', paddingLeft: 18, marginBottom: 0 }}>
        {plannedCapabilities.map((item) => (
          <li key={item} style={{ marginBottom: 6 }}>
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
