import React from 'react';
import { Download, RefreshCw, AlertTriangle, X, CheckCircle2 } from 'lucide-react';
import { getDesktopBridge } from '../services/desktopBridge';

function fmtMB(bytes) {
  if (!bytes || bytes <= 0) return null;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function UpdateBanner({ updateState }) {
  const bridge = getDesktopBridge();
  if (!bridge || !updateState) return null;

  const { status, latestVersion, dismissedVersion, progress, receivedBytes, totalBytes, error } =
    updateState;

  if (status === 'available' && dismissedVersion === latestVersion) return null;
  if (!['available', 'downloading', 'ready', 'error'].includes(status)) return null;

  const isDownloading = status === 'downloading';
  const isReady = status === 'ready';
  const isError = status === 'error';

  return (
    <div
      role="status"
      className={`mb-4 rounded-[10px] border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
        isError
          ? 'border-[#b84038]/25 bg-[#b84038]/7 text-[#1a1917]'
          : 'border-[#0f6b6e]/28 bg-[#0f6b6e]/7 text-[#1a1917]'
      }`}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2 text-[13px] font-medium">
          {isDownloading ? (
            <RefreshCw className="w-4 h-4 text-[#0f6b6e] animate-spin flex-shrink-0" strokeWidth={1.5} />
          ) : isReady ? (
            <CheckCircle2 className="w-4 h-4 text-[#1d7a4f] flex-shrink-0" strokeWidth={1.5} />
          ) : isError ? (
            <AlertTriangle className="w-4 h-4 text-[#b84038] flex-shrink-0" strokeWidth={1.5} />
          ) : (
            <Download className="w-4 h-4 text-[#0f6b6e] flex-shrink-0" strokeWidth={1.5} />
          )}

          <span>
            {isDownloading
              ? `Baixando Sonar Caju v${latestVersion}`
              : isReady
                ? `Instalador v${latestVersion} baixado — abrindo assistente`
                : isError
                  ? `Falha na atualização: ${error}`
                  : `Nova versão v${latestVersion} disponível`}
          </span>
        </div>

        {isDownloading ? (
          <div className="flex items-center gap-3 max-w-md">
            <div className="flex-1 h-1.5 rounded-full bg-[#1a1917]/12 overflow-hidden">
              <div
                className="h-full bg-[#0f6b6e] transition-[width] duration-150"
                style={{ width: `${Math.max(4, progress || 0)}%` }}
              />
            </div>
            <span className="text-[12px] font-mono-num text-[#59554d] flex-shrink-0">
              {progress || 0}%
              {fmtMB(receivedBytes) && fmtMB(totalBytes)
                ? ` · ${fmtMB(receivedBytes)} / ${fmtMB(totalBytes)}`
                : ''}
            </span>
          </div>
        ) : (
          !isError && (
            <div className="text-[12px] text-[#59554d]">
              {isReady
                ? 'O aplicativo será fechado para concluir a atualização preservando o banco local'
                : 'Atualize em 1 clique — suas observações salvas e preferências ficam preservadas'}
            </div>
          )
        )}
      </div>

      <div className="flex items-center gap-2 flex-shrink-0">
        {status === 'available' && (
          <>
            <button
              type="button"
              onClick={() => bridge.downloadUpdate().catch(() => {})}
              className="h-8 px-3.5 rounded-[8px] bg-[#0f6b6e] text-[#fdfcf9] text-[12px] font-medium hover:bg-[#0b5659] transition-colors duration-150"
            >
              Baixar e instalar
            </button>
            <button
              type="button"
              onClick={() => bridge.dismissUpdate().catch(() => {})}
              className="h-8 px-2.5 rounded-[8px] text-[12px] text-[#59554d] hover:text-[#1a1917] hover:bg-[#eeebe3] transition-colors duration-150"
              aria-label="Lembrar depois"
            >
              Depois
            </button>
          </>
        )}
        {isError && (
          <>
            <button
              type="button"
              onClick={() => bridge.checkForUpdates().catch(() => {})}
              className="h-8 px-3 rounded-[8px] border border-[#1a1917]/14 bg-[#fdfcf9] text-[12px] font-medium text-[#1a1917] hover:bg-[#eeebe3] transition-colors duration-150"
            >
              Tentar novamente
            </button>
            <button
              type="button"
              onClick={() => bridge.dismissUpdate().catch(() => {})}
              className="h-8 w-8 rounded-[8px] inline-flex items-center justify-center text-[#59554d] hover:text-[#1a1917]"
              aria-label="Fechar aviso"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
