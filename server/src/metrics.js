// Observability: Prometheus metrics and Spring-Boot-Actuator-style endpoints for the gateway.
//
//   GET /metrics                    Prometheus text format (scraped by monitoring/prometheus)
//   GET /actuator                   links to the endpoints below
//   GET /actuator/health            UP / DOWN with components (database, simulation); 503 when DOWN
//   GET /actuator/health/liveness   the process answers (container liveness probe)
//   GET /actuator/health/readiness  database reachable and not shutting down (readiness probe)
//   GET /actuator/info              application, version, runtime, configuration summary
//   GET /actuator/metrics           metric names;  /actuator/metrics/:name  one metric's samples
//   GET /actuator/prometheus        same as /metrics
//
// The metrics collector is an Observer of the live channel (design_patterns/js/eventBus.js): it
// subscribes to the lifecycle, run, state, event and frame topics and never touches the channel's
// internals. Set METRICS_TOKEN to require "Authorization: Bearer <token>" on /metrics and /actuator/*
// (except the liveness and readiness probes, which only say up or down).
import fs from 'node:fs';
import path from 'node:path';
import client from 'prom-client';

const LIFECYCLE_STATES = ['STOPPED', 'STARTING', 'RUNNING', 'STOPPING', 'FAILED', 'RECOVERING'];

function readVersion(cfg) {
  try {
    return JSON.parse(fs.readFileSync(path.join(cfg.PROJECT_ROOT, 'server', 'package.json'), 'utf8')).version;
  } catch {
    return 'unknown';
  }
}

