// My drive: a simple, large driving screen for phones. It uses the same one-driver seat as the
// Drive panel on the map: big speed, the roadside unit's advice, ambulance warnings, five buttons.
import Icon from '../components/Icon.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ENDED_TEXT, adviceText } from '../components/DrivePanel.jsx';
import { useLive } from '../hooks/useLiveSocket.js';
import { usePersistentState } from '../hooks/usePersistentState.js';
import { fmt, isNum, seconds } from '../lib/format.js';
import { roadChoices } from '../lib/roads.js';
import { RATING_LABEL } from '../lib/trips.js';

const STEP_KMH = 5;

// The advice as one big line a driver can read at a glance.
function bigAdvice(s) {
  const a = s?.advice;
  if (a?.advice === 'slow' && isNum(a.speed_kmh)) {
    return { cls: 'slow', head: `Drive at ${fmt(a.speed_kmh, 0)} km/h`, sub: isNum(a.green_in) ? `Green in ${seconds(a.green_in)}` : 'to arrive on green' };
  }
  if (a?.advice === 'go') return { cls: 'go', head: 'Keep going', sub: 'You will make the green' };
  if (a?.advice === 'stop') return { cls: 'stop', head: 'Prepare to stop', sub: isNum(a.green_in) ? `Green in ${seconds(a.green_in)}` : '' };
  const t = adviceText(a, Boolean(s?.tls));
  return { cls: '', head: t.head, sub: t.sub };
}

export default function MyDrive() {
  const { network, driverSeat: seat, myDrive, startDrive, driveCommand, endDrive, clearDrive } = useLive();
  const choices = useMemo(() => roadChoices(network), [network]);
  const [from, setFrom] = usePersistentState('drive-from', '');
  const [to, setTo] = usePersistentState('drive-to', '');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const screen = useRef(null);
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

  let body;
  if (driving) {
    const waiting = !s || s.status === 'waiting';
    const adv = bigAdvice(s);
    body = (
      <>
        {s?.amb && <div className="drive-alert" role="alert"><Icon name="ambulance" /> {s.amb.text}</div>}
        {waiting ? (
          <div className="card" role="status">Your car is entering the road…</div>
        ) : (
          <>
            <div className="card drive-big">
              <div className="speed num">{fmt(s.speed_kmh, 0)}</div>
              <div className="muted">km/h · limit {fmt(s.limit_kmh, 0)}</div>
            </div>
            <div className={`drive-advice ${adv.cls}`} role="status" aria-live="polite">
              <span className="headline">{adv.head}</span>
              {adv.sub && <span className="small">{adv.sub}</span>}
              {s.tls && <span className="small muted" style={{ display: 'block' }}>{s.tls}{isNum(s.dist) ? ` in ${fmt(s.dist, 0)} m` : ''}</span>}
            </div>
          </>
        )}
        <div className="drive-pad" role="group" aria-label="Driving controls">
          {!waiting && s.advice?.advice === 'slow' && isNum(s.advice.speed_kmh) && (
            <button type="button" className="btn primary wide" onClick={() => atSpeed(s.advice.speed_kmh)}>Use the advised speed</button>
          )}
          <button type="button" className="btn" onClick={() => atSpeed(Math.max(current, s?.speed_kmh ?? 0) + STEP_KMH)}>Faster</button>
          <button type="button" className="btn" onClick={() => atSpeed(Math.min(current, s?.speed_kmh ?? current) - STEP_KMH)}>Slower</button>
          <button type="button" className={`btn${s?.mode === 'go' ? ' primary' : ''}`} onClick={() => send('go')}>Normal</button>
          <button type="button" className={`btn${s?.mode === 'stop' ? ' danger' : ''}`} onClick={() => send('stop')}>Stop</button>
        </div>
        {!waiting && (
          <p className="small muted" style={{ margin: 0, textAlign: 'center' }}>
            {fmt(s.dist_left_m / 1000, 2)} km to go · {seconds(s.elapsed_s)} · {s.stops} stops · {fmt(s.co2_g, 0)} g CO₂
          </p>
        )}
        <button type="button" className="btn" onClick={() => endDrive()}>Hand the car back</button>
      </>
    );
  } else if (myDrive) {
    const r = myDrive.report;
    body = (
      <div className="card stack">
        <div className="notice" role="status">{ENDED_TEXT[myDrive.ended?.reason] ?? 'Your drive ended.'}</div>
        {r && (
          <div className="kv">
            <div><div className="k">Eco score</div><div className="v num">{isNum(r.eco_pct) ? `${fmt(r.eco_pct, 0)} % ${RATING_LABEL[r.eco_rating] ?? ''}` : '–'}</div></div>
            <div><div className="k">Distance</div><div className="v num">{fmt(r.distance_m / 1000, 2)} km</div></div>
            <div><div className="k">Time</div><div className="v num">{seconds(r.travel_s)}</div></div>
            <div><div className="k">Stops</div><div className="v num">{r.stops}</div></div>
          </div>
        )}
        <div className="row">
          <button type="button" className="btn primary" onClick={clearDrive}>Drive again</button>
          <Link className="btn" to="/trips">My trips</Link>
        </div>
      </div>
    );
  } else if (!seat || !network) {
    body = <div className="card muted">Driving is possible while a live run is on.</div>;
  } else if (!seat.enabled) {
    body = <div className="card muted">Driving is switched off by the admin.</div>;
  } else if (seat.busy || !seat.available) {
    body = <div className="card muted">{seat.busy ? 'Someone else is driving. One person drives at a time; try again soon.' : 'Wait for the next run.'}</div>;
  } else {
    body = (
      <div className="card stack">
        <label className="field">Start
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            {choices.starts.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </label>
        <label className="field">Destination
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            {choices.ends.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </label>
        <button type="button" className="btn primary" disabled={busy || !from || !to} onClick={take}>Start driving</button>
        <p className="small muted" style={{ margin: 0 }}>
          You drive one car in the live traffic. The roadside units tell you the speed that reaches the next light on green.
        </p>
      </div>
    );
  }

  return (
    <div className="drive-screen" ref={screen}>
      {document.fullscreenEnabled && (
        <button type="button" className="btn" style={{ alignSelf: 'flex-end' }} onClick={fullScreen}>Full screen</button>
      )}
      {body}
      {msg && <div className="notice error" role="alert">{msg}</div>}
    </div>
  );
}
