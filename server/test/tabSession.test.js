// Sign-in for one tab: the browser's cookie session (admin) and a tab session (user1) side by side,
// each request and live connection acting as its own account.
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGateway } from '../src/app.js';
import { adminSession, connect, createUser, PASSWORD, TEST_ENV } from './helpers.js';

describe('sign-in for one tab', () => {
  let gw;
  let url;
  let admin;
  let viewer;

  beforeAll(async () => {
    gw = createGateway({ USE_MOCK: 'true', LIVE_LOOP: 'false', DB_PATH: ':memory:', ...TEST_ENV });
    await new Promise((r) => gw.server.listen(0, r));
    url = `http://127.0.0.1:${gw.server.address().port}`;
    admin = await adminSession(gw);
    viewer = await createUser(gw, 'VIEWER');
  });
  afterAll(async () => gw.close());

  const tabLogin = () => request(gw.app).post('/api/auth/login').send({ email: viewer.email, password: PASSWORD, tab: true });

  it('answers with a token for the tab and sets no cookie', async () => {
    const res = await tabLogin().expect(200);
    expect(res.body.tab_token).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(res.headers['set-cookie']).toBeUndefined();
    // A normal sign-in still uses the cookie and never shows the token
    const normal = await request(gw.app).post('/api/auth/login').send({ email: viewer.email, password: PASSWORD }).expect(200);
    expect(normal.body.tab_token).toBeUndefined();
    expect(normal.headers['set-cookie'][0]).toMatch(/itsc_sid=/);
  });

  it('acts as the tab account even when the browser sends the admin cookie', async () => {
    const { tab_token: token, csrf } = (await tabLogin()).body;
    const asTab = (req) => req.set('Cookie', admin.cookie).set('Authorization', `Bearer ${token}`);
    expect((await asTab(request(gw.app).get('/api/auth/me')).expect(200)).body.user.email).toBe(viewer.email);
    await asTab(request(gw.app).get('/api/drivers')).expect(403); // a viewer, not the admin
    expect((await admin.get('/api/auth/me').expect(200)).body.user.role).toBe('ADMIN'); // the cookie tab is still admin
    // Writes need the tab session's own CSRF token
    await asTab(request(gw.app).post('/api/reports')).set('X-CSRF-Token', admin.csrf).send({ edge: 'J0J1', type: 'stop' }).expect(403);
    await asTab(request(gw.app).post('/api/reports')).set('X-CSRF-Token', csrf).send({ edge: 'J0J1', type: 'stop' }).expect(201);
    // A wrong or malformed token is not a session; the cookie is not used in its place
    await request(gw.app).get('/api/drivers').set('Cookie', admin.cookie).set('Authorization', 'Bearer not-a-real-token-xxxxxxxx').expect(401);
  });

  it('signing out the tab keeps the admin signed in', async () => {
    const { tab_token: token, csrf } = (await tabLogin()).body;
    const out = await request(gw.app).post('/api/auth/logout').set('Cookie', admin.cookie)
      .set('Authorization', `Bearer ${token}`).set('X-CSRF-Token', csrf).expect(200);
    expect(String(out.headers['set-cookie'] ?? '')).not.toMatch(/itsc_sid=;/); // the cookie is not cleared
    await request(gw.app).get('/api/profile').set('Authorization', `Bearer ${token}`).expect(401);
    expect((await admin.get('/api/auth/me').expect(200)).body.user.role).toBe('ADMIN');
  });

  it('opens the live connection as the tab account', async () => {
    const { tab_token: token } = (await tabLogin()).body;
    const socket = connect(url, admin, { auth: { token } });
    try {
      const init = await new Promise((resolve, reject) => {
        socket.on('init', resolve);
        socket.on('connect_error', reject);
      });
      expect(init).toBeTruthy();
      const [id] = await gw.io.fetchSockets().then((all) => all.map((s) => s.data.user.email));
      expect(id).toBe(viewer.email);
    } finally {
      socket.close();
    }
    const bad = connect(url, null, { auth: { token: 'not-a-real-token-xxxxxxxx' } });
    const err = await new Promise((resolve) => bad.on('connect_error', resolve));
    bad.close();
    expect(err.message).toMatch(/sign|auth|session/i);
  });
});
