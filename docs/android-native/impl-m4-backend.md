# F6A — Backend M4: SEN-24 + SEN-37 + N21/N22/N23 + decisão PDF + golden A12

Branch confirmada antes de codar: `git -C G:\projetos\wattflow branch --show-current` = `feat/android-native`.
Gate de coordenação: `docs/android-native/impl-gitops-commits-m3.md` existia no destino (Test-Path = True)
antes da primeira edição de produção. Sem `android/`, sem commits (GitOps comita após revisão).

Base normativa: `plano-app-nativo.md` §5.4 (linha 382: N21/N22/N23 + golden A12; linha 384: SEN-24/SEN-37)
e `certificacao-m3-certifier.md` §3 (condições de entrada/saída do M4).

## Resumo

| Item | Estado | Evidência |
| :--- | :--- | :--- |
| SEN-24 invalidação de cache | Fechado | `settings.ts:1028-1029`, `automations.ts:186,285`; `statisticsInvalidation.test.ts` 4/4 |
| SEN-37 Intl reutilizado | Fechado | 4 serviços com instância única/cache; `m4CsvIntl.test.ts` (Intl) 3/3 |
| N21 ranges com valores | Verdes via golden | `history-{24h,7d,30d,year,today-vs-yesterday}.json` (A12) |
| N22 CSV BOM + injection | Verdes (backend já correto; testes novos travam) | `m4CsvIntl.test.ts` 2/2 + BOM assertado no golden CSV |
| N23 decisão PDF | Registrada abaixo (dono PixelCraft Android) | `reports/export.ts:125-127` hoje serve `text/html` |
| Golden A12 | Nomeado e gerado | `src/pages/api/__tests__/__fixtures__/m4-golden/` (15 arquivos) |

## 1) SEN-24 / P0-9a — clearStatisticsCache/clearPaybackCache ligados nos writes

Problema: `clearStatisticsCache` (statistics.ts) e `clearPaybackCache` (finance/payback.ts) existiam
exportados com **zero chamadores** — salvar settings/automations não invalidava nada; a leitura seguinte
podia servir HIT velho até o TTL.

Mudanças (somente no sucesso, nunca em 409/400/500):

- `src/pages/api/settings.ts` — importa `clearStatisticsCache` (linha 32) e `clearPaybackCache` (linha 33);
  após escrita versionada com sucesso: `clearStatisticsCache()` + `clearPaybackCache()` (linhas 1028-1029).
  Payback entra porque tarifas/CAPEX/instalação mudam o cálculo. No 409 (stale) **não** limpa.
- `src/pages/api/automations.ts` — importa `clearStatisticsCache` (linha 16); limpa nos dois caminhos de
  sucesso 200: legado web (linha 186) e versionado/Bearer (linha 285). Os 409 (`automations_conflict`) e o
  500 não limpam.

Teste novo `src/pages/api/__tests__/statisticsInvalidation.test.ts` (4 casos, mocks no padrão do repo):
cache populado via GET (MISS→HIT) → POST settings versionado 200 → próximo GET = MISS (recomputa);
settings 409 mantém HIT; automations POST 200 invalida statistics; settings 200 invalida payback (MISS).

## 2) SEN-37 — uma instância Intl por serviço (opções/locales idênticos)

Sem mudança de locale/fuso: cada formatador mantém exatamente as opções de antes; só deixa de ser
construído por chamada (o custo nomeado no achado era construir `Intl.DateTimeFormat` no caminho de
leitura/relatório).

- `src/domain/services/TariffScheduleService.ts:5` — `BRASILIA_TIME_FORMATTER` de módulo, usado em
  `getBrasiliaTime` (linha 91). Antes: `new Intl.DateTimeFormat` por leitura de telemetria.
- `src/domain/services/AggregationEngine.ts:104` — `BRASILIA_PARTS_FORMATTER` de módulo (`getBrasiliaParts`, linha 119).
- `src/domain/services/AnalyticalReportService.ts:126` — `BRASILIA_PARTS_FORMATTER` de módulo;
  `getBrasiliaParts` (linha 775) alimenta `formatPtBrDate`/`formatPtBrDateTime` (linha 562) — caminho de
  relatório/export nomeado em §5.4.
