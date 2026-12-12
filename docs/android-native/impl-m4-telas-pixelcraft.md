# Impl M4 — Telas de Estatísticas + Export (PixelCraft)

- **Branch confirmada antes de codar:** `feat/android-native`.
- **Contrato consumido:** `docs/android-native/impl-m4-backend.md` (SEN-24/SEN-37/N21/N22/N23 + tabela §7 + decisão PDF §5), golden A12 (`statistics-main.json`, `history-24h.json`, `payback.json`, `statistics-export-30d.csv`), plano §5.4 e certificação M3 (R-M2-2/R-M2-5 avaliadas no §5).
- **Escopo:** somente `android/` + este relatório. Sem commits, sem backend web, sem EcoFlow real.
- **Anti-clobber:** staging (`stageM1`) conferido linha a linha contra o `android/` real antes de editar (Dashboard/NavHost/NetworkModule diff-zero; manifest copiado do real para o staging antes da edição). Cópia final **arquivo a arquivo** (14 arquivos). Marcadores herdados reconferidos no destino: M3T-B1 no `AutomationsViewModel.kt:402-409` (ponto único `forceNewKey`) e a prova D1 nos 12 CTs do `SessionRepositoryTest` verdes.

## 1. Implementado

### 1.1 Acesso e dados

- `data/remote/api/StatisticsApi.kt` (novo): `GET /api/statistics`, `GET /api/statistics/history?range=`, `GET /api/finance/payback`, `GET /api/statistics/export` (@Streaming, CSV) e `GET /api/reports/export?format=pdf&period=` (@Streaming, HTML — decisão N23). Tudo GET: exportar nunca é escrita, sem chave de idempotência e sem retry cego (1 chamada por toque).
- `data/remote/dto/StatisticsDtos.kt` (novo): shapes do golden — history **bare** (`{range, summary, points}`, sem wrapper), statistics `{success,data}` com `financialSavings`, payback completo (`simplePayback`, `tenYearProjection`). O `ignoreUnknownKeys` já existente absorve os blocos pesados não usados (`atsHealth`, `bmsAnalytics`, forecast).
- `data/repository/StatisticsRepository.kt` (novo): cache em memória da última carga boa **por range**; offline/429/5xx devolve o snapshot como **Stale** explícito (nunca finge dado novo, nunca enfileira escrita). A série (history) é obrigatória; financeiros/payback degradam para null ("indisponível") sem derrubar a tela — exceto 401, que sempre propaga para a limpeza de sessão.
- Provider Hilt `provideStatisticsApi`; rota `statistics` no NavHost; botão **Estatísticas** nomeado no Dashboard (sem aba morta).

### 1.2 ViewModel (`ui/statistics/`)

- **Ranges suportados, nunca inventados** (`StatisticsRanges`): chips 24h / 7 dias / 30 dias / Ano / Hoje × ontem (history aceita os cinco). CSV cobre 24h/7d/30d/year; PDF cobre period=24h/7d/30d — fora do enum, o botão nem é habilitado e o VM recusa por construção (0 chamadas).
- **Epoch:** troca de período dispara uma requisição explícita (sem polling); resposta tardia de range anterior é descartada. 401 limpa a sessão (navegação ao login via `sessionState`, mesmo padrão do M1/M3).
- **429:** `Retry-After` tipado vira janela bloqueando retry/recarga nos dois lados (VM guarda; tela mostra contagem) — sem loop, sem chamada durante a janela.
- **Export:** `exportCsv()` baixa os bytes crus (BOM do servidor preservado) para o conteúdo ser compartilhado; `exportPdf()` traz o HTML do relatório. Falha = mensagem + dispensar, exatamente 1 chamada (provado nos testes).
- **Formatação pt-BR explícita** (`PtBrFormatters`): `Locale("pt-BR")` fixo (nunca o default do aparelho) para R$, kWh, W, % e datas ISO→`dd/MM/yyyy` em America/Sao_Paulo.

### 1.3 Tela (`ui/statistics/StatisticsScreen.kt`, novo)

