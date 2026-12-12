# Revisão Sentinel — backend M4 (SEN-24, SEN-37, N21/N22/N23, golden A12) — F6C

- **Branch/commit-base:** `feat/android-native` @ `c837815` (+ fatia não commitada F6A)
- **Escopo revisado:** diff real dos 6 arquivos de produção (`settings.ts`, `automations.ts`, `TariffScheduleService.ts`, `AggregationEngine.ts`, `AnalyticalReportService.ts`, `OpenMeteoSolarForecastService.ts`), CTs novos (`statisticsInvalidation.test.ts`, `m4CsvIntl.test.ts`, `m4Golden.it.test.ts` + 15 fixtures), `impl-m4-backend.md`.
- **Método:** leitura linha a linha + reexecução própria: focados 45/45, suíte completa **698 passed + 11 skipped**, `tsc --noEmit` exit 0, golden **7/7** em container Postgres 16 descartável próprio (`wattflow-f6c-pg`, schema via `prisma migrate diff` → `psql`, **sem** `db push`; container/volume removidos ao fim). Árvore de trabalho não alterada pelo Sentinel.

## Veredito: [APROVADO COM AJUSTES] — zero bloqueios de código

Os números declarados no log reproduzem exatamente. SEN-24 fecha o achado (com dois ajustes menores de completude), SEN-37 é refatoração pura sem mudança de formato, N22 já estava correto e agora está travado por teste, a decisão PDF está correta e o golden é honesto — com a ressalva de normalização do item G2 e o snippet de regeneração do item G1.

---

## 1. SEN-24 — invalidação de cache nos writes: CONFIRMADO

| Caminho | Limpa? | Evidência |
| :--- | :--- | :--- |
| settings POST versionado (claim OK) | sim, após `updateMany` | `settings.ts:997-1016` → clears em `1028-1029` |
| settings POST legado (upsert, incl. **create lazy**) | sim | `settings.ts:1018-1023` → mesmo funil `1028-1029` |
| settings 409 (sem config / stale) | **não** | returns em `settings.ts:988-994` e `1005-1011`, antes dos clears |
| settings 400/500 | **não** | validação antes; `catch` em `1039-1045` sem clear |
| automations legado web (upsert) | sim, após escrita | `automations.ts:167-186` |
| automations versionado (create, corrida P2002→update, updateMany, update) | sim | `automations.ts:226-285` — clear único em `285`, após `saved` resolvido em todos os ramos que persistem |
| automations 400 (thresholds / `version_required`) | **não** | `automations.ts:124-130`, `155-162` (antes do `try`) |
| automations 409 (`automations_conflict`) | **não** | `automations.ts:216-224`, `261-272` (return antes de `285`) |
| automations 500 | **não** | `catch` em `299-307` |

- **Só sucesso:** confirmado nos dois handlers — todo clear está depois da escrita confirmada e antes do `200`; nenhum caminho de erro alcança o clear.
- **Criação lazy:** settings não tem outro write além dos dois mapeados (busca integral no arquivo) e o ramo `create` do upsert cai no funil; automations idem (create em `228-238` e fallback pós-P2002 em `246-282` chegam ao clear em `285`).
- **Escopo/usuário:** as chaves dos dois caches são por `userId` (`statistics.ts:717-718,1174`; `payback.ts`), então não há vazamento cross-user. Porém `clearStatisticsCache()`/`clearPaybackCache()` fazem `Map.clear()` global (`statistics.ts:125-127`, `payback.ts:26-28`): um save invalida o cache de **todos** os usuários. Direção segura (nunca serve velho), custo é só recompute alheio — ver ajuste N1.
- **CTs** (`statisticsInvalidation.test.ts`): bons — afirmam HIT pré-save (não-vacuidade), 200→MISS em settings versionado e automations versionado, 409→HIT mantido, settings→payback MISS. Lacunas menores no ajuste N4.

## 2. SEN-37 + N21/N22/N23 — Intl, CSV, schema: CONFIRMADO, sem mudança de contrato

