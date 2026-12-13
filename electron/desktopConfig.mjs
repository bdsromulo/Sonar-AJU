// Preferências persistidas do aplicativo desktop (userData/desktop-config.json).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const DEFAULT_DESKTOP_CONFIG = {
  autoStart: true,
  backgroundEnabled: true,
  closeToTray: true,
  startupDelaySec: 90,
  intervalHours: 12,
  lookaheadWeekends: 4,
  pauseMinSec: 6,
  pauseMaxSec: 12,
  dailyLimit: 200
};

function clampInt(val, min, max, fallback) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function normalizeDesktopConfig(input = {}) {
  const pauseMinSec = clampInt(input.pauseMinSec, 4, 30, DEFAULT_DESKTOP_CONFIG.pauseMinSec);
  const pauseMaxSec = Math.max(
    pauseMinSec + 1,
    clampInt(input.pauseMaxSec, 5, 60, DEFAULT_DESKTOP_CONFIG.pauseMaxSec)
  );
  return {
    autoStart: typeof input.autoStart === 'boolean' ? input.autoStart : DEFAULT_DESKTOP_CONFIG.autoStart,
    backgroundEnabled:
      typeof input.backgroundEnabled === 'boolean'
        ? input.backgroundEnabled
        : DEFAULT_DESKTOP_CONFIG.backgroundEnabled,
    closeToTray:
      typeof input.closeToTray === 'boolean' ? input.closeToTray : DEFAULT_DESKTOP_CONFIG.closeToTray,
    startupDelaySec: clampInt(input.startupDelaySec, 15, 600, DEFAULT_DESKTOP_CONFIG.startupDelaySec),
    intervalHours: clampInt(input.intervalHours, 2, 72, DEFAULT_DESKTOP_CONFIG.intervalHours),
    lookaheadWeekends: clampInt(input.lookaheadWeekends, 1, 8, DEFAULT_DESKTOP_CONFIG.lookaheadWeekends),
    pauseMinSec,
    pauseMaxSec,
    dailyLimit: clampInt(input.dailyLimit, 40, 400, DEFAULT_DESKTOP_CONFIG.dailyLimit)
  };
}

export function loadDesktopConfig(filePath) {
  try {
    if (existsSync(filePath)) {
      const raw = JSON.parse(readFileSync(filePath, 'utf-8'));
      return normalizeDesktopConfig(raw);
    }
  } catch {
    // Arquivo corrompido: volta aos padrões seguros.
  }
  return { ...DEFAULT_DESKTOP_CONFIG };
}

export function saveDesktopConfig(filePath, patch) {
  const normalized = normalizeDesktopConfig(patch);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(normalized, null, 2), 'utf-8');
  return normalized;
}
