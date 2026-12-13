// Extração de preço compartilhada pelo coletor em lote e pelo worker (Playwright).
// No navegador roda só `snapshotInPage` (coleta textos crus da página); a interpretação é
// feita em Node por funções puras, testadas em scripts/coletor/test/extract.test.mjs.

export { buildUrl } from '../../shared/platformUrls.js';

// Executado DENTRO da página via page.evaluate — não pode referenciar nada de fora dela.
export function snapshotInPage() {
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const snap = {
    host: location.hostname,
    title: document.title,
    bodyText: (document.body?.innerText || '').slice(0, 30000),
    captcha: /px-captcha|captcha-delivery|g-recaptcha|hcaptcha|verify you are human|confirme que voc[eê] [eé] humano|unusual traffic|atividade incomum|access denied|acesso negado/i.test(
      document.documentElement.outerHTML
    ),
    booking: null,
    airbnbSidebar: null
  };
  const table = document.querySelector('#hprt-table');
  if (table) {
    const rows = [];
    let lastRoom = null;
    for (const tr of table.querySelectorAll('tbody > tr')) {
      const roomEl = tr.querySelector('.hprt-roomtype-icon-link');
      if (roomEl) lastRoom = clean(roomEl.innerText).slice(0, 60);
      let maxGuests = null;
      const occEl = tr.querySelector('.hprt-occupancy-occupancy-info');
      if (occEl) {
        const occ = occEl.getAttribute('data-title') || occEl.innerText || '';
        const m = occ.match(/\d+/);
        if (m) maxGuests = +m[0];
      }
      if (maxGuests == null) {
        const srEls = tr.querySelectorAll(
          '.c-occupancy-icons [aria-label], .c-occupancy-icons .bui-u-sr-only, .bui-u-sr-only, .sr-only, [aria-label]'
        );
        for (const el of srEls) {
          const txt = clean(el.getAttribute('aria-label') || el.innerText);
          const m =
            txt.match(/M[áa]x\.?\s*(?:pessoas|h[óo]spedes|adultos|guests?)\s*:?\s*(\d+)/i) ||
            txt.match(/Capacidade\s*:\s*\d+\s*[-–]\s*(\d+)\s*h[óo]spedes?/i) ||
            txt.match(/Max\.?\s*(?:persons|guests)\s*:?\s*(\d+)/i);
          if (m) {
            maxGuests = +m[1];
            break;
          }
        }
      }
      if (maxGuests == null) {
        const adultIcons = tr.querySelectorAll('.c-occupancy-icons__adults svg').length;
        if (adultIcons > 0) maxGuests = adultIcons;
      }
      rows.push({
        room: lastRoom,
        maxGuests,
        priceText: clean(tr.querySelector('.hprt-table-cell-price')?.innerText)
      });
    }
    snap.booking = { rows };
  }
  const sidebar = document.querySelector('[data-testid="book-it-default"]');
  if (sidebar) snap.airbnbSidebar = sidebar.innerText;
  return snap;
}

// "1.022" → 1022; "1.022,50" → 1022.5; "485,67" → 485.67
const num = (s) => {
  if (s == null) return null;
  s = String(s).replace(/[^\d.,]/g, '');
  if (!s) return null;
  return s.includes(',')
    ? parseFloat(s.replace(/\./g, '').replace(',', '.'))
    : parseFloat(s.replace(/\.(?=\d{3}(\D|$))/g, ''));
};

const detectCurrency = (s) =>
  /R\$\s?\d/.test(s) ? 'BRL' : /US\$\s?\d/.test(s) ? 'USD' : /€\s?\d/.test(s) ? 'EUR' : /\$\s?\d/.test(s) ? 'OUTRA' : null;

