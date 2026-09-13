// Núcleo do worker: cliente HTTP da API + loop de trabalho. Não conhece o navegador —
// recebe `collect(listing, query)` pronto — para ser testável sem Chromium.

export function createApiClient({ baseUrl, token, fetchImpl = fetch }) {
  const post = async (path, body) => {
    const res = await fetchImpl(new URL(path, baseUrl), {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {})
    });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`API ${res.status}: ${data.error || res.statusText || 'erro'}`);
    return data;
  };
  return {
    claim: async (workerId) => (await post('/worker/claim', { workerId }))?.task ?? null,
    sendResult: (taskId, payload) => post(`/worker/tasks/${taskId}/result`, payload),
    sendFail: (taskId, reason, retry = true) => post(`/worker/tasks/${taskId}/fail`, { reason, retry })
  };
}

const describe = (r) =>
  r.available === false
    ? `indisponível${r.raw?.reason ? ` (${r.raw.reason})` : ''}`
    : r.price?.total != null ? `R$ ${r.price.total}` : `sem preço (${r.raw?.reason ?? '?'})`;

export async function runWorker({
  api,
  collect,
  workerId,
  once = false,
  log = console.log,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  random = Math.random,
  pauseMs = [4000, 8000],        // ritmo humano entre consultas
  idleMs = 15000,                // espera quando a fila está vazia
  blockThreshold = 3,            // bloqueios seguidos até pausar
  blockPauseMs = 30 * 60e3,
  onIdle = async () => {},
  shouldStop = () => false
}) {
  const stats = { done: 0, failed: 0, blocked: 0 };
  let blockedStreak = 0;

  while (!shouldStop()) {
    let task;
    try {
      task = await api.claim(workerId);
    } catch (err) {
      log(`erro ao pedir tarefa: ${err.message}`);
      if (once) break;
      await sleep(idleMs);
      continue;
    }
    if (!task) {
      if (once) break;
      await onIdle();
      await sleep(idleMs);
      continue;
    }

    const { listing, query } = task;
    const label = `#${task.id} ${listing.id} ${query.checkin}→${query.checkout} ${query.adults}ad`;
    try {
      const r = await collect(listing, query);
      if (r.blocked) {
        stats.blocked++;
        blockedStreak++;
        await api.sendFail(task.id, `blocked (HTTP ${r.httpStatus ?? '?'})`, false);
        log(`${label} BLOQUEADO (${blockedStreak} seguido${blockedStreak > 1 ? 's' : ''})`);
        if (blockedStreak >= blockThreshold) {
          log(`pausa de ${Math.round(blockPauseMs / 60e3)} min após ${blockedStreak} bloqueios seguidos`);
          await sleep(blockPauseMs);
          blockedStreak = 0;
        }
      } else {
        blockedStreak = 0;
        await api.sendResult(task.id, { available: r.available, price: r.price, raw: r.raw });
        stats.done++;
        log(`${label} ${describe(r)}`);
      }
    } catch (err) {
      stats.failed++;
      const msg = String(err?.message || err).slice(0, 200);
      log(`${label} ERRO ${msg.slice(0, 80)}`);
      await api.sendFail(task.id, msg, true).catch(() => {});
    }
    if (once) break;
    await sleep(pauseMs[0] + random() * (pauseMs[1] - pauseMs[0]));
  }
  return stats;
}
