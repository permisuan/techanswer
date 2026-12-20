import { ensureSchema, all, one, run } from '../../server/db.js';
import { getSession, endSession, loginCode, loginAdmin, newUniqueCode, DEVICE_STEP, MIN_DEVICES, MAX_DEVICES } from '../../server/auth.js';
import { notify, pushEndpointAllowed, vapidKeys } from '../../server/push.js';
import { tgConfigured, tgAlert, ensureBot, newLinkCode, tgStatus, unlink, sendTest, webhookSecretOk, handleUpdate } from '../../server/telegram.js';
import { MAX_PHOTO_BYTES, imageType, putPhoto, getPhoto, deletePhotos } from '../../server/photos.js';

// Set by the chat, not by hand: new (sent, no staff reply yet), waiting (staff
// wrote last), replied (customer wrote last after a staff reply), resolved
// (staff closed it; the chat is locked for good).
const STATUSES = ['new', 'waiting', 'replied', 'resolved'];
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
  // Telegram posts updates without an Origin header; that route checks its secret instead.
  const telegramHook = request.method === 'POST' && path === '/telegram/webhook';
  if (request.method !== 'GET' && request.method !== 'HEAD' && !telegramHook && request.headers.get('Origin') !== url.origin) {
    return err(403, 'Bad origin.');
  }
  const route = routes.find(r => r.method === request.method && r.re.test(path));
  if (!route) return err(404, 'Not found.');
  const p = {};
  route.re.exec(path).slice(1).forEach((v, i) => { p[route.keys[i]] = decodeURIComponent(v); });
  try {
    await ensureSchema(env.DB);
    const s = route.auth === 'none' ? null : await getSession(request, env.DB);
    // customer: customers only. staff: the owner or an expert. admin: the owner.
    if (route.auth === 'customer' && (!s || s.role !== 'customer')) return err(401, 'Not logged in.');
    if (route.auth === 'staff' && (!s || !staff(s))) return err(401, 'Not logged in.');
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
const staff = s => s.admin || s.expert;
// The owner sees every customer; an expert only their own (customers.expert_id).
const ownsCustomer = (s, c) => s.admin || (s.expert && c.expert_id === s.expertId);
const senderOf = s => s.admin ? 'mechanic' : s.expert ? 'expert' : 'customer';

// ---- login ------------------------------------------------------------------

on('POST', '/login', async ({ ctx, request, db, url }) => {
  const b = await body(request);
  const r = await loginCode(db, ip(request), b.code, b.device);
  if (!r.cookie) return err(r.status, r.error);
  later(ctx, notify(db, url.origin, { admin: true })); // "New device" for the owner
  later(ctx, tgAlert(ctx.env, db, url.origin, { type: 'device' }, { admin: true }));
  return json({ ok: true, role: r.role }, 200, { 'Set-Cookie': r.cookie });
}, 'none');

on('POST', '/admin/login', async ({ request, db, env }) => {
  const r = await loginAdmin(db, ip(request), (await body(request)).code, env.ADMIN_CODE);
  return r.cookie ? json({ ok: true }, 200, { 'Set-Cookie': r.cookie }) : err(r.status, r.error);
}, 'none');

on('POST', '/logout', async ({ request, db }) => json({ ok: true }, 200, { 'Set-Cookie': await endSession(request, db) }), 'none');

on('GET', '/me', async ({ s }) => json(s.admin ? { admin: true, role: 'admin' }
  : s.expert ? { admin: false, role: 'expert', name: s.name, expertId: s.expertId }
  : { admin: false, role: 'customer', name: s.name }), 'any');

// ---- tickets: shared --------------------------------------------------------

async function loadTicket(db, id, s) {
  const t = await one(db,
    `SELECT t.*, c.name AS customer_name, c.phone AS customer_phone, c.email AS customer_email, c.expert_id AS customer_expert_id
       FROM tickets t JOIN customers c ON c.id = t.customer_id WHERE t.id=?`, Number(id) || 0);
  if (!t) throw new HttpError(404, 'Not found.');
  // The owner sees every sent ticket, an expert those of their own customers, a
  // customer only their own (drafts included).
  const ok = staff(s) ? t.status !== 'draft' && ownsCustomer(s, { expert_id: t.customer_expert_id }) : t.customer_id === s.customerId;
  if (!ok) throw new HttpError(404, 'Not found.');
  return t;
}

async function ticketDetail(db, t, s) {
  const [codes, messages, photos] = await Promise.all([
    all(db, 'SELECT id, make, spn, fmi, dtc, description, applies_to FROM ticket_codes WHERE ticket_id=? ORDER BY id', t.id),
    all(db, 'SELECT id, sender, kind, body, created_at, expert_id, author FROM messages WHERE ticket_id=? ORDER BY id', t.id),
    all(db, 'SELECT id, message_id, sender, created_at FROM photos WHERE ticket_id=? ORDER BY id', t.id),
  ]);
  const ticket = { ...t };
  if (!staff(s)) { delete ticket.customer_phone; delete ticket.customer_email; }
  delete ticket.customer_expert_id;
  return { ticket, codes, messages, photos };
}

function mustBeDraft(t) { if (t.status !== 'draft') throw new HttpError(409, 'Already sent.'); }
function mustBeOpen(t) { if (t.status === 'resolved') throw new HttpError(409, 'Resolved.'); }

on('GET', '/tickets/:id', async ({ db, p, s }) => json(await ticketDetail(db, await loadTicket(db, p.id, s), s)), 'any');

// Returns the stored row: { id, sender, kind, body, created_at, expert_id,
// author } (+ photoId). A photo message and its photo row are written in one
// batch, so a chat poll never sees the message without its photo.
async function addMessage(ctx, db, origin, t, s, text, kind = 'text', photo = null) {
  const now = Date.now();
  const sender = senderOf(s);
  const expertId = s.expert ? s.expertId : null, author = s.expert ? s.name : '';
  const stmts = [db.prepare('INSERT INTO messages(ticket_id,sender,kind,body,created_at,expert_id,author) VALUES(?,?,?,?,?,?,?)').bind(t.id, sender, kind, text, now, expertId, author)];
  if (photo) stmts.push(db.prepare('INSERT INTO photos(ticket_id,message_id,sender,r2_key,content_type,bytes,created_at) VALUES(?,last_insert_rowid(),?,?,?,?,?)')
    .bind(t.id, sender, photo.key, photo.type, photo.bytes, now));
  // Any staff answer counts as answered for the owner's unread dot. A chat
  // message sets the status: staff → waiting, customer → replied (new stays new).
  // A resolve that lands at the same moment wins.
  const st = kind === 'status' ? '' : `, status=CASE WHEN status IN (${staff(s) ? "'resolved'" : "'new','resolved'"}) THEN status ELSE '${staff(s) ? 'waiting' : 'replied'}' END`;
  stmts.push(db.prepare(`UPDATE tickets SET updated_at=?, ${staff(s) ? 'last_mechanic_at' : 'last_customer_at'}=?${st} WHERE id=?`).bind(now, now, t.id));
  const r = await db.batch(stmts);
  // Everyone on the ticket but the sender: customer, owner, the customer's expert.
  const to = [];
  if (sender !== 'customer') to.push({ customerId: t.customer_id });
  if (sender !== 'mechanic') to.push({ admin: true });
  if (t.customer_expert_id && t.customer_expert_id !== expertId) to.push({ expertId: t.customer_expert_id });
  later(ctx, notify(db, origin, ...to));
  later(ctx, tgAlert(ctx.env, db, origin, { type: 'message', ticketId: t.id, messageId: r[0].meta.last_row_id }, ...to));
  return { id: r[0].meta.last_row_id, sender, kind, body: text, created_at: now, expert_id: expertId, author, photoId: photo ? r[1].meta.last_row_id : null };
}

// Live chat: what is new in a thread since message `after`. Polled every few
// seconds while a thread is open, so it reads only the new rows.
on('GET', '/tickets/:id/messages', async ({ db, url, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  const after = Number(url.searchParams.get('after')) || 0;
  const messages = await all(db, 'SELECT id, sender, kind, body, created_at, expert_id, author FROM messages WHERE ticket_id=? AND id>? ORDER BY id', t.id, after);
  const photos = messages.length
    ? await all(db, 'SELECT id, message_id, sender, created_at FROM photos WHERE ticket_id=? AND message_id>? ORDER BY id', t.id, after)
    : [];
  return json({ messages, photos, status: t.status });
}, 'any');

on('POST', '/tickets/:id/messages', async ({ ctx, request, db, url, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  if (t.status === 'draft') throw new HttpError(409, 'Send the ticket first.');
  mustBeOpen(t);
  const text = str((await body(request)).body, 4000);
  if (!text) throw new HttpError(400, 'Message is empty.');
  const message = await addMessage(ctx, db, url.origin, t, s, text);
  return json({ id: message.id, message });
}, 'any');

on('POST', '/tickets/:id/photos', async ({ ctx, request, env, db, url, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  mustBeOpen(t);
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
    t.id, null, senderOf(s), key, type, bytes.byteLength, Date.now());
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
  `SELECT t.id, t.status, t.unit, t.vin, t.sent_at, t.updated_at, t.last_mechanic_at,
          (SELECT group_concat(CASE WHEN dtc<>'' THEN dtc ELSE 'SPN '||spn||' FMI '||fmi END, ', ') FROM ticket_codes WHERE ticket_id=t.id) AS codes
     FROM tickets t WHERE t.customer_id=? AND t.status<>'draft' ORDER BY t.updated_at DESC LIMIT 100`, s.customerId)));

on('GET', '/trucks', async ({ db, s }) => json(await all(db, 'SELECT id, unit, vin FROM trucks WHERE customer_id=? ORDER BY unit, vin', s.customerId)));

// One open draft per customer: returned if it exists, else created.
on('POST', '/draft', async ({ ctx, env, db, s }) => {
  let t = await one(db, "SELECT id FROM tickets WHERE customer_id=? AND status='draft' ORDER BY id DESC LIMIT 1", s.customerId);
  const now = Date.now();
  if (!t) {
    const r = await run(db, "INSERT INTO tickets(customer_id,status,created_at,updated_at) VALUES(?,'draft',?,?)", s.customerId, now, now);
    t = { id: r.meta.last_row_id };
    later(ctx, cleanupDrafts(db, env));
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

const DRAFT_FIELDS = { unit: 40, vin: 17, description: 4000 };

on('PATCH', '/tickets/:id', async ({ request, db, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  mustBeDraft(t);
  const b = await body(request);
  const set = {};
  for (const [k, max] of Object.entries(DRAFT_FIELDS)) if (k in b) set[k] = str(b[k], k === 'vin' ? 40 : max);
  if ('vin' in set) set.vin = set.vin.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 17);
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
  const to = [{ admin: true }, ...(t.customer_expert_id ? [{ expertId: t.customer_expert_id }] : [])];
  later(ctx, notify(db, url.origin, ...to));
  later(ctx, tgAlert(ctx.env, db, url.origin, { type: 'ticket', ticketId: t.id }, ...to));
  return json({ id: t.id });
});

// ---- staff: owner and experts ---------------------------------------------------

// The owner: every sent ticket. An expert: those of their own customers.
on('GET', '/admin/tickets', async ({ db, url, s }) => {
  const f = url.searchParams.get('status') || 'open';
  let where = STATUSES.includes(f) ? 't.status=?' : f === 'all' ? "t.status<>'draft'" : "t.status IN ('new','waiting','replied')";
  const args = STATUSES.includes(f) ? [f] : [];
  if (!s.admin) { where += ' AND c.expert_id=?'; args.push(s.expertId); }
  return json(await all(db,
    `SELECT t.id, t.status, t.unit, t.vin, t.sent_at, t.updated_at, c.name AS customer_name,
            ${s.admin ? 'x.name' : "''"} AS expert_name,
            (t.last_customer_at > IFNULL(t.last_mechanic_at,0)) AS unread,
            (SELECT group_concat(CASE WHEN dtc<>'' THEN dtc ELSE 'SPN '||spn||' FMI '||fmi END, ', ') FROM ticket_codes WHERE ticket_id=t.id) AS codes
       FROM tickets t JOIN customers c ON c.id=t.customer_id LEFT JOIN experts x ON x.id=c.expert_id
      WHERE ${where}
      ORDER BY t.updated_at DESC LIMIT 200`, ...args));
}, 'staff');

// Resolve closes the request: no messages or photos until it is reopened.
on('POST', '/admin/tickets/:id/resolve', async ({ ctx, db, url, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  if (t.status === 'resolved') return json({ ok: true });
  await run(db, "UPDATE tickets SET status='resolved' WHERE id=?", t.id);
  // Shows in the thread and is what the customer's notification says.
  await addMessage(ctx, db, url.origin, t, s, 'Resolved', 'status');
  return json({ ok: true });
}, 'staff');

// Reopen: the status goes back to what the chat says (who wrote last).
on('POST', '/admin/tickets/:id/reopen', async ({ ctx, db, url, p, s }) => {
  const t = await loadTicket(db, p.id, s);
  if (t.status !== 'resolved') return json({ ok: true });
  const last = await one(db, "SELECT sender FROM messages WHERE ticket_id=? AND kind<>'status' AND sender<>'customer' LIMIT 1", t.id)
    ? await one(db, "SELECT sender FROM messages WHERE ticket_id=? AND kind<>'status' ORDER BY id DESC LIMIT 1", t.id) : null;
  const status = !last ? 'new' : last.sender === 'customer' ? 'replied' : 'waiting';
  await run(db, "UPDATE tickets SET status=? WHERE id=? AND status='resolved'", status, t.id);
  await addMessage(ctx, db, url.origin, t, s, 'Reopened', 'status');
  return json({ ok: true });
}, 'staff');

// ---- customers: the owner (all) and experts (their own) --------------------------

// A customer the session may manage; 404 for another expert's or the owner's.
async function loadCustomer(db, id, s) {
  const c = await one(db, 'SELECT * FROM customers WHERE id=?', Number(id) || 0);
  if (!c || !ownsCustomer(s, c)) throw new HttpError(404, 'Not found.');
  return c;
}

on('GET', '/admin/customers', async ({ db, url, s }) => {
  const mine = s.admin ? '' : 'WHERE c.expert_id=?';
  const args = s.admin ? [] : [s.expertId];
  const list = await all(db,
    `SELECT c.id, c.name, c.phone, c.email, c.disabled, c.created_at, c.code, c.max_devices, c.expert_id,
            (SELECT COUNT(*) FROM tickets WHERE customer_id=c.id AND status<>'draft') AS tickets
       FROM customers c ${mine} ORDER BY c.name COLLATE NOCASE`, ...args);
  const devices = await all(db,
    `SELECT s.rowid AS id, s.customer_id, s.device, s.created_at, s.last_seen_at FROM sessions s JOIN customers c ON c.id=s.customer_id
      WHERE s.is_admin=0 AND s.expires_at>? ${mine ? 'AND c.expert_id=?' : ''} ORDER BY s.created_at`, Date.now(), ...args);
  for (const c of list) {
    c.link = c.code ? loginLink(url.origin, c.code) : null;
    c.devices = devices.filter(d => d.customer_id === c.id).map(({ customer_id, ...d }) => d);
  }
  // The owner assigns customers to experts on the customer card.
  const experts = s.admin ? await all(db, 'SELECT id, name FROM experts ORDER BY name COLLATE NOCASE') : undefined;
  return json({ step: DEVICE_STEP, min: MIN_DEVICES, customers: list, experts });
}, 'staff');

// Device limit for one customer. Never below MIN_DEVICES or below the devices
// logged in now (remove devices first).
on('POST', '/admin/customers/:id/max-devices', async ({ request, db, p, s }) => {
  const c = await loadCustomer(db, p.id, s);
  const n = Number((await body(request)).max_devices);
  if (!Number.isInteger(n)) throw new HttpError(400, 'Bad request.');
  if (n < MIN_DEVICES) throw new HttpError(400, `The limit cannot go below ${MIN_DEVICES}.`);
  if (n > MAX_DEVICES) throw new HttpError(400, `The limit cannot go above ${MAX_DEVICES}.`);
  const live = await one(db, 'SELECT COUNT(*) n FROM sessions WHERE customer_id=? AND is_admin=0 AND expires_at>?', c.id, Date.now());
  if (n < live.n) throw new HttpError(409, `${live.n} devices are logged in. Remove devices first.`);
  await run(db, 'UPDATE customers SET max_devices=? WHERE id=?', n, c.id);
  return json({ max_devices: n });
}, 'staff');

// Every logged-in customer and expert device, most recently used first.
on('GET', '/admin/devices', async ({ db }) => json(await all(db,
  `SELECT s.rowid AS id, s.device, s.created_at, s.last_seen_at, IFNULL(c.name, e.name) AS name,
          CASE WHEN e.id IS NOT NULL THEN 'expert' ELSE 'customer' END AS kind
     FROM sessions s LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN experts e ON e.id = s.expert_id
    WHERE s.is_admin=0 AND s.expires_at>? AND (c.id IS NOT NULL OR e.id IS NOT NULL)
    ORDER BY s.last_seen_at IS NULL, s.last_seen_at DESC, s.created_at DESC`, Date.now())), 'admin');

const loginLink = (origin, code) => `${origin}/#login=${code}`;
const expertLink = (origin, code) => `${origin}/expert#login=${code}`;

// A customer added by an expert is that expert's; one added by the owner is the owner's.
on('POST', '/admin/customers', async ({ request, db, url, s }) => {
  const b = await body(request);
  const name = str(b.name, 100);
  if (!name) throw new HttpError(400, 'Enter a name.');
  const { code, hash } = await newUniqueCode(db);
  const r = await run(db, 'INSERT INTO customers(name,phone,email,code_hash,code,expert_id,created_at) VALUES(?,?,?,?,?,?,?)',
    name, str(b.phone, 40), str(b.email, 100), hash, code, s.expert ? s.expertId : null, Date.now());
  return json({ id: r.meta.last_row_id, code, link: loginLink(url.origin, code) });
}, 'staff');

on('POST', '/admin/customers/:id/code', async ({ db, url, p, s }) => {
  const c = await loadCustomer(db, p.id, s);
  const { code, hash } = await newUniqueCode(db);
  // Only for a leaked code (or one made before codes were kept): the old code
  // stops working, devices already logged in stay logged in.
  await run(db, 'UPDATE customers SET code_hash=?, code=? WHERE id=?', hash, code, c.id);
  return json({ code, link: loginLink(url.origin, code) });
}, 'staff');

// Log out one device: the owner any customer's or expert's, an expert only
// their own customers'.
on('DELETE', '/admin/devices/:id', async ({ db, p, s }) => {
  const id = Number(p.id) || 0;
  if (s.admin) await run(db, 'DELETE FROM sessions WHERE rowid=? AND is_admin=0', id);
  else await run(db, 'DELETE FROM sessions WHERE rowid=? AND is_admin=0 AND customer_id IN (SELECT id FROM customers WHERE expert_id=?)', id, s.expertId);
  return json({ ok: true });
}, 'staff');

// expert_id (the owner only): assign the customer to an expert, or null for the owner.
on('PATCH', '/admin/customers/:id', async ({ request, db, p, s }) => {
  const c = await loadCustomer(db, p.id, s);
  const b = await body(request);
  const name = 'name' in b ? str(b.name, 100) || c.name : c.name;
  const phone = 'phone' in b ? str(b.phone, 40) : c.phone;
  const email = 'email' in b ? str(b.email, 100) : c.email;
  const disabled = 'disabled' in b ? (b.disabled ? 1 : 0) : c.disabled;
  let expertId = c.expert_id;
  if (s.admin && 'expert_id' in b) {
    expertId = b.expert_id ? (await one(db, 'SELECT id FROM experts WHERE id=?', Number(b.expert_id) || 0) || {}).id : null;
    if (expertId === undefined) throw new HttpError(404, 'Expert not found.');
  }
  await run(db, 'UPDATE customers SET name=?, phone=?, email=?, disabled=?, expert_id=? WHERE id=?', name, phone, email, disabled, expertId, c.id);
  if (disabled) await run(db, 'DELETE FROM sessions WHERE customer_id=?', c.id);
  return json({ ok: true });
}, 'staff');

// Delete a customer and everything of theirs: tickets (drafts too), messages,
// codes, photos (files first, in R2 or D1), trucks, devices, push subscriptions.
// Photo files go first so a failure leaves the rows to retry with.
on('DELETE', '/admin/customers/:id', async ({ env, db, p, s }) => {
  const c = await loadCustomer(db, p.id, s);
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
}, 'staff');

// ---- admin: experts -------------------------------------------------------------
// Same shape as customers: a visible code, named devices with a limit, New code,
// Disable, Delete. Their messages stay after a delete (author keeps the name)
// and their customers go back to the owner.

on('GET', '/admin/experts', async ({ db, url }) => {
  const list = await all(db,
    `SELECT x.id, x.name, x.phone, x.disabled, x.created_at, x.code, x.max_devices,
            (SELECT COUNT(*) FROM messages WHERE expert_id=x.id) AS messages,
            (SELECT COUNT(*) FROM customers WHERE expert_id=x.id) AS customers
       FROM experts x ORDER BY x.name COLLATE NOCASE`);
  const devices = await all(db,
    `SELECT rowid AS id, expert_id, device, created_at, last_seen_at FROM sessions
      WHERE expert_id IS NOT NULL AND is_admin=0 AND expires_at>? ORDER BY created_at`, Date.now());
  for (const x of list) {
    x.link = x.code ? expertLink(url.origin, x.code) : null;
    x.devices = devices.filter(d => d.expert_id === x.id).map(({ expert_id, ...d }) => d);
  }
  return json({ step: DEVICE_STEP, min: MIN_DEVICES, experts: list });
}, 'admin');

on('POST', '/admin/experts', async ({ request, db, url }) => {
  const b = await body(request);
  const name = str(b.name, 100);
  if (!name) throw new HttpError(400, 'Enter a name.');
  const { code, hash } = await newUniqueCode(db);
  const r = await run(db, 'INSERT INTO experts(name,phone,code_hash,code,created_at) VALUES(?,?,?,?,?)', name, str(b.phone, 40), hash, code, Date.now());
  return json({ id: r.meta.last_row_id, code, link: expertLink(url.origin, code) });
}, 'admin');

async function loadExpert(db, id) {
  const x = await one(db, 'SELECT * FROM experts WHERE id=?', Number(id) || 0);
  if (!x) throw new HttpError(404, 'Not found.');
  return x;
}

on('POST', '/admin/experts/:id/code', async ({ db, url, p }) => {
  const x = await loadExpert(db, p.id);
  const { code, hash } = await newUniqueCode(db);
  await run(db, 'UPDATE experts SET code_hash=?, code=? WHERE id=?', hash, code, x.id);
  return json({ code, link: expertLink(url.origin, code) });
}, 'admin');

on('PATCH', '/admin/experts/:id', async ({ request, db, p }) => {
  const x = await loadExpert(db, p.id);
  const b = await body(request);
  const name = 'name' in b ? str(b.name, 100) || x.name : x.name;
  const phone = 'phone' in b ? str(b.phone, 40) : x.phone;
  const disabled = 'disabled' in b ? (b.disabled ? 1 : 0) : x.disabled;
  await run(db, 'UPDATE experts SET name=?, phone=?, disabled=? WHERE id=?', name, phone, disabled, x.id);
  if (disabled) await run(db, 'DELETE FROM sessions WHERE expert_id=?', x.id);
  return json({ ok: true });
}, 'admin');

on('POST', '/admin/experts/:id/max-devices', async ({ request, db, p }) => {
  const x = await loadExpert(db, p.id);
  const n = Number((await body(request)).max_devices);
  if (!Number.isInteger(n)) throw new HttpError(400, 'Bad request.');
  if (n < MIN_DEVICES) throw new HttpError(400, `The limit cannot go below ${MIN_DEVICES}.`);
  if (n > MAX_DEVICES) throw new HttpError(400, `The limit cannot go above ${MAX_DEVICES}.`);
  const live = await one(db, 'SELECT COUNT(*) n FROM sessions WHERE expert_id=? AND is_admin=0 AND expires_at>?', x.id, Date.now());
  if (n < live.n) throw new HttpError(409, `${live.n} devices are logged in. Remove devices first.`);
  await run(db, 'UPDATE experts SET max_devices=? WHERE id=?', n, x.id);
  return json({ max_devices: n });
}, 'admin');

on('DELETE', '/admin/experts/:id', async ({ db, p }) => {
  const x = await loadExpert(db, p.id);
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expert_id=? AND is_admin=0').bind(x.id),
    db.prepare('DELETE FROM push_subs WHERE expert_id=? AND is_admin=0').bind(x.id),
    db.prepare('DELETE FROM tg_links WHERE expert_id=?').bind(x.id),
    db.prepare('UPDATE customers SET expert_id=NULL WHERE expert_id=?').bind(x.id),
    db.prepare('DELETE FROM experts WHERE id=?').bind(x.id),
  ]);
  return json({ ok: true });
}, 'admin');

// ---- push -------------------------------------------------------------------

on('GET', '/push/key', async ({ db }) => json({ key: (await vapidKeys(db)).publicKey }), 'any');

on('POST', '/push/subscribe', async ({ request, env, db, s }) => {
  const endpoint = str((await body(request)).endpoint, 2000);
  if (!pushEndpointAllowed(endpoint, env)) throw new HttpError(400, 'Push service not supported.');
  // One row per phone, tied to whoever is logged in on it now.
  await run(db, `INSERT INTO push_subs(endpoint,customer_id,expert_id,is_admin,created_at) VALUES(?,?,?,?,?)
                 ON CONFLICT(endpoint) DO UPDATE SET customer_id=excluded.customer_id, expert_id=excluded.expert_id, is_admin=excluded.is_admin`,
    endpoint, s.customerId || null, s.expert ? s.expertId : null, s.admin ? 1 : 0, Date.now());
  return json({ ok: true });
}, 'any');

// ---- Telegram alerts (staff) -------------------------------------------------------

on('GET', '/telegram', async ({ env, db, s }) => json(tgConfigured(env) ? { configured: true, ...await tgStatus(db, s) } : { configured: false }), 'staff');

on('POST', '/telegram/link', async ({ env, db, url, s }) => {
  if (!tgConfigured(env)) throw new HttpError(400, 'TELEGRAM_BOT_TOKEN is not set in the Cloudflare project.');
  let bot;
  try { bot = await ensureBot(env, db, url.origin); } catch (e) { throw new HttpError(502, e.message); }
  return json({ url: `https://t.me/${bot}?start=${await newLinkCode(db, s)}` });
}, 'staff');

on('POST', '/telegram/test', async ({ env, db, url, s }) => {
  if (!tgConfigured(env)) throw new HttpError(400, 'TELEGRAM_BOT_TOKEN is not set in the Cloudflare project.');
  if (!await sendTest(env, db, s, url.origin)) throw new HttpError(502, 'Not sent. Connect Telegram again.');
  return json({ ok: true });
}, 'staff');

on('DELETE', '/telegram', async ({ db, s }) => { await unlink(db, s); return json({ ok: true }); }, 'staff');

on('POST', '/telegram/webhook', async ({ env, request, db }) => {
  if (!tgConfigured(env) || !await webhookSecretOk(db, request.headers.get('X-Telegram-Bot-Api-Secret-Token'))) return err(403, 'Forbidden.');
  let u = null;
  try { u = await request.json(); } catch {}
  // Always 200 once the secret is right, or Telegram resends the update.
  if (u) { try { await handleUpdate(env, db, u); } catch (e) { console.log('telegram update', String(e)); } }
  return json({ ok: true });
}, 'none');

const label = t => [t.unit && 'Unit ' + t.unit, t.vin && !t.unit && 'VIN ' + t.vin].filter(Boolean).join(' ') || 'Ticket ' + t.id;

// Text for the notification the service worker is about to show: the newest
// thing this user did not do themselves.
const byLine = m => (m.sender === 'expert' && m.author ? m.author + ': ' : '') + (m.body || 'Photo');
on('GET', '/notify/latest', async ({ db, s }) => {
  if (staff(s)) {
    const home = s.admin ? '/admin' : '/expert';
    // The owner hears from customers and experts on every ticket; an expert from
    // everyone else on their own customers' tickets.
    const mine = s.admin ? '' : 'AND c.expert_id=?';
    const ex = s.admin ? [] : [s.expertId];
    const m = await one(db, `SELECT m.sender, m.author, m.body, m.created_at, t.id, t.unit, t.vin, c.name
                               FROM messages m JOIN tickets t ON t.id=m.ticket_id JOIN customers c ON c.id=t.customer_id
                              WHERE t.status<>'draft' AND ${s.admin ? "m.sender<>'mechanic'" : "(m.sender<>'expert' OR m.expert_id<>?)"} ${mine}
                              ORDER BY m.id DESC LIMIT 1`, ...ex, ...ex);
    const n = await one(db, `SELECT t.id, t.unit, t.vin, t.sent_at AS created_at, c.name FROM tickets t JOIN customers c ON c.id=t.customer_id
                              WHERE t.sent_at IS NOT NULL ${mine} ORDER BY t.sent_at DESC LIMIT 1`, ...ex);
    const d = s.admin && await one(db, `SELECT s.device, s.created_at, IFNULL(c.name, 'Expert · ' || e.name) AS name
                              FROM sessions s LEFT JOIN customers c ON c.id=s.customer_id LEFT JOIN experts e ON e.id=s.expert_id
                              WHERE s.is_admin=0 AND s.created_at IS NOT NULL AND (c.id IS NOT NULL OR e.id IS NOT NULL)
                              ORDER BY s.created_at DESC LIMIT 1`);
    if (d && (!m || d.created_at > m.created_at) && (!n || d.created_at > n.created_at)) {
      return json({ title: d.name, body: 'New device: ' + d.device, url: '/admin#devices', tag: 'device' });
    }
    const e = (m && (!n || m.created_at > n.created_at)) ? m : n;
    if (!e) return json({ title: 'Update', body: '', url: home });
    return json({
      title: `${e.name} · ${label(e)}`,
      body: e === m ? byLine(m) : 'New request',
      url: `${home}#t=${e.id}`, tag: 't' + e.id,
    });
  }
  const m = await one(db, `SELECT m.sender, m.author, m.body, t.id, t.unit, t.vin FROM messages m JOIN tickets t ON t.id=m.ticket_id
                             WHERE t.customer_id=? AND m.sender<>'customer' ORDER BY m.id DESC LIMIT 1`, s.customerId);
  if (!m) return json({ title: 'Update', body: '', url: '/' });
  return json({ title: label(m), body: byLine(m), url: `/#t=${m.id}`, tag: 't' + m.id });
}, 'any');
