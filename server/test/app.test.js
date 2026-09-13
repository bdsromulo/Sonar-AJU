import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDb, insertObservation } from '../db.js';
import { createQueue } from '../queue.js';
import { createApp } from '../app.js';

const listings = [
  { id: 'abnb-1', platform: 'airbnb', platformId: '1', role: 'favorite', active: true, name: 'A' },
  { id: 'bkng-2', platform: 'booking', platformId: 'hotel-x', role: 'benchmark', active: true, name: 'B' },
  { id: 'abnb-3', platform: 'airbnb', platformId: '3', role: 'candidate', active: true, name: 'C' },
  { id: 'abnb-4', platform: 'airbnb', platformId: '4', role: 'favorite', active: false, name: 'D' }
];
const API = 'api-secret';
const WORKER = 'worker-secret';
const NOW = new Date('2026-09-13T12:00:00.000Z');
const q = { checkin: '2026-10-02', checkout: '2026-10-05', adults: 4 };
const fullQ = { ...q, children: 0, infants: 0, pets: 0 };

async function start({ dailyLimit = 100 } = {}) {
  const db = openDb();
  const queue = createQueue(db, { dailyLimit, now: () => NOW });
  const handler = createApp({
    db, queue, listings, now: () => NOW,
    config: { apiToken: API, workerToken: WORKER, corsOrigins: ['https://bdsromulo.github.io'], freshHours: 168 }
  });
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, { token, method = 'GET', body, headers = {} } = {}) =>
    fetch(base + path, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...headers
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
    });
  const close = () => new Promise((r) => server.close(r));
  return { db, queue, call, close };
}

const seedFresh = (db, over = {}) =>
  insertObservation(db, {
    listingId: 'abnb-1',
    query: fullQ,
    available: true,
    price: { total: 1500, nightly: null, cleaning: null, service: null, taxes: null, currency: 'BRL' },
    source: 'worker-playwright',
    collectedAt: '2026-09-13T10:00:00.000Z',
    ...over
  });

test('/health é público e resume fila e cota', async (t) => {
  const s = await start();
  t.after(s.close);
  const res = await s.call('/health');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, queue: { pending: 0, running: 0 }, today: { used: 0, limit: 100 } });
});

test('rotas exigem o token certo para cada papel', async (t) => {
  const s = await start();
  t.after(s.close);
  assert.equal((await s.call('/api/listings')).status, 401);
  assert.equal((await s.call('/api/listings', { token: 'errado' })).status, 401);
  assert.equal((await s.call('/api/listings', { token: WORKER })).status, 401);
  assert.equal((await s.call('/worker/claim', { token: API, method: 'POST', body: {} })).status, 401);
  assert.equal((await s.call('/api/listings', { token: API })).status, 200);
});

test('GET /api/listings devolve o registro', async (t) => {
  const s = await start();
  t.after(s.close);
  const body = await (await s.call('/api/listings', { token: API })).json();
  assert.deepEqual(body.map((l) => l.id), ['abnb-1', 'bkng-2', 'abnb-3', 'abnb-4']);
});

test('POST /api/quotes devolve frescas e enfileira só o que falta (sem candidatos/inativos)', async (t) => {
  const s = await start();
  t.after(s.close);
  const fresh = seedFresh(s.db);
  const res = await s.call('/api/quotes', { token: API, method: 'POST', body: q });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.query, fullQ);
  assert.deepEqual(body.fresh, [fresh]);
  assert.equal(body.queued, 1);
  assert.equal(body.reused, 0);
  assert.equal(body.total, 2);
  assert.ok(body.jobId);
  const claimed = await (await s.call('/worker/claim', { token: WORKER, method: 'POST', body: { workerId: 'w1' } })).json();
  assert.equal(claimed.task.listing.id, 'bkng-2');
});

test('observação antiga ou ambígua não conta como fresca', async (t) => {
  const s = await start();
  t.after(s.close);
  seedFresh(s.db, { collectedAt: '2026-09-05T20:00:00.000Z' }); // 8 dias atrás
  seedFresh(s.db, { available: null, price: null });
  const body = await (await s.call('/api/quotes', { token: API, method: 'POST', body: q })).json();
  assert.deepEqual(body.fresh, []);
  assert.equal(body.queued, 2);
});

test('listingIds restringe os imóveis consultados', async (t) => {
  const s = await start();
  t.after(s.close);
  const body = await (await s.call('/api/quotes', { token: API, method: 'POST', body: { ...q, listingIds: ['bkng-2', 'abnb-3'] } })).json();
  assert.equal(body.total, 1);
  assert.equal(body.queued, 1);
});

test('tudo fresco não cria job', async (t) => {
  const s = await start();
  t.after(s.close);
  seedFresh(s.db);
  seedFresh(s.db, { listingId: 'bkng-2' });
  const body = await (await s.call('/api/quotes', { token: API, method: 'POST', body: q })).json();
  assert.equal(body.jobId, null);
  assert.equal(body.queued, 0);
  assert.equal(body.fresh.length, 2);
});

