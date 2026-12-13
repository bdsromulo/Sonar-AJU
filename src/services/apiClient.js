// Chamadas do front à API de cotação: usa automaticamente o motor local quando rodando
// no aplicativo desktop, ou a URL/token salvos na Configuração quando rodando no navegador.
import { getSettings } from './dataService';

let runtimeOverride = null; // { apiUrl, apiToken, isLocalDesktop: true }

export function setRuntimeApiConfig(cfg) {
  runtimeOverride = cfg && cfg.apiUrl && cfg.apiToken ? cfg : null;
}

export function getEffectiveApiConfig(settings) {
  if (settings && (settings.apiUrl || settings.apiToken)) {
    return {
      apiUrl: settings.apiUrl || '',
      apiToken: settings.apiToken || '',
      isLocalDesktop: false
    };
  }
  if (runtimeOverride) return runtimeOverride;
  const saved = getSettings();
  return {
    apiUrl: saved.apiUrl || '',
    apiToken: saved.apiToken || '',
    isLocalDesktop: false
  };
}

export const isApiConfigured = (settings) => {
  const eff = getEffectiveApiConfig(settings);
  return Boolean(eff.apiUrl && eff.apiToken);
};

async function call(path, { method = 'GET', body, settings, auth = true } = {}) {
  const eff = getEffectiveApiConfig(settings);
  const base = String(eff.apiUrl || '').replace(/\/+$/, '');
  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(auth ? { authorization: `Bearer ${eff.apiToken}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new Error(
      eff.isLocalDesktop
        ? 'O motor local de coleta ainda está iniciando'
        : 'Não foi possível falar com a API (sem conexão ou endereço inválido)'
    );
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `A API respondeu ${res.status}`);
  return data;
}

export const fetchHealth = (settings) => call('/health', { settings, auth: false });
export const fetchListings = (settings) => call('/api/listings', { settings });
export const fetchObservations = (settings) => call('/api/observations', { settings });

// { checkin, checkout, adults, pets } → { jobId, fresh, queued, reused, total }
export const requestQuotes = (query) => call('/api/quotes', { method: 'POST', body: query });
export const getJob = (jobId) => call(`/api/jobs/${encodeURIComponent(jobId)}`);
