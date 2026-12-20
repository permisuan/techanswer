// Staff pages: admin.html (the mechanic, <body data-role="admin">) and
// expert.html (an expert, data-role="expert"). The owner sees every customer and
// ticket. An expert adds customers and sees only their own customers and those
// customers' tickets; experts and the Devices tab are the owner's.
'use strict';
const ROLE = document.body.dataset.role;
const HOME = ROLE === 'admin' ? '/admin' : '/expert';
const v = $('v');
const FILTERS = [['open', 'Open'], ...Object.entries(STATUS.staff), ['all', 'All']];
let me = null, stopPoll = null, filter = sessionStorage.getItem('ta-filter') || 'open';
if (!FILTERS.some(([k]) => k === filter)) filter = 'open'; // a status from before

async function start() {
  // Expert login link: #login=XXXXX-XXXXX fills in the form.
  const code = ROLE === 'expert' && /^#login=/.test(location.hash) ? new URLSearchParams(location.hash.slice(1)).get('login') || '' : '';
  if (code) history.replaceState(null, '', location.pathname);
  me = null;
  let m;
  try { m = await api('GET', '/api/me'); } catch (e) { if (e.status === 401) return showLogin('', code); return fatal(e); }
  // Each role has its own page.
  if (m.role !== ROLE) {
    if (m.role === 'admin') return location.replace('/admin');
    if (m.role === 'expert') return location.replace('/expert');
    if (ROLE === 'expert') return location.replace('/');
    return showLogin();
  }
  me = m;
  $('out').hidden = false;
  syncPush();
  if (ROLE === 'expert' && needsSetup()) return showSetup(v, route);
  route();
}

function fatal(e) { v.innerHTML = `<p class="err">${esc(e.message)}</p><button class="btn" onclick="location.reload()">Reload</button>`; }
$('out').onclick = async () => { await api('POST', '/api/logout').catch(() => {}); location.replace(HOME); };
addEventListener('hashchange', () => {
  if (/^#login=/.test(location.hash)) return start();
  if (me) route();
});

function route() {
  if (stopPoll) { stopPoll(); stopPoll = null; }
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.has('t')) return showTicket(+h.get('t'));
  if (h.has('customers')) return showCustomers();
  if (ROLE === 'admin') {
    if (h.has('experts')) return showExperts();
    if (h.has('devices')) return showDevices();
  }
  showTickets();
}

function showLogin(msg = '', code = '') {
  $('out').hidden = true;
  if (ROLE === 'expert') return loginForm(v, { msg, code, done: start });
  v.innerHTML = `<h1>Admin log in</h1><form id="f"><label for="code">Admin code</label>
    <input id="code" type="password" autocomplete="current-password"><p class="err" id="e">${esc(msg)}</p><button class="btn main">Log in</button></form>`;
  $('f').onsubmit = async e => {
    e.preventDefault();
    try { await api('POST', '/api/admin/login', { code: $('code').value }); start(); }
    catch (x) { $('e').textContent = x.message; }
  };
}

const TABS = ROLE === 'admin' ? [['t', '#', 'Tickets'], ['c', '#customers', 'Customers'], ['e', '#experts', 'Experts'], ['d', '#devices', 'Devices']]
  : [['t', '#', 'Tickets'], ['c', '#customers', 'Customers']];
const tabs = cur => `<nav class="tabs">${TABS
  .map(([k, h, l]) => `<a href="${h}" aria-current="${cur === k}">${l}</a>`).join('')}</nav>`;

// Log out one customer or expert device (Customers, Experts and Devices tabs).
async function removeDevice(id, name, reload) {
  if (!confirm(`Log out ${name}?`)) return;
  try { await api('DELETE', `/api/admin/devices/${id}`); reload(); }
  catch (e) { alert(e.message); }
}
const deviceName = d => d.device || 'Device from before names';
const deviceTimes = d => `${d.created_at ? 'Logged in ' + esc(when(d.created_at)) : ''}${d.created_at && d.last_seen_at ? ' · ' : ''}${d.last_seen_at ? 'Last used ' + esc(when(d.last_seen_at)) : ''}`;

// ---- Telegram alerts -------------------------------------------------------------