- **Instâncias únicas com opções idênticas:** `TariffScheduleService.ts:5` (mesmas opções do `getBrasiliaTime` anterior), `AggregationEngine.ts:104`, `AnalyticalReportService.ts:126` (incl. `second: "2-digit"`) — diff é só extração para constante de módulo; `formatToParts` e consumidores intactos. `OpenMeteoSolarForecastService.ts:211-371`: `cachedFormatter` por propósito+fuso preserva locale/opções de cada call-site (nenhum `options` redefine `timeZone`). Nenhum formato de saída muda.
- **Restos de locale implícito nos caminhos M4:** zero `toLocaleString/DateString/TimeString` em `src/domain/services/**` e nos handlers `statistics/**`, `reports/**`, `finance/**`. Restam 3 em `statistics.ts:600,1017,1053` com locale `"pt-BR"` explícito mas **sem `timeZone`** (dependem do TZ do processo) — pré-existentes, não tocados pela fatia; ajuste N3.
- **Monetário/data estáveis:** `formatNumberPtBr` (`AnalyticalReportService.ts:542-547`) é `toFixed().replace(".", ",")` — determinístico, sem Intl, decimal pt-BR consistente com o delimitador `;` padrão do relatório. Sem grouping de milhar (formato pré-existente travado pelo golden; inalterado).
- **CSV (N22):** os dois sanitizadores já prefixavam BOM e neutralizavam `= + - @` com `'` (`AggregationEngine.ts:772-877`, `AnalyticalReportService.ts:518-638`); a fatia corretamente **não** mudou produção e travou com CTs (`m4CsvIntl.test.ts`) + asserts de BOM no golden. `statistics/export` usa delimitador `,` com decimal de ponto (machine-friendly para o app); `reports/export` usa `;` + decimal vírgula — ambos pré-existentes e travados byte a byte.
- **Schema JSON:** nenhuma mudança — só reuso de instância Intl e clears de cache. Os CTs de SEN-37 provam ≤1 construção por serviço e o valor determinístico (`09/12/2026 12:30:45` para `15:30:45Z`).
- **N21:** nenhuma mudança de produção necessária; os 5 ranges passam a ter valores travados pelo golden (§3).

## 3. Golden A12 — higiênico no essencial, com duas ressalvas (G1/G2)

Confirmado por leitura + **reexecução independente 7/7** (container novo, compare-mode, fixtures intocadas):

- **Relógio:** `vi.useFakeTimers()` sem `shouldAdvanceTime` + `setSystemTime(FROZEN_NOW)` (`m4Golden.it.test.ts:440-441`) — freeze exato, como exigido.
- **Gate honesto:** `describe.skipIf(!REAL_PG_URL)` (`:401`); na suíte comum os 7 somem como skipped (reproduzido: 11 skipped incluem os 7).
- **Seed determinístico:** PRNG mulberry32(42), steps fixos, config sem lat/long (pula forecast de forma determinística), EcoFlow HTTP/MQTT mockados com constantes (`:38-63`); sessao/token sintéticos coerentes com o relógio congelado.
- **Teardown:** `afterAll` apaga sessão/config/usuário e desconecta (`:444-453`); container/volume são do operador (runbook) — nesta revisão, meu container foi removido com volume.
- **CSVs sem normalização:** comparação byte a byte (`assertGoldenText`), incluindo BOM — o mais forte do conjunto.
- **PDF (N23):** decisão **correta e completa**. O servidor serve `text/html` com filename `.html` (`reports/export.ts:125-133` — conferido no código, não só no log); o golden guarda `{content-type, body}` como prova; o log registra pedido do cliente, entrega real, mecanismo Android (WebView + PrintManager, dono PixelCraft) e como o assert instrumentado será provado (título/período/economia, nunca `%PDF` sobre fluxo HTML). Nada a mudar no servidor nesta fatia.

### Ressalvas do golden

**G2 (P2) — `"timestamp"` mascarado apaga dado do golden.** `VOLATILE_KEYS` (`m4Golden.it.test.ts:142-157`) inclui `timestamp`, e nas fixtures ele aparece **529 vezes** como `"<volatile>"` — são os timestamps dos pontos de série do `history` (dado determinístico com o relógio congelado, não ruído). Efeito: o golden trava valores/totais de cada ponto, mas **não** o alinhamento temporal dos buckets do history (os CSVs e `aggregates` travam seus timestamps exatos, o que mitiga). O critério da missão (“normalização somente de UUIDs”) não é cumprido à letra — embora o desvio esteja **declarado** no log §6, não oculto. Correção de uma linha: remover `"timestamp"` do conjunto e regenerar as fixtures `history-*.json`. As demais normalizações são legítimas e conferidas nas fixtures: UUIDs (30 em `statistics-main.json`, ids de logs recentes), `<userId>/<email>/<configId>` (0 ocorrências — payloads não os vazam) e `lastForecastCheckAt` (1×, genuinamente derivado de relógio real).

