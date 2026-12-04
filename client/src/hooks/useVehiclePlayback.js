import { useEffect, useRef, useState } from 'react';

// Cover the live provider's 500 ms update batching before it reaches the animation.
const BUFFER_MS = 650;
const RESET_GAP_MS = 3500;

/** Replay position frames on the gateway's clock instead of the browser's uneven arrival times. */
export function useVehiclePlayback(frame) {
  const [visible, setVisible] = useState(frame);
  const clock = useRef(null);

  useEffect(() => () => {
    for (const timer of clock.current?.timers ?? []) clearTimeout(timer);
    clock.current = null;
  }, []);

  useEffect(() => {
    const previous = clock.current;
    const sentAt = frame?.sent_at;
    if (!Number.isFinite(sentAt)) {
      for (const timer of previous?.timers ?? []) clearTimeout(timer);
      clock.current = null;
      setVisible(frame);
      return;
    }

    const now = performance.now();
    const gap = previous ? sentAt - previous.lastSent : Infinity;
    const sameRun = previous?.runId === frame.run_id;
    if (sameRun && gap === 0) return;
    const reset = !sameRun || gap < 0 || gap > RESET_GAP_MS;
    if (reset) {
      for (const timer of previous?.timers ?? []) clearTimeout(timer);
      clock.current = { runId: frame.run_id, offset: now - sentAt, lastSent: sentAt, timers: new Set() };
      if (previous && !sameRun) setVisible(null);
    }
    const queue = clock.current;
    queue.lastSent = sentAt;
    const displayInterval = reset ? 1000 : Math.max(220, Math.min(1400, gap));
    const timer = setTimeout(() => {
      queue.timers.delete(timer);
      setVisible({ ...frame, displayInterval });
    }, Math.max(0, sentAt + queue.offset + BUFFER_MS - now));
    queue.timers.add(timer);
  }, [frame]);

  return visible;
}
