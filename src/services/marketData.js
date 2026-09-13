// Núcleo do modelo v2. Junta listings + observations e responde a uma CONSULTA
// arbitrária (datas exatas, hóspedes, pet) estimando a diária de cada concorrente
// pela observação coletada mais próxima daquela data. Preço por IMÓVEL (não por
// pessoa): hóspedes/pet filtram os comparáveis; a diária é da unidade.
//
// Os dados começam com os JSON embutidos no build e podem ser trocados/acrescidos em
// tempo real pela API (setMarketData / addObservations); a UI assina via useMarketDataVersion.
import { useSyncExternalStore } from 'react';
import seedListings from '../../data/listings.json';
import seedObservations from '../../data/observations.json';
import availability from '../../data/availability.json';

let listings = seedListings;
let observations = seedObservations;
let version = 0;
const listeners = new Set();

const changed = () => {
  version++;
  _capMap = null;
  listeners.forEach((fn) => fn());
};

export const getListings = () => listings;
export const getObservations = () => observations;
export const getDataVersion = () => version;
export const subscribeMarketData = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const useMarketDataVersion = () => useSyncExternalStore(subscribeMarketData, getDataVersion);

// Substitui o conjunto de dados (ex.: carregado da API).
export function setMarketData({ listings: ls, observations: obs }) {
  if (Array.isArray(ls)) listings = ls;
  if (Array.isArray(obs)) observations = obs;
  changed();
}

// Acrescenta observações novas (ignora ids já conhecidos). Devolve quantas entraram.
export function addObservations(list) {
  if (!Array.isArray(list) || !list.length) return 0;
  const known = new Set(observations.map((o) => o.id));
  const fresh = list.filter((o) => o && !known.has(o.id));
  if (!fresh.length) return 0;
  observations = [...observations, ...fresh];
  changed();
  return fresh.length;
}

// Disponibilidade EXATA (calendário Airbnb) para o intervalo consultado.
// Retorna { available, minNights, meetsMin, collectedAt } ou null se sem calendário.
export const exactAvailability = (listingId, checkin, checkout) => {
  const cal = availability[listingId];
  if (!cal || !checkin || !checkout) return null;
  const start = new Date(`${checkin}T12:00`);
  const end = new Date(`${checkout}T12:00`);
  const nights = Math.round((end - start) / 864e5);
  if (nights <= 0) return null;
  let allAvail = true;
  let checkinMin = null;
  for (let i = 0; i < nights; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    const key = d.toISOString().slice(0, 10);
    const rec = cal.days[key];
    if (!rec) { allAvail = null; continue; } // fora do horizonte do calendário
    if (i === 0) checkinMin = rec[1];
    if (rec[0] !== 1) allAvail = false;
  }
  return {
    available: allAvail,
    minNights: checkinMin,
    meetsMin: checkinMin == null ? null : nights >= checkinMin,
    collectedAt: cal.collectedAt
  };
};

export const nightsBetween = (checkin, checkout) => {
  if (!checkin || !checkout) return null;
  const d = (new Date(`${checkout}T12:00`) - new Date(`${checkin}T12:00`)) / 864e5;
  return d > 0 ? Math.round(d) : null;
};

export const daysAgo = (iso) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 864e5) : null);

const median = (arr) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Capacidade de hóspedes: do registro; se faltar (Booking), do maior quarto já observado.
let _capMap = null;
const capacityMap = () => {
  if (_capMap) return _capMap;
  _capMap = new Map();
  for (const l of listings) {
    let c = l.capacity?.guests ?? null;
    if (c == null) {
      const gs = observations
        .filter((o) => o.listingId === l.id)
        .flatMap((o) => o.raw?.options || [])
        .map((x) => x.maxGuests)
        .filter(Boolean);
      if (gs.length) c = Math.max(...gs);
    }
    _capMap.set(l.id, c);
  }
  return _capMap;
};

// Diária estimada de um imóvel para uma data: observação com preço mais próxima do check-in.
export const estimateRateForDate = (listing, checkin) => {
  const cands = observations.filter((o) => o.listingId === listing.id && o.price?.total != null);
  if (!cands.length) return null;
  const target = new Date(`${checkin}T12:00`).getTime();
  let best = null;
  let bestDiff = Infinity;
  for (const o of cands) {
    const diff = Math.abs(new Date(`${o.query.checkin}T12:00`).getTime() - target) / 864e5;
    if (diff < bestDiff || (diff === bestDiff && o.collectedAt > best.collectedAt)) {
      best = o;
      bestDiff = diff;
    }
  }
  const n = nightsBetween(best.query.checkin, best.query.checkout) || 1;
  return {
    perNight: best.price.total / n,
    fromCheckin: best.query.checkin,
    daysApart: Math.round(bestDiff),
    daysAgo: daysAgo(best.collectedAt),
    obsNights: n
  };
};

// Observação EXATA do intervalo: prefere o mesmo nº de hóspedes, depois resultado
// conclusivo (preço ou indisponível), depois a coleta mais recente.
const exactObservation = (listingId, query) => {
  const cands = observations.filter(
    (o) => o.listingId === listingId && o.query?.checkin === query.checkin && o.query?.checkout === query.checkout
  );
  if (!cands.length) return null;
  const sameGuests = (o) => (o.query?.adults === query.guests ? 1 : 0);
  const decisive = (o) => (o.available === false || o.price?.total != null ? 1 : 0);
  const ts = (o) => Date.parse(o.collectedAt) || 0;
  return cands.slice().sort((a, b) => sameGuests(b) - sameGuests(a) || decisive(b) - decisive(a) || ts(b) - ts(a))[0];
};

