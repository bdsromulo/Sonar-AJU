import React, { useMemo, useState, useEffect } from 'react';
import {
  AlertTriangle,
  RotateCcw,
  Minus,
  Plus,
  Clock,
  PawPrint,
  Building2,
  Home,
  Waves
} from 'lucide-react';
import MarketMap from './MarketMap';
import LivePricesButton from './LivePricesButton';
import { ListingThumbnail, OfferLink } from './ListingActions';
import {
  buildMarketSnapshot,
  getDefaultQuery,
  getCollectedWindows,
  nightsBetween,
  daysAgo,
  useMarketDataVersion,
  fmtBRL,
  fmtBRL0
} from '../services/marketData';

const BASE_OCCUPANCY = 4;
const STALE_DAYS = 10;

function Stepper({ value, onChange, min = 1, max = 16, label }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[12px] text-[#59554d]">{label}</span>
      <div className="h-9 flex items-center rounded-[8px] bg-[#fdfcf9] border border-[#1a1917]/14">
        <button
          type="button"
          onClick={() => onChange(Math.max(min, value - 1))}
          aria-label="Diminuir hóspedes"
          className="h-full px-2.5 text-[#59554d] hover:text-[#1a1917] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#0f6b6e]"
        >
          <Minus className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <span className="flex-1 text-center text-[14px] font-medium font-mono-num text-[#1a1917]">
          {value}
        </span>
        <button
          type="button"
          onClick={() => onChange(Math.min(max, value + 1))}
          aria-label="Aumentar hóspedes"
          className="h-full px-2.5 text-[#59554d] hover:text-[#1a1917] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#0f6b6e]"
        >
          <Plus className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}

function SliderControl({ label, value, onChange, min, max, step, format }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[12px] text-[#59554d]">{label}</span>
        <span className="text-[13px] font-medium font-mono-num text-[#1a1917]">{format(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="sonar-range"
      />
    </div>
  );
}

// Escala visual de posicionamento: situa a sua diária efetiva entre o mínimo,
// a mediana da orla, a meta do Arcus e o máximo dos comparáveis.
function RatePositionBar({ rates, median, arcusTarget, userRate }) {
  if (!rates.length || userRate == null) return null;
  const minVal = Math.min(...rates, userRate, arcusTarget ?? userRate);
  const maxVal = Math.max(...rates, userRate, arcusTarget ?? userRate);
  const span = Math.max(1, maxVal - minVal);
  const pct = (v) => Math.max(0, Math.min(100, ((v - minVal) / span) * 100));

  const sorted = [...rates].sort((a, b) => a - b);
  const q25 = sorted[Math.floor(sorted.length * 0.25)];
  const q75 = sorted[Math.floor(sorted.length * 0.75)];

  return (
    <div className="pt-4 border-t border-[#1a1917]/8">
      <div className="flex items-center justify-between text-[12px] text-[#78736a] mb-3">
        <span>Posição na faixa de comparáveis</span>
        <span className="font-mono-num">
          {fmtBRL0(minVal)} a {fmtBRL0(maxVal)}/noite
        </span>
      </div>

      <div className="relative h-8 flex items-center">
        {/* Trilho base */}
        <div className="w-full h-1.5 rounded-full bg-[#e6e2d8] relative">
          {/* Faixa interquartil (25%–75% do mercado) */}
          <div
            className="absolute top-0 bottom-0 rounded-full bg-[#1a1917]/15"
            style={{
              left: `${pct(q25)}%`,
              width: `${Math.max(2, pct(q75) - pct(q25))}%`
            }}
          />

          {/* Marcador da Mediana da Orla */}
          {median != null && (
            <div
              className="absolute -top-1.5 -bottom-1.5 w-[2px] bg-[#1a1917]/55"
              style={{ left: `${pct(median)}%` }}
              title={`Mediana da Orla: ${fmtBRL(median)}`}
            />
          )}

          {/* Marcador da Meta Arcus */}
          {arcusTarget != null && (
            <div
              className="absolute -top-1.5 -bottom-1.5 w-[2px] bg-[#5b4b8a]"
              style={{ left: `${pct(arcusTarget)}%` }}
              title={`Meta Arcus (50%): ${fmtBRL(arcusTarget)}`}
            />
          )}

          {/* Sua diária efetiva */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[#0f6b6e] border-2 border-[#fdfcf9] shadow-[0_1px_4px_rgba(26,25,23,0.28)]"
            style={{ left: `${pct(userRate)}%` }}
            title={`Sua diária efetiva: ${fmtBRL(userRate)}`}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-[#59554d]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#0f6b6e]" />
          <span>Sua diária</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-1.5 rounded-sm bg-[#1a1917]/20" />
          <span>Faixa central (25%–75%)</span>
        </span>
        {median != null && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-0.5 h-3 bg-[#1a1917]/55" />
            <span className="font-mono-num">Mediana {fmtBRL0(median)}</span>
          </span>
        )}
        {arcusTarget != null && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-0.5 h-3 bg-[#5b4b8a]" />
            <span className="font-mono-num">Arcus {fmtBRL0(arcusTarget)}</span>
          </span>
        )}
      </div>
    </div>
  );
}

function positionDotColor(row, orlaMedian) {
  if (row.listing.role === 'mine') return 'bg-[#0f6b6e]';
  if (row.listing.role === 'benchmark') return 'bg-[#5b4b8a]';
  if (orlaMedian == null) return 'bg-[#78736a]';
  const diff = (row.perNight - orlaMedian) / orlaMedian;
  if (diff < -0.1) return 'bg-[#1d7a4f]';
  if (diff > 0.1) return 'bg-[#b84038]';
  return 'bg-[#b07619]';
}

export default function Simulador({ isDesktop = false }) {
  const [query, setQuery] = useState(getDefaultQuery);
  const [focusCenter, setFocusCenter] = useState(null);
  const [selectedId, setSelectedId] = useState(null);

  const [dailyBase, setDailyBase] = useState(null);
  const [longDisc, setLongDisc] = useState(10);
  const [extraGuestFee, setExtraGuestFee] = useState(40);

  useMarketDataVersion();
  const windows = getCollectedWindows();
  const nights = nightsBetween(query.checkin, query.checkout);
  const snapshot = nights ? buildMarketSnapshot(query) : null;
  const orlaMedian = snapshot?.stats?.orlaMedian ?? null;

  useEffect(() => {
    if (dailyBase == null && orlaMedian != null) setDailyBase(Math.round(orlaMedian));
  }, [orlaMedian, dailyBase]);

  const setQ = (patch) => setQuery((q) => ({ ...q, ...patch }));
  const setCheckin = (checkin) =>
    setQuery((q) => {
      const min = new Date(`${checkin}T12:00`);
      min.setDate(min.getDate() + 3);
      const minOut = min.toISOString().slice(0, 10);
      const checkout = q.checkout && q.checkout >= minOut ? q.checkout : minOut;
      return { ...q, checkin, checkout };
    });
  const setF = (patch) => setQuery((q) => ({ ...q, filters: { ...q.filters, ...patch } }));
  const filters = query.filters || {};

  const pricing = useMemo(() => {
    if (dailyBase == null || !nights) return null;
    const extraNights = Math.max(0, nights - 3);
    const progress = Math.min(1, extraNights / 4);
    const discount = (longDisc / 100) * progress;
    const nightlyAfterDisc = dailyBase * (1 - discount);
    const extraGuests = Math.max(0, query.guests - BASE_OCCUPANCY);
    const guestPerNight = extraGuests * extraGuestFee;
    const nightlyEffective = nightlyAfterDisc + guestPerNight;
    return {
      discountPct: discount * 100,
      extraGuests,
      guestPerNight,
      nightlyEffective,
      total: nightlyEffective * nights,
      vsOrla: orlaMedian ? (nightlyEffective - orlaMedian) / orlaMedian : null,
      vsArcus: snapshot?.stats?.arcusTarget
        ? (nightlyEffective - snapshot.stats.arcusTarget) / snapshot.stats.arcusTarget
        : null
    };
  }, [dailyBase, longDisc, extraGuestFee, nights, query.guests, orlaMedian, snapshot]);

  const rowsComparable = (snapshot?.rows ?? [])
    .filter((r) => r.comparable && r.perNight != null)
    .sort((a, b) => a.perNight - b.perNight);
  const isFull = (r) => r.exactUnavail || r.avail?.available === false;
  const rowsFull = (snapshot?.rows ?? []).filter(isFull);
  const rowsExcluded = (snapshot?.rows ?? []).filter(
    (r) => !r.comparable && r.perNight != null && !isFull(r)
  );

  const exactRows = (snapshot?.rows ?? []).filter(
    (r) => (r.isExactPrice || r.exactUnavail) && r.exactCollectedAt
  );
  const staleRows = exactRows.filter((r) => daysAgo(r.exactCollectedAt) >= STALE_DAYS);
  const oldestDays = staleRows.length
    ? Math.max(...staleRows.map((r) => daysAgo(r.exactCollectedAt)))
    : null;

  const { stats } = snapshot ?? { stats: {} };
  const today = new Date().toISOString().slice(0, 10);

  const calRows = (snapshot?.rows ?? []).filter((r) => r.avail);
  const calAvail = calRows.filter((r) => r.avail.available === true).length;
  const calBlocked = calRows.filter((r) => r.avail.available === false).length;
  const calMinFail = calRows.filter(
    (r) => r.avail.available !== false && r.avail.meetsMin === false
  ).length;

  const comparableRates = rowsComparable.map((r) => r.perNight);
  const suggestedWindows = windows
    .slice()
    .sort((a, b) => b.priced - a.priced)
    .slice(0, 3);

  const focusListing = (row) => {
    setSelectedId(row.listing.id);
    setFocusCenter([row.listing.location.lat, row.listing.location.lng]);
  };

  return (
    <div className="space-y-6 animate-view-enter">
      {/* Barra de consulta e filtros */}
      <section className="rounded-[12px] bg-[#fdfcf9] border border-[#1a1917]/10 p-5 shadow-[0_1px_2px_rgba(26,25,23,0.04)]">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <h1 className="text-[18px] font-medium text-[#1a1917] leading-[1.2]">
            Simulador de precificação
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#78736a]">
            <span className="font-mono-num">
              {nights ? `${nights} noite${nights > 1 ? 's' : ''}` : 'Check-out após check-in'}
            </span>
            {suggestedWindows.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>Datas com histórico:</span>
                {suggestedWindows.map((w) => {
                  const activeWin = w.checkin === query.checkin && w.checkout === query.checkout;
                  return (
                    <button
                      key={w.checkin}
                      type="button"
                      onClick={() => setQ({ checkin: w.checkin, checkout: w.checkout })}
                      className={`h-6 px-2 rounded-[6px] font-mono-num text-[12px] border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f6b6e] ${
                        activeWin
                          ? 'bg-[#0f6b6e]/10 text-[#0f6b6e] border-[#0f6b6e]/30'
                          : 'bg-[#eeebe3] text-[#59554d] border-transparent hover:border-[#1a1917]/15'
                      }`}
                    >
                      {w.checkin.slice(8)}/{w.checkin.slice(5, 7)}
                    </button>
                  );
                })}
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
          <label className="flex flex-col gap-1.5 text-[12px] text-[#59554d]">
            <span>Check-in</span>
            <input
              type="date"
              value={query.checkin}
              min={today}
              onChange={(e) => e.target.value && setCheckin(e.target.value)}
              className="h-9 w-full rounded-[8px] bg-[#fdfcf9] border border-[#1a1917]/14 px-3 text-[14px] font-mono-num text-[#1a1917] focus:border-[#0f6b6e] focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-[12px] text-[#59554d]">
            <span>Check-out</span>
            <input
              type="date"
              value={query.checkout}
              min={query.checkin}
              onChange={(e) => setQ({ checkout: e.target.value })}
              className="h-9 w-full rounded-[8px] bg-[#fdfcf9] border border-[#1a1917]/14 px-3 text-[14px] font-mono-num text-[#1a1917] focus:border-[#0f6b6e] focus:outline-none"
            />
          </label>

          <Stepper
            value={query.guests}
            onChange={(v) => setQ({ guests: v })}
            label="Hóspedes"
          />

          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-[#59554d]">Pet</span>
            <button
              type="button"
              onClick={() => setQ({ pet: !query.pet })}
              className={`h-9 w-full rounded-[8px] border px-3 text-[13px] font-medium inline-flex items-center justify-center gap-2 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f6b6e] ${
                query.pet
                  ? 'bg-[#0f6b6e]/10 text-[#0f6b6e] border-[#0f6b6e]/35'
                  : 'bg-[#fdfcf9] text-[#59554d] border-[#1a1917]/14 hover:bg-[#eeebe3]'
              }`}
            >
              <PawPrint className="w-4 h-4" strokeWidth={1.5} />
              <span>{query.pet ? 'Com pet' : 'Sem pet'}</span>
            </button>
          </div>
        </div>

        {/* Filtros + ação principal */}
        <div className="mt-4 pt-4 border-t border-[#1a1917]/8 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-[#78736a] mr-1">Comparar com</span>

            <div className="inline-flex bg-[#eeebe3] p-0.5 rounded-[8px] border border-[#1a1917]/8">
              {[
                { k: 'all', label: 'Todos', icon: null },
                { k: 'residential', label: 'Residencial', icon: Home },
                { k: 'hotel', label: 'Hotel', icon: Building2 }
              ].map(({ k, label, icon: Icon }) => {
                const active = (filters.kind || 'all') === k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setF({ kind: k })}
                    className={`h-7 px-2.5 rounded-[6px] text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors duration-150 ${
                      active
                        ? 'bg-[#fdfcf9] text-[#1a1917] shadow-[0_1px_2px_rgba(26,25,23,0.06)]'
                        : 'text-[#59554d] hover:text-[#1a1917]'
                    }`}
                  >
                    {Icon && <Icon className="w-3.5 h-3.5" strokeWidth={1.5} />}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            <div className="relative inline-flex items-center">
              <Waves
                className="w-3.5 h-3.5 text-[#78736a] absolute left-2.5 pointer-events-none"
                strokeWidth={1.5}
              />
              <select
                value={filters.pool || 'any'}
                onChange={(e) => setF({ pool: e.target.value })}
                aria-label="Filtro de piscina"
                className={`h-8 pl-8 pr-7 rounded-[8px] text-[12px] font-medium border cursor-pointer transition-colors duration-150 focus:border-[#0f6b6e] focus:outline-none ${
                  (filters.pool || 'any') !== 'any'
                    ? 'bg-[#0f6b6e]/10 text-[#0f6b6e] border-[#0f6b6e]/35'
                    : 'bg-[#fdfcf9] text-[#59554d] border-[#1a1917]/14 hover:bg-[#eeebe3]'
                }`}
              >
                <option value="any">Piscina: qualquer</option>
                <option value="yes">Com piscina</option>
                <option value="no">Sem piscina</option>
              </select>
            </div>

            {filters.kind === 'hotel' && (
              <div className="inline-flex bg-[#eeebe3] p-0.5 rounded-[8px] border border-[#1a1917]/8">
                {[0, 3, 4].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setF({ minStars: s })}
                    className={`h-7 px-2.5 rounded-[6px] text-[12px] font-medium font-mono-num transition-colors duration-150 ${
                      (filters.minStars || 0) === s
                        ? 'bg-[#fdfcf9] text-[#1a1917] shadow-[0_1px_2px_rgba(26,25,23,0.06)]'
                        : 'text-[#59554d] hover:text-[#1a1917]'
                    }`}
                  >
                    {s === 0 ? 'Qualquer' : `${s}+ estrelas`}
                  </button>
                ))}
              </div>
            )}
          </div>

          <LivePricesButton query={query} nights={nights} isDesktop={isDesktop} />
        </div>

        {staleRows.length > 0 && (
          <div className="mt-4 flex items-center gap-2.5 rounded-[8px] border border-[#9a5f14]/25 bg-[#9a5f14]/8 px-3 py-2.5 text-[12px] text-[#7a4b0f]">
            <AlertTriangle className="w-4 h-4 flex-shrink-0 text-[#9a5f14]" strokeWidth={1.5} />
            <span>
              {staleRows.length === exactRows.length
                ? 'Os preços exatos destas datas'
                : `${staleRows.length} de ${exactRows.length} preços exatos`}{' '}
              foram coletados há mais de uma semana (mais antigo há{' '}
              <span className="font-mono-num">{oldestDays}</span> dias).{' '}
              {isDesktop
                ? 'Rode Buscar preços reais para atualizar agora'
                : 'Use o aplicativo desktop para atualizar em segundo plano'}
            </span>
          </div>
        )}
      </section>

      {!snapshot ? (
        <div className="rounded-[12px] bg-[#fdfcf9] border border-[#1a1917]/10 p-8 text-center text-[14px] text-[#59554d]">
          Escolha um check-out posterior ao check-in para calcular a faixa da orla
        </div>
      ) : (
        <>
          {/* Faixa de KPIs estruturada em grade com divisórias sutis */}
          <section
            aria-label="Indicadores de mercado"
            className="rounded-[12px] bg-[#fdfcf9] border border-[#1a1917]/10 shadow-[0_1px_2px_rgba(26,25,23,0.04)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#1a1917]/8"
          >
            <div className="p-5">
              <div className="text-[12px] text-[#59554d]">Mediana da Orla</div>
              <div className="mt-2 text-[30px] font-medium font-mono-num text-[#1a1917] leading-none">
                {fmtBRL(stats.orlaMedian)}
              </div>
              <div className="mt-2.5 text-[12px] text-[#78736a]">
                <span className="font-mono-num">{stats.orlaCount}</span> comparáveis para{' '}
                <span className="font-mono-num">{query.guests}</span> hóspedes
                {query.pet ? ' e pet' : ''}
              </div>
            </div>

            <div className="p-5">
              <div className="text-[12px] text-[#59554d] flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#5b4b8a]" />
                <span>Meta Arcus (50%)</span>
              </div>
              <div className="mt-2 text-[30px] font-medium font-mono-num text-[#1a1917] leading-none">
                {fmtBRL(stats.arcusTarget)}
              </div>
              <div className="mt-2.5 text-[12px] text-[#78736a] font-mono-num">
                {stats.arcusPerNight != null
                  ? `Arcus ${fmtBRL0(stats.arcusPerNight)}/qt · 2 qts ${fmtBRL0(stats.arcusTwoRooms)}`
                  : 'Sem coleta do Arcus nesta data'}
              </div>
            </div>

            <div className="p-5">
              <div className="text-[12px] text-[#59554d] flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#0f6b6e]" />
                <span>Sua hospedagem</span>
              </div>
              <div className="mt-2 text-[30px] font-medium font-mono-num text-[#1a1917] leading-none">
                {stats.minePerNight != null ? fmtBRL(stats.minePerNight) : '—'}
              </div>
              <div className="mt-2.5 text-[12px] text-[#78736a]">
                {stats.mineTracked
                  ? `Capacidade ${stats.mineCapacity ?? '?'} · coleta mais próxima`
                  : 'Não cadastrada'}
              </div>
            </div>

            <div className="p-5">
              <div className="text-[12px] text-[#59554d]">Disponibilidade (Airbnb)</div>
              <div className="mt-2 text-[30px] font-medium font-mono-num text-[#1a1917] leading-none">
                {calRows.length > 0 ? (
                  <>
                    <span className="text-[#1d7a4f]">{calAvail}</span>
                    <span className="text-[#78736a] text-[20px]">/{calRows.length}</span>
                  </>
                ) : (
                  '—'
                )}
              </div>
              <div className="mt-2.5 text-[12px] text-[#78736a] font-mono-num">
                {calRows.length > 0
                  ? `${calBlocked} lotados${calMinFail > 0 ? ` · ${calMinFail} abaixo da mín.` : ''}`
                  : 'Sem calendário carregado'}
              </div>
            </div>
          </section>

          {/* Área principal: Mapa + Simulador à esquerda (8 cols), Lista à direita (4 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 space-y-6">
              <MarketMap snapshot={snapshot} focusCenter={focusCenter} />

              {/* Painel de simulação da sua diária */}
              <section className="rounded-[12px] bg-[#fdfcf9] border border-[#1a1917]/10 p-5 shadow-[0_1px_2px_rgba(26,25,23,0.04)] space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-medium text-[#1a1917]">
                      Simulação da sua diária
                    </h2>
                    <p className="text-[12px] text-[#78736a] mt-0.5">
                      Premissas locais para testar seu preço frente à orla
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDailyBase(orlaMedian != null ? Math.round(orlaMedian) : dailyBase)
                    }
                    disabled={orlaMedian == null}
                    className="h-8 px-3 rounded-[8px] border border-[#1a1917]/12 bg-[#fdfcf9] text-[12px] font-medium text-[#59554d] hover:text-[#1a1917] hover:bg-[#eeebe3] inline-flex items-center gap-1.5 disabled:opacity-40 transition-colors duration-150"
                  >
                    <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Ancorar na mediana</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                  <SliderControl
                    label="Diária base"
                    value={dailyBase ?? 0}
                    onChange={setDailyBase}
                    min={100}
                    max={1500}
                    step={10}
                    format={(v) => fmtBRL0(v)}
                  />
                  <SliderControl
                    label="Desconto estadia longa (máx.)"
                    value={longDisc}
                    onChange={setLongDisc}
                    min={0}
                    max={30}
                    step={1}
                    format={(v) => `${v}%`}
                  />
                  <SliderControl
                    label={`Taxa acima de ${BASE_OCCUPANCY} hóspedes`}
                    value={extraGuestFee}
                    onChange={setExtraGuestFee}
                    min={0}
                    max={150}
                    step={5}
                    format={(v) => `${fmtBRL0(v)}/noite`}
                  />
                </div>

                {pricing && (
                  <div className="rounded-[10px] bg-[#f6f4ef] border border-[#1a1917]/8 p-4 space-y-4">
                    <div className="flex flex-wrap items-end justify-between gap-4">
                      <div className="flex flex-wrap items-baseline gap-8">
                        <div>
                          <div className="text-[12px] text-[#59554d]">Sua diária efetiva</div>
                          <div className="mt-1 text-[28px] font-medium font-mono-num text-[#0f6b6e] leading-none">
                            {fmtBRL(pricing.nightlyEffective)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[12px] text-[#59554d]">
                            Total ({nights} noite{nights > 1 ? 's' : ''})
                          </div>
                          <div className="mt-1 text-[28px] font-medium font-mono-num text-[#1a1917] leading-none">
                            {fmtBRL(pricing.total)}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 font-mono-num text-[12px]">
                        {pricing.vsOrla != null && (() => {
                          const pctOrla = Math.round(pricing.vsOrla * 100);
                          return (
                            <span
                              className={`px-2.5 py-1 rounded-[6px] border ${
                                pctOrla <= 0
                                  ? 'bg-[#1d7a4f]/10 text-[#1d7a4f] border-[#1d7a4f]/20'
                                  : 'bg-[#9a5f14]/10 text-[#9a5f14] border-[#9a5f14]/20'
                              }`}
                            >
                              {pctOrla === 0
                                ? 'Na mediana da orla'
                                : `${pctOrla > 0 ? '+' : ''}${pctOrla}% vs mediana da orla`}
                            </span>
                          );
                        })()}
                        {pricing.vsArcus != null && (() => {
                          const pctArcus = Math.round(pricing.vsArcus * 100);
                          return (
                            <span
                              className={`px-2.5 py-1 rounded-[6px] border ${
                                Math.abs(pctArcus) <= 5
                                  ? 'bg-[#1d7a4f]/10 text-[#1d7a4f] border-[#1d7a4f]/20'
                                  : 'bg-[#fdfcf9] text-[#59554d] border-[#1a1917]/12'
                              }`}
                            >
                              {pctArcus === 0
                                ? 'Na meta Arcus'
                                : `${pctArcus > 0 ? '+' : ''}${pctArcus}% vs meta Arcus`}
                            </span>
                          );
                        })()}
                      </div>
                    </div>

                    <RatePositionBar
                      rates={comparableRates}
                      median={orlaMedian}
                      arcusTarget={snapshot?.stats?.arcusTarget ?? null}
                      userRate={pricing.nightlyEffective}
                    />

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[#78736a] font-mono-num">
                      <span>Base {fmtBRL0(dailyBase)}</span>
                      {pricing.discountPct > 0 && (
                        <span>− {pricing.discountPct.toFixed(0)}% estadia longa</span>
                      )}
                      {pricing.extraGuests > 0 && (
                        <span>
                          + {fmtBRL0(pricing.guestPerNight)}/noite ({pricing.extraGuests} extra
                          {pricing.extraGuests > 1 ? 's' : ''})
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </section>
            </div>

            {/* Coluna lateral: Lista de comparáveis e lotados */}
            <aside className="lg:col-span-4 space-y-4">
              <section className="rounded-[12px] bg-[#fdfcf9] border border-[#1a1917]/10 shadow-[0_1px_2px_rgba(26,25,23,0.04)] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#1a1917]/8 flex items-center justify-between">
                  <h2 className="text-[14px] font-medium text-[#1a1917]">Concorrentes na consulta</h2>
                  <span className="text-[12px] font-mono-num text-[#78736a]">
                    {rowsComparable.length} imóveis
                  </span>
                </div>

                <div className="max-h-[580px] overflow-y-auto sonar-scroll divide-y divide-[#1a1917]/8">
                  {rowsComparable.length === 0 ? (
                    <div className="p-6 text-[13px] text-[#78736a] text-center">
                      Nenhum imóvel compatível com os filtros atuais
                    </div>
                  ) : (
                    rowsComparable.map((r) => {
                      const isSelected = selectedId === r.listing.id;
                      const dotColor = positionDotColor(r, orlaMedian);
                      const stale = r.isExactPrice && daysAgo(r.exactCollectedAt) >= STALE_DAYS;
                      const platformLabel = r.listing.platform === 'airbnb' ? 'Airbnb' : 'Booking';
                      return (
                        <article
                          key={r.listing.id}
                          className={`p-3.5 transition-colors duration-150 ${
                            isSelected ? 'bg-[#0f6b6e]/7' : 'hover:bg-[#f6f4ef]'
                          }`}
                        >
                          <div className="flex gap-3 items-start">
                            <ListingThumbnail listing={r.listing} />
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => focusListing(r)}
                                className="w-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f6b6e] rounded-[4px]"
                                title="Centralizar no mapa"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 min-w-0">
                                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${dotColor}`} />
                                    <span className="text-[13px] font-medium text-[#1a1917] truncate">
                                      {r.listing.name}
                                    </span>
                                  </span>
                                  <span className="text-[12px] text-[#78736a] flex-shrink-0">
                                    {platformLabel}
                                  </span>
                                </div>

                                <div className="flex items-baseline justify-between gap-2 mt-1.5">
                                  <span className="text-[15px] font-medium font-mono-num text-[#1a1917]">
                                    {fmtBRL(r.perNight)}
                                    <span className="text-[12px] font-normal text-[#78736a]">/noite</span>
                                  </span>
                                  <span
                                    className={`text-[12px] font-mono-num inline-flex items-center gap-1 ${
                                      !r.isExactPrice
                                        ? 'text-[#78736a]'
                                        : stale
                                          ? 'text-[#9a5f14]'
                                          : 'text-[#1d7a4f]'
                                    }`}
                                    title={
                                      r.isExactPrice && r.exactCollectedAt
                                        ? `Coletado em ${new Date(r.exactCollectedAt).toLocaleString('pt-BR')}`
                                        : undefined
                                    }
                                  >
                                    <Clock className="w-3 h-3" strokeWidth={1.5} />
                                    {r.isExactPrice
                                      ? `exato · ${daysAgo(r.exactCollectedAt) ?? '?'}d`
                                      : r.est
                                        ? `~${r.est.daysApart}d`
                                        : '—'}
                                  </span>
                                </div>
                              </button>

                              <div className="mt-2 flex items-center justify-between gap-2">
                                <span className="text-[12px] font-mono-num text-[#78736a]">
                                  {r.estTotal != null ? `Total ${fmtBRL0(r.estTotal)}` : ''}
                                </span>
                                <OfferLink listing={r.listing} query={query} />
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>

              {rowsFull.length > 0 && (
                <section className="rounded-[12px] bg-[#fdfcf9] border border-[#1a1917]/10 overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#1a1917]/8 flex items-center justify-between">
                    <h3 className="text-[13px] font-medium text-[#b84038]">
                      Lotados nestas datas
                    </h3>
                    <span className="text-[12px] font-mono-num text-[#78736a]">
                      {rowsFull.length}
                    </span>
                  </div>
                  <div className="max-h-56 overflow-y-auto sonar-scroll divide-y divide-[#1a1917]/6">
                    {rowsFull.map((r) => (
                      <div key={r.listing.id} className="px-4 py-2 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => focusListing(r)}
                          className="min-w-0 flex-1 text-left text-[12px] text-[#59554d] hover:text-[#1a1917] flex items-center justify-between gap-2 transition-colors duration-150"
                        >
                          <span className="truncate">{r.listing.name}</span>
                          <span className="text-[11px] font-mono-num text-[#78736a] flex-shrink-0">
                            {r.exactUnavail ? 'lotado' : 'calendário'}
                          </span>
                        </button>
                        <OfferLink listing={r.listing} query={query} compact />
                      </div>
                    ))}
                  </div>
                  <div className="px-4 py-2.5 bg-[#f6f4ef] border-t border-[#1a1917]/8 text-[12px] text-[#78736a]">
                    Sinal de demanda: entra na leitura do mercado, fora da mediana
                  </div>
                </section>
              )}

              {rowsExcluded.length > 0 && (
                <section className="rounded-[12px] bg-[#fdfcf9] border border-[#1a1917]/10 p-4">
                  <div className="flex items-center justify-between text-[13px] font-medium text-[#59554d]">
                    <span>Fora dos comparáveis</span>
                    <span className="font-mono-num text-[12px] text-[#78736a]">
                      {rowsExcluded.length}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[12px] text-[#78736a] leading-relaxed">
                    Não atendem à consulta ({query.guests} hóspedes
                    {query.pet ? ', aceita pet' : ''}
                    {filters.pool === 'yes'
                      ? ', com piscina'
                      : filters.pool === 'no'
                        ? ', sem piscina'
                        : ''}
                    {filters.kind && filters.kind !== 'all'
                      ? `, ${filters.kind === 'hotel' ? 'hotel' : 'residencial'}`
                      : ''}
                    ).
                  </p>
                </section>
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
