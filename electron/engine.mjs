// Motor local embutido do aplicativo desktop: abre o SQLite em userData, importa a
// semente na primeira execução e sobe a API HTTP exclusivamente em 127.0.0.1 com
// tokens efêmeros por sessão.
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { openDb, importObservations, countObservations, listObservations } from '../server/db.js';
import { createQueue } from '../server/queue.js';
import { createApp } from '../server/app.js';

export async function startLocalEngine({
  dbPath,
  listingsPath,
  seedPath,
  dailyLimit = 200,
  freshHours = 168,
  port = 0
}) {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = openDb(dbPath);

  if (countObservations(db) === 0 && seedPath && existsSync(seedPath)) {
    const seed = JSON.parse(readFileSync(seedPath, 'utf-8'));
    importObservations(db, seed);
  }

  const listings = JSON.parse(readFileSync(listingsPath, 'utf-8'));
  const apiToken = randomBytes(24).toString('hex');
  const workerToken = randomBytes(24).toString('hex');

  const config = {
    host: '127.0.0.1',
    port,
    apiToken,
    workerToken,
    freshHours,
    dailyLimit,
    corsOrigins: [
      'null', // Electron carregando bundle via file://
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:5199',
      'http://127.0.0.1:5199'
    ]
  };

  let currentDailyLimit = dailyLimit;
  const queue = createQueue(db, { dailyLimit: currentDailyLimit });
  const appHandler = createApp({ db, queue, listings, config });
  const server = http.createServer(appHandler);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });

  const addr = server.address();
  const apiUrl = `http://127.0.0.1:${addr.port}`;

  return {
    apiUrl,
    apiToken,
    workerToken,
    listings,
    getStats: () => queue.stats(),
    exportAllObservations: () => listObservations(db, {}),
    countObservations: () => countObservations(db),
    close: async () => {
      await new Promise((resolve) => server.close(() => resolve()));
      try {
        db.close();
      } catch {
        // já fechado
      }
    }
  };
}
