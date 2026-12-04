// My drive: drive one car in the live traffic. It uses the same one-driver seat as the Drive panel
// on the map. Wide screens get a cockpit (speedometer and advice beside the controls and the trip);
// phones get the same blocks stacked, with large buttons.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Plate } from '../components/DriverProfile.jsx';
import Icon from '../components/Icon.jsx';
import { ENDED_TEXT, adviceText } from '../components/DrivePanel.jsx';
import { useLive } from '../hooks/useLiveSocket.js';
import { usePersistentState } from '../hooks/usePersistentState.js';
import { fmt, isNum, seconds } from '../lib/format.js';
import { roadChoices } from '../lib/roads.js';
import { RATING_LABEL } from '../lib/trips.js';

const STEP_KMH = 5;
const DriverView3D = lazy(() => import('../components/DriverView3D.jsx'));

// The advice as one big line a driver can read at a glance.
/** Translate the current simulation advice into the driver's primary instruction. */
function bigAdvice(s) {
  const a = s?.advice;
  if (a?.advice === 'slow' && isNum(a.speed_kmh)) {
    return { cls: 'slow', icon: 'arrowDown', head: `Drive at ${fmt(a.speed_kmh, 0)} km/h`, sub: isNum(a.green_in) ? `Green in ${seconds(a.green_in)}` : 'to arrive on green' };
  }
  if (a?.advice === 'go') return { cls: 'go', icon: 'check', head: 'Keep going', sub: 'You will make the green' };
  if (a?.advice === 'stop') return { cls: 'stop', icon: 'stopHand', head: 'Prepare to stop', sub: isNum(a.green_in) ? `Green in ${seconds(a.green_in)}` : '' };
  const t = adviceText(a, Boolean(s?.tls));
  return { cls: 'none', icon: 'signal', head: t.head, sub: t.sub };
}

/** Speedometer: a 240° arc filled up to the speed, with a mark at the speed limit. */
function Speedometer({ speed, limit }) {
  const max = Math.max(60, Math.ceil(((limit || 50) * 1.4) / 10) * 10);
  const share = (v) => Math.min(1, Math.max(0, (v ?? 0) / max));
  const angle = (f) => (-210 + 240 * f) * (Math.PI / 180); // from bottom-left round to bottom-right
  const point = (f, r) => [60 + r * Math.cos(angle(f)), 60 + r * Math.sin(angle(f))];
  const [x0, y0] = point(0, 48);
  const [x1, y1] = point(1, 48);
  const arc = `M${x0} ${y0} A48 48 0 1 1 ${x1} ${y1}`;
  const over = isNum(limit) && speed > limit + 1;
  const [lx0, ly0] = point(share(limit), 40);
  const [lx1, ly1] = point(share(limit), 56);
  return (
    <div className={`speedo${over ? ' over' : ''}`}>
      <svg viewBox="0 0 120 104" role="img" aria-label={`${fmt(speed, 0)} km/h, limit ${fmt(limit, 0)}`}>
        <path d={arc} className="speedo-track" pathLength="100" />
        <path d={arc} className="speedo-value" pathLength="100" style={{ strokeDashoffset: 100 - share(speed) * 100 }} />
        {isNum(limit) && <line x1={lx0} y1={ly0} x2={lx1} y2={ly1} className="speedo-limit" />}
      </svg>
      <div className="speedo-read">
        <span className="speed num">{fmt(speed, 0)}</span>
        <span className="muted">km/h</span>
      </div>
      <span className="speedo-sign num" title="Speed limit">{fmt(limit, 0)}</span>
    </div>
  );
}

/** A ring filled up to a percentage (eco score at the end of a drive). */
function ScoreRing({ pct, label }) {
  return (
    <div className="score-ring" style={{ '--pct': isNum(pct) ? Math.max(0, Math.min(100, pct)) : 0 }}>
      <div><strong className="num">{isNum(pct) ? `${fmt(pct, 0)}` : '–'}</strong><span className="small muted">{label}</span></div>
    </div>
  );
}

/** Pair a driving measurement with its label and identifying icon. */
function Stat({ icon, k, v }) {
  return (
    <div className="drive-stat">
      <span className="drive-stat-icon" aria-hidden="true"><Icon name={icon} size={16} /></span>
      <div><div className="k">{k}</div><div className="v num">{v}</div></div>
    </div>
  );
}

