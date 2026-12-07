// Integration: gateway + mock simulation + Prometheus metrics + actuator endpoints. A real run is
// started over the REST API; the metrics collector (an Observer of the live channel) must see it.
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RUN, startGateway, waitFor } from './helpers.js';

/** Value of one Prometheus sample line, e.g. metric('itsc_sim_runs_ended_total{status="finished"}'). */
function sample(text, prefix) {
  const line = text.split('\n').find((l) => l.startsWith(prefix));
  return line ? Number(line.slice(line.lastIndexOf(' ') + 1)) : null;
}

describe('observability: metrics and actuator', () => {
  let ctx;
  beforeAll(async () => {
    ctx = await startGateway({ MOCK_MAX_STEPS: '25' });
  });
  afterAll(async () => {
    await ctx?.gw.close();
  });

  it('exposes liveness, readiness and health without a session', async () => {
    const { app } = ctx.gw;
    expect((await request(app).get('/actuator/health/liveness').expect(200)).body).toEqual({ status: 'UP' });
    expect((await request(app).get('/actuator/health/readiness').expect(200)).body.status).toBe('UP');
    const health = (await request(app).get('/actuator/health').expect(200)).body;
    expect(health.status).toBe('UP');
    expect(health.components.database.status).toBe('UP');
    expect(health.components.simulation.details.lifecycle).toBe('STOPPED');
  });

  it('lists the actuator endpoints and describes the application', async () => {
    const { app } = ctx.gw;
    const links = (await request(app).get('/actuator').expect(200)).body._links;
    expect(Object.keys(links)).toEqual(expect.arrayContaining(['health', 'info', 'metrics', 'prometheus']));
    const info = (await request(app).get('/actuator/info').expect(200)).body;
    expect(info.app.name).toBe('itsc-gateway');
    expect(info.config.mock).toBe(true);
    expect(info.runtime.node).toBe(process.version);
  });

  it('records a whole run: lifecycle transitions, run counters, simulation gauges and map-frame cadence', async () => {
    const { app } = ctx.gw;
    await ctx.admin.post('/api/live/start').send(RUN).expect(202);
    await waitFor(() => ctx.gw.live.lifecycle === 'RUNNING', 20_000, 50, 'RUNNING');
    await waitFor(() => ctx.gw.live.lifecycle === 'STOPPED', 30_000, 50, 'the run to finish');

    const res = await request(app).get('/metrics').expect(200);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    const text = res.text;
    expect(sample(text, 'itsc_sim_runs_started_total{scenario="normal",controller="fixed",source="admin"')).toBe(1);
    expect(sample(text, 'itsc_sim_runs_ended_total{status="finished"')).toBe(1);
    expect(sample(text, 'itsc_sim_lifecycle_transitions_total{from="STOPPED",to="STARTING"')).toBe(1);
    expect(sample(text, 'itsc_sim_lifecycle_transitions_total{from="STARTING",to="RUNNING"')).toBe(1);
    expect(sample(text, 'itsc_sim_lifecycle{state="STOPPED"')).toBe(1);
    expect(sample(text, 'itsc_sim_time_seconds')).toBeGreaterThan(10);
    expect(sample(text, 'itsc_map_frame_interval_seconds_count')).toBeGreaterThan(3);
    expect(sample(text, 'itsc_gateway_lines_in_total')).toBeGreaterThan(20);
    // Every lifecycle change of the run was a legal one (State pattern table)
    expect(sample(text, 'itsc_gateway_lifecycle_invalid_total')).toBe(0);
    // Node.js process metrics come with it (CPU, memory, event loop)
    expect(text).toMatch(/^process_cpu_user_seconds_total/m);
    expect(text).toMatch(/^nodejs_eventloop_lag_seconds/m);
  });

  it('counts HTTP requests by route pattern, not by raw URL', async () => {
    const { app } = ctx.gw;
    await request(app).get('/api/runs/does-not-exist').set('Cookie', ctx.admin.cookie);
    const text = (await request(app).get('/actuator/prometheus').expect(200)).text;
    expect(text).toMatch(/itsc_http_requests_total\{method="GET",route="\/api\/runs\/:id",status="404"/);
    expect(text).not.toMatch(/route="\/api\/runs\/does-not-exist"/);
  });

  it('serves one metric as JSON, and 404 for an unknown one', async () => {
    const { app } = ctx.gw;
    const names = (await request(app).get('/actuator/metrics').expect(200)).body.names;
    expect(names).toContain('itsc_live_viewers');
    const one = (await request(app).get('/actuator/metrics/itsc_sim_runs_started_total').expect(200)).body;
    expect(one.type).toBe('counter');
    expect(one.measurements[0].value).toBe(1);
    await request(app).get('/actuator/metrics/nope').expect(404);
  });

  it('keeps start, stop and restart inside the lifecycle table', async () => {
    await ctx.admin.post('/api/live/start').send({ ...RUN, seed: 2 }).expect(202);
    await waitFor(() => ctx.gw.live.lifecycle === 'RUNNING', 20_000, 50, 'RUNNING');
    await ctx.admin.post('/api/live/start').send({ ...RUN, seed: 3 }).expect(202); // replaces the running one
    await waitFor(() => ctx.gw.live.lifecycle === 'RUNNING', 20_000, 50, 'RUNNING again');
    await ctx.admin.post('/api/live/stop').expect(200);
    await waitFor(() => ctx.gw.live.lifecycle === 'STOPPED', 20_000, 50, 'STOPPED');
    expect(ctx.gw.live.stats.lifecycle_invalid).toBe(0);
    expect(ctx.gw.live._lifecycle.history).toEqual(expect.arrayContaining(['STOPPING']));
  });
});

describe('observability: protected by METRICS_TOKEN', () => {
  let ctx;
  beforeAll(async () => {
    ctx = await startGateway({ METRICS_TOKEN: 'scrape-secret' });
  });
  afterAll(async () => {
    await ctx?.gw.close();
  });

  it('requires the bearer token on metrics and actuator, but not on the probes', async () => {
    const { app } = ctx.gw;
    await request(app).get('/metrics').expect(401);
    await request(app).get('/actuator/health').expect(401);
    await request(app).get('/metrics').set('Authorization', 'Bearer wrong').expect(401);
    await request(app).get('/metrics').set('Authorization', 'Bearer scrape-secret').expect(200);
    await request(app).get('/actuator/health/liveness').expect(200);
    await request(app).get('/actuator/health/readiness').expect(200);
  });
});

describe('observability: switched off', () => {
  it('serves no metrics when METRICS_ENABLED=false', async () => {
    const ctx = await startGateway({ METRICS_ENABLED: 'false' });
    try {
      const res = await request(ctx.gw.app).get('/metrics');
      expect(res.status === 404 || !/itsc_/.test(res.text)).toBe(true);
      expect(ctx.gw.metrics).toBeNull();
    } finally {
      await ctx.gw.close();
    }
  });
});
