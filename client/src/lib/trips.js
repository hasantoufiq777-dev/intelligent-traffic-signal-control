// Summaries of driving trips (My trips page). A trip row: { started_at, status, report } where the
// report comes from the simulation (distance_m, travel_s, stops, fuel_ml, co2_g, eco_pct, ...).
import { isNum } from './format.js';

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// Totals over the trips that have a report, and the average eco score of those that have one.
export function summariseTrips(trips) {
  const reports = (trips ?? []).map((t) => t.report).filter(Boolean);
  const total = (key) => reports.reduce((a, r) => a + (isNum(r[key]) ? r[key] : 0), 0);
  const scores = reports.map((r) => r.eco_pct).filter(isNum);
  return {
    trips: (trips ?? []).length,
    with_report: reports.length,
    distance_km: total('distance_m') / 1000,
    time_s: total('travel_s'),
    stops: total('stops'),
    fuel_l: total('fuel_ml') / 1000,
    co2_kg: total('co2_g') / 1000,
    eco_pct: mean(scores),
    best_eco_pct: scores.length ? Math.max(...scores) : null,
  };
}

// The eco scores in driving order (oldest first), the latest `n`, for the progress bars.
export function ecoTrend(trips, n = 12) {
  return (trips ?? []).filter((t) => isNum(t.report?.eco_pct))
    .slice().sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)))
    .slice(-n).map((t) => ({ id: t.id, eco_pct: t.report.eco_pct, at: t.started_at }));
}

export const RATING_LABEL = { eco: 'Eco', good: 'Good', fair: 'Fair', wasteful: 'Wasteful' };