/** Explain why a driving action is unavailable and offer its supported next step. */
function EmptyState({ icon, title, text, children }) {
  return (
    <div className="card empty-state">
      <span className="empty-icon" aria-hidden="true"><Icon name={icon} size={26} /></span>
      <h2>{title}</h2>
      <p className="muted">{text}</p>
      {children}
    </div>
  );
}

/** Manage the viewer's driver-seat interaction and display the simulation's driving advice. */
export default function MyDrive() {
  const { network, vehicles, latest, driverSeat: seat, myDrive, startDrive, driveCommand, endDrive, clearDrive } = useLive();
  const [showRoadView, setShowRoadView] = useState(false);
  const choices = useMemo(() => roadChoices(network), [network]);
  const [from, setFrom] = usePersistentState('drive-from', '');
  const [to, setTo] = usePersistentState('drive-to', '');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const screen = useRef(null);
  const tripLength = useRef(null); // the distance left when the car entered the road, for the progress bar
  const [car, setCar] = useState(null); // the car registered in your name; the simulation names it after you
  useEffect(() => { api.profile().then((p) => setCar(p.car)).catch(() => {}); }, []);
  const driving = Boolean(myDrive?.active);
  const s = driving ? myDrive.last : null;

  useEffect(() => {
    if (!choices.starts.length) return;
    if (!choices.starts.some((x) => x.id === from)) setFrom(choices.starts[0].id);
    if (!choices.ends.some((x) => x.id === to)) {
      const start = choices.byId[choices.starts[0].id];
      setTo((choices.ends.find((x) => choices.byId[x.id].to !== start?.from) ?? choices.ends[0])?.id ?? '');
    }
  }, [choices]); // only when the road map changes

  // Keep the phone screen on while driving, where the browser allows it
  useEffect(() => {
    if (!driving || !navigator.wakeLock) return undefined;
    let lock = null;
    navigator.wakeLock.request('screen').then((l) => { lock = l; }).catch(() => {});
    return () => { lock?.release().catch(() => {}); };
  }, [driving]);

  if (!driving) tripLength.current = null;
  else if (isNum(s?.dist_left_m) && (tripLength.current === null || s.dist_left_m > tripLength.current)) tripLength.current = s.dist_left_m;

  async function send(action, kmh) {
    const res = await driveCommand(action, kmh);
    setMsg(res?.ok ? null : res?.error || 'Command failed');
  }

  const limit = Math.round(s?.limit_kmh ?? 50);
  const current = s?.mode === 'ease' && isNum(s?.target_kmh) ? s.target_kmh : s?.speed_kmh ?? 0;
  const atSpeed = (kmh) => {
    const v = Math.round(kmh);
    if (v < 5) send('stop');
    else if (v >= limit) send('go');
    else send('ease', v);
  };

  async function take() {
    setBusy(true);
    setMsg(null);
    const res = await startDrive(from, to);
    setBusy(false);
    if (!res?.ok) setMsg(res?.error || 'Could not take a car');
  }

  function fullScreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else screen.current?.requestFullscreen?.().catch(() => {});
  }

  let state = 'unavailable';
  let body;
  if (driving) {
    state = 'driving';
    const waiting = !s || s.status === 'waiting';
    const adv = bigAdvice(s);
    const done = tripLength.current && isNum(s?.dist_left_m) ? 1 - s.dist_left_m / tripLength.current : 0;
    body = (
      <div className="cockpit">
        <section className="card cockpit-main" aria-label="Speed and advice">
          {s?.amb && <div className="drive-alert" role="alert"><Icon name="ambulance" /> {s.amb.text}</div>}
          {waiting ? (
            <div className="entering" role="status"><span className="spinner" aria-hidden="true" />Your car is entering the road…</div>
          ) : (
            <>
              <Speedometer speed={s.speed_kmh} limit={s.limit_kmh} />
              <div key={adv.head} className={`drive-advice ${adv.cls}`} role="status" aria-live="polite">
                <span className="advice-icon" aria-hidden="true"><Icon name={adv.icon} size={22} /></span>
                <div>
                  <span className="headline">{adv.head}</span>
                  {adv.sub && <span className="small">{adv.sub}</span>}
                  {s.tls && <span className="small muted">Next light {s.tls}{isNum(s.dist) ? ` in ${fmt(s.dist, 0)} m` : ''}</span>}
                </div>
              </div>
            </>
          )}
        </section>

        <div className="cockpit-side">
          <section className="card stack drive-controls" aria-labelledby="ctl-h">
            <div className="card-head"><h2 id="ctl-h">Driving controls</h2>
              <span className="chip">{s?.mode === 'stop' ? 'Stopping' : s?.mode === 'ease' && isNum(s?.target_kmh) ? `Holding ${fmt(s.target_kmh, 0)} km/h` : 'Normal driving'}</span>
            </div>
            <div className="drive-pad" role="group" aria-label="Driving controls">
              {!waiting && s.advice?.advice === 'slow' && isNum(s.advice.speed_kmh) && (
                <button type="button" className="btn primary wide" onClick={() => atSpeed(s.advice.speed_kmh)}>Use the advised speed</button>
              )}
              <button type="button" className="btn" onClick={() => atSpeed(Math.max(current, s?.speed_kmh ?? 0) + STEP_KMH)}>
                <Icon name="arrowUp" /> Faster <span className="small muted">+{STEP_KMH} km/h</span>
              </button>
              <button type="button" className="btn" onClick={() => atSpeed(Math.min(current, s?.speed_kmh ?? current) - STEP_KMH)}>
                <Icon name="arrowDown" /> Slower <span className="small muted">−{STEP_KMH} km/h</span>
              </button>
              <button type="button" className={`btn${s?.mode === 'go' ? ' primary' : ''}`} onClick={() => send('go')}>Normal</button>
              <button type="button" className={`btn${s?.mode === 'stop' ? ' danger' : ''}`} onClick={() => send('stop')}>Stop</button>
            </div>
          </section>

          <section className="card stack drive-trip" aria-labelledby="trip-h">
            <div className="card-head"><h2 id="trip-h">This trip</h2>
              {!waiting && <span className="small muted num">{fmt(Math.max(0, done) * 100, 0)} % done</span>}
            </div>
            <div className="progress" role="progressbar" aria-label="Trip progress" aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={Math.round(Math.max(0, done) * 100)}>
              <span style={{ width: `${Math.max(0, Math.min(1, done)) * 100}%` }} />
            </div>
            <div className="drive-stats">
              <Stat icon="pin" k="To go" v={waiting ? '–' : `${fmt(s.dist_left_m / 1000, 2)} km`} />
              <Stat icon="clock" k="Time" v={waiting ? '–' : seconds(s.elapsed_s)} />
              <Stat icon="stopHand" k="Stops" v={waiting ? '–' : s.stops} />
              <Stat icon="leaf" k="CO₂" v={waiting ? '–' : `${fmt(s.co2_g, 0)} g`} />
            </div>
            <button type="button" className="btn btn-quiet-danger" onClick={() => endDrive()}>Hand the car back</button>
          </section>
        </div>
      </div>
    );
  } else if (myDrive) {
    state = 'ended';
    const r = myDrive.report;
    body = (
      <section className="card drive-summary" aria-labelledby="sum-h">
        {r && <ScoreRing pct={r.eco_pct} label={RATING_LABEL[r.eco_rating] ?? 'eco score'} />}
        <div className="stack">
          <h2 id="sum-h">Drive finished</h2>
          <p className="muted" style={{ margin: 0 }} role="status">{ENDED_TEXT[myDrive.ended?.reason] ?? 'Your drive ended.'}</p>
          {r && (
            <div className="drive-stats">
              <Stat icon="route" k="Distance" v={`${fmt(r.distance_m / 1000, 2)} km`} />
              <Stat icon="clock" k="Time" v={seconds(r.travel_s)} />
              <Stat icon="stopHand" k="Stops" v={r.stops} />
              <Stat icon="leaf" k="Eco score" v={isNum(r.eco_pct) ? `${fmt(r.eco_pct, 0)} %` : '–'} />
            </div>
          )}
          <div className="row">
            <button type="button" className="btn primary" onClick={clearDrive}>Drive again</button>
            <Link className="btn" to="/trips">My trips</Link>
          </div>
        </div>
      </section>
    );
  } else if (!seat || !network) {
    body = (
      <EmptyState icon="play" title="No live run at the moment" text="You can drive while a simulation is running. This page updates by itself when one starts.">
        <Link className="btn" to="/">Open Live traffic</Link>
      </EmptyState>
    );
  } else if (!seat.enabled) {
    body = <EmptyState icon="shield" title="Driving is switched off" text="An administrator has turned driver mode off. Try again later." />;
  } else if (seat.busy || !seat.available) {
    body = (
      <EmptyState icon="car" title={seat.busy ? 'Someone else is driving' : 'Waiting for the next run'}
        text={seat.busy ? 'One person drives at a time. The seat frees up when their drive ends.' : 'A car can be taken once the next run is on the road.'} />
    );
  } else {
    state = 'ready';
    body = (
      <div className="drive-plan">
        <section className="card stack drive-route" aria-labelledby="plan-h">
          <div className="card-head"><h2 id="plan-h">Plan your trip</h2></div>
          <p className="small muted drive-intro">Choose where to enter and leave the simulation.</p>
          {car && (
            <div className="my-car" style={{ '--car': car.colour }}>
              <span className="car-swatch" aria-hidden="true" />
              <div><div className="small muted">Your car</div><strong>{car.model}</strong> <span className="small muted">· drives as <strong className="mono">{car.vid}</strong></span></div>
              <Plate car={car} />
            </div>
          )}
          <div className="route-steps">
            <label className="field route-step"><span className="route-dot start" aria-hidden="true" />Start
              <select value={from} onChange={(e) => setFrom(e.target.value)}>
                {choices.starts.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </label>
            <label className="field route-step"><span className="route-dot end" aria-hidden="true" />Destination
              <select value={to} onChange={(e) => setTo(e.target.value)}>
                {choices.ends.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </label>
          </div>
          <button type="button" className="btn primary btn-lg" disabled={busy || !from || !to} onClick={take}>
            {busy ? <span className="spinner light" aria-hidden="true" /> : <Icon name="play" />} Start driving
          </button>
        </section>
        <section className="card stack drive-guide" aria-labelledby="how-h">
          <div className="card-head"><h2 id="how-h">While you drive</h2></div>
          <ul className="feature-list">
            <li><Icon name="signal" aria-hidden="true" /><div><strong>Signal advice</strong>
              <p className="muted small">See when to keep going, slow down or prepare to stop.</p></div></li>
            <li><Icon name="ambulance" aria-hidden="true" /><div><strong>Ambulance warnings</strong>
              <p className="muted small">Get an alert when an ambulance is approaching.</p></div></li>
            <li><Icon name="leaf" aria-hidden="true" /><div><strong>Trip results</strong>
              <p className="muted small">Review your eco score and driving history after the trip.</p></div></li>
          </ul>
        </section>
      </div>
    );
  }

  const STATE = { ready: ['Ready', 'good-chip'], driving: ['Driving', 'live-chip'], ended: ['Finished', ''], unavailable: ['Not available', 'muted'] };
  return (
    <div className={`drive-screen ${state}`} ref={screen}>
      <div className="drive-head">
        <div>
          <h2 className="drive-title">{driving ? 'Driving dashboard' : state === 'ended' ? 'Trip summary' : 'Drive in the simulation'}</h2>
          <p className="muted small drive-intro">{driving && myDrive.vid ? `Vehicle ${myDrive.vid}` : 'One shared driver seat with live signal advice.'}</p>
        </div>
        <span className={`chip ${STATE[state][1]}`}>{state === 'driving' && <span className="pulse-dot" aria-hidden="true" />}{STATE[state][0]}</span>
        {driving && <button type="button" className="btn" aria-expanded={showRoadView} aria-controls={showRoadView ? 'drive-road-view' : undefined}
          onClick={() => setShowRoadView(shown => !shown)}>{showRoadView ? 'Hide 3D road view' : 'Show 3D road view'}</button>}
        {!driving && <Link className="btn drive-history" to="/trips"><Icon name="list" size={16} aria-hidden="true" /> My trips</Link>}
        {driving && document.fullscreenEnabled && (
          <button type="button" className="icon-btn" onClick={fullScreen} aria-label="Full screen" title="Full screen">
            <Icon name="expand" size={16} /><span className="hide-sm">Full screen</span>
          </button>
        )}
      </div>
      {body}
      {driving && showRoadView && <section id="drive-road-view" className="card" aria-labelledby="drive-road-heading">
        <div className="card-head"><h2 id="drive-road-heading">3D road view</h2></div>
        <Suspense fallback={<p role="status">Loading the road view…</p>}>
          <DriverView3D network={network} vehicles={vehicles} tlsState={latest?.tls} incidents={latest?.incidents} egoId={myDrive.vid} drive={s} />
        </Suspense>
      </section>}
      {msg && <div className="notice error" role="alert">{msg}</div>}
    </div>
  );
}
