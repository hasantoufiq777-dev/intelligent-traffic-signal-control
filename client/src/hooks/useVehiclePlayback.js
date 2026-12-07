import { useEffect, useRef, useState } from 'react';
import { SimPlayout } from '../lib/simPlayout.js';

/**
 * Replay map frames on the simulation's clock (see lib/simPlayout.js).
 *
 * Returns `{ frame, playout }`: `frame` is the received frame under the playout position (which cars
 * are on the map; it changes about once a second), and `playout` gives each car's interpolated
 * position for every animation frame. `draw(sim, playout)`, when given, is called on each animation
 * frame so the caller can move its cars without a React render.
 */
export function useVehiclePlayback(liveFrame, draw) {
  const playout = useRef(null);
  if (!playout.current) playout.current = new SimPlayout();
  const [frame, setFrame] = useState(() => liveFrame ?? null);
  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => {
    if (!liveFrame) {
      playout.current.reset(null);
      setFrame(null);
      return;
    }
    playout.current.push(liveFrame, performance.now());
  }, [liveFrame]);

  useEffect(() => {
    const p = playout.current;
    let raf = 0;
    let shown = -1;
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      const sim = p.time(now);
      if (sim == null) return;
      if (p.version !== shown) {
        shown = p.version;
        setFrame(p.current());
      }
      drawRef.current?.(sim, p);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return { frame, playout: playout.current };
}
