import { ensureSchema, all, one, run } from '../../server/db.js';
import { getSession, endSession, loginCustomer, loginAdmin, newLoginCode, codeHash, DEVICE_STEP, MIN_DEVICES, MAX_DEVICES } from '../../server/auth.js';
import { notify, pushEndpointAllowed, vapidKeys } from '../../server/push.js';
import { MAX_PHOTO_BYTES, imageType, putPhoto, getPhoto, deletePhotos } from '../../server/photos.js';

const STATUSES = ['new', 'reviewing', 'waiting', 'scheduled', 'done', 'closed'];
const STATUS_TEXT = { new: 'New', reviewing: 'Reviewing', waiting: 'Waiting on customer', scheduled: 'Scheduled', done: 'Done', closed: 'Closed' };
const DRAFT_TTL = 7 * 86400000;
const MAX_PHOTOS = 40;

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
const err = (status, error) => json({ error }, status);
const str = (v, max) => String(v ?? '').slice(0, max).trim();

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// ---- routing --------------------------------------------------------------

const routes = [];
const on = (method, pattern, handler, auth = 'customer') => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, auth });
};

export async function onRequest(ctx) {
  const { request, env } = ctx;
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '') || '/';
  if (!env.DB) return err(500, 'The D1 binding DB is missing in the Cloudflare project settings.');
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.headers.get('Origin') !== url.origin) {
    return err(403, 'Bad origin.');
  }
  const route = routes.find(r => r.method === request.method && r.re.test(path));
  if (!route) return err(404, 'Not found.');
  const p = {};
  route.re.exec(path).slice(1).forEach((v, i) => { p[route.keys[i]] = decodeURIComponent(v); });
  try {
    await ensureSchema(env.DB);
    const s = route.auth === 'none' ? null : await getSession(request, env.DB);
    if (route.auth === 'customer' && (!s || s.admin)) return err(401, 'Not logged in.');
    if (route.auth === 'admin' && (!s || !s.admin)) return err(401, 'Not logged in.');
    if (route.auth === 'any' && !s) return err(401, 'Not logged in.');
    const res = await route.handler({ ctx, request, env, db: env.DB, url, p, s });
    if (s && s.refresh) res.headers.append('Set-Cookie', s.refresh);
    return res;
  } catch (e) {
    if (e instanceof HttpError) return err(e.status, e.message);
    console.log('error', request.method, path, e && e.stack || String(e));
    return err(500, 'Server error.');
  }
}

const body = async request => { try { return await request.json(); } catch { throw new HttpError(400, 'Bad request.'); } };
const ip = request => request.headers.get('CF-Connecting-IP') || 'local';
const later = (ctx, promise) => ctx.waitUntil(promise.catch(e => console.log('background', String(e))));

// ---- login ------------------------------------------------------------------

on('POST', '/login', async ({ ctx, request, db, url }) => {
  const b = await body(request);
  const r = await loginCustomer(db, ip(request), b.code, b.device);
  if (!r.cookie) return err(r.status, r.error);
  later(ctx, notify(db, url.origin, { admin: true })); // "New device" for the owner
  return json({ ok: true }, 200, { 'Set-Cookie': r.cookie });
}, 'none');

on('POST', '/admin/login', async ({ request, db, env }) => {
  const r = await loginAdmin(db, ip(request), (await body(request)).code, env.ADMIN_CODE);
  return r.cookie ? json({ ok: true }, 200, { 'Set-Cookie': r.cookie }) : err(r.status, r.error);
}, 'none');

on('POST', '/logout', async ({ request, db }) => json({ ok: true }, 200, { 'Set-Cookie': await endSession(request, db) }), 'none');

on('GET', '/me', async ({ s }) => json(s.admin ? { admin: true } : { admin: false, name: s.name }), 'any');

// ---- tickets: shared --------------------------------------------------------

async function loadTicket(db, id, s) {
  const t = await one(db,
    `SELECT t.*, c.name AS customer_name, c.phone AS customer_phone, c.email AS customer_email
       FROM tickets t JOIN customers c ON c.id = t.customer_id WHERE t.id=?`, Number(id) || 0);
  if (!t) throw new HttpError(404, 'Not found.');
  if (s.admin ? t.status === 'draft' : t.customer_id !== s.customerId) throw new HttpError(404, 'Not found.');
  return t;
}

