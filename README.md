<!-- Status: Active development -->
# VANET-Based Intelligent Traffic Signal Control

A web-based traffic simulation in which an emulated **VANET** (vehicles with on-board units, roadside units at
junctions, V2V/V2I messages with range, loss and delay) drives the decisions:

- **Adaptive signals** that read queues the roadside units estimate from vehicle beacons.
- **Ambulance preemption** over V2I/V2V alerts. Only the ambulance's approach gets green, reached safely via yellow and all-red.
- **Ambulance route choice:** the ambulance plans its route with A\* on the VANET traffic map, around closures and congested roads, and preemption follows the new route.
- **Navigation** with A\* heuristic search and ant colony optimisation (ACO) on the VANET traffic map.
- **Incident detection** from beacons (stopped vehicles), with rerouting and signal reaction.
- **Accident work zone:** when a crash blocks one side of a road, the other side's open lane is shared one direction at a time, with automatic signals at both ends, queue-based turn lengths, ambulance priority and rerouting (scenario `accident_zone`).
- **Eco-driving (GLOSA):** roadside units broadcast signal timing (SPaT) and eco cars get speed advice to arrive on green.
- **Offline GA tuning** of signal/VANET and ACO parameters, and a multi-seed **evaluation** with statistics.
- **Driver mode:** one viewer at a time takes a car into the live run and drives it with Go / Ease off / Stop, with speed advice, ambulance warnings and a trip report.
- **Live web dashboard:** traffic map, follow a car, its advice, fuel and CO₂, junction cards, VANET and navigation panels, results. One shared stream for 1000+ viewers.

Simulation: **SUMO** controlled through TraCI on a **2×2 signalised grid** (and a single junction for early tests).
The network layer is emulated in Python; there is no OMNeT++.

```mermaid
flowchart LR
  subgraph SUMO["SUMO (traffic simulation, TraCI)"]
    V[Vehicles]
    S[Traffic lights J0..J3]
  end
  subgraph VANET["Emulated VANET (sim/vanet)"]
    OBU[OBUs on equipped cars]
    CH[Wireless channel<br/>range, loss, delay]
    RSU[RSUs at junctions]
    TMC[TMC traffic and incident map]
    OBU -- BEACON / EV_ALERT --> CH --> RSU
    RSU -- SPaT --> CH --> OBU
    RSU -- backbone --> TMC
  end
  subgraph APPS["Applications"]
    SIG[Adaptive signals<br/>+ EV preemption]
    NAV[Navigation A* / ACO]
    ECO[Eco-driving GLOSA]
    INC[Incident detection]
  end
  V --> OBU
  RSU --> SIG --> S
  TMC --> NAV --> V
  TMC --> INC
  RSU --> ECO --> V
  SUMO -- JSON lines --> GW[Node gateway<br/>Express, Socket.io, SQLite]
  GW -- WebSocket --> UI[React dashboard]
  GW -- REST --> UI
```

**Start here:** [docs/PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md) is the summary of the whole
project (architecture, every algorithm, platform, results, running, limitations), and
[docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md) explains each module step by step.

---

## 1. Install

**Requirements:** Python 3.10+, Eclipse SUMO 1.18+ (tested with 1.28), Node.js 18+ (tested with 24), Git.

**SUMO_HOME** must point to the SUMO installation:
- Windows (PowerShell): `$env:SUMO_HOME = "C:\Program Files (x86)\SUMO"` (set it permanently in *System → Environment variables*)
- Linux: `export SUMO_HOME=/usr/share/sumo` (add it to `~/.bashrc`)

Then, from the project folder:
```bash
npm run setup
```
This creates `.venv`, installs `sim/requirements.txt`, runs `npm install` in `server/` and `client/`, and writes
`server/.env` with the venv's Python.

Everyone signs in. Create the first administrator account once:
```bash
npm --prefix server run create-admin -- you@example.org "Your Name"   # asks for a password (at least 10 characters)
```
or set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `server/.env` before the first start. Further accounts are added on the
Administration page (roles: administrator, researcher, viewer), or by self-registration when an administrator opens it.

Check SUMO and TraCI: `.venv/Scripts/python.exe sim/smoke_test.py` (Linux: `.venv/bin/python sim/smoke_test.py`).

## 2. Run the live demo

| Command | What it does |
|---|---|
| `npm run dev:mock` | Gateway with the **mock** simulation (no SUMO needed) + dashboard dev server: http://localhost:5173 |
| `npm run dev` | Same with the **real SUMO** simulation |
| `npm start` | Builds the dashboard and serves everything from the gateway: http://localhost:4000 |

