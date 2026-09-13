// Visita de um imóvel para uma consulta: navega, guarda as respostas internas que a própria
// página já carrega (calendário e detalhamento do Airbnb), tira o retrato do DOM e interpreta.
// Usado pelo worker sob demanda e pelo coletor em lote.
import { chromium } from 'playwright';
import { buildUrl, snapshotInPage, parseSnapshot, isBlocked } from './extract.mjs';

const CAPTURED_OPS = ['PdpAvailabilityCalendar', 'StaysPdpSections'];

export async function launchBrowser({ headful = false } = {}) {
  const browser = await chromium.launch({ headless: !headful });
  const major = browser.version().split('.')[0];
  const context = await browser.newContext({
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    viewport: { width: 1366, height: 900 },
    // Mesmo major do Chromium em uso (evita UA incoerente com os headers do navegador).
    userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
  });
  const page = await context.newPage();
  return { page, close: () => browser.close() };
}

// → { blocked, httpStatus, available, price, raw }
export async function collectOne(page, listing, query, { settleMs = [2500, 4000] } = {}) {
  const captured = {};
  const onResponse = async (resp) => {
    const op = CAPTURED_OPS.find((o) => resp.url().includes(`/api/v3/${o}`));
    if (!op) return;
    try {
      captured[op] = await resp.text();
    } catch {
      // corpo indisponível (navegação interrompida): segue sem ele
    }
  };
  page.on('response', onResponse);
  try {
    const resp = await page.goto(buildUrl(listing, query), { waitUntil: 'domcontentloaded', timeout: 40000 });
    const httpStatus = resp?.status() ?? null;
    const selector = listing.platform === 'airbnb' ? '[data-testid="book-it-default"]' : '#hprt-table';
    await page.waitForSelector(selector, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(settleMs[0] + Math.random() * (settleMs[1] - settleMs[0]));
    const snap = await page.evaluate(snapshotInPage);
    if (isBlocked({ httpStatus, captcha: snap.captcha })) {
      return { blocked: true, httpStatus, available: null, price: null, raw: { reason: 'blocked', title: snap.title } };
    }
    let calendar = null;
    try {
      calendar = captured.PdpAvailabilityCalendar ? JSON.parse(captured.PdpAvailabilityCalendar) : null;
    } catch {
      calendar = null;
    }
    const parsed = parseSnapshot({ ...snap, calendar, sectionsText: captured.StaysPdpSections || null }, query);
    return { blocked: false, httpStatus, ...parsed };
  } finally {
    page.off('response', onResponse);
  }
}
