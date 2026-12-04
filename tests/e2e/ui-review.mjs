// Layout review against an isolated gateway and the built client. No existing accounts are changed.
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';

const url = 'http://localhost:4011';
const email = 'ui-review@example.test';
const password = randomUUID();
const realSimulation = process.env.UI_REAL === '1';
const temp = mkdtempSync(join(tmpdir(), 'vanet-ui-'));
const gateway = spawn(process.execPath, ['src/index.js'], {
  cwd: fileURLToPath(new URL('../../server/', import.meta.url)),
  env: { ...process.env, PORT: '4011', HOST: '127.0.0.1', DB_PATH: join(temp, 'review.db'),
    ADMIN_EMAIL: email, ADMIN_PASSWORD: password, USE_MOCK: realSimulation ? 'false' : 'true',
    LIVE_LOOP: realSimulation ? 'false' : 'true',
    PYTHON_BIN: fileURLToPath(new URL('../../.venv/Scripts/python.exe', import.meta.url)), COOKIE_SECURE: 'false' },
  stdio: 'ignore', windowsHide: true,
});
for (let i = 0; i < 40; i++) {
  try { if ((await fetch(url + '/api/health')).ok) break; } catch {}
  await new Promise(resolve => setTimeout(resolve, 250));
}
const out = new URL('../../results/ui-review/', import.meta.url);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: realSimulation ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : [] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const routes = ['/', '/live', '/signals', '/vanet', '/emergency', '/navigation', '/incidents', '/work-zone', '/eco', '/glosa', '/events', '/results', '/ga', '/runs', '/docs', '/demo', '/admin', '/administration', '/account', '/drive', '/trips', '/report', '/profile', '/drivers'];
const checks = [];
try {
  await page.addInitScript(() => { if (!localStorage.getItem('itsc-theme')) localStorage.setItem('itsc-theme', 'light'); });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(url + '/login');
    await page.locator('.auth-card').waitFor();
    await page.screenshot({ path: new URL(`login-${width}.png`, out).pathname.replace(/^\/([A-Z]:)/, '$1'), fullPage: true });
  }
  await page.getByLabel('Email or username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.locator('main').waitFor({ timeout: 15000 });
  await page.getByRole('heading', { name: 'Traffic Overview', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Compare results' }).click();
  await page.locator('.recharts-bar-rectangle').first().waitFor();
  await page.locator('.recharts-bar-rectangle').first().hover();
  await page.locator('.chart-tooltip').waitFor();
  if (await page.locator('.traffic-metric').count() !== 4) errors.push('Expected four dashboard metrics');
  await page.getByLabel('Metric', { exact: true }).selectOption('throughput_veh_per_hr');
  await page.getByLabel('Time range', { exact: true }).selectOption('1');
  await page.getByText('No measured results for this metric and time range.', { exact: false }).waitFor();
  await page.getByLabel('Time range', { exact: true }).selectOption('evaluated');
  await page.locator('.recharts-bar-rectangle').first().waitFor();
  if (realSimulation) {
    await page.getByRole('button', { name: 'Start new run', exact: true }).click();
    await page.getByRole('button', { name: 'Pause simulation', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Live trends', exact: true }).click();
    const map = page.locator('svg.map-svg');
    await map.locator('g.car-g').first().waitFor({ timeout: 30000 });
    const chartTime = page.getByTestId('live-chart-time');
    await chartTime.waitFor();
    const readRunId = () => page.evaluate(async () => (await (await fetch('/api/live/status')).json()).entry?.run_id);
    const runId = await readRunId();
    if (!runId) throw new Error('No run ID after starting from the dashboard');
    await page.getByRole('button', { name: 'Pause simulation', exact: true }).click();
    await page.getByRole('button', { name: 'Resume simulation', exact: true }).waitFor();
    await page.waitForTimeout(1500);
    const pausedAt = await chartTime.textContent();
    await page.waitForTimeout(1500);
    if (pausedAt !== await chartTime.textContent()) errors.push('Simulation time advanced while paused');
    await page.getByRole('button', { name: 'Resume simulation', exact: true }).click();
    await page.getByRole('button', { name: 'Pause simulation', exact: true }).waitFor();
    const beforeChart = await chartTime.textContent();
    await page.waitForFunction(before => document.querySelector('[data-testid="live-chart-time"]')?.textContent !== before, beforeChart);
    if (await readRunId() !== runId || parseFloat(await chartTime.textContent()) <= parseFloat(pausedAt)) {
      errors.push('Simulation did not continue from the paused point in the same run');
    }
    await page.getByLabel('Live metric').selectOption('queues');
    await page.getByLabel('Simulation window').selectOption('30');
    await page.getByRole('button', { name: 'View average waiting time trend' }).click();
    if (await page.getByLabel('Live metric').inputValue() !== 'waiting') errors.push('Metric shortcut did not select waiting time');
    const frameBefore = await map.locator('g.car-g').evaluateAll(cars => cars.map(car => car.getAttribute('transform')).join('|'));
    await page.waitForFunction(before => {
      const frame = [...document.querySelectorAll('svg.map-svg g.car-g')].map(car => car.getAttribute('transform')).join('|');
      return frame && frame !== before;
    }, frameBefore);
    await page.getByLabel('Current intersection').selectOption('J0');
    await page.locator('.map-selection').getByText('Junction J0', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Inspect details', exact: true }).click();
    if (!await page.locator('#tab-junction').evaluate(element => element === document.activeElement)) errors.push('Inspect details did not focus the junction tab');
    await page.locator('#side-tabpanel').getByText('J0', { exact: true }).first().waitFor();
    const decisions = page.locator('.signal-decisions');
    if (await decisions.count()) {
      if (await decisions.getAttribute('open') !== null) errors.push('Signal decisions should start collapsed on the dashboard');
      await decisions.locator('summary').click();
      await decisions.locator('li').first().waitFor();
    }
    console.log('Real SUMO run started from the dashboard, rendered moving vehicles and selected J0');
    await page.goto(url + '/drive');
    await page.getByRole('heading', { name: 'Plan your trip' }).waitFor();
    const history = page.locator('.drive-head').getByRole('link', { name: 'My trips' });
    await history.waitFor();
    await page.getByRole('button', { name: 'Start driving' }).click();
    await page.getByRole('heading', { name: 'Driving dashboard' }).waitFor();
    await page.getByRole('button', { name: /Faster/ }).waitFor();
    await page.getByRole('button', { name: 'Show 3D road view' }).click();
    const roadView = page.locator('#drive-road-view');
    await roadView.locator('canvas').waitFor();
    await roadView.getByRole('img', { name: /Driver perspective of/ }).waitFor();
    await roadView.locator('.driver-hud').waitFor();
    await roadView.getByRole('button', { name: 'Behind the vehicle' }).click();
    if (await roadView.getByRole('button', { name: 'Behind the vehicle' }).getAttribute('aria-pressed') !== 'true') {
      errors.push('3D road view did not switch to the chase camera');
    }
    await page.waitForTimeout(650); // allow the chase camera transition to settle before capture
    await roadView.screenshot({ path: fileURLToPath(new URL('my-drive-3d.png', out)) });
    await page.getByRole('button', { name: 'Hide 3D road view' }).click();
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) errors.push('Mobile driving dashboard overflows');
    await page.getByRole('button', { name: 'Hand the car back' }).click();
    await page.getByRole('heading', { name: 'Trip summary' }).waitFor();
    console.log('Mobile trip planner, driving dashboard and trip summary rendered with real SUMO');
  }
  for (const width of (process.env.UI_WIDTHS || '1440,1024,768,390,360').split(',').map(Number)) {
    await page.setViewportSize({ width, height: 1000 });
    for (const route of routes) {
      await page.goto(url + route);
      await page.locator('main').waitFor();
      await page.waitForTimeout(450);
      const result = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - innerWidth,
        heading: document.querySelector('h1')?.textContent,
        loading: !!document.querySelector('.skeleton-page'),
      }));
      checks.push({ route, width, ...result });
      if (result.overflow > 0 || result.loading) errors.push(`${route} at ${width}: ${JSON.stringify(result)}`);
      if (route === '/' && [1440, 390].includes(width)) {
        const layout = await page.evaluate(async () => {
          await document.fonts.ready;
          const chart = document.querySelector('.traffic-analytics').getBoundingClientRect();
          const map = document.querySelector('.dashboard-main .map-card').getBoundingClientRect();
          return { sidebar: getComputedStyle(document.querySelector('.sidebar')).backgroundColor,
            page: getComputedStyle(document.body).backgroundColor,
            analyticsBelow: chart.top >= map.bottom,
            sameWidth: Math.abs(map.width - chart.width) < 2,
            mapBeforeMetrics: !!(document.querySelector('.map-card').compareDocumentPosition(document.querySelector('.traffic-metrics')) & Node.DOCUMENT_POSITION_FOLLOWING),
            mapHeight: document.querySelector('.map-card .map-svg')?.getBoundingClientRect().height,
            font: document.fonts.check('16px Inter') };
        });
        if (layout.sidebar !== 'rgb(220, 232, 242)' || layout.page !== 'rgb(237, 243, 248)' || !layout.font
          || !layout.analyticsBelow || !layout.sameWidth || layout.mapBeforeMetrics !== (width === 390)
          || (layout.mapHeight != null && layout.mapHeight < (width === 1440 ? 480 : 340))) errors.push(`Dashboard specification at ${width}px: ${JSON.stringify(layout)}`);
      }
      if ([1440, 390].includes(width)) await page.screenshot({ path: new URL(`${route.replaceAll('/', '') || 'home'}-${width}.png`, out).pathname.replace(/^\/([A-Z]:)/, '$1'), fullPage: true });
    }
    console.log(`Reviewed ${routes.length} pages at ${width}px`);
  }
  await page.setViewportSize({ width: 390, height: 900 });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('link', { name: 'Work zone', exact: true }).click();
  await page.waitForTimeout(300);
  if (await page.locator('.shell.drawer-open').count()) errors.push('Mobile navigation did not close');
  await page.evaluate(() => localStorage.setItem('itsc-theme', 'dark'));
  await page.reload();
  await page.locator('#zr-h').waitFor();
  if (await page.evaluate(() => document.documentElement.dataset.theme) !== 'light') errors.push('Old theme preference overrode the required light palette');
  await page.waitForTimeout(400);
  await page.screenshot({ path: new URL('work-zone-light.png', out).pathname.replace(/^\/([A-Z]:)/, '$1'), fullPage: true });
} finally {
  await browser.close();
  gateway.kill();
  writeFileSync(new URL(realSimulation ? 'review-sumo.json' : 'review.json', out), JSON.stringify({ checks, errors }, null, 2));
}
console.log(JSON.stringify({ checked: checks.length, errors }));
if (errors.length) process.exitCode = 1;
