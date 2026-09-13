#!/usr/bin/env node
/*
 * Enriquecimento opcional de miniaturas dos anúncios.
 * Visita cada página uma única vez, em ritmo humano, e salva somente a URL pública
 * declarada em og:image/twitter:image. Não baixa nem incorpora a imagem ao repositório.
 * A coleta de preços e sua fila não dependem deste arquivo.
 *
 * Uso:
 *   node scripts/coletor/enriquecer-midias.mjs --dry-run
 *   node scripts/coletor/enriquecer-midias.mjs --limit 5
 *   node scripts/coletor/enriquecer-midias.mjs --platform booking --headful
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright';

const __dir = dirname(fileURLToPath(import.meta.url));
const LISTINGS = resolve(__dir, '../../data/listings.json');
const args = process.argv.slice(2);
const has = (name) => args.includes(name);
const value = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const limit = value('--limit') ? Number(value('--limit')) : null;
const platform = value('--platform');
const role = value('--role');
const dryRun = has('--dry-run');
const headful = has('--headful');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const jitter = (a, b) => a + Math.random() * (b - a);

function targetsFrom(listings) {
  let targets = listings.filter((listing) => listing.active);
  if (platform) targets = targets.filter((listing) => listing.platform === platform);
  if (role) targets = targets.filter((listing) => listing.role === role);
  if (limit) targets = targets.slice(0, limit);
  return targets;
}

async function main() {
  const listings = JSON.parse(readFileSync(LISTINGS, 'utf8'));
  const targets = targetsFrom(listings);
  console.log(`Miniaturas: ${targets.length} anúncio(s)${dryRun ? ' - simulação' : ''}.`);
  if (dryRun || !targets.length) return;

  const browser = await chromium.launch({ headless: !headful });
  const context = await browser.newContext({
    locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', viewport: { width: 1366, height: 900 }
  });
  const page = await context.newPage();
  let blockedStreak = 0;
  let updated = 0;

  try {
    for (let i = 0; i < targets.length; i++) {
      const listing = targets[i];
      process.stdout.write(`[${i + 1}/${targets.length}] ${listing.id} ... `);
      try {
        const response = await page.goto(listing.url, { waitUntil: 'domcontentloaded', timeout: 40000 });
        await page.waitForTimeout(jitter(2500, 4000));
        const result = await page.evaluate(() => ({
          image: document.querySelector('meta[property="og:image"]')?.content ||
            document.querySelector('meta[name="twitter:image"]')?.content || null,
          captcha: /captcha|verify you are human|confirme que voc[eê] [eé] humano|acesso negado/i.test(document.body?.innerText || '')
        }));
        if ([403, 429].includes(response?.status()) || result.captcha) {
          blockedStreak++;
          console.log(`bloqueado (${response?.status() ?? 'captcha'})`);
          if (blockedStreak >= 3) {
            console.log('Três bloqueios seguidos: interrompido para proteger o IP.');
            break;
          }
        } else if (result.image && /^https:\/\//i.test(result.image)) {
          blockedStreak = 0;
          listing.media = {
            ...(listing.media || {}),
            thumbnailUrl: result.image,
            source: listing.platform,
            sourceUrl: listing.url,
            updatedAt: new Date().toISOString()
          };
          updated++;
          console.log('ok');
        } else {
          blockedStreak = 0;
          console.log('sem imagem pública');
        }
      } catch (error) {
        console.log(`erro: ${error.message.slice(0, 90)}`);
      }
      if (i < targets.length - 1) await sleep(jitter(5000, 8000));
    }
  } finally {
    await browser.close();
  }

  writeFileSync(LISTINGS, `${JSON.stringify(listings, null, 2)}\n`);
  console.log(`${updated} anúncio(s) enriquecido(s). Revise o diff antes de publicar.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
