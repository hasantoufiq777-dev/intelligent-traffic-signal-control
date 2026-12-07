// Smooth vehicle playback on the simulation's own clock.
//
// The gateway sends at most one map frame per second, always the latest. The simulation steps at its
// own pace (1 simulated second per 1 s at 1x, per 0.5 s at 2x or while someone drives, per 2 s at 0.5x),
// so consecutive frames can carry 1, 2 or more simulated seconds over the same wall-clock gap, and the
// browser receives them in 500 ms batches. Animating "one frame per gap" therefore made cars crawl,
// surge, or arrive early and wait: stop, move, stop.
//
// Here every frame is placed on the simulation timeline by its `t`. A playout clock runs a little behind
// the newest frame at the measured simulated-seconds-per-millisecond rate (a least-squares fit over the
// recent frames, so the gateway's sampling jitter is averaged out), and each car's position is
// interpolated between the two frames around that time. SUMO moves a car at a constant speed within a
// one-second step, so linear interpolation in simulated time reproduces the simulated motion exactly.

const MAX_FRAMES = 10; // frames kept per run (about 10 s at 1x)
const FIT_FRAMES = 6; // at most this many frames in the rate fit...
const FIT_WINDOW_MS = 5000; // ...and only those sent in the last 5 s (a speed change is picked up quickly)
const RATE_JUMP = [0.55, 1.7]; // two frame gaps in a row this far off the fitted rate: the speed changed
const HEADROOM_MS = 180; // less than SAFETY_MS: closer than this to the newest frame, slow down gently instead of stopping
const MAX_RATE = 0.02; // simulated seconds per wall millisecond (20x), guards against bad stamps
const RESET_WALL_GAP_MS = 6000; // a longer silence (pause, reconnect) restarts the clock
const RESET_SIM_JUMP_S = 60; // a jump this far ahead (seek, new scenario) restarts the clock
const SAFETY_MS = 300; // extra delay beyond the longest recent frame gap (absorbs arrival jitter)
const SNAP_S = 4; // clock error beyond which the clock jumps instead of easing
const EASE_MS = 900; // time constant to absorb clock error
const MAX_EXTRAPOLATE_S = 0.35; // a late frame: keep moving this far (simulated seconds), then hold

const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** Shortest signed difference between two headings in degrees, in [-180, 180). */
export const angleDelta = (from, to) => ((((to - from) % 360) + 540) % 360) - 180;

/** Least-squares line t = a + rate * stamp over the points; null with fewer than two distinct stamps. */
export function fitRate(points) {
  if (points.length < 2) return null;
  const n = points.length;
  let ms = 0;
  let mt = 0;
  for (const [s, t] of points) { ms += s; mt += t; }
  ms /= n;
  mt /= n;
  let num = 0;
  let den = 0;
  for (const [s, t] of points) { num += (s - ms) * (t - mt); den += (s - ms) ** 2; }
  if (den <= 0) return null;
  const rate = clamp(num / den, 0, MAX_RATE);
  return { rate, at: (stamp) => mt + rate * (stamp - ms) };
}

export class SimPlayout {
  constructor() {
    this.reset(null);
  }

  reset(runId) {
    this.runId = runId;
    this.frames = []; // [{ t, sent, local, rows: Map(id -> row), frame }], ascending t
    this.offset = Infinity; // browser clock - gateway clock, the smallest seen (least delayed frame)
    this.sim = null; // playout position on the simulation timeline (seconds)
    this.lastNow = null;
    this.version = 0; // increments when the frame under the playout position changes
    this._current = null;
    this.fitFromT = -Infinity; // frames older than this are left out of the rate fit (before a speed change)
    this._rate = null; // last fitted rate
  }

  /** Add a frame `{ run_id, t, rows, fields, sent_at }` received at browser time `now` (ms). */
  push(frame, now) {
    if (!frame || !Number.isFinite(frame.t)) return;
    // The snapshot in "init" carries no run id: it belongs to whatever run is playing
    if (frame.run_id != null && this.runId != null && frame.run_id !== this.runId) this.reset(frame.run_id);
    if (frame.run_id != null) this.runId = frame.run_id;
    const last = this.frames[this.frames.length - 1];
    if (last && frame.t <= last.t) {
      if (frame.t < last.t - 1) this.reset(frame.run_id ?? this.runId); // the run restarted or went back in time
      else return; // duplicate or out-of-order frame
    }
    const sent = Number.isFinite(frame.sent_at) ? frame.sent_at : null;
    if (sent != null) this.offset = Math.min(this.offset, now - sent);
    const entry = { t: frame.t, sent, local: now, rows: new Map(), frame };
    for (const row of frame.rows ?? []) entry.rows.set(row[0], row);
    const prev = this.frames[this.frames.length - 1];
    if (prev && (this._stamp(entry) - this._stamp(prev) > RESET_WALL_GAP_MS || frame.t - prev.t > RESET_SIM_JUMP_S)) {
      // Resumed after a pause or a long silence: the old frames say nothing about the pace now
      this.frames = [prev];
    }
    this.frames.push(entry);
    if (this.frames.length > MAX_FRAMES) this.frames.shift();
    this._detectSpeedChange();
  }

