import { describe, expect, it } from 'vitest';
import { isActiveRun, liveRunEntry, liveRunOptions, penetrationChoices, restoreRunForm } from './runForm.js';

const options = {
  defaults: { scenario: 'congested', controller: 'level_vanet', nav: 'none', seed: 1, penetration: 1, network: 'grid2x2', eco_routing: 'off' },
  scenarios: ['normal', 'congested', 'city'], controllers: ['level_vanet', 'fixed'], nav: ['none', 'aco'],
  networks: ['grid2x2', 'grid2x2_city'], scenario_networks: { normal: ['grid2x2'], congested: ['grid2x2'], city: ['grid2x2_city'] },
};

describe('run control form', () => {
  it('starts from the defaults', () => {
    expect(restoreRunForm(null, options)).toEqual(options.defaults);
  });

  it('keeps what the user chose', () => {
    expect(restoreRunForm({ scenario: 'normal', controller: 'fixed', penetration: '0.5', eco_routing: 'on' }, options))
      .toMatchObject({ scenario: 'normal', controller: 'fixed', penetration: '0.5', eco_routing: 'on' });
  });

  it('keeps "scenario default" as the network', () => {
    expect(restoreRunForm({ scenario: 'normal', network: '' }, options).network).toBe('');
  });

  it('drops values that are no longer valid', () => {
    const form = restoreRunForm({ controller: 'removed', seed: 'abc', unknown: 1 }, options);
    expect(form.controller).toBe('level_vanet');
    expect(form.seed).toBe(1);
    expect(form).not.toHaveProperty('unknown');
  });

  it('never restores a network the scenario cannot run on', () => {
    expect(restoreRunForm({ scenario: 'city', network: 'grid2x2' }, options).network).toBe('');
  });

  it('uses only partial connection rates for live configurations', () => {
    const live = liveRunOptions(options);
    for (const penetration of [0, 1]) {
      expect(liveRunEntry({ penetration }, live).penetration).toBe(0.5);
      expect(isActiveRun({ controller: 'level_vanet', scenario: 'normal', penetration })).toBe(false);
    }
    expect(penetrationChoices(1)).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]);
    expect(penetrationChoices(0.55)).toContain(0.55);
  });

  it('excludes archived presets while keeping live traffic, route guidance and eco settings from saved forms', () => {
    const live = liveRunOptions({
      ...options,
      scenarios: [...options.scenarios, 'emergency', 'accident_zone', 'navigation', 'incident'],
      networks: [...options.networks, 'grid2x2_zone'],
      scenario_networks: { ...options.scenario_networks, congested: ['grid2x2', 'grid2x2_zone'] },
      defaults: { ...options.defaults, eco_fraction: 0 },
    });
    const saved = {
      scenario: 'navigation', controller: 'fixed', network: 'grid2x2_zone', nav: 'aco',
      relay: 'on', ev_routing: 'on', eco_routing: 'on', eco_fraction: '0.6', penetration: '0.5',
    };
    expect(live.scenarios).toEqual(options.scenarios);
    expect(live.scenario_networks.congested).toEqual(['grid2x2']);
    expect(isActiveRun(saved)).toBe(false);
    const entry = liveRunEntry(saved, live);
    expect(entry).toMatchObject({
      scenario: 'congested', controller: 'level_vanet', nav: 'aco', relay: 'off', ev_routing: 'off', eco_routing: 'off',
      eco_fraction: 0.6, penetration: 0.5,
    });
    expect(entry).not.toHaveProperty('network');
    expect(isActiveRun(entry)).toBe(true);
    expect(live.nav).toEqual(['none', 'aco']); // route guidance stays a live choice
    expect(isActiveRun({ ...entry, nav: 'astar' })).toBe(true);
    expect(isActiveRun({ ...entry, scenario: 'incident' })).toBe(false);
  });
});
