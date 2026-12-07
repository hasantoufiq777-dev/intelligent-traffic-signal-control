// Recovery from a full disk. SQLite cannot even delete rows on a disk without free space (a delete first
// writes to the log file), so old state samples could never be removed again. At start-up this builds a
// small copy without the state samples in the temporary folder, checks it, and puts it in place.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const MIN_FREE_BYTES = 20e6;
const q = (name) => `"${name.replaceAll('"', '""')}"`;
const remove = (file) => fs.rmSync(file, { force: true });

function writeSynced(from, to) {
  fs.copyFileSync(from, to);
  const fd = fs.openSync(to, 'r+');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

/** Put a finished copy in place. The old log file must go first: it belongs to the old database. */
function install(dbPath, ready) {
  remove(`${dbPath}-wal`);
  remove(`${dbPath}-shm`);
  fs.renameSync(ready, dbPath);
}

/** Copy every table except the rows of state_samples into a new file. Returns the number of samples left out. */
export function copyWithoutSamples(dbPath, target) {
  const out = new Database(target);
  try {
    out.prepare('ATTACH ? AS src').run(dbPath);
    out.pragma('src.locking_mode = EXCLUSIVE'); // no -shm file, which a full disk might not have room for
    const objects = out.prepare("SELECT type, name, sql FROM src.sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").all();
    const tables = objects.filter((o) => o.type === 'table').map((o) => o.name);
    out.pragma('foreign_keys = OFF');
    out.transaction(() => {
      for (const o of objects.filter((x) => x.type === 'table')) out.exec(o.sql);
      for (const t of tables) if (t !== 'state_samples') out.exec(`INSERT INTO main.${q(t)} SELECT * FROM src.${q(t)}`);
      out.exec('DELETE FROM main.sqlite_sequence; INSERT INTO main.sqlite_sequence SELECT * FROM src.sqlite_sequence');
      for (const o of objects.filter((x) => x.type !== 'table')) out.exec(o.sql);
    })();
    const count = (schema, t) => out.prepare(`SELECT COUNT(*) AS n FROM ${schema}.${q(t)}`).get().n;
    for (const t of tables) {
      if (t !== 'state_samples' && count('main', t) !== count('src', t)) throw new Error(`table ${t} was not copied completely`);
    }
    if (out.pragma('main.integrity_check', { simple: true }) !== 'ok') throw new Error('the copy is damaged');
    return count('src', 'state_samples');
  } finally {
    out.close();
  }
}

/** Call before the database is opened. Returns true if the database was rebuilt. */
export function repairFullDisk(dbPath, log, freeBytes = null) {
  if (dbPath === ':memory:') return false;
  const ready = `${dbPath}.compact`;
  if (fs.existsSync(ready)) { // a repair was interrupted after its copy was complete
    install(dbPath, ready);
    log.warn('Finished an interrupted database repair');
    return true;
  }
  if (!fs.existsSync(dbPath)) return false;
  const disk = fs.statfsSync(path.dirname(dbPath));
  if ((freeBytes ?? disk.bavail * disk.bsize) >= MIN_FREE_BYTES) return false;

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'itsc-db-'));
  const copy = path.join(dir, 'gateway.db');
  const part = `${ready}.part`;
  let keepCopy = false;
  try {
    log.warn('The database disk is full: rebuilding the database without its state samples');
    const samples = copyWithoutSamples(dbPath, copy);
    if (!samples) {
      log.warn('The database holds no state samples, so nothing can be freed');
      return false;
    }
    try {
      writeSynced(copy, part);
    } catch (err) {
      if (err.code !== 'ENOSPC') throw err;
      // No room for both files: the checked copy replaces the old one directly
      keepCopy = true;
      remove(part);
      remove(`${dbPath}-wal`);
      remove(`${dbPath}-shm`);
      remove(dbPath);
      writeSynced(copy, part);
      keepCopy = false;
    }
    fs.renameSync(part, ready);
    install(dbPath, ready);
    log.warn(`Database repaired: removed ${samples} state samples; accounts, runs, results, events and trips are kept`);
    return true;
  } catch (err) {
    log.error(`Database repair failed${keepCopy ? ` (the complete copy is in ${copy})` : ''}:`, err.message);
    if (keepCopy) throw err; // never continue with a new, empty database
    remove(part);
    return false;
  } finally {
    if (!keepCopy) fs.rmSync(dir, { recursive: true, force: true });
  }
}
