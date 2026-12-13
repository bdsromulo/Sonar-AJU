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
  const platformName = listing.platform === 'airbnb' ? 'Airbnb' : 'Booking';
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => event.stopPropagation()}
      className={
        compact
          ? 'inline-flex items-center gap-1 text-[12px] font-medium text-[#0f6b6e] hover:text-[#0b5659] transition-colors duration-150'
          : 'inline-flex items-center justify-center gap-1.5 h-7 px-2.5 rounded-[6px] border border-[#1a1917]/12 bg-[#fdfcf9] text-[12px] font-medium text-[#1a1917] hover:bg-[#eeebe3] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f6b6e]'
      }
      title={`Abrir ${platformName} com estas datas e hóspedes`}
    >
      <ExternalLink className="w-3.5 h-3.5 text-[#59554d]" strokeWidth={1.5} />
      <span>{compact ? 'Oferta' : 'Ver oferta'}</span>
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
    <div className="relative h-16 w-20 flex-shrink-0 overflow-hidden rounded-[6px] bg-[#eeebe3] border border-[#1a1917]/8">
      <img
        src={src}
        alt={`Foto de ${listing.name}`}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
      <span className="sr-only">
        <ImageOff />
        A imagem pode deixar de estar disponível na plataforma
      </span>
    </div>
  );
}
