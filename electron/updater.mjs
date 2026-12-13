// Verificação e download de atualizações do Sonar Caju via GitHub Releases.
// Projetado para funcionar com segurança em aplicativos Windows sem certificado pago:
// detecta novas versões, notifica o usuário, baixa o instalador com progresso e abre o
// assistente preservando o banco SQLite local (userData/sonar.db).
import { createWriteStream, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const CHECK_STARTUP_MS = 15 * 1000;
const CHECK_INTERVAL_MS = 6 * 3600 * 1000;

export function parseSemver(raw) {
  const m = String(raw || '')
    .trim()
    .replace(/^v/i, '')
    .match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function isNewerVersion(latest, current) {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

export function pickWindowsInstallerAsset(assets = []) {
  if (!Array.isArray(assets)) return null;
  const valid = assets.filter(
    (a) => a && typeof a.name === 'string' && typeof a.browser_download_url === 'string'
  );
  const setup = valid.find(
    (a) => /setup/i.test(a.name) && /\.exe$/i.test(a.name) && !/uninstaller/i.test(a.name)
  );
  const fallbackExe = valid.find(
    (a) => /\.exe$/i.test(a.name) && !/portable|uninstaller/i.test(a.name)
  );
  const chosen = setup || fallbackExe || null;
  if (!chosen) return null;
  return {
    name: chosen.name,
    url: chosen.browser_download_url,
    size: Number(chosen.size) || null
  };
}

export async function fetchLatestRelease({
  repoOwner = 'bdsromulo',
  repoName = 'Sonar-AJU',
  currentVersion = '1.0.0',
  apiBaseUrl = 'https://api.github.com',
  fetchImpl = fetch
} = {}) {
  const url = `${apiBaseUrl.replace(/\/+$/, '')}/repos/${repoOwner}/${repoName}/releases/latest`;
  const res = await fetchImpl(url, {
    headers: {
      accept: 'application/vnd.github+json',
      'user-agent': `SonarCaju-Desktop/${currentVersion}`
    }
  });
  if (res.status === 404) {
    return { available: false, currentVersion, latestVersion: currentVersion, noReleases: true };
  }
  if (!res.ok) {
    throw new Error(`GitHub respondeu ${res.status}`);
  }
  const data = await res.json();
  if (data.draft || data.prerelease) {
    return { available: false, currentVersion, latestVersion: currentVersion };
  }
  const latestVersion = String(data.tag_name || data.name || '').replace(/^v/i, '');
  const available = isNewerVersion(latestVersion, currentVersion);
  const asset = pickWindowsInstallerAsset(data.assets);
  return {
    available,
    currentVersion,
    latestVersion: latestVersion || currentVersion,
    releaseUrl: data.html_url || `https://github.com/${repoOwner}/${repoName}/releases/latest`,
    releaseNotes: String(data.body || '').slice(0, 1200),
    publishedAt: data.published_at || null,
    asset
  };
}

export async function downloadFileWithProgress({
  url,
  destPath,
  onProgress,
  fetchImpl = fetch
}) {
  mkdirSync(dirname(destPath), { recursive: true });
  const partPath = `${destPath}.part`;
  try {
    const res = await fetchImpl(url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`Falha no download (HTTP ${res.status})`);
    const totalBytes = Number(res.headers.get('content-length')) || 0;
    let receivedBytes = 0;

    const webStream = res.body;
    if (!webStream) throw new Error('Resposta de download vazia');

    const nodeStream = Readable.fromWeb(webStream);
    nodeStream.on('data', (chunk) => {
      receivedBytes += chunk.length;
      if (typeof onProgress === 'function') {
        const percent = totalBytes > 0 ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : null;
        onProgress({ receivedBytes, totalBytes, percent });
      }
    });

    await pipeline(nodeStream, createWriteStream(partPath));
    renameSync(partPath, destPath);
    return { destPath, bytes: receivedBytes };
  } catch (err) {
    try {
      rmSync(partPath, { force: true });
    } catch {
      // ignora erro de limpeza
    }
    throw err;
  }
}

export function createUpdateManager({
  currentVersion,
  repoOwner = 'bdsromulo',
  repoName = 'Sonar-AJU',
  apiBaseUrl = 'https://api.github.com',
  downloadsDir,
  fetchImpl = fetch,
  onStateChange,
  onNotifyAvailable,
  openExternal,
  openInstaller,
  quitApp,
  startupDelayMs = CHECK_STARTUP_MS,
  intervalMs = CHECK_INTERVAL_MS
}) {
  let startupTimer = null;
  let intervalTimer = null;
  let notifiedVersion = null;
  let checking = false;
  let downloading = false;

  const state = {
    status: 'idle', // idle | checking | up-to-date | available | downloading | ready | error
    currentVersion,
    latestVersion: currentVersion,
    releaseUrl: `https://github.com/${repoOwner}/${repoName}/releases/latest`,
    releaseNotes: '',
    publishedAt: null,
    asset: null,
    progress: 0,
    receivedBytes: 0,
    totalBytes: 0,
    downloadedPath: null,
    lastCheckedAt: null,
    dismissedVersion: null,
    error: null
  };

  function emit() {
    if (typeof onStateChange === 'function') {
      onStateChange({ ...state, asset: state.asset ? { ...state.asset } : null });
    }
  }

  async function checkNow({ manual = false } = {}) {
    if (checking || downloading) return { ...state };
    checking = true;
    state.error = null;
    if (manual || state.status === 'idle' || state.status === 'error') {
      state.status = 'checking';
      emit();
    }
    try {
      const info = await fetchLatestRelease({
        repoOwner,
        repoName,
        currentVersion,
        apiBaseUrl,
        fetchImpl
      });
      state.lastCheckedAt = new Date().toISOString();
      state.latestVersion = info.latestVersion;
      state.releaseUrl = info.releaseUrl || state.releaseUrl;
      state.releaseNotes = info.releaseNotes || '';
      state.publishedAt = info.publishedAt || null;
      state.asset = info.asset || null;

      if (info.available) {
        state.status = 'available';
        emit();
        if (notifiedVersion !== info.latestVersion) {
          notifiedVersion = info.latestVersion;
          if (typeof onNotifyAvailable === 'function') {
            onNotifyAvailable({ ...state });
          }
        }
      } else {
        state.status = 'up-to-date';
        emit();
      }
    } catch (err) {
      state.lastCheckedAt = new Date().toISOString();
      // Em verificações automáticas silenciosas, não alarma se o PC estiver offline.
      if (manual) {
        state.status = 'error';
        state.error = err?.message || 'Não foi possível verificar atualizações';
      } else if (state.status === 'checking') {
        state.status = 'idle';
      }
      emit();
    } finally {
      checking = false;
    }
    return { ...state };
  }

  async function downloadAndInstall() {
    if (downloading) return { ...state };
    if (!state.asset?.url) {
      if (typeof openExternal === 'function') openExternal(state.releaseUrl);
      return { ...state, openedBrowser: true };
    }
    downloading = true;
    state.status = 'downloading';
    state.progress = 0;
    state.receivedBytes = 0;
    state.totalBytes = state.asset.size || 0;
    state.error = null;
    emit();

    const safeName = state.asset.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const destPath = join(downloadsDir, safeName);

    try {
      await downloadFileWithProgress({
        url: state.asset.url,
        destPath,
        fetchImpl,
        onProgress: ({ receivedBytes, totalBytes, percent }) => {
          state.receivedBytes = receivedBytes;
          state.totalBytes = totalBytes;
          state.progress = percent ?? state.progress;
          emit();
        }
      });
      state.status = 'ready';
      state.progress = 100;
      state.downloadedPath = destPath;
      emit();

      if (typeof openInstaller === 'function') {
        await openInstaller(destPath);
      }
      if (typeof quitApp === 'function') {
        setTimeout(() => quitApp(), 800);
      }
      return { ...state };
    } catch (err) {
      state.status = 'error';
      state.error = err?.message || 'Erro ao baixar atualização';
      emit();
      return { ...state };
    } finally {
      downloading = false;
    }
  }

  return {
    start() {
      clearTimeout(startupTimer);
      clearInterval(intervalTimer);
      startupTimer = setTimeout(() => {
        checkNow({ manual: false }).catch(() => {});
        intervalTimer = setInterval(() => {
          checkNow({ manual: false }).catch(() => {});
        }, intervalMs);
      }, startupDelayMs);
    },
    checkNow,
    downloadAndInstall,
    dismiss() {
      state.dismissedVersion = state.latestVersion;
      emit();
      return { ...state };
    },
    getState() {
      return { ...state, asset: state.asset ? { ...state.asset } : null };
    },
    stop() {
      clearTimeout(startupTimer);
      clearInterval(intervalTimer);
      startupTimer = null;
      intervalTimer = null;
    }
  };
}
