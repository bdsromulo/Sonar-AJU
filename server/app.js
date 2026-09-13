// Rotas HTTP da API do Sonar (node:http puro, sem framework).
import { timingSafeEqual } from 'node:crypto';
import { normalizeQuery } from './query.js';
import { insertObservation, listObservations, findFreshObservation } from './db.js';
import { QuotaError } from './queue.js';

const MAX_BODY = 256 * 1024;
const PRICE_FIELDS = ['total', 'nightly', 'cleaning', 'service', 'taxes'];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const brToday = (d) => new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 10);

function tokenMatches(given, expected) {
  const a = Buffer.from(given || '');
  const b = Buffer.from(expected || '');
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Corpo da requisição grande demais.');
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf-8'));
  } catch {
    throw new HttpError(400, 'JSON inválido.');
  }
}

function send(res, status, body, headers = {}) {
  if (body === undefined) {
    res.writeHead(status, headers);
    res.end();
    return;
  }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

// Valida o resultado enviado pelo worker; devolve mensagem de erro ou null.
function resultProblem({ available, price, raw } = {}) {
  if (!(available === true || available === false || available === null)) {
    return 'available deve ser true, false ou null.';
  }
  if (price != null) {
    if (typeof price !== 'object' || Array.isArray(price)) return 'price deve ser objeto ou null.';
    for (const k of PRICE_FIELDS) {
      if (price[k] != null && !Number.isFinite(price[k])) return `price.${k} deve ser número ou null.`;
    }
  }
  if (raw != null && (typeof raw !== 'object' || Array.isArray(raw))) return 'raw deve ser objeto.';
  return null;
}

export function createApp({ db, queue, listings, config, now = () => new Date() }) {
  const byId = new Map(listings.map((l) => [l.id, l]));
  const trackable = listings.filter((l) => l.active && l.role !== 'candidate');
  const allowedOrigins = new Set(config.corsOrigins || []);

  async function quotes({ req }) {
    const body = await readJson(req);
    const parsed = normalizeQuery(body, { today: brToday(now()) });
    if (!parsed.ok) throw new HttpError(400, parsed.error);
    const { query } = parsed;
    const targets = Array.isArray(body.listingIds)
      ? trackable.filter((l) => body.listingIds.includes(l.id))
      : trackable;
    const since = new Date(now().getTime() - config.freshHours * 3600e3).toISOString();
    const fresh = [];
    const missing = [];
    for (const l of targets) {
      const obs = findFreshObservation(db, l.id, query, since);
      if (obs) fresh.push(obs);
      else missing.push(l.id);
    }
    let job = { jobId: null, queued: 0, reused: 0 };
    if (missing.length) {
      try {
        job = queue.createJob(query, missing);
      } catch (err) {
        if (err instanceof QuotaError) throw new HttpError(429, err.message);
        throw err;
      }
    }
    return [200, { query, ...job, fresh, total: targets.length }];
  }

  function jobStatus({ params: [jobId] }) {
    const status = queue.jobStatus(jobId);
    if (!status) throw new HttpError(404, 'Job não encontrado.');
    const { observationIds, ...rest } = status;
    return [200, { ...rest, observations: listObservations(db, { ids: observationIds }) }];
  }

  async function claim({ req }) {
    const body = await readJson(req);
    const workerId = String(body.workerId || 'worker').slice(0, 40);
    for (;;) {
      const task = queue.claim(workerId);
      if (!task) return [204];
      const listing = byId.get(task.listingId);
      if (listing) return [200, { task: { id: task.id, attempts: task.attempts, query: task.query, listing } }];
      queue.fail(task.id, 'imóvel fora do registro', { retry: false });
    }
  }

  async function result({ req, params: [id] }) {
    const task = queue.get(Number(id));
    if (!task) throw new HttpError(404, 'Tarefa não encontrada.');
    if (task.status === 'done' || task.status === 'failed') throw new HttpError(409, 'Tarefa já encerrada.');
    const body = await readJson(req);
    const problem = resultProblem(body);
    if (problem) throw new HttpError(400, problem);
    const observation = insertObservation(db, {
      listingId: task.listingId,
      query: task.query,
      available: body.available,
      price: body.price ?? null,
      source: 'worker-playwright',
      collectedAt: now().toISOString(),
      raw: { ...(body.raw || {}), workerId: task.workerId }
    });
    queue.complete(task.id, observation.id);
    return [200, { observation }];
  }

  async function fail({ req, params: [id] }) {
    const body = await readJson(req);
    const ok = queue.fail(Number(id), String(body.reason || 'erro'), { retry: body.retry !== false });
    if (!ok) throw new HttpError(409, 'Tarefa não está em execução.');
    return [200, { ok: true }];
  }

  function health() {
    const s = queue.stats();
    return [200, { ok: true, queue: { pending: s.pending, running: s.running }, today: { used: s.usedToday, limit: s.dailyLimit } }];
  }

  const param = (url, k) => url.searchParams.get(k) || undefined;

  // [método, caminho, papel exigido (null = público), handler]
  const routes = [
    ['GET', /^\/health$/, null, health],
    ['GET', /^\/api\/listings$/, 'api', () => [200, listings]],
    ['GET', /^\/api\/observations$/, 'api', ({ url }) => [
      200,
      listObservations(db, { checkin: param(url, 'checkin'), checkout: param(url, 'checkout'), listingId: param(url, 'listingId') })
    ]],
    ['GET', /^\/api\/export\/observations$/, 'api', () => [200, listObservations(db, {})]],
    ['POST', /^\/api\/quotes$/, 'api', quotes],
    ['GET', /^\/api\/jobs\/([\w-]+)$/, 'api', jobStatus],
    ['POST', /^\/worker\/claim$/, 'worker', claim],
    ['POST', /^\/worker\/tasks\/(\d+)\/result$/, 'worker', result],
    ['POST', /^\/worker\/tasks\/(\d+)\/fail$/, 'worker', fail]
  ];

  return async function handler(req, res) {
    const origin = req.headers.origin;
    const corsOk = origin && allowedOrigins.has(origin);
    const corsHeaders = corsOk ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {};
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'OPTIONS') {
        send(res, 204, undefined, corsOk
          ? {
              ...corsHeaders,
              'access-control-allow-methods': 'GET, POST, OPTIONS',
              'access-control-allow-headers': 'authorization, content-type',
              'access-control-max-age': '600'
            }
          : {});
        return;
      }
      const route = routes.find(([method, re]) => method === req.method && re.test(url.pathname));
      if (!route) {
        const pathExists = routes.some(([, re]) => re.test(url.pathname));
        throw new HttpError(pathExists ? 405 : 404, pathExists ? 'Método não permitido.' : 'Rota não encontrada.');
      }
      const [, re, role, fn] = route;
      if (role) {
        const given = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (!tokenMatches(given, role === 'api' ? config.apiToken : config.workerToken)) {
          throw new HttpError(401, 'Token inválido ou ausente.');
        }
      }
      const [status, body] = await fn({ req, url, params: url.pathname.match(re).slice(1) });
      send(res, status, body, corsHeaders);
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error(err);
      send(res, status, { error: status === 500 ? 'Erro interno.' : err.message }, corsHeaders);
    }
  };
}
