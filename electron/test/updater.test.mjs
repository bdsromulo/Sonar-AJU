import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  parseSemver,
  isNewerVersion,
  pickWindowsInstallerAsset,
  fetchLatestRelease,
  createUpdateManager
} from '../updater.mjs';

test('parseSemver e isNewerVersion comparam versões corretamente', () => {
  assert.deepEqual(parseSemver('v1.2.3'), [1, 2, 3]);
  assert.deepEqual(parseSemver('1.0.0'), [1, 0, 0]);
  assert.equal(parseSemver('invalida'), null);

  assert.equal(isNewerVersion('v1.0.1', '1.0.0'), true);
  assert.equal(isNewerVersion('1.1.0', '1.0.9'), true);
  assert.equal(isNewerVersion('2.0.0', '1.9.9'), true);
  assert.equal(isNewerVersion('v1.0.0', '1.0.0'), false);
  assert.equal(isNewerVersion('0.9.9', '1.0.0'), false);
});

test('pickWindowsInstallerAsset prioriza instalador Setup e ignora Portable/Uninstaller', () => {
  const asset = pickWindowsInstallerAsset([
    { name: 'Sonar-Caju-Portable-1.1.0.exe', browser_download_url: 'https://example.com/portable.exe', size: 100 },
    { name: 'Sonar-Caju-Setup-1.1.0.__uninstaller.exe', browser_download_url: 'https://example.com/un.exe', size: 10 },
    { name: 'Sonar-Caju-Setup-1.1.0.exe', browser_download_url: 'https://example.com/setup.exe', size: 200 },
    { name: 'latest.yml', browser_download_url: 'https://example.com/latest.yml', size: 5 }
  ]);
  assert.deepEqual(asset, {
    name: 'Sonar-Caju-Setup-1.1.0.exe',
    url: 'https://example.com/setup.exe',
    size: 200
  });
});

test('fetchLatestRelease trata 404 (sem releases) sem erro', async () => {
  const res = await fetchLatestRelease({
    currentVersion: '1.0.0',
    fetchImpl: async () => new Response('', { status: 404 })
  });
  assert.equal(res.available, false);
  assert.equal(res.noReleases, true);
});

test('createUpdateManager detecta versão nova, notifica uma vez e baixa instalador com progresso', async () => {
  const payload = Buffer.alloc(64 * 1024, 0x41);
  let serverUrl = '';
  const server = http.createServer((req, res) => {
    if (req.url === '/repos/bdsromulo/Sonar-AJU/releases/latest') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          tag_name: 'v1.1.0',
          html_url: 'https://github.com/bdsromulo/Sonar-AJU/releases/tag/v1.1.0',
          body: 'Melhorias no coletor',
          assets: [
            {
              name: 'Sonar-Caju-Setup-1.1.0.exe',
              browser_download_url: `${serverUrl}/download/Sonar-Caju-Setup-1.1.0.exe`,
              size: payload.length
            }
          ]
        })
      );
      return;
    }
    if (req.url === '/download/Sonar-Caju-Setup-1.1.0.exe') {
      res.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-length': String(payload.length)
      });
      res.end(payload);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  serverUrl = `http://127.0.0.1:${server.address().port}`;

  const dir = mkdtempSync(join(tmpdir(), 'sonar-upd-'));
  let notifications = 0;
  let openedPath = null;
  let quitCalled = false;

  const mgr = createUpdateManager({
    currentVersion: '1.0.0',
    apiBaseUrl: serverUrl,
    downloadsDir: dir,
    onNotifyAvailable: () => {
      notifications += 1;
    },
    openInstaller: async (p) => {
      openedPath = p;
    },
    quitApp: () => {
      quitCalled = true;
    }
  });

  try {
    const s1 = await mgr.checkNow({ manual: true });
    assert.equal(s1.status, 'available');
    assert.equal(s1.latestVersion, '1.1.0');
    assert.equal(notifications, 1);

    // Segunda checagem não duplica notificação do Windows para a mesma versão
    await mgr.checkNow({ manual: false });
    assert.equal(notifications, 1);

    const s2 = await mgr.downloadAndInstall();
    assert.equal(s2.status, 'ready');
    assert.equal(s2.progress, 100);
    assert.ok(openedPath && existsSync(openedPath));
    assert.equal(readFileSync(openedPath).length, payload.length);

    await new Promise((r) => setTimeout(r, 900));
    assert.equal(quitCalled, true);
  } finally {
    mgr.stop();
    await new Promise((r) => server.close(r));
    rmSync(dir, { recursive: true, force: true });
  }
});
