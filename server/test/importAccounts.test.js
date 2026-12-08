// Driver accounts moved from one database to another: cars, trips and passwords arrive, nothing is overwritten.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db.js';
import { createFleet } from '../src/fleet.js';
import { exportAccounts, importAccounts, importFromEnv, pack } from '../src/importAccounts.js';

const hashPassword = async (p) => `$test$${p}`;
const at = '2026-11-30T10:00:00.000Z';

describe('accounts import', () => {
  let from;
  let to;
  let line;

  beforeEach(async () => {
    from = openDatabase(':memory:');
    to = openDatabase(':memory:');
    const admin = from.createUser({ email: 'admin@local.test', name: 'Admin', password_hash: '$x', role: 'ADMIN' });
    await createFleet(from, { count: 3, password: 'a-long-password', domain: 'local.test', hashPassword });
    from.raw.prepare(`INSERT INTO runs (id, scenario, controller, nav, seed, source, status, started_at, started_by)
      VALUES ('live-1', 'normal', 'level_vanet', 'none', 1, 'admin', 'finished', ?, ?)`).run(at, admin);
    from.raw.prepare(`INSERT INTO driver_trips (run_id, vid, from_edge, to_edge, status, report, started_at, user_id)
      VALUES ('live-1', 'user1', 'a', 'b', 'finished', ?, ?, ?)`)
      .run(JSON.stringify({ distance_m: 480 }), at, from.getUserByUsername('user1').id);
    line = pack(exportAccounts(from));
  });
  afterEach(() => {
    from.close();
    to.close();
  });

  it('brings accounts, cars and trips, and no administrators', () => {
    to.createUser({ email: 'boss@cloud.test', name: 'Boss', password_hash: '$y', role: 'ADMIN' });
    expect(importAccounts(to, line)).toEqual({ added: ['user1', 'user2', 'user3'], skipped: [], trips: 1 });
    expect(to.countUsers()).toBe(4);
    expect(to.countActiveAdmins()).toBe(1);
    const user = to.getUserByUsername('user1');
    expect(user).toMatchObject({ role: 'VIEWER', status: 'active', password_hash: '$test$a-long-password' });
    const original = from.getCarOf(from.getUserByUsername('user1').id);
    expect(to.getCarOf(user.id)).toMatchObject({ vid: 'user1', plate: original.plate, model: original.model });
    expect(to.listDrivers().find((d) => d.username === 'user1')).toMatchObject({ trips: 1, distance_m: 480 });
  });

  it('can run again and never changes an existing account', async () => {
    // These accounts take the numbers the imported ones had
    for (let i = 0; i < 4; i += 1) to.createUser({ email: `u${i}@cloud.test`, name: 'U', password_hash: '$y' });
    await createFleet(to, { count: 1, password: 'another-password', domain: 'cloud.test', hashPassword });
    expect(importAccounts(to, line)).toEqual({ added: ['user2', 'user3'], skipped: ['user1'], trips: 0 });
    expect(to.getUserByUsername('user1').password_hash).toBe('$test$another-password');
    expect(importAccounts(to, line).added).toEqual([]);
  });

  it('a damaged value changes nothing and does not stop the start', () => {
    const errors = [];
    importFromEnv(to, 'not-a-real-export', { info: () => {}, error: (m) => errors.push(m) });
    expect(errors[0]).toMatch(/nothing was changed/);
    expect(to.countUsers()).toBe(0);
  });
});
