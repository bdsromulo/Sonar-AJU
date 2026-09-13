import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUrl } from '../../../shared/platformUrls.js';
import { findExactObservation, observationMatchesQuery } from '../../../shared/observations.js';

const q = { checkin: '2026-12-28', checkout: '2027-01-02', guests: 4, pet: true };

test('Airbnb recebe datas, ocupação, pet e BRL sem tracking anterior', () => {
  const value = buildUrl({ platform: 'airbnb', url: 'https://www.airbnb.com.br/rooms/123?source=x#foto' }, q);
  const url = new URL(value);
  assert.equal(url.searchParams.get('check_in'), q.checkin);
  assert.equal(url.searchParams.get('check_out'), q.checkout);
  assert.equal(url.searchParams.get('adults'), '4');
  assert.equal(url.searchParams.get('pets'), '1');
  assert.equal(url.searchParams.get('currency'), 'BRL');
  assert.equal(url.searchParams.has('source'), false);
  assert.equal(url.hash, '');
});

test('Booking recebe datas, ocupação, quartos e BRL', () => {
  const value = buildUrl({ platform: 'booking', url: 'https://www.booking.com/hotel/br/exemplo.pt-br.html' }, { ...q, rooms: 2 });
  const url = new URL(value);
  assert.equal(url.searchParams.get('checkin'), q.checkin);
  assert.equal(url.searchParams.get('checkout'), q.checkout);
  assert.equal(url.searchParams.get('group_adults'), '4');
  assert.equal(url.searchParams.get('no_rooms'), '2');
  assert.equal(url.searchParams.get('selected_currency'), 'BRL');
});

test('recusa host externo mesmo quando a plataforma é conhecida', () => {
  assert.throws(() => buildUrl({ platform: 'booking', url: 'https://example.com/phishing' }, q), /não pertence/);
});

test('observação exata exige datas, hóspedes e pet compatíveis', () => {
  const base = { listingId: 'a', query: { checkin: q.checkin, checkout: q.checkout, adults: 4, children: 0, infants: 0, pets: 1 } };
  assert.equal(observationMatchesQuery(base, 'a', q), true);
  assert.equal(observationMatchesQuery({ ...base, query: { ...base.query, adults: 2 } }, 'a', q), false);
  assert.equal(observationMatchesQuery({ ...base, query: { ...base.query, pets: 0 } }, 'a', q), false);
});

test('observação exata prefere resultado conclusivo e depois o mais recente', () => {
  const base = { listingId: 'a', query: { checkin: q.checkin, checkout: q.checkout, adults: 4, children: 0, infants: 0, pets: 1 } };
  const list = [
    { ...base, id: 'amb', available: null, price: null, collectedAt: '2026-09-13T12:00:00Z' },
    { ...base, id: 'old', available: true, price: { total: 900 }, collectedAt: '2026-09-11T12:00:00Z' },
    { ...base, id: 'new', available: false, price: null, collectedAt: '2026-09-12T12:00:00Z' }
  ];
  assert.equal(findExactObservation(list, 'a', q).id, 'new');
});
