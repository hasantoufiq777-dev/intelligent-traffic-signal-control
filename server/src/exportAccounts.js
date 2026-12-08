// Write the driver accounts of this database to a file, for ACCOUNTS_IMPORT on another server (see importAccounts.js).
import fs from 'node:fs';
import { loadConfig } from './config.js';
import { openDatabase } from './db.js';
import { exportAccounts, pack } from './importAccounts.js';

const [file] = process.argv.slice(2);
if (!file) {
  console.error('Usage: npm run export-accounts -- <output file>');
  process.exit(2);
}
const db = openDatabase(loadConfig().DB_PATH);
try {
  const data = exportAccounts(db);
  const trips = data.accounts.reduce((n, a) => n + a.trips.length, 0);
  fs.writeFileSync(file, pack(data), { mode: 0o600 });
  console.log(`${data.accounts.length} driver accounts, ${trips} trips. Keep the file secret: it holds password hashes.`);
} finally {
  db.close();
}
