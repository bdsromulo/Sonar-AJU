import React, { useEffect } from 'react';
import { MapContainer, TileLayer, CircleMarker, Tooltip, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { fmtBRL } from '../services/marketData';
import { OfferLink } from './ListingActions';

const ATALAIA = [-10.9887, -37.0487];

// Cor do marcador conforme papel e posição frente à mediana da orla.
function markerStyle(row, orlaMedian) {
  if (row.listing.role === 'mine') {
    return { color: '#fdfcf9', fill: '#0f6b6e', r: 10, op: 1, weight: 2.5 };
  }
  if (row.listing.role === 'benchmark') {
    return { color: '#fdfcf9', fill: '#5b4b8a', r: 9, op: 0.96, weight: 2 };
  }
  if (row.exactUnavail || row.avail?.available === false) {
    return { color: '#b84038', fill: '#fdfcf9', r: 6.5, op: 0.95, weight: 2 };
  }
  if (row.perNight == null || !row.comparable) {
    return { color: '#78736a', fill: '#c8c3b8', r: 5.5, op: 0.65, weight: 1.5 };
  }
  if (orlaMedian == null) {
    return { color: '#59554d', fill: '#78736a', r: 7, op: 0.85, weight: 1.5 };
  }
  const diff = (row.perNight - orlaMedian) / orlaMedian;
  if (diff < -0.1) return { color: '#fdfcf9', fill: '#1d7a4f', r: 7.5, op: 0.92, weight: 1.5 };
  if (diff > 0.1) return { color: '#fdfcf9', fill: '#b84038', r: 7.5, op: 0.92, weight: 1.5 };
  return { color: '#fdfcf9', fill: '#b07619', r: 7.5, op: 0.92, weight: 1.5 };
}

function Recenter({ center }) {
  const map = useMap();
  useEffect(() => {
    if (center) map.setView(center, Math.max(map.getZoom(), 15), { animate: true });
  }, [center, map]);
  return null;
}

const LEGEND_ITEMS = [
  { label: 'Sua hospedagem', dot: 'bg-[#0f6b6e] ring-2 ring-[#fdfcf9]' },
  { label: 'Arcus Hotel', dot: 'bg-[#5b4b8a]' },
  { label: 'Abaixo da mediana', dot: 'bg-[#1d7a4f]' },
  { label: 'Na mediana', dot: 'bg-[#b07619]' },
  { label: 'Acima da mediana', dot: 'bg-[#b84038]' },
  { label: 'Lotado', dot: 'bg-[#fdfcf9] border-2 border-[#b84038]' }
];

export default function MarketMap({ snapshot, focusCenter }) {
  const rows = snapshot?.rows ?? [];
  const orlaMedian = snapshot?.stats?.orlaMedian ?? null;

  return (
    <section className="rounded-[12px] overflow-hidden border border-[#1a1917]/10 bg-[#fdfcf9] shadow-[0_1px_2px_rgba(26,25,23,0.04)]">
      <div className="h-[460px] w-full relative">
        <MapContainer
          center={ATALAIA}
          zoom={14}
          scrollWheelZoom={true}
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution="&copy; OpenStreetMap"
            className="sonar-map-tiles"
            maxZoom={19}
          />
          <Recenter center={focusCenter} />
          {rows.map((row) => {
            const { lat, lng } = row.listing.location;
            if (lat == null || lng == null) return null;
            const s = markerStyle(row, orlaMedian);
            const est = row.est;
            return (
              <CircleMarker
                key={row.listing.id}
                center={[lat, lng]}
                radius={s.r}
                pathOptions={{
                  color: s.color,
                  fillColor: s.fill,
                  fillOpacity: s.op,
                  weight: s.weight
                }}
              >
                <Tooltip direction="top" offset={[0, -6]} opacity={1} className="sonar-tooltip">
                  <div className="text-[12px] leading-[1.45] text-[#1a1917] max-w-[240px]">
                    <div className="font-medium text-[#1a1917] truncate">
                      {row.listing.name.slice(0, 46)}
                    </div>
                    <div className="mt-1">
                      {row.perNight != null ? (
                        <div className="font-mono-num">
                          <span className="font-medium text-[#1a1917]">{fmtBRL(row.perNight)}</span>
                          <span className="text-[#78736a]">/noite</span>
                          {row.estTotal != null && (
                            <span className="text-[#59554d]"> · total {fmtBRL(row.estTotal)}</span>
                          )}
                        </div>
                      ) : row.exactUnavail || row.avail?.available === false ? (
                        <div className="text-[#b84038] font-medium">Sem disponibilidade nas datas</div>
                      ) : (
                        <div className="text-[#78736a]">Sem observação de preço</div>
                      )}
                    </div>

                    {row.perNight != null && !row.comparable && (
                      <div className="mt-1 text-[#9a5f14]">
                        {row.exactUnavail
                          ? 'Indisponível nas datas'
                          : row.fitsAvail === false
                            ? row.avail?.available === false
                              ? 'Indisponível nas datas'
                              : `Estadia mín. de ${row.avail?.minNights} noites`
                            : row.fitsGuests === false
                              ? `Capacidade para ${row.cap ?? '?'} hóspedes`
                              : row.fitsPet === false
                                ? 'Não aceita pet'
                                : row.fitsPool === false
                                  ? row.cls?.pool === true
                                    ? 'Tem piscina'
                                    : 'Sem piscina'
                                  : row.fitsKind === false
                                    ? row.cls?.kind === 'hotel'
                                      ? 'Hotel'
                                      : 'Residencial'
                                    : 'Fora do filtro'}
                      </div>
                    )}

                    {row.perNight != null && (
                      <div className="mt-1 text-[11px] text-[#78736a]">
                        {row.isExactPrice
                          ? 'Preço exato destas datas'
                          : est
                            ? est.daysApart === 0
                              ? 'Coleta desta data'
                              : `Estimado (referência a ${est.daysApart}d)`
                            : ''}
                      </div>
                    )}

                    <div className="mt-1.5">
                      <OfferLink listing={row.listing} query={snapshot.query} compact />
                    </div>
                  </div>
                </Tooltip>
              </CircleMarker>
            );
          })}
        </MapContainer>
      </div>

      <div className="px-4 py-2.5 border-t border-[#1a1917]/8 bg-[#fdfcf9] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {LEGEND_ITEMS.map((item) => (
            <span key={item.label} className="inline-flex items-center gap-1.5 text-[12px] text-[#59554d]">
              <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${item.dot}`} />
              <span>{item.label}</span>
            </span>
          ))}
        </div>
        <span className="text-[12px] font-mono-num text-[#78736a]">
          Orla de Atalaia · {rows.length} imóveis
        </span>
      </div>
    </section>
  );
}
