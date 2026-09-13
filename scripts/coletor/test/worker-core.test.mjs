import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient, runWorker } from '../worker-core.mjs';

const query = { checkin: '2026-10-03', checkout: '2026-10-06', adults: 4, children: 0, infants: 0, pets: 0 };
const task = (id) => ({ id, attempts: 1, query, listing: { id: `abnb-${id}`, platform: 'airbnb', platformId: String(id) } });

// API falsa: entrega as tarefas em ordem e registra o que o worker mandou.
function fakeApi(tasks) {
  const pending = [...tasks];
  const calls = { results: [], fails: [] };
  return {
    calls,
    remaining: () => pending.length,
    claim: async () => pending.shift() ?? null,
    sendResult: async (id, payload) => { calls.results.push({ id, payload }); return { observation: {} }; },
    sendFail: async (id, reason, retry) => { calls.fails.push({ id, reason, retry }); return { ok: true }; }
  };
}

const quiet = () => {};
const recorder = () => {
  const sleeps = [];
  return { sleeps, sleep: async (ms) => { sleeps.push(ms); } };
};

test('envia o resultado da coleta para a API', async () => {
  const api = fakeApi([task(1)]);
  const price = { total: 1457, currency: 'BRL' };
  const stats = await runWorker({
    api, workerId: 'w', once: true, log: quiet,
    collect: async () => ({ blocked: false, available: true, price, raw: { sidebarVals: [1457] } })
  });
  assert.deepEqual(api.calls.results, [{ id: 1, payload: { available: true, price, raw: { sidebarVals: [1457] } } }]);
  assert.deepEqual(stats, { done: 1, failed: 0, blocked: 0 });
});

test('bloqueio vira falha sem nova tentativa', async () => {
  const api = fakeApi([task(1)]);
  await runWorker({ api, workerId: 'w', once: true, log: quiet, collect: async () => ({ blocked: true, httpStatus: 403 }) });
  assert.equal(api.calls.results.length, 0);
  assert.equal(api.calls.fails.length, 1);
  assert.match(api.calls.fails[0].reason, /blocked/);
  assert.equal(api.calls.fails[0].retry, false);
});

test('3 bloqueios seguidos disparam a pausa longa', async () => {
  const api = fakeApi([task(1), task(2), task(3), task(4)]);
  const { sleeps, sleep } = recorder();
  const stats = await runWorker({
    api, workerId: 'w', log: quiet, sleep, random: () => 0, pauseMs: [10, 20], blockPauseMs: 999,
    collect: async () => ({ blocked: true, httpStatus: 429 }),
    shouldStop: () => api.remaining() === 0 && api.calls.fails.length === 4
  });
  assert.equal(stats.blocked, 4);
  assert.equal(sleeps.filter((ms) => ms === 999).length, 1);
});

test('sucesso zera a sequência de bloqueios', async () => {
  const api = fakeApi([task(1), task(2), task(3), task(4)]);
  const { sleeps, sleep } = recorder();
  const outcomes = [{ blocked: true }, { blocked: true }, { blocked: false, available: true, price: { total: 1 } }, { blocked: true }];
  await runWorker({
    api, workerId: 'w', log: quiet, sleep, random: () => 0, pauseMs: [10, 20], blockPauseMs: 999,
    collect: async () => outcomes.shift(),
    shouldStop: () => outcomes.length === 0
  });
  assert.equal(sleeps.includes(999), false);
});

test('erro na coleta devolve a tarefa com retry e segue para a próxima', async () => {
  const api = fakeApi([task(1), task(2)]);
  let n = 0;
  const stats = await runWorker({
    api, workerId: 'w', log: quiet, sleep: async () => {},
    collect: async () => { n++; if (n === 1) throw new Error('Timeout 40000ms'); return { blocked: false, available: false, price: null, raw: {} }; },
    shouldStop: () => n >= 2
  });
  assert.deepEqual(api.calls.fails, [{ id: 1, reason: 'Timeout 40000ms', retry: true }]);
  assert.equal(api.calls.results.length, 1);
  assert.deepEqual(stats, { done: 1, failed: 1, blocked: 0 });
});

test('fila vazia: com --once termina; sem --once espera e chama onIdle', async () => {
  const api = fakeApi([]);
  let idle = 0;
  const { sleeps, sleep } = recorder();
  await runWorker({ api, workerId: 'w', once: true, log: quiet, sleep, collect: async () => ({}) });
  assert.equal(sleeps.length, 0);
  let rounds = 0;
  await runWorker({
    api, workerId: 'w', log: quiet, sleep, idleMs: 77, collect: async () => ({}),
    onIdle: async () => { idle++; }, shouldStop: () => rounds++ >= 2
  });
  assert.equal(idle, 2);
  assert.deepEqual(sleeps, [77, 77]);
});

test('falha ao falar com a API não derruba o worker', async () => {
  const { sleeps, sleep } = recorder();
  let rounds = 0;
  const logs = [];
  await runWorker({
    api: { claim: async () => { throw new Error('ECONNREFUSED'); } },
    workerId: 'w', sleep, idleMs: 5, log: (m) => logs.push(m), collect: async () => ({}),
    shouldStop: () => rounds++ >= 1
  });
  assert.deepEqual(sleeps, [5]);
  assert.match(logs[0], /ECONNREFUSED/);
});

test('createApiClient: claim, 204 e erro com mensagem da API', async () => {
  const seen = [];
  const responses = [
    new Response(JSON.stringify({ task: task(7) }), { status: 200 }),
    new Response(null, { status: 204 }),
    new Response(JSON.stringify({ error: 'Tarefa já encerrada.' }), { status: 409 })
  ];
  const api = createApiClient({
    baseUrl: 'https://api.exemplo', token: 'tok',
    fetchImpl: async (url, init) => { seen.push({ url: String(url), init }); return responses.shift(); }
  });
  assert.equal((await api.claim('w1')).id, 7);
  assert.equal(await api.claim('w1'), null);
  await assert.rejects(api.sendResult(7, {}), /409: Tarefa já encerrada/);
  assert.equal(seen[0].url, 'https://api.exemplo/worker/claim');
  assert.equal(seen[0].init.headers.authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(seen[0].init.body), { workerId: 'w1' });
  assert.equal(seen[2].url, 'https://api.exemplo/worker/tasks/7/result');
});