/** Create the registry and subscribe to the live channel. One per gateway (tests start several). */
export function createMetrics({ cfg, live, db }) {
  const registry = new client.Registry();
  registry.setDefaultLabels({ app: 'itsc-gateway' });
  client.collectDefaultMetrics({ register: registry }); // CPU, memory, event loop lag, GC, handles

  const httpRequests = new client.Counter({
    name: 'itsc_http_requests_total', help: 'HTTP requests handled by the gateway',
    labelNames: ['method', 'route', 'status'], registers: [registry],
  });
  const httpDuration = new client.Histogram({
    name: 'itsc_http_request_duration_seconds', help: 'HTTP request duration',
    labelNames: ['method', 'route'], buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5], registers: [registry],
  });
  const viewers = new client.Gauge({
    name: 'itsc_live_viewers', help: 'Live Socket.io connections (viewers)', registers: [registry],
    collect() { this.set(live.viewers()); },
  });
  const lifecycle = new client.Gauge({
    name: 'itsc_sim_lifecycle', help: 'Simulation lifecycle: 1 for the current state', labelNames: ['state'],
    registers: [registry],
    collect() { for (const s of LIFECYCLE_STATES) this.set({ state: s }, live.lifecycle === s ? 1 : 0); },
  });
  const transitions = new client.Counter({
    name: 'itsc_sim_lifecycle_transitions_total', help: 'Simulation lifecycle changes', labelNames: ['from', 'to'],
    registers: [registry],
  });
  const runsStarted = new client.Counter({
    name: 'itsc_sim_runs_started_total', help: 'Simulation runs started', labelNames: ['scenario', 'controller', 'source'],
    registers: [registry],
  });
  const runsEnded = new client.Counter({
    name: 'itsc_sim_runs_ended_total', help: 'Simulation runs ended, by outcome', labelNames: ['status'], registers: [registry],
  });
  const runDuration = new client.Histogram({
    name: 'itsc_sim_run_duration_seconds', help: 'Wall-clock length of finished runs', labelNames: ['status'],
    buckets: [10, 30, 60, 120, 300, 600, 1200, 1800, 3600], registers: [registry],
  });
  const simTime = new client.Gauge({ name: 'itsc_sim_time_seconds', help: 'Simulated time of the latest state', registers: [registry] });
  const vehicles = new client.Gauge({ name: 'itsc_sim_vehicles', help: 'Vehicles in the latest state', registers: [registry] });
  const avgWait = new client.Gauge({ name: 'itsc_sim_avg_wait_seconds', help: 'Average waiting time of the latest state', registers: [registry] });
  const avgSpeed = new client.Gauge({ name: 'itsc_sim_avg_speed_kmh', help: 'Average vehicle speed of the latest state', registers: [registry] });
  const throughput = new client.Gauge({ name: 'itsc_sim_throughput', help: 'Throughput of the latest state', registers: [registry] });
  const simEvents = new client.Counter({
    name: 'itsc_sim_events_total', help: 'Simulation events broadcast, by kind', labelNames: ['kind'], registers: [registry],
  });
  const frameGap = new client.Histogram({
    name: 'itsc_map_frame_interval_seconds', help: 'Time between two map frames sent to viewers (smooth motion needs an even beat)',
    buckets: [0.25, 0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2, 3, 5], registers: [registry],
  });
  const frameSimStep = new client.Histogram({
    name: 'itsc_map_frame_sim_step_seconds', help: 'Simulated seconds carried by one map frame',
    buckets: [0, 1, 2, 3, 4, 6, 8], registers: [registry],
  });
  // Totals the live channel already counts: exported as counters, advanced by the difference at scrape time
  const fromStats = {};
  for (const [key, help] of Object.entries({
    lines_in: 'Lines read from the simulation', bad_lines: 'Malformed lines from the simulation',
    states_broadcast: 'State messages broadcast', bytes_broadcast: 'Bytes broadcast to viewers (estimate)',
    persist_errors: 'Database write failures during runs', lifecycle_invalid: 'Lifecycle changes outside the table',
  })) {
    let seen = 0;
    fromStats[key] = new client.Counter({
      name: `itsc_gateway_${key}_total`, help, registers: [registry],
      collect() {
        const now = live.stats[key] ?? 0;
        if (now > seen) this.inc(now - seen);
        seen = Math.max(seen, now);
      },
    });
  }

  // ---- Observer subscriptions ----
  let lastFrame = null;
  const subs = [
    live.bus.subscribe('lifecycle', (from, to) => transitions.inc({ from, to })),
    live.bus.subscribe('run_started', (r) => {
      runsStarted.inc({ scenario: r.scenario ?? 'unknown', controller: r.controller ?? 'unknown', source: r.source ?? 'unknown' });
      lastFrame = null;
    }),
    live.bus.subscribe('run_ended', (r) => {
      runsEnded.inc({ status: r.status });
      if (Number.isFinite(r.seconds)) runDuration.observe({ status: r.status }, r.seconds);
    }),
    live.bus.subscribe('state', (m) => {
      if (Number.isFinite(m.t)) simTime.set(m.t);
      const mt = m.metrics ?? {};
      if (Number.isFinite(mt.n_vehicles)) vehicles.set(mt.n_vehicles);
      if (Number.isFinite(mt.avg_wait)) avgWait.set(mt.avg_wait);
      if (Number.isFinite(mt.avg_speed_kmh)) avgSpeed.set(mt.avg_speed_kmh);
      if (Number.isFinite(mt.throughput)) throughput.set(mt.throughput);
    }),
    live.bus.subscribe('event', (e) => simEvents.inc({ kind: e.kind ?? 'unknown' })),
    live.bus.subscribe('frame', (f) => {
      if (lastFrame && f.sent_at > lastFrame.sent_at) {
        frameGap.observe((f.sent_at - lastFrame.sent_at) / 1000);
        if (f.t >= lastFrame.t) frameSimStep.observe(f.t - lastFrame.t);
      }
      lastFrame = f;
    }),
  ];

  /** Express middleware: count and time every request by its route pattern (not the raw URL). */
  const httpMiddleware = (req, res, next) => {
    const end = process.hrtime.bigint();
    res.on('finish', () => {
      const route = req.route?.path ? `${req.baseUrl ?? ''}${req.route.path}` : req.path.startsWith('/api') ? 'unmatched' : 'static';
      const seconds = Number(process.hrtime.bigint() - end) / 1e9;
      httpRequests.inc({ method: req.method, route, status: String(res.statusCode) });
      httpDuration.observe({ method: req.method, route }, seconds);
    });
    next();
  };

  const health = () => {
    let database = { status: 'UP' };
    try {
      db.raw.prepare('SELECT 1').get();
    } catch (err) {
      database = { status: 'DOWN', details: { error: err.message } };
    }
    const failed = live.lifecycle === 'FAILED';
    const simulation = { status: failed ? 'DOWN' : 'UP',
      details: { lifecycle: live.lifecycle, mock: cfg.USE_MOCK, run_id: live.current?.run_id ?? null, viewers: live.viewers() } };
    // The gateway is usable while the simulation is down (history, results): only the database is fatal
    const status = database.status === 'UP' ? 'UP' : 'DOWN';
    return { status, components: { database, simulation } };
  };

  const info = () => ({
    app: { name: 'itsc-gateway', description: 'VANET-based intelligent traffic signal control', version: readVersion(cfg) },
    runtime: { node: process.version, platform: process.platform, pid: process.pid, uptime_s: Math.round(process.uptime()) },
    config: { mock: cfg.USE_MOCK, live_loop: cfg.LIVE_LOOP, step_delay: cfg.SIM_STEP_DELAY, max_connections: cfg.MAX_CONNECTIONS,
      driver_mode: cfg.DRIVER_MODE, research_mode: cfg.RESEARCH_MODE },
  });

  return {
    registry, httpMiddleware, health, info,
    close() {
      for (const off of subs) off();
      registry.clear();
    },
  };
}