  /**
   * Playback speed changed (0.5x / 1x / 2x / 4x, or a driver took a car): when the last two frame gaps
   * both disagree strongly with the fitted rate, fit only the frames from the change on.
   */
  _detectSpeedChange() {
    const fs = this.frames;
    if (fs.length < 3 || !this._rate) return;
    const inst = (a, b) => (b.t - a.t) / Math.max(1, this._stamp(b) - this._stamp(a)) / this._rate;
    const r1 = inst(fs[fs.length - 3], fs[fs.length - 2]);
    const r2 = inst(fs[fs.length - 2], fs[fs.length - 1]);
    if ((r1 < RATE_JUMP[0] && r2 < RATE_JUMP[0]) || (r1 > RATE_JUMP[1] && r2 > RATE_JUMP[1])) {
      this.fitFromT = fs[fs.length - 3].t;
    }
  }

  /** A frame's send time on the gateway clock (its arrival time, mapped, when the gateway gave none). */
  _stamp(f) {
    return f.sent ?? f.local - this._offset();
  }

  /** Browser clock minus gateway clock, from the least delayed frame; 0 before any stamped frame. */
  _offset() {
    return Number.isFinite(this.offset) ? this.offset : 0;
  }

  /** Simulated seconds per wall millisecond, and the target playout time at browser time `now`. */
  _target(now) {
    const newest = this._stamp(this.frames[this.frames.length - 1]);
    let recent = this.frames.filter((f) => f.t >= this.fitFromT && newest - this._stamp(f) <= FIT_WINDOW_MS).slice(-FIT_FRAMES);
    if (recent.length < 2) recent = this.frames.slice(-2);
    const fit = fitRate(recent.map((f) => [this._stamp(f), f.t]));
    if (!fit) return null;
    this._rate = fit.rate;
    let maxGap = 0;
    for (let i = 1; i < recent.length; i += 1) maxGap = Math.max(maxGap, this._stamp(recent[i]) - this._stamp(recent[i - 1]));
    // Stay one full frame gap (plus a margin) behind, so the next frame is always there in time
    const lag = fit.rate * (maxGap + SAFETY_MS);
    return { rate: fit.rate, time: fit.at(now - this._offset()) - lag };
  }

  /** Playout position (simulated seconds) at browser time `now`; advances once per distinct `now`. */
  time(now) {
    if (!this.frames.length) return null;
    if (now === this.lastNow && this.sim != null) return this.sim;
    const first = this.frames[0].t;
    const newest = this.frames[this.frames.length - 1].t;
    const target = this._target(now);
    if (this.sim == null || !target) {
      this.sim = this.sim == null ? first : this.sim;
    } else {
      const dt = this.lastNow == null ? 0 : clamp(now - this.lastNow, 0, 250);
      // Running out of received frames (a late frame, or the pace just dropped): slow down smoothly
      // as the newest frame gets near, rather than reaching it at full speed and stopping dead
      const headroom = newest - this.sim;
      const minHead = target.rate * HEADROOM_MS;
      const governor = minHead > 0 ? clamp(headroom / minHead, 0.15, 1) : 1;
      const ahead = this.sim + target.rate * dt * governor;
      const err = target.time - ahead;
      if (Math.abs(err) > SNAP_S) this.sim = Math.max(first, target.time);
      // Ease towards the target; never run backwards (a car must not reverse on screen)
      else this.sim = Math.max(this.sim, ahead + err * Math.min(1, dt / EASE_MS) * (err > 0 ? governor : 1));
    }
    this.sim = clamp(this.sim, first, newest + MAX_EXTRAPOLATE_S);
    this.lastNow = now;
    const cur = this._frameAt(this.sim);
    if (cur !== this._current) {
      this._current = cur;
      this.version += 1;
    }
    return this.sim;
  }

  /** The newest frame at or before simulated time `sim` (or the oldest one). */
  _frameAt(sim) {
    let found = this.frames[0];
    for (const f of this.frames) {
      if (f.t <= sim) found = f;
      else break;
    }
    return found;
  }

  /** The original frame under the playout position: which cars are on the map right now. */
  current() {
    return this._current?.frame ?? this.frames[0]?.frame ?? null;
  }

  /**
   * Position of vehicle `id` at simulated time `sim`: `{ x, y, angle }` in SUMO coordinates and degrees,
   * or null when the vehicle is not in any frame around that time.
   */
  sample(id, sim) {
    const fs = this.frames;
    let i = -1;
    for (let k = 0; k < fs.length; k += 1) {
      if (fs[k].t <= sim) i = k;
      else break;
    }
    if (i < 0) {
      const row = fs[0]?.rows.get(id);
      return row ? { x: row[1], y: row[2], angle: row[3] } : null;
    }
    const a = fs[i].rows.get(id);
    if (!a) return null;
    const next = fs[i + 1];
    const b = next?.rows.get(id);
    if (b) {
      const k = clamp((sim - fs[i].t) / (next.t - fs[i].t), 0, 1);
      return { x: lerp(a[1], b[1], k), y: lerp(a[2], b[2], k), angle: a[3] + angleDelta(a[3], b[3]) * k };
    }
    // No newer frame for this car (it is leaving, or the next frame is late): continue briefly at its
    // last measured velocity rather than stopping dead, then hold
    const prevF = fs[i - 1];
    const p = prevF?.rows.get(id);
    const over = clamp(sim - fs[i].t, 0, MAX_EXTRAPOLATE_S);
    if (!p || over <= 0) return { x: a[1], y: a[2], angle: a[3] };
    const span = fs[i].t - prevF.t;
    return { x: a[1] + ((a[1] - p[1]) / span) * over, y: a[2] + ((a[2] - p[2]) / span) * over, angle: a[3] };
  }
}
