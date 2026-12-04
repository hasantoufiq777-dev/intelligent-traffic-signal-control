// My trips: the user's own drives with fuel, CO2 and an eco score against SUMO's HBEFA4 model
// (100 % = as frugal as steady driving at the same average speed). Administrators can see everyone's.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../hooks/useAuth.js';
import { useLive } from '../hooks/useLiveSocket.js';
import { fmt, isNum, seconds } from '../lib/format.js';
import { ecoTrend, RATING_LABEL, summariseTrips } from '../lib/trips.js';

const STATUS_TEXT = { driving: 'Driving now', finished: 'Arrived', released: 'Handed back', error: 'Did not start' };

const Tile = ({ k, v }) => <div className="card"><div className="small muted">{k}</div><div className="v num" style={{ fontSize: '1.5rem' }}>{v}</div></div>;

/** Show the signed-in driver's saved trips and their reported outcomes. */
export default function MyTrips() {
  const { isAdmin } = useAuth();
  const { myDrive, network } = useLive();
  // "from → to" names of the roads of the running network; other roads keep their id
  const road = (id) => {
    const e = network?.edges?.find((x) => x.id === id);
    return e ? `${e.from} → ${e.to}` : id;
  };
  const [all, setAll] = useState(false);
  const [trips, setTrips] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.myTrips(all).then((d) => { setTrips(d.trips); setError(null); }).catch((e) => setError(e.message));
  }, [all, myDrive?.active]); // reload when a drive of mine starts or ends

  const s = summariseTrips(trips);
  const trend = ecoTrend(trips);
  return (
    <div className="stack">
      {isAdmin && (
        <label className="row small" style={{ alignSelf: 'flex-end' }}>
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show all users’ trips
        </label>
      )}
      {error && <div className="notice error" role="alert">{error}</div>}
      {trips && !trips.length && (
        <div className="card stack">
          <p className="muted" style={{ margin: 0 }}>No trips yet. Drive a car in the live traffic to see your eco score here.</p>
          <div className="row"><Link className="btn primary" to="/drive">Start driving</Link></div>
        </div>
      )}
      {trips?.length > 0 && (
        <>
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
            <Tile k="Average eco score" v={isNum(s.eco_pct) ? `${fmt(s.eco_pct, 0)} %` : '–'} />
            <Tile k="Best eco score" v={isNum(s.best_eco_pct) ? `${fmt(s.best_eco_pct, 0)} %` : '–'} />
            <Tile k="Trips" v={s.trips} />
            <Tile k="Distance" v={`${fmt(s.distance_km, 2)} km`} />
            <Tile k="Fuel" v={`${fmt(s.fuel_l, 2)} L`} />
            <Tile k="CO₂" v={`${fmt(s.co2_kg, 2)} kg`} />
          </div>
          {trend.length > 1 && (
            <section className="card stack" aria-labelledby="trend-h">
              <div className="card-head"><h2 id="trend-h">Eco score over your drives</h2></div>
              <div className="eco-bars" role="img" aria-label={`Eco scores, oldest first: ${trend.map((t) => `${Math.round(t.eco_pct)} %`).join(', ')}`}>
                {trend.map((t) => <span key={t.id} style={{ height: `${t.eco_pct}%` }} title={`${fmt(t.eco_pct, 0)} %`} />)}
              </div>
            </section>
          )}
          <section className="card">
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Trips (scrolls sideways on small screens)">
              <table className="data">
                <thead>
                  <tr>{all && <th>Driver</th>}<th>Started</th><th>Eco</th><th>Route (start → end road)</th><th>Result</th><th>Distance</th><th>Time</th><th>Stops</th><th>Fuel</th><th>CO₂</th></tr>
                </thead>
                <tbody>
                  {trips.map((t) => {
                    const r = t.report;
                    return (
                      <tr key={t.id}>
                        {all && <td>{t.user_name ?? '–'}</td>}
                        <td>{new Date(t.started_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</td>
                        <td className="num">{isNum(r?.eco_pct) ? `${fmt(r.eco_pct, 0)} % ${RATING_LABEL[r.eco_rating] ?? ''}` : '–'}</td>
                        <td>{road(t.from_edge)}, {road(t.to_edge)}</td>
                        <td>{STATUS_TEXT[t.status] ?? t.status}</td>
                        <td className="num">{r ? `${fmt(r.distance_m / 1000, 2)} km` : '–'}</td>
                        <td className="num">{r ? seconds(r.travel_s) : '–'}</td>
                        <td className="num">{r?.stops ?? '–'}</td>
                        <td className="num">{r ? `${fmt(r.fuel_ml, 0)} mL` : '–'}</td>
                        <td className="num">{r ? `${fmt(r.co2_g, 0)} g` : '–'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
          <p className="small muted" style={{ margin: 0 }}>
            Eco score: SUMO&apos;s HBEFA4 fuel for the same distance driven steadily at your average speed, divided by the fuel you
            used (at most 100 %). It appears after 100 m.
          </p>
        </>
      )}
    </div>
  );
}
