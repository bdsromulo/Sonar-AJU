import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';
import { createQueue, QuotaError } from '../queue.js';

const q = { checkin: '2026-10-02', checkout: '2026-10-05', adults: 4, children: 0, infants: 0, pets: 0 };
const LEASE = 5 * 60e3;

function setup(opts = {}) {
  let t = Date.parse('2026-09-13T12:00:00.000Z');
  const clock = { now: () => new Date(t), advance: (ms) => { t += ms; } };
  const queue = createQueue(openDb(), { dailyLimit: 10, leaseMs: LEASE, maxAttempts: 3, now: clock.now, ...opts });
  return { queue, clock };
}

const counts = (s) => ({ total: s.total, done: s.done, pending: s.pending, running: s.running, failed: s.failed });

test('createJob cria uma tarefa por imóvel e claim segue a ordem de chegada', () => {
  const { queue } = setup();
  const { jobId, queued, reused } = queue.createJob(q, ['a', 'b']);
  assert.ok(jobId);
  assert.equal(queued, 2);
  assert.equal(reused, 0);
  const t1 = queue.claim('w1');
  const t2 = queue.claim('w1');
  assert.equal(t1.listingId, 'a');
  assert.equal(t2.listingId, 'b');
  assert.deepEqual(t1.query, q);
  assert.equal(t1.attempts, 1);
  assert.equal(queue.claim('w1'), null);
});

test('job novo reaproveita tarefa pendente ou em execução da mesma consulta', () => {
  const { queue } = setup();
  queue.createJob(q, ['a', 'b']);
  queue.claim('w1'); // 'a' em execução
  const r = queue.createJob(q, ['a', 'b', 'c']);
  assert.equal(r.queued, 1);
  assert.equal(r.reused, 2);
  assert.equal(queue.jobStatus(r.jobId).total, 3);
});

test('consulta diferente não é deduplicada', () => {
  const { queue } = setup();
  queue.createJob(q, ['a']);
  assert.equal(queue.createJob({ ...q, adults: 2 }, ['a']).queued, 1);
});

test('tarefa concluída não é reaproveitada por job novo', () => {
  const { queue } = setup();
  queue.createJob(q, ['a']);
  queue.complete(queue.claim('w1').id, 'obs-1');
  assert.equal(queue.createJob(q, ['a']).queued, 1);
});

test('complete conclui a tarefa e alimenta o status do job', () => {
  const { queue } = setup();
  const { jobId } = queue.createJob(q, ['a', 'b']);
  const t = queue.claim('w1');
  assert.equal(queue.complete(t.id, 'obs-1'), true);
  const s = queue.jobStatus(jobId);
  assert.deepEqual(counts(s), { total: 2, done: 1, pending: 1, running: 0, failed: 0 });
  assert.deepEqual(s.observationIds, ['obs-1']);
  assert.deepEqual(s.query, q);
  assert.equal(queue.complete(999, 'obs-x'), false);
});

test('lease vencido devolve a tarefa para a fila', () => {
  const { queue, clock } = setup();
  queue.createJob(q, ['a']);
  const t = queue.claim('w1');
  assert.equal(queue.claim('w2'), null);
  clock.advance(LEASE + 1);
  const again = queue.claim('w2');
  assert.equal(again.id, t.id);
  assert.equal(again.attempts, 2);
});

test('lease vencido na última tentativa marca como falha', () => {
  const { queue, clock } = setup();
  const { jobId } = queue.createJob(q, ['a']);
  for (let i = 0; i < 3; i++) {
    assert.ok(queue.claim('w1'));
    clock.advance(LEASE + 1);
  }
  assert.equal(queue.claim('w1'), null);
  assert.equal(queue.jobStatus(jobId).failed, 1);
});

test('falha com retry volta à fila até o máximo de tentativas', () => {
  const { queue } = setup();
  const { jobId } = queue.createJob(q, ['a']);
  for (let i = 1; i <= 3; i++) {
    const t = queue.claim('w1');
    assert.equal(t.attempts, i);
    assert.equal(queue.fail(t.id, 'timeout'), true);
  }
  assert.equal(queue.claim('w1'), null);
  assert.deepEqual(counts(queue.jobStatus(jobId)), { total: 1, done: 0, pending: 0, running: 0, failed: 1 });
});

test('falha sem retry encerra a tarefa na hora', () => {
  const { queue } = setup();
  const { jobId } = queue.createJob(q, ['a']);
  queue.fail(queue.claim('w1').id, 'blocked', { retry: false });
  assert.equal(queue.claim('w1'), null);
  assert.equal(queue.jobStatus(jobId).failed, 1);
});

test('fail de tarefa que não está em execução não faz nada', () => {
  const { queue } = setup();
  queue.createJob(q, ['a']);
  assert.equal(queue.fail(1, 'x'), false); // ainda pendente
  assert.equal(queue.fail(999, 'x'), false);
});

test('teto diário recusa job que ultrapassa o limite e zera no dia seguinte', () => {
  const { queue, clock } = setup({ dailyLimit: 3 });
  queue.createJob(q, ['a', 'b']);
  assert.throws(() => queue.createJob({ ...q, adults: 2 }, ['a', 'b']), QuotaError);
  // reaproveitar tarefas existentes não gasta cota
  assert.equal(queue.createJob(q, ['a', 'b']).queued, 0);
  clock.advance(24 * 3600e3);
  assert.equal(queue.createJob({ ...q, adults: 2 }, ['a', 'b']).queued, 2);
});

test('stats resume fila e cota do dia', () => {
  const { queue } = setup();
  queue.createJob(q, ['a', 'b']);
  queue.claim('w1');
  assert.deepEqual(queue.stats(), { pending: 1, running: 1, usedToday: 2, dailyLimit: 10 });
});

test('jobStatus de job inexistente é null', () => {
  const { queue } = setup();
  assert.equal(queue.jobStatus('nao-existe'), null);
});
