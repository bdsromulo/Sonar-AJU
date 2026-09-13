// Fila de coleta: jobs (pedidos do gestor) agrupam tarefas (imóvel × consulta exata).
import { randomBytes } from 'node:crypto';
import { transaction } from './db.js';
import { queryKey } from './query.js';

export class QuotaError extends Error {
  constructor(message) {
    super(message);
    this.name = 'QuotaError';
  }
}

// Dia civil em Brasília (UTC−3; sem horário de verão desde 2019).
const brDay = (d) => new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 10);

export function createQueue(
  db,
  { dailyLimit = 400, leaseMs = 5 * 60e3, maxAttempts = 3, now = () => new Date() } = {}
) {
  const iso = () => now().toISOString();
  const usedToday = () => db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE day = ?').get(brDay(now())).n;

  // Cria um job; reaproveita tarefas abertas da mesma consulta. Tarefas novas gastam cota.
  function createJob(query, listingIds) {
    const key = queryKey(query);
    return transaction(db, () => {
      const findOpen = db.prepare(
        `SELECT id FROM tasks WHERE listing_id = ? AND query_key = ? AND status IN ('pending', 'running')
          ORDER BY id LIMIT 1`
      );
      const reusedIds = [];
      const missing = [];
      for (const listingId of listingIds) {
        const row = findOpen.get(listingId, key);
        if (row) reusedIds.push(row.id);
        else missing.push(listingId);
      }
      const remaining = dailyLimit - usedToday();
      if (missing.length > remaining) {
        throw new QuotaError(
          `Limite diário de ${dailyLimit} consultas atingido: restam ${Math.max(0, remaining)} e esta busca ` +
            `precisa de ${missing.length}. O limite reinicia à meia-noite (Brasília).`
        );
      }
      const jobId = `job-${now().getTime().toString(36)}-${randomBytes(3).toString('hex')}`;
      const queryJson = JSON.stringify(query);
      db.prepare('INSERT INTO jobs (id, query_json, created_at) VALUES (?, ?, ?)').run(jobId, queryJson, iso());
      const insertTask = db.prepare(
        'INSERT INTO tasks (listing_id, query_key, query_json, day, created_at) VALUES (?, ?, ?, ?, ?)'
      );
      const link = db.prepare('INSERT OR IGNORE INTO job_tasks (job_id, task_id) VALUES (?, ?)');
      for (const id of reusedIds) link.run(jobId, id);
      for (const listingId of missing) {
        const { lastInsertRowid } = insertTask.run(listingId, key, queryJson, brDay(now()), iso());
        link.run(jobId, Number(lastInsertRowid));
      }
      return { jobId, queued: missing.length, reused: reusedIds.length };
    });
  }

  // Tarefas em execução há mais que o lease voltam para a fila (ou falham, se esgotaram tentativas).
  function requeueStale() {
    const cutoff = new Date(now().getTime() - leaseMs).toISOString();
    db.prepare(
      `UPDATE tasks SET status = 'failed', finished_at = ?, last_error = 'lease-expired'
        WHERE status = 'running' AND claimed_at < ? AND attempts >= ?`
    ).run(iso(), cutoff, maxAttempts);
    db.prepare(`UPDATE tasks SET status = 'pending' WHERE status = 'running' AND claimed_at < ?`).run(cutoff);
  }

  function claim(workerId) {
    return transaction(db, () => {
      requeueStale();
      const row = db.prepare(`SELECT * FROM tasks WHERE status = 'pending' ORDER BY id LIMIT 1`).get();
      if (!row) return null;
      db.prepare(
        `UPDATE tasks SET status = 'running', attempts = attempts + 1, claimed_at = ?, worker_id = ? WHERE id = ?`
      ).run(iso(), workerId ?? null, row.id);
      return { id: row.id, listingId: row.listing_id, query: JSON.parse(row.query_json), attempts: row.attempts + 1 };
    });
  }

  function get(taskId) {
    const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
    if (!row) return null;
    return {
      id: row.id,
      listingId: row.listing_id,
      query: JSON.parse(row.query_json),
      status: row.status,
      attempts: row.attempts,
      workerId: row.worker_id
    };
  }

  const complete = (taskId, observationId) =>
    db.prepare(
      `UPDATE tasks SET status = 'done', finished_at = ?, observation_id = ?, last_error = NULL
        WHERE id = ? AND status IN ('pending', 'running')`
    ).run(iso(), observationId, taskId).changes > 0;

  function fail(taskId, reason, { retry = true } = {}) {
    const row = db.prepare(`SELECT attempts FROM tasks WHERE id = ? AND status = 'running'`).get(taskId);
    if (!row) return false;
    const final = !retry || row.attempts >= maxAttempts;
    db.prepare('UPDATE tasks SET status = ?, last_error = ?, finished_at = ? WHERE id = ?').run(
      final ? 'failed' : 'pending',
      String(reason ?? '').slice(0, 200),
      final ? iso() : null,
      taskId
    );
    return true;
  }

  function jobStatus(jobId) {
    const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId);
    if (!job) return null;
    const rows = db
      .prepare(
        `SELECT t.status, t.observation_id FROM job_tasks jt JOIN tasks t ON t.id = jt.task_id
          WHERE jt.job_id = ? ORDER BY t.id`
      )
      .all(jobId);
    const counts = { pending: 0, running: 0, done: 0, failed: 0 };
    for (const r of rows) counts[r.status]++;
    return {
      jobId,
      query: JSON.parse(job.query_json),
      total: rows.length,
      ...counts,
      observationIds: rows.filter((r) => r.observation_id).map((r) => r.observation_id)
    };
  }

  function stats() {
    const open = { pending: 0, running: 0 };
    for (const r of db
      .prepare(`SELECT status, COUNT(*) AS n FROM tasks WHERE status IN ('pending', 'running') GROUP BY status`)
      .all()) {
      open[r.status] = r.n;
    }
    return { ...open, usedToday: usedToday(), dailyLimit };
  }

  return { createJob, claim, get, complete, fail, jobStatus, stats };
}
