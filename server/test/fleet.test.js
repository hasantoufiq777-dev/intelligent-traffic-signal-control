// Driver accounts and registered cars: user1 … userN made by an admin, sign-in with the username,
// every account's car named after its username in the simulation, and the driver profiles.
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGateway } from '../src/app.js';
import { freeUsername } from '../src/fleet.js';
import { adminSession, connect, sessionFor, signIn, TEST_ENV } from './helpers.js';

const until = async (fn, ms = 15_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
};

describe('driver accounts, cars and profiles', () => {
  let gw;
  let url;
  let admin;
  const sockets = [];

  beforeAll(async () => {
    gw = createGateway({ USE_MOCK: 'true', LIVE_LOOP: 'false', DB_PATH: ':memory:', ...TEST_ENV, MOCK_MAX_STEPS: '600' });
    await new Promise((r) => gw.server.listen(0, r));
    url = `http://127.0.0.1:${gw.server.address().port}`;
    admin = await adminSession(gw);
  });
  afterAll(async () => {
    while (sockets.length) sockets.pop().close();
    await gw.close();
  });

  it('only an admin creates driver accounts, with valid input', async () => {
    const viewer = await sessionFor(gw, 'VIEWER');
    await viewer.post('/api/fleet').send({ count: 2 }).expect(403);
    await viewer.get('/api/drivers').expect(403);
    await request(gw.app).get('/api/profile').expect(401);
    await admin.post('/api/fleet').send({ count: 0 }).expect(400);
    await admin.post('/api/fleet').send({ count: 101 }).expect(400);
    await admin.post('/api/fleet').send({ count: 2, password: 'short' }).expect(400);
  });

  it('creates user1 … userN once, each with a car of the same name, and signs in by username', async () => {
    const res = await admin.post('/api/fleet').send({ count: 3 }).expect(201);
    expect(res.body.accounts.map((a) => a.username)).toEqual(['user1', 'user2', 'user3']);
    expect(res.body.accounts.every((a) => a.created && a.password.length >= 10)).toBe(true);
    const { password } = res.body.accounts[0];

    // Running it again with a larger count keeps the existing accounts (no new password) and adds the rest
    const again = await admin.post('/api/fleet').send({ count: 4, password: 'shared-password-123' }).expect(201);
    expect(again.body.accounts.map((a) => a.created)).toEqual([false, false, false, true]);
    expect(again.body.accounts[0].password).toBeUndefined();

    const user1 = await signIn(gw, 'user1', password);
    expect(user1.user).toMatchObject({ username: 'user1', role: 'VIEWER' });
    await signIn(gw, 'USER4', 'shared-password-123'); // usernames ignore case
    await request(gw.app).post('/api/auth/login').send({ email: 'user1', password: 'wrong-password-1' }).expect(401);

    const profile = (await user1.get('/api/profile').expect(200)).body;
    expect(profile.car).toMatchObject({ vid: 'user1', plate: expect.stringMatching(/^VT-\d{4}$/) });
    expect(profile.trips).toEqual([]);
  });

  it('gives accounts made earlier a username and car from their email, without clashes', async () => {
    const a = await sessionFor(gw, 'VIEWER');
    const car = (await a.get('/api/profile').expect(200)).body.car;
    expect(car.vid).toMatch(/^viewer\d+$/);
    expect(freeUsername(gw.db, 'user1')).toBe('user12'); // user1 is taken, so the next free number
    expect(freeUsername(gw.db, '9!')).toBe('driver');
  });

  it('names the driven car after its owner and shows the trip on the profile', async () => {
    const res = await admin.post('/api/fleet').send({ count: 5, password: 'shared-password-123' }).expect(201);
    expect(res.body.accounts[4]).toMatchObject({ username: 'user5', created: true });
    const user5 = await signIn(gw, 'user5', 'shared-password-123');
    await admin.post('/api/live/start').send({ scenario: 'navigation', controller: 'fixed' }).expect(202);
    const socket = connect(url, user5);
    sockets.push(socket);
    await new Promise((r) => socket.on('init', r));
    await until(() => gw.live.network && gw.live.driver.public().available);
    const driving = [];
    socket.on('driver', (m) => driving.push(m));
    const claim = await socket.timeout(5000).emitWithAck('driver:claim', { from: 'bottom0J0', to: 'J3top1' });
    expect(claim).toMatchObject({ ok: true });
    await until(() => driving.some((m) => m.vid));
    expect(driving.find((m) => m.vid).vid).toBe('user5');
    await socket.timeout(5000).emitWithAck('driver:release');
    await until(async () => (await user5.get('/api/profile')).body.trips[0]?.status !== 'driving');

    const profile = (await admin.get(`/api/drivers/${res.body.accounts[4].id}`).expect(200)).body;
    expect(profile.user.username).toBe('user5');
    expect(profile.trips[0]).toMatchObject({ vid: 'user5' });
    const list = (await admin.get('/api/drivers').expect(200)).body.drivers;
    expect(list.find((d) => d.username === 'user5')).toMatchObject({ vid: 'user5', trips: 1 });
    await admin.get('/api/drivers/999999').expect(404);
    await admin.post('/api/live/stop').expect(200);
  }, 60_000);
});
