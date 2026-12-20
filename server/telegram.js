import { all, one, run, getSetting, setSetting } from './db.js';

// Telegram alerts for staff (the owner and experts), sent next to every staff
// web push. Customers never get them. Without the TELEGRAM_BOT_TOKEN secret
// nothing here runs.
//
// Linking: the staff page asks for a one-time code (POST /api/telegram/link) and
// opens t.me/<bot>?start=<code>. Telegram posts the /start to
// /api/telegram/webhook, which saves the chat id on the owner (settings
// tg_admin) or the expert (experts.tg_chat_id).

const LINK_TTL = 10 * 60 * 1000;
const MAX_BODY = 1000;

export const tgConfigured = env => !!env.TELEGRAM_BOT_TOKEN;

const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .map(b => b.toString(16).padStart(2, '0')).join('');
const randomCode = (bytes = 18) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes))))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const html = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// One Bot API call. TELEGRAM_TEST_API replaces https://api.telegram.org for local
// tests only; never set it in Cloudflare.
export async function tgApi(env, method, payload) {
  const base = env.TELEGRAM_TEST_API || 'https://api.telegram.org';
  const r = await fetch(`${base}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload || {}),
  });
  let d = null;
  try { d = await r.json(); } catch {}
  return { status: r.status, ok: !!(d && d.ok), result: d && d.result, description: (d && d.description) || '', retryAfter: d && d.parameters && d.parameters.retry_after };
}

// Bot name and webhook. Cached in settings per bot token and origin, so a new
// token or a link made from another address sets the webhook again.
export async function ensureBot(env, db, origin) {
  const tokenId = (await sha256(env.TELEGRAM_BOT_TOKEN)).slice(0, 16);
  let secret = await getSetting(db, 'tg_secret');
  if (!secret) { secret = randomCode(24); await setSetting(db, 'tg_secret', secret); }
  const saved = JSON.parse(await getSetting(db, 'tg_bot') || 'null');
  if (saved && saved.tokenId === tokenId && saved.origin === origin) return saved.username;
  const me = await tgApi(env, 'getMe');
  if (!me.ok) throw new Error('Telegram bot token not valid: ' + (me.description || me.status));
  const hook = await tgApi(env, 'setWebhook', {
    url: origin + '/api/telegram/webhook', secret_token: secret, allowed_updates: ['message', 'my_chat_member'],
  });
  if (!hook.ok) throw new Error('Telegram webhook not set: ' + (hook.description || hook.status));
  await setSetting(db, 'tg_bot', JSON.stringify({ tokenId, origin, username: me.result.username }));
  return me.result.username;
}

export async function webhookSecretOk(db, header) {
  const secret = await getSetting(db, 'tg_secret');
  return !!secret && await sha256(String(header || '')) === await sha256(secret);
}

// ---- who is linked ----------------------------------------------------------------

export async function tgStatus(db, s) {
  if (s.admin) {
    const a = JSON.parse(await getSetting(db, 'tg_admin') || 'null');
    return a ? { linked: true, name: a.name } : { linked: false };
  }
  const x = await one(db, 'SELECT tg_chat_id, tg_name FROM experts WHERE id=?', s.expertId);
  return x && x.tg_chat_id ? { linked: true, name: x.tg_name || '' } : { linked: false };
}

export async function newLinkCode(db, s) {
  const code = randomCode();
  await run(db, 'DELETE FROM tg_links WHERE expires_at<?', Date.now());
  await run(db, 'INSERT INTO tg_links(code_hash,expert_id,is_admin,expires_at) VALUES(?,?,?,?)',
    await sha256(code), s.admin ? null : s.expertId, s.admin ? 1 : 0, Date.now() + LINK_TTL);
  return code;
}

export async function unlink(db, s) {
  if (s.admin) await run(db, "DELETE FROM settings WHERE key='tg_admin'");
  else await run(db, 'UPDATE experts SET tg_chat_id=NULL, tg_name=NULL WHERE id=?', s.expertId);
}

// A chat that blocked the bot or sent /stop: unlinked wherever it is linked.
async function unlinkChat(db, chatId) {
  const id = String(chatId);
  const a = JSON.parse(await getSetting(db, 'tg_admin') || 'null');
  if (a && String(a.chatId) === id) await run(db, "DELETE FROM settings WHERE key='tg_admin'");
  await run(db, 'UPDATE experts SET tg_chat_id=NULL, tg_name=NULL WHERE tg_chat_id=?', id);
}

// ---- webhook --------------------------------------------------------------------

export async function handleUpdate(env, db, u) {
  if (u.my_chat_member) {
    const m = u.my_chat_member;
    if (m.chat && m.chat.type === 'private' && m.new_chat_member && m.new_chat_member.status === 'kicked') await unlinkChat(db, m.chat.id);
    return;
  }
  const msg = u.message;
  if (!msg || !msg.chat || msg.chat.type !== 'private') return;
  const chatId = String(msg.chat.id);
  const text = String(msg.text || '').trim();
  const reply = t => tgApi(env, 'sendMessage', { chat_id: chatId, text: t });
  if (text === '/stop') { await unlinkChat(db, chatId); return reply('Unlinked. No more alerts.'); }
  const start = /^\/start(?:\s+([A-Za-z0-9_-]{1,64}))?$/.exec(text);
  if (!start) return reply('Alerts only. Reply in the portal.');
  if (!start[1]) return reply('Open this bot from the Connect Telegram button in the portal.');
  const hash = await sha256(start[1]);
  const link = await one(db, 'SELECT * FROM tg_links WHERE code_hash=? AND expires_at>?', hash, Date.now());
  await run(db, 'DELETE FROM tg_links WHERE code_hash=?', hash);
  if (!link) return reply('Link expired. Press Connect Telegram in the portal again.');
  const name = [msg.from && msg.from.first_name, msg.from && msg.from.last_name].filter(Boolean).join(' ') || (msg.from && msg.from.username) || 'Telegram';
  if (link.is_admin) {
    await setSetting(db, 'tg_admin', JSON.stringify({ chatId, name }));
    return reply('Linked to Tech Answer: Owner.');
  }
  const x = await one(db, 'SELECT id, name FROM experts WHERE id=?', link.expert_id);
  if (!x) return reply('Link expired. Press Connect Telegram in the portal again.');
  // One Telegram chat belongs to one expert.
  await run(db, 'UPDATE experts SET tg_chat_id=NULL, tg_name=NULL WHERE tg_chat_id=? AND id<>?', chatId, x.id);
  await run(db, 'UPDATE experts SET tg_chat_id=?, tg_name=? WHERE id=?', chatId, name, x.id);
  return reply('Linked to Tech Answer: ' + x.name + '.');
}

// ---- alerts ---------------------------------------------------------------------

const truckLabel = t => [t.unit && 'Unit ' + t.unit, t.vin && !t.unit && 'VIN ' + t.vin].filter(Boolean).join(' ') || 'Ticket ' + t.id;
const who = m => m.sender === 'customer' ? 'Customer' : m.sender === 'mechanic' ? 'Mechanic' : (m.author || 'Expert');
const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + '…' : s; };
// Codes as the portal shows them (common.js codeHead / codeSub); description as stored.
const codeLine = c => {
  const head = c.dtc || (c.spn != null ? `SPN ${c.spn} FMI ${c.fmi}` : '');
  const sub = [c.make, c.dtc && c.spn != null ? `SPN ${c.spn} FMI ${c.fmi}` : ''].filter(Boolean).join(' · ');
  return html([head, sub].filter(Boolean).join(' · ')) + (c.description ? '\n' + html(c.description) : '');
};

// { text, path } for an event, or null. path is the page path after the
// /admin or /expert home ('#t=12', '#devices').
async function eventText(db, event) {
  if (event.type === 'device') {
    const d = await one(db, `SELECT s.device, IFNULL(c.name, 'Expert · ' || e.name) AS name
                               FROM sessions s LEFT JOIN customers c ON c.id=s.customer_id LEFT JOIN experts e ON e.id=s.expert_id
                              WHERE s.is_admin=0 AND s.created_at IS NOT NULL AND (c.id IS NOT NULL OR e.id IS NOT NULL)
                              ORDER BY s.created_at DESC LIMIT 1`);
    if (!d) return null;
    return { text: `<b>${html(d.name)}</b>\nNew device: ${html(d.device)}`, path: '#devices', ownerOnly: true };
  }
  const t = await one(db, 'SELECT t.id, t.unit, t.vin, t.description, c.name FROM tickets t JOIN customers c ON c.id=t.customer_id WHERE t.id=?', event.ticketId);
  if (!t) return null;
  const head = `<b>${html(t.name)} · ${html(truckLabel(t))}</b>`;
  if (event.type === 'ticket') {
    const codes = await all(db, 'SELECT make, spn, fmi, dtc, description FROM ticket_codes WHERE ticket_id=? ORDER BY id', t.id);
    const parts = [head, 'New request', ...codes.map(codeLine)];
    if (t.description) parts.push(html(clip(t.description, MAX_BODY)));
    return { text: parts.join('\n'), path: '#t=' + t.id };
  }
  const m = await one(db, 'SELECT sender, kind, body, author FROM messages WHERE id=?', event.messageId);
  if (!m) return null;
  const line = clip(m.body || 'Photo', MAX_BODY); // a photo message has no text
  return { text: `${head}\n${html(who(m))}: ${html(line)}`, path: '#t=' + t.id };
}

async function send(env, db, chatId, text, url) {
  const payload = { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true };
  // Telegram takes only https links in buttons; a local test gets the link in the text.
  if (url.startsWith('https://')) payload.reply_markup = { inline_keyboard: [[{ text: 'Open ticket', url }]] };
  else payload.text += '\n' + html(url);
  let r = await tgApi(env, 'sendMessage', payload);
  if (r.status === 429 && r.retryAfter && r.retryAfter <= 10) {
    await new Promise(res => setTimeout(res, r.retryAfter * 1000));
    r = await tgApi(env, 'sendMessage', payload);
  }
  if (r.ok) return true;
  // Blocked bot, deleted account, unknown chat: that link is dead.
  if (r.status === 403 || (r.status === 400 && /chat not found|user is deactivated/i.test(r.description))) await unlinkChat(db, chatId);
  else console.log('telegram failed', r.status, r.description);
  return false;
}

export async function sendTest(env, db, s, origin) {
  const chatId = s.admin ? (JSON.parse(await getSetting(db, 'tg_admin') || 'null') || {}).chatId
    : (await one(db, 'SELECT tg_chat_id FROM experts WHERE id=?', s.expertId) || {}).tg_chat_id;
  if (!chatId) return false;
  return send(env, db, chatId, 'Test from Tech Answer', origin + (s.admin ? '/admin' : '/expert'));
}

// Same targets as notify() in push.js. { customerId } targets are skipped:
// customers do not get Telegram alerts.
export async function tgAlert(env, db, origin, event, ...targets) {
  if (!tgConfigured(env)) return;
  const chats = new Map(); // chat id -> home page; the first target wins
  for (const w of targets) {
    if (w.admin) {
      const a = JSON.parse(await getSetting(db, 'tg_admin') || 'null');
      if (a && !chats.has(String(a.chatId))) chats.set(String(a.chatId), '/admin');
    } else if (w.expertId) {
      const x = await one(db, 'SELECT tg_chat_id FROM experts WHERE id=? AND disabled=0', w.expertId);
      if (x && x.tg_chat_id && !chats.has(String(x.tg_chat_id))) chats.set(String(x.tg_chat_id), '/expert');
    }
  }
  if (!chats.size) return;
  const e = await eventText(db, event);
  if (!e) return;
  await Promise.all([...chats].map(([chatId, home]) => e.ownerOnly && home !== '/admin' ? null : send(env, db, chatId, e.text, origin + home + e.path)));
}
