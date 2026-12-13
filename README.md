# Sonar Caju — Inteligência de preços de temporada (Orla de Aracaju)

O **Sonar Caju** ajuda a precificar uma hospedagem de temporada na **Orla de Atalaia /
Aracaju - SE** comparando, para **datas exatas**, o orçamento real dos concorrentes do
**Airbnb** e do **Booking.com** — em mapa, com KPIs (mediana da orla, meta Arcus 50%) e
simulação do seu próprio preço.

## Aplicativo Desktop (coleta local em segundo plano)

Em vez de depender de uma VPS externa, o Sonar Caju pode rodar como **aplicativo desktop
para Windows** (distribuído via **GitHub Releases**):

- **Motor local embutido:** roda banco SQLite (`userData/sonar.db`), fila de coleta e
  extração diretamente no computador do usuário, sem configuração manual de servidor ou token.
- **Segundo plano não intrusivo:** inicia minimizado na bandeja do sistema ao ligar o
  computador, aguarda a inicialização assentar e coleta em modo invisível (`headless`) usando
  o Microsoft Edge ou Google Chrome já instalados no Windows — sem abrir janelas nem
  atrapalhar o uso normal do computador.
- **Baixo consumo:** o navegador headless fecha automaticamente após 3 minutos ocioso
  (voltando a 0 MB de RAM) e respeita ritmo humano + teto diário configurável.
- **Sem risco para as contas:** a coleta é sempre deslogada, em contexto efêmero, e nunca
  roda pelo GitHub Actions.

## Como gerar um Release no GitHub

Crie e envie uma tag semântica `v*` (por exemplo `v1.0.0`):

```powershell
git tag v1.0.0
git push origin v1.0.0
```

O workflow `.github/workflows/release-desktop.yml` compila e publica automaticamente no
GitHub Releases o instalador (`Sonar-Caju-Setup-<versao>.exe`) e o executável portável
(`Sonar-Caju-Portable-<versao>.exe`).

## Guia do gestor

O tutorial ilustrado de uso está em
[`output/pdf/tutorial-sonar-caju.pdf`](output/pdf/tutorial-sonar-caju.pdf). O PDF pode ser
regenerado com `scripts/manual/gerar_tutorial.py` usando Python com ReportLab e Pillow.

## Rodar localmente

```powershell
npm install
npm run dev            # site em http://localhost:5173/Sonar-AJU/
npm run desktop        # abre o aplicativo desktop Electron com motor local
npm run desktop:dist   # gera instalador NSIS + executável portável em release/
npm run server         # API local isolada (opcional)
npm run worker         # worker de coleta isolado (opcional)
npm run coletar -- --dry-run   # coletor em lote (ver scripts/coletor/README.md)
```

Antes de commitar: `npm run build`, `npm run lint` e `npm test`.

## Estrutura

| Pasta | O quê |
|---|---|
| `src/` | Interface (React 19 + Vite 8 + Tailwind v4 + Leaflet), compartilhada entre site e desktop |
| `electron/` | Aplicativo desktop Electron: motor SQLite local, coletor silencioso, bandeja e preload |
| `data/` | Registro de imóveis, observações e calendário (semente/backup) |
| `server/` | API + fila + SQLite (`node:http` + `node:sqlite`, sem dependências npm) |
| `scripts/coletor/` | Extração Playwright, worker sob demanda, calendário e enriquecimento |
| `tools/coletor/` | Bookmarklet do coletor manual |
| `deploy/` | Instalação opcional em VPS (systemd, Caddy) |
| `docs/arquitetura/` | Decisões e planos |
