// Calcula as próximas janelas de fim de semana (sexta → segunda, 3 noites) para
// a coleta automática em segundo plano no aplicativo desktop.

function formatIsoDate(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getUpcomingWeekendWindows({
  count = 4,
  nights = 3,
  adults = 4,
  pets = 0,
  fromDate = new Date()
} = {}) {
  const safeCount = Math.max(1, Math.min(12, Math.floor(Number(count) || 4)));
  const safeNights = Math.max(1, Math.min(14, Math.floor(Number(nights) || 3)));

  // Referência em dia civil de Brasília (UTC-3).
  const brMs = fromDate.getTime() - 3 * 3600e3;
  const brDate = new Date(brMs);
  const base = new Date(Date.UTC(brDate.getUTCFullYear(), brDate.getUTCMonth(), brDate.getUTCDate()));

  // Próxima sexta-feira (5 = sexta em getUTCDay). Se hoje já for sexta, pula para a próxima
  // se passar do meio-dia, ou mantém hoje se ainda for cedo — para simplicidade segura, sempre ≥ amanhã.
  const tomorrow = new Date(base.getTime() + 864e5);
  const dayOfWeek = tomorrow.getUTCDay();
  const daysToFriday = (5 - dayOfWeek + 7) % 7;
  const firstFriday = new Date(tomorrow.getTime() + daysToFriday * 864e5);

  const windows = [];
  for (let i = 0; i < safeCount; i++) {
    const checkinDate = new Date(firstFriday.getTime() + i * 7 * 864e5);
    const checkoutDate = new Date(checkinDate.getTime() + safeNights * 864e5);
    windows.push({
      checkin: formatIsoDate(checkinDate),
      checkout: formatIsoDate(checkoutDate),
      adults,
      pets
    });
  }
  return windows;
}
