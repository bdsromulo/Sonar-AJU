// Gerenciador de coleta silenciosa em segundo plano do aplicativo desktop.
// Roda um único navegador headless deslogado, respeita ritmo humano, fecha o navegador
// por ociosidade para liberar RAM e agenda atualizações automáticas sem ocupar o PC.
import { hostname } from 'node:os';
import { launchBrowser, collectOne } from '../scripts/coletor/collect.mjs';
import { createApiClient } from '../scripts/coletor/worker-core.mjs';
import { getUpcomingWeekendWindows } from './windows.mjs';

const IDLE_CLOSE_MS = 3 * 60e3;
const POLL_IDLE_MS = 3500;
const BLOCK_THRESHOLD = 3;
const BLOCK_PAUSE_MS = 30 * 60e3;
const MAX_LOGS = 40;

function shortTime(d = new Date()) {
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function describeResult(r) {
  if (r.available === false) {
    return `indisponível${r.raw?.reason ? ` (${r.raw.reason})` : ''}`;
  }
  if (r.price?.total != null) {
    return `R$ ${Number(r.price.total).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `sem preço (${r.raw?.reason ?? '?'})`;
}

export function createCollectorManager({ engine, getConfig, onStatus }) {
  const api = createApiClient({
    baseUrl: engine.apiUrl,
    token: engine.workerToken
  });
  const workerId = `desktop-${hostname()}`.slice(0, 40);

  let browser = null;
  let lastBrowserUse = 0;
  let stopping = false;
  let paused = false;
  let loopPromise = null;
  let startupTimer = null;
  let intervalTimer = null;
  let blockedUntil = 0;
  let blockedStreak = 0;

  const state = {
    status: 'idle', // idle | waiting-startup | collecting | paused | blocked
    paused: false,
    browserEngine: 'Automático (Edge / Chrome headless)',
    queue: { pending: 0, running: 0 },
    today: { used: 0, limit: getConfig().dailyLimit },
    currentListing: null,
    lastRunAt: null,
    nextRunAt: null,
    lastObservationAt: null,
    logs: []
  };

  function emit() {
    const s = engine.getStats();
    state.queue = { pending: s.pending, running: s.running };
    state.today = { used: s.usedToday, limit: s.dailyLimit };
    state.paused = paused;
    if (typeof onStatus === 'function') {
      onStatus({
        ...state,
        queue: { ...state.queue },
        today: { ...state.today },
        logs: [...state.logs]
      });
    }
  }

  function addLog(message) {
    state.logs = [{ time: shortTime(), message }, ...state.logs].slice(0, MAX_LOGS);
    emit();
  }

  async function closeBrowser(reason) {
    if (!browser) return;
    const b = browser;
    browser = null;
    await b.close().catch(() => {});
    if (reason) addLog(reason);
  }

  async function sleepInterruptible(ms) {
    const step = 400;
    let left = ms;
    while (left > 0 && !stopping) {
      await new Promise((r) => setTimeout(r, Math.min(step, left)));
      left -= step;
    }
  }

  async function enqueueUpcomingWindows(reason = 'automático') {
    const cfg = getConfig();
    const windows = getUpcomingWeekendWindows({ count: cfg.lookaheadWeekends });
    let totalQueued = 0;
    let totalFresh = 0;
    let quotaHit = false;

    for (const w of windows) {
      try {
        const res = await fetch(`${engine.apiUrl}/api/quotes`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${engine.apiToken}`,
            'content-type': 'application/json'
          },
          body: JSON.stringify(w)
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 429) {
          quotaHit = true;
          addLog(`Teto diário atingido ao agendar ${w.checkin}→${w.checkout}`);
          break;
        }
        if (res.ok) {
          totalQueued += data.queued || 0;
          totalFresh += (data.fresh || []).length;
        }
      } catch (err) {
        addLog(`Erro ao agendar janela ${w.checkin}: ${err.message}`);
      }
    }

    state.lastRunAt = new Date().toISOString();
    if (totalQueued > 0) {
      addLog(`Ciclo ${reason}: ${totalQueued} consultas enfileiradas (${totalFresh} já recentes)`);
    } else if (!quotaHit) {
      addLog(`Ciclo ${reason}: próximos ${windows.length} fins de semana já estão atualizados`);
    }
    emit();
    return { queued: totalQueued, fresh: totalFresh, quotaHit };
  }

  function scheduleTimers({ isStartup = false } = {}) {
    clearTimeout(startupTimer);
    clearInterval(intervalTimer);
    startupTimer = null;
    intervalTimer = null;

    const cfg = getConfig();
    if (!cfg.backgroundEnabled) {
      state.nextRunAt = null;
      if (state.status === 'waiting-startup') state.status = paused ? 'paused' : 'idle';
      emit();
      return;
    }

    const intervalMs = cfg.intervalHours * 3600e3;
    const scheduleNextInterval = () => {
      state.nextRunAt = new Date(Date.now() + intervalMs).toISOString();
      emit();
      intervalTimer = setInterval(() => {
        if (stopping || paused) return;
        state.nextRunAt = new Date(Date.now() + intervalMs).toISOString();
        enqueueUpcomingWindows('periódico').catch(() => {});
      }, intervalMs);
    };

    if (isStartup) {
      const delayMs = cfg.startupDelaySec * 1000;
      state.status = paused ? 'paused' : 'waiting-startup';
      state.nextRunAt = new Date(Date.now() + delayMs).toISOString();
      addLog(`Coleta automática agendada para iniciar em ${cfg.startupDelaySec}s (modo silencioso)`);
      startupTimer = setTimeout(() => {
        if (stopping) return;
        if (state.status === 'waiting-startup') state.status = paused ? 'paused' : 'idle';
        if (!paused && getConfig().backgroundEnabled) {
          enqueueUpcomingWindows('de abertura').catch(() => {});
        }
        scheduleNextInterval();
      }, delayMs);
    } else {
      scheduleNextInterval();
    }
  }

  async function workerLoop() {
    while (!stopping) {
      if (paused) {
        if (state.status !== 'paused') {
          state.status = 'paused';
          state.currentListing = null;
          emit();
        }
        await closeBrowser('Navegador fechado ao pausar coleta');
        await sleepInterruptible(1200);
        continue;
      }

      if (blockedUntil > Date.now()) {
        if (state.status !== 'blocked') {
          state.status = 'blocked';
          state.currentListing = null;
          emit();
        }
        await closeBrowser();
        await sleepInterruptible(2000);
        continue;
      }

      let task = null;
      try {
        task = await api.claim(workerId);
      } catch (err) {
        addLog(`Erro ao consultar fila local: ${err.message}`);
        await sleepInterruptible(POLL_IDLE_MS);
        continue;
      }

      if (!task) {
        if (state.status === 'collecting' || state.status === 'blocked') {
          state.status = 'idle';
          state.currentListing = null;
          emit();
        }
        if (browser && Date.now() - lastBrowserUse > IDLE_CLOSE_MS) {
          await closeBrowser('Navegador headless encerrado por ociosidade (0 MB de RAM)');
        }
        await sleepInterruptible(POLL_IDLE_MS);
        continue;
      }

      const { listing, query } = task;
      state.status = 'collecting';
      state.currentListing = `${listing.name} (${query.checkin.slice(8)}/${query.checkin.slice(5, 7)})`;
      emit();

      try {
        if (!browser) {
          browser = await launchBrowser({ headful: false, preferSystemBrowser: true });
          state.browserEngine = browser.engineLabel;
          addLog(`Motor iniciado: ${browser.engineLabel}`);
        }
        lastBrowserUse = Date.now();
        const r = await collectOne(browser.page, listing, query);

        if (r.blocked) {
          blockedStreak += 1;
          await api.sendFail(task.id, `blocked (HTTP ${r.httpStatus ?? '?'})`, false);
          addLog(`${listing.name}: bloqueio detectado (${blockedStreak}/${BLOCK_THRESHOLD})`);
          if (blockedStreak >= BLOCK_THRESHOLD) {
            blockedUntil = Date.now() + BLOCK_PAUSE_MS;
            blockedStreak = 0;
            state.status = 'blocked';
            addLog('Pausa automática de 30 min para proteção de IP');
            await closeBrowser();
          }
        } else {
          blockedStreak = 0;
          await api.sendResult(task.id, {
            available: r.available,
            price: r.price,
            raw: r.raw
          });
          state.lastObservationAt = new Date().toISOString();
          addLog(`${listing.name} (${query.checkin.slice(8)}/${query.checkin.slice(5, 7)}): ${describeResult(r)}`);
        }
      } catch (err) {
        const msg = String(err?.message || err).slice(0, 180);
        addLog(`${listing.name}: erro — ${msg}`);
        await api.sendFail(task.id, msg, true).catch(() => {});
        await closeBrowser();
      }

      state.currentListing = null;
      emit();

      const cfg = getConfig();
      const minMs = cfg.pauseMinSec * 1000;
      const maxMs = Math.max(minMs + 500, cfg.pauseMaxSec * 1000);
      await sleepInterruptible(minMs + Math.random() * (maxMs - minMs));
    }
  }

  return {
    start() {
      stopping = false;
      scheduleTimers({ isStartup: true });
      loopPromise = workerLoop().catch((err) => {
        addLog(`Worker encerrado com erro: ${err.message}`);
      });
      emit();
    },
    pause() {
      paused = true;
      state.status = 'paused';
      addLog('Coleta em segundo plano pausada');
      emit();
      return this.getStatus();
    },
    resume() {
      paused = false;
      blockedUntil = 0;
      state.status = 'idle';
      addLog('Coleta em segundo plano retomada');
      emit();
      return this.getStatus();
    },
    async triggerBackgroundSweep() {
      if (paused) {
        paused = false;
        state.status = 'idle';
      }
      return enqueueUpcomingWindows('manual');
    },
    applyConfig() {
      scheduleTimers({ isStartup: false });
      emit();
    },
    getStatus() {
      const s = engine.getStats();
      return {
        ...state,
        paused,
        queue: { pending: s.pending, running: s.running },
        today: { used: s.usedToday, limit: s.dailyLimit },
        logs: [...state.logs]
      };
    },
    async stop() {
      stopping = true;
      clearTimeout(startupTimer);
      clearInterval(intervalTimer);
      await closeBrowser();
      if (loopPromise) {
        await Promise.race([loopPromise, new Promise((r) => setTimeout(r, 2500))]);
      }
    }
  };
}