async function ticketDetail(db, t, s) {
  const [codes, messages, photos] = await Promise.all([
    all(db, 'SELECT id, make, spn, fmi, dtc, description, applies_to FROM ticket_codes WHERE ticket_id=? ORDER BY id', t.id),
    all(db, 'SELECT id, sender, kind, body, created_at FROM messages WHERE ticket_id=? ORDER BY id', t.id),
    all(db, 'SELECT id, message_id, sender, created_at FROM photos WHERE ticket_id=? ORDER BY id', t.id),
  ]);
  const ticket = { ...t };
  if (!s.admin) { delete ticket.customer_phone; delete ticket.customer_email; }
  return { ticket, codes, messages, photos };
}

function mustBeDraft(t) { if (t.status !== 'draft') throw new HttpError(409, 'Already sent.'); }

on('GET', '/tickets/:id', async ({ db, p, s }) => json(await ticketDetail(db, await loadTicket(db, p.id, s), s)), 'any');

// Returns the stored row: { id, sender, kind, body, created_at } (+ photoId).
// A photo message and its photo row are written in one batch, so a chat poll
// never sees the message without its photo.
async function addMessage(ctx, db, origin, t, s, text, kind = 'text', photo = null) {
  const now = Date.now();
  const sender = s.admin ? 'mechanic' : 'customer';
  const stmts = [db.prepare('INSERT INTO messages(ticket_id,sender,kind,body,created_at) VALUES(?,?,?,?,?)').bind(t.id, sender, kind, text, now)];
  if (photo) stmts.push(db.prepare('INSERT INTO photos(ticket_id,message_id,sender,r2_key,content_type,bytes,created_at) VALUES(?,last_insert_rowid(),?,?,?,?,?)')
    .bind(t.id, sender, photo.key, photo.type, photo.bytes, now));
  stmts.push(db.prepare(`UPDATE tickets SET updated_at=?, ${s.admin ? 'last_mechanic_at' : 'last_customer_at'}=? WHERE id=?`).bind(now, now, t.id));
  const r = await db.batch(stmts);
  later(ctx, notify(db, origin, s.admin ? { customerId: t.customer_id } : { admin: true }));
  return { id: r[0].meta.last_row_id, sender, kind, body: text, created_at: now, photoId: photo ? r[1].meta.last_row_id : null };
}

