// System test in the browser: cars on the live map move smoothly (no stop-and-go between updates).
//
// Signs in, opens the live map, and samples every car's on-screen position on each animation frame.
// A "stall" is a car that was moving, drops below 15 % of its usual speed, and is moving again within
// 900 ms: the old per-update animation made every car do that whenever the simulation ran faster or
// slower than one simulated second per update. Checked at playback speeds 1x, 2x and 0.5x.
//
// Usage: node tests/system/smoothness.mjs <url> <email> <password> [seconds per speed, default 12]
// Needs Microsoft Edge or Google Chrome (playwright-core drives the installed browser).
import { chromium } from 'playwright-core';

const [base, email, password, seconds = '12'] = process.argv.slice(2);
if (!base || !email || !password) {
  console.error('Usage: node tests/system/smoothness.mjs <url> <email> <password> [seconds]');
  process.exit(2);
}
const url = base.replace(/\/$/, '');

async function launch() {
  for (const channel of ['msedge', 'chrome', undefined]) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch {
      /* try the next browser */
    }
  }
  throw new Error('No Chromium-based browser found (install Edge or Chrome)');
}

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto(url);
await page.waitForURL('**/login');
await page.getByLabel('Email').fill(email);
await page.getByLabel('Password').fill(password);
await page.getByRole('button', { name: 'Sign in' }).click();
await page.locator('svg.map-svg').waitFor({ timeout: 30_000 });
await page.waitForFunction(() => document.querySelectorAll('svg.map-svg g.car-g').length > 3, null, { timeout: 120_000 });

const setSpeed = (speed) => page.evaluate(async (s) => {
  const csrf = (await (await fetch('/api/auth/me')).json()).csrf;
  const r = await fetch('/api/live/speed', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    body: JSON.stringify({ speed: s }) });
  return r.status;
}, speed);

/** Sample the cars for `ms` and count stalls. Runs in the page. */
const measure = (ms) => page.evaluate(async (duration) => {
  const tracks = new Map();
  const t0 = performance.now();
  await new Promise((resolve) => {
    const tick = (now) => {
      for (const g of document.querySelectorAll('svg.map-svg g.car-g:not(.follow-ring)')) {
        const id = (g.querySelector('title')?.textContent || '').split(' ')[0];
        const r = g.getBoundingClientRect();
        if (!tracks.has(id)) tracks.set(id, []);
        tracks.get(id).push([now, r.x + r.width / 2, r.y + r.height / 2]);
      }
      if (now - t0 < duration) requestAnimationFrame(tick); else resolve();
    };
    requestAnimationFrame(tick);
  });
  let moving = 0;
  let stalls = 0;
  for (const pts of tracks.values()) {
    if (pts.length < 60) continue;
    const sp = [];
    for (let i = 6; i < pts.length; i += 1) {
      const [ta, xa, ya] = pts[i - 6];
      const [tb, xb, yb] = pts[i];
      sp.push([tb, Math.hypot(xb - xa, yb - ya) / ((tb - ta) / 1000)]);
    }
    const med = sp.map((s) => s[1]).sort((a, b) => a - b)[Math.floor(sp.length / 2)];
    if (med < 5) continue; // a car waiting at a light
    moving += 1;
    let slowSince = null;
    for (const [t, v] of sp) {
      if (slowSince == null && v < med * 0.15) slowSince = t;
      else if (slowSince != null && v > med * 0.5) {
        if (t - slowSince < 900) stalls += 1;
        slowSince = null;
      }
    }
  }
  return { cars: tracks.size, moving, stalls };
}, ms);

let failed = 0;
for (const speed of [1, 2, 0.5]) {
  const status = await setSpeed(speed);
  await page.waitForTimeout(4000); // let the playout clock settle on the new pace
  const r = await measure(Number(seconds) * 1000);
  // A real stop at a light is fine; a stall rate above 1 per 10 moving cars is the old stop-and-go
  const ok = status === 202 && r.moving >= 3 && r.stalls <= Math.max(1, Math.floor(r.moving / 10));
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} speed ${speed}x: ${r.moving} moving cars of ${r.cars}, ${r.stalls} stall(s) (speed request ${status})`);
}
await setSpeed(1);
await browser.close();
process.exit(failed ? 1 : 0);
