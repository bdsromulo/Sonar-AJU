# 📡 Sonar Caju — Inteligência de preços de temporada (Orla de Aracaju)

[![React + Vite](https://img.shields.io/badge/React%2019-Vite%208-cyan)](https://vitejs.dev/)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind%20CSS-v4-38bdf8)](https://tailwindcss.com/)
[![Leaflet Maps](https://img.shields.io/badge/Maps-Leaflet-10b981)](https://leafletjs.com/)

O **Sonar Caju** ajuda a precificar uma hospedagem de temporada na **Orla de Atalaia /
Aracaju - SE** comparando, para **datas exatas**, o orçamento real dos concorrentes do
**Airbnb** e do **Booking.com** — em mapa, com KPIs (mediana da orla, meta Arcus 50%) e
simulação do seu próprio preço.

## Guia do gestor

O tutorial ilustrado de configuração e uso está em
[`output/pdf/tutorial-sonar-caju.pdf`](output/pdf/tutorial-sonar-caju.pdf). Ele explica tokens,
consulta, indicadores, coleta, fallbacks e limitações. O PDF pode ser regenerado com
`scripts/manual/gerar_tutorial.py` usando Python com ReportLab e Pillow.

## Como funciona

- **Observações de preço:** cada coleta registra o orçamento que a plataforma mostra para
  uma consulta exata (datas, hóspedes, pets). Formato em [`data/DATA_MODEL.md`](data/DATA_MODEL.md).
- **Simulador:** o gestor escolhe datas e hóspedes; o painel mostra os comparáveis, a
  mediana da orla e a meta Arcus.
- **Abrir oferta:** cada anúncio exibido pode ser aberto no Airbnb/Booking com as datas,
  hóspedes, pets e moeda do simulador já preenchidos. O clique não dispara nova coleta.
- **Coleta sob demanda (em implantação):** uma API numa VPS recebe a consulta e um worker
  Playwright busca os preços exatos daquelas datas. Detalhes em
  [`docs/arquitetura/2026-09-13-backend-coleta-sob-demanda.md`](docs/arquitetura/2026-09-13-backend-coleta-sob-demanda.md).
- **Sem risco para as contas:** a coleta é sempre deslogada, em ritmo humano, e nunca pelo
  GitHub Actions.

## Rodar localmente

```powershell
npm install
npm run dev          # front em http://localhost:5173/Sonar-AJU/
npm run server       # API local (opcional)
npm run worker       # worker de coleta (opcional; precisa da API)
npm run coletar -- --dry-run   # coletor em lote (ver scripts/coletor/README.md)
```

Antes de commitar: `npm run build`, `npm run lint` e `npm test`.

## Estrutura

| Pasta | O quê |
|---|---|
| `src/` | Front (React + Vite + Tailwind v4 + Leaflet), publicado no GitHub Pages |
| `data/` | Registro de imóveis, observações e calendário (semente/backup) |
| `server/` | API + fila + SQLite (Node, sem dependências) |
| `scripts/coletor/` | Coletor em lote, worker sob demanda, calendário e enriquecimento |
| `tools/coletor/` | Bookmarklet do coletor manual |
| `deploy/` | Instalação na VPS (systemd, Caddy) |
| `docs/arquitetura/` | Decisões e planos |

`ESTADO_ATUAL_E_HANDOFF.md` e `REPOSITORIO.md` descrevem a fase inicial (jul/2026) e são
mantidos só como histórico.
