// Comparisons use the exact fixed and adaptive controller results; other variants are not pooled.
export const TRAFFIC_METRICS = {
  avg_waiting_time: { label: 'Waiting time', unit: 's' },
  throughput_veh_per_hr: { label: 'Throughput', unit: 'veh/h' },
  max_queue: { label: 'Maximum queue', unit: 'vehicles' },
  trips_completed: { label: 'Completed trips', unit: 'vehicles' },
};

/** Convert evaluated scenario means to chart rows without turning missing measurements into zero. */
export function evaluatedTrafficRows(summary, metric) {
  return Object.entries(summary?.suites?.signals || {}).map(([scenario, controllers]) => ({
    scenario,
    conventional: controllers.fixed?.[metric]?.mean ?? null,
    adaptive: controllers.adaptive?.[metric]?.mean ?? null,
  })).filter(row => Number.isFinite(row.conventional) || Number.isFinite(row.adaptive));
}

/** Average completed runs by scenario within the requested calendar window. */
export function recordedTrafficRows(details, metric, days, now = Date.now()) {
  const groups = new Map();
  const cutoff = now - days * 86400000;
  for (const { run, result } of details) {
    const time = Date.parse(run.started_at);
    const value = result?.metrics?.[metric];
    if (run.status !== 'finished' || !Number.isFinite(time) || time < cutoff || time > now || !Number.isFinite(value)) continue;
    const series = run.controller === 'fixed' ? 'conventional' : run.controller === 'adaptive' ? 'adaptive' : null;
    if (!series) continue;
    if (!groups.has(run.scenario)) {
      groups.set(run.scenario, { scenario: run.scenario, conventional: [], adaptive: [] });
    }
    groups.get(run.scenario)[series].push(value);
  }
  const average = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  return [...groups.values()].map(({ scenario, conventional, adaptive }) => ({
    scenario,
    conventional: average(conventional),
    adaptive: average(adaptive),
  }));
}
