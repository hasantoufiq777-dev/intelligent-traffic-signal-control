import { describe, expect, it } from 'vitest';
import { retargetMotion, sampleMotion } from './vehicleMotion.js';

const pose = (x, yaw = 0) => ({ x, z: 0, yaw });
const at = (track, time) => {
  const result = {};
  sampleMotion(track, time, result);
  return result;
};

describe('3D vehicle motion', () => {
  it('keeps position and velocity continuous when an update arrives before the previous one settles', () => {
    const initial = retargetMotion(null, pose(0), 0, 1000, 1000);
    const moving = retargetMotion(initial, pose(10), 1000, 1050, 1000);
    const next = retargetMotion(moving, pose(20), 2000, 1050, 1000);
    const oldVelocity = {};
    const newVelocity = {};
    sampleMotion(moving, 2000, {}, oldVelocity);
    sampleMotion(next, 2000, {}, newVelocity);
    expect(at(next, 2000)).toEqual(at(moving, 2000));
    expect(newVelocity.x).toBeCloseTo(oldVelocity.x, 8);
  });

  it('reaches a reported stop without overshooting or drifting when frames stop arriving', () => {
    const initial = retargetMotion(null, pose(0), 0, 1000, 1000);
    const moving = retargetMotion(initial, pose(10), 1000, 1100, 1000);
    const stopped = retargetMotion(moving, pose(10), 2000, 1100, 1000);
    const velocity = {};
    sampleMotion(stopped, 3100, {}, velocity);
    expect(velocity.x).toBe(0);
    for (let time = 2000; time <= 3100; time += 20) expect(at(stopped, time).x).toBeLessThanOrEqual(10);
    expect(at(stopped, 10000)).toEqual(pose(10));
  });

  it('turns across the heading boundary without spinning the long way around', () => {
    const initial = retargetMotion(null, pose(0, Math.PI - 0.1), 0, 1000, 1000);
    const turning = retargetMotion(initial, pose(5, -Math.PI + 0.1), 1000, 1000, 1000);
    expect(at(turning, 1500).yaw).toBeGreaterThan(Math.PI - 0.1);
    expect(at(turning, 2000).yaw).toBeCloseTo(Math.PI + 0.1);
  });
});
