# Tech Answer: customer portal

Customers of a mobile heavy-duty mechanic send requests (truck unit #/VIN, fault
codes, description, photos) and chat with the mechanic or an expert, who resolves
the request when done. Codes come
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
  - `index.html`  customer app: login, home, request form (draft), thread
  - `admin.html`  mechanic: tickets, replies, Resolve, customers and experts with
    their login codes, devices
  - `expert.html`  expert: their own customers (login codes, devices) and those
    customers' tickets, replies, Resolve (no experts, no Devices tab)
  - `staff.js`  script of `admin.html` and `expert.html`, role from
    `<body data-role>`
  - `common.js`, `style.css`  shared by all pages
  - `sw.js`  service worker: push, plus an offline copy of the page shell
  - `manifest.webmanifest` (customer app, scope `/`), `admin.webmanifest`
    (mechanic app, scope `/admin`), `expert.webmanifest` (expert app, scope
    `/expert`), `icon-*.png`, `apple-touch-icon.png`
- `functions/api/[[route]].js`  every `/api/*` route (Pages Functions)
- `server/`  helpers imported by the router: `db.js`, `auth.js`, `push.js`,
  `telegram.js`, `photos.js`, `schema.js` (table definitions, created on first request;
  columns added later go in `ADDED_COLUMNS`, which `db.js` adds to older
  databases)

## Cloudflare project settings

- Build command: none. Build output directory: `public`.
- Bindings (Production and Preview): D1 `DB`. R2 `PHOTOS` is optional: without
  it photos are stored in D1 (table `photo_data`, about 1,500 photos in the
  free 500 MB). Binding R2 later stores new photos there; old ones stay in D1.
- Secret `ADMIN_CODE`: the mechanic's admin passphrase.
- Secret `TELEGRAM_BOT_TOKEN` (optional): the staff Telegram bot from
  @BotFather. Without it the Telegram block is hidden and nothing is sent.
- No Cloudflare Access on this project: the app has its own login. Later the
  owner will put `/admin*`, `/expert*` and `/api/admin/*` behind Authelia
  (experts use `/api/admin/tickets`, `/api/admin/customers*` and
  `DELETE /api/admin/devices/:id` too).

## How it works

- Roles: admin (the owner, `ADMIN_CODE`), expert, customer. `GET /api/me` gives
  `role`. Each has its own page (`/admin`, `/expert`, `/`) and is sent there if
  it opens another. Router auth levels: `customer` (customers only), `staff`
  (admin or expert), `admin`, `any`.