// Célula de preço de uma opção de quarto do Booking. Formatos vistos:
//   "R$ 292 por diária R$ 1.022 Preço R$ 1.022 3 diárias Incluído: R$ 145 Taxa de limpeza por estadia Não incluído: 5 % ISS"
//   "R$ 1.720 R$ 1.376 Preço original R$ 1.720 Preço atual R$ 1.376 Impostos e taxas incluídos"
//   "R$ 1.199 Preço R$ 1.199 +R$ 145 em impostos e taxas"
export function parseBookingPriceText(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const extraTaxesMatch = t.match(/\+\s*R\$\s?([\d.,]+)\s*em impostos e taxas/i);
  const extraTaxes = extraTaxesMatch ? num(extraTaxesMatch[1]) : null;
  const notIncluded =
    (t.match(/N[ãa]o inclu[ií]do:\s*(.+)$/i) || [])[1]?.trim() ||
    (extraTaxesMatch ? extraTaxesMatch[0].trim() : null);
  const taxesIncluded = /Impostos e taxas inclu[ií]dos/i.test(t)
    ? true
    : extraTaxes != null || (notIncluded && /ISS|imposto|taxa/i.test(notIncluded))
      ? false
      : null;
  const cleaning = t.match(/Inclu[ií]do:\s*R\$\s?([\d.,]+)\s*Taxa de limpeza/i);
  // Região do preço: tudo antes dos blocos "Incluído:" / "Não incluído:" / "+R$ X em impostos e taxas".
  const area = t.split(/(?:N[ãa]o )?inclu[ií]do:|\+\s*R\$\s?[\d.,]+\s*em impostos/i)[0];
  const currency = detectCurrency(area);
  const base = { currency, total: null, perNight: null, cleaningIncluded: null, taxesIncluded, notIncluded };
  if (currency !== 'BRL') return base;

  const perNight = area.match(/R\$\s?([\d.,]+)\s*por (?:diária|noite)/i);
  const labeled =
    area.match(/Preço atual\s*R\$\s?([\d.,]+)/i) ||
    area.match(/Preço\s*R\$\s?([\d.,]+)/i) ||
    area.match(/R\$\s?([\d.,]+)\s*\d+\s*(?:diárias|noites)/i);
  let baseTotal = labeled ? num(labeled[1]) : null;
  if (baseTotal == null) {
    // Sem rótulo: último valor que não seja "por diária" (com desconto, o cobrado vem por último).
    const vals = [...area.matchAll(/R\$\s?([\d.,]+)(\s*por (?:diária|noite))?/gi)].filter((m) => !m[2]).map((m) => num(m[1]));
    baseTotal = vals.length ? vals[vals.length - 1] : null;
  }
  const total = baseTotal != null ? baseTotal + (extraTaxes || 0) : null;
  const out = {
    ...base,
    total,
    perNight: perNight ? num(perNight[1]) : null,
    cleaningIncluded: cleaning ? num(cleaning[1]) : null
  };
  if (extraTaxes != null) out.extraTaxes = extraTaxes;
  return out;
}

// Disponibilidade exata da consulta a partir da resposta PdpAvailabilityCalendar do Airbnb.
// → { available, minNights, meetsMin } ou null se não houver calendário para essas datas.
export function evaluateCalendar(json, query) {
  const months = json?.data?.merlin?.pdpAvailabilityCalendar?.calendarMonths;
  if (!months) return null;
  const days = new Map(months.flatMap((m) => m.days || []).map((d) => [d.calendarDate, d]));
  const nights = [];
  const end = new Date(`${query.checkout}T00:00:00Z`);
  for (let d = new Date(`${query.checkin}T00:00:00Z`); d < end; d.setUTCDate(d.getUTCDate() + 1)) {
    nights.push(d.toISOString().slice(0, 10));
  }
  const first = days.get(query.checkin);
  if (!first || nights.some((n) => !days.has(n))) return null;
  const last = days.get(query.checkout);
  const available =
    nights.every((n) => days.get(n).available === true) &&
    first.availableForCheckin !== false &&
    (!last || last.availableForCheckout !== false);
  const minNights = first.minNights ?? null;
  return { available, minNights, meetsMin: minNights == null ? null : nights.length >= minNights };
}

