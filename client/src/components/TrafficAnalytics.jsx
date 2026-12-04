import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api.js';
import { evaluatedTrafficRows, recordedTrafficRows, TRAFFIC_METRICS } from '../lib/trafficAnalytics.js';
import { scenarioName } from '../lib/labels.js';
import { fmt } from '../lib/format.js';
import ChartTooltip from './ChartTooltip.jsx';

/** Compare actual evaluated results or recent completed runs, refreshing when a live run finishes. */
export default function TrafficAnalytics({ result }) {
  const [metric, setMetric] = useState('avg_waiting_time');
  const [range, setRange] = useState('evaluated');
  const [summary, setSummary] = useState(null);
  const [runs, setRuns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Cancel stale responses when filters change; fetch run details in small batches to limit load.
  useEffect(() => {
    let cancelled = false;
    async function loadResults() {
      setLoading(true);
      setError('');
      try {
        if (range === 'evaluated') {
          const data = await api.summary();
          if (!cancelled) setSummary(data);
        } else {
          const data = await api.runs(100);
          const candidates = data.runs.filter(run => run.has_result && ['fixed', 'adaptive'].includes(run.controller));
          const details = [];
          for (let start = 0; start < candidates.length && !cancelled; start += 5) {
            details.push(...await Promise.all(candidates.slice(start, start + 5).map(run => api.run(run.id))));
          }
          if (!cancelled) setRuns(details);
        }
      } catch (failure) {
        if (!cancelled) setError(failure.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadResults();
    return () => { cancelled = true; };
  }, [range, result]);

  const rows = useMemo(() => (range === 'evaluated' ? evaluatedTrafficRows(summary, metric)
    : recordedTrafficRows(runs, metric, Number(range))).map(row => ({ ...row, label: scenarioName(row.scenario) })), [summary, runs, metric, range]);
  const { unit } = TRAFFIC_METRICS[metric];

  return (
    <>
      <div className="analytics-filters">
        <label className="field">Metric<select aria-label="Metric" value={metric} onChange={event => setMetric(event.target.value)}>
          {Object.entries(TRAFFIC_METRICS).map(([key, value]) => <option key={key} value={key}>{value.label} ({value.unit})</option>)}
        </select></label>
        <label className="field">Time range<select aria-label="Time range" value={range} onChange={event => setRange(event.target.value)}>
          <option value="evaluated">Evaluated results</option><option value="1">Past 24 hours</option>
          <option value="7">Past 7 days</option><option value="30">Past 30 days</option>
        </select></label>
      </div>
      <div className="analytics-chart" aria-label={`${TRAFFIC_METRICS[metric].label} by scenario`}>
        {loading ? <p className="analytics-empty" role="status">Loading simulation results…</p>
          : error ? <p className="analytics-empty bad" role="alert">{error}</p>
            : !rows.length ? <p className="analytics-empty" role="status">No measured results for this metric and time range. Choose another metric or run a fixed-time and adaptive simulation.</p>
              : <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows} margin={{ top: 24, right: 16, bottom: 16, left: 0 }} accessibilityLayer>
                  <CartesianGrid vertical={false} stroke="var(--grid)" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: 'var(--text-secondary)', fontSize: 13 }} />
                  <YAxis tickLine={false} axisLine={false} width={64} tick={{ fill: 'var(--text-secondary)', fontSize: 13 }}
                    label={{ value: unit, position: 'insideTopLeft', offset: -18, fill: 'var(--text-secondary)' }} />
                  <Tooltip cursor={{ fill: 'var(--surface-2)' }} content={<ChartTooltip valueFormatter={value => `${fmt(value, 1)} ${unit}`} />} />
                  <Legend iconType="square" wrapperStyle={{ fontSize: 13, paddingTop: 16 }} />
                  <Bar dataKey="conventional" name="Conventional (fixed-time)" fill="#23618C" maxBarSize={64} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="adaptive" name="Adaptive" fill="#167D8D" maxBarSize={64} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>}
      </div>
      <p className="small muted analytics-note">{range === 'evaluated'
        ? `Evaluated scenario means${summary?.generated_at ? ` · report dated ${summary.generated_at.slice(0, 10)}` : ''}.`
        : 'Mean of completed fixed-time and adaptive runs, filtered by start date; searches the latest 100 stored runs. Run settings may differ.'}
        {' '}Missing measurements are left blank. These results are separate from the live intersection.</p>
    </>
  );
}
