// Shared by index.html (customer), admin.html (mechanic) and expert.html.
'use strict';

const LOOKUP_URL = 'https://faultcode.pages.dev/';

// Status labels by viewer. The status follows the chat (see the router).
const STATUS = {
  staff: { new: 'New', replied: 'New message', waiting: 'Waiting on customer', resolved: 'Resolved' },
  // Customer: New until the first staff answer, then New message (red while
  // staff wrote last) until resolved.
  customer: { new: 'New', replied: 'New message', waiting: 'New message', resolved: 'Resolved' },
};
const STATUS_HOT = { staff: ['new', 'replied'], customer: ['waiting'] };
// Old service requests only.
const TRUCK_STATE = { down: 'Down', drivable: 'Can drive', scheduled: 'Scheduled maintenance' };

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(method, path, data) {
  const opt = { method, headers: {}, credentials: 'same-origin' };
  if (data instanceof Blob) { opt.body = data; opt.headers['Content-Type'] = data.type || 'application/octet-stream'; }
  else if (data !== undefined) { opt.body = JSON.stringify(data); opt.headers['Content-Type'] = 'application/json'; }
  let r;
  try { r = await fetch(path, opt); } catch { const e = new Error('No connection.'); e.status = 0; throw e; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'Error ' + r.status); e.status = r.status; throw e; }
  return j;
}

const when = ms => ms ? new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const badge = (st, view) => `<span class="st st-${esc(st)}${STATUS_HOT[view].includes(st) ? ' st-hot' : ''}">${esc(STATUS[view][st] || st)}</span>`;
const truckLabel = t => [t.unit && 'Unit ' + t.unit, t.vin && 'VIN ' + t.vin].filter(Boolean).join(' · ') || 'No unit';
const codeHead = c => c.dtc || (c.spn != null ? `SPN ${c.spn} FMI ${c.fmi}` : '');
const codeSub = c => [c.make, c.dtc && c.spn != null ? `SPN ${c.spn} FMI ${c.fmi}` : ''].filter(Boolean).join(' · ');
const mapLink = (lat, lng) => `https://maps.google.com/?q=${lat},${lng}`;

// VIN: 17 characters, no I/O/Q, North American check digit in position 9.
// A failed check digit is a warning only: some trucks are built without one.
function vinNote(v) {
  if (!v) return '';
  if (v.length !== 17) return 'VIN must be 17 characters (' + v.length + ' entered).';
  if (/[IOQ]/.test(v)) return 'VIN cannot contain I, O or Q.';
  const tr = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
  const w = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += (/\d/.test(v[i]) ? +v[i] : tr[v[i]]) * w[i];
  const cd = sum % 11 === 10 ? 'X' : String(sum % 11);
  return v[8] === cd ? '' : 'Check digit does not match. Check the VIN.';
}

// ---- photos -------------------------------------------------------------------

// Shrinks to 1600 px on the long side as JPEG. Drawing an <img> keeps the
// camera's orientation in current Safari and Chrome.
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Cannot read photo.')); i.src = url; });
    const w = img.naturalWidth, h = img.naturalHeight, s = Math.min(1, 1600 / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
    if (!b) throw new Error('Cannot read photo.');
    return b;
  } finally { URL.revokeObjectURL(url); }
}

let uploading = 0;
addEventListener('beforeunload', e => { if (uploading) { e.preventDefault(); e.returnValue = ''; } });

