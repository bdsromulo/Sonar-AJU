// Entrada da API: abre o banco, importa a semente na 1ª subida e sobe o HTTP.
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { loadConfig } from './config.js';
import { openDb, importObservations, countObservations } from './db.js';
import { createQueue } from './queue.js';
import { createApp } from './app.js';

const { cfg, problems } = loadConfig();
if (problems.length) {
  console.error(`Configuração inválida:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}

const db = openDb(cfg.dbPath);
if (countObservations(db) === 0 && existsSync(cfg.seedPath)) {
  const r = importObservations(db, JSON.parse(readFileSync(cfg.seedPath, 'utf-8')));
  console.log(`semente importada: ${r.inserted} observações (${r.skipped} repetidas)`);
}

const listings = JSON.parse(readFileSync(cfg.listingsPath, 'utf-8'));
const queue = createQueue(db, { dailyLimit: cfg.dailyLimit });
const server = http.createServer(createApp({ db, queue, listings, config: cfg }));

server.listen(cfg.port, cfg.host, () => {
  console.log(
    `sonar-api em http://${cfg.host}:${cfg.port} — ${listings.length} imóveis, ${countObservations(db)} observações`
  );
});

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
