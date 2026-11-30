// One driver's profile: the account, the car registered to it (its id in the simulation is the
// username), driving totals and habits, the eco score of each drive, and the trips. Used for
// "My profile" and, for administrators, for every driver.
import { Link } from 'react-router-dom';
import { fmt, isNum, seconds } from '../lib/format.js';
import { drivingHabits, ecoTrend, RATING_LABEL, ratingOf, summariseTrips } from '../lib/trips.js';
import Icon from './Icon.jsx';

const STATUS_TEXT = { driving: 'Driving now', finished: 'Arrived', released: 'Handed back', error: 'Did not start' };
const ROLE_TEXT = { ADMIN: 'Administrator', RESEARCHER: 'Researcher', VIEWER: 'Driver' };

// "User 10" -> "U10", "Demo User" -> "DU": a number stays whole so user1 and user10 differ
export const initials = (name) => String(name ?? '?').trim().split(/\s+/).slice(0, 2)
  .map((w) => (/^\d+$/.test(w) ? w : w[0])).join('').toUpperCase();
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '–');

/** The eco score with its rating word; colour only repeats what the word says. */
export function EcoBadge({ pct }) {
  const r = ratingOf(pct);
  if (!r) return <span className="muted">–</span>;
  return <span className={`eco-badge ${r}`}>{fmt(pct, 0)} % · {RATING_LABEL[r]}</span>;
}

/** A registration plate for the car (its plate number and its id in the simulation). */
export function Plate({ car }) {
  if (!car) return null;
  return (
    <span className="plate" title={`Registration ${car.plate}`}>
      <span className="plate-band" aria-hidden="true">VT</span>
      <span className="plate-text num">{car.plate.replace(/^VT-/, '')}</span>
    </span>
  );
}

function Kpi({ icon, tone, k, v, sub }) {
  return (
    <div className={`kpi tone-${tone}`}>
      <span className="kpi-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>
      <div>
        <div className="k">{k}</div>
        <div className="v num">{v}</div>
        {sub && <div className="sub">{sub}</div>}
      </div>
    </div>
  );
}

