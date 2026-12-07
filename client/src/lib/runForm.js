// Run control form: restores saved values, keeping only those the gateway still accepts.

const CHOICES = {
  scenario: 'scenarios', controller: 'controllers', nav: 'nav', relay: 'relay', ev_routing: 'ev_routing', eco_select: 'eco_select',
};

export const ACTIVE_CONTROLLER = 'level_vanet';
const FUTURE_SCENARIOS = ['emergency', 'ev_incident', 'ev_congested', 'accident_zone', 'navigation', 'incident'];
const FUTURE_NETWORK = 'grid2x2_zone';
// Route guidance (nav: A*, ACO, GA-tuned ACO) is a live choice; the other research options stay archived.
const LIVE_SETTINGS = { controller: ACTIVE_CONTROLLER, relay: 'off', ev_routing: 'off', eco_routing: 'off' };
const PARTIAL_PENETRATION = { min: 0.1, max: 0.9 };

const validPenetration = (value, range = PARTIAL_PENETRATION) => Number(value) >= range.min && Number(value) <= range.max;

/** Offer 10-point increments and retain a valid custom rate from an earlier run. */
export function penetrationChoices(current) {
  const choices = Array.from({ length: 9 }, (_, index) => (index + 1) / 10);
  if (validPenetration(current) && !choices.includes(Number(current))) choices.push(Number(current));
  return choices.sort((a, b) => a - b);
}

/** Limit the public run controls while keeping the research options available to archived runs. */
export function liveRunOptions(options) {
  const scenarios = options.scenarios.filter((scenario) => !FUTURE_SCENARIOS.includes(scenario));
  const networks = options.networks.filter((network) => network !== FUTURE_NETWORK);
  return {
    ...options,
    scenarios,
    networks,
    scenario_networks: Object.fromEntries(scenarios.map((scenario) => [scenario,
      (options.scenario_networks?.[scenario] ?? networks).filter((network) => network !== FUTURE_NETWORK),
    ])),
    controllers: [ACTIVE_CONTROLLER],
    nav: options.nav?.length ? options.nav : ['none'],
    relay: ['off'],
    ev_routing: ['off'],
    penetration: PARTIAL_PENETRATION,
    defaults: { ...options.defaults, ...LIVE_SETTINGS,
      penetration: validPenetration(options.defaults.penetration) ? Number(options.defaults.penetration) : 0.5 },
  };
}

/** Prepare a live request, including settings restored from before the interface change. */
export function liveRunEntry(entry, options) {
  const form = restoreRunForm(entry, options);
  const { network, ...settings } = form;
  for (const key of Object.keys(settings)) {
    if (typeof options.defaults[key] === 'number') settings[key] = Number(settings[key]);
  }
  return { ...settings, ...LIVE_SETTINGS, ...(network ? { network } : {}), ...(entry?.label ? { label: entry.label } : {}) };
}

/** Stop a restart from reactivating an archived controller or scenario. */
export function isActiveRun(entry) {
  return Boolean(entry && entry.controller === ACTIVE_CONTROLLER && validPenetration(entry.penetration)
    && !FUTURE_SCENARIOS.includes(entry.scenario)
    && entry.network !== FUTURE_NETWORK && ['relay', 'ev_routing', 'eco_routing'].every((key) => !entry[key] || entry[key] === 'off'));
}

export function restoreRunForm(saved, options) {
  const form = { ...options.defaults };
  for (const key of Object.keys(form)) {
    const value = saved?.[key];
    if (value === undefined || value === null || value === '') continue;
    const allowed = key === 'eco_routing' ? ['on', 'off'] : options[CHOICES[key]];
    if (key in CHOICES || key === 'eco_routing') {
      if (allowed?.includes(value)) form[key] = value;
    } else if (key !== 'network' && Number.isFinite(Number(value))) {
      if (key === 'penetration' && options.penetration && !validPenetration(value, options.penetration)) continue;
      form[key] = value;
    }
  }
  if (saved && 'network' in saved) form.network = saved.network ?? '';
  const networks = options.scenario_networks?.[form.scenario] ?? options.networks ?? [];
  if (form.network && !networks.includes(form.network)) form.network = '';
  return form;
}
