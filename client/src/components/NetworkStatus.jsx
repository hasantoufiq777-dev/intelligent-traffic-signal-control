// Network-wide figures of the live run (from the latest state message) and the lists of active
// incidents and ambulances. A dash means the simulation did not send that value.
import { useEffect, useRef, useState } from 'react';
import { fmt, isNum } from '../lib/format.js';
import CountUp from './CountUp.jsx';
import Icon from './Icon.jsx';

const TREND_POINTS = 60; // about the last minute of simulated time

const KIND_TEXT = { edge_blocked: 'Road closed', lane_blocked: 'Lane blocked' };

/** Network congestion from the share of vehicles standing in a queue at a signal. */
export function congestionLevel(latest) {
  const n = latest?.metrics?.n_vehicles;
  const tls = latest?.tls;
  if (!n || !tls) return null;
  const queued = Object.values(tls).reduce((sum, j) => sum + Object.values(j.queues || {}).reduce((a, b) => a + b, 0), 0);
  const share = queued / n;
  const pct = `${Math.round(share * 100)} % of vehicles queued`;
  if (share >= 0.5) return { text: 'Heavy', cls: 'bad', sub: pct };
  if (share >= 0.25) return { text: 'Moderate', cls: 'warn', sub: pct };
  return { text: 'Light', cls: 'good', sub: pct };
}

/** The recent values of each figure, one per simulated second; a new run (time going back) starts afresh. */
function useTrend(latest, pick) {
  const store = useRef({ t: null, points: [] });
  const t = latest?.t;
  if (isNum(t) && t !== store.current.t) {
    const points = isNum(store.current.t) && t < store.current.t ? [] : store.current.points;
    store.current = { t, points: [...points, pick(latest)].slice(-TREND_POINTS) };
  }
  return store.current.points;
}

