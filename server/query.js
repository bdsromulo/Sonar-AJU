// Validação e forma canônica de uma consulta de preço (datas exatas + hóspedes).
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NIGHTS = 30;
const MAX_GUESTS = 16;

const isRealDate = (s) => {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const nightsBetween = (a, b) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

// Inteiro a partir de número, string numérica ou booleano; ausente → padrão; resto → NaN.
const toCount = (v, fallback) => {
  if (v == null || v === '') return fallback;
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
};

const fail = (error) => ({ ok: false, error });

// `today` no formato AAAA-MM-DD (dia local de quem consulta).
export function normalizeQuery(input, { today }) {
  const q = input || {};
  if (!isRealDate(q.checkin) || !isRealDate(q.checkout)) {
    return fail('Datas devem estar no formato AAAA-MM-DD.');
  }
  const nights = nightsBetween(q.checkin, q.checkout);
  if (nights < 1) return fail('O check-out deve ser depois do check-in.');
  if (nights > MAX_NIGHTS) return fail(`Estadia máxima de ${MAX_NIGHTS} noites.`);
  if (q.checkin < today) return fail('O check-in não pode estar no passado.');

  const adults = toCount(q.adults, NaN);
  if (!(adults >= 1 && adults <= MAX_GUESTS)) {
    return fail(`Adultos deve ser um inteiro entre 1 e ${MAX_GUESTS}.`);
  }
  const extra = { children: toCount(q.children, 0), infants: toCount(q.infants, 0), pets: toCount(q.pets, 0) };
  for (const [name, v] of Object.entries(extra)) {
    if (!(v >= 0 && v <= MAX_GUESTS)) return fail(`${name} deve ser um inteiro entre 0 e ${MAX_GUESTS}.`);
  }
  return { ok: true, query: { checkin: q.checkin, checkout: q.checkout, adults, ...extra } };
}

export const queryKey = (q) =>
  [q.checkin, q.checkout, q.adults, q.children ?? 0, q.infants ?? 0, q.pets ?? 0].join('|');
