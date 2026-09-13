// Persistência SQLite (node:sqlite): observações (semântica de data/DATA_MODEL.md) e fila.
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS observations (
  id                TEXT PRIMARY KEY,
  listing_id        TEXT NOT NULL,
  checkin           TEXT NOT NULL,
  checkout          TEXT NOT NULL,
  adults            INTEGER,
  children          INTEGER NOT NULL,
  infants           INTEGER NOT NULL,
  pets              INTEGER NOT NULL,
  query_json        TEXT NOT NULL,   -- consulta original, preservada no retorno
  available         INTEGER,         -- 1 | 0 | NULL
  has_price         INTEGER NOT NULL,
  price_json        TEXT,
  source            TEXT,
  collected_at      TEXT NOT NULL,   -- UTC normalizado (ordenação/frescor)
  collected_at_orig TEXT NOT NULL,   -- como veio (preservado no retorno)
  raw_json          TEXT
);
CREATE INDEX IF NOT EXISTS obs_lookup ON observations (listing_id, checkin, checkout, adults, pets, collected_at);
CREATE INDEX IF NOT EXISTS obs_window ON observations (checkin, checkout);

CREATE TABLE IF NOT EXISTS jobs (
  id         TEXT PRIMARY KEY,
  query_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id     TEXT NOT NULL,
  query_key      TEXT NOT NULL,
  query_json     TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending', -- pending | running | done | failed
  attempts       INTEGER NOT NULL DEFAULT 0,
  day            TEXT NOT NULL,                   -- dia (Brasília) em que foi criada: teto diário
  created_at     TEXT NOT NULL,
  claimed_at     TEXT,
  worker_id      TEXT,
  finished_at    TEXT,
  last_error     TEXT,
  observation_id TEXT
);
CREATE INDEX IF NOT EXISTS tasks_status ON tasks (status, id);
CREATE INDEX IF NOT EXISTS tasks_dedupe ON tasks (listing_id, query_key, status);
CREATE INDEX IF NOT EXISTS tasks_day ON tasks (day);
CREATE TABLE IF NOT EXISTS job_tasks (
  job_id  TEXT NOT NULL,
  task_id INTEGER NOT NULL,
  PRIMARY KEY (job_id, task_id)
);
`;

export function openDb(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  return db;
}

// Executa fn dentro de uma transação (desfaz tudo se lançar).
export function transaction(db, fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

const toUtc = (iso) => new Date(iso).toISOString();
const newObsId = () => `obs-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
const availToInt = (a) => (a === true ? 1 : a === false ? 0 : null);
const intToAvail = (i) => (i === 1 ? true : i === 0 ? false : null);

function rowToObs(row) {
  const o = {
    id: row.id,
    listingId: row.listing_id,
    query: JSON.parse(row.query_json),
    available: intToAvail(row.available),
    price: row.price_json ? JSON.parse(row.price_json) : null,
    source: row.source,
    collectedAt: row.collected_at_orig
  };
  if (row.raw_json != null) o.raw = JSON.parse(row.raw_json);
  return o;
}

function insertRow(db, obs) {
  const id = obs.id || newObsId();
  const q = obs.query || {};
  const collectedAt = obs.collectedAt || new Date().toISOString();
  const { changes } = db
    .prepare(
      `INSERT OR IGNORE INTO observations
        (id, listing_id, checkin, checkout, adults, children, infants, pets, query_json,
         available, has_price, price_json, source, collected_at, collected_at_orig, raw_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id, obs.listingId, q.checkin, q.checkout,
      q.adults ?? null, q.children ?? 0, q.infants ?? 0, q.pets ?? 0,
      JSON.stringify(q),
      availToInt(obs.available),
      obs.price?.total != null ? 1 : 0,
      obs.price == null ? null : JSON.stringify(obs.price),
      obs.source ?? null,
      toUtc(collectedAt), collectedAt,
      obs.raw === undefined ? null : JSON.stringify(obs.raw)
    );
  return { id, changes };
}

export function getObservation(db, id) {
  const row = db.prepare('SELECT * FROM observations WHERE id = ?').get(id);
  return row ? rowToObs(row) : null;
}

// Grava uma observação; id repetido é ignorado (devolve a que já existia).
export function insertObservation(db, obs) {
  const { id } = insertRow(db, obs);
  return getObservation(db, id);
}

export function importObservations(db, list) {
  return transaction(db, () => {
    let inserted = 0;
    for (const obs of list) inserted += insertRow(db, obs).changes > 0 ? 1 : 0;
    return { inserted, skipped: list.length - inserted };
  });
}

export function listObservations(db, { checkin, checkout, listingId, ids } = {}) {
  const where = [];
  const args = [];
  if (ids) {
    if (!ids.length) return [];
    where.push(`id IN (${ids.map(() => '?').join(',')})`);
    args.push(...ids);
  }
  if (checkin) { where.push('checkin = ?'); args.push(checkin); }
  if (checkout) { where.push('checkout = ?'); args.push(checkout); }
  if (listingId) { where.push('listing_id = ?'); args.push(listingId); }
  const sql = `SELECT * FROM observations ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
               ORDER BY collected_at, id`;
  return db.prepare(sql).all(...args).map(rowToObs);
}

// Observação mais recente para a consulta exata, coletada a partir de `sinceIso`.
// Só conta quem tem preço ou indisponibilidade confirmada (available: null é ambíguo).
export function findFreshObservation(db, listingId, query, sinceIso) {
  const row = db
    .prepare(
      `SELECT * FROM observations
        WHERE listing_id = ? AND checkin = ? AND checkout = ? AND adults = ?
          AND children = ? AND infants = ? AND pets = ? AND collected_at >= ?
          AND (has_price = 1 OR available = 0)
        ORDER BY collected_at DESC, id DESC LIMIT 1`
    )
    .get(
      listingId, query.checkin, query.checkout, query.adults,
      query.children ?? 0, query.infants ?? 0, query.pets ?? 0, toUtc(sinceIso)
    );
  return row ? rowToObs(row) : null;
}

export const countObservations = (db) => db.prepare('SELECT COUNT(*) AS n FROM observations').get().n;
