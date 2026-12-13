import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBookingPriceText, parseSnapshot, evaluateCalendar, parseAirbnbPriceItems, buildUrl, isBlocked
} from '../extract.mjs';

// Textos reais capturados na VPS em 13/09/2026.
const BKNG_NEW = 'R$ 292 por diária R$ 1.022 Preço R$ 1.022 3 diárias Incluído: R$ 145 Taxa de limpeza por estadia Não incluído: 5 % ISS';
const BKNG_USD = 'US$57 por diária US$200 Preço US$200 3 diárias Incluído: R$ 145 Taxa de limpeza por estadia Não incluído: 5 % ISS';
const ABNB_PRICED = 'Total: \nMostrar detalhamento de preço\nR$ 1.632 \nR$ 1.457\nMostrar detalhamento de preço\n \nOu 6x R$ 243 sem juros\nCHECK-IN\n03/10/2026\nCHECKOUT\n06/10/2026\nHÓSPEDES\n4 hóspedes\nReservar';
const ABNB_UNAVAILABLE = 'Adicione datas para ver os preços\nCHECK-IN\n03/10/2026\nCHECKOUT\n06/10/2026\nHÓSPEDES\n4 hóspedes\nEssas datas não estão disponíveis\nAlterar datas';
const ABNB_SECTIONS = '{"__typename":"DiscountedExplanationLineItem","description":"3 noites x R$ 485,67","priceString":"R$ 1.457,00","originalPriceString":"R$ 1.632,00"}';

const q = { checkin: '2026-10-03', checkout: '2026-10-06', adults: 4, children: 0, infants: 0, pets: 0 };

test('Booking (layout novo): total é o "Preço", não a diária; limpeza incluída; ISS à parte', () => {
  assert.deepEqual(parseBookingPriceText(BKNG_NEW), {
    currency: 'BRL', total: 1022, perNight: 292, cleaningIncluded: 145, taxesIncluded: false, notIncluded: '5 % ISS'
  });
});

test('Booking: célula com total direto e impostos incluídos', () => {
  const r = parseBookingPriceText('R$ 1.350 Impostos e taxas incluídos');
  assert.equal(r.currency, 'BRL');
  assert.equal(r.total, 1350);
  assert.equal(r.perNight, null);
  assert.equal(r.taxesIncluded, true);
});

test('Booking (layout 2026): desconto com "Preço atual" + "+R$ 145 em impostos e taxas" soma ao total', () => {
  const r1 = parseBookingPriceText('R$ 1.199 Preço R$ 1.199 +R$ 145 em impostos e taxas');
  assert.equal(r1.total, 1344);
  assert.equal(r1.extraTaxes, 145);
  assert.equal(r1.taxesIncluded, false);

  const r2 = parseBookingPriceText('R$ 1.199 R$ 1.107 Preço original R$ 1.199 Preço atual R$ 1.107 +R$ 145 em impostos e taxas 8% off');
  assert.equal(r2.total, 1252);
  assert.equal(r2.extraTaxes, 145);

  const r3 = parseBookingPriceText('R$ 1.720 R$ 1.376 Preço original R$ 1.720 Preço atual R$ 1.376 Impostos e taxas incluídos 20% off');
  assert.equal(r3.total, 1376);
  assert.equal(r3.taxesIncluded, true);
});

test('parseSnapshot Booking: registra extraTaxes em price.taxes e ignora tarifas de menos hóspedes', () => {
  const snap = bookingSnap([
    { room: 'Apartamento 3 Quartos', maxGuests: 4, priceText: 'R$ 1.199 Preço R$ 1.199 +R$ 145 em impostos e taxas' },
    { room: 'Apartamento 3 Quartos', maxGuests: 2, priceText: 'R$ 1.019 Preço R$ 1.019 +R$ 145 em impostos e taxas' },
    { room: 'Apartamento 3 Quartos', maxGuests: 1, priceText: 'R$ 959 Preço R$ 959 +R$ 145 em impostos e taxas' }
  ]);
  const r = parseSnapshot(snap, q);
  assert.equal(r.available, true);
  assert.equal(r.price.total, 1344);
  assert.equal(r.price.taxes, 145);
});

test('Booking: centavos e milhar no formato brasileiro', () => {
  assert.equal(parseBookingPriceText('R$ 1.022,50 Preço R$ 1.022,50 2 diárias').total, 1022.5);
});

