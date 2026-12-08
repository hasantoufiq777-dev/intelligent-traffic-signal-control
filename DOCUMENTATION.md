# Documentation

Content of the former **Documentation** page of the dashboard, kept here for the project team. The
features reserved for later are described in [FUTURE_WORK.md](FUTURE_WORK.md).

1. [Overview](#overview)
2. [Problem and objectives](#problem-and-objectives)
3. [Architecture](#architecture)
4. [Simulation method](#simulation-method)
5. [Signal control](#signal-control)
6. [VANET](#vanet)
7. [Eco-driving (GLOSA)](#eco-driving-glosa)
8. [Limitations](#limitations)
9. [Future work](#future-work)
10. [Technologies](#technologies)

## Overview

This platform simulates road traffic at signalised junctions. Connected cars send messages to roadside
units over a vehicular ad hoc network (**VANET**). Queue levelling (PVANET) uses these messages to
estimate queues and control the signals. The dashboard shows the SUMO simulation, including Eco Driving
advice.

In the dashboard, start with the guided demonstration (`/demo`) or watch the live map (`/`).

## Problem and objectives

Fixed signal timings can make drivers wait at an empty junction.

- Control signals from the real queues, and test whether queues estimated from car radio messages are
  good enough, also when only some cars have a radio and messages are lost.
- Reduce stops, fuel use and CO₂ with speed advice, and tune parameters automatically.
- Measure every claim over several random seeds with statistical tests.

## Architecture

```text
Browsers (up to 1000 signed-in users): React dashboard
        ↕  HTTPS + WebSocket (Socket.io)
Node.js gateway: sign-in and roles, validation, rate limits, one shared live stream
        ↕  SQL                              ↕  JSON lines (stdin / stdout)
SQLite: users, sessions, runs,          Python simulation: queue levelling,
results, events, audit log              VANET and GLOSA
                                            ↕  TraCI
                                        SUMO: moves every vehicle
```

There is one simulation for everyone: the gateway starts it, reads one message burst per simulated second
and sends it to all viewers. Only administrators and researchers can start or stop a run. Nothing is
simulated in the browser.

## Simulation method

The network is a 2×2 grid: junctions J0–J3, 250 m apart, two lanes per direction, 50 km/h. SUMO moves the
cars with its car-following and lane-changing models, so cars keep safe gaps, stop at red and start one
after another at green. Each simulated second runs in this order:

1. VANET messages
2. Queue levelling
3. Speed advice (GLOSA)
4. Driver commands
5. Live output and metrics
6. SUMO moves every vehicle one second

Trip statistics (waiting time, travel time, throughput, fuel, CO₂) come from SUMO's trip records at the
end of a run.

## Signal control

Queue levelling (PVANET) estimates the queue on each approach from vehicle beacons. It serves the longest
queue until it reaches the length of the next queue. It can then serve both approaches together when the
signal phases allow it.

A waiting-time limit helps prevent an approach from being skipped indefinitely. Yellow and all-red phases
clear the junction before the next green.

Earlier signal controllers are covered in [FUTURE_WORK.md](FUTURE_WORK.md). Their evaluated results remain
available on the dashboard's Results page (`/results`).

## VANET

Live runs use partial VANET (PVANET), with 10% to 90% radio penetration for regular vehicles. Each
connected car sends a beacon with its position, speed and lane. The radio channel is emulated:

```text
P(loss) = base + (max − base) · (d / R)²
```

This holds for distance d ≤ range R = 300 m; beyond R nothing arrives.

Delay is 10 ms plus up to 5 ms jitter. A roadside unit counts the cars slower than 1 m/s within 100 m per
approach:

```text
queue estimate = stopped connected cars ÷ share of cars with a radio
```

The division accounts for cars without a radio.

All roadside units are wired to a traffic management centre (TMC), which keeps a map of road speeds.

## Eco-driving (GLOSA)

Roadside units broadcast when their lights turn green. An eco car that would arrive at red slows down to
arrive just as the light turns green:

```text
advised speed = distance to the stop line ÷ (time until green + 1 s)
```

The advice is then SLOW. Below 18 km/h the advice is STOP, and there is none when the timing is not
predictable.

Fuel and CO₂ are computed with the HBEFA4 emission model.

## Limitations

- Simulation only; the radio network is emulated in Python (range, loss, delay), not a full radio model.
- A small 2×2 grid with two signal phases per junction and no pedestrians.
- Speed advice needs a predictable signal change. The Queue levelling eco preset supports this by
  announcing some changes ahead of time.
- One viewer can drive at a time. Runs with a driver are excluded from the evaluation.
- The signal controllers are rule-based; published look-ahead methods (for example Cai et al., Electronics
  2019) are not implemented.

## Future work

See [FUTURE_WORK.md](FUTURE_WORK.md) for the features reserved for further evaluation.

- Look-ahead signal control that predicts waiting time from approaching vehicles.
- Larger networks from real maps, pedestrians and more signal phases.
- A full radio simulator (OMNeT++/Veins) for the network layer.
- Coordination between neighbouring junctions (green waves) and several work zones.

## Technologies

- **Simulation:** SUMO 1.28 with TraCI, Python 3.12 (NumPy, SciPy, Matplotlib)
- **Gateway:** Node.js (Express, Socket.io, SQLite, Zod, Argon2id, Helmet)
- **Dashboard:** React, Vite, Recharts
- **Tests:** pytest, Vitest, Supertest, Playwright
