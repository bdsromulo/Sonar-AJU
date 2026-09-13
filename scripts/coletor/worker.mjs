#!/usr/bin/env node
/* =========================================================================
 * Sonar Caju — Worker de coleta sob demanda
 * -------------------------------------------------------------------------
 * Pede tarefas à API (imóvel × consulta exata), coleta com Chromium em ritmo humano e
 * devolve o resultado. Não depende de onde roda: VPS ou máquina com IP residencial.
 * O Chromium abre só quando há tarefa e fecha após 5 min ocioso.
 *
 * Uso:
 *   SONAR_API_URL=https://... SONAR_WORKER_TOKEN=... node scripts/coletor/worker.mjs
 *   ... --once      # processa no máximo 1 tarefa e sai
 *   ... --headful   # com janela do navegador visível
 * ========================================================================= */
import { hostname } from 'node:os';
import { launchBrowser, collectOne } from './collect.mjs';
import { createApiClient, runWorker } from './worker-core.mjs';

const args = process.argv.slice(2);
const ONCE = args.includes('--once');
const HEADFUL = args.includes('--headful');
const baseUrl = process.env.SONAR_API_URL || 'http://127.0.0.1:8787';
const token = process.env.SONAR_WORKER_TOKEN;
const workerId = process.env.SONAR_WORKER_ID || hostname();
const IDLE_CLOSE_MS = 5 * 60e3;

const log = (msg) => console.log(`${new Date().toISOString()} ${msg}`);

if (!token) {
  console.error('Defina SONAR_WORKER_TOKEN (e SONAR_API_URL, se a API não for local).');
  process.exit(1);
}

let browser = null;
let lastUse = 0;

async function closeBrowser() {
  if (!browser) return;
  const b = browser;
  browser = null;
  await b.close().catch(() => {});
}

async function collect(listing, query) {
  if (!browser) browser = await launchBrowser({ headful: HEADFUL });
  lastUse = Date.now();
  try {
    return await collectOne(browser.page, listing, query);
  } catch (err) {
    await closeBrowser(); // recomeça com navegador limpo na próxima tarefa
    throw err;
  }
}

async function onIdle() {
  if (browser && Date.now() - lastUse > IDLE_CLOSE_MS) {
    await closeBrowser();
    log('navegador fechado por ociosidade');
  }
}

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    stopping = true;
    log('encerrando após a tarefa atual…');
  });
}

log(`worker ${workerId} → ${baseUrl}${ONCE ? ' (--once)' : ''}`);
const stats = await runWorker({
  api: createApiClient({ baseUrl, token }),
  collect,
  workerId,
  once: ONCE,
  log,
  onIdle,
  shouldStop: () => stopping
});
await closeBrowser();
log(`fim: ${stats.done} coletadas, ${stats.failed} com erro, ${stats.blocked} bloqueadas`);
