#!/usr/bin/env node
/* =========================================================================
 * Sonar Caju — Coletor em lote (Playwright)
 * -------------------------------------------------------------------------
 * NUNCA em GitHub Actions. Roda no PC ou na VPS com um Chromium real (que hidrata o SPA
 * do Airbnb, diferente de fetch), varre favoritos + benchmark para janelas de datas
 * quinzenais, e faz APPEND em data/observations.json. Ritmo humano; suporta rodar em partes.
 *
 * Uso:
 *   node scripts/coletor/coletar.mjs --dry-run          # só mostra o plano
 *   node scripts/coletor/coletar.mjs --no-save          # coleta e mostra, sem gravar (teste de fumaça)
 *   node scripts/coletor/coletar.mjs --platform booking # só Booking
 *   node scripts/coletor/coletar.mjs --windows 0-3      # só as 4 primeiras janelas
 *   node scripts/coletor/coletar.mjs --range 2026-12-28:2027-01-02  # intervalo avulso exato
 *   node scripts/coletor/coletar.mjs --limit 3          # só os 3 primeiros imóveis
 *   node scripts/coletor/coletar.mjs --headful          # com janela visível
 * ========================================================================= */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { generateWindows } from './extract.mjs';
import { launchBrowser, collectOne } from './collect.mjs';

const __dir = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dir, '../..');
const LISTINGS = resolve(ROOT, 'data/listings.json');
const OBS = resolve(ROOT, 'data/observations.json');

// ---- args ----
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const val = (f, d) => { const i = args.indexOf(f); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const DRY = has('--dry-run');
const NO_SAVE = has('--no-save');
const HEADFUL = has('--headful');
const PLATFORM = val('--platform', null); // 'airbnb' | 'booking'
const LIMIT = val('--limit', null) ? +val('--limit') : null;
const WINDOWS_ARG = val('--windows', null); // "0-3" ou "2"
const RANGE = val('--range', null);         // "2026-12-28:2027-01-02"
const ADULTS = val('--adults', null) ? +val('--adults') : 4;
const MAX_BLOCKED_STREAK = 3;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (a, b) => a + Math.random() * (b - a);

function selectWindows() {
  if (RANGE) {
    const [checkin, checkout] = RANGE.split(':');
    return [{ checkin, checkout, adults: ADULTS, children: 0, infants: 0, pets: 0, rooms: 1 }];
  }
  let w = generateWindows({ months: 6, stepDays: 14, nights: 3, adults: ADULTS });
  if (WINDOWS_ARG) {
    const [a, b = a] = WINDOWS_ARG.split('-').map(Number); // "2" → só a janela 2; "0-3" → 0..3
    w = w.slice(a, b + 1);
  }
  return w;
}

function selectListings() {
  let ls = JSON.parse(readFileSync(LISTINGS, 'utf-8')).filter((l) => l.active && l.role !== 'candidate');
  if (PLATFORM) ls = ls.filter((l) => l.platform === PLATFORM);
  if (LIMIT) ls = ls.slice(0, LIMIT);
  return ls;
}

const sameObs = (a, b) =>
  a.listingId === b.listingId &&
  a.query?.checkin === b.query?.checkin &&
  a.query?.checkout === b.query?.checkout &&
  (a.query?.adults ?? null) === (b.query?.adults ?? null) &&
  String(a.collectedAt).slice(0, 10) === String(b.collectedAt).slice(0, 10);

const describe = (r) =>
  r.available === false ? `indisponível${r.raw?.reason ? ` (${r.raw.reason})` : ''}`
    : r.price?.total != null ? `R$ ${r.price.total}` : `sem preço ⚠ (${r.raw?.reason ?? '?'})`;

async function main() {
  const listings = selectListings();
  const windows = selectWindows();
  const plan = listings.length * windows.length;
  console.log(`\n📡 Sonar Coletor em lote${NO_SAVE ? ' (--no-save: nada será gravado)' : ''}`);
  console.log(`   imóveis: ${listings.length} | janelas: ${windows.length} | consultas: ${plan}`);
  console.log(`   janelas: ${windows.map((w) => w.checkin).join(', ')}`);
  console.log(`   ritmo humano ~12s/consulta → estimado ~${Math.round((plan * 12) / 60)} min\n`);
  if (DRY) { console.log('(--dry-run: nada foi coletado)'); return; }

  const browser = await launchBrowser({ headful: HEADFUL });
  const log = JSON.parse(readFileSync(OBS, 'utf-8'));
  const before = log.length;
  let added = 0, dup = 0, fail = 0, blocked = 0, blockedStreak = 0, i = 0;
  const tally = { priced: 0, unavailable: 0, ambiguous: 0 };

  outer: for (const listing of listings) {
    for (const q of windows) {
      i++;
      process.stdout.write(`[${i}/${plan}] ${listing.id} ${q.checkin}→${q.checkout} ... `);
      try {
        const r = await collectOne(browser.page, listing, q);
        if (r.blocked) {
          blocked++;
          blockedStreak++;
          console.log(`BLOQUEADO (HTTP ${r.httpStatus ?? '?'})`);
          if (blockedStreak >= MAX_BLOCKED_STREAK) {
            console.log(`\n⛔ ${blockedStreak} bloqueios seguidos — interrompendo para proteger o IP.`);
            break outer;
          }
        } else {
          blockedStreak = 0;
          tally[r.price?.total != null ? 'priced' : r.available === false ? 'unavailable' : 'ambiguous']++;
          const obs = {
            id: `obs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            listingId: listing.id,
            query: q,
            available: r.available,
            price: r.price,
            source: 'local-playwright',
            collectedAt: new Date().toISOString(),
            raw: r.raw
          };
          if (log.some((e) => sameObs(e, obs))) { dup++; console.log(`dup (${describe(r)})`); }
          else { log.push(obs); added++; console.log(describe(r)); }
        }
      } catch (err) {
        fail++;
        console.log(`ERRO ${String(err).slice(0, 60)}`);
      }
      // salva incremental (resiliente a interrupção)
      if (!NO_SAVE && added && i % 10 === 0) writeFileSync(OBS, JSON.stringify(log, null, 2) + '\n');
      await sleep(jitter(4000, 8000)); // ritmo humano entre consultas
    }
    await sleep(jitter(3000, 6000)); // pausa extra ao trocar de imóvel
  }

  await browser.close();
  console.log(
    `\nResultado: ${tally.priced} com preço, ${tally.unavailable} indisponíveis, ${tally.ambiguous} ambíguas, ` +
      `${blocked} bloqueadas, ${fail} erros.`
  );
  if (NO_SAVE) { console.log('(--no-save: data/observations.json não foi alterado)'); return; }
  writeFileSync(OBS, JSON.stringify(log, null, 2) + '\n');
  console.log(`✅ +${added} observações (${dup} dup). Log: ${before} → ${log.length}.`);
  console.log('   Revise o diff e commite data/observations.json.');
}

main().catch((e) => { console.error(e); process.exit(1); });
