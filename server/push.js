import { all, run, getSetting, setSetting } from './db.js';

// Web push without a payload. The service worker fetches the text from
// /api/notify/latest when the push arrives, so only VAPID signing is needed here
// (no payload encryption).

// Push services a subscription may point at. Anything else is refused, so a
// request cannot make the server call an arbitrary URL.
const PUSH_HOSTS = [/\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.notify\.windows\.com$/];

export function pushEndpointAllowed(endpoint, env) {
  let u;
  try { u = new URL(endpoint); } catch { return false; }
  const extra = (env.PUSH_TEST_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (extra.includes(u.host)) return true;
  return u.protocol === 'https:' && PUSH_HOSTS.some(r => r.test(u.hostname));
}

const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uText = s => b64u(new TextEncoder().encode(s));

// Key pair is made on first use and kept in the settings table.
export async function vapidKeys(db) {
  const saved = await getSetting(db, 'vapid');
  if (saved) {
    const { publicKey, privateJwk } = JSON.parse(saved);
    return { publicKey, privateKey: await crypto.subtle.importKey('jwk', privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']) };
  }
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicKey = b64u(await crypto.subtle.exportKey('raw', pair.publicKey));
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  await setSetting(db, 'vapid', JSON.stringify({ publicKey, privateJwk }));
  return { publicKey, privateKey: pair.privateKey };
}

export async function vapidJwt(privateKey, audience, subject) {
  const head = b64uText(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64uText(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, new TextEncoder().encode(head + '.' + body));
  return head + '.' + body + '.' + b64u(sig);
}

async function sendOne(db, keys, subject, sub) {
  const aud = new URL(sub.endpoint).origin;
  const jwt = await vapidJwt(keys.privateKey, aud, subject);
  try {
    const r = await fetch(sub.endpoint, {
      method: 'POST',
      headers: { TTL: '86400', Urgency: 'high', Authorization: `vapid t=${jwt}, k=${keys.publicKey}`, 'Content-Length': '0' },
    });
    if (r.status === 404 || r.status === 410) await run(db, 'DELETE FROM push_subs WHERE id=?', sub.id);
  } catch (e) {
    console.log('push failed', sub.id, String(e));
  }
}

// Each target: { admin: true }, { customerId }, or { experts: true, except }
// (every expert but `except`, the one who wrote).
export async function notify(db, origin, ...targets) {
  const subs = [];
  for (const w of targets) {
    if (w.admin) subs.push(...await all(db, 'SELECT id, endpoint FROM push_subs WHERE is_admin=1'));
    else if (w.customerId) subs.push(...await all(db, 'SELECT id, endpoint FROM push_subs WHERE customer_id=? AND is_admin=0', w.customerId));
    else if (w.experts) subs.push(...await all(db, 'SELECT id, endpoint FROM push_subs WHERE expert_id IS NOT NULL AND expert_id<>? AND is_admin=0', w.except || 0));
  }
  if (!subs.length) return;
  const keys = await vapidKeys(db);
  await Promise.all(subs.map(s => sendOne(db, keys, origin, s)));
}