Pages:
- `/`: **Live traffic**. Large map with zoom, pan and layer switches: cars, signals with countdowns, queue counts,
  congestion, accidents and closures, ambulance routes, roadside units and radio range. Select a junction for its
  signals and queues, or a car for its road, next light, eco advice, fuel and CO₂; drive a car from the Vehicle tab.
- `/live`: junction cards, VANET and navigation panels, charts, event log.
- Module pages: `/signals`, `/vanet`, `/emergency`, `/navigation`, `/incidents`, `/work-zone`, and `/glosa` (eco-driving).
- `/demo`: **Guided demo**, thirteen steps for a teacher or evaluator; each scenario step starts its run and says what to watch.
- `/ga`: genetic-algorithm tuning (convergence, parameters, held-out check); `/runs`: stored runs with a side-by-side comparison.
- Not in the app: [DOCUMENTATION.md](DOCUMENTATION.md) (method, formulas, limitations) and [FUTURE_WORK.md](FUTURE_WORK.md).
- `/results`: experiment results, with CSV and JSON download.
- `/admin`: **Run control** (administrators and researchers): start and stop runs on the shared simulation.
- `/administration`: users and roles, active sessions, audit log, settings, system health (administrators).
- `/account`: your name and password.

With `LIVE_LOOP=true` (in `server/.env`) the playlist in `server/playlist.json` loops through baseline,
VANET-adaptive, ambulance, ambulance around a road closure, eco-driving, A\*, ACO and road closure.

**See it in SUMO-GUI.** Click **Open in SUMO-GUI** in the dashboard's top bar. It's shown only to a browser on the same computer as the gateway. The current run restarts in SUMO's own window; click again to close it. Or set `SIM_GUI=true` in `server/.env`, or run one simulation directly:
```bash
.venv/Scripts/python.exe sim/main.py --scenario emergency --network grid2x2 --controller adaptive_ev_vanet --eco-fraction 0.6 --gui
```
SUMO-GUI draws roads 1.6× and cars 1.3× wider than real so they are easy to see (`sim/sumo/xml/gui/gui-settings*.cfg.xml`).
The simulation always uses real sizes.

## 3. Command line (one simulation)

```bash
python sim/main.py --scenario <normal|congested|emergency|incident|navigation|ev_incident|ev_congested|accident_zone> --controller <controller>
                   [--network single|grid2x2|grid2x2_zone] [--nav none|astar|aco|aco_tuned] [--seed 1]
                   [--penetration 0.5] [--loss 0.1] [--range 300] [--relay on|off] [--nav-fraction 0.3]
                   [--eco-fraction 0.6] [--ev-routing on|off] [--gui] [--live] [--step-delay 0.25] [--max-steps 600]
```
- **Controllers:**
  - `level_vanet` (default) and `level`: the road with the most cars gets the green until it is down to the second-longest queue, level roads repeat (facing roads together), and the cars left are freed ([sim/controllers/leveling.py](sim/controllers/leveling.py));
  - `dynamic_vanet` and `dynamic`: congestion-aware control, green 5–45 s from the measured queue, density, waiting time, arrivals and downstream space ([sim/controllers/dynamic.py](sim/controllers/dynamic.py));
  - `fixed`, `adaptive` (true queues), `adaptive_vanet` (VANET queues);
  - `adaptive_ev` (+ preemption from true EV positions), `adaptive_ev_vanet` (+ preemption over V2I/V2V);
  - `adaptive_ev_vanet_tuned` (GA-tuned).
- **Output:** without `--live` it prints one JSON results dict (waiting/travel times, EV travel time, PDR, missed preemptions, navigation, incident, fuel/CO₂ and eco fields). With `--live` it prints the JSON-lines protocol (see the [project context](docs/PROJECT_CONTEXT.md)).

## 4. Experiments (headless, outside the web UI)

| Command | What it does | Time (8 workers) |
|---|---|---|
| `npm run sim:tune` | GA tuning, signals then ACO, held-out check on seeds 1-10 → `results/ga/` | about 45 min each |
| `npm run sim:experiments:quick` | All suites, 2 seeds, short runs → `results/quick/` | about 5 min |
| `npm run sim:experiments` | Full evaluation: suites signals, ev, evroute, nav, eco; 10 seeds → `results/summary.json`, `summary.md`, plots | 1-2 h |