- `src/infrastructure/services/OpenMeteoSolarForecastService.ts:211` — cache `Map<string, Intl.DateTimeFormat>`
  por chave `locale|timeZone|opções` (`cachedFormatter`, linhas 220-371): o serviço usa vários fusos/opções,
  então uma única instância não serve; o cache constrói no máximo uma por combinação.

Testes em `m4CsvIntl.test.ts` (describe SEN-37): spy em `Intl.DateTimeFormat` prova ≤1 construção em
chamadas repetidas (Tariff, Aggregation) e formato determinístico (Analytical: `09/12/2026 12:30:45` para
`2026-12-09T15:30:45Z` = 12:30:45 em America/Sao_Paulo).

Desvio registrado: §5.4 nomeia o caminho de relatório/export; apliquei o mesmo padrão aos outros três
consumidores de `Intl` no caminho de telemetria/previsão (mesma classe de custo, opções inalteradas).
Nenhum comportamento de formato muda — os testes existentes de domínio seguem verdes na suíte completa.

## 3) N21 — ranges de estatísticas com valores (não só "gráfico visível")

O backend já expõe os ranges (`statistics/history.ts:87-98`, schema `apiSchemas.ts:579-585`):
`24h` (desde meia-noite de Brasília), `7d`, `30d`, `year` (365d; janela antiga lê agregados diários via
`loadTelemetryLogsForWindow`), `today-vs-yesterday` (desde ontem 00:00 BRT). Nenhuma mudança de produção
foi necessária: os **valores** de cada range passam a estar travados pelo golden A12 (§6) — as fixtures
`history-24h/7d/30d/year/today-vs-yesterday.json` contêm séries/totais numéricos completos.

Demanda de cliente (PixelCraft, já no plano §5.4): cada range é uma requisição explícita ao montar a
tela/ao trocar o chip de período; sem polling de 2s (epoch §4 do plano). Nada a implementar no backend.

## 4) N22 — CSV: BOM UTF-8 + formula-injection neutralizada

Verificado no código atual: os dois sanitizadores já prefixavam BOM (`\uFEFF`) e neutralizavam célula
`=/+/-/@` com prefixo `'` — o backend já estava correto; faltava a asserção (web não verificava,
`auditoria-e2e-guardian.md:373`). Nenhuma mudança de produção; testes novos em `m4CsvIntl.test.ts`
(2 casos: `AggregationEngine.exportToCsv` e `AnalyticalReportService.generateCsv` com célula/nota
maliciosa `=HYPERLINK(...)` → saída começa com BOM e contém `'=HYPERLINK`). O golden A12 reforça:
`statistics-export-30d.csv` e `reports-csv-30d.csv` têm BOM e conteúdo exato travado (assert dedicado
`charCodeAt(0) === 0xFEFF` nos dois testes).

## 5) N23 — decisão PDF (registrada; dono: PixelCraft Android)

Estado real hoje no servidor: `GET /api/reports/export?format=pdf` **não gera PDF** —
`src/pages/api/reports/export.ts:125-127` responde `Content-Type: text/html; charset=utf-8` com o
relatório HTML completo (o golden `reports-pdf-30d.json` guarda corpo + content-type como prova).

Decisão registrada (conforme §5.4 e Certifier §3):

- **O que o cliente pede:** `GET /api/reports/export?format=pdf&period=<periodo>` com Bearer (M4).
- **O que o servidor entrega:** HTML (não muda nada nesta fatia; nenhuma alteração de servidor feita).
- **Mecanismo no Android (dono PixelCraft):** carregar o HTML e imprimir/gerar PDF via
  `WebView` + `PrintManager` (`PrintDocumentAdapter`), ou salvar o HTML e compartilhar. PDF-real
  (`%PDF`) exigiria gerar PDF no servidor — caminho separado, **não** adotado agora.
