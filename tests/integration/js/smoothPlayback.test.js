// Integration: map frames from a running gateway (mock simulation) through the dashboard's playout
// clock (client/src/lib/simPlayout.js). The simulation runs faster than the gateway's frame rate, so
// each frame carries a varying number of simulated seconds: exactly the situation that made cars stop
// and go. The playout must advance evenly and cars must never stall or jump back.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SimPlayout } from '../../../client/src/lib/simPlayout.js';
import { connect, RUN, startGateway, waitFor } from './helpers.js';

describe('smooth playback of the live map', () => {
  let ctx;
  const frames = [];
  beforeAll(async () => {
    // 1 simulated second every 70 ms, frames at most every 250 ms: 3-4 simulated seconds per frame, uneven
    ctx = await startGateway({ MOCK_STEP_DELAY: '0.07', MOCK_MAX_STEPS: '120', STATE_INTERVAL_MS: '250' });
    const socket = connect(ctx.url, ctx.admin);
    socket.on('vehicles', (m) => frames.push({ m, at: performance.now() }));
    await new Promise((resolve, reject) => { socket.on('connect', resolve); socket.on('connect_error', reject); });
    await ctx.admin.post('/api/live/start').send({ ...RUN, scenario: 'emergency' }).expect(202);
    await waitFor(() => ctx.gw.live.lifecycle === 'STOPPED' && frames.length > 10, 40_000, 100, 'the run to finish');
    socket.close();
  });
  afterAll(async () => {
    await ctx?.gw.close();
  });

  it('receives frames that carry an uneven number of simulated seconds', () => {
    const steps = new Set(frames.slice(1).map((f, i) => f.m.t - frames[i].m.t));
    expect(frames.length).toBeGreaterThan(10);
    expect(steps.size).toBeGreaterThan(1); // the aliasing the playout clock has to absorb
    expect(frames.every((f) => Number.isFinite(f.m.sent_at) && f.m.run_id)).toBe(true);
  });

  it('plays the simulation clock at an even pace, never backwards and never stalling', () => {
    const p = new SimPlayout();
    const start = frames[0].at;
    const end = frames.at(-1).at;
    const clock = [];
    let next = 0;
    for (let now = start; now <= end; now += 1000 / 60) {
      while (next < frames.length && frames[next].at <= now) p.push(frames[next++].m, now);
      clock.push([now, p.time(now)]);
    }
    for (let i = 1; i < clock.length; i += 1) expect(clock[i][1]).toBeGreaterThanOrEqual(clock[i - 1][1]);
    // Pace in 250 ms windows after a 1.5 s warm-up, relative to the overall pace
    const warm = clock.findIndex(([now]) => now > start + 1500);
    const body = clock.slice(warm, -15);
    const overall = (body.at(-1)[1] - body[0][1]) / (body.at(-1)[0] - body[0][0]);
    const ratios = [];
    for (let i = 15; i < body.length; i += 15) {
      ratios.push((body[i][1] - body[i - 15][1]) / (body[i][0] - body[i - 15][0]) / overall);
    }
    expect(overall).toBeGreaterThan(0.005); // about 1/70 simulated seconds per millisecond
    expect(Math.min(...ratios)).toBeGreaterThan(0.45); // never a stop
    expect(Math.max(...ratios)).toBeLessThan(1.8); // never a surge
  });

  it('moves every car continuously between frames (no teleport, no hold at the old position)', () => {
    const p = new SimPlayout();
    for (const f of frames) p.push(f.m, f.at);
    const t0 = p.frames[0].t;
    const t1 = p.frames.at(-1).t;
    for (const id of p.frames.at(-1).rows.keys()) {
      let prev = null;
      for (let sim = t0; sim <= t1; sim += 0.05) {
        const pose = p.sample(id, sim);
        if (!pose) continue;
        if (prev) expect(Math.hypot(pose.x - prev.x, pose.y - prev.y)).toBeLessThan(5); // < 100 m/s
        prev = pose;
      }
    }
  });
});
