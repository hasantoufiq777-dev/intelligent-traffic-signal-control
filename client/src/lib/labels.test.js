// Unit tests for the readable names shown instead of identifiers.
import { describe, expect, it } from 'vitest';
import { controllerName, describeRun, eventTitle, nameOf, readableText, scenarioName, titleize } from './labels.js';

describe('labels', () => {
  it('names scenarios, controllers and options', () => {
    expect(scenarioName('ev_incident')).toBe('Ambulance with road closure');
    expect(controllerName('level_vanet')).toBe('Queue levelling (VANET)');
    expect(nameOf('nav', 'astar')).toBe('A* search');
  });

  it('never shows underscores, even for unknown identifiers', () => {
    expect(controllerName('new_fancy_controller')).toBe('New fancy controller');
    expect(titleize('')).toBe('');
    expect(nameOf('scenario', null)).toBe('');
  });

  it('describes a run in one line', () => {
    expect(describeRun({ scenario: 'congested', controller: 'level_vanet', nav: 'none' }))
      .toBe('Congested traffic · Queue levelling (VANET)');
    expect(describeRun({ scenario: 'normal', controller: 'level_vanet', penetration: 0.5 }))
      .toBe('Normal traffic · Queue levelling (PVANET)');
    expect(describeRun({ scenario: 'normal', controller: 'fixed', nav: 'aco', eco_fraction: 0.6 }))
      .toBe('Normal traffic · Fixed-time · Ant colony (ACO) · 60 % eco cars');
    expect(describeRun(null)).toBeNull();
  });
});

describe('event texts', () => {
  it('titles events and rewrites identifiers inside messages', () => {
    expect(eventTitle('driver_start')).toBe('Drive started');
    expect(eventTitle('something_else')).toBe('Something else');
    expect(readableText('congested with level_vanet')).toBe('Congested traffic with Queue levelling (VANET)');
    expect(readableText("Simulation started for scenario 'congested' with controller 'level_vanet'"))
      .toBe('Simulation started for scenario Congested traffic with controller Queue levelling (VANET)');
    expect(readableText('drv1 reached J0left0 in 38 s')).toBe('drv1 reached J0left0 in 38 s');
  });
});
