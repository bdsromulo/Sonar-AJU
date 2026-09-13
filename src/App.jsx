import React, { useEffect, useState } from 'react';
import Navbar from './components/Navbar';
import Simulador from './components/Simulador';
import ColetorPanel from './components/ColetorPanel';
import ConfigPanel from './components/ConfigPanel';
import { getSettings } from './services/dataService';
import { isApiConfigured, fetchListings, fetchObservations } from './services/apiClient';
import { setMarketData } from './services/marketData';

export default function App() {
  const [settings, setSettings] = useState(getSettings());
  const [activeTab, setActiveTab] = useState('dashboard'); // 'dashboard' | 'coletor' | 'config'
  const [apiState, setApiState] = useState(null); // null (sem API) | { ok, msg }

  // Com API configurada, troca os dados embutidos no build pelos dados vivos do servidor.
  useEffect(() => {
    if (!isApiConfigured(settings)) {
      setApiState(null);
      return;
    }
    let cancelled = false;
    Promise.all([fetchListings(settings), fetchObservations(settings)])
      .then(([listings, observations]) => {
        if (cancelled) return;
        setMarketData({ listings, observations });
        setApiState({ ok: true, msg: `dados ao vivo da API · ${observations.length} observações` });
      })
      .catch((err) => {
        if (!cancelled) setApiState({ ok: false, msg: `API indisponível (${err.message}) — usando os dados embutidos no site` });
      });
    return () => { cancelled = true; };
  }, [settings]);

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col selection:bg-cyan-500 selection:text-slate-950">
      <Navbar activeTab={activeTab} setActiveTab={setActiveTab} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {apiState && (
          <div className={`mb-4 text-[11px] ${apiState.ok ? 'text-emerald-400/80' : 'text-amber-400'}`}>
            {apiState.ok ? '● ' : '⚠ '}{apiState.msg}
          </div>
        )}
        {activeTab === 'dashboard' ? (
          <Simulador />
        ) : activeTab === 'coletor' ? (
          <div className="animate-fadeIn">
            <ColetorPanel settings={settings} />
          </div>
        ) : (
          <div className="animate-fadeIn">
            <ConfigPanel settings={settings} setSettings={setSettings} />
          </div>
        )}
      </main>

      <footer className="border-t border-slate-900 bg-slate-950/80 py-6 mt-12">
        <div className="max-w-7xl mx-auto px-4 text-center text-xs text-slate-500 space-y-1">
          <p className="font-semibold text-slate-400">
            📡 Sonar Caju &copy; {new Date().getFullYear()} &mdash; Inteligência de Aluguéis de Temporada
          </p>
          <p>Orla de Aracaju / SE &bull; dados por observação de preço (data exata, hóspedes, pets).</p>
        </div>
      </footer>
    </div>
  );
}
