import { one, run } from './db.js';

// No I, L, O, 0, 1: easy to read off a phone and to type.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const COOKIE = 'ta_s';
const DAY = 86400000;
const CUSTOMER_SESSION = 365 * DAY;
const ADMIN_SESSION = 30 * DAY;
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
  const s = await one(db,
    `SELECT s.customer_id, s.is_admin, c.name, c.disabled
       FROM sessions s LEFT JOIN customers c ON c.id = s.customer_id
      WHERE s.token_hash=? AND s.expires_at>?`, await sha256(t), Date.now());
  if (!s) return null;
  if (s.is_admin) return { admin: true };
  if (!s.customer_id || s.disabled) return null;
  return { admin: false, customerId: s.customer_id, name: s.name };
}

async function startSession(db, customerId, isAdmin) {
  const t = token();
  const ttl = isAdmin ? ADMIN_SESSION : CUSTOMER_SESSION;
  await run(db, 'INSERT INTO sessions(token_hash,customer_id,is_admin,expires_at) VALUES(?,?,?,?)',
    await sha256(t), customerId, isAdmin ? 1 : 0, Date.now() + ttl);
  return `${COOKIE}=${t}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(ttl / 1000)}`;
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

// Returns { cookie } on success, { status, error } otherwise.
export async function loginCustomer(db, ip, code) {
  if (await tooManyFails(db, ip)) return { status: 429, error: 'Too many attempts. Try again in 15 minutes.' };
  const c = normalizeCode(code);
  const row = c.length === 10 ? await one(db, 'SELECT id, disabled FROM customers WHERE code_hash=?', await sha256(c)) : null;
  if (!row || row.disabled) { await fail(db, ip); return { status: 401, error: 'Code not valid.' }; }
  return { cookie: await startSession(db, row.id, false) };
}

export async function loginAdmin(db, ip, code, adminCode) {
  if (!adminCode) return { status: 500, error: 'ADMIN_CODE is not set in the Cloudflare project.' };
  if (await tooManyFails(db, ip)) return { status: 429, error: 'Too many attempts. Try again in 15 minutes.' };
  // Compare hashes so the comparison time does not depend on the code.
  if (await sha256(String(code || '')) !== await sha256(adminCode)) { await fail(db, ip); return { status: 401, error: 'Code not valid.' }; }
  return { cookie: await startSession(db, null, true) };
}

export async function codeHash(code) {
  return sha256(normalizeCode(code));
}