// Live chat: what is new in a thread since message `after`. Polled every few
// seconds while a thread is open, so it reads only the new rows.
on('GET', '/tickets/:id/messages', async ({ db, url, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  const after = Number(url.searchParams.get('after')) || 0;
  const messages = await all(db, 'SELECT id, sender, kind, body, created_at FROM messages WHERE ticket_id=? AND id>? ORDER BY id', t.id, after);
  const photos = messages.length
    ? await all(db, 'SELECT id, message_id, sender, created_at FROM photos WHERE ticket_id=? AND message_id>? ORDER BY id', t.id, after)
    : [];
  return json({ messages, photos, status: t.status, scheduled_for: t.scheduled_for });
}, 'any');

on('POST', '/tickets/:id/messages', async ({ ctx, request, db, url, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  if (t.status === 'draft') throw new HttpError(409, 'Send the ticket first.');
  const text = str((await body(request)).body, 4000);
  if (!text) throw new HttpError(400, 'Message is empty.');
  const message = await addMessage(ctx, db, url.origin, t, s, text);
  return json({ id: message.id, message });
}, 'any');

on('POST', '/tickets/:id/photos', async ({ ctx, request, env, db, url, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  const n = await one(db, 'SELECT COUNT(*) n FROM photos WHERE ticket_id=?', t.id);
  if (n.n >= MAX_PHOTOS) throw new HttpError(400, `Max ${MAX_PHOTOS} photos per ticket.`);
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_PHOTO_BYTES) throw new HttpError(413, 'Photo too large (max 1.9 MB).');
  const type = imageType(bytes);
  if (!type) throw new HttpError(415, 'Only JPEG, PNG or WebP photos.');
  const key = await putPhoto(env, t.id, bytes, type);
  // In a sent ticket each photo becomes its own message in the thread.
  if (t.status !== 'draft') {
    const m = await addMessage(ctx, db, url.origin, t, s, '', 'text', { key, type, bytes: bytes.byteLength });
    return json({ id: m.photoId, message_id: m.id });
  }
  const r = await run(db, 'INSERT INTO photos(ticket_id,message_id,sender,r2_key,content_type,bytes,created_at) VALUES(?,?,?,?,?,?,?)',
    t.id, null, s.admin ? 'mechanic' : 'customer', key, type, bytes.byteLength, Date.now());
  return json({ id: r.meta.last_row_id, message_id: null });
}, 'any');

on('GET', '/photos/:id', async ({ env, db, p, s }) => {
  const ph = await one(db, 'SELECT * FROM photos WHERE id=?', Number(p.id) || 0);
  if (!ph) throw new HttpError(404, 'Not found.');
  await loadTicket(db, ph.ticket_id, s);
  const data = await getPhoto(env, ph.r2_key);
  if (!data) throw new HttpError(404, 'Not found.');
  return new Response(data, { headers: { 'Content-Type': ph.content_type, 'Cache-Control': 'private, max-age=31536000, immutable' } });
}, 'any');

// ---- customer -----------------------------------------------------------------

async function cleanupDrafts(db, env) {
  const old = await all(db, "SELECT id FROM tickets WHERE status='draft' AND updated_at<?", Date.now() - DRAFT_TTL);
  for (const { id } of old) {
    const keys = (await all(db, 'SELECT r2_key FROM photos WHERE ticket_id=?', id)).map(r => r.r2_key);
    await deletePhotos(env, keys);
    await db.batch(['photos', 'ticket_codes', 'messages'].map(tb => db.prepare(`DELETE FROM ${tb} WHERE ticket_id=?`).bind(id))
      .concat(db.prepare('DELETE FROM tickets WHERE id=?').bind(id)));
  }
}

on('GET', '/tickets', async ({ db, s }) => json(await all(db,
  `SELECT t.id, t.kind, t.status, t.unit, t.vin, t.scheduled_for, t.sent_at, t.updated_at, t.last_mechanic_at,
          (SELECT group_concat(CASE WHEN dtc<>'' THEN dtc ELSE 'SPN '||spn||' FMI '||fmi END, ', ') FROM ticket_codes WHERE ticket_id=t.id) AS codes
     FROM tickets t WHERE t.customer_id=? AND t.status<>'draft' ORDER BY t.updated_at DESC LIMIT 100`, s.customerId)));

on('GET', '/trucks', async ({ db, s }) => json(await all(db, 'SELECT id, unit, vin FROM trucks WHERE customer_id=? ORDER BY unit, vin', s.customerId)));

// One open draft per customer: returned if it exists, else created.
on('POST', '/draft', async ({ ctx, request, env, db, s }) => {
  const kind = (await body(request)).kind;
  let t = await one(db, "SELECT id FROM tickets WHERE customer_id=? AND status='draft' ORDER BY id DESC LIMIT 1", s.customerId);
  const now = Date.now();
  if (!t) {
    const r = await run(db, "INSERT INTO tickets(customer_id,kind,status,created_at,updated_at) VALUES(?,?,'draft',?,?)",
      s.customerId, kind === 'service' ? 'service' : 'report', now, now);
    t = { id: r.meta.last_row_id };
    later(ctx, cleanupDrafts(db, env));
  } else if (kind === 'service' || kind === 'report') {
    await run(db, 'UPDATE tickets SET kind=?, updated_at=? WHERE id=?', kind, now, t.id);
  }
  return json(await ticketDetail(db, await loadTicket(db, t.id, s), s));
});

on('DELETE', '/tickets/:id', async ({ env, db, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  mustBeDraft(t);
  await run(db, 'UPDATE tickets SET updated_at=0 WHERE id=?', t.id);
  await cleanupDrafts(db, env);
  return json({ ok: true });
});

const DRAFT_FIELDS = { unit: 40, vin: 17, description: 4000, location_text: 300, preferred_time: 100 };

on('PATCH', '/tickets/:id', async ({ request, db, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  mustBeDraft(t);
  const b = await body(request);
  const set = {};
  for (const [k, max] of Object.entries(DRAFT_FIELDS)) if (k in b) set[k] = str(b[k], k === 'vin' ? 40 : max);
  if ('vin' in set) set.vin = set.vin.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 17);
  if (b.kind === 'report' || b.kind === 'service') set.kind = b.kind;
  if ('truck_state' in b) set.truck_state = ['down', 'drivable', 'scheduled'].includes(b.truck_state) ? b.truck_state : '';
  if ('lat' in b || 'lng' in b) {
    const lat = Number(b.lat), lng = Number(b.lng);
    const ok = b.lat !== null && b.lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    set.lat = ok ? lat : null; set.lng = ok ? lng : null;
  }
  if ('truck_id' in b) {
    const tr = b.truck_id ? await one(db, 'SELECT id, unit, vin FROM trucks WHERE id=? AND customer_id=?', Number(b.truck_id) || 0, s.customerId) : null;
    set.truck_id = tr ? tr.id : null;
    if (tr) { set.unit = tr.unit; set.vin = tr.vin; }
  }
  const keys = Object.keys(set);
  if (keys.length) {
    await run(db, `UPDATE tickets SET ${keys.map(k => k + '=?').join(',')}, updated_at=? WHERE id=?`, ...keys.map(k => set[k]), Date.now(), t.id);
  }
  return json({ ok: true });
});

on('POST', '/tickets/:id/codes', async ({ request, db, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  mustBeDraft(t);
  const list = (await body(request)).codes;
  if (!Array.isArray(list)) throw new HttpError(400, 'Bad request.');
  const have = await all(db, 'SELECT make, spn, fmi, dtc, description FROM ticket_codes WHERE ticket_id=?', t.id);
  const key = c => [c.make, c.spn, c.fmi, c.dtc, c.description].join('\u0001');
  const seen = new Set(have.map(key));
  const int = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) ? null : Math.trunc(Number(v));
  const add = [];
  for (const c of list.slice(0, 30)) {
    const row = { make: str(c.make, 40), spn: int(c.spn), fmi: int(c.fmi), dtc: str(c.dtc, 40), description: str(c.description, 1000), applies_to: str(c.applies_to, 1000) };
    if (row.spn === null && !row.dtc) continue;
    if (seen.has(key(row))) continue;
    seen.add(key(row));
    add.push(db.prepare('INSERT INTO ticket_codes(ticket_id,make,spn,fmi,dtc,description,applies_to) VALUES(?,?,?,?,?,?,?)')
      .bind(t.id, row.make, row.spn, row.fmi, row.dtc, row.description, row.applies_to));
  }
  if (have.length + add.length > 60) throw new HttpError(400, 'Too many codes.');
  if (add.length) await db.batch(add);
  return json({ added: add.length });
});

on('DELETE', '/tickets/:id/codes/:cid', async ({ db, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  mustBeDraft(t);
  await run(db, 'DELETE FROM ticket_codes WHERE id=? AND ticket_id=?', Number(p.cid) || 0, t.id);
  return json({ ok: true });
});

on('DELETE', '/photos/:id', async ({ env, db, p, s }) => {
  const ph = await one(db, 'SELECT * FROM photos WHERE id=?', Number(p.id) || 0);
  if (!ph) throw new HttpError(404, 'Not found.');
  mustBeDraft(await loadTicket(db, ph.ticket_id, s));
  await deletePhotos(env, [ph.r2_key]);
  await run(db, 'DELETE FROM photos WHERE id=?', ph.id);
  return json({ ok: true });
});

on('POST', '/tickets/:id/send', async ({ ctx, db, url, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  mustBeDraft(t);
  const counts = await one(db, `SELECT (SELECT COUNT(*) FROM ticket_codes WHERE ticket_id=?1) c, (SELECT COUNT(*) FROM photos WHERE ticket_id=?1) ph`, t.id);
  // VIN is optional and never blocks Send; a unit # or a VIN identifies the truck.
  if (!t.unit && !t.vin) throw new HttpError(400, 'Enter the unit #.');
  if (!counts.c && !counts.ph && !t.description) throw new HttpError(400, 'Add a code, a photo or a description.');
  if (t.kind === 'service') {
    if (!t.truck_state) throw new HttpError(400, 'Select the truck state.');
    if (!t.location_text && t.lat === null) throw new HttpError(400, 'Enter the location.');
  }
  // Save the truck for next time: match on VIN if there is one, else on unit number.
  let truck = t.truck_id ? await one(db, 'SELECT id FROM trucks WHERE id=? AND customer_id=?', t.truck_id, s.customerId) : null;
  if (!truck) {
    truck = t.vin
      ? await one(db, 'SELECT id FROM trucks WHERE customer_id=? AND vin=?', s.customerId, t.vin)
      : await one(db, "SELECT id FROM trucks WHERE customer_id=? AND vin='' AND unit=?", s.customerId, t.unit);
  }
  if (truck) await run(db, 'UPDATE trucks SET unit=?, vin=? WHERE id=?', t.unit, t.vin, truck.id);
  else truck = { id: (await run(db, 'INSERT INTO trucks(customer_id,unit,vin,created_at) VALUES(?,?,?,?)', s.customerId, t.unit, t.vin, Date.now())).meta.last_row_id };
  const now = Date.now();
  await run(db, "UPDATE tickets SET status='new', truck_id=?, sent_at=?, updated_at=?, last_customer_at=? WHERE id=?", truck.id, now, now, now, t.id);
  later(ctx, notify(db, url.origin, { admin: true }));
  return json({ id: t.id });
});

// ---- admin --------------------------------------------------------------------

on('GET', '/admin/tickets', async ({ db, url }) => {
  const f = url.searchParams.get('status') || 'open';
  const where = STATUSES.includes(f) ? 't.status=?' : f === 'all' ? "t.status<>'draft'" : "t.status IN ('new','reviewing','waiting','scheduled')";
  const args = STATUSES.includes(f) ? [f] : [];
  return json(await all(db,
    `SELECT t.id, t.kind, t.status, t.unit, t.vin, t.truck_state, t.scheduled_for, t.sent_at, t.updated_at, c.name AS customer_name,
            (t.last_customer_at > IFNULL(t.last_mechanic_at,0)) AS unread,
            (SELECT group_concat(CASE WHEN dtc<>'' THEN dtc ELSE 'SPN '||spn||' FMI '||fmi END, ', ') FROM ticket_codes WHERE ticket_id=t.id) AS codes
       FROM tickets t JOIN customers c ON c.id=t.customer_id
      WHERE ${where}
      ORDER BY t.updated_at DESC LIMIT 200`, ...args));
}, 'admin');

on('PATCH', '/admin/tickets/:id', async ({ ctx, request, db, url, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  const b = await body(request);
  const status = STATUSES.includes(b.status) ? b.status : t.status;
  const when = 'scheduled_for' in b ? str(b.scheduled_for, 40) : t.scheduled_for;
  if (status === t.status && when === t.scheduled_for) return json({ ok: true });
  await run(db, 'UPDATE tickets SET status=?, scheduled_for=? WHERE id=?', status, when, t.id);
  // The change shows in the thread and is what the customer's notification says.
  const text = 'Status: ' + STATUS_TEXT[status] + (status === 'scheduled' && when ? ' ' + when.replace('T', ' ') : '');
  await addMessage(ctx, db, url.origin, t, s, text, 'status');
  return json({ ok: true });
}, 'admin');

on('GET', '/admin/customers', async ({ db, url }) => {
  const list = await all(db,
    `SELECT c.id, c.name, c.phone, c.email, c.disabled, c.created_at, c.code, c.max_devices,
            (SELECT COUNT(*) FROM tickets WHERE customer_id=c.id AND status<>'draft') AS tickets
       FROM customers c ORDER BY c.name COLLATE NOCASE`);
  const devices = await all(db,
    `SELECT rowid AS id, customer_id, device, created_at, last_seen_at FROM sessions
      WHERE is_admin=0 AND expires_at>? ORDER BY created_at`, Date.now());
  for (const c of list) {
    c.link = c.code ? loginLink(url.origin, c.code) : null;
    c.devices = devices.filter(d => d.customer_id === c.id).map(({ customer_id, ...d }) => d);
  }
  return json({ step: DEVICE_STEP, min: MIN_DEVICES, customers: list });
}, 'admin');

// Device limit for one customer. Never below MIN_DEVICES or below the devices
// logged in now (remove devices first).
on('POST', '/admin/customers/:id/max-devices', async ({ request, db, p }) => {
  const c = await one(db, 'SELECT id FROM customers WHERE id=?', Number(p.id) || 0);
  if (!c) throw new HttpError(404, 'Not found.');
  const n = Number((await body(request)).max_devices);
  if (!Number.isInteger(n)) throw new HttpError(400, 'Bad request.');
  if (n < MIN_DEVICES) throw new HttpError(400, `The limit cannot go below ${MIN_DEVICES}.`);
  if (n > MAX_DEVICES) throw new HttpError(400, `The limit cannot go above ${MAX_DEVICES}.`);
  const live = await one(db, 'SELECT COUNT(*) n FROM sessions WHERE customer_id=? AND is_admin=0 AND expires_at>?', c.id, Date.now());
  if (n < live.n) throw new HttpError(409, `${live.n} devices are logged in. Remove devices first.`);
  await run(db, 'UPDATE customers SET max_devices=? WHERE id=?', n, c.id);
  return json({ max_devices: n });
}, 'admin');

// Every logged-in customer device, most recently used first.
on('GET', '/admin/devices', async ({ db }) => json(await all(db,
  `SELECT s.rowid AS id, s.device, s.created_at, s.last_seen_at, c.id AS customer_id, c.name AS customer_name
     FROM sessions s JOIN customers c ON c.id = s.customer_id
    WHERE s.is_admin=0 AND s.expires_at>?
    ORDER BY s.last_seen_at IS NULL, s.last_seen_at DESC, s.created_at DESC`, Date.now())), 'admin');

const loginLink = (origin, code) => `${origin}/#login=${code}`;

on('POST', '/admin/customers', async ({ request, db, url }) => {
  const b = await body(request);
  const name = str(b.name, 100);
  if (!name) throw new HttpError(400, 'Enter a name.');
  const code = newLoginCode();
  const r = await run(db, 'INSERT INTO customers(name,phone,email,code_hash,code,created_at) VALUES(?,?,?,?,?,?)',
    name, str(b.phone, 40), str(b.email, 100), await codeHash(code), code, Date.now());
  return json({ id: r.meta.last_row_id, code, link: loginLink(url.origin, code) });
}, 'admin');

on('POST', '/admin/customers/:id/code', async ({ db, url, p }) => {
  const c = await one(db, 'SELECT id FROM customers WHERE id=?', Number(p.id) || 0);
  if (!c) throw new HttpError(404, 'Not found.');
  const code = newLoginCode();
  // Only for a leaked code (or one made before codes were kept): the old code
  // stops working, devices already logged in stay logged in.
  await run(db, 'UPDATE customers SET code_hash=?, code=? WHERE id=?', await codeHash(code), code, c.id);
  return json({ code, link: loginLink(url.origin, code) });
}, 'admin');

// Log out one of a customer's devices.
on('DELETE', '/admin/devices/:id', async ({ db, p }) => {
  await run(db, 'DELETE FROM sessions WHERE rowid=? AND is_admin=0', Number(p.id) || 0);
  return json({ ok: true });
}, 'admin');

on('PATCH', '/admin/customers/:id', async ({ request, db, p }) => {
  const c = await one(db, 'SELECT * FROM customers WHERE id=?', Number(p.id) || 0);
  if (!c) throw new HttpError(404, 'Not found.');
  const b = await body(request);
  const name = 'name' in b ? str(b.name, 100) || c.name : c.name;
  const phone = 'phone' in b ? str(b.phone, 40) : c.phone;
  const email = 'email' in b ? str(b.email, 100) : c.email;
  const disabled = 'disabled' in b ? (b.disabled ? 1 : 0) : c.disabled;
  await run(db, 'UPDATE customers SET name=?, phone=?, email=?, disabled=? WHERE id=?', name, phone, email, disabled, c.id);
  if (disabled) await run(db, 'DELETE FROM sessions WHERE customer_id=?', c.id);
  return json({ ok: true });
}, 'admin');

// Delete a customer and everything of theirs: tickets (drafts too), messages,
// codes, photos (files first, in R2 or D1), trucks, devices, push subscriptions.
// Photo files go first so a failure leaves the rows to retry with.
on('DELETE', '/admin/customers/:id', async ({ env, db, p }) => {
  const c = await one(db, 'SELECT id FROM customers WHERE id=?', Number(p.id) || 0);
  if (!c) throw new HttpError(404, 'Not found.');
  const keys = (await all(db, 'SELECT r2_key FROM photos WHERE ticket_id IN (SELECT id FROM tickets WHERE customer_id=?)', c.id)).map(r => r.r2_key);
  for (let i = 0; i < keys.length; i += 500) await deletePhotos(env, keys.slice(i, i + 500));
  const tickets = 'SELECT id FROM tickets WHERE customer_id=?';
  await db.batch([
    db.prepare(`DELETE FROM photos WHERE ticket_id IN (${tickets})`).bind(c.id),
    db.prepare(`DELETE FROM messages WHERE ticket_id IN (${tickets})`).bind(c.id),
    db.prepare(`DELETE FROM ticket_codes WHERE ticket_id IN (${tickets})`).bind(c.id),
    db.prepare('DELETE FROM tickets WHERE customer_id=?').bind(c.id),
    db.prepare('DELETE FROM trucks WHERE customer_id=?').bind(c.id),
    db.prepare('DELETE FROM sessions WHERE customer_id=? AND is_admin=0').bind(c.id),
    db.prepare('DELETE FROM push_subs WHERE customer_id=? AND is_admin=0').bind(c.id),
    db.prepare('DELETE FROM customers WHERE id=?').bind(c.id),
  ]);
  return json({ ok: true });
}, 'admin');

// ---- push -------------------------------------------------------------------

on('GET', '/push/key', async ({ db }) => json({ key: (await vapidKeys(db)).publicKey }), 'any');

on('POST', '/push/subscribe', async ({ request, env, db, s }) => {
  const endpoint = str((await body(request)).endpoint, 2000);
  if (!pushEndpointAllowed(endpoint, env)) throw new HttpError(400, 'Push service not supported.');
  await run(db, `INSERT INTO push_subs(endpoint,customer_id,is_admin,created_at) VALUES(?,?,?,?)
                 ON CONFLICT(endpoint) DO UPDATE SET customer_id=excluded.customer_id, is_admin=excluded.is_admin`,
    endpoint, s.admin ? null : s.customerId, s.admin ? 1 : 0, Date.now());
  return json({ ok: true });
}, 'any');

const label = t => [t.unit && 'Unit ' + t.unit, t.vin && !t.unit && 'VIN ' + t.vin].filter(Boolean).join(' ') || 'Ticket ' + t.id;

// Text for the notification the service worker is about to show.
on('GET', '/notify/latest', async ({ db, s }) => {
  if (s.admin) {
    const m = await one(db, `SELECT m.body, m.created_at, t.id, t.unit, t.vin, c.name FROM messages m JOIN tickets t ON t.id=m.ticket_id
                               JOIN customers c ON c.id=t.customer_id WHERE m.sender='customer' ORDER BY m.id DESC LIMIT 1`);
    const n = await one(db, `SELECT t.id, t.kind, t.unit, t.vin, t.sent_at AS created_at, c.name FROM tickets t JOIN customers c ON c.id=t.customer_id
                              WHERE t.sent_at IS NOT NULL ORDER BY t.sent_at DESC LIMIT 1`);
    const d = await one(db, `SELECT s.device, s.created_at, c.name FROM sessions s JOIN customers c ON c.id=s.customer_id
                              WHERE s.is_admin=0 AND s.created_at IS NOT NULL ORDER BY s.created_at DESC LIMIT 1`);
    if (d && (!m || d.created_at > m.created_at) && (!n || d.created_at > n.created_at)) {
      return json({ title: d.name, body: 'New device: ' + d.device, url: '/admin#devices', tag: 'device' });
    }
    const e = (m && (!n || m.created_at > n.created_at)) ? m : n;
    if (!e) return json({ title: 'Update', body: '', url: '/admin' });
    return json({
      title: `${e.name} · ${label(e)}`,
      body: e === m ? (m.body || 'Photo') : (n.kind === 'service' ? 'Service request' : 'Code report'),
      url: `/admin#t=${e.id}`, tag: 't' + e.id,
    });
  }
  const m = await one(db, `SELECT m.body, t.id, t.unit, t.vin FROM messages m JOIN tickets t ON t.id=m.ticket_id
                             WHERE t.customer_id=? AND m.sender='mechanic' ORDER BY m.id DESC LIMIT 1`, s.customerId);
  if (!m) return json({ title: 'Update', body: '', url: '/' });
  return json({ title: label(m), body: m.body || 'Photo', url: `/#t=${m.id}`, tag: 't' + m.id });
}, 'any');
