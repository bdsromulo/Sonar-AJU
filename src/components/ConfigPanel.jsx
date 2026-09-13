import React, { useState } from 'react';
import { Settings, Save, Key, GitBranch, CheckCircle2, ShieldCheck, Server, Plug, AlertTriangle } from 'lucide-react';
import { saveSettings } from '../services/dataService';
import { fetchHealth, fetchListings } from '../services/apiClient';

const inputCls =
  'mt-1 w-full rounded-lg bg-slate-950 border border-slate-800 p-2 text-sm text-slate-200 focus:border-cyan-500/60 focus:outline-none';

export default function ConfigPanel({ settings, setSettings }) {
  const [form, setForm] = useState(settings);
  const [saved, setSaved] = useState(false);
  const [probe, setProbe] = useState(null); // { kind: 'wait'|'ok'|'err', msg }

  const update = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setSaved(false); setProbe(null); };

  const handleSave = () => {
    if (saveSettings(form)) { setSettings(form); setSaved(true); }
  };

  const testApi = async () => {
    setProbe({ kind: 'wait', msg: 'testando…' });
    try {
      const h = await fetchHealth(form);
      await fetchListings(form); // confere o token
      setProbe({
        kind: 'ok',
        msg: `conectado · ${h.queue.pending} na fila · ${h.today.used}/${h.today.limit} consultas hoje`
      });
    } catch (err) {
      setProbe({ kind: 'err', msg: err.message });
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <section className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6">
        <h2 className="text-lg font-extrabold text-white flex items-center gap-2 mb-1">
          <Server className="w-5 h-5 text-cyan-400" /> API de cotação (VPS)
        </h2>
        <p className="text-sm text-slate-400 mb-5">
          Com a API configurada, o painel usa os dados vivos do servidor e o botão{' '}
          <strong>Buscar preços reais</strong> coleta o orçamento exato das datas simuladas. Fica só
          neste navegador (LocalStorage).
        </p>
        <div className="space-y-4">
          <label className="text-xs text-slate-400 block">
            Endereço da API
            <input
              value={form.apiUrl}
              onChange={(e) => update('apiUrl', e.target.value.trim())}
              placeholder="https://2-24-101-21.sslip.io"
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="text-xs text-slate-400 block">
            <span className="flex items-center gap-1.5"><Key className="w-3.5 h-3.5" /> Token do gestor</span>
            <input
              type="password"
              value={form.apiToken}
              onChange={(e) => update('apiToken', e.target.value.trim())}
              placeholder="SONAR_API_TOKEN do servidor"
              className={`${inputCls} font-mono`}
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={testApi}
              disabled={!form.apiUrl || !form.apiToken || probe?.kind === 'wait'}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 text-sm font-semibold hover:border-cyan-500/40 disabled:opacity-40"
            >
              <Plug className="w-4 h-4" /> Testar conexão
            </button>
            {probe && (
              <span className={`text-xs flex items-center gap-1 ${
                probe.kind === 'ok' ? 'text-emerald-400' : probe.kind === 'err' ? 'text-rose-400' : 'text-slate-400'
              }`}>
                {probe.kind === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : probe.kind === 'err' ? <AlertTriangle className="w-4 h-4" /> : null}
                {probe.msg}
              </span>
            )}
          </div>
        </div>
      </section>

      <section className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6">
        <h2 className="text-lg font-extrabold text-white flex items-center gap-2 mb-1">
          <Settings className="w-5 h-5 text-cyan-400" /> Coletor manual (GitHub)
        </h2>
        <p className="text-sm text-slate-400 mb-5">
          Token do GitHub usado pela aba <strong>Coletor</strong> para commitar observações coladas do
          bookmarklet. Fica só no navegador local (LocalStorage) — nunca é versionado.
        </p>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs text-slate-400">
              Dono do repositório
              <input value={form.repoOwner} onChange={(e) => update('repoOwner', e.target.value)} className={inputCls} />
            </label>
            <label className="text-xs text-slate-400">
              Repositório
              <input value={form.repoName} onChange={(e) => update('repoName', e.target.value)} className={inputCls} />
            </label>
          </div>

          <label className="text-xs text-slate-400 block">
            <span className="flex items-center gap-1.5"><GitBranch className="w-3.5 h-3.5" /> Branch</span>
            <input value={form.branch} onChange={(e) => update('branch', e.target.value)} className={inputCls} />
          </label>

          <label className="text-xs text-slate-400 block">
            <span className="flex items-center gap-1.5"><Key className="w-3.5 h-3.5" /> Token PAT do GitHub (permissão Contents: write)</span>
            <input
              type="password"
              value={form.patToken}
              onChange={(e) => update('patToken', e.target.value)}
              placeholder="github_pat_..."
              className={`${inputCls} font-mono`}
            />
          </label>
        </div>
      </section>

      <div className="flex items-center gap-3">
        <button
          onClick={handleSave}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 text-slate-950 text-sm font-bold shadow-lg shadow-cyan-500/25 hover:-translate-y-0.5 transition-all"
        >
          <Save className="w-4 h-4" /> Salvar configuração
        </button>
        {saved && (
          <span className="text-xs text-emerald-400 flex items-center gap-1">
            <CheckCircle2 className="w-4 h-4" /> salvo
          </span>
        )}
      </div>

      <section className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 text-xs text-slate-400 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
        <div>
          <strong className="text-slate-200">Quem só consulta não precisa do token do GitHub.</strong> Para
          ver o mapa e simular preços basta a aba <strong>Painel &amp; Mapa</strong>; para buscar preços
          reais sob demanda, configure a API acima.
        </div>
      </section>
    </div>
  );
}
