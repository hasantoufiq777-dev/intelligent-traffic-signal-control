# Design patterns

This folder holds the reusable implementation of each design pattern the system uses. The concrete
participants (signal controllers, route planners, state providers, the gateway's live channel) stay in
their domain modules and are wired through these classes. Full rationale: [docs/architecture/DESIGN_PATTERNS.md](../docs/architecture/DESIGN_PATTERNS.md).

| Pattern | File here | Used by |
|---|---|---|
| **Factory** | [factory.py](factory.py): `Registry` (name → builder) | `sim/controllers/factory.py` (`CONTROLLERS`, `create_controller`), `sim/navigation/planners.py` (`PLANNERS`, `make_planner`); also `VehicleTypeFactory` in `sim/vehicles.py` |
| **Strategy** | [strategy.py](strategy.py): the two strategy families and their interfaces | Signal control: `BaseController` ← `FixedTime`, `Adaptive`, `Leveling`, `Dynamic`, `Preemption` (`sim/controllers/`). Route planning: `RoutePlanner` ← `AStarPlanner`, `AcoPlanner` (`sim/navigation/planners.py`) |
| **Adapter** | [adapter.py](adapter.py): `StateProvider` target and its adapters | `OracleStateProvider` (SUMO/TraCI, `sim/sensing.py`), `VanetStateProvider` (radio estimates, `sim/vanet/sensing_vanet.py`); `SimProcess` (Python process → Node events, `server/src/simProcess.js`) |
| **State** | [state.py](state.py), [js/stateMachine.js](js/stateMachine.js): `StateMachine` with an explicit transition table | Gateway simulation lifecycle `STOPPED → STARTING → RUNNING → STOPPING …` (`LIFECYCLE` in `server/src/liveChannel.js`); preemption, signal changeover, driver seat and work-zone state machines in `sim/` |
| **Observer** | [observer.py](observer.py), [js/eventBus.js](js/eventBus.js): `EventBus` (push), `EventQueue` (pull) | `LiveChannel.bus` publishes `lifecycle`, `run_started`, `run_ended`, `state`, `event`, `frame`; the Prometheus collector `server/src/metrics.js` subscribes. Socket.io rooms broadcast to viewers. Simulation components queue events that the runner drains with `pop_events()` |
| **Singleton** | [singleton.py](singleton.py): `@lazy_singleton` | Fuel/CO₂ curves `sim/eco_speed.py` `curves()`. Stateful objects (configuration, live channel) are one-per-gateway by construction in `createGateway()` instead, so tests can run several gateways |

`js/` is an ES-module package (`js/package.json`) imported by the gateway; the Docker image copies the
whole folder. Tests: [tests/unit/python/test_design_patterns.py](../tests/unit/python/test_design_patterns.py),
[tests/unit/js/designPatterns.test.js](../tests/unit/js/designPatterns.test.js).