test('Booking em outra moeda não vira preço em real', () => {
  const r = parseBookingPriceText(BKNG_USD);
  assert.equal(r.currency, 'USD');
  assert.equal(r.total, null);
});

const bookingSnap = (rows, bodyText = '') => ({ host: 'www.booking.com', bodyText, captcha: false, booking: { rows } });

test('parseSnapshot Booking: escolhe a opção mais barata que cabe os hóspedes', () => {
  const snap = bookingSnap([
    { room: 'Apto 3 Quartos', maxGuests: 4, priceText: BKNG_NEW },
    { room: 'Apto 3 Quartos', maxGuests: 4, priceText: 'R$ 378 por diária R$ 1.280 Preço R$ 1.280 3 diárias' },
    { room: 'Apto 3 Quartos', maxGuests: 3, priceText: 'R$ 263 por diária R$ 934 Preço R$ 934 3 diárias' }
  ]);
  const r = parseSnapshot(snap, q);
  assert.equal(r.available, true);
  assert.deepEqual(r.price, { total: 1022, nightly: 292, cleaning: 145, service: null, taxes: null, currency: 'BRL' });
  assert.equal(r.raw.taxesIncluded, false);
  assert.equal(r.raw.notIncluded, '5 % ISS');
  assert.equal(r.raw.options.length, 3);
  assert.equal(r.raw.fitsGuests, true);
});

test('parseSnapshot Booking: impostos incluídos viram taxes 0', () => {
  const r = parseSnapshot(bookingSnap([{ room: 'Quarto', maxGuests: 4, priceText: 'R$ 1.350 Impostos e taxas incluídos' }]), q);
  assert.equal(r.price.taxes, 0);
});

test('parseSnapshot Booking: sem tabela e com aviso de lotação = indisponível', () => {
  const r = parseSnapshot({ host: 'www.booking.com', bodyText: 'Não temos disponibilidade aqui entre 3 out e 6 out', captcha: false, booking: null }, q);
  assert.equal(r.available, false);
  assert.equal(r.price, null);
});

test('parseSnapshot Booking: só preços em outra moeda = ambíguo com motivo', () => {
  const r = parseSnapshot(bookingSnap([{ room: 'Quarto', maxGuests: 4, priceText: BKNG_USD }]), q);
  assert.equal(r.available, null);
  assert.equal(r.raw.reason, 'moeda-nao-brl');
});

// Calendário no formato da resposta PdpAvailabilityCalendar.
const calendar = (days) => ({ data: { merlin: { pdpAvailabilityCalendar: { calendarMonths: [{ days }] } } } });
const day = (calendarDate, available, minNights = 2, extra = {}) => ({ calendarDate, available, minNights, ...extra });

test('evaluateCalendar: todas as noites livres e estadia mínima atendida', () => {
  const cal = calendar([day('2026-10-03', true), day('2026-10-04', true), day('2026-10-05', true), day('2026-10-06', false)]);
  assert.deepEqual(evaluateCalendar(cal, q), { available: true, minNights: 2, meetsMin: true });
});

test('evaluateCalendar: uma noite ocupada = indisponível (o dia do check-out não conta)', () => {
  const cal = calendar([day('2026-10-03', true), day('2026-10-04', false), day('2026-10-05', true)]);
  assert.equal(evaluateCalendar(cal, q).available, false);
});

test('evaluateCalendar: estadia mínima maior que a consulta', () => {
  const cal = calendar([day('2026-10-03', true, 5), day('2026-10-04', true), day('2026-10-05', true)]);
  assert.deepEqual(evaluateCalendar(cal, q), { available: true, minNights: 5, meetsMin: false });
});

test('evaluateCalendar: check-in bloqueado para entrada conta como indisponível', () => {
  const cal = calendar([
    day('2026-10-03', true, 2, { availableForCheckin: false }), day('2026-10-04', true), day('2026-10-05', true)
  ]);
  assert.equal(evaluateCalendar(cal, q).available, false);
});

test('evaluateCalendar: sem calendário ou datas fora do horizonte = null', () => {
  assert.equal(evaluateCalendar(null, q), null);
  assert.equal(evaluateCalendar(calendar([day('2026-12-01', true)]), q), null);
});

