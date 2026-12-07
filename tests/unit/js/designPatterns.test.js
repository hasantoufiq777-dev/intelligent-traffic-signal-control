// Unit tests of the gateway's design-pattern classes (design_patterns/js).
import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../../design_patterns/js/eventBus.js';
import { InvalidTransitionError, StateMachine } from '../../../design_patterns/js/stateMachine.js';
import { LIFECYCLE } from '../../../server/src/liveChannel.js';

describe('EventBus (Observer)', () => {
  it('delivers to every subscriber of a topic, in subscription order, and to wildcard observers', () => {
    const bus = new EventBus();
    const seen = [];
    bus.subscribe('run', (x) => seen.push(['a', x]));
    bus.subscribe('run', (x) => seen.push(['b', x]));
    bus.subscribe('*', (topic, x) => seen.push(['*', topic, x]));
    bus.subscribe('other', () => seen.push(['never']));
    expect(bus.publish('run', 1)).toBe(3);
    expect(seen).toEqual([['a', 1], ['b', 1], ['*', 'run', 1]]);
  });

  it('unsubscribes, and once() fires a single time', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    const off = bus.subscribe('t', fn);
    const one = vi.fn();
    bus.once('t', one);
    bus.publish('t');
    off();
    bus.publish('t');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(one).toHaveBeenCalledTimes(1);
    expect(bus.count('t')).toBe(0);
  });

  it('isolates a failing observer: the others still run and the error is reported', () => {
    const errors = [];
    const bus = new EventBus({ onError: (err, topic) => errors.push([topic, err.message]) });
    const after = vi.fn();
    bus.subscribe('t', () => { throw new Error('boom'); });
    bus.subscribe('t', after);
    expect(() => bus.publish('t')).not.toThrow();
    expect(after).toHaveBeenCalled();
    expect(errors).toEqual([['t', 'boom']]);
  });

  it('refuses a non-function handler', () => {
    expect(() => new EventBus().subscribe('t', 42)).toThrow(TypeError);
  });
});

describe('StateMachine (State)', () => {
  const table = { IDLE: ['BUSY'], BUSY: ['IDLE', 'BROKEN'], BROKEN: [] };

  it('moves only along the table and notifies listeners', () => {
    const sm = new StateMachine('worker', 'IDLE', table);
    const changes = [];
    sm.onChange((from, to) => changes.push(`${from}>${to}`));
    expect(sm.to('BUSY')).toBe(true);
    expect(sm.to('BUSY')).toBe(false); // already there
    expect(() => sm.to('NOPE')).toThrow(InvalidTransitionError);
    sm.to('BROKEN');
    expect(() => sm.to('IDLE')).toThrow(/BROKEN -> IDLE is not allowed/);
    expect(changes).toEqual(['IDLE>BUSY', 'BUSY>BROKEN']);
    expect(sm.history).toEqual(['IDLE', 'BUSY', 'BROKEN']);
  });

  it('in lenient mode reports an illegal move instead of refusing it', () => {
    const bad = [];
    const sm = new StateMachine('worker', 'IDLE', table, { strict: false, onInvalid: (f, t) => bad.push(`${f}>${t}`) });
    sm.to('BROKEN');
    expect(sm.state).toBe('BROKEN');
    expect(bad).toEqual(['IDLE>BROKEN']);
  });

  it('rejects a table that points to unknown states', () => {
    expect(() => new StateMachine('x', 'A', { A: ['B'] })).toThrow(/unknown state B/);
    expect(() => new StateMachine('x', 'Z', { A: [] })).toThrow(/initial state/);
  });

  it('the gateway lifecycle table allows every documented path', () => {
    const sm = new StateMachine('lifecycle', 'STOPPED', LIFECYCLE);
    for (const s of ['STARTING', 'RUNNING', 'STOPPING', 'STOPPED', 'STARTING', 'FAILED', 'STARTING', 'RUNNING',
      'RECOVERING', 'STARTING', 'STOPPING', 'STARTING']) sm.to(s);
    expect(sm.state).toBe('STARTING');
    // A stopped simulation cannot claim to be running without starting first
    expect(() => new StateMachine('lifecycle', 'STOPPED', LIFECYCLE).to('RUNNING')).toThrow(InvalidTransitionError);
  });
});
