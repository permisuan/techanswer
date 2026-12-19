# Tech Answer: customer portal

Customers of a mobile heavy-duty mechanic send fault codes, truck (unit #, VIN),
photos and service requests; the mechanic replies and sets a status. Codes come
from the fault code lookup (repo `permisuan/fault-code-lookup`,
https://faultcode.pages.dev), which hands them over in the URL fragment
`#codes=<base64url JSON>`.

## Rules (from the owner, do not break)

- Code descriptions are stored and shown exactly as the lookup sends them.
  Never reword, "correct" or fill them in.
- UI text is technical only. No marketing copy, no subtitles, no footers,
  no gray placeholder examples.
- Customers are iPhone and Android users: everything must work in iOS Safari
  (also as a Home Screen app) and Android Chrome.

## Layout

- `public/`  static files served by Cloudflare Pages (no build step)
  - `index.html`  customer app: login, home, ticket form (draft), thread
  - `admin.html`  mechanic: tickets, status, replies, customers and login codes,
    devices
  - `common.js`, `style.css`  shared by both pages
  - `sw.js`  service worker: push, plus an offline copy of the page shell
  - `manifest.webmanifest` (customer app, scope `/`), `admin.webmanifest`
    (mechanic app, scope `/admin`), `icon-*.png`, `apple-touch-icon.png`
- `functions/api/[[route]].js`  every `/api/*` route (Pages Functions)
- `server/`  helpers imported by the router: `db.js`, `auth.js`, `push.js`,
  `photos.js`, `schema.js` (table definitions, created on first request;
  columns added later go in `ADDED_COLUMNS`, which `db.js` adds to older
  databases)

## Cloudflare project settings

- Build command: none. Build output directory: `public`.
- Bindings (Production and Preview): D1 `DB`. R2 `PHOTOS` is optional: without
  it photos are stored in D1 (table `photo_data`, about 1,500 photos in the
  free 500 MB). Binding R2 later stores new photos there; old ones stay in D1.
- Secret `ADMIN_CODE`: the mechanic's admin passphrase.
- No Cloudflare Access on this project: the app has its own login.

## How it works

- Login: one code per customer (`XXXXX-XXXXX`), shown in the admin page at any
  time (the owner re-sends it), sent as the link `<site>/#login=<code>`. The
  link only fills in the login form. The code is kept in plain text
  (`customers.code`) and as a SHA-256 hash for lookup; codes made before it
  was kept show "Code not stored". Session tokens are stored only as hashes.
  10 failed logins per IP per 15 minutes, then 429.
- Devices: each login names its device (prefilled guess, editable) and is one
  `sessions` row. Each customer has a limit, `customers.max_devices` (default
  5; older databases get 5 too). A login over it is refused with "Device limit
  reached (N). Ask the mechanic to remove a device." The customer card changes
  the limit with "+5 devices" / "−5" (`POST /api/admin/customers/:id/max-devices`):
  never below 5, never below the devices logged in now, at most 100. The
  Devices tab lists every logged-in customer device, most recently used first,
  with Remove (`DELETE /api/admin/devices/:id`), and refreshes on a push. Each
  new device sends the owner a push that opens that tab.
- Delete customer (`DELETE /api/admin/customers/:id`, confirm in admin):
  removes the customer and everything of theirs, drafts included: photo files
  first (R2 or D1), then photos, messages, codes, tickets, trucks, devices and
  push subscriptions in one batch. Cannot be undone.
  Sessions slide: used once a day moves expiry 180 days on (admin 30) and renews
  the cookie. "New code" only replaces the code (leaked code); logged-in
  devices stay. Disable logs out every device. Never force code changes.
- Chat: `chatThread()` in `common.js` (both pages). It fetches only new
  messages (`GET /api/tickets/:id/messages?after=<id>`) every 3 s while the
  page is visible, every 10 s after 2 minutes without new messages, never while
  hidden, and at once when a push arrives (the service worker posts
  `{type:'ta-update'}` to open pages). Own messages show at once ("Sending…",
  then "Not sent. Tap to retry" on failure). A photo message and its photo row
  are written in one batch. Cost: at most about 1,200 requests per hour per
  open chat (Pages Functions free plan: 100k a day). The push notification is
  skipped only in Chrome when that exact chat is on screen and focused.
- A new ticket is a server-side draft (status `draft`) so photos can upload
  before Send. Drafts are invisible to the admin and deleted after 7 days.
- Photos: "Take photo" is `<input type=file accept=image/* capture=environment>`,
  "Choose photos" the same without capture. The phone shrinks each to 1600 px
  JPEG and uploads at once, 3 retries. Server accepts JPEG/PNG/WebP up to 1.9 MB,
  checked by magic bytes, stored in R2 or D1, served only via `/api/photos/:id` after
  the ownership check.
- Push: VAPID, no payload. Keys are made on first use and kept in the
  `settings` table. The service worker fetches `/api/notify/latest` for the
  text. Push endpoints are limited to the known push services.
- VIN is optional: a malformed VIN shows a gray hint under the field and is
  flagged for the mechanic, but never blocks Send. Send needs a unit # or VIN.
- Code search: "Look up codes" opens the lookup in a full-screen frame
  (`LOOKUP_URL?pick=1`). Tapping results selects them; "Add codes" posts
  `{type:'ta-codes', codes}` to this page, which accepts it only from the
  lookup's origin, adds the codes to the draft and closes the frame.
- Status changes are stored as `kind='status'` messages, so they show in the
  thread and in the customer's notification.
- PWA: both pages register `sw.js` on load (Android Chrome needs it to
  install). The worker is network first: online, pages and files come from the
  server as before; offline, the cached shell opens and the API shows "No
  connection.". `/api/*` is never cached. Bump `CACHE` in `sw.js` when the
  shell file list changes. Android/desktop Chrome get an "Install app" button
  (`beforeinstallprompt`); iPhone Safari gets the Add to Home Screen hint. An
  iPhone Home Screen app has its own cookies (the customer may have to log in
  again with the same code), and a new tab opens in Safari without them, so in
  standalone mode photos open in an in-app viewer instead of a new tab.

## Run locally

    npx wrangler pages dev public --d1 DB --r2 PHOTOS \
      --binding ADMIN_CODE=test-admin-code --binding PUSH_TEST_HOSTS=localhost:9911

`PUSH_TEST_HOSTS` lets a local fake push endpoint through; never set it in
Cloudflare.
