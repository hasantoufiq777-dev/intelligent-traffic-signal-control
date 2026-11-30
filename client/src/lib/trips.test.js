// Unit tests for the My trips summaries.
import { describe, expect, it } from 'vitest';
import { drivingHabits, ecoTrend, ratingOf, summariseTrips } from './trips.js';

const trips = [
  { id: 2, started_at: '2026-11-29T10:05:00Z', report: { distance_m: 1500, travel_s: 120, stops: 1, fuel_ml: 100, co2_g: 230, eco_pct: 90 } },
  { id: 1, started_at: '2026-11-29T10:00:00Z', report: { distance_m: 500, travel_s: 60, stops: 2, fuel_ml: 50, co2_g: 110, eco_pct: 60 } },
  { id: 3, started_at: '2026-11-29T10:10:00Z', report: null }, // still driving, or ended without a report
];

describe('summariseTrips', () => {
  it('adds up the trips that have a report and averages the eco scores', () => {
    const s = summariseTrips(trips);
    expect(s).toMatchObject({ trips: 3, with_report: 2, distance_km: 2, time_s: 180, stops: 3, eco_pct: 75, best_eco_pct: 90 });
    expect(s.fuel_l).toBeCloseTo(0.15);
    expect(s.co2_kg).toBeCloseTo(0.34);
  });

  it('handles no trips', () => {
    expect(summariseTrips([])).toMatchObject({ trips: 0, distance_km: 0, eco_pct: null, best_eco_pct: null });
    expect(summariseTrips(undefined).trips).toBe(0);
  });
});

describe('ecoTrend', () => {
  it('lists scored trips oldest first, the latest n', () => {
    expect(ecoTrend(trips).map((t) => t.eco_pct)).toEqual([60, 90]);
    expect(ecoTrend(trips, 1).map((t) => t.id)).toEqual([2]);
  });
});

describe('drivingHabits', () => {
  it('weights the habits by distance', () => {
    const h = drivingHabits(trips);
    expect(h.avg_speed_kmh).toBeCloseTo(40); // 2 km in 180 s
    expect(h.stops_per_km).toBeCloseTo(1.5);
    expect(h.fuel_l_per_100km).toBeCloseTo(7.5);
    expect(h.co2_g_per_km).toBeCloseTo(170);
  });

  it('gives nothing without distance', () => {
    expect(drivingHabits([])).toEqual({ avg_speed_kmh: null, stops_per_km: null, fuel_l_per_100km: null, co2_g_per_km: null });
  });
});

describe('ratingOf', () => {
  it('uses the simulation bands', () => {
    expect([85, 70, 55, 54.9, null].map(ratingOf)).toEqual(['eco', 'good', 'fair', 'wasteful', null]);
  });
});