// Hidden until TELEGRAM_BOT_TOKEN is set. Connect opens the bot in Telegram with a
// one-time code (Open Telegram link); this block then checks every 3 s (2 minutes) until the link shows.
let tgWait = null;
async function telegramBlock(box) {
  if (tgWait) { clearInterval(tgWait); tgWait = null; }
  let st;
  try { st = await api('GET', '/api/telegram'); } catch { return; }
  if (!document.contains(box) || !st.configured) return;
  const draw = (st, msg = '') => {
    box.innerHTML = st.linked
      ? `<p class="note">Telegram alerts: ${esc(st.name)}. Sound: open the bot chat in Telegram, then Notifications, then Sound.</p>
         <div class="row"><button type="button" class="btn" id="tgTest">Send test</button><button type="button" class="btn" id="tgOff">Disconnect Telegram</button></div>`
      : '<div class="row"><button type="button" class="btn" id="tgOn">Connect Telegram</button></div>';
    if (msg) box.insertAdjacentHTML('beforeend', `<p class="err">${esc(msg)}</p>`);
    const on = $('tgOn'), test = $('tgTest'), off = $('tgOff');
    if (on) on.onclick = async () => {
      on.disabled = true;
      let r;
      try { r = await api('POST', '/api/telegram/link'); } catch (e) { return draw(st, e.message); }
      // A real link tapped by the user: no popup blocker, and this page stays open
      // to see the link arrive.
      box.innerHTML = `<div class="row"><a class="btn main" href="${esc(r.url)}" target="_blank" rel="noopener">Open Telegram</a></div>
        <p class="note">In Telegram tap Start. Link valid 10 minutes.</p>`;
      const until = Date.now() + 120000;
      tgWait = setInterval(async () => {
        if (!document.contains(box) || Date.now() > until) { clearInterval(tgWait); tgWait = null; if (document.contains(box)) draw(st); return; }
        try { const n = await api('GET', '/api/telegram'); if (n.linked) { clearInterval(tgWait); tgWait = null; draw(n); } } catch {}
      }, 3000);
    };
    if (test) test.onclick = async () => {
      test.disabled = true;
      try { await api('POST', '/api/telegram/test'); test.textContent = 'Sent'; }
      catch (e) { draw(await api('GET', '/api/telegram').catch(() => st), e.message); }
    };
    if (off) off.onclick = async () => {
      off.disabled = true;
      try { await api('DELETE', '/api/telegram'); draw({ linked: false }); } catch (e) { draw(st, e.message); }
    };
  };
  draw(st);
}

// ---- ticket list --------------------------------------------------------------

