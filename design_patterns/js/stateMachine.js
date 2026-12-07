// State pattern (gateway side): named states with an explicit table of allowed transitions.
//
// Used for the shared simulation's lifecycle in server/src/liveChannel.js:
//   STOPPED -> STARTING -> RUNNING -> STOPPING -> STOPPED; FAILED after an error; RECOVERING while the
//   playlist waits to retry a crashed run.
// A move that is not in the table is reported through `onInvalid` (the live channel counts and logs it
// rather than refusing it, so a missed edge case can never wedge the live demo). Every change is
// published to the listeners (Observer). Python twin: design_patterns/state.py.

export class InvalidTransitionError extends Error {}

export class StateMachine {
  /**
   * @param {string} name
   * @param {string} initial
   * @param {Record<string, string[]>} transitions state -> states it may move to
   * @param {{ strict?: boolean, onInvalid?: (from: string, to: string) => void }} [options]
   */
  constructor(name, initial, transitions, { strict = true, onInvalid } = {}) {
    this.name = name;
    this.table = new Map(Object.entries(transitions).map(([s, next]) => [s, new Set(next)]));
    if (!this.table.has(initial)) throw new Error(`${name}: initial state ${initial} is not in the table`);
    for (const [s, next] of this.table) {
      for (const n of next) if (!this.table.has(n)) throw new Error(`${name}: ${s} leads to unknown state ${n}`);
    }
    this.state = initial;
    this.strict = strict;
    this.onInvalid = onInvalid;
    this.history = [initial];
    this._listeners = new Set();
  }

  can(target) {
    return target === this.state || Boolean(this.table.get(this.state)?.has(target));
  }

  /** Move to `target`. Returns false when already there. */
  to(target) {
    if (target === this.state) return false;
    if (!this.table.has(target)) throw new InvalidTransitionError(`${this.name}: unknown state ${target}`);
    if (!this.table.get(this.state).has(target)) {
      if (this.strict) throw new InvalidTransitionError(`${this.name}: ${this.state} -> ${target} is not allowed`);
      this.onInvalid?.(this.state, target);
    }
    const from = this.state;
    this.state = target;
    this.history.push(target);
    if (this.history.length > 50) this.history.shift();
    for (const fn of [...this._listeners]) fn(from, target);
    return true;
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  allowed(state = this.state) {
    return [...(this.table.get(state) ?? [])];
  }
}
