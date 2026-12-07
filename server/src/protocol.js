// Allowed run options (mirror sim/main.py) and parsing of the Python JSON-lines protocol.
import { z } from 'zod';

export const OPTIONS = {
  scenarios: ['normal', 'congested', 'emergency', 'incident', 'navigation', 'ev_incident', 'ev_congested', 'accident_zone', 'city'],
  // level_vanet is the default mode: the longest queue goes down to the next one, then they repeat
  controllers: ['level_vanet', 'level', 'dynamic_vanet', 'dynamic', 'fixed', 'adaptive', 'adaptive_vanet', 'adaptive_ev', 'adaptive_ev_vanet', 'adaptive_ev_vanet_tuned'],
  nav: ['none', 'astar', 'aco', 'aco_tuned'],
  relay: ['on', 'off'],
  ev_routing: ['on', 'off'],
  // How eco cars are chosen: the most wasteful against the SUMO fuel-curve model, or at random
  eco_select: ['data', 'random'],
  networks: ['single', 'grid2x2', 'grid2x2_zone', 'grid2x2_city'],
  defaults: { scenario: 'congested', controller: 'level_vanet', nav: 'none', relay: 'off', ev_routing: 'off', network: 'grid2x2',
    seed: 1, penetration: 0.5, loss: 0.0, eco_fraction: 0.0, eco_select: 'data', eco_commit: 0, eco_routing: 'off', demand: 1.0 },
  // Traffic demand factor: every flow of the scenario multiplied by this (vehicle count)
  demand: { min: 0.25, max: 2.0, step: 0.25 },
};

/**
 * Networks each scenario can run on (its routes and incident roads must exist there). Tested by
 * starting every scenario on every network: the grid scenarios use the grid's road names, so they
 * cannot run on the city network, and the city scenario only runs on the city network.
 */
const GRID_FAMILY = ['single', 'grid2x2', 'grid2x2_zone'];
const GRID_ONLY = ['grid2x2', 'grid2x2_zone']; // their incident roads or ambulance route do not exist on 'single'
export const SCENARIO_NETWORKS = {
  normal: GRID_FAMILY, congested: GRID_FAMILY, emergency: GRID_FAMILY, ev_congested: GRID_FAMILY,
  incident: GRID_ONLY, navigation: GRID_ONLY, ev_incident: GRID_ONLY,
  accident_zone: ['grid2x2_zone', 'grid2x2'],
  city: ['grid2x2_city'],
};
OPTIONS.scenario_networks = SCENARIO_NETWORKS;

const PVANET_SCENARIOS = ['normal', 'congested', 'city'];
const PVANET_NETWORKS = ['single', 'grid2x2', 'grid2x2_city'];
const PVANET_PENETRATION = { min: 0.1, max: 0.9, step: 0.1 };
// Route guidance (A*, ACO, ACO tuned by the genetic algorithm) stays selectable in live runs.
const PVANET_SETTINGS = { controller: 'level_vanet', relay: 'off', eco_routing: 'off', ev_routing: 'off' };

/** Advertise the supported live settings. The general options describe archived experiments. */
export const PVANET_OPTIONS = {
  ...OPTIONS,
  scenarios: PVANET_SCENARIOS,
  networks: PVANET_NETWORKS,
  scenario_networks: Object.fromEntries(PVANET_SCENARIOS.map((scenario) => [scenario,
    SCENARIO_NETWORKS[scenario].filter((network) => PVANET_NETWORKS.includes(network)),
  ])),
  controllers: [PVANET_SETTINGS.controller],
  nav: OPTIONS.nav,
  relay: [PVANET_SETTINGS.relay],
  ev_routing: [PVANET_SETTINGS.ev_routing],
  penetration: PVANET_PENETRATION,
  defaults: { ...OPTIONS.defaults, ...PVANET_SETTINGS },
};

/** Why a scenario cannot run on a network, or null when it can (or no network is given). */
export function networkProblem(scenario, network) {
  if (!network) return null;
  const ok = SCENARIO_NETWORKS[scenario] ?? OPTIONS.networks;
  return ok.includes(network) ? null
    : `The ${scenario} scenario cannot run on the ${network} network (its roads do not exist there). Use: ${ok.join(', ')}, or leave the network on the scenario default.`;
}

