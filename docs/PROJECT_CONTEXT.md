<!-- Updated: November 30, 2026 -->
# PROJECT CONTEXT (v2)

Project: VANET-based Intelligent Traffic Signal Control System (web-based).
Main tier: an emulated VANET (vehicles with OBUs, roadside units (RSUs) at junctions, V2V and V2I messages with range, loss, and delay). Traffic signals, emergency-vehicle preemption, and navigation act on information delivered by the VANET.
Optimization: A* heuristic search and ant colony optimization (ACO) for routing, a genetic algorithm (GA) for offline parameter tuning.
Simulation: SUMO + Python (TraCI/libsumo), 2x2 signalized grid (single junction used for early tests). Web layer: Node.js (Express + Socket.io) gateway + React dashboard. No OMNeT++: the network is emulated in Python.

## Tech rules
- Python 3.10+, SUMO 1.18+, Node.js 18+, React 18 with Vite, Recharts, socket.io, better-sqlite3.
- Use traci for GUI/debug and libsumo for headless experiments, behind one wrapper.
- Never hardcode paths. Read SUMO_HOME and other settings from env or config files. Parameters live in YAML (sim/config.yaml, scenarios/*.yaml), not constants.
- Fixed random seeds. Every random component (channel loss, jitter, equipped-vehicle selection, ACO, GA) uses a seeded RNG derived from the run seed.
- Allowed Python deps: pyyaml, numpy, pandas, scipy, matplotlib, pytest, networkx (tests only). A* and ACO are implemented by hand.
- Safety rule: signals must never jump to a conflicting green. Always yellow, then all-red, then green. Controllers hold every phase they set (setPhaseDuration), so SUMO's static program never switches behind them.
- EV preemption gives green to the EV's approach only (all its movements, left turns protected), entered and left through yellow and all-red computed from the current signal state (states: NORMAL, TRANSITION, EV_GREEN, EXIT, RECOVERY).
- Python writes logs to stderr ONLY. stdout is reserved for the JSON-lines protocol.
- Controllers read state ONLY through a StateProvider (oracle or VANET), never directly from TraCI.
- Do not modify files outside the scope of the current module unless needed; if you do, say so.

## Repo structure (keep exactly)
project/
  README.md
  sim/
    sumo/             net files, routes, sumocfg
    sensing.py        StateProvider, OracleStateProvider
    vanet/            channel.py, messages.py, nodes.py, network.py, sensing_vanet.py, alerts.py
    navigation/       graph.py, astar.py, aco.py, navigator.py
    controllers/      base.py, fixed.py, adaptive.py, preemption.py
    optimizer/        ga_tuner.py
    analytics/        metrics.py, plots.py, evaluate.py, vanet_experiments.py
    scenarios/        *.yaml, generate_routes.py, route_alternatives.py, incident.py
    runner.py  main.py  mock_sim.py  config.yaml  requirements.txt
  server/             Node.js
  client/             React (Vite)
  results/            summary.json, summary.md, plots
  docs/
    PROJECT_CONTEXT.md

## Names used everywhere
- Controllers: fixed, adaptive (oracle sensing), adaptive_vanet (VANET-sensed), adaptive_ev (oracle sensing + oracle preemption), adaptive_ev_vanet (VANET sensing + V2I/V2V preemption), adaptive_ev_vanet_tuned (same with GA-tuned parameters).
- Navigation modes (--nav): none, astar, aco, aco_tuned.
- GA tuning (sim/optimizer/ga_tuner.py --target signals|aco [--quick] [--workers N]): writes results/ga/best_params_signals.yaml (controller keys + a "vanet" block with alert_interval, beacon_interval) and results/ga/best_params_aco.yaml (ACO keys); both carry a "meta" block the runner ignores. Paths come from config ga.signals_params_file / ga.aco_params_file. Every *_tuned controller loads the signals file (defaults < tuned file < explicit params; params["tuned_params_file"] overrides the path); --nav aco_tuned loads the ACO file unless --aco-params is given. A missing file is a clear FileNotFoundError naming the command to run. Tuning seeds 101-103, held-out evaluation seeds 1-10 (results/ga/ga_<target>_evaluation.md).
- Evaluation (sim/analytics/evaluate.py --suite signals|ev|nav|all [--quick] [--workers N] [--summary-only]): raw rows in results/csv/experiments/raw.csv (resume: finished rows skipped, failed rows retried), results/summary.json {"generated_at", "suites": {suite: {scenario: {config_label: {metric: {mean, std, ci95, improvement_pct, p_value, n, test}}}}}, "meta": {configs (baseline, description), seeds, quick, ...}}, results/summary.md, PNG plots (200 dpi). Config labels: fixed, adaptive, adaptive_ev, adaptive_vanet@pen0.5, adaptive_ev_vanet@loss0.1_relay_on, adaptive_ev_vanet_tuned@loss0.1, none@pen1, astar@frac0.3_pen1. improvement_pct is positive when better. --quick writes to results/quick/.
- Scenarios: normal, congested, emergency, incident, navigation, ev_incident, ev_congested, accident_zone. Networks: single, grid2x2, grid2x2_zone (the grid with an 80 m work zone on J2-J3: edges J2J3/J2J3.z/J2J3.e eastbound, J3J2/J3J2.z/J3J2.w westbound, contraflow J3J2.cf; zone signals ZW and ZE are driven by sim/controllers/zone.py, never by junction controllers). Junction ids on the grid: J0, J1, J2, J3.
- Accident zone (scenario accident_zone, sim/controllers/zone.py): the crash blocks both westbound lanes and the inner eastbound lane; the zone switches on when the TMC marks J3J2.z edge_blocked. control alternating: one direction at a time on the eastbound outer lane (green -> yellow 3 s -> all red until the lane is empty -> other side), green = min_green + green_per_vehicle_s x queue (max_green), gap-out, starvation limit, ambulance gets the next turn; westbound routes are switched to J3J2.cf; cars caught behind the crash are guided into the shared lane before a westbound turn. control closure: the westbound road is closed at J3 and traffic detours. State message key "zone" {mode, control, phase, dir, signal {E,W}, queue, in_zone, red_for_s, expected_wait, ev, switches, conflicts, accident}; network message key "zone" (drawing geometry); events zone_activated, zone_switch, zone_guided, zone_ev_priority, zone_deactivated; result fields zone_* and collisions.

## Interfaces
- StateProvider (sim/sensing.py): get_queues(tls_id), get_waiting_times(tls_id), get_ev_info(tls_id), get_edge_speeds(), name; optional get_incidents() and get_blocked_approaches(tls_id) (default empty; VANET = TMC incident map, oracle = true incidents).
- BaseController(tls_id, params, provider); step(sim_time); helpers get_queue_lengths(), get_current_phase(), set_phase_safe(target_phase).
- run_simulation(scenario, controller, seed, params, gui=False, **opts; output_dir= redirects tripinfo/preemption CSV for parallel runs) -> results dict with: avg_waiting_time, avg_time_loss, avg_travel_time, ev_travel_time, max_queue, throughput_veh_per_hr, seed, controller, scenario, plus VANET fields: pdr, avg_latency_ms, avg_hops, missed_preemptions, ev_alert_delivery_time, queue_estimate_mae; navigation fields: nav_mode, nav_avg_travel_time, nonnav_avg_travel_time, edge_load_cv, route_search_expansions, route_search_ms, reroute_count; incident fields (null when no incident): incident_type, incident_edge, incident_detected, incident_detection_delay, incident_detected_kind, incident_false_flags, incident_local_detours, incident_rerouted_vehicles, incident_nav_entries_after_detection, incident_nonnav_entries_after_detection, incident_added_delay (filled only by paired experiments); emission and eco fields (every run, from SUMO's HBEFA4 emission device in tripinfo): co2_total_kg, fuel_total_l, co2_g_per_km, fuel_l_per_100km, stops_per_vehicle, eco_fraction, and when eco-driving is on co2_g_per_km_eco/_non, fuel_l_per_100km_eco/_non, stops_per_vehicle_eco/_non, travel_time_eco/_non, eco_advised_vehicles, eco_advice_share_slow, eco_advice_share_stop, spat_pdr; ambulance routing fields: ev_routing, and when it is on ev_reroutes, ev_reroutes_closure, ev_route_checks.
- Metrics CSV columns: time, tls_id, phase, queue_N, queue_S, queue_E, queue_W, n_vehicles, ev_present, queue_est_N, queue_est_S, queue_est_E, queue_est_W.

## CLI contract
python sim/main.py --run-id r1 --scenario navigation --controller adaptive_ev_vanet --nav astar --seed 1 [--live] [--gui] [--params file.yaml] [--aco-params file.yaml] [--penetration 0.5] [--nav-fraction 0.3] [--loss 0.1] [--range 300] [--relay on|off] [--eco-fraction 0.6] [--ev-routing on|off] [--network single|grid2x2|grid2x2_zone] [--step-delay 0.25] [--driver]
--driver (live only): read one-driver commands as JSON lines on stdin: {"cmd":"drive_start","from":edge,"to":edge,"step_delay":0.5}, {"cmd":"drive","mode":"go|ease|stop","speed":m/s}, {"cmd":"drive_end","reason":...} (sim/driver.py).
--gui opens SUMO-GUI (starts by itself, closes at the end of the run; view settings in sim/sumo/gui-settings*.cfg.xml draw roads 1.6x and cars 1.3x wider than real, drawing only).
Exit code 0 on success, non-zero on error. SIGTERM closes SUMO cleanly and emits a status line.

## VANET model (emulated)
- Nodes: OBU on each equipped vehicle (fraction = penetration, chosen by seeded hash of the vehicle id; emergency vehicles are always equipped), RSU at each junction, a TMC reachable from RSUs over a wired lossless backbone (fixed small delay).
- Channel: success needs distance <= range; loss probability = base_loss + (max_loss - base_loss) * (d / range)^2; delay = base_delay + jitter (ms). Delivered on the sim step covering the delay.
- Messages: BEACON (vehicle id, position, speed, edge, timestamp; every beacon_interval), EV_ALERT (EV id, position, speed, route edges, ETA; every alert_interval; TTL and hop count; relayed by vehicles when relay=on), SPAT (RSU -> eco cars, every spat_interval: per approach signal G/y/r, min_s/max_s until it changes, next_green_min_s/next_green_max_s; exact for fixed-time, a range for adaptive, unknown during preemption), INCIDENT_FLAG (edge id, reason, kind lane_blocked|edge_blocked|cleared; created by RSUs when equipped vehicles stay below queue_speed_threshold on one edge for incident_detect_time, farther than incident_stopline_exclusion_m from the edge end; stopped vehicles in every lane = edge_blocked; sent to the TMC over the backbone).
- RSU estimates per approach: queue (equipped vehicles below a speed threshold inside the queue zone, scaled by 1/penetration), mean speed per edge. Beacons expire after stale_timeout.
- TMC keeps the traffic map: per-edge mean speed and density from RSU reports, plus the incident map (edge -> lane_blocked | edge_blocked, merged over RSUs). Navigation: edge_blocked = infinite cost, lane_blocked = speed incident_speed. Incident detection runs when vanet.incident_detection is on, or auto with an incident scenario (also for oracle-sensed controllers).

## Eco-driving (GLOSA)
- Eco cars: equipped vehicles selected by a seeded hash with probability --eco-fraction (never emergency vehicles). They receive SPaT from RSUs through the lossy channel.
- Every second each eco car takes the next signal on its route (distance along the route, within advisory_range_m) and the latest SPaT (aged): go (green surely lasts, or the next green starts before arrival), slow (next green start known within max_uncertainty_s: setSpeed to arrive just after it, never below v_min_advice), stop (red too long to bridge: no speed change, stop at the line), none (no fresh/usable SPaT). Only "slow" changes speed; it is released with setSpeed(-1).
- Parameters in sim/config.yaml under eco. Evaluation suite "eco": scenarios normal, congested; fixed and adaptive_vanet; eco fraction 0/0.3/0.6/1.0; baseline = same controller with eco 0.

## Navigation
- Road graph is an EDGE graph built from the SUMO net (successors from edge.getOutgoing()) so routes are always valid in SUMO.
- Edge cost = length / max(mean_speed_from_VANET_map, v_min); fallback to free-flow speed; closed edges = infinity.
- A*: heuristic = euclidean distance / max_speed (admissible). A zero heuristic must give exactly Dijkstra. Count node expansions.
- ACO: ants build paths on the edge graph with probability proportional to tau^alpha * eta^beta (eta = 1 / edge cost), avoiding loops. After each iteration: evaporation tau *= (1 - rho), deposit Q / path_cost from the best ants. Returns routes with selection probabilities so navigating vehicles spread over good alternatives.
- Navigating vehicles are a fraction (nav-fraction) of equipped vehicles; they reroute every nav_interval and when passing a junction, with validated setRoute.
- Edge cost = length / smoothed TMC speed (EMA, navigation.speed_smoothing_s) + navigation.junction_delay_s per traffic light. A reroute needs a 5% cheaper route; the edge the car is on is excluded from both costs.
- Ambulances are never rerouted by navigation. With --ev-routing on, sim/navigation/ev_router.py plans their route with A* on the TMC map (no signal wait, since preemption gives green) at departure, on each new edge and on a new closure; scenarios ev_incident and ev_congested test it.
- Preemption: if an EV arrives from a different approach than the one given green (route change), the green moves there (ETA within eta_threshold) or the preemption ends; no preemption lasts longer than max_preempt_s.

## Live protocol (Python stdout, one JSON object per line, flushed immediately)
{"type":"status","run_id":"r1","status":"started|finished|error","message":"..."}
{"type":"state","run_id":"r1","t":142,"tls":{"J0":{"phase":"EV_GREEN","queues":{"N":4,"S":7,"E":3,"W":6},"queues_est":{"N":3,"S":6,"E":3,"W":6},"signal":{"N":"r","S":"r","E":"G","W":"G"},"spat":{"N":{"signal":"r","min_s":12,"max_s":12,"next_green_min_s":12,"next_green_max_s":12}}}},"ev":[{"id":"amb1","tls":"J0","eta":11.4,"dist":170,"speed":15,"alert_age":0.8}],"metrics":{"avg_wait":12.4,"n_vehicles":38,"throughput":1240},"comm":{"pdr":0.97,"latency_ms":42,"penetration":0.5,"sent":1200,"lost":36},"nav":{"mode":"astar","navigating":120,"avg_tt_nav":210.4,"avg_tt_non":240.1,"max_edge_load":14,"edge_load_cv":0.42},"eco":{"eco_fraction":0.6,"eco_active":48,"advised_now":9,"co2_g_per_km_eco":231.4,"co2_g_per_km_non":250.2,"fuel_l_100km_eco":10.1,"fuel_l_100km_non":10.9,"stops_eco":0.7,"stops_non":1.4,"spat_pdr":0.9}}
{"type":"network","run_id":"r1","junctions":[{"id":"J0","x":250,"y":250,"tls":true}],"edges":[{"id":"J0J1","from":"J0","to":"J1","lanes":2,"shape":[[260.4,246.8],[489.6,246.8]]}],"bounds":[0,0,750,750]}   (once per live run: road geometry for the map)
{"type":"vehicles","run_id":"r1","t":142,"fields":["id","x","y","angle","speed","flags","tls","approach","dist","co2_g","fuel_ml","advice","adv_speed","green_in"],"rows":[["g0_3",253.2,120.4,0,12.1,17,"J0","S",119.2,38.5,16.7,"slow",8.4,12.0]]}   (every emitted second; flags bits: 1 eco, 2 emergency, 4 navigating, 8 speed-advised now, 16 equipped, 32 driven by a dashboard viewer; dist along the route to the next signal; co2_g/fuel_ml used so far)
{"type":"event","run_id":"r1","t":140,"kind":"preempt_start|preempt_end|incident_start|incident_detected|incident_end|alert_sent|alert_delivered|alert_lost|reroute|ev_reroute","tls":"J0","detail":"..."}
{"type":"driver","run_id":"r1","t":142,"vid":"drv1","status":"waiting|driving|finished|released|error","from":"bottom0J0","to":"J3top1","mode":"go|ease|stop","target_kmh":null,"speed_kmh":48.6,"limit_kmh":50.0,"holding":false,"tls":"J2","dist":147.1,"advice":{"advice":"slow","speed_kmh":32.0,"green_in":12.0,"queue_ahead":false},"advice_followed_pct":80,"stops":1,"fuel_ml":60.2,"co2_g":140.1,"amb":{"id":"amb1","dist_m":150,"where":"behind|crossing","junction":"J3","text":"..."},"message":"...","report":{...final only}}   (one-driver mode, every emitted second while someone drives)
{"type":"result","run_id":"r1","metrics":{ all fields from the results dict },"seed":1,"controller":"adaptive_ev_vanet","scenario":"emergency"}
Rate limits: "state" at most once per sim second; alert_* events are sampled (at most 5 per second).
Python normalises every internal event (VANET alerts, reroutes) to the event shape above before printing. sim/main.py --step-delay S paces the live run (S wall-clock seconds per simulated second).

## Gateway (server/, Module 13)
- SUMO-GUI from the dashboard: GET/POST /api/sumo/gui {enabled} (administrators only; restarts the current live run with or without the window; SIM_GUI=true starts with it). Run entries accept network.
- Live-only display keys (optional; absent in the mock): state.edge_speeds {edge: m/s}, state.incidents {known: {edge: kind} (TMC), actual: {edge: kind} (truth), detection: bool}, state.ev_routes {ambulance id: remaining edges}, state.metrics.avg_speed_kmh; network.vanet {active, range_m, penetration}; network.edges[].speed, length; vehicle fields road, to (appended to VEHICLE_FIELDS).
- Accounts (server/src/auth.js): everyone signs in (session cookie itsc_sid, HttpOnly, SameSite=Lax; CSRF token in X-CSRF-Token on writes). Roles ADMIN, RESEARCHER, VIEWER enforced in the gateway and on sockets. The X-Admin-Token header no longer exists. First admin: ADMIN_EMAIL/ADMIN_PASSWORD or npm --prefix server run create-admin. Socket.io needs the session cookie; at most MAX_CONNECTIONS (1000) sockets, more get connect_error data.code "capacity". now_playing carries lifecycle (STOPPED|STARTING|RUNNING|STOPPING|FAILED|RECOVERING). Full API: [Gateway guide](development/GATEWAY.md).
- One shared live run. ADMIN or RESEARCHER: POST /api/live/start {scenario, controller, nav, seed, penetration, loss, relay} and POST /api/live/stop. Public: GET /api/health, /api/live/status, /api/live/playlist, /api/options, /api/experiments/summary, /api/runs, /api/runs/:id, /api/metrics.
- Socket.io (all viewers in room "live", read-only): "init" {network, vehicles (map rows), now_playing, status, latest, states[] (last 120 sim s), events[] (last 200), result, history_seconds} on connect; "state" (Python state + sent_at ms, at most 1/s, volatile); "event", "status", "result", "network" (reliable); "vehicles" {run_id, t, rows: [[id, x, y, angle, flags]], sent_at} (map frame, at most 1/s, volatile, sent 150 ms after the state); "vehicle" (full row as an object, every map frame, only to viewers that sent "follow" <vehicle id>; {id, gone: true} when the car has left; "unfollow" stops it); "now_playing" {running, current {run_id, entry, source, started_at, status}, next, loop, viewers, mock}; "viewers" {count}.
- One-driver mode (server/src/driver.js): one viewer at a time drives a car. Socket "driver:claim" {from, to}, "driver:cmd" {action, speed_kmh}, "driver:release", "driver:resume" key (all acknowledged); broadcasts "driver" (Python message), "driver_lock" (seat); "driver_seat" to the driver when the drive ends. Seat freed on arrival, hand back, DRIVER_IDLE_MS idle, DRIVER_MAX_MS, leaving, run end or admin (POST /api/driver {enabled}, POST /api/driver/release). The driven car (vType "driven") is excluded from navigation, eco-driving and result metrics.
- SQLite: runs, results, events, one state sample per 2 simulated seconds, driver_trips. Details and env table: [Gateway guide](development/GATEWAY.md).

## Working style for the agent
- Plan briefly, implement, then run the tests/commands yourself in the terminal.
- At the end, report what you built, exact commands to run, expected output, assumptions, and what you did not test.
