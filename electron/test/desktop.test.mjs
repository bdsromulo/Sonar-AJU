import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { getUpcomingWeekendWindows } from '../windows.mjs';
import {
  DEFAULT_DESKTOP_CONFIG,
  loadDesktopConfig,
  normalizeDesktopConfig,
  saveDesktopConfig
} from '../desktopConfig.mjs';
import { startLocalEngine } from '../engine.mjs';

test('getUpcomingWeekendWindows gera próximas sextas-feiras com 3 noites', () => {
  // 2026-12-10 é quinta-feira → próxima sexta é 2026-12-11
  const wins = getUpcomingWeekendWindows({
    count: 3,
    fromDate: new Date('2026-12-10T15:00:00Z')
  });
  assert.equal(wins.length, 3);
  assert.deepEqual(wins[0], { checkin: '2026-12-11', checkout: '2026-12-14', adults: 4, pets: 0 });
  assert.deepEqual(wins[1], { checkin: '2026-12-18', checkout: '2026-12-21', adults: 4, pets: 0 });
  assert.deepEqual(wins[2], { checkin: '2026-12-25', checkout: '2026-12-28', adults: 4, pets: 0 });
});

test('getUpcomingWeekendWindows numa sexta pula para a sexta da semana seguinte', () => {
  // 2026-12-11 é sexta-feira → amanhã é sábado (12) → próxima sexta é 2026-12-18
  const wins = getUpcomingWeekendWindows({
    count: 2,
    fromDate: new Date('2026-12-11T15:00:00Z')
  });
  assert.equal(wins[0].checkin, '2026-12-18');
  assert.equal(wins[1].checkin, '2026-12-25');
});

test('desktopConfig limita valores extremos e garante pauseMaxSec > pauseMinSec', () => {
  const cfg = normalizeDesktopConfig({
    startupDelaySec: 1,
    intervalHours: 999,
    lookaheadWeekends: 0,
    pauseMinSec: 20,
    pauseMaxSec: 5,
    dailyLimit: 10
  });
  assert.equal(cfg.startupDelaySec, 15);
  assert.equal(cfg.intervalHours, 72);
  assert.equal(cfg.lookaheadWeekends, 1);
  assert.equal(cfg.pauseMinSec, 20);
  assert.equal(cfg.pauseMaxSec, 21);
  assert.equal(cfg.dailyLimit, 40);
});

test('desktopConfig salva, carrega e recupera de JSON corrompido', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonar-cfg-'));
  const file = join(dir, 'desktop-config.json');
  try {
    assert.deepEqual(loadDesktopConfig(file), DEFAULT_DESKTOP_CONFIG);
    saveDesktopConfig(file, { autoStart: false, dailyLimit: 150, lookaheadWeekends: 6 });
    const loaded = loadDesktopConfig(file);
    assert.equal(loaded.autoStart, false);
    assert.equal(loaded.dailyLimit, 150);
    assert.equal(loaded.lookaheadWeekends, 6);

    writeFileSync(file, '{json-quebrado', 'utf-8');
    assert.deepEqual(loadDesktopConfig(file), DEFAULT_DESKTOP_CONFIG);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('startLocalEngine inicializa SQLite, importa semente e responde com CORS para file://', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonar-engine-'));
  const engine = await startLocalEngine({
    dbPath: join(dir, 'sonar.db'),
    listingsPath: resolve('data/listings.json'),
    seedPath: resolve('data/observations.json'),
    dailyLimit: 120
  });
  try {
    assert.ok(engine.apiUrl.startsWith('http://127.0.0.1:'));
    assert.ok(engine.countObservations() > 0);

    const health = await fetch(`${engine.apiUrl}/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.today.limit, 120);

    // Simula origem file:// do Electron (Origin: null)
    const listingsRes = await fetch(`${engine.apiUrl}/api/listings`, {
      headers: {
        authorization: `Bearer ${engine.apiToken}`,
        origin: 'null'
      }
    });
    assert.equal(listingsRes.status, 200);
    assert.equal(listingsRes.headers.get('access-control-allow-origin'), 'null');
    const listings = await listingsRes.json();
    assert.ok(Array.isArray(listings) && listings.length > 0);
  } finally {
    await engine.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
