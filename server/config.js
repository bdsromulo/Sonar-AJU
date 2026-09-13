// Configuração da API a partir de variáveis de ambiente (ver deploy/sonar.env.example).
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

export function loadConfig(env = process.env) {
  const cfg = {
    host: env.SONAR_HOST || '127.0.0.1',
    port: Number(env.SONAR_PORT || 8787),
    dbPath: env.SONAR_DB || resolve(ROOT, 'server/sonar.db'),
    listingsPath: env.SONAR_LISTINGS || resolve(ROOT, 'data/listings.json'),
    seedPath: env.SONAR_SEED || resolve(ROOT, 'data/observations.json'),
    apiToken: env.SONAR_API_TOKEN || '',
    workerToken: env.SONAR_WORKER_TOKEN || '',
    corsOrigins: (env.SONAR_CORS_ORIGINS || 'https://bdsromulo.github.io,http://localhost:5173')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    freshHours: Number(env.SONAR_FRESH_HOURS || 168),
    dailyLimit: Number(env.SONAR_DAILY_LIMIT || 400)
  };
  const problems = [];
  if (cfg.apiToken.length < 16) problems.push('SONAR_API_TOKEN ausente ou curto (mínimo 16 caracteres).');
  if (cfg.workerToken.length < 16) problems.push('SONAR_WORKER_TOKEN ausente ou curto (mínimo 16 caracteres).');
  if (cfg.apiToken && cfg.apiToken === cfg.workerToken) problems.push('Os tokens do gestor e do worker devem ser diferentes.');
  return { cfg, problems };
}
