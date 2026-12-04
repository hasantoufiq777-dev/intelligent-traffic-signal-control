import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmt, isNum } from '../lib/format.js';
import ChartTooltip from './ChartTooltip.jsx';
import TrafficAnalytics from './TrafficAnalytics.jsx';

const LIVE_METRICS = {
  vehicles: { label: 'Active vehicles', unit: 'vehicles', read: state => state.metrics?.n_vehicles },
  waiting: { label: 'Average waiting time', unit: 's', read: state => state.metrics?.avg_wait },
  flow: { label: 'Throughput', unit: 'veh/h', read: state => state.metrics?.throughput },
  queues: { label: 'Vehicles queued at signals', unit: 'vehicles', read: state => {
    const queues = Object.values(state.tls ?? {}).flatMap(signal => Object.values(signal.queues ?? {})).filter(isNum);
    return queues.length ? queues.reduce((sum, count) => sum + count, 0) : null;
  } },
};

/** Plot the current run's received states on a simulated-time axis. */
function LiveTrafficChart({ states, connection, nowPlaying, metric, onMetricChange }) {
  const [windowSeconds, setWindowSeconds] = useState(60);
  const { label, unit, read } = LIVE_METRICS[metric];
  const latest = states.at(-1)?.t;
  const points = useMemo(() => states.filter(state => isNum(state.t) && state.t > latest - windowSeconds)
    .map(state => ({ t: state.t, value: read(state) ?? null })), [states, latest, windowSeconds, read]);
  const hasData = points.some(point => isNum(point.value));
  const status = connection !== 'connected' ? 'Waiting for a connection'
    : nowPlaying?.playback?.paused ? 'Paused'
      : nowPlaying?.lifecycle === 'RUNNING' ? (hasData ? 'Streaming' : 'Waiting for measurements')
        : nowPlaying?.lifecycle === 'STARTING' ? 'Starting simulation' : hasData ? 'Last received data' : 'No active simulation';

  return (
    <>
      <p className="live-chart-status small" role="status"><strong>{status}</strong></p>
      <div className="analytics-filters">
        <label className="field">Metric<select aria-label="Live metric" value={metric} onChange={event => onMetricChange(event.target.value)}>
          {Object.entries(LIVE_METRICS).map(([key, item]) => <option key={key} value={key}>{item.label} ({item.unit})</option>)}
        </select></label>
        <label className="field">Simulation window<select aria-label="Simulation window" value={windowSeconds} onChange={event => setWindowSeconds(Number(event.target.value))}>
          {[30, 60, 120].map(seconds => <option key={seconds} value={seconds}>Last {seconds} s</option>)}
        </select></label>
      </div>
      <div className="analytics-chart" aria-label={`${label} over simulation time`}>
        {hasData ? <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 16, right: 16, bottom: 8, left: 0 }} accessibilityLayer>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="t" type="number" domain={[Math.max(0, latest - windowSeconds), Math.max(windowSeconds, latest)]}
              tickFormatter={time => `${time}s`} tickLine={false} minTickGap={20} stroke="var(--text-secondary)" />
            <YAxis width={48} domain={[0, 'auto']} tickLine={false} stroke="var(--text-secondary)" />
            <Tooltip content={<ChartTooltip labelFormatter={time => `Simulation time ${time} s`} valueFormatter={value => `${fmt(value, 1)} ${unit}`} />} />
            <Line dataKey="value" name={label} stroke="var(--accent)" strokeWidth={2} dot={points.length === 1} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer> : <p className="analytics-empty">{nowPlaying?.running ? 'No measurements for this metric yet.' : 'Start a simulation in Run control to see the live chart.'}</p>}
      </div>
      {hasData && <p className="small muted analytics-note">Latest sample at <span className="num" data-testid="live-chart-time">{latest} s</span> of simulated time.</p>}
    </>
  );
}

/** Default to live measurements and keep the evaluated and saved comparisons one click away. */
export default function DashboardAnalytics({ states, connection, nowPlaying, result, selection, onSelectionChange }) {
  const { mode, metric } = selection;
  const setMode = nextMode => onSelectionChange({ mode: nextMode, metric });
  return (
    <section className="card traffic-analytics" aria-labelledby="traffic-analytics-heading">
      <div className="card-head"><h2 id="traffic-analytics-heading" tabIndex={-1}>Traffic Analytics</h2></div>
      <div className="analytics-mode row" role="group" aria-label="Analytics source">
        <button type="button" className={`btn${mode === 'live' ? ' primary' : ''}`} aria-pressed={mode === 'live'} onClick={() => setMode('live')}>Live trends</button>
        <button type="button" className={`btn${mode === 'results' ? ' primary' : ''}`} aria-pressed={mode === 'results'} onClick={() => setMode('results')}>Compare results</button>
      </div>
      {mode === 'live' ? <LiveTrafficChart states={states} connection={connection} nowPlaying={nowPlaying} metric={metric}
        onMetricChange={nextMetric => onSelectionChange({ mode, metric: nextMetric })} /> : <TrafficAnalytics result={result} />}
    </section>
  );
}
