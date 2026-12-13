import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, AlertTriangle, Check } from 'lucide-react';
import { isApiConfigured, requestQuotes, getJob } from '../services/apiClient';
import { addObservations } from '../services/marketData';

const POLL_MS = 3500;
const MAX_WAIT_MS = 20 * 60e3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default function LivePricesButton({ query, nights, isDesktop = false }) {
  const [live, setLive] = useState({ status: 'idle' });
  const runRef = useRef(0);
  const queryKey = `${query.checkin}|${query.checkout}|${query.guests}|${query.pet}`;

  useEffect(() => {
    setLive({ status: 'idle' });
    return () => {
      runRef.current += 1;
    };
  }, [queryKey]);

  if (!isApiConfigured()) return null;

  async function run() {
    const myRun = ++runRef.current;
    const alive = () => runRef.current === myRun;
    setLive({ status: 'running', done: 0, total: 0 });
    try {
      const r = await requestQuotes({
        checkin: query.checkin,
        checkout: query.checkout,
        adults: query.guests,
        pets: query.pet ? 1 : 0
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
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={run}
        disabled={running || !nights}
        className={`h-9 px-4 rounded-[8px] text-[13px] font-medium inline-flex items-center gap-2 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f6b6e] ${
          running
            ? 'bg-[#eeebe3] text-[#59554d] border border-[#1a1917]/12 cursor-wait'
            : 'bg-[#0f6b6e] text-[#fdfcf9] hover:bg-[#0b5659] disabled:opacity-40'
        }`}
        title={
          isDesktop
            ? 'Enfileira a coleta local em segundo plano para estas datas'
            : 'Coleta o orçamento exato destas datas pela API configurada'
        }
      >
        <RefreshCw
          className={`w-4 h-4 ${running ? 'animate-spin text-[#59554d]' : 'text-[#fdfcf9]'}`}
          strokeWidth={1.5}
        />
        <span>{running ? 'Coletando preços reais' : 'Buscar preços reais'}</span>
      </button>

      {(running || live.status === 'done') && (
        <span className="text-[12px] font-mono-num text-[#59554d] inline-flex items-center gap-1.5">
          {live.status === 'done' && !live.timedOut && (
            <Check className="w-3.5 h-3.5 text-[#1d7a4f]" strokeWidth={1.5} />
          )}
          <span>
            {live.done}/{live.total} imóveis
            {live.reused ? ` · ${live.reused} recentes` : ''}
            {live.failed ? ` · ${live.failed} falharam` : ''}
            {live.waiting
              ? isDesktop
                ? ' · na fila local'
                : ' · aguardando coletor'
              : ''}
            {live.timedOut ? ' · segue em segundo plano' : ''}
          </span>
        </span>
      )}

      {live.status === 'error' && (
        <span className="text-[12px] text-[#b84038] inline-flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" strokeWidth={1.5} />
          <span>{live.message}</span>
        </span>
      )}
    </div>
  );
}
