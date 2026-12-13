import React, { useEffect, useState } from 'react';
import {
  Save,
  Key,
  GitBranch,
  CheckCircle2,
  ShieldCheck,
  Plug,
  AlertTriangle,
  RefreshCw,
  Download
} from 'lucide-react';
import { saveSettings } from '../services/dataService';
import { fetchHealth, fetchListings } from '../services/apiClient';
import { getDesktopBridge } from '../services/desktopBridge';

const inputCls =
  'mt-1.5 h-9 w-full rounded-[8px] bg-[#fdfcf9] border border-[#1a1917]/14 px-3 text-[13px] text-[#1a1917] placeholder:text-[#78736a] focus:border-[#0f6b6e] focus:outline-none';

function ToggleRow({ label, description, checked, onChange }) {
  return (
    <label className="flex items-start justify-between gap-4 py-3 cursor-pointer">
      <div>
        <div className="text-[13px] font-medium text-[#1a1917]">{label}</div>
        <div className="text-[12px] text-[#78736a] mt-0.5">{description}</div>
      </div>
      <input
        type="checkbox"
        checked={Boolean(checked)}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-4 w-4 accent-[#0f6b6e] cursor-pointer flex-shrink-0"
      />
    </label>
  );
}

function DesktopSettingsSection({ updateState }) {
  const bridge = getDesktopBridge();
  const [cfg, setCfg] = useState(null);
  const [savedMsg, setSavedMsg] = useState(null);

  useEffect(() => {
    if (!bridge) return;
    bridge.getDesktopConfig().then(setCfg).catch(() => {});
  }, [bridge]);

  if (!bridge || !cfg) return null;

  const setField = (k, v) => {
    setCfg((prev) => ({ ...prev, [k]: v }));
    setSavedMsg(null);
  };

  const handleSaveDesktop = async () => {
    const next = await bridge.saveDesktopConfig(cfg);
    setCfg(next);
    setSavedMsg('Preferências do aplicativo atualizadas');
  };

  return (
    <section className="rounded-[12px] bg-[#fdfcf9] border border-[#1a1917]/10 p-6 shadow-[0_1px_2px_rgba(26,25,23,0.04)] space-y-5">
      <div>
        <h2 className="text-[16px] font-medium text-[#1a1917]">
          Aplicativo desktop e segundo plano
        </h2>
        <p className="mt-1 text-[13px] text-[#59554d]">
          Define como o Sonar Caju inicia junto com o computador e coleta os concorrentes sem interromper o uso diário.
        </p>
      </div>

      <div className="divide-y divide-[#1a1917]/8 border-y border-[#1a1917]/8">
        <ToggleRow
          label="Iniciar minimizado ao ligar o computador"
          description="Abre direto na bandeja do sistema para iniciar a coleta sem mostrar janelas"
          checked={cfg.autoStart}
          onChange={(v) => setField('autoStart', v)}
        />
        <ToggleRow
          label="Coleta automática em segundo plano"
          description="Mantém atualizados os próximos fins de semana em ritmo humano e deslogado"
          checked={cfg.backgroundEnabled}
          onChange={(v) => setField('backgroundEnabled', v)}
        />
        <ToggleRow
          label="Manter na bandeja ao fechar a janela"
          description="Ao clicar em fechar, o app continua rodando silenciosamente em segundo plano"
          checked={cfg.closeToTray}
          onChange={(v) => setField('closeToTray', v)}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <label className="text-[12px] text-[#59554d] block">
          Atraso após ligar (segundos)
          <input
            type="number"
            min={15}
            max={600}
            value={cfg.startupDelaySec}
            onChange={(e) => setField('startupDelaySec', Number(e.target.value))}
            className={`${inputCls} font-mono-num`}
          />
        </label>

        <label className="text-[12px] text-[#59554d] block">
          Intervalo entre ciclos (horas)
          <input
            type="number"
            min={2}
            max={72}
            value={cfg.intervalHours}
            onChange={(e) => setField('intervalHours', Number(e.target.value))}
            className={`${inputCls} font-mono-num`}
          />
        </label>

        <label className="text-[12px] text-[#59554d] block">
          Fins de semana à frente
          <input
            type="number"
            min={1}
            max={8}
            value={cfg.lookaheadWeekends}
            onChange={(e) => setField('lookaheadWeekends', Number(e.target.value))}
            className={`${inputCls} font-mono-num`}
          />
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <label className="text-[12px] text-[#59554d] block">
          Pausa mínima entre imóveis (s)
          <input
            type="number"
            min={4}
            max={30}
            value={cfg.pauseMinSec}
            onChange={(e) => setField('pauseMinSec', Number(e.target.value))}
            className={`${inputCls} font-mono-num`}
          />
        </label>

        <label className="text-[12px] text-[#59554d] block">
          Pausa máxima entre imóveis (s)
          <input
            type="number"
            min={6}
            max={60}
            value={cfg.pauseMaxSec}
            onChange={(e) => setField('pauseMaxSec', Number(e.target.value))}
            className={`${inputCls} font-mono-num`}
          />
        </label>

        <label className="text-[12px] text-[#59554d] block">
          Teto diário de consultas
          <input
            type="number"
            min={40}
            max={400}
            value={cfg.dailyLimit}
            onChange={(e) => setField('dailyLimit', Number(e.target.value))}
            className={`${inputCls} font-mono-num`}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleSaveDesktop}
          className="h-9 px-4 rounded-[8px] bg-[#0f6b6e] text-[#fdfcf9] text-[13px] font-medium hover:bg-[#0b5659] inline-flex items-center gap-2 transition-colors duration-150"
        >
          <Save className="w-4 h-4" strokeWidth={1.5} />
          <span>Salvar preferências do desktop</span>
        </button>
        {savedMsg && (
          <span className="text-[12px] text-[#1d7a4f] inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
            <span>{savedMsg}</span>
          </span>
        )}
      </div>

      {/* Versão e verificação de atualizações */}
      {updateState && (
        <div className="pt-4 border-t border-[#1a1917]/8 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[13px] font-medium text-[#1a1917]">
              Versão instalada{' '}
              <span className="font-mono-num text-[#59554d]">v{updateState.currentVersion}</span>
            </div>
            <div className="text-[12px] text-[#78736a] mt-0.5">
              {updateState.status === 'checking'
                ? 'Verificando novas versões no GitHub Releases'
                : updateState.status === 'available'
                  ? `Nova versão v${updateState.latestVersion} disponível para download`
                  : updateState.status === 'downloading'
                    ? `Baixando atualização (${updateState.progress || 0}%)`
                    : updateState.status === 'up-to-date'
                      ? 'Você já está na versão mais recente'
                      : updateState.status === 'error'
                        ? updateState.error
                        : 'Verificação automática ativa a cada 6 horas'}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {updateState.status === 'available' ? (
              <button
                type="button"
                onClick={() => bridge.downloadUpdate().catch(() => {})}
                className="h-8 px-3.5 rounded-[8px] bg-[#0f6b6e] text-[#fdfcf9] text-[12px] font-medium hover:bg-[#0b5659] inline-flex items-center gap-1.5 transition-colors duration-150"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Atualizar para v{updateState.latestVersion}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={updateState.status === 'checking' || updateState.status === 'downloading'}
                onClick={() => bridge.checkForUpdates().catch(() => {})}
                className="h-8 px-3 rounded-[8px] border border-[#1a1917]/14 bg-[#fdfcf9] text-[12px] font-medium text-[#1a1917] hover:bg-[#eeebe3] inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors duration-150"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[#59554d] ${updateState.status === 'checking' ? 'animate-spin' : ''}`}
                  strokeWidth={1.5}
                />
                <span>Verificar atualizações</span>
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export default function ConfigPanel({ settings, setSettings, isDesktop = false, updateState = null }) {
  const [form, setForm] = useState(settings);
  const [saved, setSaved] = useState(false);
  const [probe, setProbe] = useState(null);

  const update = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }));
    setSaved(false);
    setProbe(null);
  };

  const handleSave = () => {
    if (saveSettings(form)) {
      setSettings(form);
      setSaved(true);
    }
  };

  const testApi = async () => {
    setProbe({ kind: 'wait', msg: 'Testando conexão' });
    try {
      const h = await fetchHealth(form);
      await fetchListings(form);
      setProbe({
        kind: 'ok',
        msg: `Conectado · ${h.queue.pending} na fila · ${h.today.used}/${h.today.limit} consultas hoje`
      });
    } catch (err) {
      setProbe({ kind: 'err', msg: err.message });
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 animate-view-enter">
      {isDesktop && <DesktopSettingsSection updateState={updateState} />}

      {!isDesktop && (
        <section className="rounded-[12px] bg-[#fdfcf9] border border-[#1a1917]/10 p-6 shadow-[0_1px_2px_rgba(26,25,23,0.04)] space-y-4">
          <div>
            <h2 className="text-[16px] font-medium text-[#1a1917]">
              API remota opcional
            </h2>
            <p className="mt-1 text-[13px] text-[#59554d]">
              No navegador, você pode conectar uma API própria para buscar preços reais sob demanda. Os dados ficam salvos apenas neste navegador (LocalStorage).
            </p>
          </div>

          <div className="space-y-4">
            <label className="text-[12px] text-[#59554d] block">
              Endereço da API
              <input
                value={form.apiUrl}
                onChange={(e) => update('apiUrl', e.target.value.trim())}
                placeholder="https://api.seu-dominio.com"
                className={`${inputCls} font-mono-num`}
              />
            </label>

            <label className="text-[12px] text-[#59554d] block">
              <span className="inline-flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-[#78736a]" strokeWidth={1.5} />
                <span>Token do gestor</span>
              </span>
              <input
                type="password"
                value={form.apiToken}
                onChange={(e) => update('apiToken', e.target.value.trim())}
                placeholder="SONAR_API_TOKEN"
                className={`${inputCls} font-mono-num`}
              />
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={testApi}
                disabled={!form.apiUrl || !form.apiToken || probe?.kind === 'wait'}
                className="h-9 px-3.5 rounded-[8px] bg-[#fdfcf9] border border-[#1a1917]/14 text-[13px] font-medium text-[#1a1917] hover:bg-[#eeebe3] inline-flex items-center gap-2 disabled:opacity-40 transition-colors duration-150"
              >
                <Plug className="w-4 h-4 text-[#59554d]" strokeWidth={1.5} />
                <span>Testar conexão</span>
              </button>

              {probe && (
                <span
                  className={`text-[12px] inline-flex items-center gap-1.5 ${
                    probe.kind === 'ok'
                      ? 'text-[#1d7a4f]'
                      : probe.kind === 'err'
                        ? 'text-[#b84038]'
                        : 'text-[#59554d]'
                  }`}
                >
                  {probe.kind === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                  ) : probe.kind === 'err' ? (
                    <AlertTriangle className="w-4 h-4" strokeWidth={1.5} />
                  ) : null}
                  <span>{probe.msg}</span>
                </span>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="rounded-[12px] bg-[#fdfcf9] border border-[#1a1917]/10 p-6 shadow-[0_1px_2px_rgba(26,25,23,0.04)] space-y-4">
        <div>
          <h2 className="text-[16px] font-medium text-[#1a1917]">
            Publicação no GitHub (opcional)
          </h2>
          <p className="mt-1 text-[13px] text-[#59554d]">
            Usado pela aba {isDesktop ? 'Segundo plano' : 'Coletor'} para enviar observações manuais ao repositório. O token fica apenas localmente e nunca é versionado.
          </p>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-[12px] text-[#59554d]">
              Dono do repositório
              <input
                value={form.repoOwner}
                onChange={(e) => update('repoOwner', e.target.value)}
                className={inputCls}
              />
            </label>
            <label className="text-[12px] text-[#59554d]">
              Repositório
              <input
                value={form.repoName}
                onChange={(e) => update('repoName', e.target.value)}
                className={inputCls}
              />
            </label>
          </div>

          <label className="text-[12px] text-[#59554d] block">
            <span className="inline-flex items-center gap-1.5">
              <GitBranch className="w-3.5 h-3.5 text-[#78736a]" strokeWidth={1.5} />
              <span>Branch</span>
            </span>
            <input
              value={form.branch}
              onChange={(e) => update('branch', e.target.value)}
              className={inputCls}
            />
          </label>

          <label className="text-[12px] text-[#59554d] block">
            <span className="inline-flex items-center gap-1.5">
              <Key className="w-3.5 h-3.5 text-[#78736a]" strokeWidth={1.5} />
              <span>Token PAT do GitHub (Contents: write)</span>
            </span>
            <input
              type="password"
              value={form.patToken}
              onChange={(e) => update('patToken', e.target.value)}
              placeholder="github_pat_..."
              className={`${inputCls} font-mono-num`}
            />
          </label>
        </div>

        <div className="pt-2 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleSave}
            className="h-9 px-4 rounded-[8px] bg-[#1a1917] text-[#fdfcf9] text-[13px] font-medium hover:bg-[#33312d] inline-flex items-center gap-2 transition-colors duration-150"
          >
            <Save className="w-4 h-4" strokeWidth={1.5} />
            <span>Salvar configuração</span>
          </button>
          {saved && (
            <span className="text-[12px] text-[#1d7a4f] inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
              <span>Salvo</span>
            </span>
          )}
        </div>
      </section>

      <section className="rounded-[12px] bg-[#eeebe3] border border-[#1a1917]/8 p-4 text-[13px] text-[#59554d] flex items-start gap-3">
        <ShieldCheck className="w-4 h-4 text-[#1d7a4f] flex-shrink-0 mt-0.5" strokeWidth={1.5} />
        <div>
          <span className="font-medium text-[#1a1917]">Coleta sempre deslogada e isolada.</span>{' '}
          O Sonar Caju nunca usa nem acessa suas contas de anfitrião do Airbnb ou Booking.
        </div>
      </section>
    </div>
  );
}