async function showTickets() {
  v.innerHTML = `${tabs('t')}<div id="push"></div><div id="tg"></div>
    <select id="flt" aria-label="Status">${FILTERS.map(([k, l]) => `<option value="${k}" ${k === filter ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
    <div id="list"><p class="note">Loading…</p></div>`;
  const drawPush = () => { $('push').innerHTML = pushBlock(); wirePush(drawPush); };
  drawPush();
  telegramBlock($('tg'));
  $('flt').onchange = () => { filter = $('flt').value; sessionStorage.setItem('ta-filter', filter); load(); };
  const load = async () => {
    const list = await api('GET', '/api/admin/tickets?status=' + encodeURIComponent(filter));
    $('list').innerHTML = list.length ? `<ul class="list">${list.map(t => `<li><a href="#t=${t.id}">
      <span class="t">${t.unread ? '<span class="dot" title="New from customer"></span>' : ''}${esc(t.customer_name)} · ${esc(truckLabel(t))}</span>${badge(t.status, 'staff')}
      ${t.codes || t.expert_name ? `<div class="m">${[t.codes, t.expert_name].filter(Boolean).map(esc).join(' · ')}</div>` : ''}
      <div class="m">${esc(when(t.updated_at))}</div></a></li>`).join('')}</ul>` : '<p class="note">No tickets.</p>';
  };
  try { await load(); } catch (e) { $('list').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  const stopP = pollWhileVisible(load, 20000), offLive = onLiveUpdate(() => load().catch(() => {}));
  stopPoll = () => { stopP(); offLive(); };
}

// ---- ticket -------------------------------------------------------------------

async function showTicket(id) {
  v.innerHTML = '<p class="note">Loading…</p>';
  let d;
  try { d = await api('GET', `/api/tickets/${id}`); } catch (e) { return fatal(e); }
  const t = d.ticket;
  const tel = t.customer_phone ? `<a href="tel:${esc(t.customer_phone)}">${esc(t.customer_phone)}</a>` : '';
  v.innerHTML = `<p><a href="#">‹ Tickets</a></p>
    <h1>${esc(t.customer_name)} · ${esc(truckLabel(t))}<span id="st">${badge(t.status, 'staff')}</span></h1>
    <dl class="kv">
      <dt>Sent</dt><dd>${esc(when(t.sent_at))}</dd>
      ${t.unit ? `<dt>Unit</dt><dd>${esc(t.unit)}</dd>` : ''}
      ${t.vin ? `<dt>VIN</dt><dd>${esc(t.vin)}${vinNote(t.vin) ? ` <span class="warn">${esc(vinNote(t.vin))}</span>` : ''}</dd>` : ''}
      ${tel ? `<dt>Phone</dt><dd>${tel}</dd>` : ''}
      ${t.truck_state ? `<dt>Truck</dt><dd>${esc(TRUCK_STATE[t.truck_state])}</dd>` : ''}
      ${t.location_text || t.lat != null ? `<dt>Location</dt><dd>${esc(t.location_text)}${t.lat != null ? ` <a href="${mapLink(t.lat, t.lng)}" target="_blank" rel="noopener">Map</a>` : ''}</dd>` : ''}
      ${t.preferred_time ? `<dt>Preferred</dt><dd>${esc(t.preferred_time)}</dd>` : ''}
    </dl>
    ${d.codes.length ? `<h2>Codes</h2><ul class="codes">${d.codes.map(c => `<li><div><div class="c">${esc(codeHead(c))}</div><div class="d">${esc(c.description)}</div><div class="s">${esc(codeSub(c))}${c.applies_to ? ' · ' + esc(c.applies_to) : ''}</div></div></li>`).join('')}</ul>` : ''}
    ${t.description ? `<h2>Description</h2><p style="white-space:pre-wrap">${esc(t.description)}</p>` : ''}
    ${d.photos.some(p => !p.message_id) ? `<h2>Photos</h2><div class="grid">${d.photos.filter(p => !p.message_id).map(photoTile).join('')}</div>` : ''}
    <h2>Messages</h2><div id="chat"></div>
    <p class="err" id="re"></p><button type="button" class="btn" id="resolve" ${t.status === 'resolved' ? 'hidden' : ''}>Resolve</button><button type="button" class="btn" id="reopen" ${t.status === 'resolved' ? '' : 'hidden'}>Reopen</button>`;
  let st = t.status;
  const chat = chatThread($('chat'), d, { me: ROLE === 'admin' ? 'mechanic' : 'expert', myId: me.expertId, onStatus: s => {
    if (s !== st) { st = s; $('st').innerHTML = badge(s, 'staff'); }
    $('resolve').hidden = s === 'resolved'; $('reopen').hidden = s !== 'resolved';
  } });
  stopPoll = chat.stop;
  const act = async (b, path) => {
    b.disabled = true; $('re').textContent = '';
    try { await api('POST', `/api/admin/tickets/${id}/${path}`); await chat.poll(); }
    catch (e) { $('re').textContent = e.message; }
    b.disabled = false;
  };
  $('resolve').onclick = () => { if (confirm('Resolve this request? The chat closes until it is reopened.')) act($('resolve'), 'resolve'); };
  $('reopen').onclick = () => act($('reopen'), 'reopen');
}

// ---- customers ----------------------------------------------------------------

// The login code stays visible here so it can be sent again at any time.
function codeBox(name, phone, code, link) {
  const sep = isIOS ? '&' : '?';
  return `<p class="mono" style="margin:0 0 6px">${esc(code)}</p>
    <p style="margin:0 0 10px;overflow-wrap:anywhere">${esc(link)}</p>
    <div class="row"><button type="button" class="btn" data-copy="${esc(link)}">Copy link</button>
    <a class="btn" href="sms:${esc(phone || '')}${sep}body=${encodeURIComponent('Login link: ' + link)}">Text it</a></div>`;
}

function wireCopy(root) {
  root.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { prompt('Copy the link:', b.dataset.copy); }
  });
}

// Customers and experts share the card: login code, devices with the limit,
// New code, Disable, Delete.
const PEOPLE = {
  c: { api: '/api/admin/customers', list: 'customers', one: 'customer', tab: 'c', title: 'Customers' },
  e: { api: '/api/admin/experts', list: 'experts', one: 'expert', tab: 'e', title: 'Experts' },
};

// experts: the owner's list for assigning a customer to an expert (customers only).
function personCard(k, c, step, min, experts) {
  const sub = k === 'c' ? [c.phone, c.email].filter(Boolean).map(esc).concat(`${c.tickets} tickets`).join(' · ')
                        : [c.phone].filter(Boolean).map(esc).concat(`${c.messages} messages`, `${c.customers} customers`).join(' · ');
  const assign = k === 'c' && experts ? `<label for="ex${c.id}">Expert</label>
      <select id="ex${c.id}" data-ex="${c.id}"><option value="">Owner</option>${experts.map(x => `<option value="${x.id}" ${x.id === c.expert_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : '';
  return `<li class="cust">
      <div class="t">${esc(c.name)}${c.disabled ? '<span class="st">Disabled</span>' : ''}</div>
      <div class="m">${sub}</div>${assign}
      <h3>Login code</h3>
      ${c.code ? codeBox(c.name, c.phone, c.code, c.link) : '<p class="note" style="margin:0 0 8px">Code not stored (made before codes were kept).</p>'}
      <h3>Devices (${c.devices.length} of ${c.max_devices})</h3>
      ${c.devices.length ? `<ul class="devs">${c.devices.map(d => `<li><div><b>${esc(deviceName(d))}</b>
        <div class="m">${deviceTimes(d)}</div></div>
        <button type="button" class="btn" data-rm="${d.id}" data-n="${esc(d.device || 'this device')}">Remove</button></li>`).join('')}</ul>` : '<p class="note" style="margin:0 0 8px">No devices logged in.</p>'}
      <div class="row" style="margin-top:8px"><button type="button" class="btn" data-lim="${c.id}" data-to="${c.max_devices + step}">+${step} devices</button>
      <button type="button" class="btn" data-lim="${c.id}" data-to="${c.max_devices - step}" ${c.max_devices - step < Math.max(min, c.devices.length) ? 'disabled' : ''}>−${step}</button></div>
      <div class="row" style="margin-top:8px"><button type="button" class="btn" data-code="${c.id}" data-n="${esc(c.name)}" data-has="${c.code ? 1 : 0}">${c.code ? 'New code' : 'Make code'}</button>
      <button type="button" class="btn" data-dis="${c.id}" data-v="${c.disabled ? 0 : 1}">${c.disabled ? 'Enable' : 'Disable'}</button>
      <button type="button" class="btn danger" data-del="${c.id}" data-n="${esc(c.name)}" data-t="${k === 'c' ? c.tickets : c.messages}" data-c="${c.customers || 0}">Delete ${k === 'c' ? 'customer' : 'expert'}</button></div></li>`;
}

function deleteText(k, name, n, nc) {
  return k === 'c'
    ? `Delete ${name}? This deletes ${n} ticket${n === 1 ? '' : 's'} with their messages and photos, their trucks and devices, and their login code. This cannot be undone.`
    : `Delete ${name}? This logs out their devices and deletes their login code. Their ${n} message${n === 1 ? '' : 's'} stay in the tickets. Their ${nc} customer${nc === 1 ? '' : 's'} move to you. This cannot be undone.`;
}

const showCustomers = () => showPeople('c');
const showExperts = () => showPeople('e');

async function showPeople(k) {
  const P = PEOPLE[k];
  v.innerHTML = `${tabs(P.tab)}<div id="shown"></div>
    <h2>Add ${P.one}</h2><form id="add">
    <label for="cn">Name</label><input id="cn" autocomplete="off">
    <label for="cp">Phone</label><input id="cp" type="tel" autocomplete="off">
    ${k === 'c' ? '<label for="ce">Email</label><input id="ce" type="email" autocomplete="off">' : ''}
    <p class="err" id="e"></p><button class="btn main">Add ${P.one}</button></form>
    <h2>${P.title}</h2><div id="list"><p class="note">Loading…</p></div>`;
  $('add').onsubmit = async e => {
    e.preventDefault();
    $('e').textContent = '';
    try {
      const name = $('cn').value, phone = $('cp').value;
      const r = await api('POST', P.api, k === 'c' ? { name, phone, email: $('ce').value } : { name, phone });
      $('shown').innerHTML = `<div class="box"><p style="margin:0 0 6px"><b>${esc(name)}</b>: login code</p>${codeBox(name, phone, r.code, r.link)}</div>`;
      wireCopy($('shown'));
      $('add').reset(); load(); scrollTo(0, 0);
    } catch (x) { $('e').textContent = x.message; }
  };
  const load = async () => {
    const r = await api('GET', P.api);
    if (!$('list')) return;
    const list = r[P.list];
    $('list').innerHTML = list.length ? `<ul class="list">${list.map(c => personCard(k, c, r.step, r.min, r.experts)).join('')}</ul>` : `<p class="note">No ${P.list}.</p>`;
    wireCopy($('list'));
    $('list').querySelectorAll('[data-ex]').forEach(sel => sel.onchange = async () => {
      sel.disabled = true;
      try { await api('PATCH', `${P.api}/${sel.dataset.ex}`, { expert_id: sel.value ? +sel.value : null }); load(); }
      catch (e) { alert(e.message); load(); }
    });
    $('list').querySelectorAll('[data-code]').forEach(b => b.onclick = async () => {
      if (b.dataset.has === '1' && !confirm(`New login code for ${b.dataset.n}? The old code stops working. Devices already logged in stay logged in.`)) return;
      try { await api('POST', `${P.api}/${b.dataset.code}/code`); load(); }
      catch (e) { alert(e.message); }
    });
    $('list').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => removeDevice(b.dataset.rm, b.dataset.n, load));
    $('list').querySelectorAll('[data-lim]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { await api('POST', `${P.api}/${b.dataset.lim}/max-devices`, { max_devices: +b.dataset.to }); load(); }
      catch (e) { alert(e.message); load(); }
    });
    $('list').querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (!confirm(deleteText(k, b.dataset.n, +b.dataset.t, +b.dataset.c))) return;
      b.disabled = true;
      try { await api('DELETE', `${P.api}/${b.dataset.del}`); load(); }
      catch (e) { b.disabled = false; alert(e.message); }
    });
    $('list').querySelectorAll('[data-dis]').forEach(b => b.onclick = async () => {
      if (b.dataset.v === '1' && !confirm(`Disable this ${P.one}? All their devices are logged out and the code stops working.`)) return;
      try { await api('PATCH', `${P.api}/${b.dataset.dis}`, { disabled: b.dataset.v === '1' }); load(); }
      catch (e) { alert(e.message); }
    });
  };
  try { await load(); } catch (e) { $('list').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  // A new device shows up here live (the owner gets a push for it).
  stopPoll = onLiveUpdate(() => load().catch(() => {}));
}

// ---- devices ------------------------------------------------------------------

// Every logged-in customer and expert device, most recently used first.
async function showDevices() {
  v.innerHTML = `${tabs('d')}<div id="list"><p class="note">Loading…</p></div>`;
  const load = async () => {
    const list = await api('GET', '/api/admin/devices');
    if (!$('list')) return;
    const who = d => (d.kind === 'expert' ? 'Expert · ' : '') + d.name;
    $('list').innerHTML = list.length ? `<ul class="devs all">${list.map(d => `<li><div><b>${esc(who(d))}</b> · ${esc(deviceName(d))}
      <div class="m">${deviceTimes(d)}</div></div>
      <button type="button" class="btn" data-rm="${d.id}" data-n="${esc((d.device || 'this device') + ' (' + who(d) + ')')}">Remove</button></li>`).join('')}</ul>` : '<p class="note">No devices logged in.</p>';
    $('list').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => removeDevice(b.dataset.rm, b.dataset.n, load));
  };
  try { await load(); } catch (e) { $('list').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  // A new device shows up here live (the owner gets a push for it).
  stopPoll = onLiveUpdate(() => load().catch(() => {}));
}

start();
