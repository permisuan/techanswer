import { one, run } from './db.js';

// No I, L, O, 0, 1: easy to read off a phone and to type.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const COOKIE = 'ta_s';
const DAY = 86400000;
// Sessions slide: each day a device is used moves its expiry forward, so only
// devices left unused this long are logged out.
const CUSTOMER_SESSION = 180 * DAY;
const ADMIN_SESSION = 30 * DAY;
// Devices per customer or expert: max_devices, changed by the owner in steps.
export const DEVICE_STEP = 5;
export const MIN_DEVICES = 5;
export const MAX_DEVICES = 100;
const FAIL_WINDOW = 15 * 60000;
const FAIL_LIMIT = 10;

const enc = new TextEncoder();

export async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function randomString(n) {
  const out = [];
  while (out.length < n) {
    for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) {
      // Rejection sampling keeps every character equally likely.
      if (b < 248 && out.length < n) out.push(ALPHABET[b % 31]);
    }
  }
  return out.join('');
}

// Login code shown to the owner: XXXXX-XXXXX (about 50 bits).
export function newLoginCode() {
  const s = randomString(10);
  return s.slice(0, 5) + '-' + s.slice(5);
}

export function normalizeCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function token() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function cookieValue(request) {
  const c = request.headers.get('Cookie') || '';
  const m = c.match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([^;]+)'));
  return m ? m[1] : null;
}

export async function getSession(request, db) {
  const t = cookieValue(request);
  if (!t) return null;
  const hash = await sha256(t), now = Date.now();
  const s = await one(db,
    `SELECT s.customer_id, s.expert_id, s.is_admin, s.last_seen_at, c.name, c.disabled, e.name AS expert_name, e.disabled AS expert_disabled
       FROM sessions s LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN experts e ON e.id = s.expert_id
      WHERE s.token_hash=? AND s.expires_at>?`, hash, now);
  if (!s) return null;
  const expert = !s.is_admin && s.expert_id;
  if (expert ? (!s.expert_name || s.expert_disabled) : !s.is_admin && (!s.customer_id || s.name == null || s.disabled)) return null;
  // At most once a day: move the expiry forward and renew the cookie with it.
  let refresh = null;
  if (!s.last_seen_at || now - s.last_seen_at > DAY) {
    const ttl = s.is_admin ? ADMIN_SESSION : CUSTOMER_SESSION;
    await run(db, 'UPDATE sessions SET last_seen_at=?, expires_at=? WHERE token_hash=?', now, now + ttl, hash);
    refresh = cookie(t, ttl);
  }
  if (s.is_admin) return { admin: true, role: 'admin', refresh };
  if (expert) return { admin: false, expert: true, role: 'expert', expertId: s.expert_id, name: s.expert_name, refresh };
  return { admin: false, role: 'customer', customerId: s.customer_id, name: s.name, refresh };
}

const cookie = (t, ttl) => `${COOKIE}=${t}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(ttl / 1000)}`;

// who: { customerId } | { expertId } | { admin: true }
async function startSession(db, who, device = '') {
  const t = token(), now = Date.now();
  const ttl = who.admin ? ADMIN_SESSION : CUSTOMER_SESSION;
  await run(db, 'DELETE FROM sessions WHERE expires_at<?', now);
  await run(db, 'INSERT INTO sessions(token_hash,customer_id,expert_id,is_admin,expires_at,device,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?,?)',
    await sha256(t), who.customerId || null, who.expertId || null, who.admin ? 1 : 0, now + ttl, device, now, now);
  return cookie(t, ttl);
}

export async function endSession(request, db) {
  const t = cookieValue(request);
  if (t) await run(db, 'DELETE FROM sessions WHERE token_hash=?', await sha256(t));
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

async function tooManyFails(db, ip) {
  const now = Date.now();
  await run(db, 'DELETE FROM login_fail WHERE at<?', now - FAIL_WINDOW);
  const r = await one(db, 'SELECT COUNT(*) n FROM login_fail WHERE ip=? AND at>?', ip, now - FAIL_WINDOW);
  return r.n >= FAIL_LIMIT;
}

const fail = (db, ip) => run(db, 'INSERT INTO login_fail(ip,at) VALUES(?,?)', ip, Date.now());

// One code per customer or expert (the code says which), used on up to
// max_devices named devices. Returns { cookie, role } on success,
// { status, error } otherwise.
export async function loginCode(db, ip, code, device) {
  if (await tooManyFails(db, ip)) return { status: 429, error: 'Too many attempts. Try again in 15 minutes.' };
  const c = normalizeCode(code);
  const hash = c.length === 10 ? await sha256(c) : null;
  let role = 'customer';
  let row = hash && await one(db, 'SELECT id, disabled, max_devices FROM customers WHERE code_hash=?', hash);
  if (!row && hash) { row = await one(db, 'SELECT id, disabled, max_devices FROM experts WHERE code_hash=?', hash); role = 'expert'; }
  if (!row || row.disabled) { await fail(db, ip); return { status: 401, error: 'Code not valid.' }; }
  device = String(device ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!device) return { status: 400, error: 'Enter a device name.' };
  // A valid code over the limit is not a failed login: no rate-limit entry.
  const col = role === 'expert' ? 'expert_id' : 'customer_id';
  const n = await one(db, `SELECT COUNT(*) n FROM sessions WHERE ${col}=? AND is_admin=0 AND expires_at>?`, row.id, Date.now());
  if (n.n >= row.max_devices) return { status: 403, error: `Device limit reached (${row.max_devices}). Ask the mechanic to remove a device.` };
  return { cookie: await startSession(db, role === 'expert' ? { expertId: row.id } : { customerId: row.id }, device), role };
}

// A new code that no customer or expert has. Returns { code, hash }.
export async function newUniqueCode(db) {
  for (;;) {
    const code = newLoginCode(), hash = await codeHash(code);
    const taken = await one(db, 'SELECT 1 FROM customers WHERE code_hash=?1 UNION ALL SELECT 1 FROM experts WHERE code_hash=?1', hash);
    if (!taken) return { code, hash };
  }
}

export async function loginAdmin(db, ip, code, adminCode) {
  if (!adminCode) return { status: 500, error: 'ADMIN_CODE is not set in the Cloudflare project.' };
  if (await tooManyFails(db, ip)) return { status: 429, error: 'Too many attempts. Try again in 15 minutes.' };
  // Compare hashes so the comparison time does not depend on the code.
  if (await sha256(String(code || '')) !== await sha256(adminCode)) { await fail(db, ip); return { status: 401, error: 'Code not valid.' }; }
  return { cookie: await startSession(db, { admin: true }) };
}

export async function codeHash(code) {
  return sha256(normalizeCode(code));
}
