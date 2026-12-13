import React, { useCallback, useEffect, useState } from 'react';
import Navbar from './components/Navbar';
import Simulador from './components/Simulador';
import ColetorPanel from './components/ColetorPanel';
import ConfigPanel from './components/ConfigPanel';
import UpdateBanner from './components/UpdateBanner';
import { getSettings } from './services/dataService';
import {
  isApiConfigured,
  fetchListings,
  fetchObservations,
  setRuntimeApiConfig
} from './services/apiClient';
import { setMarketData } from './services/marketData';
import { getDesktopBridge } from './services/desktopBridge';

export default function App() {
  const [settings, setSettings] = useState(getSettings);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [apiState, setApiState] = useState(null);
  const [desktopReady, setDesktopReady] = useState(false);
  const [collectorState, setCollectorState] = useState(null);
  const [updateState, setUpdateState] = useState(null);

  const bridge = getDesktopBridge();
  const isDesktop = Boolean(bridge);

  const loadLiveData = useCallback(async (overrideSettings) => {
    const [listings, observations] = await Promise.all([
      fetchListings(overrideSettings),
      fetchObservations(overrideSettings)
    ]);
    setMarketData({ listings, observations });
    return observations.length;
  }, []);

  // Modo Desktop: conecta automaticamente ao motor local SQLite + worker em segundo plano.
  useEffect(() => {
    if (!bridge) return undefined;
    let cancelled = false;
    let unsubscribe = null;
    let unsubscribeUpdate = null;

    bridge
      .getEngineInfo()
      .then(async (info) => {
        if (cancelled) return;
        setRuntimeApiConfig({
          apiUrl: info.apiUrl,
          apiToken: info.apiToken,
          isLocalDesktop: true
        });
        setDesktopReady(true);
        const count = await loadLiveData();
        if (!cancelled) {
          setApiState({
            ok: true,
            msg: `Banco local ativo · ${count} observações`
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setApiState({
            ok: false,
            msg: `Motor local indisponível (${err.message}) — usando dados embutidos`
          });
        }
      });

    bridge
      .getCollectorStatus()
      .then((s) => {
        if (!cancelled) setCollectorState(s);
      })
      .catch(() => {});

    unsubscribe = bridge.onCollectorStatus((next) => {
      if (cancelled) return;
      setCollectorState(next);
      if (next?.lastObservationAt) {
        loadLiveData().catch(() => {});
      }
    });

    if (typeof bridge.getUpdateState === 'function') {
      bridge
        .getUpdateState()
        .then((u) => {
          if (!cancelled) setUpdateState(u);
        })
        .catch(() => {});
    }
    if (typeof bridge.onUpdateState === 'function') {
      unsubscribeUpdate = bridge.onUpdateState((next) => {
        if (!cancelled) setUpdateState(next);
      });
    }

    return () => {
      cancelled = true;
      if (typeof unsubscribe === 'function') unsubscribe();
      if (typeof unsubscribeUpdate === 'function') unsubscribeUpdate();
    };
  }, [bridge, loadLiveData]);

  // Modo Web: quando há API remota configurada na aba Configuração, carrega os dados vivos.
  useEffect(() => {
    if (bridge) return undefined;
    if (!isApiConfigured(settings)) {
      setApiState(null);
      return undefined;
    }
    let cancelled = false;
    loadLiveData(settings)
      .then((count) => {
        if (!cancelled) {
          setApiState({ ok: true, msg: `Dados ao vivo da API · ${count} observações` });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setApiState({
            ok: false,
            msg: `API indisponível (${err.message}) — usando dados embutidos`
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [bridge, settings, loadLiveData]);

  const handleRefreshData = useCallback(() => {
    if (!desktopReady && !isApiConfigured(settings)) return;
    loadLiveData(bridge ? undefined : settings)
      .then((count) => {
        setApiState({
          ok: true,
          msg: `${bridge ? 'Banco local ativo' : 'Dados ao vivo da API'} · ${count} observações`
        });
      })
      .catch(() => {});
  }, [bridge, desktopReady, settings, loadLiveData]);

  return (
    <div className="min-h-screen bg-[#f6f4ef] text-[#1a1917] flex flex-col">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isDesktop={isDesktop}
        collectorState={collectorState}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {isDesktop && <UpdateBanner updateState={updateState} />}
        {apiState && (
          <div
            className={`mb-4 text-[12px] font-mono-num inline-flex items-center gap-2 ${
              apiState.ok ? 'text-[#59554d]' : 'text-[#9a5f14]'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                apiState.ok ? 'bg-[#1d7a4f]' : 'bg-[#9a5f14]'
              }`}
            />
            <span>{apiState.msg}</span>
          </div>
        )}

        {activeTab === 'dashboard' ? (
          <Simulador isDesktop={isDesktop} />
        ) : activeTab === 'coletor' ? (
          <ColetorPanel
            settings={settings}
            isDesktop={isDesktop}
            collectorState={collectorState}
            onRefreshData={handleRefreshData}
          />
        ) : (
          <ConfigPanel
            settings={settings}
            setSettings={setSettings}
            isDesktop={isDesktop}
            updateState={updateState}
          />
        )}
      </main>

      <footer className="border-t border-[#1a1917]/8 bg-[#fdfcf9] py-4 mt-8">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#78736a]">
          <span>Sonar Caju · Orla de Atalaia, Aracaju</span>
          <span className="font-mono-num">
            {isDesktop ? 'Modo desktop local' : 'Edição web'} · observações por data exata
          </span>
        </div>
      </footer>
    </div>
  );
}
