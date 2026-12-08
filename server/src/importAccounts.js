// One-time transfer of driver accounts between two databases (for example this computer -> the cloud server).
//   npm run export-accounts -- <output file>   writes the driver accounts of DB_PATH as one line of text
//   ACCOUNTS_IMPORT=<that line>                adds the missing ones at the next start; remove it afterwards
// The text holds password hashes: treat it as a secret. Existing accounts are never changed, and every
// imported account is a driver (VIEWER), never an administrator.
import zlib from 'node:zlib';
import { z } from 'zod';
import { ensureCar, USERNAME_RE } from './fleet.js';

const text = z.string().max(200);
const Run = z.object({ id: text, scenario: text, controller: text }).catchall(z.union([z.string(), z.number(), z.null()]));
const Trip = z.object({ vid: text.nullable(), from_edge: text, to_edge: text, status: text, reason: text.nullable(),
  report: z.string().max(20_000).nullable(), started_at: text, ended_at: text.nullable(), run: Run }).strict();
const Account = z.object({ id: z.number().int().positive(), username: z.string().regex(USERNAME_RE), email: z.string().email(),
  name: z.string().min(1).max(80), password_hash: z.string().startsWith('$').max(300), created_at: text, trips: z.array(Trip) }).strict();
const Data = z.object({ accounts: z.array(Account).max(500) }).strict();

export const pack = (data) => zlib.gzipSync(JSON.stringify(data), { level: 9 }).toString('base64');
const unpack = (line) => Data.parse(JSON.parse(zlib.gunzipSync(Buffer.from(line, 'base64'), { maxOutputLength: 20e6 }).toString('utf8')));

/** Driver accounts with a username, and their ended trips with the runs those belong to. */
export function exportAccounts(db) {
  const trips = db.raw.prepare(`SELECT run_id, vid, from_edge, to_edge, status, reason, report, started_at, ended_at
    FROM driver_trips WHERE user_id = ? AND status <> 'driving' ORDER BY id`);
  const accounts = db.raw.prepare(`SELECT id, username, email, name, password_hash, created_at FROM users
    WHERE role = 'VIEWER' AND status = 'active' AND username IS NOT NULL ORDER BY id`).all();
  return {
    accounts: accounts.map((a) => ({
      ...a,
      trips: trips.all(a.id).map(({ run_id: runId, ...trip }) => {
        const run = { ...db.raw.prepare('SELECT * FROM runs WHERE id = ?').get(runId) };
        delete run.started_by; // an account id of this database, meaningless in another one
        return { ...trip, run };
      }),
    })),
  };
}

/** Add the accounts that do not exist yet, all or none. Returns the usernames added and skipped. */
export function importAccounts(db, line) {
  const { accounts } = unpack(line);
  const runColumns = db.raw.prepare('PRAGMA table_info(runs)').all().map((c) => c.name).filter((c) => c !== 'started_by');
  const insertUser = db.raw.prepare(`INSERT INTO users (id, email, username, name, password_hash, role, created_at, updated_at)
    VALUES (@id, @email, @username, @name, @password_hash, 'VIEWER', @created_at, @updated_at)`);
  const insertTrip = db.raw.prepare(`INSERT INTO driver_trips
    (run_id, vid, from_edge, to_edge, status, reason, report, started_at, ended_at, user_id)
    VALUES (@run_id, @vid, @from_edge, @to_edge, @status, @reason, @report, @started_at, @ended_at, @user_id)`);
  const added = [];
  const skipped = [];
  let trips = 0;
  db.raw.transaction(() => {
    for (const { trips: theirs, ...account } of accounts) {
      if (db.getUserByEmail(account.email) || db.getUserByUsername(account.username)) {
        skipped.push(account.username);
        continue;
      }
      // Keep the account number when it is free: the car's plate, model and colour follow from it
      const id = Number(insertUser.run({ ...account, id: db.getUserById(account.id) ? null : account.id,
        updated_at: new Date().toISOString() }).lastInsertRowid);
      ensureCar(db, id);
      for (const { run, ...trip } of theirs) {
        const cols = runColumns.filter((c) => c in run);
        db.raw.prepare(`INSERT OR IGNORE INTO runs (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`).run(run);
        insertTrip.run({ ...trip, run_id: run.id, user_id: id });
        trips += 1;
      }
      added.push(account.username);
    }
    if (added.length) db.audit({ action: 'accounts_import', detail: `${added.length} driver accounts, ${trips} trips` });
  })();
  return { added, skipped, trips };
}

/** Start-up step: import when ACCOUNTS_IMPORT is set. A bad value is logged and never stops the gateway. */
export function importFromEnv(db, line, log) {
  if (!line) return;
  try {
    const before = db.countUsers();
    const { added, skipped, trips } = importAccounts(db, line);
    const names = skipped.length ? ` (${skipped.join(', ')})` : '';
    log.info(`Accounts import: ${added.length} added with ${trips} trips, ${skipped.length} already there${names}; `
      + `accounts ${before} -> ${db.countUsers()}. Remove ACCOUNTS_IMPORT now.`);
  } catch (err) {
    log.error(`Accounts import failed, nothing was changed: ${err instanceof z.ZodError ? 'unexpected content' : err.message}`);
  }
}
