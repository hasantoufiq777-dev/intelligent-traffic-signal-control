// Run the system tests against a gateway started here, as a separate process (like a deployment):
// real SUMO simulation, a throw-away database and a generated administrator account.
//
//   npm run test:system:local            (needs SUMO_HOME and the .venv from `npm run setup`)
//   npm run test:system:local -- --no-browser   (skip the browser smoothness check)
//
// Steps: build check of client/dist -> start the gateway -> tests/system/system.mjs (API, live feed,
// safety, monitoring) -> start a run -> tests/system/smoothness.mjs (cars move smoothly in the browser)
// -> stop the gateway. Reports go to tests/system/output/. Exit code 0 = everything passed.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'tests', 'system', 'output');
fs.mkdirSync(out, { recursive: true });
const browser = !process.argv.includes('--no-browser');
const win = process.platform === 'win32';
const venv = path.join(root, '.venv', win ? 'Scripts' : 'bin', win ? 'python.exe' : 'python');

if (!process.env.SUMO_HOME) {
  console.error('SUMO_HOME is not set: the system test needs the real SUMO simulation.');
  process.exit(2);
}
if (!fs.existsSync(path.join(root, 'client', 'dist', 'index.html'))) {
  console.log('Building the dashboard (client/dist) ...');
  const b = spawnSync('npm', ['--prefix', 'client', 'run', 'build'], { cwd: root, stdio: 'inherit', shell: win });
  if (b.status !== 0) process.exit(b.status ?? 1);
}

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

const port = await freePort();
const url = `http://127.0.0.1:${port}`;
const email = 'system-test@itsc.local';
const password = `St-${crypto.randomBytes(12).toString('base64url')}`; // generated per run, never stored
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'itsc-system-'));
const env = {
  ...process.env,
  PORT: String(port), HOST: '127.0.0.1', USE_MOCK: 'false', LIVE_LOOP: 'false',
  PYTHON_BIN: fs.existsSync(venv) ? venv : (win ? 'python' : 'python3'),
  DB_PATH: path.join(tmp, 'gateway.db'), ADMIN_EMAIL: email, ADMIN_PASSWORD: password,
  SIM_GUI: 'false', LOG_LEVEL: 'warn', NODE_ENV: 'development', COOKIE_SECURE: 'false',
};
console.log(`Starting the gateway on ${url} (real SUMO, temporary database) ...`);
const gw = spawn(process.execPath, ['src/index.js'], { cwd: path.join(root, 'server'), env, stdio: ['ignore', 'pipe', 'pipe'] });
const log = fs.createWriteStream(path.join(out, 'gateway.log'));
gw.stdout.pipe(log);
gw.stderr.pipe(log);

const stop = async () => {
  if (gw.exitCode != null) return;
  gw.kill('SIGTERM');
  await new Promise((r) => { gw.once('exit', r); setTimeout(r, 12_000); });
  if (gw.exitCode == null) gw.kill('SIGKILL');
};
process.on('SIGINT', async () => { await stop(); process.exit(130); });

// Wait for readiness (the actuator probe)
const t0 = Date.now();
for (;;) {
  try {
    if ((await fetch(`${url}/actuator/health/readiness`)).ok) break;
  } catch {
    /* not up yet */
  }
  if (gw.exitCode != null || Date.now() - t0 > 60_000) {
    console.error('The gateway did not start; see tests/system/output/gateway.log');
    await stop();
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 300));
}

const node = (script, args, extraEnv = {}) => new Promise((resolve) => {
  const p = spawn(process.execPath, [script, ...args], { cwd: root, stdio: 'inherit', env: { ...process.env, ...extraEnv } });
  p.on('exit', (code) => resolve(code ?? 1));
});

let failed = 0;
console.log('\n== System test: API, live feed, safety, monitoring ==');
failed += (await node('tests/system/system.mjs', [url, email, password], { SYSTEM_REPORT: path.join(out, 'system-report.json') })) ? 1 : 0;

if (browser) {
  console.log('\n== System test: smooth car motion in the browser ==');
  // A fresh run for the browser check (the system test stopped its own)
  const login = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url },
    body: JSON.stringify({ email, password }) });
  const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const { csrf } = await login.json();
  const started = await fetch(`${url}/api/live/start`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: url, Cookie: cookie, 'X-CSRF-Token': csrf },
    body: JSON.stringify({ scenario: 'congested', controller: 'level_vanet', network: 'grid2x2', seed: 1 }) });
  if (started.status !== 202) {
    console.log(`FAIL could not start a run for the browser check (${started.status})`);
    failed += 1;
  } else {
    failed += (await node('tests/system/smoothness.mjs', [url, email, password, '10'])) ? 1 : 0;
  }
}

await stop();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} system suite(s) failed` : '\nAll system suites passed');
process.exit(failed ? 1 : 0);