// Foto de mercado para uma consulta arbitrária { checkin, checkout, guests, pet }.
export const buildMarketSnapshot = (query) => {
  const nights = nightsBetween(query.checkin, query.checkout);
  const caps = capacityMap();

  const f = query.filters || {};
  const rows = listings
    .filter((l) => l.active)
    .map((l) => {
      // Observação EXATA do intervalo consultado (preço real ou indisponível confirmado).
      const exactObs = exactObservation(l.id, query);
      const exactUnavail = exactObs?.available === false;
      const est = estimateRateForDate(l, query.checkin);
      const cap = caps.get(l.id);
      const cls = l.classification || {};
      const fitsGuests = cap == null ? null : cap >= query.guests;
      const fitsPet = !query.pet ? true : l.petsAllowed === true ? true : l.petsAllowed == null ? null : false;
      // Filtros de classificação (só excluem quando há certeza contrária).
      // Piscina em 3 estados: 'any' | 'yes' | 'no'.
      const fitsPool =
        !f.pool || f.pool === 'any' ? true
          : f.pool === 'yes' ? (cls.pool === true ? true : cls.pool === false ? false : null)
          : /* 'no' */ (cls.pool === false ? true : cls.pool === true ? false : null);
      const fitsKind = !f.kind || f.kind === 'all' ? true : cls.kind ? cls.kind === f.kind : null;
      const fitsStars =
        !f.minStars || cls.kind !== 'hotel' ? true : cls.stars != null ? cls.stars >= f.minStars : null;
      // Disponibilidade exata (calendário Airbnb) para as datas da consulta.
      const avail = exactAvailability(l.id, query.checkin, query.checkout);
      const fitsAvail = !avail ? null : avail.available === false || avail.meetsMin === false ? false : true;
      const comparable =
        fitsGuests !== false && fitsPet !== false && fitsPool !== false &&
        fitsKind !== false && fitsStars !== false && fitsAvail !== false && !exactUnavail;
      // Preço: prioriza a observação EXATA da data (se com preço); senão a estimativa.
      const exactPerNight =
        exactObs?.available !== false && exactObs?.price?.total != null && nights
          ? exactObs.price.total / nights
          : null;
      const isExactPrice = exactPerNight != null;
      const perNight = isExactPrice ? exactPerNight : est?.perNight ?? null;
      return {
        listing: l,
        est,
        avail,
        exactUnavail,
        isExactPrice,
        exactCollectedAt: exactObs?.collectedAt ?? null,
        perNight,
        estTotal: perNight != null && nights ? perNight * nights : null,
        cap,
        cls,
        fitsGuests,
        fitsPet,
        fitsPool,
        fitsKind,
        fitsAvail,
        comparable,
        status: perNight != null ? 'ok' : 'sem-dado'
      };
    });

  const favPerNights = rows
    .filter((r) => r.listing.role === 'favorite' && r.comparable && r.perNight != null)
    .map((r) => r.perNight);
  const orlaMedian = median(favPerNights);

  const arcusRow = rows.find((r) => r.listing.role === 'benchmark');
  const arcusPerNight = arcusRow?.perNight ?? null;

  const mineRow = rows.find((r) => r.listing.role === 'mine' && r.perNight != null);

  return {
    query,
    nights,
    rows,
    stats: {
      orlaMedian,
      orlaCount: favPerNights.length,
      favTotal: rows.filter((r) => r.listing.role === 'favorite').length,
      arcusPerNight,
      arcusTarget: arcusPerNight, // regra: 50% de 2 quartos = diária de 1 quarto
      arcusTwoRooms: arcusPerNight != null ? arcusPerNight * 2 : null,
      minePerNight: mineRow?.perNight ?? null,
      mineTracked: rows.some((r) => r.listing.role === 'mine'),
      mineCapacity: rows.find((r) => r.listing.role === 'mine')?.cap ?? null
    }
  };
};

// Janelas já coletadas (para sugerir uma data inicial com bom volume de dados).
export const getCollectedWindows = () => {
  const map = new Map();
  for (const o of observations) {
    if (!o.query?.checkin || !o.query?.checkout) continue;
    const key = `${o.query.checkin}__${o.query.checkout}`;
    let w = map.get(key);
    if (!w) { w = { checkin: o.query.checkin, checkout: o.query.checkout, priced: 0 }; map.set(key, w); }
    if (o.price?.total != null) w.priced += 1;
  }
  return [...map.values()].sort((a, b) => (a.checkin < b.checkin ? -1 : 1));
};

export const getDefaultQuery = () => {
  const filters = { pool: 'any', kind: 'all', minStars: 0 };
  const best = getCollectedWindows().slice().sort((a, b) => b.priced - a.priced)[0];
  if (best) return { checkin: best.checkin, checkout: best.checkout, guests: 4, pet: false, filters };
  return { checkin: '2026-08-15', checkout: '2026-08-18', guests: 4, pet: false, filters };
};

export const fmtBRL = (v) =>
  v == null ? '—' : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const fmtBRL0 = (v) =>
  v == null ? '—' : `R$ ${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
