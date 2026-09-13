// Chamadas do front à API de cotação (VPS). URL e token vêm da Configuração (LocalStorage).
import { getSettings } from './dataService';

export const isApiConfigured = (settings = getSettings()) => Boolean(settings.apiUrl && settings.apiToken);

async function call(path, { method = 'GET', body, settings = getSettings(), auth = true } = {}) {
  const base = String(settings.apiUrl || '').replace(/\/+$/, '');
  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(auth ? { authorization: `Bearer ${settings.apiToken}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new Error('não consegui falar com a API (sem conexão ou endereço errado)');
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `a API respondeu ${res.status}`);
  return data;
}

export const fetchHealth = (settings) => call('/health', { settings, auth: false });
export const fetchListings = (settings) => call('/api/listings', { settings });
export const fetchObservations = (settings) => call('/api/observations', { settings });

// { checkin, checkout, adults, pets } → { jobId, fresh, queued, reused, total }
export const requestQuotes = (query) => call('/api/quotes', { method: 'POST', body: query });
export const getJob = (jobId) => call(`/api/jobs/${encodeURIComponent(jobId)}`);
