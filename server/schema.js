// Table definitions. server/db.js runs them on the first request of each isolate.
// Kept as a JS string: the Wrangler that Cloudflare Pages builds with cannot import .sql files.
// Columns added after the first release. CREATE TABLE IF NOT EXISTS does not add
// them to an existing table, so server/db.js adds any that are missing.
export const ADDED_COLUMNS = [
  ['customers', 'code', 'TEXT'],
  ['customers', 'max_devices', 'INTEGER NOT NULL DEFAULT 5'],
  ['sessions', 'device', "TEXT NOT NULL DEFAULT ''"],
  ['sessions', 'created_at', 'INTEGER'],
  ['sessions', 'last_seen_at', 'INTEGER'],
  ['sessions', 'expert_id', 'INTEGER'],
  ['push_subs', 'expert_id', 'INTEGER'],
  ['messages', 'expert_id', 'INTEGER'],
  ['messages', 'author', "TEXT NOT NULL DEFAULT ''"],
  ['customers', 'expert_id', 'INTEGER'],
  ['experts', 'tg_chat_id', 'TEXT'],
  ['experts', 'tg_name', 'TEXT'],
];
// Indexes on added columns cannot go in the CREATE batch below (it runs before
// the columns exist in an older database); db.js creates them afterwards.
export const ADDED_INDEXES = [
  'CREATE INDEX IF NOT EXISTS sessions_expert ON sessions(expert_id)',
  'CREATE INDEX IF NOT EXISTS customers_expert ON customers(expert_id)',
];

// Data changes for older databases; each matches nothing once it has run.
export const DATA_FIXES = [
  // The old hand-set statuses become the chat-driven ones.
  "UPDATE tickets SET status='resolved' WHERE status IN ('done','closed')",
  `UPDATE tickets SET status = CASE WHEN last_mechanic_at IS NULL THEN 'new'
     WHEN last_mechanic_at >= IFNULL(last_customer_at,0) THEN 'waiting' ELSE 'replied' END
   WHERE status IN ('reviewing','scheduled')`,
];

export default `
-- Times are milliseconds since 1970 (Date.now()).

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  code_hash TEXT UNIQUE,                        -- lookup; code below is kept so the owner can re-send it
  code TEXT,                                    -- XXXXX-XXXXX; NULL for codes made before it was kept
  max_devices INTEGER NOT NULL DEFAULT 5,       -- devices one code may be logged in on; owner changes it in steps of 5
  disabled INTEGER NOT NULL DEFAULT 0,
  expert_id INTEGER,                            -- the expert whose customer this is; NULL: the owner's
  created_at INTEGER NOT NULL
);

-- Technical support staff. Log in like customers (code + device name), add
-- customers and see their own customers and those customers' sent tickets.
CREATE TABLE IF NOT EXISTS experts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  code_hash TEXT UNIQUE,
  code TEXT,
  max_devices INTEGER NOT NULL DEFAULT 5,
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- One row per logged-in device: a customer's (customer_id), an expert's
-- (expert_id) or the owner's (is_admin).
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  customer_id INTEGER,
  expert_id INTEGER,
  is_admin INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  device TEXT NOT NULL DEFAULT '',              -- name given at login
  created_at INTEGER,
  last_seen_at INTEGER
);
CREATE INDEX IF NOT EXISTS sessions_customer ON sessions(customer_id);

CREATE TABLE IF NOT EXISTS trucks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  vin TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS trucks_customer ON trucks(customer_id);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'report',          -- no longer used (one request type); kept for old rows
  status TEXT NOT NULL DEFAULT 'draft',         -- draft new waiting replied resolved
  truck_id INTEGER,
  unit TEXT NOT NULL DEFAULT '',
  vin TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  dash_codes TEXT NOT NULL DEFAULT '',          -- no longer used (field removed); kept for old rows
  truck_state TEXT NOT NULL DEFAULT '',         -- truck_state..scheduled_for: no longer set; shown for old rows
  location_text TEXT NOT NULL DEFAULT '',
  lat REAL,
  lng REAL,
  preferred_time TEXT NOT NULL DEFAULT '',
  scheduled_for TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  updated_at INTEGER NOT NULL,
  last_customer_at INTEGER,
  last_mechanic_at INTEGER
);
CREATE INDEX IF NOT EXISTS tickets_customer ON tickets(customer_id, status);
CREATE INDEX IF NOT EXISTS tickets_status ON tickets(status, updated_at);

CREATE TABLE IF NOT EXISTS ticket_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  make TEXT NOT NULL DEFAULT '',
  spn INTEGER,
  fmi INTEGER,
  dtc TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  applies_to TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ticket_codes_ticket ON ticket_codes(ticket_id);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  sender TEXT NOT NULL,                         -- customer | mechanic | expert
  kind TEXT NOT NULL DEFAULT 'text',            -- text | status
  body TEXT NOT NULL DEFAULT '',
  expert_id INTEGER,                            -- sender 'expert': who
  author TEXT NOT NULL DEFAULT '',              -- sender 'expert': their name when written
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_ticket ON messages(ticket_id);

CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  message_id INTEGER,
  sender TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  content_type TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS photos_ticket ON photos(ticket_id);

-- Photo bytes when no R2 bucket is bound (key starts with d1:).
CREATE TABLE IF NOT EXISTS photo_data (key TEXT PRIMARY KEY, data BLOB NOT NULL);

CREATE TABLE IF NOT EXISTS push_subs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint TEXT NOT NULL UNIQUE,
  customer_id INTEGER,
  expert_id INTEGER,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- One-time Telegram link codes (hashed), 10 minutes. The owner's link is the
-- settings row tg_admin, an expert's experts.tg_chat_id (server/telegram.js).
CREATE TABLE IF NOT EXISTS tg_links (
  code_hash TEXT PRIMARY KEY,
  expert_id INTEGER,
  is_admin INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS login_fail (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS login_fail_ip ON login_fail(ip, at);
`;
