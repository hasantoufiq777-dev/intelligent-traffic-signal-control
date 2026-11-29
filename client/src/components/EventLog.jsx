import { eventTitle, readableText } from '../lib/labels.js';
import Icon from './Icon.jsx';

// Line icon of each event kind
const ICON = {
  preempt_start: 'ambulance',
  preempt_end: 'check',
  alert_sent: 'wifi',
  alert_delivered: 'wifi',
  alert_lost: 'close',
  incident_start: 'alert',
  incident_detected: 'alert',
  incident_end: 'check',
  report_rejected: 'close',
  reroute: 'route',
  ev_reroute: 'ambulance',
  ambulance_dispatched: 'ambulance',
  ambulance_arrived: 'check',
  ambulance_rejected: 'close',
  driver_start: 'car',
  driver_end: 'flag',
  zone_activated: 'cone',
  zone_switch: 'route',
  zone_guided: 'route',
  zone_ev_priority: 'ambulance',
  zone_deactivated: 'check',
  // Platform events (from the gateway)
  sim_started: 'play',
  sim_finished: 'flag',
  sim_stopped: 'close',
  sim_failed: 'alert',
  sim_halted: 'alert',
  capacity_reached: 'alert',
};

export default function EventLog({ events, limit = 80, filter }) {
  const list = (filter ? events.filter((e) => filter(e.kind)) : events).slice(-limit).reverse();
  return (
    <section className="card" aria-labelledby="events-h">
      <div className="card-head"><h2 id="events-h">Events</h2><span className="small muted">{events.length} in history</span></div>
      {list.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>No events yet.</p>
      ) : (
        <ul className="events" tabIndex={0} aria-label="Event list (scrolls)">
          {list.map((e, i) => {
            const icon = ICON[e.kind] || 'bell';
            const label = eventTitle(e.kind);
            return (
              <li key={`${e.t}-${i}-${e.kind}`}>
                <span className="t">{e.t}s</span>
                <span className={`event-icon ${e.kind.split('_')[0]}`}><Icon name={icon} size={15} /></span>
                <span><strong>{label}</strong>{e.tls ? ` · ${e.tls}` : ''}<br /><span className="small muted">{readableText(e.detail)}</span></span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
