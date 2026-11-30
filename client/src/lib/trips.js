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

// Driving habits over the trips with a report: average speed, stops per km, fuel per 100 km and
// CO2 per km, all weighted by distance (a long trip counts more than a short one). Null without distance.
export function drivingHabits(trips) {
  const s = summariseTrips(trips);
  const km = s.distance_km;
  if (!(km > 0)) return { avg_speed_kmh: null, stops_per_km: null, fuel_l_per_100km: null, co2_g_per_km: null };
  return {
    avg_speed_kmh: s.time_s > 0 ? km / (s.time_s / 3600) : null,
    stops_per_km: s.stops / km,
    fuel_l_per_100km: (s.fuel_l / km) * 100,
    co2_g_per_km: (s.co2_kg * 1000) / km,
  };
}

// The rating word of an eco score, the same bands as the simulation (sim/eco_selection.py: 85, 70, 55).
export function ratingOf(pct) {
  if (!isNum(pct)) return null;
  return pct >= 85 ? 'eco' : pct >= 70 ? 'good' : pct >= 55 ? 'fair' : 'wasteful';
}
