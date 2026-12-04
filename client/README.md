# Dashboard (React)

Vite + React 18 + Recharts + socket.io-client + react-router. The shared light palette and responsive layouts are in `src/dashboard.css`; Inter is bundled locally with its license in `public/fonts/`.

## Pages

| Route | Page | What it shows |
|---|---|---|
| `/` | **My drive** (user panel) | Live traffic map of the grid (roads, signal heads, moving cars). Tap a car to follow it. **My car**: speed, next traffic light with a countdown, the eco-driving (GLOSA) advice it receives, fuel and CO₂ used so far. Eco-driving summary (eco cars vs others) and key events. |
| `/live` | Live overview | Junction cards (true vs VANET-estimated queues, signals with R/Y/G letters, phase, ambulance ETA), VANET panel (delivery ratio, latency, messages), navigation panel, 120 s charts (queues, waiting time, throughput), full event log. |
| `/results` | Results | Reads `GET /api/experiments/summary`: tabs Signals, Emergency, Navigation, Eco-driving; charts with 95% CI error bars and tables (mean ± std, % vs baseline, paired p-value). |
| `/admin` | Admin (not in the menu) | Admin token, start/stop the live run (scenario, controller, nav, seed, penetration, loss, relay, eco share), read-only playlist. |

Demo links: `/?follow=eco` or `/?follow=ambulance` open the user panel already following such a car.

Cars that are not eco cars still get **suggested** advice in the panel, computed in the browser with the same rule as the
simulation (`src/lib/glosa.js` mirrors `sim/vanet/glosa.py`; `src/lib/glosa.test.js` checks the same cases). They do not
follow it.

## Run

```bash
cd client
npm install
npm run dev        # http://localhost:5173, proxies /api and /socket.io to the gateway on :4000
npm test           # unit tests (GLOSA rule)
npm run build      # production build in client/dist (served by nginx, or by the gateway itself)
```

Start the gateway first (`cd server && npm run dev:mock` for the fake simulation). `VITE_API_URL` (see `.env.example`)
is only needed when the dashboard and the gateway are on different origins.

## How live data flows

`src/hooks/useLiveSocket.js` (`LiveProvider` + `useLive` / `useLiveSocket`) keeps one Socket.io connection for the whole app.

- Messages go into mutable buffers. React state is committed at most every 500 ms (about 2 renders per second).
- History is capped: 240 states, 200 events.
- `init` replaces the buffers on (re)connect.
- A new run clears the previous run's history.
- A followed car is re-subscribed after a reconnect.

## Accessibility and theming

- Signal states always carry a letter (R/Y/G) or text, and car types differ by size and outline as well as colour.
- The map has a text label, and every car has a tooltip.
- The dashboard uses the prescribed light palette, including when the browser has an older dark-theme preference.
- Layouts collapse to one column on phones.

## Dashboard organization

- `pages/TrafficDashboard.jsx` coordinates the four live KPIs, comparison chart, live map and inspection tools. The existing driving, vehicle-following and route-exploration controls remain available.
- `components/TrafficMetrics.jsx` reads the current live state; stopped runs show unavailable active values.
- `components/TrafficAnalytics.jsx` renders grouped fixed-time/adaptive bars. `lib/trafficAnalytics.js` handles result selection and averaging independently of the UI.
- `pages/TrafficModules.jsx` contains the signal, VANET, emergency, navigation, work-zone and eco-driving pages; `pages/ResearchPages.jsx` contains tuning, run history and events. All URL routes are unchanged.

Traffic Analytics opens on live trends. The chart uses the active run's streamed measurements and offers windows of 30, 60 or 120 simulated seconds. Compare results opens the signals evaluation report. Its calendar filters use the start dates of completed runs among the latest 100 saved runs. Only exact `fixed` and `adaptive` controllers are compared. Saved runs may have different settings, and missing measurements remain blank.

`npm run build` builds the dashboard. `npm --prefix client test` from the repository root runs the client tests. After building, `node tests/e2e/ui-review.mjs` reviews 24 routes at five widths against an isolated gateway/database and verifies the chart filters, run-control link and mobile navigation. Screenshots and its report are written to `results/ui-review/`.
