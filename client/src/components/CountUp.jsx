// A figure that counts to its new value (about 0.45 s) instead of jumping, so a change is easy to
// follow. Text without a number ("Light", "–") is shown as it is. Off for reduced motion.
import { useEffect, useRef, useState } from 'react';
import { joinFigure, splitFigure } from '../lib/countup.js';

const DURATION_MS = 450;
const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default function CountUp({ text }) {
  const [shown, setShown] = useState(String(text));
  const from = useRef(null); // the number currently on screen

  useEffect(() => {
    const parts = splitFigure(text);
    const start = from.current;
    if (!parts || start === null || start === parts.value || reduced()) {
      setShown(String(text));
      from.current = parts ? parts.value : null;
      return undefined;
    }
    const t0 = performance.now();
    let raf = 0;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / DURATION_MS);
      const eased = 1 - (1 - k) ** 3;
      const value = start + (parts.value - start) * eased;
      from.current = value;
      setShown(k < 1 ? joinFigure(parts, value) : String(text));
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = parts.value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [text]);

  // Screen readers get the final value only, not every in-between number
  return <><span aria-hidden="true">{shown}</span><span className="sr-only">{String(text)}</span></>;
}
