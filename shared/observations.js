// Uma observação só é exata quando representa toda a consulta, não apenas as datas.
export const observationMatchesQuery = (observation, listingId, query) => {
  const q = observation?.query;
  if (observation?.listingId !== listingId || !q) return false;
  return q.checkin === query.checkin &&
    q.checkout === query.checkout &&
    Number(q.adults) === Number(query.adults ?? query.guests) &&
    Number(q.children ?? 0) === Number(query.children ?? 0) &&
    Number(q.infants ?? 0) === Number(query.infants ?? 0) &&
    Number(q.pets ?? 0) === Number(query.pets ?? (query.pet ? 1 : 0));
};

export function findExactObservation(observations, listingId, query) {
  const decisive = (o) => (o.available === false || o.price?.total != null ? 1 : 0);
  const ts = (o) => Date.parse(o.collectedAt) || 0;
  return observations
    .filter((o) => observationMatchesQuery(o, listingId, query))
    .sort((a, b) => decisive(b) - decisive(a) || ts(b) - ts(a))[0] ?? null;
}