/** Mount /metrics and /actuator/* on the Express app. */
export function mountMetrics(app, metrics, cfg) {
  const guard = (req, res, next) => {
    if (!cfg.METRICS_TOKEN) return next();
    if (req.get('authorization') === `Bearer ${cfg.METRICS_TOKEN}`) return next();
    return res.status(401).json({ error: 'A metrics token is required', code: 'unauthenticated' });
  };
  const prometheus = async (_req, res) => {
    res.set('Content-Type', metrics.registry.contentType);
    res.end(await metrics.registry.metrics());
  };
  const base = (req) => `${req.protocol}://${req.get('host')}/actuator`;

  app.get('/actuator/health/liveness', (_req, res) => res.json({ status: 'UP' }));
  app.get('/actuator/health/readiness', (_req, res) => {
    const h = metrics.health();
    res.status(h.components.database.status === 'UP' ? 200 : 503).json({ status: h.components.database.status });
  });
  app.get('/metrics', guard, prometheus);
  app.get('/actuator/prometheus', guard, prometheus);
  app.get('/actuator', guard, (req, res) => {
    const b = base(req);
    res.json({ _links: Object.fromEntries(['self', 'health', 'health-liveness', 'health-readiness', 'info', 'metrics', 'prometheus']
      .map((k) => [k, { href: k === 'self' ? b : `${b}/${k.replace('-', '/')}` }])) });
  });
  app.get('/actuator/health', guard, (_req, res) => {
    const h = metrics.health();
    res.status(h.status === 'UP' ? 200 : 503).json(h);
  });
  app.get('/actuator/info', guard, (_req, res) => res.json(metrics.info()));
  app.get('/actuator/metrics', guard, async (_req, res) => {
    const all = await metrics.registry.getMetricsAsJSON();
    res.json({ names: all.map((m) => m.name).sort() });
  });
  app.get('/actuator/metrics/:name', guard, async (req, res) => {
    const m = metrics.registry.getSingleMetric(req.params.name);
    if (!m) return res.status(404).json({ error: `No metric ${req.params.name}`, code: 'not_found' });
    const json = await m.get();
    return res.json({ name: json.name, description: json.help, type: json.type,
      measurements: json.values.map((v) => ({ labels: v.labels, value: v.value, ...(v.metricName ? { sample: v.metricName } : {}) })) });
  });
}
