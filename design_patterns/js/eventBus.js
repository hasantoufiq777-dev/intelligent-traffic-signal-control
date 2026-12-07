// Observer pattern (gateway side): a small typed publish/subscribe bus.
//
// The live channel publishes what happens to the shared simulation (lifecycle changes, run start and
// end, broadcast frames, viewer counts); observers subscribe without the channel knowing them. The
// Prometheus metrics collector (server/src/metrics.js) is one such observer; the Socket.io rooms are the
// other end of the same idea. A failing observer is logged and never breaks the publisher or the others.

export class EventBus {
  constructor({ onError } = {}) {
    this._subs = new Map(); // topic -> Set(handler)
    this._onError = onError ?? ((err, topic) => console.error(`EventBus: a "${topic}" observer failed:`, err));
  }

  /** Call `handler(...args)` on every publish of `topic` ('*' receives (topic, ...args)). Returns unsubscribe. */
  subscribe(topic, handler) {
    if (typeof handler !== 'function') throw new TypeError('handler must be a function');
    if (!this._subs.has(topic)) this._subs.set(topic, new Set());
    this._subs.get(topic).add(handler);
    return () => this._subs.get(topic)?.delete(handler);
  }

  /** Subscribe for the next publish only. */
  once(topic, handler) {
    const off = this.subscribe(topic, (...args) => {
      off();
      handler(...args);
    });
    return off;
  }

  /** Notify the observers of `topic`, then the wildcard ones; returns how many were notified. */
  publish(topic, ...args) {
    let n = 0;
    const run = (fn, params) => {
      n += 1;
      try {
        fn(...params);
      } catch (err) {
        this._onError(err, topic);
      }
    };
    for (const fn of [...(this._subs.get(topic) ?? [])]) run(fn, args);
    if (topic !== '*') for (const fn of [...(this._subs.get('*') ?? [])]) run(fn, [topic, ...args]);
    return n;
  }

  count(topic) {
    return this._subs.get(topic)?.size ?? 0;
  }

  clear() {
    this._subs.clear();
  }
}
