import SCHEMA_SQL, { ADDED_COLUMNS, ADDED_INDEXES, DATA_FIXES } from './schema.js';

const STATEMENTS = SCHEMA_SQL
  .split('\n').map(l => l.replace(/--.*$/, '')).join('\n')
  .split(';').map(s => s.trim()).filter(Boolean);

let ready = null;

// Creates the tables on the first request of each isolate, then adds columns that
// older databases lack. IF NOT EXISTS and the column check make it cheap after
// the first time.
export function ensureSchema(db) {
  if (!ready) ready = migrate(db).catch(e => { ready = null; throw e; });
  return ready;
}

async function migrate(db) {
  // The new index needs sessions.customer_id only, which every version has.
  await db.batch(STATEMENTS.map(s => db.prepare(s)));
  const have = {};
  for (const [table, col, type] of ADDED_COLUMNS) {
    have[table] ||= new Set((await db.prepare(`PRAGMA table_info(${table})`).all()).results.map(r => r.name));
    if (!have[table].has(col)) {
      try { await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`).run(); }
      catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; } // another isolate added it
    }
  }
  await db.batch(ADDED_INDEXES.map(s => db.prepare(s)));
  await db.batch(DATA_FIXES.map(s => db.prepare(s)));
}

export async function getSetting(db, key) {
  const r = await db.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
  return r ? r.value : null;
}

export async function setSetting(db, key, value) {
  await db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .bind(key, value).run();
}

export async function all(db, sql, ...args) {
  return (await db.prepare(sql).bind(...args).all()).results;
}

export async function one(db, sql, ...args) {
  return db.prepare(sql).bind(...args).first();
}

export async function run(db, sql, ...args) {
  return db.prepare(sql).bind(...args).run();
}
