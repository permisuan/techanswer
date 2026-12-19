// Shared by index.html (customer) and admin.html (mechanic).
'use strict';

const LOOKUP_URL = 'https://faultcode.pages.dev/';

const STATUS = { draft: 'Draft', new: 'New', reviewing: 'Reviewing', waiting: 'Waiting on customer', scheduled: 'Scheduled', done: 'Done', closed: 'Closed' };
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
const badge = st => `<span class="st st-${esc(st)}">${esc(STATUS[st] || st)}</span>`;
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

// Android Chrome / desktop: the browser hands over an install prompt.
let installPrompt = null, installRedraw = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; if (installRedraw) installRedraw(); });
addEventListener('appinstalled', () => { installPrompt = null; if (installRedraw) installRedraw(); });

// Install block, then notification block: buttons, or the iPhone Home Screen hint.
function pushBlock() {
  const inst = installPrompt && !standalone ? '<button type="button" class="btn" id="appInst">Install app</button>' : '';
  if (isIOS && !standalone) return '<p class="note">Install on iPhone (needed for notifications): tap Share, then Add to Home Screen, then open the app from the Home Screen. If it asks to log in, use the same login code.</p>';
  let p = '';
  if (pushSupported && Notification.permission === 'granted') p = '<p class="note">Notifications on.</p>';
  else if (!pushSupported) p = '';
  else if (Notification.permission === 'denied') p = '<p class="note">Notifications are blocked in the browser settings for this site.</p>';
  else p = '<button type="button" class="btn" id="pushOn">Turn on notifications</button>';
  return inst && p.startsWith('<button') ? `<div class="row">${inst}${p}</div>` : inst + p;
}

function wirePush(rerender) {
  installRedraw = () => { if (document.contains($('push'))) rerender(); else installRedraw = null; };
  const b = $('pushOn');
  if (b) b.onclick = async () => { b.disabled = true; try { await subscribePush(true); } catch (e) { alert(e.message); } rerender(); };
  const i = $('appInst');
  if (i) i.onclick = async () => { const p = installPrompt; installPrompt = null; if (p) { p.prompt(); await p.userChoice.catch(() => {}); } rerender(); };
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