- **Estados em tudo:** skeleton rotulado (sem spinner infinito), vazio honesto ("Sem dados de telemetria no período" ≠ erro), erro com retry (bloqueado na janela 429), stale offline com banner ("mostrando os últimos dados carregados"), 401 → login.
- **Resumo:** gerado/consumido/líquido, economia do período, picos, autonomia da rede e economia hoje/mês/total — todos vindos do servidor, formatados pt-BR.
- **Gráfico de série temporal em Canvas** (área solar + linha de saída, escala pelos picos reais, captions início/pico/fim, `contentDescription` com os valores): **desvio declarado** — o Vico não está no stack (ausente do `libs.versions.toml` e do cache Gradle, apesar de a missão citá-lo como presente); Canvas evita dependência nova sem download. Adotar Vico fica como decisão/backlog (§5).
- **Payback:** exibido como o servidor calcula (acumulado, amortizado %, saldo restante, break-even estimado/atual, projeção 10 anos) — nada recalculado no cliente; não-configurado vira texto honesto apontando os ajustes.
- **Export CSV:** share intent `ACTION_SEND` com `FileProvider` restrito a `cacheDir/exports/` (authority `${applicationId}.fileprovider`, sem permissão ampla nova; manifest + `res/xml/file_paths.xml`).
- **PDF honesto (N23):** o HTML do servidor é carregado numa WebView de pré-visualização e impresso via `PrintManager`/`PrintDocumentAdapter`; textos declaram "o servidor entrega o relatório como página para impressão — o PDF é gerado localmente pelo sistema". Nunca se afirma PDF gerado no servidor.

## 2. Testes (oráculo = valores literais do golden + contadores do fake)

`ui/statistics/StatisticsViewModelTest.kt` (12) + `PtBrFormattersTest.kt` (6) + `FakeStatisticsApi` em `TestFakes`:

1. `parsing_history_golden_24h` / `parsing_statistics_e_payback_golden` — decode dos JSONs literais dos fixtures A12 (3,11 kWh, R$ 2,86, pico 1014 W, break-even 2028-06-24…).
2. `carga_ini_c_carrega_serie_resumo_e_payback`, `periodo_vazio_e_empty_honesto_nao_erro`, `erro_de_carga_vira_erro_com_retry` (500 → Error → retry → Loaded, 2 chamadas).
3. `offline_mostra_cache_como_stale` (IOException no refresh → `isStale=true` com os pontos anteriores).
4. `limite_429_bloqueia_retry_ate_janela` (Retry-After 60: retry durante a janela = 0 chamadas; após avançar o relógio fake, carrega).
5. `troca_de_periodo_descarta_resposta_tardia_por_epoch` (ranges registrados `[24h, 7d]`).
6. `export_csv_um_get_com_bom_preservado` (1 chamada, BOM `\uFEFF` intacto, nome `estatisticas-24h.csv`), `export_csv_falho_nao_faz_retry_cego` (1 chamada, erro exposto), `export_fora_do_enum_nao_chama_servidor` (today-vs-yesterday: 0 chamadas nos dois exports), `export_pdf_traz_html_do_relatorio` (HTML com "Relatório Analítico" e o período).
7. `PtBrFormattersTest` — R$ com milhar/vírgula, kWh, W, %, nulos → "—", ISO→data pt-BR com fuso de São Paulo (incl. virada de dia).

## 3. Resultados reais

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 2m 9s

