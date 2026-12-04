// Report a problem on a road. Users send a report and see the answer; administrators and
// researchers see everyone's reports and approve (the road is blocked in the live run) or reject.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../hooks/useAuth.js';
import { useLive } from '../hooks/useLiveSocket.js';

const TYPE_LABEL = { closure: 'Road blocked (accident)', stop: 'Broken-down vehicle (one lane)' };
const STATUS = {
  pending: { label: 'Waiting', cls: '' },
  approved: { label: 'On the road now', cls: 'warn' },
  rejected: { label: 'Rejected', cls: 'bad' },
  ended: { label: 'Cleared', cls: 'good' },
};
const when = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');

// Every road of the running network, named "from → to", sorted.
/** Build the road choices from the active network rather than a fixed list. */
function useRoads(network) {
  return useMemo(() => (network?.edges ?? [])
    .filter((e) => !e.id.startsWith(':'))
    .map((e) => ({ id: e.id, label: `${e.from} → ${e.to}` }))
    .sort((a, b) => a.label.localeCompare(b.label)), [network]);
}

/** Collect a road and incident description for the reporting API. */
function ReportForm({ roads, onSent }) {
  const [edge, setEdge] = useState('');
  const [type, setType] = useState('closure');
  const [description, setDescription] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const chosen = roads.some((r) => r.id === edge) ? edge : roads[0]?.id ?? '';

  async function send(ev) {
    ev.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api.createReport({ edge: chosen, type, description });
      setDescription('');
      setMsg({ text: 'Report sent. You will see the answer below.' });
      onSent();
    } catch (e) {
      setMsg({ error: true, text: e.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack" aria-labelledby="report-h">
      <div className="card-head"><h2 id="report-h">Report a problem on a road</h2></div>
      {!roads.length ? (
        <p className="muted" style={{ margin: 0 }}>The road map appears while a live run is on. Wait for the next run.</p>
      ) : (
        <form className="stack" onSubmit={send}>
          <div className="form-grid">
            <label className="field">Road
              <select value={chosen} onChange={(e) => setEdge(e.target.value)}>
                {roads.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            </label>
            <label className="field">What happened
              <select value={type} onChange={(e) => setType(e.target.value)}>
                {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          </div>
          <label className="field">Details (optional)
            <input type="text" maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. two cars collided near the junction" />
          </label>
          <div className="row"><button type="submit" className="btn primary" disabled={busy || !chosen}>Send report</button></div>
        </form>
      )}
      {msg && <div className={`notice${msg.error ? ' error' : ''}`} role="status">{msg.text}</div>}
    </section>
  );
}

/** Show one incident report and the actions available to the current operator. */
function ReportRow({ r, label, operator, running, onChanged }) {
  const [duration, setDuration] = useState(180);
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const st = STATUS[r.status] ?? STATUS.pending;

  async function act(fn) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (e) {
      setError(e.message);
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="report-item">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>#{r.id} · {TYPE_LABEL[r.type]} on {label(r.edge)}</strong>
        <span className={`chip ${st.cls}`}>{st.label}</span>
      </div>
      <span className="small muted">
        {operator ? `From ${r.user_name} · ` : ''}sent {when(r.created_at)}
        {r.decided_by ? ` · answered by ${r.decided_by} ${when(r.decided_at)}` : ''}
        {r.status === 'approved' && r.duration_s ? ` · blocks the road for ${r.duration_s} s` : ''}
      </span>
      {r.description && <span>“{r.description}”</span>}
      {r.note && <span className="small">Answer: {r.note}</span>}
      {operator && r.status === 'pending' && (
        <div className="row">
          <label className="field">Block for
            <select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
              {[60, 180, 300, 600].map((s) => <option key={s} value={s}>{s / 60} min</option>)}
            </select>
          </label>
          <button type="button" className="btn primary" disabled={busy || !running}
            title={running ? undefined : 'Start a live run first'} onClick={() => act(() => api.approveReport(r.id, duration))}>Approve</button>
          <label className="field">Reason if rejected
            <input type="text" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button type="button" className="btn" disabled={busy} onClick={() => act(() => api.rejectReport(r.id, note))}>Reject</button>
        </div>
      )}
      {operator && r.status === 'approved' && (
        <div className="row">
          <button type="button" className="btn" disabled={busy} onClick={() => act(() => api.clearReport(r.id))}>Road is clear</button>
        </div>
      )}
      {error && <span className="chip bad" role="alert">{error}</span>}
    </li>
  );
}

/** Submit and review road reports using the existing incident workflow. */
export default function ReportIncident() {
  const { canControl } = useAuth();
  const { network, reportsAt } = useLive();
  const roads = useRoads(network);
  const label = useCallback((edge) => roads.find((r) => r.id === edge)?.label ?? edge, [roads]);
  const [data, setData] = useState({ reports: null, running: false });
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    api.reports().then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { load(); }, [load, reportsAt]); // reportsAt changes when any report changes

  const waiting = (data.reports ?? []).filter((r) => r.status === 'pending').length;
  return (
    <div className="stack">
      <ReportForm roads={roads} onSent={load} />
      <section className="card stack" aria-labelledby="reports-h">
        <div className="card-head">
          <h2 id="reports-h">{canControl ? 'All reports' : 'My reports'}</h2>
          {canControl && waiting > 0 && <span className="chip warn">{waiting} waiting</span>}
        </div>
        {canControl && (
          <p className="small muted" style={{ margin: 0 }}>
            Approving puts a blockage on that road in the live run: the traffic management centre knows it at once, so signals
            and route guidance react.{!data.running ? ' Start a live run first.' : ''}
          </p>
        )}
        {error && <div className="notice error" role="alert">{error}</div>}
        {data.reports?.length === 0 && <p className="muted" style={{ margin: 0 }}>No reports yet.</p>}
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {(data.reports ?? []).map((r) => (
            <ReportRow key={r.id} r={r} label={label} operator={canControl} running={data.running} onChanged={load} />
          ))}
        </ul>
      </section>
    </div>
  );
}