The evaluation resumes where it stopped (`results/csv/experiments/raw.csv`). It prints a runtime estimate first, and configurations
that need GA output are skipped until `npm run sim:tune` has run. The Results page reads `results/summary.json`.
`npm run sim:report` regenerates the tables in `docs/results_discussion.md` from those files. The discussion
paragraphs there are written by hand, so regenerating replaces them with placeholders.

**Main results** (2×2 grid, 10 seeds, 1000 s runs; full tables in `results/summary.md`, discussion in
[docs/results_discussion.md](docs/results_discussion.md)):

| Question | Result |
|---|---|
| Dynamic signals (default mode) | Waiting time −66 % (normal) and −71 % (congested) vs fixed-time with exact measures; −34 % and −55 % over VANET at 50 % penetration; throughput up to +13 %; 0 collisions (`python sim/analytics/compare_dynamic.py`, [results/dynamic/summary.md](results/dynamic/summary.md)) |
| Eco cars chosen by data (vs SUMO fuel model) | Fixed-time signals, 60 % eco: CO₂ and fuel of all cars −2.4 % vs −1.1 % for a random choice; stops −22 % either way (`python sim/analytics/compare_eco_select.py`, [results/eco_select/summary.md](results/eco_select/summary.md)) |
| Adaptive signals with VANET sensing | Waiting time −36 to −39% vs fixed-time from 80% penetration (oracle −38%); worse than fixed-time at 20% |
| Ambulance preemption over VANET | Ambulance travel time −25 to −27% vs adaptive at 0-50% packet loss, same as oracle; 0 missed junctions |
| Ambulance route choice | Road closed ahead: −44% (113.7 s → 63.3 s); congested corridor: −13%; normal traffic: no change |
| Navigation (A\*, ACO) | Navigating cars 0-12% faster than others; network-wide −6% with an incident (A\*, 50%), neutral without |
| Eco-driving (GLOSA) | Fixed-time signals, all cars eco: stops −40%, waiting −31%, CO₂ −3%; almost no effect with adaptive signals |
| GA tuning on held-out seeds | ACO −35 to −44% fitness (10/10 seeds); signals −1.5 to −3.8%, not significant |

## 5. Tests

`npm test` runs the Python tests (pytest), the gateway tests (vitest + supertest + socket.io-client, with the
mock) and the dashboard tests. `npm run test:e2e` runs the gateway with the **real** SUMO simulation (an
ambulance run, a driven car, pause and speed). Browser, accessibility, load and production checks are in
`tests/` and `server/loadtest/`; the [test plan](docs/testing/TEST_PLAN.md) lists them all with their commands,
and the [final acceptance report](docs/testing/FINAL_ACCEPTANCE_REPORT.md) gives the results.

## 6. Configuration

- **Simulation:** `sim/config.yaml` (controllers, VANET, eco, navigation, ACO, GA, evaluation) and `sim/scenarios/*.yaml`.
- **Gateway:** `server/.env`, documented in `server/.env.example` and [gateway guide](docs/development/GATEWAY.md); production values in `deploy/gateway.env.production.example`. The main ones:

| Variable | Meaning |
|---|---|
| `PYTHON_BIN` | Python with the requirements; a relative path is relative to `server/` |
| `USE_MOCK` | `true` = mock simulation, no SUMO |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | First administrator, created at start-up when none exists |
| `ALLOW_REGISTRATION` | Let visitors create viewer accounts (administrators can switch it at run time) |
| `NODE_ENV=production` | Secure (HTTPS-only) session cookies and HSTS |
| `TRUST_PROXY` | Number of reverse proxies in front (nginx or a tunnel: 1) |
| `MAX_CONNECTIONS` | Limit on concurrent live connections (default 1000); more are refused with a clear message |
| `LIVE_LOOP` | Loop `server/playlist.json` |
| `SIM_STEP_DELAY` | Wall-clock seconds per simulated second for live runs (default 1.0 = real time; the dashboard can play at 0.5×–4×) |
| `SIM_GUI` | Open live runs in SUMO-GUI from the start |
| `DRIVER_MODE` | Allow one viewer to drive a car (default true; the admin can switch it off at run time) |
| `DRIVER_IDLE_MS`, `DRIVER_MAX_MS` | Free the driver seat after 2 min without input / 10 min in total |
| `DRIVER_STEP_DELAY` | Live pacing while someone drives (default 0.5 s per simulated second, 2x real time) |
| `PORT`, `HOST` | Listen address (default 4000, 0.0.0.0) |