- **Como o assert será provado (instrumentado, marco M4 do PixelCraft):** capturar o HTML entregue ao
  adapter/WebView e asseverar título ("Relatório Analítico"), período e total de economia esperados
  (os mesmos valores do golden `reports-pdf-30d.json`) — nunca apenas "o diálogo abriu". Se um dia o
  servidor passar a gerar `%PDF` de verdade, o assert vira magic `%PDF` + texto esperado; até lá,
  assert `%PDF` reprovaria um fluxo correto.

## 6) Golden A12 — dataset semeado + fixtures

Local: teste gated `src/pages/api/__tests__/m4Golden.it.test.ts`; fixtures em
`src/pages/api/__tests__/__fixtures__/m4-golden/` (15 arquivos: 11 JSON + 3 CSV + 1 JSON do PDF/HTML).

Rotas cobertas: `GET /api/statistics`, `GET /api/statistics/history` (5 ranges — N21),
`GET /api/statistics/aggregates` (hour/day JSON + hour CSV), `GET /api/statistics/export` (CSV 30d — N22),
`GET /api/finance/payback`, `GET /api/reports/export` (json/csv/pdf 30d), `GET /api/battery/health`.

Seed determinístico (só no banco descartável, apagado ao fim de cada execução): usuário
`usr-f6a-golden`, config sem lat/long (pula o forecast OpenMeteo de forma determinística), CAPEX/tarifas
fixos; 1681 logs brutos dos últimos 35 dias (passo 30min, PRNG mulberry32 semente 42); 370 agregados
diários (cobre o range `year` via loader de retenção) e 72 horários. Relógio congelado em
`2026-12-09T18:00:00-03:00` (fake timers **exato**, sem avanço — com avanço, um bucket de 5min do gráfico
de 30m virava por ms de drift entre execuções). EcoFlow HTTP/MQTT mockados com valores fixos.
Normalização antes de comparar: chaves voláteis (`generatedAt`, `updatedAt`, …) → `<volatile>`; UUIDs do
banco → `<uuid>`; CSV compara por conteúdo exato (`timestamp` não é normalizado desde a F6E/G2 — §10). Requer `TZ=America/Sao_Paulo` no processo (o handler
rotula buckets do gráfico com `toLocaleTimeString` local; o teste fixa `process.env.TZ`).

Geração/regeneração (PowerShell, somente container loopback descartável):

```powershell
# Pre-flight (G1/F6E): SO host loopback + banco descartavel nomeado. Pare se nao bater.
$pgUrl = 'postgresql://wattflow:wattflow_f6a_pw_local@127.0.0.1:55440/wattflow_golden'
$u = [Uri]$pgUrl
if ($u.Host -notin @('127.0.0.1','localhost')) { throw "host fora da allowlist: $($u.Host)" }
if ($u.AbsolutePath -ne '/wattflow_golden') { throw "banco fora da allowlist: $($u.AbsolutePath)" }

docker run -d --name wattflow-golden-pg -e POSTGRES_USER=wattflow `
  -e POSTGRES_PASSWORD=wattflow_f6a_pw_local -e POSTGRES_DB=wattflow_golden `
  -p 127.0.0.1:55440:5432 -v wattflow_golden_pgdata:/var/lib/postgresql/data postgres:16-alpine
# aguarde: docker exec wattflow-golden-pg pg_isready -U wattflow -d wattflow_golden

# Schema SEM db push. NUNCA `prisma db push` com o .env do repo presente:
# o Prisma CLI le o .env e IGNORA a variavel de shell (incidente F6B no 1).
# Caminho seguro: migrate diff (sem conexao) -> SQL -> psql no container.
$sql = npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script | Out-String
[System.IO.File]::WriteAllText("$env:TEMP\wattflow-golden-schema.sql", $sql, (New-Object System.Text.UTF8Encoding($false)))
Get-Content "$env:TEMP\wattflow-golden-schema.sql" -Raw | docker exec -i wattflow-golden-pg psql -U wattflow -d wattflow_golden -v ON_ERROR_STOP=1

$env:WF_REAL_PG_URL = $pgUrl
$env:WF_UPDATE_GOLDEN = '1'
npx vitest run src/pages/api/__tests__/m4Golden.it.test.ts   # gera/atualiza fixtures
Remove-Item Env:WF_UPDATE_GOLDEN
npx vitest run src/pages/api/__tests__/m4Golden.it.test.ts   # prova: 7/7 contra as fixtures
docker rm -f wattflow-golden-pg; docker volume rm wattflow_golden_pgdata
```