test('parseAirbnbPriceItems: diária real e taxas do detalhamento', () => {
  const r = parseAirbnbPriceItems(`${ABNB_SECTIONS},{"description":"Taxa de limpeza","priceString":"R$ 150,00"}`);
  assert.equal(r.nightly, 485.67);
  assert.equal(r.cleaning, 150);
  assert.equal(r.service, null);
  assert.deepEqual(r.items, [
    { description: '3 noites x R$ 485,67', value: 1457 },
    { description: 'Taxa de limpeza', value: 150 }
  ]);
  assert.deepEqual(parseAirbnbPriceItems(null), { items: [], nightly: null, cleaning: null, service: null });
});

const airbnbSnap = (sidebar, calendarJson = null, bodyText = '', sectionsText = null) => ({
  host: 'www.airbnb.com.br', bodyText, captcha: false, booking: null, airbnbSidebar: sidebar, calendar: calendarJson, sectionsText
});

test('parseSnapshot Airbnb (real): total com desconto, ignorando o parcelamento', () => {
  const r = parseSnapshot(airbnbSnap(ABNB_PRICED, null, '', ABNB_SECTIONS), q);
  assert.equal(r.available, true);
  assert.deepEqual(r.price, { total: 1457, nightly: 485.67, cleaning: null, service: null, taxes: null, currency: 'BRL' });
  assert.deepEqual(r.raw.sidebarVals, [1632, 1457]);
});

test('parseSnapshot Airbnb (real): "Essas datas não estão disponíveis" = indisponível mesmo sem calendário', () => {
  const r = parseSnapshot(airbnbSnap(ABNB_UNAVAILABLE), q);
  assert.equal(r.available, false);
  assert.equal(r.raw.reason, 'datas-indisponiveis');
});

test('parseSnapshot Airbnb: sem preço mas calendário ocupado = indisponível confirmado', () => {
  const cal = calendar([day('2026-10-03', true), day('2026-10-04', false), day('2026-10-05', true)]);
  const r = parseSnapshot(airbnbSnap('Adicione datas para ver os preços\nCHECK-IN', cal), q);
  assert.equal(r.available, false);
  assert.equal(r.raw.reason, 'calendario-indisponivel');
  assert.deepEqual(r.raw.calendar, { available: false, minNights: 2 });
});

test('parseSnapshot Airbnb: estadia mínima não atendida = indisponível para a consulta', () => {
  const cal = calendar([day('2026-10-03', true, 5), day('2026-10-04', true), day('2026-10-05', true)]);
  const r = parseSnapshot(airbnbSnap('Adicione datas para ver os preços', cal), q);
  assert.equal(r.available, false);
  assert.equal(r.raw.reason, 'min-stay');
  assert.equal(r.raw.minNights, 5);
});

test('parseSnapshot Airbnb: sem preço e calendário livre continua ambíguo', () => {
  const cal = calendar([day('2026-10-03', true), day('2026-10-04', true), day('2026-10-05', true)]);
  const r = parseSnapshot(airbnbSnap('Adicione datas para ver os preços', cal), q);
  assert.equal(r.available, null);
  assert.equal(r.raw.reason, 'sem-datas-ou-indisponivel');
});

test('parseSnapshot Airbnb: anúncio removido = indisponível', () => {
  const r = parseSnapshot(airbnbSnap(null, null, 'Este anúncio foi removido'), q);
  assert.equal(r.available, false);
});

test('buildUrl força moeda BRL nas duas plataformas', () => {
  const a = new URL(buildUrl({ platform: 'airbnb', platformId: '123' }, q));
  assert.equal(a.searchParams.get('currency'), 'BRL');
  assert.equal(a.searchParams.get('check_in'), q.checkin);
  const b = new URL(buildUrl({ platform: 'booking', platformId: 'hotel-x' }, q));
  assert.equal(b.searchParams.get('selected_currency'), 'BRL');
  assert.equal(b.searchParams.get('group_adults'), '4');
});

test('isBlocked: 403/429 ou captcha', () => {
  assert.equal(isBlocked({ httpStatus: 403, captcha: false }), true);
  assert.equal(isBlocked({ httpStatus: 429, captcha: false }), true);
  assert.equal(isBlocked({ httpStatus: 200, captcha: true }), true);
  assert.equal(isBlocked({ httpStatus: 202, captcha: false }), false);
  assert.equal(isBlocked({ httpStatus: 200, captcha: false }), false);
});