// Uploads each photo as soon as it is picked: one at a time, 3 retries with
// backoff, then "Tap to retry" on the tile.
function makeUploader(grid, urlFn, { onDone, onDelete } = {}) {
  const queue = [];
  let busy = false;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  function tile(item) {
    item.el.className = 'ph ' + item.state;
    item.el.querySelector('.s').textContent = { wait: '', up: '', ok: '', fail: 'Tap to retry', bad: item.msg || 'Not a photo' }[item.state];
  }
  async function next() {
    if (busy || !queue.length) return;
    busy = true;
    const item = queue.shift();
    try {
      item.state = 'up'; tile(item);
      if (!item.blob) {
        try { item.blob = await shrink(item.file); }
        catch { if (/^image\/(jpeg|png|webp)$/.test(item.file.type) && item.file.size <= 1.9e6) item.blob = item.file; else throw Object.assign(new Error('Photo format not supported.'), { status: 415 }); }
        item.el.querySelector('img').src = URL.createObjectURL(item.blob);
      }
      let lastErr;
      for (const delay of [0, 1500, 4000, 10000]) {
        if (delay) await wait(delay);
        try { const r = await api('POST', urlFn(), item.blob); item.id = r.id; lastErr = null; break; }
        catch (e) { lastErr = e; if (e.status >= 400 && e.status < 500) break; }
      }
      if (lastErr) throw lastErr;
      item.state = 'ok'; tile(item);
      if (onDelete) {
        const x = document.createElement('button'); x.type = 'button'; x.className = 'x'; x.setAttribute('aria-label', 'Remove photo'); x.textContent = '×';
        x.onclick = async () => { x.disabled = true; try { await onDelete(item.id); item.el.remove(); } catch (e) { x.disabled = false; alert(e.message); } };
        item.el.append(x);
      }
      onDone && onDone(item);
    } catch (e) {
      item.state = e.status >= 400 && e.status < 500 ? 'bad' : 'fail'; item.msg = e.message; tile(item);
      if (item.state === 'bad') uploading--;
    } finally {
      if (item.state === 'ok') uploading--;
      busy = false;
      next();
    }
  }
  return {
    add(files) {
      for (const file of files) {
        const el = document.createElement('div');
        el.innerHTML = '<img alt=""><span class="s"></span>';
        const item = { file, el, state: 'wait' };
        el.onclick = () => { if (item.state === 'fail') { item.state = 'wait'; tile(item); queue.push(item); next(); } };
        grid.append(el); tile(item);
        uploading++;
        queue.push(item);
      }
      next();
    },
  };
}

// "Take photo" opens the rear camera directly (capture), "Choose photos" opens
// the gallery. Both work in iPhone Safari and Android Chrome.
function photoButtons(idPrefix) {
  return `<div class="pb">
    <label class="btn" for="${idPrefix}Cam">Take photo</label><input id="${idPrefix}Cam" type="file" accept="image/*" capture="environment" hidden>
    <label class="btn" for="${idPrefix}Pick">Choose photos</label><input id="${idPrefix}Pick" type="file" accept="image/*" multiple hidden>
  </div>`;
}

function wirePhotoButtons(idPrefix, uploader) {
  for (const id of [idPrefix + 'Cam', idPrefix + 'Pick']) {
    const inp = $(id);
    inp.onchange = () => { if (inp.files.length) uploader.add([...inp.files]); inp.value = ''; };
  }
}

const photoTile = p => `<a class="ph ok" href="/api/photos/${p.id}" target="_blank" rel="noopener"><img src="/api/photos/${p.id}" alt="Photo" loading="lazy"></a>`;

// ---- push ---------------------------------------------------------------------

const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function b64uBytes(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, c => c.charCodeAt(0));
}

async function subscribePush(ask) {
  if (!pushSupported) return false;
  if (ask) { if (await Notification.requestPermission() !== 'granted') return false; }
  else if (Notification.permission !== 'granted') return false;
  await navigator.serviceWorker.register('/sw.js');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uBytes((await api('GET', '/api/push/key')).key) });
  await api('POST', '/api/push/subscribe', { endpoint: sub.endpoint });
  return true;
}

// ---- app install --------------------------------------------------------------

// The worker is registered on every load: Android Chrome needs it to install
// the app, and it keeps the page shell for opening without a connection.
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

// Android Chrome / desktop: the browser hands over an install prompt. It is not
// suppressed, so Chrome can show its own install bar too; the button reuses it.
let installPrompt = null, installRedraw = null;
addEventListener('beforeinstallprompt', e => { installPrompt = e; if (installRedraw) installRedraw(); });
addEventListener('appinstalled', () => { installPrompt = null; localStorage.setItem('ta-installed', '1'); if (installRedraw) installRedraw(); });
if (standalone) localStorage.setItem('ta-installed', '1');
// Not on iPhone (no install API there): an install button is shown whenever the
// app is not installed, also before or without the browser's install prompt.
const showInstallBtn = () => !isIOS && !standalone && localStorage.getItem('ta-installed') !== '1';
const INSTALL_FALLBACK = 'If the button does not work: open the browser menu and choose Install app or Add to Home screen.';

// The install button's tap: the browser's install dialog, or a hint to use the menu.
async function installApp(after, errEl) {
  const p = installPrompt;
  if (!p) { if (errEl) errEl.textContent = 'This browser did not offer install. Use the browser menu.'; return; }
  installPrompt = null;
  try { await p.prompt(); await p.userChoice; } catch {}
  after();
}

