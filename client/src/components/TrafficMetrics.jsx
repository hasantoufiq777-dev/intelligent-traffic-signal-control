import { congestionLevel } from './NetworkStatus.jsx';
import { fmt, isNum } from '../lib/format.js';

/** Show only measurements delivered by the current live run; stopped runs have no active metrics. */
export default function TrafficMetrics({ latest, running, onInspect }) {
  const metrics = running ? latest?.metrics : null;
  const congestion = running ? congestionLevel(latest) : null;
  const values = [
    ['Active Vehicles', metrics?.n_vehicles ?? '—', 'vehicles on the road', 'vehicles'],
    ['Average Waiting Time', isNum(metrics?.avg_wait) ? `${fmt(metrics.avg_wait, 1)} s` : '—', 'current vehicle average', 'waiting'],
    ['Network Flow', isNum(metrics?.throughput) ? fmt(metrics.throughput, 0) : '—', 'completed vehicles / hour', 'flow'],
    ['Congestion Level', congestion?.text ?? '—', congestion?.sub || 'waiting for live data', 'queues', congestion?.text === 'Heavy' ? 'heavy-traffic' : congestion?.cls],
  ];
  return <section className="traffic-metrics" aria-label="Live traffic metrics">
    {values.map(([label, value, note, metric, className]) => <div className="traffic-metric" key={label}>
      <h2>{label}</h2><strong className={`num ${className || ''}`}>{value}</strong><span>{note}</span>
      {running && <button type="button" className="metric-trend" aria-label={`View ${label === 'Congestion Level' ? 'queue' : label.toLowerCase()} trend`}
        onClick={() => onInspect(metric)}>View trend</button>}
    </div>)}
  </section>;
}
