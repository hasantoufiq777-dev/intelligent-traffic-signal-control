// What normal users do next to the administrator: incident reports (report, approve, reject, clear)
// and their own driving trips. Uses the mock simulation.
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGateway } from '../src/app.js';
import { adminSession, connect, sessionFor, TEST_ENV } from './helpers.js';

const until = async (fn, ms = 15_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
};

describe('incident reports and my trips', () => {
  let gw;
  let url;
  let admin;
  let viewer;
  let other;
  let researcher;
  let edge;
  const sockets = [];

  beforeAll(async () => {
    gw = createGateway({ USE_MOCK: 'true', LIVE_LOOP: 'false', DB_PATH: ':memory:', ...TEST_ENV, MOCK_MAX_STEPS: '600' });
    await new Promise((r) => gw.server.listen(0, r));
    url = `http://127.0.0.1:${gw.server.address().port}`;
    admin = await adminSession(gw);
    viewer = await sessionFor(gw, 'VIEWER');
    other = await sessionFor(gw, 'VIEWER');
    researcher = await sessionFor(gw, 'RESEARCHER');
  });
  afterAll(async () => {
    while (sockets.length) sockets.pop().close();
    await gw.close();
  });

  const report = (session, body) => session.post('/api/reports').send(body);

  it('needs a signed-in user and valid input', async () => {
    await request(gw.app).get('/api/reports').expect(401);
    await request(gw.app).post('/api/reports').send({ edge: 'J0J1', type: 'closure' }).expect(401);
    await report(viewer, { edge: 'J0J1', type: 'fire' }).expect(400);
    await report(viewer, { edge: 'bad road!', type: 'stop' }).expect(400);
    await report(viewer, { edge: 'J0J1', type: 'stop', description: 'x'.repeat(201) }).expect(400);
  });

  it('an approval needs a live run', async () => {
    const r = (await report(viewer, { edge: 'J0J1', type: 'stop' }).expect(201)).body.report;
    expect(r).toMatchObject({ status: 'pending', edge: 'J0J1' });
    const res = await admin.post(`/api/reports/${r.id}/approve`).send({}).expect(409);
    expect(res.body.code).toBe('not_running');
    await admin.post(`/api/reports/${r.id}/reject`).send({ note: 'no run' }).expect(200);
  });

  it('a viewer cannot decide, and sees only their own reports', async () => {
    const mine = (await report(viewer, { edge: 'J0J1', type: 'closure', description: 'crash' }).expect(201)).body.report;
    await viewer.post(`/api/reports/${mine.id}/approve`).send({}).expect(403);
    await viewer.post(`/api/reports/${mine.id}/reject`).send({}).expect(403);
    expect((await other.get('/api/reports').expect(200)).body.reports).toEqual([]);
    expect((await researcher.get('/api/reports').expect(200)).body.reports.length).toBeGreaterThan(0);
    await admin.post(`/api/reports/${mine.id}/reject`).send({ note: 'cannot confirm' }).expect(200);
    const seen = (await viewer.get('/api/reports').expect(200)).body.reports.find((x) => x.id === mine.id);
    expect(seen).toMatchObject({ status: 'rejected', note: 'cannot confirm' });
    await admin.post(`/api/reports/${mine.id}/reject`).send({}).expect(409); // decided once
  });

  it('at most three reports wait at a time', async () => {
    for (let i = 0; i < 3; i += 1) await report(other, { edge: 'J0J1', type: 'stop' }).expect(201);
    const res = await report(other, { edge: 'J0J1', type: 'stop' }).expect(429);
    expect(res.body.code).toBe('too_many');
  });

  it('an approved report reaches the simulation, tells the pages and can be cleared', async () => {
    const v = connect(url, viewer);
    sockets.push(v);
    const got = { events: [], reports: 0, network: null };
    v.on('event', (e) => got.events.push(e));
    v.on('reports', () => { got.reports += 1; });
    await admin.post('/api/live/start').send({ scenario: 'normal', controller: 'fixed', seed: 1 }).expect(202);
    await until(() => gw.live.network && gw.live.proc);
    edge = gw.live.network.edges.map((e) => e.id).find((id) => !id.startsWith(':'));
    await report(viewer, { edge: 'no_such_road', type: 'stop' }).expect(400);
    const r = (await report(viewer, { edge, type: 'closure' }).expect(201)).body.report;
    const done = (await researcher.post(`/api/reports/${r.id}/approve`).send({ duration_s: 120 }).expect(200)).body.report;
    expect(done).toMatchObject({ status: 'approved', duration_s: 120 });
    const ev = await until(() => got.events.find((e) => e.kind === 'incident_start' && e.detail.startsWith(`Reported incident #${r.id}`)));
    expect(ev.detail).toContain(edge);
    expect(got.reports).toBeGreaterThan(0);
    const cleared = (await admin.post(`/api/reports/${r.id}/clear`).send({}).expect(200)).body.report;
    expect(cleared.status).toBe('ended');
    await until(() => got.events.find((e) => e.kind === 'incident_end' && e.detail.startsWith(`Reported incident #${r.id}`)));
  });

  it('approved reports end with their run', async () => {
    const r = (await report(viewer, { edge, type: 'stop' }).expect(201)).body.report;
    await admin.post(`/api/reports/${r.id}/approve`).send({}).expect(200);
    await admin.post('/api/live/stop').expect(200);
    await until(async () => (await viewer.get('/api/reports')).body.reports.find((x) => x.id === r.id)?.status === 'ended');
  });

  it('trips belong to their driver; only an administrator may see all', async () => {
    await admin.post('/api/live/start').send({ scenario: 'normal', controller: 'fixed', seed: 2 }).expect(202);
    await until(() => gw.live.network && gw.live.proc);
    const tripId = gw.db.insertDriverTrip(gw.live.current.run_id, 'A', 'B', viewer.user.id);
    gw.db.endDriverTrip(tripId, { status: 'finished', reason: 'finished', report: { travel_s: 60, eco_pct: 82 } });
    const mine = (await viewer.get('/api/driver/trips').expect(200)).body;
    expect(mine.trips).toHaveLength(1);
    expect(mine.trips[0]).toMatchObject({ from_edge: 'A', report: { eco_pct: 82 } });
    expect(mine.trips[0].user_id).toBeUndefined();
    expect((await other.get('/api/driver/trips').expect(200)).body.trips).toEqual([]);
    expect((await other.get('/api/driver/trips?all=1').expect(200)).body).toMatchObject({ all: false, trips: [] });
    const all = (await admin.get('/api/driver/trips?all=1').expect(200)).body;
    expect(all.all).toBe(true);
    expect(all.trips[0].user_name).toBeTruthy();
    await admin.post('/api/live/stop').expect(200);
  });
});