/** A live run request (admin start body, playlist entry). Unknown keys are rejected. */
export const RunEntrySchema = z
  .object({
    scenario: z.enum(OPTIONS.scenarios),
    controller: z.enum(OPTIONS.controllers),
    nav: z.enum(OPTIONS.nav).default('none'),
    seed: z.coerce.number().int().min(0).max(1_000_000).default(1),
    penetration: z.coerce.number().min(0).max(1).default(0.5), // share of ordinary vehicles with a radio
    loss: z.coerce.number().min(0).max(1).default(0.0),
    relay: z.enum(OPTIONS.relay).default('off'),
    eco_fraction: z.coerce.number().min(0).max(1).default(0.0), // share of equipped cars following GLOSA advice
    eco_select: z.enum(OPTIONS.eco_select).default('data'),
    eco_commit: z.coerce.number().min(0).max(15).default(0), // s: lock a green's end ahead (eco runs)
    eco_routing: z.enum(OPTIONS.ev_routing).default('off'), // eco cars take the lowest-fuel route
    ev_routing: z.enum(OPTIONS.ev_routing).default('off'), // ambulances pick their route on the TMC map
    demand: z.coerce.number().min(0.25).max(2).default(1.0), // traffic demand factor (number of cars)
    network: z.enum(OPTIONS.networks).optional(), // default: the scenario's own network
    label: z.string().max(120).optional(),
  })
  .strict()
  .superRefine((e, ctx) => {
    const problem = networkProblem(e.scenario, e.network);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['network'], message: problem });
  });

export const PlaylistSchema = z.array(RunEntrySchema).min(1);

/** Apply the live policy equally to manual requests and automatic playlist entries. */
export const PvanetRunEntrySchema = RunEntrySchema.superRefine((entry, ctx) => {
  const reject = (key, message) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message });
  if (!PVANET_SCENARIOS.includes(entry.scenario)) reject('scenario', 'Choose normal traffic, congested traffic or city traffic.');
  if (entry.network && !PVANET_NETWORKS.includes(entry.network)) reject('network', 'That network is reserved for archived experiments.');
  for (const [key, value] of Object.entries(PVANET_SETTINGS)) {
    if (entry[key] !== value) reject(key, key === 'controller' ? 'Live runs require Queue levelling (PVANET).' : 'This feature is reserved for archived experiments.');
  }
  if (entry.penetration < PVANET_PENETRATION.min || entry.penetration > PVANET_PENETRATION.max) {
    reject('penetration', 'Choose a partial connection rate between 10% and 90%.');
  }
});

export const PvanetPlaylistSchema = z.array(PvanetRunEntrySchema).min(1);

const MessageSchema = z.object({ type: z.enum(['status', 'state', 'event', 'result', 'network', 'vehicles', 'driver', 'playback', 'routes', 'eco_cars']) }).passthrough();

