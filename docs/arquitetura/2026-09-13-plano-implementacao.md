# Plano de implementação — Backend de coleta sob demanda

**Objetivo:** API + fila + worker para coletar o orçamento exato das datas simuladas, sob
demanda, e integrar ao Simulador.

**Arquitetura:** ver [2026-09-13-backend-coleta-sob-demanda.md](2026-09-13-backend-coleta-sob-demanda.md).
Servidor Node sem dependências (`node:http` + `node:sqlite`); worker Playwright que só fala
HTTP com a API; front no GitHub Pages com fallback para os JSON embutidos.

**Stack:** Node ≥ 22.13, `node:test`, Playwright (já em devDependencies), React 19, Caddy, systemd.

## Restrições globais

- Nenhuma dependência npm nova no servidor. `package-lock.json` não muda.
- Nenhuma atribuição de IA em commits, código ou docs (CLAUDE.md, Regra 1).
- Nunca coletar a partir do GitHub Actions.
- Ritmo humano no worker: 4–8 s entre consultas; teto diário padrão 400.
- Formato de observação = `data/DATA_MODEL.md`.
- `npm run build`, `npm run lint` e `npm test` passam antes de cada commit.

## Estrutura de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `server/query.js` | Validar/normalizar consulta; chave canônica da consulta |
| `server/db.js` | Schema SQLite; gravar/ler observações; importar semente |
| `server/queue.js` | Jobs e tarefas: dedupe, claim com lease, tentativas, teto diário |
| `server/app.js` | Rotas HTTP, auth por token, CORS, JSON |
| `server/config.js` | Leitura das variáveis de ambiente |
| `server/index.js` | Entrada: abre banco, semeia, sobe HTTP |
| `server/test/*.test.js` | Testes `node:test` |
| `scripts/coletor/collect.mjs` | Abrir navegador; visitar 1 imóvel+consulta; detectar bloqueio |
| `scripts/coletor/worker-core.mjs` | Cliente da API + loop do worker (testável, sem navegador) |
| `scripts/coletor/worker.mjs` | CLI do worker (ciclo de vida do Chromium) |
| `scripts/coletor/coletar.mjs` | Passa a usar `collect.mjs`; ganha `--no-save` |
| `deploy/*` | `setup-vps.sh`, units systemd, `Caddyfile`, `sonar.env.example`, README |
| `src/services/apiClient.js` | Chamadas do front à API |
| `src/services/marketData.js` | Dados mutáveis (API ou embutidos); observação exata mais recente |
| `src/components/Simulador.jsx` | Botão "Buscar preços reais" + progresso |
| `src/components/ConfigPanel.jsx` | URL da API + token do gestor |

## Interfaces (nomes travados)

```js
// server/query.js
normalizeQuery(input, { today }) // -> { ok: true, query } | { ok: false, error }
// query = { checkin, checkout, adults, children, infants, pets }
queryKey(query)                   // -> "checkin|checkout|adults|children|infants|pets"

// server/db.js
openDb(path = ':memory:')                          // -> DatabaseSync com schema
insertObservation(db, obs)                         // -> obs (gera id se faltar; ignora id repetido)
importObservations(db, list)                       // -> { inserted, skipped }
listObservations(db, { checkin, checkout, listingId, ids }) // -> obs[] (collectedAt asc)
findFreshObservation(db, listingId, query, sinceIso)  // -> obs | null
countObservations(db)                              // -> number

// server/queue.js
createQueue(db, { dailyLimit, leaseMs, maxAttempts, now })
  .createJob(query, listingIds)       // -> { jobId, queued, reused }  (lança QuotaError)
  .claim(workerId)                    // -> { id, listingId, query, attempts } | null
  .complete(taskId, observationId)
  .fail(taskId, reason, { retry })
  .jobStatus(jobId)                   // -> { jobId, query, total, done, failed, pending, running, observationIds } | null
  .stats()                            // -> { pending, running, usedToday, dailyLimit }

// server/app.js
createApp({ db, queue, listings, config, now }) // -> (req, res) => void
// config = { apiToken, workerToken, corsOrigins: string[], freshHours }

// scripts/coletor/collect.mjs
launchBrowser({ headful })             // -> { page, close }
collectOne(page, listing, query)       // -> { blocked, httpStatus, available, price, raw }

// scripts/coletor/worker-core.mjs
createApiClient({ baseUrl, token, fetchImpl })  // -> { claim, sendResult, sendFail }
runWorker({ api, collect, workerId, sleep, once, log, pauseMs, idleMs, blockThreshold, blockPauseMs })
```

## Tarefas

### Tarefa 1 — Documentação das decisões
Spec + este plano; `CLAUDE.md`, `README.md`, `data/DATA_MODEL.md` e avisos de documento
histórico em `ESTADO_ATUAL_E_HANDOFF.md` / `REPOSITORIO.md`. Commit + push.

### Tarefa 2 — `server/query.js` + `server/db.js` (TDD)
Testes: datas inválidas/invertidas/passadas, > 30 noites, hóspedes fora de 1–16;
`queryKey` estável; `insertObservation` gera id e ignora duplicado; `findFreshObservation`
devolve a mais recente, ignora `available: null` e observações antigas; import da semente.

### Tarefa 3 — `server/queue.js` (TDD)
Testes: dedupe entre jobs; `claim` em ordem FIFO; lease vencido volta à fila; 3 falhas →
`failed`; `fail(..., { retry: false })` falha direto; teto diário lança `QuotaError`;
`jobStatus` conta estados.

### Tarefa 4 — `server/app.js` + `config.js` + `index.js` (TDD)
Testes com servidor real em porta efêmera: 401 sem token; worker não acessa `/api/*` e
vice-versa; `POST /api/quotes` devolve frescas + enfileira o resto; ciclo
claim → result → job concluído; CORS só para origens configuradas; 429 no teto.

### Tarefa 5 — Coleta compartilhada + worker
`collect.mjs` (detecção de bloqueio por HTTP 403/429 e texto de captcha), `worker-core.mjs`
com testes usando `collect` falso (resultado enviado; bloqueio → `fail(blocked)`; 3
bloqueios → pausa), `worker.mjs`, `coletar.mjs --no-save`. Validação ponta a ponta local:
API + worker `--once` com `collect` real contra 1 imóvel do Booking.

### Tarefa 6 — Deploy
`deploy/setup-vps.sh` idempotente, units, `Caddyfile`, `sonar.env.example`, `deploy/README.md`.
Validação: `bash -n` local; execução real quando a VPS estiver pronta.

### Tarefa 7 — Front
`apiClient.js`, `marketData.js` mutável (observação exata mais recente, preferindo mesmo nº
de hóspedes), Config com URL/token, botão no Simulador. Validação: build + lint + teste
manual com a API local.
