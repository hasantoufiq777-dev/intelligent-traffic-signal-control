# Tests

| Level | Where | Run (from the project root) |
|---|---|---|
| Unit (Python) | `tests/unit/python/` (design patterns, live pacing), `sim/tests/` (simulation) | `npm run test:py` |
| Unit (JS) | `tests/unit/js/` (smooth-motion playout clock, event bus, state machine), `client/src/**/*.test.js`, `server/test/` | `npm run test:unit`, `npm run test:client`, `npm run test:server` |
| Integration | `tests/integration/js/` (gateway + mock simulation: Prometheus/actuator, map frames → playout clock), `tests/integration/python/` (live JSON-lines protocol and frame beat, mock and real SUMO) | `npm run test:integration` |
| System | `tests/system/system.mjs` (20 checks: API, security, live feed, signal safety, smooth motion, monitoring), `tests/system/smoothness.mjs` (browser: cars never stop-and-go at 1×, 2×, 0.5×) | `npm run test:system:local` (starts its own gateway with real SUMO), or `npm run test:system -- <url> <email> <password>` against a deployment |
| Browser / accessibility / load | `tests/e2e/`, `tests/deploy/`, `server/loadtest/` | see [docs/testing/TEST_PLAN.md](../docs/testing/TEST_PLAN.md) |

`npm test` runs every automatic suite except the system tests. CI (`.github/workflows/ci.yml`) runs
them all, builds the Docker image and runs the system test against the container.
System-test output (reports, gateway log) goes to `tests/system/output/` (not committed).