/** Road ids a driver may pick (normal edges: no ":" internal junction lanes). */
const EdgeIdSchema = z.string().min(1).max(64).regex(/^[\w.#-]+$/);

/** One-driver mode: take a car from one road to another. */
export const DRIVABLE = ['car', 'eco_car', 'motorcycle', 'bus', 'truck']; // vehicle categories a viewer may drive
export const DriverStartSchema = z.object({ from: EdgeIdSchema, to: EdgeIdSchema, kind: z.enum(DRIVABLE).optional() }).strict()
  .refine((b) => b.from !== b.to, { message: 'Start and destination must differ', path: ['to'] });

/**
 * One-driver mode: a driving command. speed_kmh only for "ease" (hold at most this speed).
 * "follow" = adaptive cruise: drive at the speed for following the vehicle ahead (sim/car_following.py).
 */
export const DriverCommandSchema = z.object({
  action: z.enum(['go', 'ease', 'stop', 'follow']),
  speed_kmh: z.coerce.number().min(5).max(90).optional(), // capped at the road's limit by the simulation
}).strict();

/**
 * Send an ambulance into the running simulation. Without roads the simulation picks the longest
 * crossing of the network (through the most signalised junctions).
 */
export const AmbulanceSchema = z.object({ from: EdgeIdSchema.optional(), to: EdgeIdSchema.optional() }).strict()
  .refine((b) => Boolean(b.from) === Boolean(b.to), { message: 'Give both start and destination, or neither', path: ['to'] })
  .refine((b) => !b.from || b.from !== b.to, { message: 'Start and destination must differ', path: ['to'] });

/** Route explorer: A* alternatives between two roads for one vehicle class (answered by the simulation). */
export const ROUTE_CLASSES = ['passenger', 'motorcycle', 'bus', 'truck', 'emergency'];
export const RouteQuerySchema = z.object({
  from: EdgeIdSchema, to: EdgeIdSchema, vclass: z.enum(ROUTE_CLASSES).default('passenger'),
}).strict().refine((b) => b.from !== b.to, { message: 'Start and destination must differ', path: ['to'] });

/** Vehicle ids a viewer may follow (also used as a Socket.io room name suffix). */
// Live playback speed, relative to the run's normal pacing (the simulation accepts the same values)
export const PLAYBACK_SPEEDS = [0.5, 1, 2, 4];
export const PlaybackSpeedSchema = z.object({ speed: z.coerce.number().refine((v) => PLAYBACK_SPEEDS.includes(v), 'Speed must be 0.5, 1, 2 or 4') }).strict();

export const VehicleIdSchema = z.string().min(1).max(64).regex(/^[\w.:#-]+$/);

/**
 * Parse one stdout line. Returns the message object, or null for blank/invalid lines.
 * Events without "kind" (older internal shape with "event") are normalised.
 */
export function parseLine(line) {
  const text = String(line ?? '').trim();
  if (!text) return null;
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return null;
  }
  const res = MessageSchema.safeParse(obj);
  if (!res.success) return null;
  const msg = res.data;
  if (msg.type === 'event') {
    msg.kind ??= msg.event ?? 'unknown';
    msg.tls ??= msg.tls_id ?? '';
    msg.detail ??= '';
  }
  return msg;
}

// ---- incident reports from users (POST /api/reports, approve, reject) ---------------------------
export const ReportSchema = z.object({
  edge: z.string().regex(/^[A-Za-z0-9_.\-]{1,64}$/),
  type: z.enum(['closure', 'stop']),
  description: z.string().trim().max(200).default(''),
}).strict();
export const ApproveSchema = z.object({ duration_s: z.number().int().min(30).max(900).default(180) }).strict();
export const RejectSchema = z.object({ note: z.string().trim().max(200).default('') }).strict();

/** Command-line arguments for sim/main.py or sim/mock_sim.py (args array, never a shell string). */
export function buildSimArgs(entry, runId, cfg, opts = {}) {
  const gui = opts.gui ?? cfg.SIM_GUI;
  const args = [
    cfg.USE_MOCK ? cfg.MOCK_ENTRY : cfg.SIM_ENTRY,
    '--run-id', runId,
    '--scenario', entry.scenario,
    '--controller', entry.controller,
    '--nav', entry.nav,
    '--seed', String(entry.seed),
    '--penetration', String(entry.penetration),
    '--loss', String(entry.loss),
    '--relay', entry.relay,
    '--eco-fraction', String(entry.eco_fraction ?? 0),
    '--eco-select', entry.eco_select ?? 'data',
    '--eco-commit', String(entry.eco_commit ?? 0),
    '--eco-routing', entry.eco_routing ?? 'off',
    '--ev-routing', entry.ev_routing ?? 'off',
    '--live',
    '--driver', // read commands on stdin: one-driver mode and playback (pause, resume, speed)
  ];
  // The current live controller keeps emergency experiments out of its traffic runs.
  if (entry.controller === 'level_vanet') args.push('--no-emergency');
  if (entry.network) args.push('--network', entry.network);
  if (entry.demand != null && entry.demand !== 1) args.push('--demand', String(entry.demand));
  if (cfg.USE_MOCK) {
    args.push('--step-delay', String(cfg.MOCK_STEP_DELAY), '--max-steps', String(cfg.MOCK_MAX_STEPS));
  } else {
    if (cfg.SIM_STEP_DELAY > 0) args.push('--step-delay', String(cfg.SIM_STEP_DELAY));
    if (cfg.SIM_MAX_STEPS) args.push('--max-steps', String(cfg.SIM_MAX_STEPS));
    if (gui) args.push('--gui');
  }
  return args;
}
