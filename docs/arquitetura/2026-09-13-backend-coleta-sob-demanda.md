# Backend de coleta sob demanda (VPS)

> **Status:** decidido em 13/09/2026 — implementação em andamento na branch
> `feat/backend-sob-demanda`. Pendente: teste de fumaça do IP da VPS (define onde o
> navegador roda — ver [Onde o navegador roda](#onde-o-navegador-roda-a-ou-b)).

## 1. Problema

O modelo de dados (observação de preço por data exata) está certo, mas a coleta não
acompanha o uso:

- **Datas simuladas quase sempre são estimadas.** Só há preço exato para as ~16 janelas
  coletadas; para qualquer outra data, `marketData.js` usa a observação com check-in mais
  próximo. A última coleta cheia é de 18/07/2026.
- **A extração do Airbnb falha mais do que acerta.** De 390 consultas ao Airbnb, 226
  voltaram sem preço — 207 com `reason: 'sem-datas-ou-indisponivel'` (a leitura por texto
  da página não distingue "ocupado" de "não carregou"). Booking: 15 falhas em 236.
- **A coleta depende do PC do Rômulo ligado** e de um commit manual do JSON.

## 2. Objetivo

O gestor escolhe datas/hóspedes no Simulador e clica **"Buscar preços reais"**. O sistema
coleta o orçamento exato daquela consulta em cada imóvel acompanhado, mostra os preços
conforme chegam, e guarda tudo como observações (append-only) reaproveitáveis.

**Fora de escopo:** varredura de descoberta, login em qualquer conta de plataforma,
paralelismo agressivo, LLM/agentes.

## 3. Decisões

| # | Decisão | Motivo |
|---|---|---|
| D1 | **VPS Hostinger KVM 1, plano mensal** (R$ 52,99/mês; 1 vCPU compartilhada, 4 GB RAM, 50 GB NVMe, 4 TB/mês), datacenter **São Paulo** | Mensal sem fidelidade nem pagamento adiantado (escolha do dono). IP brasileiro (Booking pode variar tarifa/exibição de impostos por país). Cobrança em R$, sem IOF. 4 GB comportam o Chromium |
| D2 | **Ubuntu 24.04 LTS** puro, sem painel | Playwright só suporta oficialmente Ubuntu 22.04/24.04/26.04 e Debian 12/13; mais tutoriais; suporte até 2029 |
| D3 | **Worker agnóstico de local** — só conversa com a API por HTTP | Roda na VPS (opção A) ou numa máquina com IP residencial (opção B) sem mudar código |
| D4 | **Servidor sem dependências npm**: `node:http` + `node:sqlite` (Node ≥ 22.13) | Nada nativo pra compilar na VPS, superfície mínima de supply chain |
| D5 | **SQLite é a fonte de verdade das observações no servidor**; `data/observations.json` vira semente (importado na 1ª subida) e backup exportável | Consultas sob demanda não podem esperar commit + rebuild do Pages |
| D6 | **Registro de imóveis continua em `data/listings.json`** (git) | Muda raramente; revisão por diff é útil |
| D7 | **Nunca coletar via GitHub Actions** (mantido) | IP de datacenter do GitHub é bloqueado |
| D8 | **Ritmo humano + teto diário de consultas no servidor** + pausa automática após bloqueios | Protege o IP; os termos da Hostinger proíbem ações que coloquem o IP deles em listas de bloqueio |
| D9 | **Dois tokens**: um para o front/gestor, outro para o worker; em `/etc/sonar/sonar.env` na VPS, nunca no repo | Qualquer um que chame a API dispararia coletas no nosso IP |
| D10 | **HTTPS via Caddy.** Sem domínio no início: hostname `<ip-com-hifens>.sslip.io` (a validar no deploy); depois um domínio próprio (~R$ 40/ano) | O site é HTTPS no Pages; navegador bloqueia chamar API HTTP |
| D11 | **Front continua no GitHub Pages**; sem API configurada, usa os JSON embutidos (comportamento atual) | Nada quebra se a VPS cair |
| D12 | **SSH só por chave** dedicada (`~/.ssh/sonar_vps`); login por senha via SSH desligado após o 1º acesso | A senha root fica só para o console do painel |
| D13 | Outros serviços na VPS (ex.: Hermes Agent) rodam **isolados em Docker**, sem acesso aos dados do Sonar | Agente autônomo com shell não pode enxergar o banco |

## 4. Arquitetura

```
 Navegador do gestor
 GitHub Pages (React)  ──HTTPS + token──►  Caddy :443  ──►  sonar-api (Node, :8787)
                                                                   │
                                                             SQLite (sonar.db)
                                                                   ▲
                                         HTTPS + token do worker   │  claim / result
                                                                   │
                                                  sonar-worker (Node + Playwright/Chromium)
                                                  na VPS (A)  ou  em casa (B)
```

Fluxo de uma consulta:

1. Front → `POST /api/quotes {checkin, checkout, adults, pets}`.
2. API responde na hora com as observações **frescas** já existentes (padrão: < 7 dias, `SONAR_FRESH_HOURS=168`) e
   cria tarefas para os imóveis sem observação fresca. Devolve `jobId`.
3. Worker faz `POST /worker/claim`, recebe a próxima tarefa, abre a página, extrai o
   orçamento, envia `POST /worker/tasks/:id/result`. Pausa 4–8 s entre consultas.
4. Front consulta `GET /api/jobs/:jobId` a cada poucos segundos e vai mesclando os preços.

## 5. Componentes

### 5.1 API — `server/`

| Método | Rota | Quem | O quê |
|---|---|---|---|
| GET | `/health` | público | `{ ok, queue: {pending, running}, today: {used, limit} }` |
| GET | `/api/listings` | gestor | registro de imóveis |
| GET | `/api/observations` | gestor | observações (filtros opcionais `checkin`, `checkout`) |
| POST | `/api/quotes` | gestor | cria/reaproveita tarefas para a consulta; devolve `{ jobId, fresh, queued }` |
| GET | `/api/jobs/:id` | gestor | progresso + observações do job |
| GET | `/api/export/observations` | gestor | log completo no formato do `DATA_MODEL.md` (backup em git) |
| POST | `/worker/claim` | worker | próxima tarefa (ou 204) |
| POST | `/worker/tasks/:id/result` | worker | grava observação e conclui a tarefa |
| POST | `/worker/tasks/:id/fail` | worker | registra falha (volta pra fila até 3 tentativas) |

Autenticação: `Authorization: Bearer <token>`. CORS liberado só para a origem do Pages
(`https://bdsromulo.github.io`) e `localhost` em desenvolvimento.

### 5.2 Fila

- **Tarefa** = (imóvel, consulta exata). Consulta = `checkin, checkout, adults, children,
  infants, pets`.
- **Dedupe:** se já existe tarefa `pending`/`running` para o mesmo imóvel+consulta, o novo
  job reaproveita a mesma tarefa.
- **Lease:** tarefa `running` há mais de 5 min volta para `pending` (worker caiu).
  Máximo de 3 tentativas; depois `failed`.
- **Teto diário** (`SONAR_DAILY_LIMIT`, padrão 400 consultas/dia): acima dele, a API
  recusa novos jobs com 429 e o motivo.
- **Circuit breaker:** o worker, ao ver 3 bloqueios seguidos (HTTP 403/429 ou captcha),
  pausa 30 min.

### 5.3 Worker — `scripts/coletor/worker.mjs`

Loop: `claim` → (sem tarefa: espera 15 s) → abre o Chromium sob demanda → visita →
extrai → envia → pausa. Fecha o navegador após 5 min ocioso (libera RAM na VPS de 4 GB).
Configuração por ambiente: `SONAR_API_URL`, `SONAR_WORKER_TOKEN`, `SONAR_WORKER_ID`.

A lógica de visita/extração fica em um módulo compartilhado com o coletor em lote
(`coletar.mjs`), para os dois não divergirem.

### 5.4 Front

- **Configuração:** URL da API + token do gestor (LocalStorage, como o PAT hoje).
- **Dados:** com API configurada, carrega listings/observações da API ao abrir; senão usa
  os JSON embutidos no build.
- **Simulador:** botão "Buscar preços reais para estas datas" com progresso
  ("12 de 41 imóveis"), preços marcados como exatos e "coletado há X".

### 5.5 Deploy — `deploy/`

- `setup-vps.sh` idempotente: Node LTS, usuário `sonar` sem privilégios, repo em
  `/opt/sonar`, dependências do Chromium, swap de 2 GB, firewall (22/80/443), Caddy.
- Units systemd `sonar-api` e `sonar-worker`; `Caddyfile`; exemplo de `sonar.env`.

## 6. Modelo no SQLite

Mesma semântica do [`data/DATA_MODEL.md`](../../data/DATA_MODEL.md):

- `observations` — uma linha por observação; consulta em colunas indexadas
  (`listing_id, checkin, checkout, adults, pets`), `price` e `raw` como JSON.
- `tasks` — fila (`status`, `attempts`, `claimed_at`, `worker_id`, `observation_id`).
- `jobs` e `job_tasks` — agrupam tarefas de uma consulta do gestor.

`source` das observações coletadas pelo worker: `worker-playwright`, com `raw.workerId`.

## 7. Onde o navegador roda (A ou B)

Teste de fumaça na VPS recém-criada, sem gravar nada:

```bash
node scripts/coletor/coletar.mjs --platform airbnb --limit 5 --windows 0 --no-save
node scripts/coletor/coletar.mjs --platform booking --limit 5 --windows 0 --no-save
```

- **A — tudo na VPS:** ≥ 4/5 consultas por plataforma com preço ou indisponibilidade
  confirmada, e nenhum bloqueio.
- **B — navegador em casa:** bloqueio em qualquer plataforma. A VPS fica com API + banco;
  o worker roda numa máquina com IP residencial. Atenção: se for a mesma rede em que a
  conta de anfitrião é usada, manter o volume baixo (requisito "nunca arriscar a conta").
- Misto possível: um worker por plataforma.

### Resultado do primeiro teste (13/09/2026)

- **A VPS ficou nos EUA, não em São Paulo** (IP `2.24.101.21` geolocalizado em Boston;
  Cloudflare atende por Newark/EWR; ping do Brasil ~141 ms). Pendente: decidir se migra.
- **Nenhum bloqueio** em 10 páginas (5 Booking + 5 Airbnb): HTTP 200, sem captcha.
  → opção **A** (tudo na VPS) viável.
- **Moeda:** com IP dos EUA o Booking mostra US$ por padrão. Corrigido forçando
  `selected_currency=BRL` (Booking) e `currency=BRL` (Airbnb) na URL.
- **Bug do Booking (também afetava a coleta de casa):** a célula de preço agora começa pela
  diária ("R$ 292 por diária R$ 1.022 Preço R$ 1.022 3 diárias…") e o extrator pegava o
  primeiro valor — a diária no lugar do total. Corrigido (total = valor rotulado "Preço");
  limpeza incluída e "Não incluído: 5 % ISS" passam a ser registrados. O bookmarklet tinha
  o mesmo bug e também foi corrigido.
- **Ambiguidade do Airbnb:** a barra mostrava "Essas datas não estão disponíveis", mas o
  extrator saía antes, na regra "Adicione datas para ver os preços". Corrigido, e a
  disponibilidade passa a vir também do calendário (`PdpAvailabilityCalendar`) que a página
  já carrega — sem requisição extra. O detalhamento (`StaysPdpSections`) dá a diária real.

## 8. Erros e degradação

| Situação | Comportamento |
|---|---|
| Página bloqueada (403/429/captcha) | Observação **não** é gravada; tarefa falha com `blocked`; worker conta para o circuit breaker |
| Página sem orçamento / ambígua | Grava observação com `available: null` e `raw.reason` (é dado, como hoje) |
| Worker offline | Tarefas ficam `pending`; front mostra "aguardando coletor" |
| API fora do ar | Front volta para os dados embutidos e avisa |
| Teto diário atingido | 429 com mensagem; front mostra quando reabre |
| Dado exato com ≥ 10 dias | Continua exibido; o Simulador mostra aviso amarelo sugerindo nova busca |

## 9. Testes

- `node --test server/` — banco, fila (dedupe, lease, tentativas, teto) e rotas HTTP com
  banco em memória.
- Worker validado ponta a ponta contra a API local com `--once`.

## 10. Próximos passos (depois do deploy)

1. **Precisão da extração do Airbnb:** ler a resposta da API interna de orçamento (JSON com
   total e taxas), como `calendario.mjs` já faz para disponibilidade. Exige investigação
   com tráfego real, por isso vem depois.
2. Rotina diária de exportação do SQLite para `data/observations.json` (backup em git).
3. Domínio próprio no lugar do `sslip.io`.
