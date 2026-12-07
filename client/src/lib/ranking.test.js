import { describe, expect, it } from 'vitest';
import { rankRoads } from './ranking.js';

const road = (score, extra = {}) => ({ score, waiting: score, max_wait_s: 0, down_status: 'clear', ...extra });

describe('rankRoads (queue levelling)', () => {
  it('ranks by cars waiting', () => {
    const dyn = { mode: 'level', roads: { N: road(2), E: road(6), S: road(1), W: road(0) } };
    expect(rankRoads(dyn)).toEqual({ E: 1, N: 2, S: 3, W: 4 });
  });

  it('breaks a tie by the longest single wait, like the controller', () => {
    const dyn = { mode: 'level', roads: { E: road(2, { max_wait_s: 5 }), S: road(2, { max_wait_s: 40 }) } };
    expect(rankRoads(dyn)).toEqual({ S: 1, E: 2 });
  });

  it('puts a road whose way ahead is blocked behind roads that can move', () => {
    const dyn = { mode: 'level', roads: { N: road(8, { down_status: 'blocked' }), E: road(2) } };
    expect(rankRoads(dyn)).toEqual({ E: 1, N: 2 });
  });

  it('puts a closed road last', () => {
    const dyn = { mode: 'level', roads: { N: road(5, { down_status: 'closed' }), E: road(1) } };
    expect(rankRoads(dyn)).toEqual({ E: 1, N: 2 });
  });
});

describe('rankRoads (dynamic score)', () => {
  it('ranks by score, ties to the longest wait, and ignores the road ahead (already in the score)', () => {
    const dyn = { mode: 'dynamic', roads: { N: road(3.5, { down_status: 'blocked' }), E: road(3.5, { max_wait_s: 9 }), S: road(1) } };
    expect(rankRoads(dyn)).toEqual({ E: 1, N: 2, S: 3 });
  });

  it('copes with no data', () => {
    expect(rankRoads(null)).toEqual({});
  });
});
