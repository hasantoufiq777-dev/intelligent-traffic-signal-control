const CHANNELS = ['x', 'z', 'yaw'];
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** Keep each curve handle between the two received poses so the car cannot overshoot. */
function handle(delta, velocity, duration) {
  if (!delta) return 0;
  return delta * clamp((velocity * duration) / delta, 0, 1.5) / 3;
}

/** Sample a bounded cubic path and its velocity at a browser animation timestamp. */
export function sampleMotion(track, now, pose, velocity) {
  const t = clamp((now - track.started) / track.duration, 0, 1);
  const u = 1 - t;
  for (const key of CHANNELS) {
    const a = track.from[key];
    const b = track.first[key];
    const c = track.last[key];
    const d = track.target[key];
    pose[key] = a * u ** 3 + 3 * b * u * u * t + 3 * c * u * t * t + d * t ** 3;
    if (velocity) velocity[key] = now > track.started + track.duration ? 0
      : 3 * ((b - a) * u * u + 2 * (c - b) * u * t + (d - c) * t * t) / track.duration;
  }
}

/** Carry the rendered velocity into the next update and ease to stops confirmed by SUMO. */
export function retargetMotion(previous, target, now, duration, interval) {
  const from = { ...target };
  const velocity = { x: 0, z: 0, yaw: 0 };
  if (previous) {
    sampleMotion(previous, now, from, velocity);
    const turn = target.yaw - previous.target.yaw;
    target = { ...target, yaw: previous.target.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) };
  }
  const first = {};
  const last = {};
  for (const key of CHANNELS) {
    const delta = target[key] - from[key];
    const targetVelocity = previous ? (target[key] - previous.target[key]) / interval : 0;
    first[key] = from[key] + handle(delta, velocity[key], duration);
    last[key] = target[key] - handle(delta, targetVelocity, duration);
  }
  return { from, first, last, target, started: now, duration };
}
