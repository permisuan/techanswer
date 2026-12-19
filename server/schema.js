// Table definitions. server/db.js runs them on the first request of each isolate.
// Kept as a JS string: the Wrangler that Cloudflare Pages builds with cannot import .sql files.
export default `
-- Times are milliseconds since 1970 (Date.now()).

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  code_hash TEXT UNIQUE,
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  customer_id INTEGER,
  is_admin INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);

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
  kind TEXT NOT NULL DEFAULT 'report',          -- report | service
  status TEXT NOT NULL DEFAULT 'draft',         -- draft new reviewing waiting scheduled done closed
  truck_id INTEGER,
  unit TEXT NOT NULL DEFAULT '',
  vin TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  dash_codes TEXT NOT NULL DEFAULT '',
  truck_state TEXT NOT NULL DEFAULT '',         -- down | drivable | scheduled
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
  sender TEXT NOT NULL,                         -- customer | mechanic
  kind TEXT NOT NULL DEFAULT 'text',            -- text | status
  body TEXT NOT NULL DEFAULT '',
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
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS login_fail (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS login_fail_ip ON login_fail(ip, at);
`;