testDevDebugUnitTest (test-results/*.xml):
  AppErrorTest .................... 3 tests
  IdempotencyKeyInterceptorTest ... 3 tests
  TokenAuthenticatorTest .......... 6 tests
  TokenAuthenticatorTransientTest . 5 tests
  SessionRepositoryTest ........... 12 tests (D1 intacto)
  TelemetryRepositoryTest ......... 8 tests
  AutomationsViewModelTest ........ 9 tests (M3T-B1 intacto)
  ControlViewModelTest ............ 8 tests
  LoginViewModelTest .............. 5 tests
  StatisticsViewModelTest ......... 12 tests (novo, M4)
  PtBrFormattersTest .............. 6 tests (novo, M4)
  TOTAL ........................... 77 tests, 0 failures/errors/skipped

lintDevDebug: 0 errors, 33 warnings (os mesmos do scaffold)
APK dev debug: 11.595.167 bytes
```

Antes: 59 testes. Depois: **77 testes** (+18). Regressão zero.

Ambiente: `JAVA_HOME=<LOCALAPPDATA>\Programs\Temurin\jdk-17`, `ANDROID_HOME=<LOCALAPPDATA>\Android\Sdk`. Sem emulador nesta fatia (smoke é do E2EGuardian).

## 4. Arquivos (somente `android/`, cópia arquivo a arquivo — 14)

Novos: `data/remote/api/StatisticsApi.kt`, `data/remote/dto/StatisticsDtos.kt`, `data/repository/StatisticsRepository.kt`, `ui/statistics/PtBrFormatters.kt`, `ui/statistics/StatisticsViewModel.kt`, `ui/statistics/StatisticsScreen.kt`, `res/xml/file_paths.xml`, `test/.../ui/statistics/StatisticsViewModelTest.kt`, `test/.../ui/statistics/PtBrFormattersTest.kt`.

Alterados: `core/di/NetworkModule.kt` (provider), `app/WattFlowNavHost.kt` (rota), `ui/dashboard/DashboardScreen.kt` (botão), `AndroidManifest.xml` (FileProvider), `test/support/TestFakes.kt` (`FakeStatisticsApi`).

## 5. Decisões, backlog herdado e pendências declaradas

1. **Gráfico em Canvas, não Vico:** o Vico não está no stack (toml/cache conferidos) — Canvas entrega a série sem dependência/download novos. Se o Maestro optar por Vico, é troca localizada no `SeriesChart` (dados já tipados); dono: PixelCraft, fatia própria.
2. **Aggregates não ligado:** o gráfico usa `history` (ranges N21 completos); `aggregates?granularity&from/to` fica disponível no contrato para a tela de configurações/histórico longo (M5) — não inventada janela `from/to` nesta fatia.
3. **R-M2-5 (readback AC em LIVE) adiada:** mora no `ControlViewModel`/polling do Dashboard, fora dos arquivos desta fatia; forçar a troca aqui alargaria o raio de regressão do M4. Dono: PixelCraft, fatia de hardening do M5 (mesma superfície do sync).
4. **R-M2-2 (sync manual) adiada:** idem — o gesto pertence ao Dashboard/TelemetryRepository. Dono: PixelCraft, hardening M5.
5. **N2 do M3 (Recarregar durante Saving) e N3 (horário intermediário null):** seguem como registrados em `impl-m3-fixes-pixelcraft.md` §3 (PixelCraft/M5 e Backend, respectivamente) — inalterados aqui.
6. **Assert instrumentado do PDF (§5 do log backend):** o HTML capturado é o mesmo entregue à WebView (título/período provados no teste JVM do repositório/VM); a prova visual do diálogo de impressão é do smoke do E2EGuardian com emulador.

---

## Apêndice F6H — correções M4T-1/M4T-2/M4T-3 (revisão `review-m4telas-sentinel.md`)

Branch `feat/android-native` reconfirmada; staging diff-zero vs real antes de editar; cópia arquivo a arquivo (3 arquivos: `StatisticsViewModel.kt`, `StatisticsScreen.kt`, `StatisticsViewModelTest.kt`); M3T-B1 reconferido no destino (`AutomationsViewModel.kt:382,402`) e D1 pela suíte do `SessionRepositoryTest` (12/12).

- **M4T-1 (P2) — toque durante voo enfileirado.** Decisão: **fila de um pendente** (`pendingRange`), não cancelar+relançar. Justificativa: cancelar+relançar exigiria plumbing de `Job` e mudaria a semântica de cancelamento do repositório (o `coroutineScope` com três pernas passaria a depender do cancelamento chegar a todas); a fila preserva a serialização CAS atual e o epoch como estão — ao concluir o voo, o `finally` dispara o load do pendente se divergir do range aplicado. CT novo `toque_durante_voo_aplica_range_final` com gate determinístico (`CompletableDeferred`): voo 24h travado → toque 30d (1 chamada, `Loading`) → abre o gate → estado final rotulado `30d`, ranges `[24h, 30d]`.
- **M4T-2 — Recarregar travado na janela 429.** O botão da AppBar agora é `enabled` só fora da janela (`rateLimitedUntilMs` do estado + ticker de 1s já existente); expirada a janela, reabilita sem nova chamada automática. A guarda do VM segue como segunda camada.
- **M4T-3 — nulo quebra a linha no Canvas.** `solarWatts`/`outputWatts` nulos não são mais plotados como zero: a série é desenhada por trechos entre pontos não-nulos consecutivos (área+linha solar por trecho; linha de saída por trecho); ponto isolado entre nulos vira ponto solto (`drawCircle`). Mesma regra dos cards: nulo = indisponível, nunca zero fabricado. No golden os valores são sempre numéricos — o comportamento novo só aparece com nulos reais do contrato.
- **Backlog nomeado (sem implementar, conforme a missão):** M4T-4 (429 de export espelhar `rateLimitedUntilMs` no `Loaded`) — dono PixelCraft, hardening M5; M4T-5 (`@Streaming` + `.bytes()` materializa o CSV em memória; stream para arquivo se `year` crescer) — dono PixelCraft, hardening M5; M4T-6 (símbolo de moeda forçado R$ pelo locale vs `currencySymbol` do servidor) — dono PixelCraft/Backend se um dia houver moeda configurável.

**Números reais da fatia F6H:**

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 50s

StatisticsViewModelTest ......... 13 tests (12 + 1 novo do M4T-1)
PtBrFormattersTest .............. 6 tests
TOTAL ........................... 78 tests, 0 failures/errors/skipped (antes: 77)
lintDevDebug: 0 errors, 33 warnings
```

Sem commits, sem backend web, sem EcoFlow real.

---

## Apêndice F6M — falha intermitente do fetch de export (smoke S5/S6)

Branch `feat/android-native` reconfirmada; staging diff-zero vs real antes de editar (`StatisticsRepository.kt`, `StatisticsViewModelTest.kt`); cópia arquivo a arquivo (2 arquivos); M4T-1 reconferido no destino (`StatisticsViewModel.kt:120,154,213`), M3T-B1/D1 pela suíte verde (arquivos intocados nesta fatia).

**Causa-raiz (provada por eliminação sobre a evidência do smoke F6I).** O servidor respondeu **200 em todos os toques**, com tempos de 15–774ms nos logs do backend (`smoke-m4-evidence/counts.txt`), exatamente 1 GET por toque; o app caiu em `exportError` com o texto-fallback ("Não foi possível gerar o CSV." / "…carregar o relatório."), que no código só aparece quando `error.message == null` (`StatisticsViewModel.kt`, catches de export). Hipóteses percorridas:

1. **Timeout curto — descartada.** O cliente autenticado usa readTimeout de 15s (`NetworkModule.plainClientBuilder`) contra respostas de ≤774ms; e um timeout de leitura lançaria `SocketTimeoutException` com mensagem ("timeout"), não o fallback de mensagem nula observado.
2. **Estado/epoch descartando sucesso como erro — descartada.** As transições de export são cobertas por JVM (sucesso publica `ExportContent` e limpa a guarda no `finally`); o mesmo caminho de tela (share/print) funcionou intacto no 4º/5º toque, sem nenhuma mudança de código entre eles.
3. **Leitura do corpo `@Streaming` — confirmada como classe da falha.** `fetchCsv().bytes()` / `fetchReportHtml().string()` lançavam exceção de transporte **sem mensagem** (assinatura de EOF/reset no meio do corpo) após um 200 rápido, de forma intermitente por conexão (túnel `adb reverse` + servidor dev em streaming), sucedendo na retentativa manual do usuário. O OkHttp retenta pedidos idempotentes apenas sobre conexão reusada parada — nunca um corpo já parcialmente consumido.

**Correção (mínima, desenho aprovado explicitamente).** Uma única retentativa **terminal** confinada às duas leituras de export do repositório (`readExportOnceWithTerminalRetry`), somente em `IOException` de transporte: erro HTTP/negócio (incl. 401 terminal pós-authenticator) e `CancellationException` propagam de imediato; no máximo 2 chamadas — sem loop, sem escrita envolvida (export é GET idempotente; nada é duplicado). Justificativa: a falha observada é transitória por conexão e recuperável (o toque manual seguinte sempre sucedia); transformar essa recuperação em uma retentativa limitada elimina a fricção sem retry cego. Timeouts **não** foram tocados (sem evidência que os incrimine).

**Por que o 4º/5º toque sucedia:** a falha era por conexão/transporte, não determinística no código — cada toque abria uma leitura nova; quando a leitura do corpo completava sem corte, o fluxo inteiro (arquivo+chooser / WebView+PrintManager) funcionava.

**CTs novos/revisados** (`StatisticsViewModelTest`, fake com a assinatura observada — `EOFException` sem mensagem):
- `export_csv_falha_transitoria_de_leitura_depois_sucesso` — 1ª leitura EOF → sucesso na retentativa: 2 chamadas, CSV com BOM, sem `exportError`.
- `export_pdf_falha_transitoria_depois_sucesso` — idem no HTML do relatório: 2 chamadas, título/período presentes.
- `export_csv_falha_persistente_uma_retentativa_e_erro` (substitui o antigo `...nao_faz_retry_cego`, cuja expectativa de 1 chamada era o desenho anterior) — EOF persistente: exatamente 2 chamadas e erro na tela.
- `export_csv_erro_http_nao_retenta` — HTTP 500: 1 chamada só (erro de negócio não é falha de leitura).

**Backlog residual:** M4T-5 (stream direto para arquivo em vez de `.bytes()` em memória) segue no hardening M5 — com a retentativa, o corpo é lido por inteiro antes de entregar, como já era; se `year` crescer a ponto de pesar, o desenho muda para arquivo temporário com a mesma retentativa terminal na abertura. Nenhum outro resíduo: a causa era do cliente (leitura), não do servidor — nada a reportar ao backend.

**Números reais da fatia F6M:**

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 1m 37s

StatisticsViewModelTest ......... 16 tests (13 + 3 líquidos: 1 substituído, 3 novos)
PtBrFormattersTest .............. 6 tests
TOTAL ........................... 81 tests, 0 failures/errors/skipped (antes: 78)
lintDevDebug: 0 errors, 33 warnings
```

Sem commits, sem backend web, sem tocar timeouts, sem EcoFlow real.

---

## Apêndice F6P — segunda investigação (re-smoke F6O: retry nunca disparou)

Branch `feat/android-native` reconfirmada; staging diff-zero vs real antes de editar; cópia arquivo a arquivo (3 arquivos); M3T-B1 reconferido no destino (`AutomationsViewModel.kt:382`), M4T-1 e D1 pela suíte verde (arquivos intocados).

**Correção ao Apêndice F6M.** A conclusão do F6M ("falha transitória de leitura `IOException`") foi **refutada pelo re-smoke F6O** (`resmoke-exports-result.md` + `resmoke-exports-evidence/counts.txt`): em 6 toques falhos (CSV [S,F,F], PDF [F,F,F]) o backend registrou **exatamente 1 GET por toque** (200 sempre, 15–774ms) — a retentativa terminal do F6M jamais somou um segundo GET, nem nos sucessos. Se a exceção fosse `IOException` (EOF inclusive) lançada dentro do bloco protegido, o helper teria retentado e o segundo GET teria aparecido no backend em ao menos parte dos casos.

**Mapeamento completo dos dois exports (código atual, arquivo:linha).**

| Passo | CSV | PDF | Em relação ao try do helper |
| :--- | :--- | :--- | :--- |
| Chamada + consumo do corpo | `StatisticsRepository.kt:94` → `api.exportCsv(range).bytes()` | `:98` → `api.exportReportHtml(period).string()` | **Dentro** — o lambda inteiro roda sob o try de `readExportOnceWithTerminalRetry` (`:112-120`). A hipótese "consumo fora do try" é **falsa** no código atual |
| Publicação do resultado | `StatisticsViewModel.kt:253` (`_exportContent`) | `:285` | Fora (pós-leitura; atribuição de StateFlow não lança) |
| Share/preview | `StatisticsScreen.kt` (`shareCsv`: arquivo+FileProvider+chooser) | WebView `loadData` + PrintManager | Fora (pós-leitura; exceção aqui **não** gera `exportError` — cairia no escopo do efeito, não no catch do VM) |
| `exportError` na tela | catches do VM `:256-264` / `:288-296` — **únicos** lugares que gravam o campo; o texto-fallback exige `error.message == null` | idem | — |

**Passo falho provado (por eliminação, com arquivo:linha).** A falha está **dentro** do fetch (`StatisticsRepository.kt:94/98`, sob o try): (a) delta=1 em 6/6 falhas ⇒ a exceção real **não é** `IOException` — EOF/`IOException` dispararia a retentativa e um 2º GET apareceria no backend; (b) o texto-fallback na tela ⇒ `message == null`; (c) passos pós-leitura (share/preview) não têm caminho para `exportError`; (d) `applyErrorSideEffects`/`toAppError` lançando impediria a própria gravação do fallback (e derrubaria a corrotina) — não observado. Classe exata **não classificável sem log de device** — os candidatos restantes são exceções não-`IOException` da camada de consumo/conversor do corpo `@Streaming` (ex.: estado do `ResponseBody`/okio) ou uma 2ª tentativa que morre antes de chegar ao backend (indistinguível só pelos counts). **Era exatamente isso que faltava:** o catch gravava só o estado, sem log — silencioso no logcat (confirmado no F6O).

**Correção (mínima, confinada, desenho F6M/F6N preservado).**
1. **Leitura completa explicitamente dentro do escopo:** `api.exportCsv(range).use { it.bytes() }` / `.use { it.string() }` (`StatisticsRepository.kt:94-100`) — chamada + consumo total + fechamento do corpo sob o try do helper; retentativa continua **só** `IOException`, máx. 2 chamadas, HTTP/cancelamento propagam.
2. **Log diagnóstico somente nos catches de export** (`StatisticsViewModel.kt`, `logExportFailure`): `Log.w` com **classe + mensagem** da exceção (zero corpo/token/PII), protegido por `runCatching` para o stub de `Log` em teste JVM (no device loga normalmente). O próximo re-smoke classifica a classe real no logcat (`WattFlowStats`).

**Por que os CTs do F6M não capturavam:** eles simulavam a falha **no nível da chamada** (o handler lançava `EOFException` antes de devolver corpo) — um caminho que o código real cobre, mas não o que o device exercita. Os CTs antigos seguem verdes (o desenho continua correto para `IOException`); os novos atacam o **nível do corpo**:

- `export_csv_eof_na_leitura_do_corpo_recupera_na_retentativa` — `FlakyBody` cujo `read()` lança `EOFException` na 1ª leitura: sucesso na retentativa, **exatamente 2 GETs**, conteúdo íntegro (BOM + linhas).
- `export_csv_eof_persistente_na_leitura_para_em_duas_chamadas` — EOF em toda leitura: 2 GETs e erro na tela.
- `export_cancelamento_durante_leitura_propaga_sem_retry` — `CancellationException` na leitura: propaga, **1 GET**, sem conteúdo, guarda limpa.

**Backlog residual:** M4T-5 (stream direto p/ arquivo) segue no hardening M5. A classificação final da exceção real depende do re-smoke com o novo log — se confirmar uma classe não-`IOException` específica do consumo, a correção seguinte alarga o catch **só** para essa classe, com evidência. Nada de servidor: backend 200 rápido em todos os toques (nada a reportar ao backend).

**Números reais da fatia F6P:**

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 1m 38s

StatisticsViewModelTest ......... 19 tests (16 + 3 novos em nível de corpo)
PtBrFormattersTest .............. 6 tests
TOTAL ........................... 84 tests, 0 failures/errors/skipped (antes: 81)
lintDevDebug: 0 errors, 33 warnings
```

Sem commits, sem backend web, sem retry de POST, sem loop.

---

## Apêndice F6S — causa provada no logcat e confinamento em IO

Branch `feat/android-native` reconfirmada; staging diff-zero vs real antes de editar; cópia arquivo a arquivo (2 arquivos: `StatisticsRepository.kt`, `StatisticsViewModelTest.kt`); marcadores reconferidos no destino: `use{}` F6P + helper F6M (`StatisticsRepository.kt:124`), M4T-1 (`StatisticsViewModel.kt:123,157,216`), M3T-B1/D1 pela suíte verde (arquivos intocados).

**Classe provada (F6R, logcat por toque).** Os 6 toques falhos de CSV/PDF logaram via tag `WattFlowStats` (log do F6P): `export csv|pdf falhou: NetworkOnMainThreadException: null` — RuntimeException, mensagem nula, delta=1 sempre. Mecanismo: o `viewModelScope` retoma em **Main** após a chamada Retrofit; o consumo do corpo (`bytes()`/`string()` do `ResponseBody @Streaming`, mesmo sob `use{}`) é leitura bloqueante de socket **na thread chamadora (Main)**, que o StrictMode barra. Os sucessos intermitentes de F6I/F6O eram leituras já integralmente bufferizadas na retomada (sem syscall de rede → sem exceção) — intermitência explicada sem nenhuma outra hipótese. Como `NetworkOnMainThreadException` não é `IOException`, o desenho F6M corretamente não retentava (delta=1 ✓); o F6P a deixou classificável.

**Correção (mínima, confinada ao fetch de export).** Todo o bloco do helper `readExportOnceWithTerminalRetry` — chamada + consumo completo do corpo (`use{}`) + retentativa — passou a rodar sob `withContext(exportDispatcher)` com `exportDispatcher = Dispatchers.IO` (`StatisticsRepository.kt:107-127`). Desenho intacto: 1 retentativa só em `IOException`, máx. 2 chamadas, HTTP/cancelamento propagam, `Log.w` só nos catches do VM. Sem relaxar NetworkPolicy/StrictMode, sem GlobalScope, sem trocar o escopo do VM.

**Auditoria de vizinhos (mesmo padrão).** Busca por `bytes()`/`string()`/`execute()` em `ui/statistics/` + `StatisticsRepository.kt`: **únicos** pontos são os dois reads de export (agora confinados). Os demais GETs (history/statistics/payback) retornam DTOs: o conversor kotlinx do Retrofit consome o corpo na thread do dispatcher do OkHttp durante o parse, **antes** da retomada em Main — sem leitura bloqueante retomada em Main, sem correção necessária ali.

**CTs.** Novo `export_leitura_roda_em_io_inclusive_na_retentativa`: o `FlakyBody` registra a thread de cada `read()` (1ª tentativa EOF + retentativa com sucesso) — todas `DefaultDispatcher` (pool do IO), 2 chamadas, conteúdo publicado. Os CTs de export existentes (F6M nível-chamada + F6P nível-corpo, incl. cancelamento sem retry) foram adaptados ao hop real de dispatcher (`awaitExportSettled`: drena o launch até o `withContext(IO)`, aguarda o voo em IO real e drena a retomada) e seguem verdes.

**Números reais da fatia F6S:**

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 1m 16s

StatisticsViewModelTest ......... 20 tests (19 + 1 novo de confinamento)
PtBrFormattersTest .............. 6 tests
TOTAL ........................... 85 tests, 0 failures/errors/skipped (antes: 84)
lintDevDebug: 0 errors, 33 warnings
```

Sem commits, sem backend web, sem tocar NetworkPolicy/StrictMode. O próximo re-smoke deve confirmar delta=1 com sucesso em todos os toques (ou delta=2 só quando houver IOException real de transporte).