Resultado observado na F6A: geração 7/7; comparação 7/7 em **duas** execuções seguidas (seed
recriado do zero a cada uma). Container e volume foram removidos ao final; nenhum outro banco foi tocado.
(O snippet acima foi reescrito na F6E/G1 — a execução F6A ainda usava `db push`; ver §10.)
Uso pelo PixelCraft: servir as fixtures via MockWebServer para renderização das telas M4 e comparar
valores exibidos com os JSONs (paridade numérica web × nativo para a mesma fixture).

## 7) Contrato final para as telas M4 (backend pronto)

Todas as rotas aceitam cookie web ou `Authorization: Bearer <access>` (contrato A1, sem exigir Origin no
Bearer). Respostas `text/csv` trazem BOM; `statistics`/`payback` expõem `X-Cache: HIT|MISS` (pós-SEN-24,
o HIT nunca sobrevive a um save de settings/automations do mesmo usuário).

| Rota | Params | Resposta | Notas |
| :--- | :--- | :--- | :--- |
| `GET /api/statistics` | — (`fresh=true` força recompute) | JSON `{success,data}` | Principal do Dashboard/Stats |
| `GET /api/statistics/history` | `range=24h\|7d\|30d\|year\|today-vs-yesterday` (default `24h`) | JSON série+totais | N21 |
| `GET /api/statistics/aggregates` | `granularity=hour\|day`, `format=json\|csv`, `from`/`to` ISO | JSON ou CSV com BOM | Série longa de agregados |
| `GET /api/statistics/export` | `range=24h\|7d\|30d\|year`, `format=csv` | CSV com BOM | N22 |
| `GET /api/finance/payback` | — | JSON `{success,data}` | Cache próprio, limpo no save de settings/automations (N2/F6E) |
| `GET /api/reports/export` | `format=csv\|pdf\|json`, `period=24h\|7d\|30d\|month\|custom`, `startDate`/`endDate`, `delimiter=\|,` | CSV c/ BOM · HTML (`pdf`) · JSON | N22/N23 |
| `GET /api/battery/health` | — | JSON | Mock EcoFlow no golden; em produção lê BMS ativo |

Nota: os três CSVs começam com BOM UTF-8 (EF BB BF) — verificado byte a byte nas fixtures do golden
(`aggregates-hour.csv`, `statistics-export-30d.csv`, `reports-csv-30d.csv`).

## 8) Testes executados (números reais)

- Focados M4 (8 arquivos: `statisticsInvalidation`, `m4CsvIntl`, `statisticsCache`, `settingsConflict`,
  `automationsAtomicity`, `settingsMasking`, `settingsAdvancedPersistence`, `controlEndpointsM2`):
  **45/45 passed**.
- Golden A12 gated (container descartável): geração 7/7 + comparação 7/7 ×2.
- Suíte completa `npm test`: **698 passed + 11 skipped** (77 arquivos; base F5G era 689 + 4 skipped;
  +9 testes unitários novos, +7 golden gated). `npx tsc --noEmit`: **0 erros**.
- Vermelhos antes da correção (registrados durante a fatia): SEN-24 falhava com HIT onde se esperava MISS;
  SEN-37 construía 3 `Intl.DateTimeFormat` onde o teto era ≤1. N22 já passava (backend correto).

## 9) Arquivos alterados

Produção (6): `src/pages/api/settings.ts`, `src/pages/api/automations.ts`,
`src/domain/services/TariffScheduleService.ts`, `src/domain/services/AggregationEngine.ts`,
`src/domain/services/AnalyticalReportService.ts`,
`src/infrastructure/services/OpenMeteoSolarForecastService.ts`
(diff stat: 6 arquivos, +71/−34).

