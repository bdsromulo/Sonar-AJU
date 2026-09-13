import React, { useState } from 'react';
import { ExternalLink, ImageOff } from 'lucide-react';
import { buildReservationUrl } from '../../shared/platformUrls.js';

function reservationUrlFor(listing, query) {
  try {
    return buildReservationUrl(listing, query);
  } catch {
    return null;
  }
}

export function OfferLink({ listing, query, compact = false }) {
  const href = reservationUrlFor(listing, query);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => event.stopPropagation()}
      className={compact
        ? 'inline-flex items-center gap-1 text-[10px] font-bold text-cyan-400 hover:text-cyan-200'
        : 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-bold text-cyan-300 hover:bg-cyan-500/20'}
      title={`Abrir ${listing.platform === 'airbnb' ? 'Airbnb' : 'Booking'} com estas datas e hóspedes`}
    >
      <ExternalLink className="w-3 h-3" />
      {compact ? 'oferta' : 'Ver oferta'}
    </a>
  );
}

function imageSource(listing) {
  const value = listing.media?.thumbnail || listing.media?.thumbnailUrl;
  if (!value) return null;
  if (/^https:\/\//i.test(value)) return value;
  const clean = String(value).replace(/^\/+/, '');
  return `${import.meta.env.BASE_URL}${clean}`;
}

export function ListingThumbnail({ listing }) {
  const [failed, setFailed] = useState(false);
  const src = imageSource(listing);
  if (!src || failed) return null;
  return (
    <div className="relative h-20 w-24 flex-shrink-0 overflow-hidden rounded-lg bg-slate-900">
      <img
        src={src}
        alt={`Foto de ${listing.name}`}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
      <span className="sr-only"><ImageOff />A imagem pode deixar de estar disponível na plataforma.</span>
    </div>
  );
}