- Experts (`experts` table) give technical support to their own customers
  (`customers.expert_id`; NULL is the owner's customer). An expert adds
  customers in their Customers tab (the same full card as the owner's: phone,
  email, code, devices with the limit, New code, Disable, Delete) and sees only
  those customers and their sent tickets (not drafts): chat, Resolve,
  notifications. Another expert's or the owner's customer or ticket answers
  404 (`loadCustomer`, `loadTicket`). The owner sees every customer and ticket
  (the ticket list shows the expert's name) and assigns a customer to an
  expert, or back to "Owner", with the Expert menu on the customer card
  (`PATCH /api/admin/customers/:id {expert_id}`, owner only). Customers made
  before this belong to the owner until assigned. The owner adds experts in
  the Experts tab (same card: code, link `<site>/expert#login=<code>`, devices
  with the limit, New code, Disable, Delete). An expert session is a `sessions`
  row with `expert_id`. Delete expert removes the expert, devices and push
  subscriptions; their messages stay and their customers go back to the owner.
- Message labels: `messages.sender` is `customer`, `mechanic` or `expert`. An
  expert message keeps `expert_id` and `author` (the name when written), so the
  thread shows "Customer", "Mechanic" or the expert's name, also after a rename
  or delete. Any staff message counts as answered (`last_mechanic_at`). Each
  message notifies everyone on the ticket but the sender: customer, owner, the
  customer's expert. A sent ticket notifies the owner and the customer's expert.
- Login: one code per customer or expert (`XXXXX-XXXXX`, unique across both;
  `loginCode` looks in customers, then experts), shown in the admin page at any
  time (the owner re-sends it), sent as the link `<site>/#login=<code>`. The
  link only fills in the login form. The code is kept in plain text
  (`customers.code`) and as a SHA-256 hash for lookup; codes made before it
  was kept show "Code not stored". Session tokens are stored only as hashes.
  10 failed logins per IP per 15 minutes, then 429.
- Devices: each login names its device (prefilled guess, editable) and is one
  `sessions` row. Each customer and expert has a limit, `max_devices` (default
  5; older databases get 5 too). A login over it is refused with "Device limit
  reached (N). Ask the mechanic to remove a device." The customer card changes
  the limit with "+5 devices" / "−5" (`POST /api/admin/customers/:id/max-devices`):
  never below 5, never below the devices logged in now, at most 100 (experts:
  `/api/admin/experts/:id/max-devices`). The Devices tab lists every logged-in
  customer and expert device ("Expert · name"), most recently used first,
  with Remove (`DELETE /api/admin/devices/:id`; an expert may remove only their
  own customers' devices), and refreshes on a push. Each new device sends the
  owner a push that opens that tab.
  Sessions slide: used once a day moves expiry 180 days on (admin 30) and renews
  the cookie. "New code" only replaces the code (leaked code); logged-in
  devices stay. Disable logs out every device. Never force code changes.
- Delete customer (`DELETE /api/admin/customers/:id`, confirm in admin):
  removes the customer and everything of theirs, drafts included: photo files
  first (R2 or D1), then photos, messages, codes, tickets, trucks, devices and
  push subscriptions in one batch. Cannot be undone.
- Chat: `chatThread()` in `common.js` (all pages). It fetches only new
  messages (`GET /api/tickets/:id/messages?after=<id>`) every 3 s while the
  page is visible, every 10 s after 2 minutes without new messages, never while
  hidden, and at once when a push arrives (the service worker posts
  `{type:'ta-update'}` to open pages). Own messages show at once ("Sending…",
  then "Not sent. Tap to retry" on failure). A photo message and its photo row
  are written in one batch. Cost: at most about 1,200 requests per hour per
  open chat (Pages Functions free plan: 100k a day). The push notification is
  skipped only in Chrome when that exact chat is on screen and focused.
- One request type: home has one "New request" button (`#new`); the form is
  truck, codes, description, photos. (`kind` and the old service-call columns
  `truck_state`, location, `preferred_time`, `scheduled_for` are no longer set;
  old rows still show them.)
- A new ticket is a server-side draft (status `draft`) so photos can upload
  before Send. Drafts are invisible to the admin and deleted after 7 days.
- Photos: "Take photo" is `<input type=file accept=image/* capture=environment>`,
  "Choose photos" the same without capture. The phone shrinks each to 1600 px
  JPEG and uploads at once, 3 retries. Server accepts JPEG/PNG/WebP up to 1.9 MB,
  checked by magic bytes, stored in R2 or D1, served only via `/api/photos/:id` after
  the ownership check.
- Push: VAPID, no payload. Keys are made on first use and kept in the
  `settings` table. The service worker fetches `/api/notify/latest` for the
  text. Push endpoints are limited to the known push services. Notifications
  are tagged per ticket with `renotify`, so a second message on a ticket
  replaces the first and still alerts.
- Telegram alerts (staff only, `server/telegram.js`): every staff push also
  goes to the linked Telegram chats of the same targets (`tgAlert`, called
  next to each `notify`): new ticket (codes and description), messages,
  Resolved/Reopened, new device (owner only). HTML text, an "Open ticket"
  button to `/admin#t=` or `/expert#t=`. Disabled experts get nothing.
  Customers never get Telegram. Linking: "Connect Telegram" on the staff
  ticket list asks `POST /api/telegram/link` for a one-time code (hashed in
  `tg_links`, 10 minutes) and shows an "Open Telegram" link to
  `t.me/<bot>?start=<code>`; the page checks `GET /api/telegram` until the link
  shows. Telegram posts the /start to `POST /api/telegram/webhook`, the one
  route exempt from the Origin check; it needs the `X-Telegram-Bot-Api-Secret-Token`
  header to match `settings.tg_secret`. The owner's chat is
  `settings.tg_admin`, an expert's `experts.tg_chat_id`. `ensureBot` sets the
  webhook to the address the link was made from (cached in `settings.tg_bot`
  per token and origin), so link from the production address: a link made on
  a preview address moves the webhook there. /stop, blocking the bot, or a
  403 on send unlinks. Send test and Disconnect on the same block.
- VIN is optional: a malformed VIN shows a gray hint under the field and is
  flagged for the mechanic, but never blocks Send. Send needs a unit # or VIN.
- Code search: "Add codes" opens the lookup in a full-screen frame
  (`LOOKUP_URL?pick=1`). Tapping results selects them; "Add codes" posts
  `{type:'ta-codes', codes}` to this page, which accepts it only from the
  lookup's origin, adds the codes to the draft and closes the frame.
- Status follows the chat; nobody sets it by hand. `addMessage` sets it:
  | status | when | staff label | customer label |
  |---|---|---|---|
  | `new` | sent, no staff reply yet (a customer follow-up keeps it) | New | New |
  | `waiting` | staff wrote last | Waiting on customer | New message (red) |
  | `replied` | customer wrote last after a staff reply | New message (red) | New message |
  | `resolved` | staff pressed Resolve | Resolved | Resolved |
  Labels are `STATUS.staff` / `STATUS.customer` in `common.js`. Staff filter:
  Open (new, waiting, replied, the default), each status, All.
- Resolve (owner or the customer's expert, `POST /api/admin/tickets/:id/resolve`)
  asks to confirm, then adds a `kind='status'` "Resolved" message (thread line
  and notification). While resolved, messages and photos answer 409, the
  composer is hidden and the thread polls only on a push or when the page shows
  again. Reopen (staff, `POST /api/admin/tickets/:id/reopen`, no confirm) sets
  the status from the last chat message (none from staff: `new`; staff:
  `waiting`; customer: `replied`) and adds a "Reopened" status message, whose
  push brings back the customer's composer.
- Older databases: `DATA_FIXES` in `schema.js` maps the old hand-set statuses
  (done/closed → resolved; reviewing/scheduled → new, waiting or replied by
  who wrote last).
- Setup screen (`showSetup` in `common.js`, customers and experts): after login
  and on each open until done or skipped on that device (`ta-setup-skipped` in
  localStorage). Step 1 Install app: on iPhone the Share steps (no install API
  there); elsewhere always an "Add to Home Screen" button with the browser-menu
  text under it as fallback. The button opens the browser's install dialog
  (`beforeinstallprompt`, kept but not suppressed, so Chrome also shows its own
  install bar); without it a tap says to use the browser menu. Done in
  standalone mode or after `appinstalled` (`ta-installed`). The notification
  block on the home and staff pages (`pushBlock`) shows the same button. Step 2 Notifications: the button asks for
  permission and subscribes; on iPhone it waits for the Home Screen app. Done
  when the permission is granted or denied. Browsers never install without a tap.
- PWA: all pages register `sw.js` on load (Android Chrome needs it to
  install). The worker is network first: online, pages and files come from the
  server as before; offline, the cached shell opens and the API shows "No
  connection.". `/api/*` is never cached. Bump `CACHE` in `sw.js` when the
  shell file list changes. Android/desktop get the "Add to Home Screen" button
  (see Setup screen); iPhone Safari gets the Add to Home Screen steps. An
  iPhone Home Screen app has its own cookies (the customer may have to log in
  again with the same code), and a new tab opens in Safari without them, so in
  standalone mode photos open in an in-app viewer instead of a new tab.

## Run locally

    npx wrangler pages dev public --d1 DB --r2 PHOTOS \
      --binding ADMIN_CODE=test-admin-code --binding PUSH_TEST_HOSTS=localhost:9911

`PUSH_TEST_HOSTS` lets a local fake push endpoint through; never set it in
Cloudflare. For Telegram add `--binding TELEGRAM_BOT_TOKEN=123:test
--binding TELEGRAM_TEST_API=http://localhost:9912` and run a fake Bot API on
that port (answers `getMe`, `setWebhook`, `sendMessage`); never set
`TELEGRAM_TEST_API` in Cloudflare.
