import { describe, expect, it } from 'vitest';
import { angleDelta, fitRate, SimPlayout } from '../../../client/src/lib/simPlayout.js';

// A frame with one car per [id, x] at y = 0, heading east (90 deg)
const frame = (t, sentAt, cars, runId = 'r1') => ({
  run_id: runId, t, sent_at: sentAt, fields: ['id', 'x', 'y', 'angle', 'flags', 'kind'],
  rows: cars.map(([id, x, angle = 90]) => [id, x, 0, angle, 0, 0]),
});

/** Feed frames (arrival = send time + latency) and run the clock at 60 fps; returns car positions per tick. */
function play(frames, { latency = 40, until, id = 'c' } = {}) {
  const p = new SimPlayout();
  const xs = [];
  let next = 0;
  for (let now = frames[0].sent_at + latency; now <= until; now += 1000 / 60) {
    while (next < frames.length && frames[next].sent_at + latency <= now) p.push(frames[next++], now);
    const sim = p.time(now);
    const pose = p.sample(id, sim);
    if (pose) xs.push([now, pose.x, sim]);
  }
  return { p, xs };
}

/** Largest relative change in speed between consecutive 100 ms windows, ignoring the first `skip` ms. */
function speeds(xs, skip) {
  const out = [];
  const start = xs.findIndex(([now]) => now >= xs[0][0] + skip);
  for (let i = start + 6; i < xs.length; i += 6) out.push((xs[i][1] - xs[i - 6][1]) / ((xs[i][0] - xs[i - 6][0]) / 1000));
  return out;
}

describe('fitRate', () => {
  it('fits the simulated seconds per millisecond through jittered samples', () => {
    const fit = fitRate([[0, 10], [1000, 12], [2000, 13], [3000, 16]]);
    expect(fit.rate).toBeCloseTo(0.0019, 4);
    expect(fitRate([[5, 1]])).toBeNull();
    expect(fitRate([[5, 1], [5, 2]])).toBeNull();
  });
});

describe('angleDelta', () => {
  it('turns the short way across north', () => {
    expect(angleDelta(350, 10)).toBe(20);
    expect(angleDelta(10, 280)).toBe(-90);
  });
});