## 7. API (gateway)

Every REST route with its role, the error codes and the Socket.io events: [docs/architecture/API.md](docs/architecture/API.md).
Production deployment (nginx, HTTPS, systemd, backups): [docs/deployment/DEPLOYMENT.md](docs/deployment/DEPLOYMENT.md).
Run everything in Docker: `cp .env.docker.example .env`, set the admin e-mail and password, then `docker compose up --build -d` and open http://localhost:4100. Free public link from your PC: `docker compose --profile public up -d`. Server with HTTPS: `docker-compose.prod.yml` ([DEPLOYMENT.md §13–14](docs/deployment/DEPLOYMENT.md#13-docker)). Cloud demo without a server: GitHub Codespaces ([§15](docs/deployment/DEPLOYMENT.md#15-github-codespaces-cloud-demo-without-your-own-server)).
All documentation: [docs/README.md](docs/README.md).

## 8. Repository

```
README.md            project overview and quick start
package.json         root scripts (setup, dev, test, experiments)
scripts/             setup.mjs, py.mjs
sim/                 SUMO + Python simulation
  sumo/              network generators and sim.sumocfg
    xml/             all SUMO XML: networks/, routes/, gui/, generated/
  sensing.py         StateProvider (oracle) interface
  vanet/             channel, messages, nodes (RSU/TMC), network, alerts, glosa (eco-driving), sensing_vanet
  navigation/        graph, astar, aco, navigator
  controllers/       base, fixed, adaptive, preemption, zone (accident work zone)
  optimizer/         ga_tuner
  analytics/         metrics, plots, evaluate, vanet_experiments
  scenarios/         *.yaml, generate_routes, route_alternatives, incident
  runner.py main.py mock_sim.py mock_traffic.py live_vehicles.py config.yaml
  tests/             pytest
server/              Node gateway (src/, test/, loadtest/, playlist.json)
client/              React dashboard (src/pages, src/components, src/hooks, src/lib)
results/             experiment outputs (summary.json, summary.md, plots, ga/)
docs/                project context, guides, development, architecture, deployment, testing, research
deploy/              production settings, systemd unit, nginx site, backup script
```

## 9. Windows and Linux notes

- **Python:** `python` on Windows, `python3` on Linux. The scripts use the `.venv` interpreter automatically.
  - Windows: `.venv\Scripts\python.exe`. Linux: `.venv/bin/python`.
- **Paths:** nothing is hard-coded; SUMO is found through `SUMO_HOME`. Use forward slashes in `.env` paths on both systems.
- **Ports:**
  - The gateway listens on 4000 and the Vite dev server on 5173.
  - On Windows, allow Node.js through the firewall the first time if other computers should connect.
  - On Linux, open the port (`sudo ufw allow 4000`).
- **Many viewers (Linux):** raise the open-file limit (`ulimit -n 65535`). The nginx reverse-proxy config is in [gateway guide](docs/development/GATEWAY.md).
- **libsumo:** it may not load on Windows; the simulation then falls back to TraCI automatically (slower, same results).

## 10. Limitations

- **Emulated channel, not a network simulator.** The VANET is emulated: distance-based loss, delay and jitter, but no MAC contention or interference. A full network simulator (OMNeT++/Veins) would be more faithful.
- **Small network.** The 2×2 grid offers few alternative routes, so navigation gains are small.
- **A\* = Dijkstra in path quality.** A\* returns the same optimal path as Dijkstra for the same edge costs. Its gain is fewer node expansions; the contribution here is the VANET-derived edge costs and the comparison with ACO.
- **Eco-driving needs predictable signals.** GLOSA helps most with fixed-time signals. Adaptive control and preemption make the timing uncertain, so the advisor gives less advice.
- **Estimates only.** Fuel and CO₂ come from SUMO's HBEFA4 emission model.
- **One accident zone.** The alternating one-way control runs on one road (J2-J3) of its own network variant, `grid2x2_zone`; the mock simulation shows the plain grid for it. Details and results: [docs/method.md](docs/method.md) section 13.
- **Driver mode is a demo feature.** Only one viewer drives at a time (one shared simulation). The driven car is left out of the run's result metrics, but it does affect the traffic around it, so live runs with a driver are not used for evaluation.
- **Simplified emergency vehicles.** Other cars do not form a rescue lane (no SUMO bluelight device), and ambulances obey red lights. Preemption is what clears their way.
