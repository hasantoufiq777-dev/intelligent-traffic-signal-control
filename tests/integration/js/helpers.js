// Shared set-up for the integration tests: a gateway on a free port with the mock simulation and an
// in-memory database, plus a signed-in administrator. Reuses the gateway's own test helpers.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGateway } from '../../../server/src/app.js';
import { adminSession, connect, TEST_ENV } from '../../../server/test/helpers.js';

export { connect };

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../..');

/** Python for the mock simulation: the project's venv if present, else the system interpreter. */
export function pythonBin() {
  const win = path.join(ROOT, '.venv', 'Scripts', 'python.exe');
  const nix = path.join(ROOT, '.venv', 'bin', 'python');
  if (fs.existsSync(win)) return win;
  if (fs.existsSync(nix)) return nix;
  return process.platform === 'win32' ? 'python' : 'python3';
}

export async function startGateway(overrides = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'itsc-int-'));
  const gw = createGateway({
    USE_MOCK: 'true',
    ...TEST_ENV,
    PYTHON_BIN: pythonBin(),
    LIVE_LOOP: 'false',
    DB_PATH: ':memory:',
    MOCK_STEP_DELAY: '0.05',
    MOCK_MAX_STEPS: '60',
    STATE_INTERVAL_MS: '200',
    VIEWER_BROADCAST_MS: '100',
    CRASH_RETRY_MS: '200',
    PLAYLIST_PATH: path.join(tmp, 'none.json'),
    SUMMARY_PATH: path.join(tmp, 'summary.json'),
    LOG_LEVEL: 'silent',
    HOST: '127.0.0.1',
    PORT: '0',
    ...overrides,
  });
  const addr = await gw.listen();
  const url = `http://127.0.0.1:${addr.port}`;
  const admin = await adminSession(gw);
  return { gw, url, admin, tmp };
}

export async function waitFor(pred, timeoutMs = 20_000, stepMs = 50, what = 'condition') {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await pred()) return true;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error(`timed out waiting for ${what}`);
}

export const RUN = { scenario: 'normal', controller: 'fixed', nav: 'none', seed: 1, penetration: 0.5, loss: 0, relay: 'off' };
