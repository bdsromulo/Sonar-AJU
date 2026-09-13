# CLAUDE.md — Regras e Contexto do Projeto Sonar

> Este arquivo é lido automaticamente por qualquer IA/assistente que trabalhe neste
> repositório. As regras abaixo valem para **todo o projeto**, não apenas para uma sessão.

## 🚫 Regra 1 — Nenhuma atribuição de IA (INEGOCIÁVEL)

Nenhuma inteligência artificial (Claude, Antigravity, Copilot, ou qualquer outra) deve,
em hipótese alguma:

- Adicionar-se como **contributor**, **co-author** ou **author** em commits.
- Incluir linhas do tipo `Co-Authored-By:`, `Generated with ...`, `🤖 ...` ou similares
  em mensagens de commit, PRs, tags, ou qualquer metadado do Git.
- Se creditar em arquivos de código, documentação, `package.json`, README ou comentários.

Todos os commits devem sair **exclusivamente** em nome do autor humano do projeto
(`Rômulo Silva <romulo.supersons@gmail.com>`). A configuração `.claude/settings.json`
já força `includeCoAuthoredBy: false`; mantenha assim. Se encontrar qualquer atribuição
de IA no histórico ou em arquivos, remova.

## 📍 Regra 2 — Local de trabalho

O trabalho vive em um **clone local em disco NTFS** — nunca em pasta sincronizada:

- PC atual: `C:\Users\Rômulo\Desktop\Códigos\SonarAJU`
- PC anterior: `C:\Users\Rômulo Silva\Desktop\Códigos\sonar_aju`

- **NÃO** trabalhar, editar, rodar `npm`, ou versionar dentro do Google Drive
  (`I:\Meu Drive\Sonar Caju`). O Google Drive File Stream trava descritores de arquivo
  (`EBADF`) e conflita com o hot-reload do Vite.
- A fonte de verdade é o **GitHub**: `https://github.com/bdsromulo/Sonar-AJU.git`.
  Tudo deve estar sincronizado lá.

## 🎯 Sobre o projeto

Portal web (SPA) de inteligência de mercado para precificação de aluguéis de temporada na
Orla de Aracaju/SE (Atalaia). Compara concorrentes do Airbnb/Booking em mapa interativo,
com KPIs de precificação para datas exatas simuladas pelo gestor.

- **Front:** estático no **GitHub Pages** (gratuito).
- **Backend (em implantação, set/2026):** VPS Hostinger KVM 1 com API + fila de coleta +
  SQLite, e um worker Playwright que coleta o orçamento exato **sob demanda**.
  Arquitetura e decisões: [`docs/arquitetura/2026-09-13-backend-coleta-sob-demanda.md`](docs/arquitetura/2026-09-13-backend-coleta-sob-demanda.md).
- Sem backend configurado, o front usa os JSON embutidos no build (`data/*.json`).

**Requisito crítico:** o sistema NUNCA pode arriscar bloqueio das contas de
Airbnb/Booking do dono. Coleta é sempre **deslogada**, em **ritmo humano**, e **nunca**
via GitHub Actions (IP de datacenter do GitHub é bloqueado). O worker roda na VPS ou numa
máquina com IP residencial, conforme o teste de fumaça do IP.

### Stack
- Vite 8 + React 19 + Tailwind CSS **v4** (usar `@import "tailwindcss";`, não a sintaxe v3)
- Leaflet / react-leaflet (mapa)
- lucide-react para ícones (⚠️ ícones de marca como `Github` foram removidos; use `GitBranch`)
- Servidor: Node ≥ 22.13, **sem dependências npm** (`node:http` + `node:sqlite`) — `server/`
- Coleta: Playwright/Chromium — `scripts/coletor/`
- Infra: Ubuntu 24.04 LTS, systemd, Caddy (HTTPS) — `deploy/`

### Rodar localmente
```powershell
npm install
npm run dev        # front
npm run server     # API local (ver server/config.js para variáveis)
npm run worker     # worker de coleta apontando para a API
```

### Antes de commitar
```powershell
npm run build   # precisa passar sem erros
npm run lint
npm test
```

## 🗺️ Estado / roadmap (atualizado em set/2026)

`ESTADO_ATUAL_E_HANDOFF.md` e `REPOSITORIO.md` são **históricos** (fase inicial, jul/2026).
Direção vigente:

- **Unidade de dado = observação de preço**: (imóvel, check-in/out exatos, hóspedes, pets)
  → preço total com breakdown. Append-only, com histórico. Formato em `data/DATA_MODEL.md`.
- **Temporadas não existem na UI** — o gestor simula datas exatas no **Simulador**
  (`src/components/Simulador.jsx`), que é o front vigente.
- **Coleta sob demanda**: o Simulador pede à API o orçamento das datas escolhidas; a API
  reaproveita observações frescas (< 7 dias; após 10 dias o site avisa que o dado envelheceu) e enfileira o resto para o worker.
- Coletor em lote (`npm run coletar`) e bookmarklet continuam válidos para coletas manuais.
- **Extração (set/2026):** URLs sempre forçam BRL; Booking usa o valor rotulado "Preço"
  (a célula também mostra a diária); Airbnb resolve disponibilidade pelo calendário que a
  própria página carrega. Interpretação em funções puras testadas (`scripts/coletor/extract.mjs`).
  Observações antigas do Booking coletadas com o layout novo podem ter a diária no lugar do total.