// Itens do detalhamento de preço dentro da resposta StaysPdpSections (texto JSON cru).
export function parseAirbnbPriceItems(text) {
  const out = { items: [], nightly: null, cleaning: null, service: null };
  if (!text) return out;
  const re = /"description":"([^"]{1,120})"[^{}]{0,300}?"priceString":"(R\$[^"]{1,24})"/g;
  for (const m of text.matchAll(re)) {
    let description = m[1];
    try { description = JSON.parse(`"${m[1]}"`); } catch { /* mantém como veio */ }
    const value = num(m[2]);
    if (value == null || out.items.some((i) => i.description === description && i.value === value)) continue;
    out.items.push({ description, value });
    const perNight = description.match(/\d+\s+noites?\s+x\s+R\$\s?([\d.,]+)/i);
    if (perNight && out.nightly == null) out.nightly = num(perNight[1]);
    else if (/limpeza/i.test(description) && out.cleaning == null) out.cleaning = value;
    else if (/servi[çc]o/i.test(description) && out.service == null) out.service = value;
  }
  out.items = out.items.slice(0, 8);
  return out;
}

function parseBooking(snap, query) {
  const options = (snap.booking?.rows || []).map((r) => ({ room: r.room, maxGuests: r.maxGuests, ...parseBookingPriceText(r.priceText) }));
  const priced = options.filter((o) => o.total != null);
  if (priced.length) {
    const fits = priced.filter((o) => !query.adults || !o.maxGuests || o.maxGuests >= query.adults);
    const best = [...(fits.length ? fits : priced)].sort((a, b) => a.total - b.total)[0];
    return {
      available: true,
      price: {
        total: best.total,
        nightly: best.perNight,
        cleaning: best.cleaningIncluded,
        service: null,
        taxes: best.extraTaxes != null ? best.extraTaxes : best.taxesIncluded ? 0 : null,
        currency: 'BRL'
      },
      raw: {
        options: priced.slice(0, 6).map((o) => ({ room: o.room, maxGuests: o.maxGuests, total: o.total })),
        taxesIncluded: best.taxesIncluded,
        notIncluded: best.notIncluded,
        fitsGuests: fits.length > 0
      }
    };
  }
  if (options.some((o) => o.currency && o.currency !== 'BRL')) {
    return { available: null, price: null, raw: { reason: 'moeda-nao-brl' } };
  }
  const unavailable = /Não temos disponibilidade aqui|estas datas estão disponíveis/i.test(snap.bodyText || '');
  return { available: unavailable ? false : null, price: null, raw: unavailable ? {} : { reason: 'sem-tabela' } };
}

function parseAirbnb(snap, query) {
  const side = snap.airbnbSidebar || '';
  const cal = evaluateCalendar(snap.calendar, query);
  // Remove a linha de parcelamento ("Ou 6x R$ 243 sem juros") e olha só antes do bloco CHECK-IN.
  const seg = side.replace(/Ou\s*\d+\s*x\s*R\$\s?[\d.,]+[^\n]*/gi, '').split(/CHECK-?IN/i)[0];
  const vals = [...seg.matchAll(/R\$\s?([\d.,]+)/g)].map((m) => num(m[1])).filter((v) => v != null);
  // Com desconto aparecem 2 valores (cheio, com desconto); o cobrado é o último.
  const total = vals.length ? vals[vals.length - 1] : null;
  const raw = { sidebarVals: vals.slice(0, 4), calendar: cal ? { available: cal.available, minNights: cal.minNights } : null };
  const none = (available, reason, extra = {}) => ({ available, price: null, raw: { ...raw, reason, ...extra } });

  if (total != null) {
    const items = parseAirbnbPriceItems(snap.sectionsText);
    return {
      available: true,
      price: { total, nightly: items.nightly, cleaning: items.cleaning, service: items.service, taxes: null, currency: 'BRL' },
      raw: { ...raw, priceItems: items.items }
    };
  }
  if (/anúncio foi removido|não está mais disponível/i.test(snap.bodyText || '')) return none(false, 'removido');
  if (cal?.available === false) return none(false, 'calendario-indisponivel');
  if (cal?.meetsMin === false) return none(false, 'min-stay', { minNights: cal.minNights });
  if (/datas não estão disponíveis|não est(?:á|ão) dispon[ií]ve|datas selecionadas não/i.test(side)) {
    return none(false, 'datas-indisponiveis');
  }
  const minStay = side.match(/Estadia mínima é de (\d+)/i);
  if (minStay) return none(false, 'min-stay', { minNights: +minStay[1] });
  if (/Adicione datas para ver os preços/i.test(side)) return none(null, 'sem-datas-ou-indisponivel');
  return none(null, side ? 'sem-preco' : 'sem-sidebar');
}

// Interpreta o retrato da página (+ respostas capturadas) → { available, price, raw }.
export function parseSnapshot(snap, query) {
  return String(snap.host || '').includes('booking') ? parseBooking(snap, query) : parseAirbnb(snap, query);
}

export const isBlocked = ({ httpStatus, captcha }) => httpStatus === 403 || httpStatus === 429 || captcha === true;

// Gera janelas quinzenais de fim de semana cobrindo ~6 meses a partir de hoje.
export function generateWindows({ months = 6, stepDays = 14, nights = 3, adults = 4 } = {}) {
  const windows = [];
  const today = new Date();
  // primeiro sábado futuro como âncora de check-in de fim de semana
  const anchor = new Date(today);
  anchor.setDate(anchor.getDate() + ((6 - anchor.getDay() + 7) % 7 || 7));
  const end = new Date(today);
  end.setMonth(end.getMonth() + months);
  const iso = (d) => d.toISOString().slice(0, 10);
  for (let d = new Date(anchor); d <= end; d.setDate(d.getDate() + stepDays)) {
    const co = new Date(d);
    co.setDate(co.getDate() + nights);
    windows.push({ checkin: iso(d), checkout: iso(co), adults, children: 0, infants: 0, pets: 0, rooms: 1 });
  }
  return windows;
}