/** A small line of the recent values under a tile's figure. */
function Sparkline({ values }) {
  const ys = values.filter(isNum);
  if (ys.length < 5) return <div className="spark" aria-hidden="true" />;
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const span = hi - lo;
  const y = (v) => (span ? 22 - ((v - lo) / span) * 18 : 13); // a steady value is a line through the middle
  const pts = values.map((v, i) => (isNum(v) ? `${(i / (values.length - 1)) * 100},${y(v)}` : null)).filter(Boolean);
  const last = pts[pts.length - 1].split(',');
  return (
    <svg className="spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={`${pts[0].split(',')[0]},24 ${pts.join(' ')} ${last[0]},24`} className="spark-area" />
      <polyline points={pts.join(' ')} className="spark-line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const DELTA_WINDOW = 30; // simulated seconds the change is measured over

/** How much a figure moved over the last DELTA_WINDOW points of its trend, or null. */
function change(values, digits) {
  const ys = (values ?? []).filter(isNum);
  if (ys.length < 6) return null;
  const now = ys[ys.length - 1];
  const then = ys[Math.max(0, ys.length - 1 - DELTA_WINDOW)];
  const d = Number((now - then).toFixed(digits));
  return Number.isFinite(d) ? d : null;
}

function Tile({ k, v, sub, cls, trend, digits = 0, unit = '' }) {
  const d = change(trend, digits);
  return (
    <div className="tile">
      <div className="k">{k}</div>
      <div className={`v num${cls ? ` ${cls}` : ''}`}><CountUp text={v} /></div>
      {d !== null && (
        <div className="delta" title={`Change over the last ${DELTA_WINDOW} s`}>
          {d === 0 ? <span>steady</span> : (
            <>
              <Icon name={d > 0 ? 'arrowUp' : 'arrowDown'} size={12} />
              <span className="num">{fmt(Math.abs(d), digits)}{unit}</span>
              <span className="sr-only">{d > 0 ? 'up' : 'down'}</span>
            </>
          )}
          <span className="muted"> · {DELTA_WINDOW} s</span>
        </div>
      )}
      {sub && <div className="sub">{sub}</div>}
      {trend && <Sparkline values={trend} />}
    </div>
  );
}

const pickTrend = (l) => ({ n: l.metrics?.n_vehicles, speed: l.metrics?.avg_speed_kmh, wait: l.metrics?.avg_wait,
  pdr: isNum(l.comm?.pdr) ? l.comm.pdr * 100 : null, thr: l.metrics?.throughput });

/** Seconds since the last state message, ticking once a second. */
function useAge(t) {
  const at = useRef({ t: null, ms: null });
  const [, tick] = useState(0);
  if (t !== at.current.t) at.current = { t, ms: t == null ? null : Date.now() };
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  return at.current.ms == null ? null : Math.max(0, Math.round((Date.now() - at.current.ms) / 1000));
}

export function StatusStrip({ latest, network, running }) {
  const trend = useTrend(latest, pickTrend);
  const series = (key) => (running ? trend.map((p) => p[key]) : null);
  const age = useAge(running ? latest?.t ?? null : null);
  const stale = running && age !== null && age > 5;
  const m = latest?.metrics;
  const cong = running ? congestionLevel(latest) : null;
  const incidents = latest?.incidents ? new Set([...Object.keys(latest.incidents.actual || {}), ...Object.keys(latest.incidents.known || {})]).size : null;
  const comm = latest?.comm;
  const vanet = network?.vanet?.active;
  const dash = '–';
  return (
    <section className="kpi-panel" aria-labelledby="net-h">
      <div className="kpi-panel-head">
        <h2 id="net-h">Network status</h2>
        <span className={`small ${stale ? 'warn-text' : 'muted'}`} role="status">
          {!running ? 'No live run' : age === null ? 'Waiting for data…' : stale ? `No update for ${age} s` : age <= 1 ? 'Updated just now' : `Updated ${age} s ago`}
          {running && latest?.t != null ? <span className="num"> · simulated {latest.t} s</span> : null}
        </span>
      </div>
      <div className="tiles status-strip" role="group" aria-label="Network status figures">
        <Tile k="Vehicles" v={m?.n_vehicles ?? dash} sub="on the road" trend={series('n')} />
        <Tile k="Avg speed" v={isNum(m?.avg_speed_kmh) ? `${fmt(m.avg_speed_kmh, 0)} km/h` : dash} trend={series('speed')} unit=" km/h" />
        <Tile k="Avg waiting" v={isNum(m?.avg_wait) ? `${fmt(m.avg_wait, 1)} s` : dash} sub="of vehicles on the road" trend={series('wait')} digits={1} unit=" s" />
        <Tile k="Congestion" v={cong?.text ?? dash} cls={cong?.cls} sub={cong?.sub} />
        <Tile k="Incidents" v={incidents ?? dash} cls={incidents ? 'bad' : undefined} sub="closures and blockages" />
        <Tile k="Ambulances" v={latest?.ev ? latest.ev.length : dash} cls={latest?.ev?.length ? 'bad' : undefined} sub="on the road now" />
        <Tile k="VANET delivery" v={vanet && isNum(comm?.pdr) ? `${fmt(comm.pdr * 100, 0)} %` : dash}
          sub={vanet ? `${fmt((comm?.penetration ?? network.vanet.penetration) * 100, 0)} % of cars connected` : 'no VANET in this run'}
          trend={vanet ? series('pdr') : null} unit=" %" />
        <Tile k="Throughput" v={isNum(m?.throughput) ? `${fmt(m.throughput, 0)}/h` : dash} sub="vehicles arrived" trend={series('thr')} unit="/h" />
      </div>
    </section>
  );
}

export function IncidentList({ incidents, zone }) {
  const actual = incidents?.actual || {};
  const known = incidents?.known || {};
  const edges = [...new Set([...Object.keys(actual), ...Object.keys(known)])];
  return (
    <section className="card stack" aria-labelledby="inc-h">
      <div className="card-head">
        <h2 id="inc-h">Incidents and closures</h2>
        <span className={`chip${edges.length ? ' bad' : ''}`}>{edges.length ? `${edges.length} active` : 'none'}</span>
      </div>
      {!incidents && <p className="muted small" style={{ margin: 0 }}>No incident data in this run.</p>}
      {incidents && !edges.length && <p className="muted small" style={{ margin: 0 }}>All roads are open.</p>}
      {edges.length > 0 && (
        <ul className="plain-list">
          {edges.map((e) => {
            const kind = actual[e] || known[e];
            const inZone = zone && /\.(z|cf)$/.test(e);
            const state = inZone && !known[e] ? 'inside the accident zone, handled by the zone signals'
              : actual[e] && known[e] ? 'detected over VANET; traffic is being rerouted'
              : actual[e] ? (incidents.detection ? 'not yet detected by the roadside units' : 'in place')
                : 'reported by the roadside units';
            return <li key={e}><strong>{KIND_TEXT[kind] || kind}</strong> on road {e} <span className="muted">· {state}</span></li>;
          })}
        </ul>
      )}
      {zone?.mode === 'alternating' && <p className="small" style={{ margin: 0 }}>Alternating one-way traffic is active on the shared lane (see Accident zone).</p>}
    </section>
  );
}

export function AmbulanceList({ ev, routes, onFollow }) {
  if (!ev?.length) return null;
  return (
    <section className="card stack" aria-labelledby="amb-h">
      <div className="card-head"><h2 id="amb-h">Ambulances</h2><span className="chip bad">{ev.length} active</span></div>
      <ul className="plain-list">
        {ev.map((e) => {
          const left = routes?.[e.id];
          return (
            <li key={e.id}>
              <strong>{e.id}</strong> → junction {e.tls}: ETA {fmt(e.eta)} s, {fmt(e.dist, 0)} m, {fmt((e.speed ?? 0) * 3.6, 0)} km/h
              {left?.length ? <span className="muted"> · {left.length} road{left.length === 1 ? '' : 's'} left to {left[left.length - 1]}</span> : null}
              {' '}<button type="button" className="link-btn" onClick={() => onFollow(e.id)}>Follow</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