// Install block, then notification block: buttons, or the iPhone Home Screen hint.
function pushBlock() {
  const inst = showInstallBtn() ? '<button type="button" class="btn" id="appInst">Add to Home Screen</button>' : '';
  if (isIOS && !standalone) return '<p class="note">Install on iPhone (needed for notifications): tap Share, then Add to Home Screen, then open the app from the Home Screen. If it asks to log in, use the same login code.</p>';
  let p = '';
  if (pushSupported && Notification.permission === 'granted') p = '<p class="note">Notifications on.</p>';
  else if (!pushSupported) p = '';
  else if (Notification.permission === 'denied') p = '<p class="note">Notifications are blocked in the browser settings for this site.</p>';
  else p = '<button type="button" class="btn" id="pushOn">Turn on notifications</button>';
  if (!inst) return p;
  const fb = `<p class="note">${INSTALL_FALLBACK}</p><p class="err" id="appInstErr"></p>`;
  return p.startsWith('<button') ? `<div class="row">${inst}${p}</div>${fb}` : inst + fb + p;
}

function wirePush(rerender) {
  installRedraw = () => { if (document.contains($('push'))) rerender(); else installRedraw = null; };
  const b = $('pushOn');
  if (b) b.onclick = async () => { b.disabled = true; try { await subscribePush(true); } catch (e) { alert(e.message); } rerender(); };
  const i = $('appInst');
  if (i) i.onclick = () => installApp(rerender, $('appInstErr'));
}

// ---- photo viewer ---------------------------------------------------------------

