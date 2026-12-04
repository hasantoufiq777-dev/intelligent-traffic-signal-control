import { describe, expect, it } from 'vitest';
import { evaluatedTrafficRows, recordedTrafficRows } from './trafficAnalytics.js';

describe('traffic result comparisons', () => {
  it('keeps unavailable series blank and preserves measured zero values', () => {
    const summary = { suites: { signals: { normal: { fixed: { max_queue: { mean: 0 } } }, empty: {} } } };
    expect(evaluatedTrafficRows(summary, 'max_queue')).toEqual([{ scenario: 'normal', conventional: 0, adaptive: null }]);
    expect(evaluatedTrafficRows(summary, 'trips_completed')).toEqual([]);
  });

  it('filters dates, unfinished runs and other controllers before averaging', () => {
    const now = Date.parse('2026-12-02T12:00:00Z');
    const run = (controller, value, age = 0, status = 'finished') => ({
      run: { scenario: 'normal', controller, status, started_at: new Date(now - age * 86400000).toISOString() },
      result: { metrics: { avg_waiting_time: value } },
    });
    const details = [run('fixed', 10), run('fixed', 20), run('adaptive', 8), run('fixed', 100, 9),
      run('adaptive_vanet', 90), run('adaptive', 99, 0, 'interrupted'), run('fixed', null), run('fixed', 40, -1)];
    expect(recordedTrafficRows(details, 'avg_waiting_time', 7, now)).toEqual([{ scenario: 'normal', conventional: 15, adaptive: 8 }]);
  });
});
