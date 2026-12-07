import { scenarioName } from '../lib/labels.js';
import { ACTIVE_CONTROLLER } from '../lib/runForm.js';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import NowPlaying from '../components/NowPlaying.jsx';
import TrafficMap from '../components/TrafficMap.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { useLive } from '../hooks/useLiveSocket.js';

const STEP_KEY = 'itsc-demo-queue-step';

// Use the same controller for each demonstration. Individual steps vary traffic, sensing or advice.
const gridRun = { controller: ACTIVE_CONTROLLER, network: 'grid2x2', nav: 'none', seed: 1 };

export const STEPS = [
  { title: 'Project overview', page: ['/docs', 'Open the documentation'],
    text: 'Partial VANET (PVANET) uses messages from connected vehicles to estimate traffic queues. SUMO simulates the traffic, and the dashboard shows it live.',
    watch: ['The documentation covers the system architecture, queue levelling and the radio model.'] },
  { title: 'The road network', page: ['/', 'Open the live map'],
    text: 'The grid has four signalised junctions. Each junction has a roadside unit that listens for messages from connected cars.',
    watch: ['Open Layers on the map to see each roadside unit?s radio range.', 'Select a junction to see its signals and queues.'] },
  { title: 'Normal traffic', entry: { ...gridRun, scenario: 'normal', penetration: 0.5 }, page: ['/signals', 'Open Signals'],
    text: 'Queue levelling serves the longest observed queue first.',
    watch: ['Watch how a green phase changes as the queue clears.'] },
  { title: 'Congested traffic', entry: { ...gridRun, scenario: 'congested', penetration: 0.7 },
    text: 'Use the same controller with heavier traffic and 70% of eligible vehicles configured to connect.',
    watch: ['Compare junction queues and waiting time with the normal run.'] },
  { title: 'VANET monitoring', entry: { ...gridRun, scenario: 'normal', penetration: 0.5, loss: 0.1 }, page: ['/vanet', 'Open VANET'],
    text: 'Half the cars are connected, and the simulated base chance of losing a wireless message is 10%.',
    watch: ['Check message delivery, loss and delay.', 'Compare roadside queue estimates with the measured queues.'] },
  { title: 'Eco Driving', entry: { ...gridRun, scenario: 'normal', penetration: 0.7, eco_fraction: 0.6, eco_commit: 8 }, page: ['/eco', 'Open Eco Driving'],
    text: 'Selected cars receive speed advice when the next signal change can be predicted.',
    watch: ['Check which vehicles are receiving advice and compare their stops and fuel-use estimates.'] },
  { title: 'Research results', page: ['/results', 'Open Results'],
    text: 'Recorded experiments compare the signal controls and other evaluated configurations.',
    watch: ['Open the tables for measured results. Results can be downloaded as CSV.'] },
];

/** Guide the viewer through the existing scenarios while keeping playback controls connected to the live run. */
export default function Demo() {
  const live = useLive();
  const { canControl } = useAuth();
  const [step, setStepState] = useState(() => {
    try {
      return Math.min(STEPS.length - 1, Math.max(0, Number(localStorage.getItem(STEP_KEY)) || 0));
    } catch {
      return 0;
    }
  });
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const setStep = (n) => {
    setMsg(null);
    setStepState(n);
    try {
      localStorage.setItem(STEP_KEY, String(n));
    } catch {
      /* per-viewer convenience only */
    }
  };
  const s = STEPS[step];
  const np = live.nowPlaying;
  const cur = np?.current?.entry;
  const playing = Boolean(s.entry && np?.running && cur
    && Object.entries(s.entry).every(([k, v]) => cur[k] === v));

  async function start() {
    setBusy(true);
    setMsg(null);
    try {
      await api.start({ ...s.entry, label: `Demo ${step + 1}: ${s.title}` });
      setMsg({ text: 'Started the scenario on the shared simulation.' });
    } catch (err) {
      setMsg({ error: true, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  // Pause to explain a moment, then resume (the paused state is what the simulation confirmed)
  const paused = Boolean(np?.playback?.paused);
  async function togglePause() {
    setBusy(true);
    setMsg(null);
    try {
      await (paused ? api.resume() : api.pause());
    } catch (err) {
      setMsg({ error: true, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <NowPlaying nowPlaying={np} latest={live.latest} viewers={live.viewers} status={live.status} />
      <div className="demo-layout">
        <nav className="card demo-steps" aria-label="Demonstration steps">
          <ol>
            {STEPS.map((x, i) => (
              <li key={x.title}>
                <button type="button" className={`demo-step${i === step ? ' active' : ''}`} aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}>
                  <span className="demo-n">{i + 1}</span>{x.title}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <div className="stack">
          <section className="card stack" aria-labelledby="demo-h">
            <div className="card-head"><h2 id="demo-h">Step {step + 1} of {STEPS.length}: {s.title}</h2>
              {s.entry && <span className={`chip${playing ? '' : ' muted'}`}>{playing ? 'this scenario is playing' : 'scenario not playing'}</span>}</div>
            <p style={{ margin: 0 }}>{s.text}</p>
            <div>
              <h3>What to look for</h3>
              <ul className="demo-watch">{s.watch.map((w) => <li key={w}>{w}</li>)}</ul>
            </div>
            <div className="row">
              {s.entry && canControl && (
                <button type="button" className="btn primary" disabled={busy || np?.lifecycle === 'STARTING' || np?.lifecycle === 'STOPPING'} onClick={start}>
                  {playing ? 'Restart this scenario' : 'Start this scenario'}
                </button>
              )}
              {s.entry && canControl && playing && np?.lifecycle === 'RUNNING' && (
                <button type="button" className="btn" aria-pressed={paused} disabled={busy} onClick={togglePause}>
                  {paused ? 'Resume' : 'Pause to explain'}
                </button>
              )}
              {s.page && <Link className="btn" to={s.page[0]}>{s.page[1]}</Link>}
              <span style={{ marginLeft: 'auto' }} className="row">
                <button type="button" className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}>Previous</button>
                <button type="button" className="btn" disabled={step === STEPS.length - 1} onClick={() => setStep(step + 1)}>Next</button>
              </span>
            </div>
            {s.entry && !canControl && (
              <p className="small muted" style={{ margin: 0 }}>
                Starting a scenario needs a researcher or administrator account. You can still follow the run that is playing
                {playing ? '.' : '; this step’s scenario also comes up in the playlist.'}
              </p>
            )}
            {s.entry && (
              <p className="small muted" style={{ margin: 0 }}>
                {scenarioName(s.entry.scenario)} · Queue levelling (PVANET)
                {s.entry.penetration != null ? ` · ${Math.round(s.entry.penetration * 100)} % of cars connected` : ''}
                {s.entry.loss ? ` · base loss ${Math.round(s.entry.loss * 100)} %` : ''} · seed {s.entry.seed}.
                Starting it replaces the run everyone is watching.
              </p>
            )}
            {msg && <div className={`notice${msg.error ? ' error' : ''}`} role="status">{msg.text}</div>}
          </section>
          {s.entry && (
            <section className="card map-card" aria-label="Live map">
              <TrafficMap network={live.network} vehicles={live.vehicles} tlsState={live.latest?.tls}
                edgeSpeeds={live.latest?.edge_speeds}
                followId={live.followId} onSelect={live.follow}
                stale={!np?.running ? 'The simulation is not running' : !playing ? 'Another scenario is playing: start this step’s scenario to see it'
                  : paused ? `Paused at simulated second ${live.latest?.t ?? '–'}` : null} />
            </section>
          )}
        </div>
      </div>
    </>
  );
}
