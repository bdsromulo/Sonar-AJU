import React from 'react';
import { Map, Activity, SlidersHorizontal, Download } from 'lucide-react';
import { GITHUB_RELEASES_URL } from '../services/desktopBridge';

function BrandMark() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="flex-shrink-0"
    >
      <rect width="64" height="64" rx="14" fill="#0F6B6E" />
      <circle cx="32" cy="32" r="20" stroke="#F6F4EF" strokeOpacity="0.34" strokeWidth="3" />
      <circle cx="32" cy="32" r="12" stroke="#F6F4EF" strokeOpacity="0.66" strokeWidth="3" />
      <path d="M32 32L46 18" stroke="#F6F4EF" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="32" r="4" fill="#F6F4EF" />
    </svg>
  );
}

function CollectorStatusPill({ collectorState, onClick }) {
  if (!collectorState) return null;
  const { status, queue, currentListing } = collectorState;
  const isRunning = status === 'collecting' || (queue?.running ?? 0) > 0;
  const isPaused = status === 'paused';
  const isBlocked = status === 'blocked';
  const pending = (queue?.pending ?? 0) + (queue?.running ?? 0);

  let dotClass = 'bg-[#1d7a4f]';
  let label = 'Segundo plano ativo';
  if (isRunning) {
    dotClass = 'bg-[#0f6b6e] animate-live-dot';
    label = currentListing
      ? `Coletando · ${pending} restante${pending > 1 ? 's' : ''}`
      : `Coletando (${pending} na fila)`;
  } else if (isPaused) {
    dotClass = 'bg-[#9a5f14]';
    label = 'Coleta pausada';
  } else if (isBlocked) {
    dotClass = 'bg-[#b84038]';
    label = 'Pausa de proteção';
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="hidden sm:inline-flex items-center gap-2 h-8 px-3 rounded-[8px] bg-[#eeebe3] border border-[#1a1917]/10 text-[12px] text-[#59554d] hover:text-[#1a1917] hover:border-[#1a1917]/20 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f6b6e]"
      title="Abrir painel do coletor em segundo plano"
    >
      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dotClass}`} />
      <span className="font-mono-num">{label}</span>
    </button>
  );
}

export default function Navbar({ activeTab, setActiveTab, isDesktop, collectorState }) {
  const tabs = [
    { id: 'dashboard', label: 'Simulador', icon: Map },
    { id: 'coletor', label: isDesktop ? 'Segundo plano' : 'Coletor', icon: Activity },
    { id: 'config', label: 'Configuração', icon: SlidersHorizontal }
  ];

  return (
    <header className="sticky top-0 z-40 h-14 bg-[#fdfcf9]/95 backdrop-blur-sm border-b border-[#1a1917]/10">
      <div className="max-w-[1440px] h-full mx-auto px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <BrandMark />
          <div className="flex items-baseline gap-2.5 min-w-0">
            <span className="text-[16px] font-semibold text-[#1a1917] leading-none whitespace-nowrap">
              Sonar Caju
            </span>
            <span className="hidden md:inline text-[13px] text-[#78736a] truncate">
              Orla de Atalaia, Aracaju
            </span>
          </div>
        </div>

        <nav className="flex items-center gap-1 bg-[#eeebe3] p-1 rounded-[10px] border border-[#1a1917]/8" aria-label="Navegação principal">
          {tabs.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`h-8 px-3 rounded-[7px] text-[13px] font-medium inline-flex items-center gap-2 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f6b6e] ${
                  active
                    ? 'bg-[#fdfcf9] text-[#1a1917] border border-[#1a1917]/10 shadow-[0_1px_2px_rgba(26,25,23,0.05)]'
                    : 'text-[#59554d] hover:text-[#1a1917] border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 text-current" strokeWidth={1.5} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          {isDesktop ? (
            <CollectorStatusPill
              collectorState={collectorState}
              onClick={() => setActiveTab('coletor')}
            />
          ) : (
            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center gap-2 h-8 px-3 rounded-[8px] bg-[#fdfcf9] border border-[#1a1917]/14 text-[13px] font-medium text-[#1a1917] hover:bg-[#eeebe3] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f6b6e]"
            >
              <Download className="w-4 h-4 text-[#59554d]" strokeWidth={1.5} />
              <span>App desktop</span>
            </a>
          )}
        </div>
      </div>
    </header>
  );
}
