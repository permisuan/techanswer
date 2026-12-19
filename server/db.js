import SCHEMA_SQL from './schema.sql';

const STATEMENTS = SCHEMA_SQL
  .split('\n').map(l => l.replace(/--.*$/, '')).join('\n')
  .split(';').map(s => s.trim()).filter(Boolean);

let ready = null;

// Creates the tables on the first request of each isolate. IF NOT EXISTS makes it
// cheap after the first time.
export function ensureSchema(db) {
  if (!ready) {
    ready = db.batch(STATEMENTS.map(s => db.prepare(s))).catch(e => { ready = null; throw e; });
  }
  return ready;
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