Testes/fixtures (novos): `src/pages/api/__tests__/statisticsInvalidation.test.ts`,
`src/domain/services/__tests__/m4CsvIntl.test.ts`, `src/pages/api/__tests__/m4Golden.it.test.ts`,
`src/pages/api/__tests__/__fixtures__/m4-golden/` (15 arquivos).

Sem commits, sem `android/`, sem `.env` real (testes com env dummy; único `prisma push` no container
descartável `wattflow_golden`, já removido), sem EcoFlow/produção reais.

## 10) Correções F6E — review F6C do backend M4 (G1, G2, N2)

Review: `docs/android-native/review-m4backend-sentinel.md` (APROVADO COM AJUSTES, zero bloqueios).
Branch `feat/android-native` confirmada; staging no workspace do ApexDev + cópia arquivo a arquivo
(hash conferido staging × projeto antes de editar; `android/` intocado).

- **G1 (snippet seguro):** o snippet da §6 foi reescrito — pre-flight com allowlist (host
  `127.0.0.1`/`localhost` + banco `wattflow_golden`, para se não bater), schema via
  `prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script` → SQL →
  `psql` no container descartável, e a proibição explícita de `prisma db push` com o `.env` do repo
  presente (o Prisma CLI lê o `.env` e ignora a variável de shell — incidente F6B nº 1). Prova F6E:
  schema aplicado assim no container `wattflow-f6e-pg` (55441) — 11 tabelas conferidas no banco.
- **G2 (`timestamp` fora da normalização):** removido `"timestamp"` de `VOLATILE_KEYS` em
  `m4Golden.it.test.ts`. **529** timestamps de pontos voltaram às fixtures (24h: 96, 7d: 168, 30d: 180,
  year: 12, today-vs-yesterday: 73), todos derivados do seed + relógio congelado. Regeneração no
  container descartável F6E (schema pelo caminho G1, PRNG 42 como na F6A), compare **7/7 duas vezes**
  sem nenhuma máscara extra — nenhum timestamp variou, então nada foi normalizado em silêncio.
  Contra o backup F6A, **somente** as 5 fixtures `history-*.json` mudaram; as demais 10 estão
  byte-idênticas. Container e volume removidos ao final.
- **N2 (automations limpa payback):** `src/pages/api/automations.ts` passou a importar
  `clearPaybackCache` (`./finance/payback`) e a chamá-lo junto de `clearStatisticsCache()` nos dois
  caminhos de sucesso (legado web e versionado/Bearer) — a seção `advanced` escreve tarifas que
  entram no cálculo do payback. Nunca em 409/400/500. CT estendido em `statisticsInvalidation.test.ts`
  (+2 casos, 6/6): automations 200 com `advanced` (tarifas) → próximo GET payback MISS (antes do fix:
  HIT — vermelho registrado); automations 409 → payback HIT mantido.

Backlog registrado do review F6C, **sem implementar** nesta fatia: **N1** — clears globais via
`Map.clear()` invalidam todos os usuários (seguro; espelhar `delete(userId)` quando houver escala);
**N3** — `toLocaleTimeString("pt-BR")` sem `timeZone` em `statistics.ts:600,1017,1053`;
**N4** — CTs dos caminhos legados de automations/settings e negativos 400/500; **N5** — teto do
`formatterCache` do OpenMeteo; **N6** — pinar `TZ` pelo runner/CI em vez de `process.env.TZ` no teste.

Verificação F6E (números reais): focados M4 **47/47** (8 arquivos; 45 da F6A + 2 do N2); golden
geração 7/7 + compare **7/7 ×2**; suíte completa **700 passed + 11 skipped** (77 arquivos);
`npx tsc --noEmit` **0 erros**. Delta F6E: `src/pages/api/automations.ts` (import + 2 clears),
`statisticsInvalidation.test.ts` (+2 casos), `m4Golden.it.test.ts` (`timestamp` fora de
`VOLATILE_KEYS`), 5 fixtures `history-*.json` regeneradas, este log. Sem commits, sem `android/`,
sem `.env` real — o único schema aplicado foi via `migrate diff` → `psql` no container descartável.

