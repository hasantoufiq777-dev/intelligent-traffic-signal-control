// Drivers (administrators): every account with its registered car and driving totals, a profile
// per driver, and driver accounts user1 … userN made in one go.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { PageSkeleton } from '../components/AppShell.jsx';
import DriverProfile, { EcoBadge, initials, Plate } from '../components/DriverProfile.jsx';
import Icon from '../components/Icon.jsx';
import { useLive } from '../hooks/useLiveSocket.js';
import { usePersistentState } from '../hooks/usePersistentState.js';
import { fmt } from '../lib/format.js';
import { tripRoute } from '../lib/roads.js';

const NATURAL = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'never');

/** Make user1 … userN; the passwords of new accounts are shown once, here. */
function CreateFleet({ onDone }) {
  const [count, setCount] = useState(10);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [made, setMade] = useState(null);

  async function create(e) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await api.createFleet(Number(count), password);
      const fresh = res.accounts.filter((a) => a.created);
      setMade(fresh);
      setMsg({ text: fresh.length ? `${fresh.length} driver account${fresh.length === 1 ? '' : 's'} created, each with its own car.`
        : `user1 to user${count} already exist. Nothing to create.` });
      onDone();
    } catch (err) {
      const issues = err.body?.issues?.map((i) => i.message).join('; ');
      setMsg({ error: true, text: issues || err.message });
    } finally {
      setBusy(false);
    }
  }

  const copyText = made?.map((a) => `${a.username}\t${a.password}`).join('\n') ?? '';
  return (
    <section className="card stack fleet-card" aria-labelledby="fleet-h">
      <div className="card-head">
        <h2 id="fleet-h">Create driver accounts</h2>
        <span className="small muted">user1, user2, … each with a car named after it</span>
      </div>
      <form className="row fleet-form" onSubmit={create}>
        <label className="field">How many<input type="number" min={1} max={100} value={count} onChange={(e) => setCount(e.target.value)} required /></label>
        <label className="field">Password for new accounts
          <input type="text" value={password} onChange={(e) => setPassword(e.target.value)} minLength={10} maxLength={72}
            placeholder="leave empty for a random one each" autoComplete="off" spellCheck={false} />
        </label>
        <button type="submit" className="btn primary" disabled={busy || !(count >= 1 && count <= 100)}>
          {busy ? <span className="spinner light" aria-hidden="true" /> : <Icon name="plus" />} Create accounts
        </button>
      </form>
      <p className="small muted" style={{ margin: 0 }}>Existing accounts in the range are kept as they are. Drivers sign in with the username, for example <strong className="mono">user1</strong>.</p>
      {msg && <div className={`notice${msg.error ? ' error' : ''}`} role="status">{msg.text}</div>}
      {made?.length > 0 && (
        <div className="stack">
          <div className="notice warn-notice">These passwords are shown only now. Copy them and hand each one to its driver.</div>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="New accounts">
            <table className="data">
              <thead><tr><th>Username</th><th>Email</th><th>Password</th></tr></thead>
              <tbody>{made.map((a) => <tr key={a.id}><td className="mono">{a.username}</td><td>{a.email}</td><td className="mono">{a.password}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="row">
            <button type="button" className="btn" onClick={() => navigator.clipboard?.writeText(copyText)}>Copy usernames and passwords</button>
            <button type="button" className="btn" onClick={() => setMade(null)}>Hide passwords</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Summarize a driver and their recorded vehicle and trip information. */
function DriverCard({ d }) {
  return (
    <Link to={`/drivers/${d.id}`} className="driver-card" style={{ '--car': d.colour ?? 'var(--accent)' }}>
      <div className="driver-card-top">
        <span className="profile-avatar sm" aria-hidden="true">{initials(d.name)}</span>
        <div className="driver-card-who">
          <strong>{d.name}</strong>
          <span className="small muted mono">{d.username ? `@${d.username}` : d.email}</span>
        </div>
        {d.driving > 0 && <span className="chip live-chip"><span className="pulse-dot" aria-hidden="true" />Driving</span>}
      </div>
      <div className="driver-card-car">{d.plate ? <Plate car={d} /> : <span className="small muted">No car yet: made on first sign-in</span>}
        {d.model && <span className="small muted row" style={{ gap: 6 }}><span className="car-swatch" aria-hidden="true" />{d.model}</span>}</div>
      <dl className="driver-card-stats">
        <div><dt>Drives</dt><dd className="num">{d.trips}</dd></div>
        <div><dt>Distance</dt><dd className="num">{fmt((d.distance_m ?? 0) / 1000, 1)} km</dd></div>
        <div><dt>Eco</dt><dd><EcoBadge pct={d.eco_pct} /></dd></div>
      </dl>
      <span className="small muted">Last drive {when(d.last_drive_at)}</span>
    </Link>
  );
}

// Columns of the table view: label, the value it sorts by, and the first sort direction
const COLUMNS = [
  ['name', 'Driver', (d) => d.username ?? d.email, 1],
  ['car', 'Car', (d) => d.plate ?? '', 1],
  ['trips', 'Drives', (d) => d.trips, -1],
  ['distance', 'Distance', (d) => d.distance_m ?? 0, -1],
  ['eco', 'Eco score', (d) => d.eco_pct ?? -1, -1],
  ['last', 'Last drive', (d) => d.last_drive_at ?? '', -1],
];

/** Render the sortable driver list using the same records as the card view. */
function DriverTable({ rows, sort, onSort }) {
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Drivers (scrolls sideways on small screens)">
      <table className="data drivers-table">
        <thead>
          <tr>
            {COLUMNS.map(([key, label]) => (
              <th key={key} aria-sort={sort.key === key ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}>
                <button type="button" className="sort-btn" onClick={() => onSort(key)}>
                  {label}
                  <span className={`sort-mark${sort.key === key ? ' on' : ''}`} aria-hidden="true">
                    <Icon name={sort.key === key && sort.dir < 0 ? 'arrowDown' : 'arrowUp'} size={12} />
                  </span>
                </button>
              </th>
            ))}
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.id}>
              <td>
                <Link to={`/drivers/${d.id}`} className="driver-cell">
                  <span className="profile-avatar xs" aria-hidden="true">{initials(d.name)}</span>
                  <span><strong>{d.name}</strong><span className="small muted mono" style={{ display: 'block' }}>{d.username ? `@${d.username}` : d.email}</span></span>
                </Link>
              </td>
              <td>{d.plate ? <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}><Plate car={d} /><span className="car-swatch" style={{ '--car': d.colour }} aria-hidden="true" /></span> : <span className="muted">–</span>}</td>
              <td className="num">{d.trips}</td>
              <td className="num">{fmt((d.distance_m ?? 0) / 1000, 2)} km</td>
              <td><EcoBadge pct={d.eco_pct} /></td>
              <td>{when(d.last_drive_at)}</td>
              <td>{d.driving > 0 ? <span className="chip live-chip"><span className="pulse-dot" aria-hidden="true" />Driving</span>
                : d.status !== 'active' ? <span className="chip bad">Disabled</span> : <span className="muted">Idle</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Browse, search and sort driver accounts without changing their stored trip results. */
export function Drivers() {
  const [drivers, setDrivers] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('VIEWER');
  const [view, setView] = usePersistentState('drivers-view', 'grid');
  const [sort, setSort] = usePersistentState('drivers-sort', { key: 'name', dir: 1 });
  const onSort = (key) => setSort((s0) => (s0.key === key ? { key, dir: -s0.dir } : { key, dir: COLUMNS.find((c) => c[0] === key)[3] }));
  const load = useCallback(() => api.drivers().then((d) => { setDrivers(d.drivers); setError(null); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => (drivers ?? []).filter((d) => (role === 'all' || d.role === role)
    && `${d.name} ${d.username ?? ''} ${d.email} ${d.plate ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))
    // user2 before user10; accounts without a username after the others
    .sort((a, b) => {
      const col = COLUMNS.find((c) => c[0] === sort.key) ?? COLUMNS[0];
      const x = col[2](a);
      const y = col[2](b);
      const order = typeof x === 'number' && typeof y === 'number' ? x - y : NATURAL.compare(String(x), String(y));
      // user2 before user10; ties (and accounts without a username) by name
      return order * sort.dir || NATURAL.compare(a.username ?? a.email, b.username ?? b.email);
    }), [drivers, query, role, sort]);
  const total = (key) => shown.reduce((a, d) => a + (d[key] ?? 0), 0);
  const scored = shown.filter((d) => d.eco_pct != null);
  const meanEco = scored.length ? scored.reduce((a, d) => a + d.eco_pct, 0) / scored.length : null;

  return (
    <div className="stack">
      <div className="kpi-grid">
        <div className="kpi tone-blue"><span className="kpi-icon" aria-hidden="true"><Icon name="user" /></span><div><div className="k">Accounts shown</div><div className="v num">{shown.length}</div></div></div>
        <div className="kpi tone-violet"><span className="kpi-icon" aria-hidden="true"><Icon name="route" /></span><div><div className="k">Drives</div><div className="v num">{total('trips')}</div></div></div>
        <div className="kpi tone-cyan"><span className="kpi-icon" aria-hidden="true"><Icon name="pin" /></span><div><div className="k">Distance</div><div className="v num">{fmt(total('distance_m') / 1000, 1)} km</div></div></div>
        <div className="kpi tone-green"><span className="kpi-icon" aria-hidden="true"><Icon name="leaf" /></span><div><div className="k">Average eco score</div><div className="v num">{meanEco == null ? '–' : `${fmt(meanEco, 0)} %`}</div></div></div>
      </div>

      <CreateFleet onDone={load} />

      <section className="card stack" aria-labelledby="drv-h">
        <div className="card-head">
          <h2 id="drv-h">Drivers</h2>
          <div className="row" style={{ gap: 8 }}>
            <input className="search" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, username, plate" aria-label="Search drivers" />
            <div className="seg" role="group" aria-label="Layout">
              {[['grid', 'Cards'], ['table', 'Table']].map(([v, t]) => (
                <button key={v} type="button" className={`seg-btn${view === v ? ' active' : ''}`} aria-pressed={view === v} onClick={() => setView(v)}>{t}</button>
              ))}
            </div>
            <div className="seg" role="group" aria-label="Role">
              {[['VIEWER', 'Drivers'], ['all', 'Everyone']].map(([v, t]) => (
                <button key={v} type="button" className={`seg-btn${role === v ? ' active' : ''}`} aria-pressed={role === v} onClick={() => setRole(v)}>{t}</button>
              ))}
            </div>
          </div>
        </div>
        {error && <div className="notice error" role="alert">{error}</div>}
        {!drivers && !error && <div className="skeleton" style={{ height: 180 }} />}
        {drivers && !shown.length && <p className="muted" style={{ margin: 0 }}>No accounts match. Create driver accounts above.</p>}
        {shown.length > 0 && (view === 'table' ? <DriverTable rows={shown} sort={sort} onSort={onSort} />
          : <div className="driver-grid">{shown.map((d) => <DriverCard key={d.id} d={d} />)}</div>)}
      </section>
    </div>
  );
}

/** Load the selected driver's profile and recorded trip statistics. */
export function DriverDetail() {
  const { id } = useParams();
  const { network } = useLive();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    setData(null);
    api.driverProfile(id).then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message));
  }, [id]);
  return (
    <div className="stack">
      <Link to="/drivers" className="back-link"><Icon name="chevron" className="flip" size={16} /> All drivers</Link>
      {error && <div className="notice error" role="alert">{error}</div>}
      {!data && !error && <PageSkeleton />}
      {data && <DriverProfile data={data} route={(a, b) => tripRoute(network, a, b)} />}
    </div>
  );
}
