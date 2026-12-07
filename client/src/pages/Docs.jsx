// Explain the live partial VANET system and link to the archived experiments.
import { Link } from 'react-router-dom';

const SECTIONS = [
  ['overview', 'Overview'], ['problem', 'Problem and objectives'], ['architecture', 'Architecture'], ['simulation', 'Simulation method'],
  ['signals', 'Signal control'], ['vanet', 'VANET'],
  ['glosa', 'Eco-driving (GLOSA)'],
  ['limits', 'Limitations'], ['future', 'Future work'], ['tech', 'Technologies'],
];

/** Present a documented equation together with its explanatory note. */
function Formula({ children, note }) {
  return <p className="formula"><code>{children}</code>{note && <span className="small muted"> {note}</span>}</p>;
}

/** Group related components in the documentation's architecture diagram. */
function Box({ children, wide }) {
  return <div className={`arch-box${wide ? ' wide' : ''}`}>{children}</div>;
}

/** Explain the simulation modules and link their technical descriptions from the contents navigation. */
export default function Docs() {
  return (
    <div className="docs">
      <nav className="docs-toc card" aria-label="Contents">
        <h2>Contents</h2>
        <ol>{SECTIONS.map(([id, title]) => <li key={id}><a href={`#${id}`}>{title}</a></li>)}</ol>
      </nav>
      <article className="docs-body">
        <section id="overview" className="card">
          <h2>Overview</h2>
          <p>
            This platform simulates road traffic at signalised junctions. Connected cars send messages to roadside units over a
            vehicular ad hoc network (<strong>VANET</strong>). Queue levelling (PVANET) uses these messages to estimate queues and control
            the signals. The dashboard shows the SUMO simulation, including Eco Driving advice.
          </p>
          <p>Start with the <Link to="/demo">guided demonstration</Link>, or watch the <Link to="/">live map</Link>.</p>
        </section>

        <section id="problem" className="card">
          <h2>Problem and objectives</h2>
          <p>
            Fixed signal timings can make drivers wait at an empty junction.
          </p>
          <ul>
            <li>Control signals from the real queues, and test whether queues estimated from car radio messages are good enough, also when only some cars have a radio and messages are lost.</li>
            <li>Reduce stops, fuel use and CO₂ with speed advice, and tune parameters automatically.</li>
            <li>Measure every claim over several random seeds with statistical tests.</li>
          </ul>
        </section>

        <section id="architecture" className="card">
          <h2>Architecture</h2>
          <div className="arch" role="img" aria-label="Architecture: browsers connect over HTTPS and WebSocket to the Node.js gateway, which uses a database and controls one Python simulation that drives SUMO">
            <Box wide>Browsers (up to 1000 signed-in users) — React dashboard</Box>
            <div className="arch-arrow">HTTPS + WebSocket (Socket.io)</div>
            <Box wide>Node.js gateway — sign-in and roles, validation, rate limits, one shared live stream</Box>
            <div className="arch-split">
              <div><div className="arch-arrow">SQL</div><Box>SQLite — users, sessions, runs, results, events, audit log</Box></div>
              <div><div className="arch-arrow">JSON lines (stdin / stdout)</div><Box>Python simulation — queue levelling, VANET and GLOSA</Box>
                <div className="arch-arrow">TraCI</div><Box>SUMO — moves every vehicle</Box></div>
            </div>
          </div>
          <p>
            There is one simulation for everyone: the gateway starts it, reads one message burst per simulated second and sends
            it to all viewers. Only administrators and researchers can start or stop a run. Nothing is simulated in the browser.
          </p>
        </section>

        <section id="simulation" className="card">
          <h2>Simulation method</h2>
          <p>The network is a 2×2 grid: junctions J0–J3, 250 m apart, two lanes per direction, 50 km/h. SUMO moves the cars with its car-following and lane-changing models, so cars keep safe gaps, stop at red and start one after another at green. Each simulated second runs in this order:</p>
          <ol>
            <li>VANET messages</li><li>Queue levelling</li>
            <li>Speed advice (GLOSA)</li><li>Driver commands</li><li>Live output and metrics</li><li>SUMO moves every vehicle one second</li>
          </ol>
          <p>Trip statistics (waiting time, travel time, throughput, fuel, CO₂) come from SUMO’s trip records at the end of a run.</p>
        </section>

        <section id="signals" className="card">
          <h2>Signal control</h2>
          <p>Queue levelling (PVANET) estimates the queue on each approach from vehicle beacons. It serves the longest queue until it reaches the length of the next queue. It can then serve both approaches together when the signal phases allow it.</p>
          <p>A waiting-time limit helps prevent an approach from being skipped indefinitely. Yellow and all-red phases clear the junction before the next green.</p>
          <p>Earlier signal controllers are covered in <Link to="/future-work">Future Work</Link>. Their evaluated results remain available in <Link to="/results">Results</Link>.</p>
        </section>

        <section id="vanet" className="card">
          <h2>VANET</h2>
          <p>Live runs use partial VANET (PVANET), with 10% to 90% radio penetration for regular vehicles. Each connected car sends a beacon with its position, speed and lane. The radio channel is emulated:</p>
          <Formula note="for distance d ≤ range R = 300 m; beyond R nothing arrives">P(loss) = base + (max − base) · (d / R)²</Formula>
          <p>Delay is 10 ms plus up to 5 ms jitter. A roadside unit counts the cars slower than 1 m/s within 100 m per approach:</p>
          <Formula note="so cars without a radio are accounted for">queue estimate = stopped connected cars ÷ share of cars with a radio</Formula>
          <p>All roadside units are wired to a traffic management centre (TMC), which keeps a map of road speeds.</p>
        </section>

        <section id="glosa" className="card">
          <h2>Eco-driving (GLOSA)</h2>
          <p>Roadside units broadcast when their lights turn green. An eco car that would arrive at red slows down to arrive just as the light turns green:</p>
          <Formula note="advice SLOW; below 18 km/h the advice is STOP, and none when the timing is not predictable">advised speed = distance to the stop line ÷ (time until green + 1 s)</Formula>
          <p>Fuel and CO₂ are computed with the HBEFA4 emission model.</p>
        </section>

        <section id="limits" className="card">
          <h2>Limitations</h2>
          <ul>
            <li>Simulation only; the radio network is emulated in Python (range, loss, delay), not a full radio model.</li>
            <li>A small 2×2 grid with two signal phases per junction and no pedestrians.</li>
            <li>Speed advice needs a predictable signal change. The Queue levelling eco preset supports this by announcing some changes ahead of time.</li>
            <li>One viewer can drive at a time. Runs with a driver are excluded from the evaluation.</li>
            <li>The signal controllers are rule-based; published look-ahead methods (for example Cai et al., Electronics 2019) are not implemented.</li>
          </ul>
        </section>

        <section id="future" className="card">
          <h2>Future work</h2>
          <p>See <Link to="/future-work">Future Work</Link> for the features reserved for further evaluation.</p>
          <ul>
            <li>Look-ahead signal control that predicts waiting time from approaching vehicles.</li>
            <li>Larger networks from real maps, pedestrians and more signal phases.</li>
            <li>A full radio simulator (OMNeT++/Veins) for the network layer.</li>
            <li>Coordination between neighbouring junctions (green waves) and several work zones.</li>
          </ul>
        </section>

        <section id="tech" className="card">
          <h2>Technologies</h2>
          <p>SUMO 1.28 with TraCI · Python 3.12 (NumPy, SciPy, Matplotlib) · Node.js (Express, Socket.io, SQLite, Zod, bcrypt, Helmet) · React, Vite, Recharts · pytest, Vitest, Supertest, Playwright.</p>
        </section>
      </article>
    </div>
  );
}
