import React, { useEffect, useRef, useState } from 'react';
import { Radar, RefreshCw, AlertTriangle } from 'lucide-react';
import { isApiConfigured, requestQuotes, getJob } from '../services/apiClient';
import { addObservations } from '../services/marketData';

const POLL_MS = 4000;
const MAX_WAIT_MS = 20 * 60e3; // depois disso para de acompanhar (a coleta segue no servidor)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Pede à API o orçamento exato das datas escolhidas e vai mesclando os preços que chegam.
export default function LivePricesButton({ query, nights }) {
  const [live, setLive] = useState({ status: 'idle' });
  const runRef = useRef(0);
  const queryKey = `${query.checkin}|${query.checkout}|${query.guests}|${query.pet}`;

  // Mudou a consulta (ou saiu da tela): abandona o acompanhamento anterior.
  useEffect(() => {
    setLive({ status: 'idle' });
    return () => { runRef.current += 1; };
  }, [queryKey]);

  if (!isApiConfigured()) return null;

  async function run() {
    const myRun = ++runRef.current;
    const alive = () => runRef.current === myRun;
    setLive({ status: 'running', done: 0, total: 0 });
    try {
      const r = await requestQuotes({
        checkin: query.checkin, checkout: query.checkout, adults: query.guests, pets: query.pet ? 1 : 0
      });
      if (!alive()) return;
      addObservations(r.fresh);
      const base = { total: r.total, reused: r.fresh.length };
      setLive({ ...base, status: r.jobId ? 'running' : 'done', done: r.fresh.length, failed: 0 });
      const started = Date.now();
      while (r.jobId && Date.now() - started < MAX_WAIT_MS) {
        await sleep(POLL_MS);
        if (!alive()) return;
        const job = await getJob(r.jobId);
        if (!alive()) return;
        addObservations(job.observations);
        const finished = job.done + job.failed >= job.total;
        setLive({
          ...base,
          status: finished ? 'done' : 'running',
          done: r.fresh.length + job.done,
          failed: job.failed,
          waiting: job.running === 0 && job.pending > 0
        });
        if (finished) return;
      }
      if (r.jobId) setLive((s) => ({ ...s, status: 'done', timedOut: true }));
    } catch (err) {
      if (alive()) setLive({ status: 'error', message: err.message });
    }
  }

  const running = live.status === 'running';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        onClick={run}
        disabled={running || !nights}
        className={`text-[11px] font-bold px-3 py-1.5 rounded-lg border flex items-center gap-1.5 transition-all ${
          running
            ? 'bg-slate-800 text-slate-400 border-slate-700 cursor-wait'
            : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40 hover:bg-cyan-500/25 disabled:opacity-40'
        }`}
        title="Coleta agora o orçamento exato destas datas em cada concorrente"
      >
        {running ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Radar className="w-3.5 h-3.5" />}
        {running ? 'Buscando preços reais…' : 'Buscar preços reais'}
      </button>
      {(running || live.status === 'done') && (
        <span className="text-[11px] text-slate-400">
          {live.done}/{live.total} imóveis
          {live.reused ? ` · ${live.reused} já recentes` : ''}
          {live.failed ? ` · ${live.failed} falharam` : ''}
          {live.waiting ? ' · aguardando o coletor' : ''}
          {live.timedOut ? ' · parei de acompanhar (a coleta continua no servidor)' : ''}
          {live.status === 'done' && !live.timedOut ? ' · pronto ✓' : ''}
        </span>
      )}
      {live.status === 'error' && (
        <span className="text-[11px] text-rose-400 flex items-center gap-1">
          <AlertTriangle className="w-3 h-3" /> {live.message}
        </span>
      )}
    </div>
  );
}
