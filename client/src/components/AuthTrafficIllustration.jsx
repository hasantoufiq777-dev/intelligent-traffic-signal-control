import { useState } from 'react';

const ROUTES = [
  'M152 352L328 250Q350 240 328 228L280 200',
  'M293 276L392 333Q408 343 429 332L543 266',
];
const NODES = [[339, 180], [492, 266], [185, 370]];

/** Animate a small SVG overlay on the supplied city artwork, independent of the live simulation. */
export default function AuthTrafficIllustration() {
  const [paused, setPaused] = useState(false);

  return (
    <div className={`auth-network${paused ? ' motion-paused' : ''}`}>
      <div className="auth-city-scene" aria-hidden="true">
        <img src="/images/vanet-city-hd.webp" width="1421" height="1107" alt="" />
        <svg viewBox="0 0 571 445" fill="none" aria-hidden="true" focusable="false">
          {ROUTES.map((path, index) => (
            <g key={path} className="auth-city-flow" strokeLinecap="round" style={{ animationDelay: `${index * -2.6}s` }}>
              <path d={path} pathLength="100" stroke="#075367" strokeWidth="6" />
              <path d={path} pathLength="100" stroke="#bdfaff" strokeWidth="2.8" />
            </g>
          ))}
          {NODES.map(([x, y], index) => (
            <g key={x} transform={`translate(${x} ${y})`}>
              <circle className="auth-radio-wave" r="9" stroke="#087584" strokeWidth="2.1" style={{ animationDelay: `${index * -1.6}s` }} />
              <circle r="7" fill="#eaf8fa" stroke="#087584" strokeWidth="1.5" />
              <circle r="3" fill="#087584" />
            </g>
          ))}
        </svg>
      </div>
      <button type="button" className="auth-motion-toggle" onClick={() => setPaused(value => !value)}>
        {paused ? 'Resume animation' : 'Pause animation'}
      </button>
    </div>
  );
}
