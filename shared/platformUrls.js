const ALLOWED_HOSTS = {
  airbnb: new Set(['airbnb.com.br', 'www.airbnb.com.br', 'airbnb.com', 'www.airbnb.com']),
  booking: new Set(['booking.com', 'www.booking.com'])
};

const count = (value, fallback = 0) => {
  if (value == null || value === '') return fallback;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
};

function cleanListingUrl(listing) {
  if (!listing || !ALLOWED_HOSTS[listing.platform]) {
    throw new Error('Anúncio sem plataforma ou URL compatível.');
  }
  let source = listing.url;
  if (!source && listing.platform === 'airbnb' && /^\d+$/.test(String(listing.platformId || ''))) {
    source = `https://www.airbnb.com.br/rooms/${listing.platformId}`;
  }
  if (!source && listing.platform === 'booking' && /^[a-z0-9-]+$/i.test(String(listing.platformId || ''))) {
    source = `https://www.booking.com/hotel/br/${listing.platformId}.pt-br.html`;
  }
  if (!source) throw new Error('Anúncio sem plataforma ou URL compatível.');
  const url = new URL(source);
  if (url.protocol !== 'https:' || !ALLOWED_HOSTS[listing.platform].has(url.hostname.toLowerCase())) {
    throw new Error('O endereço do anúncio não pertence à plataforma informada.');
  }
  url.search = '';
  url.hash = '';
  return url;
}

// URL pública do anúncio com a mesma consulta usada pelo simulador/coletor.
// Aceita tanto { guests, pet } (front) quanto { adults, pets } (API/worker).
export function buildUrl(listing, query) {
  const q = query || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(q.checkin || '') || !/^\d{4}-\d{2}-\d{2}$/.test(q.checkout || '')) {
    throw new Error('Check-in e check-out são necessários para abrir a oferta.');
  }
  const adults = count(q.adults ?? q.guests, 2);
  const children = count(q.children, 0);
  const infants = count(q.infants, 0);
  const pets = count(q.pets ?? q.pet, 0);
  const url = cleanListingUrl(listing);

  if (listing.platform === 'airbnb') {
    url.searchParams.set('check_in', q.checkin);
    url.searchParams.set('check_out', q.checkout);
    url.searchParams.set('adults', String(adults));
    url.searchParams.set('children', String(children));
    url.searchParams.set('infants', String(infants));
    url.searchParams.set('pets', String(pets));
    url.searchParams.set('currency', 'BRL');
    return url.toString();
  }

  url.searchParams.set('checkin', q.checkin);
  url.searchParams.set('checkout', q.checkout);
  url.searchParams.set('group_adults', String(adults));
  url.searchParams.set('group_children', String(children));
  url.searchParams.set('no_rooms', String(Math.max(1, count(q.rooms, 1))));
  url.searchParams.set('selected_currency', 'BRL');
  return url.toString();
}

export const buildReservationUrl = buildUrl;
