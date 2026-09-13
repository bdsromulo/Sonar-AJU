import test from 'node:test';
import assert from 'node:assert/strict';
import {
  openDb, insertObservation, importObservations, listObservations,
  findFreshObservation, countObservations
} from '../db.js';

const q = { checkin: '2026-10-02', checkout: '2026-10-05', adults: 4, children: 0, infants: 0, pets: 0 };

const obs = (over = {}) => ({
  listingId: 'abnb-1',
  query: { ...q },
  available: true,
  price: { total: 1200, nightly: null, cleaning: null, service: null, taxes: null, currency: 'BRL' },
  source: 'worker-playwright',
  collectedAt: '2026-09-13T10:00:00.000Z',
  raw: { sidebarVals: [1200] },
  ...over
});

test('insertObservation gera id e o round-trip preserva o formato', () => {
  const db = openDb();
  const saved = insertObservation(db, obs());
  assert.match(saved.id, /^obs-/);
  const [back] = listObservations(db, {});
  assert.deepEqual(back, saved);
  assert.deepEqual(back.query, q);
  assert.equal(back.available, true);
  assert.equal(back.price.total, 1200);
});

test('observação sem raw não ganha raw no retorno', () => {
  const db = openDb();
  const o = obs();
  delete o.raw;
  const saved = insertObservation(db, o);
  assert.equal('raw' in saved, false);
});

test('available false/null e price null sobrevivem ao round-trip', () => {
  const db = openDb();
  insertObservation(db, obs({ id: 'obs-a', available: false, price: null }));
  insertObservation(db, obs({ id: 'obs-b', available: null, price: null }));
  const [a, b] = listObservations(db, {}).sort((x, y) => (x.id < y.id ? -1 : 1));
  assert.equal(a.available, false);
  assert.equal(a.price, null);
  assert.equal(b.available, null);
});

test('id repetido é ignorado', () => {
  const db = openDb();
  insertObservation(db, obs({ id: 'obs-x' }));
  insertObservation(db, obs({ id: 'obs-x', price: { total: 1 } }));
  assert.equal(countObservations(db), 1);
  assert.equal(listObservations(db, {})[0].price.total, 1200);
});

test('importObservations conta inseridas e puladas', () => {
  const db = openDb();
  const r1 = importObservations(db, [obs({ id: 'obs-1' }), obs({ id: 'obs-2' })]);
  const r2 = importObservations(db, [obs({ id: 'obs-2' }), obs({ id: 'obs-3' })]);
  assert.deepEqual(r1, { inserted: 2, skipped: 0 });
  assert.deepEqual(r2, { inserted: 1, skipped: 1 });
  assert.equal(countObservations(db), 3);
});

test('semente com pets null e campo rooms preserva a query original', () => {
  const db = openDb();
  const seedQuery = { ...q, pets: null, rooms: 1 };
  insertObservation(db, obs({ id: 'obs-seed', query: seedQuery }));
  assert.deepEqual(listObservations(db, {})[0].query, seedQuery);
  // pets null conta como 0 na busca por consulta
  assert.equal(findFreshObservation(db, 'abnb-1', q, '2026-09-01T00:00:00.000Z').id, 'obs-seed');
});

test('listObservations filtra por datas, imóvel e ids, em ordem de coleta', () => {
  const db = openDb();
  insertObservation(db, obs({ id: 'obs-late', collectedAt: '2026-09-13T12:00:00.000Z' }));
  insertObservation(db, obs({ id: 'obs-early', collectedAt: '2026-09-13T08:00:00.000Z' }));
  insertObservation(db, obs({ id: 'obs-other', listingId: 'bkng-2' }));
  insertObservation(db, obs({ id: 'obs-dates', query: { ...q, checkin: '2026-11-01', checkout: '2026-11-03' } }));
  const byWindow = listObservations(db, { checkin: q.checkin, checkout: q.checkout, listingId: 'abnb-1' });
  assert.deepEqual(byWindow.map((o) => o.id), ['obs-early', 'obs-late']);
  const byIds = listObservations(db, { ids: ['obs-other', 'obs-dates'] });
  assert.deepEqual(byIds.map((o) => o.id).sort(), ['obs-dates', 'obs-other']);
  assert.deepEqual(listObservations(db, { ids: [] }), []);
});

test('findFreshObservation devolve a mais recente dentro da janela', () => {
  const db = openDb();
  insertObservation(db, obs({ id: 'obs-old', collectedAt: '2026-09-12T00:00:00.000Z', price: { total: 1000 } }));
  insertObservation(db, obs({ id: 'obs-new', collectedAt: '2026-09-13T10:00:00.000Z' }));
  // mais nova, porém ambígua: não conta como fresca
  insertObservation(db, obs({ id: 'obs-amb', collectedAt: '2026-09-13T11:00:00.000Z', available: null, price: null }));
  // outra consulta (2 adultos): não serve
  insertObservation(db, obs({ id: 'obs-2ad', collectedAt: '2026-09-13T11:30:00.000Z', query: { ...q, adults: 2 } }));
  assert.equal(findFreshObservation(db, 'abnb-1', q, '2026-09-13T00:00:00.000Z').id, 'obs-new');
  assert.equal(findFreshObservation(db, 'abnb-1', q, '2026-09-14T00:00:00.000Z'), null);
  assert.equal(findFreshObservation(db, 'bkng-9', q, '2026-09-01T00:00:00.000Z'), null);
});

test('indisponível confirmado conta como fresco', () => {
  const db = openDb();
  insertObservation(db, obs({ id: 'obs-full', available: false, price: null }));
  assert.equal(findFreshObservation(db, 'abnb-1', q, '2026-09-13T00:00:00.000Z').id, 'obs-full');
});