describe('SimPlayout', () => {
  it('moves a car at 10 m/s without stopping between frames (1x, steady frames)', () => {
    const frames = Array.from({ length: 12 }, (_, k) => frame(k, 1000 * k, [['c', 10 * k]]));
    const v = speeds(play(frames, { until: 11000 }).xs, 3500);
    expect(Math.min(...v)).toBeGreaterThan(8.5);
    expect(Math.max(...v)).toBeLessThan(11.5);
  });

  it('keeps an even speed at 2x when frames carry 1 or 2 simulated seconds (the stop-go bug)', () => {
    // The gateway sends once a second; the simulation advances 2 s per second, sampled unevenly
    const steps = [1, 2, 1, 2, 2, 1, 2, 2, 2, 1, 2, 2, 1, 2];
    let t = 0;
    const frames = [frame(0, 0, [['c', 0]])];
    steps.forEach((dt, k) => { t += dt; frames.push(frame(t, 1000 * (k + 1) + (k % 3) * 7, [['c', 10 * t]])); });
    const v = speeds(play(frames, { until: 14000 }).xs, 5000);
    // 10 m per simulated second at 2x = about 20 m per wall second; never a stop
    expect(Math.min(...v)).toBeGreaterThan(12);
    expect(Math.max(...v)).toBeLessThan(28);
  });

  it('does not stop between frames at 0.5x (2 s between frames)', () => {
    const frames = Array.from({ length: 10 }, (_, k) => frame(k, 2080 * k, [['c', 10 * k]]));
    const v = speeds(play(frames, { until: 19000 }).xs, 7000);
    expect(Math.min(...v)).toBeGreaterThan(3.5);
  });

  it('adapts within seconds when the playback speed drops from 2x to 0.5x, without stalling', () => {
    // 2x: one frame a second carrying 2 simulated seconds; then 0.5x: one frame every 2 s carrying 1
    const frames = [];
    let t = 0;
    let sent = 0;
    for (let k = 0; k < 10; k += 1) { frames.push(frame(t, sent, [['c', 10 * t]])); t += 2; sent += 1000; }
    for (let k = 0; k < 10; k += 1) { frames.push(frame(t, sent, [['c', 10 * t]])); t += 1; sent += 2000; }
    const { xs } = play(frames, { until: sent - 2000 });
    // From 3 s after the change on, the car keeps moving (0.5x of 10 m/s = 5 m per wall second)
    const change = 10_000 + 3000;
    const v = speeds(xs.filter(([now]) => now >= change), 0);
    expect(Math.min(...v)).toBeGreaterThan(1.2);
    expect(Math.max(...v)).toBeLessThan(12);
  });

  it('adapts when the playback speed rises from 0.5x to 2x', () => {
    const frames = [];
    let t = 0;
    let sent = 0;
    for (let k = 0; k < 6; k += 1) { frames.push(frame(t, sent, [['c', 10 * t]])); t += 1; sent += 2000; }
    for (let k = 0; k < 12; k += 1) { frames.push(frame(t, sent, [['c', 10 * t]])); t += 2; sent += 1000; }
    const p = play(frames, { until: sent - 1000 }).p;
    // After the change the clock follows the new pace: close behind the newest frame again
    expect(p.frames.at(-1).t - p.sim).toBeLessThan(4);
    expect(p._rate * 1000).toBeCloseTo(2, 0);
  });

  it('copes with the browser receiving frames in 500 ms batches', () => {
    const frames = Array.from({ length: 12 }, (_, k) => frame(k, 1000 * k, [['c', 10 * k]]));
    const p = new SimPlayout();
    const xs = [];
    let next = 0;
    for (let now = 0; now <= 11500; now += 1000 / 60) {
      const batch = Math.floor(now / 500) * 500; // commits every 500 ms
      while (next < frames.length && frames[next].sent_at + 40 <= batch) p.push(frames[next++], now);
      const sim = p.time(now);
      const pose = p.sample('c', sim);
      if (pose) xs.push([now, pose.x]);
    }
    const v = speeds(xs, 4000);
    expect(Math.min(...v)).toBeGreaterThan(6);
  });

  it('never moves a car backwards', () => {
    const steps = [1, 2, 1, 2, 2, 1, 1, 3, 1, 2];
    let t = 0;
    const frames = [frame(0, 0, [['c', 0]])];
    steps.forEach((dt, k) => { t += dt; frames.push(frame(t, 1000 * (k + 1) + ((k * 37) % 90), [['c', 5 * t]])); });
    const { xs } = play(frames, { until: 11000, latency: 120 });
    for (let i = 1; i < xs.length; i += 1) expect(xs[i][1]).toBeGreaterThanOrEqual(xs[i - 1][1] - 1e-9);
  });

  it('interpolates the heading the short way and holds a stopped car still', () => {
    const p = new SimPlayout();
    p.push(frame(0, 0, [['c', 0, 350]]), 0);
    p.push(frame(1, 1000, [['c', 0, 10]]), 1000);
    expect(p.sample('c', 0.5).angle).toBeCloseTo(360, 6);
    expect(p.sample('c', 0.5).x).toBe(0);
  });

  it('extrapolates a late frame only briefly, then holds', () => {
    const p = new SimPlayout();
    p.push(frame(0, 0, [['c', 0]]), 0);
    p.push(frame(1, 1000, [['c', 10]]), 1000);
    expect(p.sample('c', 1.2).x).toBeCloseTo(12, 6);
    expect(p.sample('c', 5).x).toBeCloseTo(13.5, 6); // capped at 0.35 s ahead
  });

  it('starts over for a new run and shows only the cars of the frame being played', () => {
    const p = new SimPlayout();
    p.push(frame(10, 0, [['a', 0]]), 0);
    p.push(frame(11, 1000, [['a', 1], ['b', 0]]), 1000);
    p.time(1000);
    expect(p.current().rows.map((r) => r[0])).toEqual(['a']);
    p.push(frame(0, 2000, [['z', 0]], 'r2'), 2000);
    expect(p.frames).toHaveLength(1);
    expect(p.sample('a', 10)).toBeNull();
    expect(p.sample('z', 0).x).toBe(0);
  });

  it('accepts the init snapshot without a run id or send time, then continues with the live frames', () => {
    const p = new SimPlayout();
    p.push({ t: 4, rows: [['c', 40, 0, 90, 0, 0]] }, 100);
    p.push(frame(5, 50_000, [['c', 50]]), 1100);
    expect(p.frames.map((f) => f.t)).toEqual([4, 5]);
    p.push(frame(5, 51_000, [['c', 50]]), 2100); // duplicate t: ignored
    expect(p.frames).toHaveLength(2);
  });

  it('restarts the pace after a pause instead of fitting across it', () => {
    const p = new SimPlayout();
    for (let k = 0; k < 5; k += 1) p.push(frame(k, 1000 * k, [['c', k]]), 1000 * k + 30);
    p.push(frame(5, 30_000, [['c', 5]]), 30_030);
    expect(p.frames.map((f) => f.t)).toEqual([4, 5]);
  });
});