// In a Home Screen app on iPhone a new tab opens in Safari, which does not have
// the app's login, so photos open in a full-screen view inside the app instead.
if (standalone) document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a.ph[href^="/api/photos/"]');
  if (!a || e.defaultPrevented || e.button) return;
  e.preventDefault();
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="ovbar"><b>Photo</b><button type="button" class="btn">Close</button></div><div class="ovbody photo"><img alt="Photo" src="${esc(a.getAttribute('href'))}"></div>`;
  ov.querySelector('button').onclick = () => { ov.remove(); document.body.classList.remove('lock'); };
  document.body.append(ov);
  document.body.classList.add('lock');
});

// Keep this phone's subscription tied to whoever is logged in now.
function syncPush() { subscribePush(false).catch(() => {}); }

function pollWhileVisible(fn, ms) {
  let t;
  const tick = async () => { if (document.visibilityState === 'visible') { try { await fn(); } catch {} } t = setTimeout(tick, ms); };
  t = setTimeout(tick, ms);
  return () => clearTimeout(t);
}

// ---- live updates ---------------------------------------------------------------

// The service worker posts {type:'ta-update'} when a push arrives, so an open
// chat or list refreshes at once instead of waiting for its next poll.
const liveHooks = new Set();
function onLiveUpdate(fn) { liveHooks.add(fn); return () => liveHooks.delete(fn); }
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => {
  if (e.data && e.data.type === 'ta-update') for (const f of liveHooks) f();
});

// ---- device name ------------------------------------------------------------------

// Prefilled device name at login. On iPhone the Home Screen app and Safari keep
// separate logins, so they get different names.
function guessDevice() {
  const ua = navigator.userAgent;
  const ipad = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const d = ipad ? 'iPad' : /iPhone|iPod/.test(ua) ? 'iPhone' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android phone' : 'Android tablet')
    : /Windows/.test(ua) ? 'Windows PC' : /CrOS/.test(ua) ? 'Chromebook' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux PC' : 'Computer';
  return isIOS && standalone ? d + ' app' : d;
}

// ---- login (customers and experts) ----------------------------------------------

// Login code + device name. A code works on the customer's or expert's device
// limit; each login names its device so the mechanic can tell them apart and
// remove one. done(role) runs after a successful login.
function loginForm(box, { msg = '', code = '', done }) {
  box.innerHTML = `<h1>Log in</h1>
    <form id="f"><label for="code">Login code</label>
    <input id="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" value="${esc(code)}">
    <label for="dev">Device name</label>
    <input id="dev" autocomplete="off" maxlength="40" value="${esc(guessDevice())}">
    <p class="err" id="e">${esc(msg)}</p><button class="btn main">Log in</button></form>`;
  $('f').onsubmit = async e => {
    e.preventDefault();
    const b = e.submitter || $('f').querySelector('button');
    b.disabled = true; $('e').textContent = '';
    try { const r = await api('POST', '/api/login', { code: $('code').value, device: $('dev').value }); done(r.role); }
    catch (x) { $('e').textContent = x.message; b.disabled = false; }
  };
}

// ---- setup: install app + notifications (customers and experts) ------------------

// Shown after login and on each open until both steps are done, or until Skip
// on this device. Browsers only install after a tap, so step 1 is that tap (or
// the iPhone Share steps); step 2 asks for notification permission.
const appName = () => (document.querySelector('meta[name="apple-mobile-web-app-title"]') || {}).content || 'Tech Answer';
const installDone = () => standalone || localStorage.getItem('ta-installed') === '1';
// iPhone Safari has no push outside the Home Screen app: that waits for step 1.
const notifyDone = () => pushSupported ? Notification.permission !== 'default' : !(isIOS && !standalone);
const needsSetup = () => localStorage.getItem('ta-setup-skipped') !== '1' && !(installDone() && notifyDone());

function showSetup(box, done) {
  const draw = () => {
    if (!document.contains(box)) return;
    const name = esc(appName());
    let inst;
    if (standalone) inst = '<p class="note">Installed.</p>';
    else if (localStorage.getItem('ta-installed') === '1') inst = `<p class="note">Installed. Open ${name} from the home screen.</p>`;
    else if (isIOS) inst = `<ol class="steps"><li>Tap Share (square with arrow).</li><li>Tap Add to Home Screen.</li><li>Tap Add.</li>
      <li>Open ${name} from the Home Screen.</li><li>In the app, log in again with the same code.</li></ol>`;
    else inst = `<button type="button" class="btn main" id="suInst">Add to Home Screen</button>
      <p class="note">${INSTALL_FALLBACK}</p><p class="err" id="suInstErr"></p>`;
    let note;
    if (!pushSupported) note = isIOS && !standalone ? '<p class="note">Available after step 1, in the app.</p>' : '<p class="note">Not supported in this browser.</p>';
    else if (Notification.permission === 'granted') note = '<p class="note">On.</p>';
    else if (Notification.permission === 'denied') note = '<p class="note">Blocked. Allow notifications for this site in the phone settings.</p>';
    else note = '<button type="button" class="btn main" id="suPush">Turn on notifications</button>';
    const all = installDone() && notifyDone();
    box.innerHTML = `<h1>Setup</h1>
      <section class="step${installDone() ? ' done' : ''}"><h2>1. Install app</h2>${inst}</section>
      <section class="step${notifyDone() ? ' done' : ''}"><h2>2. Notifications</h2>${note}<p class="err" id="suErr"></p></section>
      <div class="row">${all ? '<button type="button" class="btn main" id="suGo">Continue</button>' : '<button type="button" class="btn" id="suSkip">Skip</button>'}</div>`;
    const i = $('suInst');
    if (i) i.onclick = () => installApp(draw, $('suInstErr'));
    const n = $('suPush');
    if (n) n.onclick = async () => {
      n.disabled = true;
      try { await subscribePush(true); draw(); } catch (e) { draw(); if ($('suErr')) $('suErr').textContent = e.message; }
    };
    if ($('suGo')) $('suGo').onclick = () => { installRedraw = null; done(); };
    if ($('suSkip')) $('suSkip').onclick = () => { localStorage.setItem('ta-setup-skipped', '1'); installRedraw = null; done(); };
  };
  installRedraw = draw;
  scrollTo(0, 0);
  draw();
}

// ---- live chat --------------------------------------------------------------------

// Thread + composer for a sent ticket. `d` is the ticket detail already loaded;
// after that only new messages are fetched (/messages?after=), every 3 s while
// the page is visible, every 10 s after 2 minutes without new messages, and at
// once on a push. Returns { stop, poll }. `me` is 'customer', 'mechanic' or
// 'expert' (with myId: an expert's own messages, not other experts'). A resolved
// ticket hides the composer and is polled only on a push or when the page shows
// again, so a reopen brings the composer back.
function chatThread(box, d, { me, myId, onStatus }) {
  const id = d.ticket.id;
  const mine = m => m.sender === me && (me !== 'expert' || m.expert_id === myId);
  const who = m => m.sender === 'customer' ? 'Customer' : m.sender === 'expert' ? (m.author || 'Expert') : 'Mechanic';
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  box.innerHTML = `<div class="msgs" id="msgs"></div>
    <div class="composer">
      <div class="grid" id="cgrid"></div>
      <div class="cbar"><textarea id="reply" rows="1" aria-label="Message"></textarea><button type="button" class="btn main" id="sendMsg">Send</button></div>
      ${photoButtons('c')}
    </div>`;
  const msgs = $('msgs'), ta = $('reply');
  const drawn = new Set(), photos = {};
  let lastId = 0, lastActivity = Date.now(), timer = null, stopped = false, busy = false, again = false, locked = false;

  const nearBottom = () => innerHeight + scrollY >= document.documentElement.scrollHeight - 160;
  const toBottom = () => scrollTo(0, document.documentElement.scrollHeight);

  function bubble(m) {
    const el = document.createElement('div');
    el.className = 'msg ' + (m.kind === 'status' ? 'status' : mine(m) ? 'me' : '');
    el.dataset.id = m.id;
    // Messages and status changes by someone else name who wrote them.
    const by = mine(m) ? '' : who(m) + ' · ';
    el.innerHTML = `${esc(m.body)}${(photos[m.id] || []).map(photoTile).join('')}<span class="w">${by}${esc(when(m.created_at))}</span>`;
    return el;
  }
  // Keep the thread in id order, with unsent messages last.
  function place(el, mid) {
    const after = [...msgs.children].find(c => c.dataset.id ? +c.dataset.id > mid : c.classList.contains('pending'));
    msgs.insertBefore(el, after || null);
  }
  function add(list, ph) {
    for (const p of ph) if (p.message_id) (photos[p.message_id] ||= []).push(p);
    let n = 0;
    for (const m of list) {
      lastId = Math.max(lastId, m.id);
      if (drawn.has(m.id)) continue;
      drawn.add(m.id); n++;
      place(bubble(m), m.id);
    }
    const empty = msgs.querySelector('.empty');
    if (drawn.size || msgs.querySelector('.pending')) { if (empty) empty.remove(); }
    else if (!empty) msgs.innerHTML = '<p class="note empty">No messages.</p>';
    return n;
  }

  async function poll() {
    if (stopped) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      const r = await api('GET', `/api/tickets/${id}/messages?after=${lastId}`);
      if (stopped) return;
      const stick = nearBottom();
      if (add(r.messages, r.photos)) { lastActivity = Date.now(); if (stick) toBottom(); }
      onStatus && onStatus(r.status);
      lock(r.status === 'resolved');
    } catch {} finally {
      busy = false;
      if (again) { again = false; poll(); }
    }
  }
  const delay = () => Date.now() - lastActivity > 120000 ? 10000 : 3000;
  function schedule() {
    clearTimeout(timer);
    if (!stopped && !locked && document.visibilityState === 'visible') timer = setTimeout(async () => { await poll(); schedule(); }, delay());
  }
  const wake = () => { if (document.visibilityState === 'visible') { poll(); schedule(); } else clearTimeout(timer); };
  const active = () => { lastActivity = Date.now(); schedule(); };

  async function send(text, el) {
    if (!el) {
      el = document.createElement('div');
      el.className = 'msg me pending';
      el.innerHTML = `${esc(text)}<span class="w"></span>`;
      msgs.append(el);
      const empty = msgs.querySelector('.empty'); if (empty) empty.remove();
      toBottom();
    }
    el.classList.remove('failed'); el.onclick = null;
    el.querySelector('.w').textContent = 'Sending…';
    try {
      const r = await api('POST', `/api/tickets/${id}/messages`, { body: text });
      // A poll may have drawn it already. lastId is left to the poll, so a
      // message from the other side sent just before is not skipped.
      if (drawn.has(r.message.id)) el.remove();
      else { drawn.add(r.message.id); el.remove(); place(bubble(r.message), r.message.id); }
      active();
    } catch (e) {
      el.classList.add('failed');
      el.querySelector('.w').textContent = 'Not sent. Tap to retry';
      el.onclick = () => send(text, el);
    }
  }
  function submit() {
    const text = ta.value.trim();
    if (!text) return;
    ta.value = ''; grow();
    send(text);
  }
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 4, 160) + 'px'; };
  ta.oninput = grow;
  ta.onkeydown = e => { if (fine && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } };
  $('sendMsg').onclick = () => { submit(); if (fine) ta.focus(); };

  const up = makeUploader($('cgrid'), () => `/api/tickets/${id}/photos`, { onDone: async item => { active(); await poll(); item.el.remove(); toBottom(); } });
  wirePhotoButtons('c', up);

  add(d.messages, d.photos);
  if (drawn.size) requestAnimationFrame(toBottom);
  const offLive = onLiveUpdate(wake);
  document.addEventListener('visibilitychange', wake);
  addEventListener('online', wake);
  function stop() { stopped = true; clearTimeout(timer); offLive(); document.removeEventListener('visibilitychange', wake); removeEventListener('online', wake); }
  // Resolved: nothing can be written until staff reopen it.
  function lock(on) {
    if (on === locked) return;
    locked = on;
    box.querySelector('.composer').hidden = on;
    if (!on) { lastActivity = Date.now(); schedule(); } else clearTimeout(timer);
  }
  lock(d.ticket.status === 'resolved');
  schedule();
  return { poll: () => { active(); return poll(); }, stop };
}
