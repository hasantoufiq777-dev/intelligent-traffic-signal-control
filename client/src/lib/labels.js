// Readable names for the identifiers the gateway and the simulation use (level_vanet, ev_incident, …).
// The values sent to the API stay the identifiers; only what people read changes.
const NAMES = {
  scenario: {
    normal: 'Normal traffic', congested: 'Congested traffic', emergency: 'Emergency vehicle', incident: 'Road incident',
    navigation: 'Navigation', ev_incident: 'Ambulance with road closure', ev_congested: 'Ambulance in congestion',
    accident_zone: 'Accident work zone', city: 'City network',
  },
  controller: {
    level_vanet: 'Queue levelling (VANET)', level: 'Queue levelling', dynamic_vanet: 'Dynamic congestion-aware (VANET)',
    dynamic: 'Dynamic congestion-aware', fixed: 'Fixed-time', adaptive: 'Adaptive', adaptive_vanet: 'Adaptive (VANET)',
    adaptive_ev: 'Adaptive with ambulance priority', adaptive_ev_vanet: 'Adaptive with ambulance priority (VANET)',
    adaptive_ev_vanet_tuned: 'Adaptive with ambulance priority (VANET, tuned)',
  },
  nav: { none: 'Off', astar: 'A* search', aco: 'Ant colony (ACO)', aco_tuned: 'Ant colony, GA-tuned' },
  network: { single: 'Single junction', grid2x2: 'Grid, 2 × 2 junctions', city: 'City' },
  switch: { on: 'On', off: 'Off' },
  eco_select: { data: 'By measured fuel use', random: 'At random' },
};

// "some_new_value" -> "Some new value", for identifiers this table does not know yet
export function titleize(value) {
  const words = String(value ?? '').replace(/_/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : '';
}

export function nameOf(kind, value) {
  if (value === undefined || value === null || value === '') return '';
  return NAMES[kind]?.[value] ?? titleize(value);
}

export const scenarioName = (v) => nameOf('scenario', v);
export const controllerName = (v) => nameOf('controller', v);

// Labels of the Run control fields.
export const FIELD_LABEL = {
  scenario: 'Scenario', controller: 'Signal control', nav: 'Route guidance', relay: 'V2V relay',
  ev_routing: 'Ambulance route choice', network: 'Road network', seed: 'Random seed', penetration: 'Penetration rate',
  loss: 'Message loss (0–1)', eco_fraction: 'Eco cars (share, 0–1)', eco_select: 'Choose eco cars',
  eco_commit: 'Announce changes ahead (s)', eco_routing: 'Fuel-saving routes', demand: 'Traffic demand (×)',
};

// One line for a run: "Congested traffic · Queue levelling (VANET)".
export function describeRun(entry) {
  if (!entry) return null;
  const partial = entry.controller === 'level_vanet' && entry.penetration > 0 && entry.penetration < 1;
  const parts = [scenarioName(entry.scenario), partial ? 'Queue levelling (PVANET)' : controllerName(entry.controller)];
  if (entry.nav && entry.nav !== 'none') parts.push(nameOf('nav', entry.nav));
  if (entry.eco_fraction > 0) parts.push(`${Math.round(entry.eco_fraction * 100)} % eco cars`);
  return parts.join(' · ');
}

// Titles of the event kinds (event lists and tables).
export const EVENT_TITLE = {
  preempt_start: 'Preemption started', preempt_end: 'Preemption ended', alert_sent: 'Alert sent', alert_delivered: 'Alert delivered',
  alert_lost: 'Alert lost', incident_start: 'Incident', incident_detected: 'Incident detected', incident_end: 'Incident cleared',
  report_rejected: 'Report not applied', reroute: 'Reroute', ev_reroute: 'Ambulance rerouted', ambulance_dispatched: 'Ambulance sent',
  ambulance_arrived: 'Ambulance arrived', ambulance_rejected: 'Ambulance not sent', driver_start: 'Drive started',
  driver_end: 'Drive ended', zone_activated: 'Accident zone', zone_switch: 'Zone turn', zone_guided: 'Cars guided past the crash',
  zone_ev_priority: 'Ambulance priority at the zone', zone_deactivated: 'Zone cleared', sim_started: 'Simulation started',
  sim_finished: 'Simulation finished', sim_stopped: 'Simulation stopped', sim_failed: 'Simulation failed',
  sim_halted: 'Playlist halted', capacity_reached: 'Connection limit reached',
};
export const eventTitle = (kind) => EVENT_TITLE[kind] ?? titleize(kind);

// Messages from the simulation may name runs by identifier ("congested with level_vanet",
// "scenario 'congested'"): show the readable names instead. Road and car ids are left alone.
export function readableText(text) {
  if (!text) return text;
  const known = (word) => NAMES.controller[word] ?? NAMES.scenario[word] ?? null;
  return String(text)
    .replace(/'([a-z0-9_]+)'/g, (m, w) => known(w) ?? m)
    .replace(/\b([a-z_]+) with ([a-z_0-9]+)\b/g, (m, a, b) => (NAMES.scenario[a] && NAMES.controller[b] ? `${NAMES.scenario[a]} with ${NAMES.controller[b]}` : m))
    .replace(/\b[a-z]+(?:_[a-z0-9]+)+\b/g, (w) => known(w) ?? w);
}

// Signal phase codes in words. Single-road phases (queue levelling) and pairs, yellow, all red, ambulance.
export const PHASE_TEXT = {
  N_GREEN: 'North green', S_GREEN: 'South green', E_GREEN: 'East green', W_GREEN: 'West green',
  N_YELLOW: 'North yellow', S_YELLOW: 'South yellow', E_YELLOW: 'East yellow', W_YELLOW: 'West yellow',
  NS_GREEN: 'North–south green', EW_GREEN: 'East–west green', NS_YELLOW: 'North–south yellow', EW_YELLOW: 'East–west yellow',
  ALL_RED: 'All red (clearing the junction)', EV_GREEN: 'Green for the ambulance only', EV_TRANSITION: 'Switching for the ambulance',
  EV_RECOVERY: 'Returning to normal control',
};
export const phaseName = (code) => (code ? PHASE_TEXT[code] ?? titleize(code.toLowerCase()) : '');
