// Driver accounts and their cars. Every account has one registered car whose id in the simulation
// is the account's username (user1 drives the car "user1"). Accounts made before usernames existed
// get one from their email the first time their car is needed.
import crypto from 'node:crypto';

export const USERNAME_RE = /^[a-z][a-z0-9_-]{1,31}$/;
// Car colours for the profile pages (the simulation draws every driven car in its own colour)
const COLOURS = ['#2563eb', '#7c3aed', '#0d9488', '#d97706', '#db2777', '#059669', '#0891b2', '#ea580c', '#4f46e5', '#65a30d'];
const MODELS = ['Compact hatchback', 'Family saloon', 'City car', 'Estate', 'Crossover'];

/** A free username from a wish (an email's local part, a name): lowercase, safe characters, numbered when taken. */
export function freeUsername(db, wish) {
  let base = String(wish ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '').replace(/^[^a-z]+/, '').slice(0, 28);
  if (base.length < 2) base = 'driver';
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? base : `${base}${n}`;
    if (!db.getUserByUsername(candidate)) return candidate;
  }
}

/** The account's car, registered now (with a username for the account) if it has none yet. */
export function ensureCar(db, userOrId) {
  const user = db.getUserById(typeof userOrId === 'object' ? userOrId.id : userOrId);
  if (!user) return null;
  const existing = db.getCarOf(user.id);
  if (existing) return existing;
  let { username } = user;
  if (!username) {
    username = freeUsername(db, user.email.split('@')[0]);
    db.setUsername(user.id, username);
  }
  db.createCar({
    user_id: user.id,
    vid: username,
    plate: `VT-${String(user.id).padStart(4, '0')}`,
    model: MODELS[user.id % MODELS.length],
    colour: COLOURS[user.id % COLOURS.length],
  });
  return db.getCarOf(user.id);
}

const randomPassword = () => crypto.randomBytes(12).toString('base64url'); // 16 characters

/**
 * Make sure the driver accounts user1 … user<count> exist, each with a car of the same name.
 * Returns every account in the range; the password is only known (and returned) for the new ones.
 */
export async function createFleet(db, { count, password, domain, hashPassword }) {
  const out = [];
  for (let n = 1; n <= count; n += 1) {
    const username = `user${n}`;
    const found = db.getUserByUsername(username);
    if (found) {
      ensureCar(db, found);
      out.push({ id: found.id, username, email: found.email, created: false });
      continue;
    }
    let email = `${username}@${domain}`;
    if (db.getUserByEmail(email)) email = `${username}.driver@${domain}`;
    const secret = password || randomPassword();
    const id = db.createUser({ email, name: `User ${n}`, password_hash: await hashPassword(secret), role: 'VIEWER' });
    db.setUsername(id, username);
    ensureCar(db, id);
    out.push({ id, username, email, password: secret, created: true });
  }
  return out;
}