**G1 (P2) — snippet de regeneração inseguro no log.** `impl-m4-backend.md:131` instrui `npx prisma db push` com `DATABASE_URL` de shell. Neste repo o Prisma CLI lê o `.env` e **ignora a variável de shell** — é a causa raiz do incidente F6B nº 1 e contraria a mitigação já recomendada (cópia isolada sem `.env` ou `migrate diff` + `psql`). As fixtures atuais são válidas (gate impede rodar sem env explícita), mas o snippet **não deve ser commitado como está**: reescrever para o caminho `migrate diff` → `psql` (o que usei nesta revisão, 7/7) ou exigir cópia isolada. Correção é do GitOps/ApexDev ao consolidar a fatia; não bloqueia o código.

## 4. Regressões — números reproduzidos

- Focados M4 (8 arquivos): **45/45 passed** (reexecutado).
- Suíte completa: **698 passed + 11 skipped** (77 arquivos; golden 7 skipped sem env) — idêntico ao declarado.
- `npx tsc --noEmit`: **exit 0** (reexecutado).
- Golden: **7/7** em container descartável novo (reexecutado em modo comparação).

---

## Ajustes não-bloqueantes

| ID | Sev. | Onde | Recomendação |
| :--- | :--- | :--- | :--- |
| G1 | P2 | `impl-m4-backend.md:131` | Reescrever a regeneração sem `prisma db push` com `.env` presente (`migrate diff`+`psql` ou cópia isolada) antes do commit do log. |
| G2 | P2 | `m4Golden.it.test.ts:146` | Remover `"timestamp"` de `VOLATILE_KEYS` e regenerar `history-*.json` — trava os buckets dos pontos. |
| N1 | P3 | `statistics.ts:125`, `payback.ts:26` | `clear()` global invalida todos os usuários (seguro, mas thrash em multi-usuário). O padrão por-usuário já existe em `payback.ts:123` (`delete(userId)`) — espelhar nas duas funções de clear quando houver escala. |
| N2 | P3 | `automations.ts` (sucesso) | Automations limpa statistics, mas não payback — e a seção `advanced` escreve tarifas dinâmicas (`apiSchemas.ts:197-214`) que entram no cálculo de economia do payback (`payback.ts:192-200` via `consolidateReport`). Adicionar `clearPaybackCache()` nos mesmos pontos, ou aceitar stale ≤5min (TTL). |
| N3 | P3 | `statistics.ts:600,1017,1053` | `toLocaleTimeString("pt-BR")` sem `timeZone` — rótulos dependem do TZ do servidor. Adicionar `timeZone: "America/Sao_Paulo"` (comportamento idêntico onde o TZ já está pinado). |
| N4 | P3 | `statisticsInvalidation.test.ts` | CTs cobrem só caminhos versionados; legado de automations (`automations.ts:186`) e upsert legado de settings (`settings.ts:1018`) verificados por leitura, sem CT. Negativos 400/500 idem (posição no código). Adicionar casos quando tocar o arquivo. |
| N5 | P3 | `OpenMeteoSolarForecastService.ts:212` | `formatterCache` sem teto, chaveado por fuso — conjunto prático é limitado por config; só registrar. |
| N6 | P3 | `m4Golden.it.test.ts:439` | `process.env.TZ` setado em `beforeAll` (após imports): funcionou aqui e 2× no ApexDev; em runtime que cacheia TZ no boot pode flakear. Preferir TZ pinado pelo runner/CI. |

## Síntese

| Item | Resultado |
| :--- | :--- |
| SEN-24 (só-sucesso, lazy, escopo) | Confirmado por leitura + CTs 4/4; limpezas globais seguras (N1), payback via automations (N2) |
| SEN-37 / N21 / N22 (Intl, ranges, CSV) | Sem mudança de formato/schema; BOM+injeção travados por teste; 1 resto de TZ implícito pré-existente (N3) |
| Golden A12 | Freeze exato, gate honesto, CSV byte-exato, seed/teardown OK; ressalvas G1 (doc) e G2 (`timestamp`) |
| N23 PDF/HTML | Decisão correta e completa; servidor inalterado de propósito |
| Regressões | 45/45 focados, 698+11 suíte, tsc 0, golden 7/7 — tudo reexecutado |

**[APROVADO COM AJUSTES]** — liberar a fatia para testes/commit com G1 corrigido no log antes do commit e G2 como primeiro follow-up do golden.
