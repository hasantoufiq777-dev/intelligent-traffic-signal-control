// Splits a displayed figure ("47 km/h", "0.0 s", "1,934/h", "90 %") into the number and the text
// around it, so the number can be animated while the unit stays put. Null when it has no number.
export function splitFigure(text) {
  const m = /^(\D*?)(-?\d[\d,]*(?:\.\d+)?)(.*)$/.exec(String(text ?? ''));
  if (!m) return null;
  const digits = m[2].includes('.') ? m[2].split('.')[1].length : 0;
  return { before: m[1], value: Number(m[2].replace(/,/g, '')), digits, after: m[3], grouped: m[2].includes(',') };
}

/** The figure written back with `value` in place of its number, keeping its decimals. */
export function joinFigure(parts, value) {
  const n = parts.grouped
    ? value.toLocaleString('en-US', { minimumFractionDigits: parts.digits, maximumFractionDigits: parts.digits })
    : value.toFixed(parts.digits);
  return `${parts.before}${n}${parts.after}`;
}
