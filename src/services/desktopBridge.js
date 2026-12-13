// Ponte opcional para o aplicativo desktop Electron.
// No site (GitHub Pages), window.sonarDesktop não existe e todas as funções degradam com segurança.

export function getDesktopBridge() {
  if (typeof window === 'undefined') return null;
  return window.sonarDesktop || null;
}

export function isDesktopApp() {
  return Boolean(getDesktopBridge());
}

export const GITHUB_RELEASES_URL = 'https://github.com/bdsromulo/Sonar-AJU/releases/latest';
