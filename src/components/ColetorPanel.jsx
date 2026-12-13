import React, { useMemo, useState } from 'react';
import {
  Play,
  Pause,
  RefreshCw,
  Download,
  FolderOutput,
  BookMarked,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  Laptop
} from 'lucide-react';
import coletorSource from '../../tools/coletor/coletor.js?raw';
import listings from '../../data/listings.json';
import { fetchJsonFileFromGitHub, commitJsonFileToGitHub } from '../services/githubService';
import { getDesktopBridge, GITHUB_RELEASES_URL } from '../services/desktopBridge';

const OBS_PATH = 'data/observations.json';

const nightsBetween = (a, b) => {
  if (!a || !b) return null;
  const d = (new Date(`${b}T12:00`) - new Date(`${a}T12:00`)) / 864e5;
  return d > 0 ? Math.round(d) : null;
};

const fmtBRL = (v) =>
  v == null
    ? '—'
    : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function fmtTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '—';
  }
}

function DesktopCollectorSection({ collectorState, onRefreshData }) {
  const bridge = getDesktopBridge();
  const [busyAction, setBusyAction] = useState(null);
  const [notice, setNotice] = useState(null);

  if (!bridge) return null;

  const state = collectorState || {
    status: 'idle',
    paused: false,
    browserEngine: 'Detectando navegador local',
    queue: { pending: 0, running: 0 },
    today: { used: 0, limit: 200 },
    currentListing: null,
    lastRunAt: null,
    nextRunAt: null,
    logs: []
  };

  const isPaused = state.paused || state.status === 'paused';
  const isCollecting = state.status === 'collecting' || (state.queue?.running ?? 0) > 0;

  const runAction = async (key, fn, okMsg) => {
    setBusyAction(key);
    setNotice(null);
    try {
      const res = await fn();
      if (okMsg) setNotice({ kind: 'ok', msg: typeof okMsg === 'function' ? okMsg(res) : okMsg });
      if (onRefreshData) onRefreshData();
    } catch (err) {
      setNotice({ kind: 'err', msg: err?.message || 'Falha na operação' });
    } finally {
      setBusyAction(null);
    }
  };

  const statusText = isCollecting
    ? 'Coletando em segundo plano'
    : isPaused
      ? 'Pausado pelo usuário'
      : state.status === 'blocked'
        ? 'Pausa automática de proteção'
        : state.status === 'waiting-startup'
          ? 'Aguardando início após abertura do sistema'
          : 'Ocioso em segundo plano';

  const statusDot = isCollecting
    ? 'bg-[#0f6b6e] animate-live-dot'
    : isPaused
      ? 'bg-[#9a5f14]'
      : state.status === 'blocked'
        ? 'bg-[#b84038]'
        : 'bg-[#1d7a4f]';

  return (
    <section className="rounded-[12px] bg-[#fdfcf9] border border-[#1a1917]/10 shadow-[0_1px_2px_rgba(26,25,23,0.04)] overflow-hidden">
      <div className="p-5 border-b border-[#1a1917]/8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-[13px] text-[#59554d]">
            <span className={`w-2 h-2 rounded-full ${statusDot}`} />
            <span>{statusText}</span>
          </div>
          <h2 className="mt-1 text-[18px] font-medium text-[#1a1917]">
            Coleta local em segundo plano
          </h2>
          <p className="mt-1 text-[13px] text-[#59554d] max-w-2xl">
            Executa em modo invisível e deslogado no seu próprio computador, em ritmo humano, sem abrir janelas nem atrapalhar o uso normal da máquina.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              runAction(
                'toggle',
                () => (isPaused ? bridge.resumeCollector() : bridge.pauseCollector()),
                isPaused ? 'Coleta em segundo plano retomada' : 'Coleta em segundo plano pausada'
              )
            }
            className="h-9 px-3.5 rounded-[8px] border border-[#1a1917]/14 bg-[#fdfcf9] text-[13px] font-medium text-[#1a1917] hover:bg-[#eeebe3] inline-flex items-center gap-2 transition-colors duration-150 disabled:opacity-50"
          >
            {isPaused ? (
              <>
                <Play className="w-4 h-4 text-[#1d7a4f]" strokeWidth={1.5} />
                <span>Retomar</span>
              </>
            ) : (
              <>
                <Pause className="w-4 h-4 text-[#59554d]" strokeWidth={1.5} />
                <span>Pausar</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              runAction(
                'runNow',
                () => bridge.triggerBackgroundSweep(),
                (r) =>
                  r?.queued > 0
                    ? `${r.queued} consultas enfileiradas para coleta silenciosa`
                    : 'Todos os próximos fins de semana já estão atualizados'
              )
            }
            className="h-9 px-4 rounded-[8px] bg-[#0f6b6e] text-[#fdfcf9] text-[13px] font-medium hover:bg-[#0b5659] inline-flex items-center gap-2 transition-colors duration-150 disabled:opacity-50"
          >
            <RefreshCw
              className={`w-4 h-4 ${busyAction === 'runNow' ? 'animate-spin' : ''}`}
              strokeWidth={1.5}
            />
            <span>Atualizar próximos fins de semana</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              runAction(
                'export',
                () => bridge.exportObservations(),
                (r) =>
                  r?.canceled
                    ? null
                    : `Arquivo exportado com ${r?.count ?? 0} observações`
              )
            }
            className="h-9 px-3.5 rounded-[8px] border border-[#1a1917]/14 bg-[#fdfcf9] text-[13px] font-medium text-[#1a1917] hover:bg-[#eeebe3] inline-flex items-center gap-2 transition-colors duration-150 disabled:opacity-50"
          >
            <FolderOutput className="w-4 h-4 text-[#59554d]" strokeWidth={1.5} />
            <span>Exportar JSON</span>
          </button>
        </div>
      </div>

      {/* Métricas operacionais */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-[#1a1917]/8 border-b border-[#1a1917]/8 bg-[#f6f4ef]/55">
        <div className="p-4">
          <div className="text-[12px] text-[#78736a]">Fila local</div>
          <div className="mt-1.5 text-[22px] font-medium font-mono-num text-[#1a1917]">
            {(state.queue?.pending ?? 0) + (state.queue?.running ?? 0)}
          </div>
          <div className="mt-1 text-[12px] text-[#59554d] truncate">
            {state.currentListing || 'Nenhuma tarefa em execução'}
          </div>
        </div>

        <div className="p-4">
          <div className="text-[12px] text-[#78736a]">Consultas hoje</div>
          <div className="mt-1.5 text-[22px] font-medium font-mono-num text-[#1a1917]">
            {state.today?.used ?? 0}
            <span className="text-[14px] text-[#78736a]">/{state.today?.limit ?? 200}</span>
          </div>
          <div className="mt-1 text-[12px] text-[#59554d]">Teto diário de segurança</div>
        </div>

        <div className="p-4">
          <div className="text-[12px] text-[#78736a]">Próximo ciclo automático</div>
          <div className="mt-1.5 text-[18px] font-medium font-mono-num text-[#1a1917]">
            {fmtTime(state.nextRunAt)}
          </div>
          <div className="mt-1 text-[12px] text-[#59554d] font-mono-num">
            Último: {fmtTime(state.lastRunAt)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-[12px] text-[#78736a]">Motor do navegador</div>
          <div className="mt-1.5 text-[14px] font-medium text-[#1a1917] leading-snug">
            {state.browserEngine || 'Automático (Edge / Chrome)'}
          </div>
          <div className="mt-1 text-[12px] text-[#59554d]">Headless · fecha ao ficar ocioso</div>
        </div>
      </div>

      {notice && notice.msg && (
        <div
          className={`mx-5 mt-4 flex items-center gap-2 rounded-[8px] border px-3 py-2 text-[12px] ${
            notice.kind === 'ok'
              ? 'bg-[#1d7a4f]/8 border-[#1d7a4f]/25 text-[#1d7a4f]'
              : 'bg-[#b84038]/8 border-[#b84038]/25 text-[#b84038]'
          }`}
        >
          {notice.kind === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" strokeWidth={1.5} />
          ) : (
            <AlertTriangle className="w-4 h-4 flex-shrink-0" strokeWidth={1.5} />
          )}
          <span>{notice.msg}</span>
        </div>
      )}

      {/* Registro recente */}
      <div className="p-5">
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="text-[13px] font-medium text-[#1a1917]">Registro recente</h3>
          <span className="text-[12px] font-mono-num text-[#78736a]">
            {(() => {
              const n = state.logs?.length ?? 0;
              return `${n} evento${n === 1 ? '' : 's'}`;
            })()}
          </span>
        </div>
        <div className="rounded-[8px] bg-[#f6f4ef] border border-[#1a1917]/8 p-3 h-48 overflow-y-auto sonar-scroll font-mono-num text-[12px] text-[#59554d] space-y-1">
          {!state.logs || state.logs.length === 0 ? (
            <div className="text-[#78736a]">Aguardando atividade do coletor local</div>
          ) : (
            state.logs.map((entry, idx) => (
              <div key={idx} className="flex items-baseline gap-3">
                <span className="text-[#78736a] flex-shrink-0">{entry.time}</span>
                <span className="text-[#1a1917] break-all">{entry.message}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}

export default function ColetorPanel({ settings, isDesktop = false, collectorState, onRefreshData }) {
  const [pasted, setPasted] = useState('');
  const [status, setStatus] = useState(null);
  const [isCommitting, setIsCommitting] = useState(false);

  const bookmarkletHref = useMemo(
    () => 'javascript:' + encodeURIComponent(coletorSource),
    []
  );

  const listingById = useMemo(() => {
    const map = new Map();
    for (const l of listings) map.set(l.id, l);
    return map;
  }, []);

  const parsed = useMemo(() => {
    if (!pasted.trim()) return { obsList: [], problems: [] };
    let data;
    try {
      data = JSON.parse(pasted);
    } catch {
      return { obsList: [], problems: ['JSON inválido — cole exatamente o que o coletor copiou'] };
    }
    const arr = Array.isArray(data) ? data : [data];
    const problems = [];
    const obsList = [];
    arr.forEach((o, i) => {
      const tag = arr.length > 1 ? `Observação ${i + 1}: ` : '';
      if (!o || typeof o !== 'object') {
        problems.push(`${tag}não é um objeto`);
        return;
      }
      if (!o.listingId) {
        problems.push(`${tag}sem listingId`);
        return;
      }
      if (!listingById.has(o.listingId)) {
        problems.push(`${tag}${o.listingId} não está no registro de imóveis`);
      }
      if (!o.query?.checkin || !o.query?.checkout) {
        problems.push(`${tag}sem check-in/check-out — colete com as datas selecionadas na página`);
      }
      if (o.available !== false && (!o.price || o.price.total == null) && o.price?.nightly == null) {
        problems.push(`${tag}sem preço e sem marcação de indisponível`);
      }
      obsList.push(o);
    });
    return { obsList, problems };
  }, [pasted, listingById]);

  const canCommit =
    parsed.obsList.length > 0 && parsed.problems.length === 0 && !isCommitting && !!settings?.patToken;

  const handleCommit = async () => {
    setIsCommitting(true);
    setStatus(null);
    try {
      const { json: current, sha } = await fetchJsonFileFromGitHub(settings, OBS_PATH);
      const log = Array.isArray(current) ? current : [];

      const sameQuery = (a, b) =>
        a.listingId === b.listingId &&
        a.query?.checkin === b.query?.checkin &&
        a.query?.checkout === b.query?.checkout &&
        (a.query?.adults ?? null) === (b.query?.adults ?? null) &&
        (a.query?.pets ?? null) === (b.query?.pets ?? null) &&
        String(a.collectedAt).slice(0, 10) === String(b.collectedAt).slice(0, 10);

      let added = 0;
      let skipped = 0;
      for (const o of parsed.obsList) {
        if (log.some((e) => sameQuery(e, o))) {
          skipped++;
          continue;
        }
        log.push({
          id: `obs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          ...o
        });
        added++;
      }

      if (added === 0) {
        setStatus({
          kind: 'err',
          msg: `Nada a adicionar: ${skipped} observação(ões) idêntica(s) já registradas hoje`
        });
        return;
      }

      await commitJsonFileToGitHub(
        settings,
        OBS_PATH,
        log,
        `data: +${added} observacao(oes) de preco via coletor`,
        sha
      );
      setStatus({
        kind: 'ok',
        msg: `${added} observação(ões) enviada(s) ao GitHub${skipped ? ` (${skipped} duplicadas ignoradas)` : ''}. Total no log: ${log.length}`
      });
      setPasted('');
    } catch (err) {
      setStatus({ kind: 'err', msg: err.message });
    } finally {
      setIsCommitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-view-enter">
      {isDesktop ? (
        <DesktopCollectorSection
          collectorState={collectorState}
          onRefreshData={onRefreshData}
        />
      ) : (
        <section className="rounded-[12px] bg-[#fdfcf9] border border-[#1a1917]/10 p-6 shadow-[0_1px_2px_rgba(26,25,23,0.04)] flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-[12px] text-[#0f6b6e] font-medium">
              <Laptop className="w-4 h-4" strokeWidth={1.5} />
              <span>Aplicativo Desktop (Windows)</span>
            </div>
            <h2 className="text-[18px] font-medium text-[#1a1917]">
              Coleta automática no seu computador, sem servidor externo
            </h2>
            <p className="text-[13px] text-[#59554d] max-w-xl leading-relaxed">
              Baixe o Sonar Caju pelo GitHub Releases para manter os preços da Orla de Atalaia atualizados em segundo plano ao ligar o computador, sem ocupar a tela e sem custo de VPS.
            </p>
          </div>
          <a
            href={GITHUB_RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="h-10 px-4 rounded-[8px] bg-[#0f6b6e] text-[#fdfcf9] text-[13px] font-medium hover:bg-[#0b5659] inline-flex items-center justify-center gap-2 flex-shrink-0 transition-colors duration-150"
          >
            <Download className="w-4 h-4" strokeWidth={1.5} />
            <span>Baixar último release</span>
          </a>
        </section>
      )}

      {/* Coletor manual por bookmarklet */}
      <section className="rounded-[12px] bg-[#fdfcf9] border border-[#1a1917]/10 p-6 shadow-[0_1px_2px_rgba(26,25,23,0.04)] space-y-4">
        <div>
          <h2 className="text-[16px] font-medium text-[#1a1917]">
            Coleta manual por bookmarklet
          </h2>
          <p className="mt-1 text-[13px] text-[#59554d] leading-relaxed">
            Arraste o botão abaixo para a barra de favoritos do navegador. Ao abrir um anúncio no Airbnb ou Booking com datas e hóspedes selecionados, clique no favorito para copiar a observação de preço.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <a
            ref={(el) => {
              if (el) el.setAttribute('href', bookmarkletHref);
            }}
            onClick={(e) => e.preventDefault()}
            draggable
            title="Arraste para a barra de favoritos"
            className="h-9 px-4 rounded-[8px] bg-[#1a1917] text-[#fdfcf9] text-[13px] font-medium inline-flex items-center gap-2 cursor-grab active:cursor-grabbing hover:bg-[#33312d] transition-colors duration-150"
          >
            <BookMarked className="w-4 h-4" strokeWidth={1.5} />
            <span>Sonar Coletor</span>
          </a>
          <span className="text-[12px] text-[#78736a]">
            Indisponibilidade também é registrada como sinal de demanda
          </span>
        </div>
      </section>

      {/* Importação manual para GitHub */}
      <section className="rounded-[12px] bg-[#fdfcf9] border border-[#1a1917]/10 p-6 shadow-[0_1px_2px_rgba(26,25,23,0.04)] space-y-4">
        <div>
          <h2 className="text-[16px] font-medium text-[#1a1917]">
            Importar observações para o repositório
          </h2>
          <p className="mt-1 text-[13px] text-[#59554d]">
            Cole o JSON gerado pelo bookmarklet para atualizar o histórico publicado no GitHub Pages.
          </p>
        </div>

        <textarea
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
          placeholder="Cole o JSON copiado pelo coletor (um objeto ou lista)"
          className="w-full h-40 rounded-[8px] bg-[#f6f4ef] border border-[#1a1917]/14 p-3 font-mono-num text-[12px] text-[#1a1917] placeholder:text-[#78736a] focus:border-[#0f6b6e] focus:outline-none sonar-scroll"
        />

        {parsed.obsList.length > 0 && (
          <div className="space-y-2">
            {parsed.obsList.map((o, i) => {
              const l = listingById.get(o.listingId);
              const n = nightsBetween(o.query?.checkin, o.query?.checkout);
              const perNight = o.price?.total != null && n ? o.price.total / n : null;
              return (
                <div
                  key={i}
                  className="rounded-[8px] border border-[#1a1917]/10 bg-[#f6f4ef] p-3 text-[12px]"
                >
                  <div className="font-medium text-[#1a1917]">{l ? l.name : o.listingId}</div>
                  <div className="text-[#59554d] font-mono-num mt-0.5">
                    {o.query?.checkin} → {o.query?.checkout}
                    {n ? ` (${n} noites)` : ''} · {o.query?.adults ?? '?'} adultos
                    {o.query?.pets ? ` · ${o.query.pets} pet(s)` : ''}
                  </div>
                  {o.available === false ? (
                    <div className="text-[#9a5f14] font-medium mt-1">
                      Sem disponibilidade (registrado como dado)
                    </div>
                  ) : (
                    <div className="text-[#1d7a4f] font-mono-num font-medium mt-1">
                      Total {fmtBRL(o.price?.total)}
                      {perNight ? ` · ${fmtBRL(perNight)}/noite` : ''}
                      {o.price?.cleaning != null ? ` · limpeza ${fmtBRL(o.price.cleaning)}` : ''}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {parsed.problems.length > 0 && (
          <div className="rounded-[8px] border border-[#9a5f14]/25 bg-[#9a5f14]/8 p-3 text-[12px] text-[#7a4b0f] space-y-1">
            {parsed.problems.map((p, i) => (
              <div key={i} className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0 text-[#9a5f14]" strokeWidth={1.5} />
                <span>{p}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleCommit}
            disabled={!canCommit}
            className={`h-9 px-4 rounded-[8px] text-[13px] font-medium inline-flex items-center gap-2 transition-colors duration-150 ${
              canCommit
                ? 'bg-[#0f6b6e] text-[#fdfcf9] hover:bg-[#0b5659]'
                : 'bg-[#eeebe3] text-[#78736a] border border-[#1a1917]/10 cursor-not-allowed'
            }`}
          >
            <UploadCloud className="w-4 h-4" strokeWidth={1.5} />
            <span>{isCommitting ? 'Enviando' : 'Enviar observações ao GitHub'}</span>
          </button>

          {!settings?.patToken && (
            <span className="text-[12px] text-[#78736a]">
              Configure o Token PAT na aba Configuração para habilitar o envio
            </span>
          )}
        </div>

        {status && (
          <div
            className={`flex items-start gap-2 text-[12px] rounded-[8px] p-3 border ${
              status.kind === 'ok'
                ? 'text-[#1d7a4f] border-[#1d7a4f]/25 bg-[#1d7a4f]/8'
                : 'text-[#b84038] border-[#b84038]/25 bg-[#b84038]/8'
            }`}
          >
            {status.kind === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 mt-0.5 flex-shrink-0" strokeWidth={1.5} />
            ) : (
              <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" strokeWidth={1.5} />
            )}
            <span>{status.msg}</span>
          </div>
        )}
      </section>
    </div>
  );
}