export default function DriverProfile({ data, self = false, route = (from, to) => `${from} → ${to}` }) {
  const { user, car, trips, reports, driving_now: drivingNow } = data;
  const s = summariseTrips(trips);
  const h = drivingHabits(trips);
  const trend = ecoTrend(trips, 20);
  return (
    <div className="stack profile">
      <section className="card profile-hero" style={{ '--car': car?.colour ?? 'var(--accent)' }} aria-labelledby="who-h">
        <div className="profile-avatar" aria-hidden="true">{initials(user.name)}</div>
        <div className="profile-who">
          <h2 id="who-h">{user.name}</h2>
          <p className="muted small">
            {user.username ? <strong className="mono">@{user.username}</strong> : null}
            {user.username ? ' · ' : ''}{user.email}
          </p>
          <div className="row" style={{ gap: 6 }}>
            <span className="chip">{ROLE_TEXT[user.role] ?? user.role}</span>
            {user.status !== 'active' && <span className="chip bad">Disabled</span>}
            {drivingNow ? <span className="chip live-chip"><span className="pulse-dot" aria-hidden="true" />Driving now</span> : null}
            <span className="chip muted">Last sign-in {when(user.last_login_at)}</span>
          </div>
        </div>
        {car && (
          <div className="car-card" aria-label="Registered car">
            <div className="car-card-top">
              <span className="car-swatch" aria-hidden="true" />
              <div>
                <div className="small muted">Registered car</div>
                <strong>{car.model}</strong>
              </div>
            </div>
            <Plate car={car} />
            <div className="small muted">In the simulation: <strong className="mono">{car.vid}</strong></div>
          </div>
        )}
      </section>

      <div className="kpi-grid">
        <Kpi icon="route" tone="blue" k="Trips" v={s.trips} sub={`${s.with_report} with a report`} />
        <Kpi icon="pin" tone="violet" k="Distance" v={`${fmt(s.distance_km, 2)} km`} />
        <Kpi icon="clock" tone="cyan" k="Time driving" v={seconds(s.time_s)} />
        <Kpi icon="leaf" tone="green" k="Average eco score" v={isNum(s.eco_pct) ? `${fmt(s.eco_pct, 0)} %` : '–'}
          sub={isNum(s.eco_pct) ? RATING_LABEL[ratingOf(s.eco_pct)] : 'no scored drive yet'} />
        <Kpi icon="stopHand" tone="amber" k="Stops per km" v={isNum(h.stops_per_km) ? fmt(h.stops_per_km, 1) : '–'} sub={`${s.stops} stops in all`} />
        <Kpi icon="gauge" tone="rose" k="CO₂ per km" v={isNum(h.co2_g_per_km) ? `${fmt(h.co2_g_per_km, 0)} g` : '–'}
          sub={isNum(h.fuel_l_per_100km) ? `${fmt(h.fuel_l_per_100km, 1)} L/100 km` : null} />
      </div>

      <div className="profile-grid">
        <section className="card stack" aria-labelledby="trend-h">
          <div className="card-head">
            <h2 id="trend-h">Eco score per drive</h2>
            <span className="small muted">{trend.length ? `last ${trend.length}, oldest first` : ''}</span>
          </div>
          {trend.length ? (
            <div className="eco-columns" role="img" aria-label={`Eco scores, oldest first: ${trend.map((t) => `${Math.round(t.eco_pct)} %`).join(', ')}`}>
              {trend.map((t) => (
                <span key={t.id} className={`eco-col ${ratingOf(t.eco_pct)}`} style={{ '--h': `${Math.max(4, t.eco_pct)}%` }}
                  title={`${fmt(t.eco_pct, 0)} % · ${when(t.at)}`} />
              ))}
            </div>
          ) : <p className="muted small" style={{ margin: 0 }}>A drive gets an eco score after its first 100 m.</p>}
          <div className="legend-row small">
            {['eco', 'good', 'fair', 'wasteful'].map((r) => <span key={r}><i className={`eco-key ${r}`} />{RATING_LABEL[r]}</span>)}
          </div>
        </section>

        <section className="card stack" aria-labelledby="habit-h">
          <h2 id="habit-h">Driving habits</h2>
          <dl className="habits">
            <div><dt>Average speed</dt><dd className="num">{isNum(h.avg_speed_kmh) ? `${fmt(h.avg_speed_kmh, 0)} km/h` : '–'}</dd></div>
            <div><dt>Stops per km</dt><dd className="num">{isNum(h.stops_per_km) ? fmt(h.stops_per_km, 2) : '–'}</dd></div>
            <div><dt>Fuel</dt><dd className="num">{isNum(h.fuel_l_per_100km) ? `${fmt(h.fuel_l_per_100km, 1)} L/100 km` : '–'}</dd></div>
            <div><dt>Best eco score</dt><dd><EcoBadge pct={s.best_eco_pct} /></dd></div>
            <div><dt>Incident reports</dt><dd className="num">{reports.total} sent · {reports.approved} put on the road</dd></div>
          </dl>
          <p className="small muted" style={{ margin: 0 }}>Weighted by distance, over the drives that have a trip report.</p>
        </section>
      </div>

      <section className="card stack" aria-labelledby="trips-h">
        <div className="card-head"><h2 id="trips-h">Drives</h2><span className="chip">{trips.length}</span></div>
        {trips.length ? (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Drives (scrolls sideways on small screens)">
            <table className="data">
              <thead>
                <tr><th>Started</th><th>Car</th><th>Eco score</th><th>Route</th><th>Result</th><th>Distance</th><th>Time</th><th>Avg speed</th><th>Stops</th><th>CO₂</th></tr>
              </thead>
              <tbody>
                {trips.map((t) => {
                  const r = t.report;
                  return (
                    <tr key={t.id}>
                      <td>{when(t.started_at)}</td>
                      <td className="mono">{t.vid ?? '–'}</td>
                      <td><EcoBadge pct={r?.eco_pct} /></td>
                      <td>{route(t.from_edge, t.to_edge)}</td>
                      <td>{STATUS_TEXT[t.status] ?? t.status}</td>
                      <td className="num">{r ? `${fmt(r.distance_m / 1000, 2)} km` : '–'}</td>
                      <td className="num">{r ? seconds(r.travel_s) : '–'}</td>
                      <td className="num">{isNum(r?.avg_speed_kmh) ? `${fmt(r.avg_speed_kmh, 0)} km/h` : '–'}</td>
                      <td className="num">{r?.stops ?? '–'}</td>
                      <td className="num">{r ? `${fmt(r.co2_g, 0)} g` : '–'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="row">
            <p className="muted" style={{ margin: 0 }}>{self ? 'You have not driven yet.' : 'This driver has not driven yet.'}</p>
            {self && <Link className="btn primary" to="/drive">Start driving</Link>}
          </div>
        )}
      </section>
    </div>
  );
}
