# Coletor — Sonar Caju

Coleta orçamentos reais do Airbnb e do Booking com um Chromium real (Playwright) e registra
observações no formato de [`data/DATA_MODEL.md`](../../data/DATA_MODEL.md).

> ⚠️ **Nunca rodar em GitHub Actions.** Ler página pública de concorrente **não** toca a
> conta de anfitrião do dono; o único risco é bloqueio do IP que coleta, por isso o ritmo é
> humano (4–8 s entre consultas) e tudo para após 3 bloqueios seguidos.

## Peças

| Arquivo | Papel |
|---|---|
| `extract.mjs` | Monta a URL (sempre em BRL), tira o retrato da página e interpreta — funções puras testadas |
| `collect.mjs` | Abre o Chromium e visita 1 imóvel × 1 consulta; captura o calendário e o detalhamento que o Airbnb já carrega |
| `worker.mjs` + `worker-core.mjs` | Worker **sob demanda**: pede tarefas à API (`server/`), coleta e devolve |
| `coletar.mjs` | Coletor **em lote** por janelas de datas, grava em `data/observations.json` |
| `calendario.mjs` | Calendário de 12 meses do Airbnb → `data/availability.json` |
| `enriquecer.mjs` | Classificação (hotel/residencial, piscina, estrelas) em `listings.json` |
| `enriquecer-midias.mjs` | Miniatura pública opcional em `listings.json`, sem tocar nas observações |

## Instalação (uma vez)

```powershell
npm install
npx playwright install chromium        # no Linux: npx playwright install --with-deps chromium
```

## Worker sob demanda

```powershell
$env:SONAR_API_URL = "https://<api>"; $env:SONAR_WORKER_TOKEN = "<token do worker>"
npm run worker              # fica esperando tarefas
npm run worker -- --once    # processa no máximo 1 tarefa e sai
```

Na VPS ele roda como serviço systemd (ver [`deploy/`](../../deploy/)).

## Coletor em lote

```powershell
npm run coletar -- --dry-run          # mostra o plano (imóveis × janelas), não coleta
npm run coletar -- --no-save --limit 5 --windows 1   # teste de fumaça: coleta e mostra, não grava
npm run coletar                       # varredura completa
npm run coletar -- --platform booking # só Booking
npm run coletar -- --windows 0-3      # só as 4 primeiras janelas
npm run coletar -- --range 2026-12-28:2027-01-02     # intervalo avulso exato
npm run coletar -- --headful          # com janela do navegador visível
```

Janelas quinzenais de 3 noites (fim de semana), 4 adultos, cobrindo ~6 meses. Ajuste em
`generateWindows()` em `extract.mjs`. Depois de coletar, revise o `git diff` e commite
`data/observations.json`.

## Como a extração decide

- **Booking:** o total é o valor rotulado "Preço" (a célula também mostra a diária "por
  diária", que **não** é o total). Limpeza incluída vai para `price.cleaning`; o que a página
  diz "Não incluído" (ex.: 5% ISS) fica em `raw.notIncluded`.
- **Airbnb:** total = último valor antes de CHECK-IN na barra de reserva (ignora parcelamento).
  Sem preço, a disponibilidade vem do calendário que a página carrega
  (`PdpAvailabilityCalendar`) e dos avisos da barra ("Essas datas não estão disponíveis",
  estadia mínima). Só sobra `available: null` quando a página realmente não diz nada.
- **Bloqueio:** HTTP 403/429 ou captcha → nada é gravado; 3 seguidos interrompem a coleta.

## Miniaturas opcionais

```powershell
npm run enriquecer-midias -- --dry-run
npm run enriquecer-midias -- --limit 5
```

O enriquecedor visita cada anúncio uma vez, em ritmo humano, e registra somente a URL
declarada pela página em `og:image`. Ele não baixa arquivos e não faz parte da coleta de
preços. URLs externas podem expirar; para estabilidade, use uma miniatura local somente
quando houver autorização para republicar a imagem.
