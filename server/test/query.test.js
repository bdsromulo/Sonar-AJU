import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeQuery, queryKey } from '../query.js';

const today = '2026-09-13';

test('normaliza consulta válida preenchendo padrões', () => {
  const r = normalizeQuery({ checkin: '2026-10-02', checkout: '2026-10-05', adults: 4 }, { today });
  assert.equal(r.ok, true);
  assert.deepEqual(r.query, {
    checkin: '2026-10-02', checkout: '2026-10-05', adults: 4, children: 0, infants: 0, pets: 0
  });
});

test('converte números vindos como string e pet booleano', () => {
  const r = normalizeQuery(
    { checkin: '2026-10-02', checkout: '2026-10-03', adults: '2', children: '1', pets: true },
    { today }
  );
  assert.equal(r.ok, true);
  assert.equal(r.query.adults, 2);
  assert.equal(r.query.children, 1);
  assert.equal(r.query.pets, 1);
});

test('rejeita data inexistente ou mal formatada', () => {
  assert.equal(normalizeQuery({ checkin: '2026-02-30', checkout: '2026-03-02', adults: 2 }, { today: '2026-01-01' }).ok, false);
  assert.equal(normalizeQuery({ checkin: '02/10/2026', checkout: '2026-10-05', adults: 2 }, { today }).ok, false);
});

test('rejeita check-out igual ou anterior ao check-in', () => {
  assert.equal(normalizeQuery({ checkin: '2026-10-05', checkout: '2026-10-05', adults: 2 }, { today }).ok, false);
  assert.equal(normalizeQuery({ checkin: '2026-10-05', checkout: '2026-10-01', adults: 2 }, { today }).ok, false);
});

test('rejeita check-in no passado mas aceita hoje', () => {
  assert.equal(normalizeQuery({ checkin: '2026-09-12', checkout: '2026-09-14', adults: 2 }, { today }).ok, false);
  assert.equal(normalizeQuery({ checkin: '2026-09-13', checkout: '2026-09-14', adults: 2 }, { today }).ok, true);
});

test('rejeita estadia acima de 30 noites', () => {
  assert.equal(normalizeQuery({ checkin: '2026-10-01', checkout: '2026-11-01', adults: 2 }, { today }).ok, false);
  assert.equal(normalizeQuery({ checkin: '2026-10-01', checkout: '2026-10-31', adults: 2 }, { today }).ok, true);
});

test('rejeita hóspedes fora de 1..16 e contagens negativas', () => {
  const base = { checkin: '2026-10-02', checkout: '2026-10-05' };
  assert.equal(normalizeQuery({ ...base, adults: 0 }, { today }).ok, false);
  assert.equal(normalizeQuery({ ...base, adults: 17 }, { today }).ok, false);
  assert.equal(normalizeQuery({ ...base, adults: 2.5 }, { today }).ok, false);
  assert.equal(normalizeQuery({ ...base, adults: 2, children: -1 }, { today }).ok, false);
});

test('erro vem com mensagem legível', () => {
  const r = normalizeQuery({ checkin: '2026-10-05', checkout: '2026-10-01', adults: 2 }, { today });
  assert.equal(typeof r.error, 'string');
  assert.ok(r.error.length > 0);
});

test('queryKey é estável e ignora campos extras', () => {
  const a = { checkin: '2026-10-02', checkout: '2026-10-05', adults: 4, children: 0, infants: 0, pets: 0 };
  const b = { pets: 0, infants: 0, children: 0, adults: 4, checkout: '2026-10-05', checkin: '2026-10-02', rooms: 1 };
  assert.equal(queryKey(a), '2026-10-02|2026-10-05|4|0|0|0');
  assert.equal(queryKey(a), queryKey(b));
});