test('consulta inválida e JSON quebrado dão 400', async (t) => {
  const s = await start();
  t.after(s.close);
  const bad = await s.call('/api/quotes', { token: API, method: 'POST', body: { ...q, checkout: '2026-10-01' } });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /check-out/);
  const broken = await s.call('/api/quotes', { token: API, method: 'POST', body: '{nao é json' });
  assert.equal(broken.status, 400);
});

test('ciclo completo: claim → result → job concluído com a observação', async (t) => {
  const s = await start();
  t.after(s.close);
  const { jobId } = await (await s.call('/api/quotes', { token: API, method: 'POST', body: { ...q, listingIds: ['abnb-1'] } })).json();
  const claim = await s.call('/worker/claim', { token: WORKER, method: 'POST', body: { workerId: 'vps-sp' } });
  assert.equal(claim.status, 200);
  const { task } = await claim.json();
  assert.deepEqual(task.query, fullQ);
  assert.equal(task.listing.platformId, '1');
  const price = { total: 900, nightly: null, cleaning: null, service: null, taxes: null, currency: 'BRL' };
  const done = await s.call(`/worker/tasks/${task.id}/result`, {
    token: WORKER, method: 'POST', body: { available: true, price, raw: { sidebarVals: [900] } }
  });
  assert.equal(done.status, 200);
  const job = await (await s.call(`/api/jobs/${jobId}`, { token: API })).json();
  assert.equal(job.total, 1);
  assert.equal(job.done, 1);
  assert.equal(job.observations.length, 1);
  const o = job.observations[0];
  assert.equal(o.listingId, 'abnb-1');
  assert.equal(o.source, 'worker-playwright');
  assert.equal(o.collectedAt, NOW.toISOString());
  assert.deepEqual(o.price, price);
  assert.deepEqual(o.raw, { sidebarVals: [900], workerId: 'vps-sp' });
  assert.equal((await s.call('/worker/claim', { token: WORKER, method: 'POST', body: { workerId: 'vps-sp' } })).status, 204);
});

test('result com formato inválido dá 400 e não conclui a tarefa', async (t) => {
  const s = await start();
  t.after(s.close);
  const { jobId } = await (await s.call('/api/quotes', { token: API, method: 'POST', body: { ...q, listingIds: ['abnb-1'] } })).json();
  const { task } = await (await s.call('/worker/claim', { token: WORKER, method: 'POST', body: { workerId: 'w' } })).json();
  const res = await s.call(`/worker/tasks/${task.id}/result`, { token: WORKER, method: 'POST', body: { available: 'sim', price: { total: 'caro' } } });
  assert.equal(res.status, 400);
  assert.equal((await (await s.call(`/api/jobs/${jobId}`, { token: API })).json()).running, 1);
});

test('fail sem retry encerra a tarefa', async (t) => {
  const s = await start();
  t.after(s.close);
  const { jobId } = await (await s.call('/api/quotes', { token: API, method: 'POST', body: { ...q, listingIds: ['abnb-1'] } })).json();
  const { task } = await (await s.call('/worker/claim', { token: WORKER, method: 'POST', body: { workerId: 'w' } })).json();
  const res = await s.call(`/worker/tasks/${task.id}/fail`, { token: WORKER, method: 'POST', body: { reason: 'blocked', retry: false } });
  assert.equal(res.status, 200);
  assert.equal((await (await s.call(`/api/jobs/${jobId}`, { token: API })).json()).failed, 1);
});

test('teto diário devolve 429 com mensagem', async (t) => {
  const s = await start({ dailyLimit: 1 });
  t.after(s.close);
  const res = await s.call('/api/quotes', { token: API, method: 'POST', body: q });
  assert.equal(res.status, 429);
  assert.match((await res.json()).error, /limite/i);
});

test('GET /api/observations filtra por janela e export devolve tudo', async (t) => {
  const s = await start();
  t.after(s.close);
  seedFresh(s.db);
  seedFresh(s.db, { query: { ...fullQ, checkin: '2026-11-01', checkout: '2026-11-03' } });
  const win = await (await s.call(`/api/observations?checkin=${q.checkin}&checkout=${q.checkout}`, { token: API })).json();
  assert.equal(win.length, 1);
  const all = await (await s.call('/api/export/observations', { token: API })).json();
  assert.equal(all.length, 2);
});

test('CORS: preflight só para origens configuradas', async (t) => {
  const s = await start();
  t.after(s.close);
  const ok = await s.call('/api/quotes', {
    method: 'OPTIONS',
    headers: { origin: 'https://bdsromulo.github.io', 'access-control-request-method': 'POST' }
  });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://bdsromulo.github.io');
  assert.match(ok.headers.get('access-control-allow-headers'), /authorization/i);
  const other = await s.call('/api/quotes', { method: 'OPTIONS', headers: { origin: 'https://malicioso.example' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null);
});

test('rota desconhecida e job inexistente dão 404', async (t) => {
  const s = await start();
  t.after(s.close);
  assert.equal((await s.call('/nada', { token: API })).status, 404);
  assert.equal((await s.call('/api/jobs/nao-existe', { token: API })).status, 404);
});
