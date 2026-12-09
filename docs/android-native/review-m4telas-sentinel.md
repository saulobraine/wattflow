# Revisão Sentinel — telas M4 (estatísticas + export) — F6F

- **Branch/commit-base:** `feat/android-native` @ `c837815` (+ fatia não commitada M4-telas, só `android/`)
- **Escopo revisado:** 9 arquivos novos (`StatisticsApi`, `StatisticsDtos`, `StatisticsRepository`, `PtBrFormatters`, `StatisticsViewModel`, `StatisticsScreen`, `file_paths.xml`, 2 CTs) + diffs de integração (`AndroidManifest`, `WattFlowNavHost`, `NetworkModule`, `DashboardScreen`, `TestFakes`), cruzados com o golden A12 e os enums do backend (`apiSchemas.ts`).
- **Método:** leitura integral do código novo + reexecução própria: `testDevDebugUnitTest` (resultados apagados antes, reexecução real) **77/77, 0 failures/errors/skipped**, `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` executado fresco com **0 errors / 33 warnings** — idênticos aos números do log. Nenhum arquivo editado pelo Sentinel.

## Veredito: [APROVADO COM AJUSTES] — zero bloqueios

Contrato, estados, export e formatação estão corretos e honestos. O único achado funcional (M4T-1) é toque descartado durante voo — sem risco de dado errado — e o restante é cosmético/robustez menor.

---

## 1. Contrato vs golden: CONFIRMADO campo a campo

Conferido diretamente nas fixtures (não só no log):

- **History bare** (`statisticsApi` sem wrapper): `summary` com os 8 campos do DTO exatamente como `history-24h.json` (3,11 kWh, R$ 2,86, pico 1014 W…); `points` com `timestamp/label/solarWatts/outputWatts/netWatts/batteryPercentage` — shapes idênticos.
- **Statistics** `{success,data}`: DTO usa só o subconjunto financeiro (`financialSavings` com `today/month/total*`, `energyCostPerKwh`, `currencySymbol` — todos conferem com `statistics-main.json`); blocos pesados ignorados via `ignoreUnknownKeys` existente.
- **Payback**: os 15 campos do `PaybackDataDto` existem em `payback.json`; aninhados `simplePayback` (break-even `2028-06-24…`, 18,5 meses) e `tenYearProjection` batem campo a campo. Campos extras do servidor (`discountedPayback`, `amortizationCurvePoints`, `installationDateIso`) ficam fora do DTO e **não são exibidos** — nada recalculado no cliente, payback mostrado como o servidor retorna.
- **Janelas somente suportadas** (enums do backend conferidos em `apiSchemas.ts:580,589,624`): chips = os 5 ranges do history; CSV restrito a `{24h,7d,30d,year}` (`StatisticsViewModel.kt:49`); PDF restrito a `{24h,7d,30d}` ⊆ `period` do reports. Fora do enum: botão desabilitado **e** VM recusa sem chamar a rede (CT prova 0 chamadas). Nenhum parâmetro inventado (`from/to` de aggregates não ligado — desvio declarado no log §5.2, aceitável).
- **Wrapper/erro honesto no parsing:** `success=false` em statistics/payback degrada para `null` → tela mostra “indisponível” (`StatisticsRepository.kt:62-67`), nunca número fabricado.

## 2. Estados honestos: CONFIRMADO

- **Loading:** skeleton rotulado (“Carregando estatísticas…”), sem spinner infinito e sem retry automático.
- **Empty ≠ erro:** `points` vazio mostra “Sem dados de telemetria no período selecionado.” (`StatisticsScreen.kt:343-349`) em estado `Loaded`, separado do `Error` — provado por CT.
- **Erro com retry:** 500 → `Error` → retry → `Loaded` (CT com 2 chamadas); botão “Tentar de novo” desabilitado durante a janela 429 (`:263`).
- **Offline/stale:** repositório devolve o último snapshot bom **por range** como `Stale` explícito com banner na tela (`:286-296`); nada enfileirado (tela não escreve nada).
- **401 → login:** repositório relança 401 de qualquer perna (`StatisticsRepository.kt:85-89`) e a VM limpa a sessão nos três desfechos (`applyErrorSideEffects`, `StatisticsViewModel.kt:206-209`), inclusive no `Stale` e nos exports; navegação via `sessionState` (padrão herdado do M1/M3).
- **429 sem loop:** `Retry-After` tipado vira janela que bloqueia `load()`/`retryLoad()` (`:141`); tela mostra contagem regressiva; nenhuma chamada automática ao expirar.
- **Defaults:** nulos viram “—”/“indisponível” nos formatadores e cards; nenhum `0` fabricado como dado real nas linhas de texto.

## 3. Export: CONFIRMADO (CSV e PDF honestos)

- **CSV:** 1 GET por toque (guarda de voo + 2 CTs de exatamente-1-chamada), bytes crus com BOM preservado até o arquivo, share via `FileProvider` com escopo mínimo real: `exported=false`, `file_paths.xml` só `cacheDir/exports/`, `FLAG_GRANT_READ_URI_PERMISSION`, chooser. Nome do arquivo é `estatisticas-<range>.csv` — **nenhum token/URI de sessão em intent, log ou filename**.
- **PDF = HTML honesto (N23):** `GET reports/export?format=pdf` traz HTML (decisão do backend, conferida em F6C); a tela declara em três lugares que “o servidor entrega o relatório como página para impressão — o PDF é gerado localmente pelo sistema” (`StatisticsScreen.kt:511-513,623-632`). Nunca se afirma PDF do servidor.
- **WebView mínima:** `loadData(html, mime, null)` sem base URL de arquivo, `javaScriptEnabled` nunca ligado (default desligado), sem `addJavascriptInterface`, sem acesso a arquivo local. Impressão via `createPrintDocumentAdapter` + `PrintManager` (padrão do sistema).
- **Falha de export:** mensagem + “Dispensar”, exatamente 1 chamada, sem retry cego (CT).

## 4. Concorrência/VM e formatação: correta, com M4T-1

- Repositório: buscas em paralelo com `history` obrigatória, `CancellationException` relançada (não vira stale), cache concorrente com `synchronized` por range — sem race visível; escrita de cache só em `Fresh`. Cancelamento ao sair da tela: corrotinas em `viewModelScope` (herdado do padrão das telas M1–M3).
- Formatação: `Locale("pt-BR")` explícito e zona `America/Sao_Paulo` explícita em `PtBrFormatters.kt:16-18` — nunca o default do aparelho para número/moeda/datas de contrato. CTs cobrem milhar/vírgula, nulos e virada de dia no fuso.
- `clearSession()` incondicional no 401 (`StatisticsViewModel.kt:207`): mesmo residual aceito da frota (D1/mutex tratam no repositório) — não é achado novo.

### M4T-1 (P2) — toque de chip durante voo é descartado silenciosamente

`load()` testa a guarda de voo **antes** de incrementar o epoch (`StatisticsViewModel.kt:142-143`): `selectRange()` durante uma carga em andamento atualiza `currentRange` (`:121`) mas retorna sem buscar; ao concluir, o estado aplicado é o do range anterior e o chip selecionado volta a “24 horas” fora de `Loaded` (`StatisticsScreen.kt:148-151`). O epoch, sob a guarda CAS, nunca chega a descartar resposta tardia (as cargas são serializadas) — e o CT nomeado `troca_de_periodo_descarta_resposta_tardia_por_epoch` (`StatisticsViewModelTest.kt:232`) só exercita a troca **após** a primeira carga completar, logo não cobre o caminho real. Não há dado errado (o estado sempre rotula o range que buscou); é UX: o segundo toque se perde e o usuário precisa repetir. Correção sugerida: enfileirar o range pendente e disparar ao concluir o voo (ou incrementar epoch + cancelar/relançar) e ajustar o CT para o voo em andamento.

## 5. Anti-clobber e contagens: CONFIRMADO

- **M3T-B1 intacto no destino:** ponto único `forceNewKey` em `AutomationsViewModel.kt:402-409` conferido no arquivo real (comentário e lógica idênticos aos revisados em F5G).
- **D1 intacto:** logout proativo sob o mesmo mutex em `SessionRepository.kt:260-266`; `SessionRepositoryTest` 12/12 na minha reexecução.
- **Diffs de integração aditivos:** NavHost (rota + callback com `launchSingleTop`), Dashboard (parâmetro com default + botão nomeado “Estatísticas”, sem aba morta), NetworkModule (provider), manifest (só o provider novo). Nada das telas M1–M3 reescrito.
- **Contagem JVM monotônica:** 59 → **77** (+18; 11 suítes conferidas nos XMLs, tabela idêntica à do log), zero regressões.

## 6. Desvio Canvas vs Vico: ACEITÁVEL como está

Verificado: **não há Vico** no `libs.versions.toml` nem no `build.gradle.kts` (busca sem hits) — a missão que o citava como presente estava errada, e o PixelCraft agiu certo ao não arrastar dependência nova sem download. O `SeriesChart` em Canvas é honesto nos dados: escala pelos picos reais dos pontos, captions de início/pico/fim vindos dos `label` do servidor, `contentDescription` com pico solar/de saída e nº de pontos (paridade de acessibilidade razoável com lib de chart). Simplificações conhecidas e aceitáveis nesta fatia: eixo-x por índice (buckets uniformes por range, sem escala temporal proporcional) e nenhum tooltip por ponto. Adotar Vico depois é troca localizada — backlog correto, não bloqueio.

---

## Ajustes não-bloqueantes

| ID | Sev. | Onde | Recomendação |
| :--- | :--- | :--- | :--- |
| M4T-1 | P2 | `StatisticsViewModel.kt:142-143` | Toque durante voo se perde (epoch nunca vence a guarda); enfileirar range pendente ou cancelar+relançar, com CT de voo em andamento. |
| M4T-2 | P3 | `StatisticsScreen.kt:126-133` | Botão “Recarregar” habilitado durante a janela 429 (toque vira no-op silencioso na VM); desabilitar/rotular como no card de erro. |
| M4T-3 | P3 | `StatisticsScreen.kt:548-574,589` | Ponto com watts nulo é plotado como 0 (lacuna vira zero no gráfico). No golden os valores são sempre numéricos; se o contrato admitir nulo, quebrar a linha em vez de zerar. |
| M4T-4 | P3 | `StatisticsViewModel.kt:238-243,270-275` | 429 de export arma a janela na VM, mas o `copy` do `Loaded` não reflete `rateLimitedUntilMs` — contagem na tela só aparece após um load. Espelhar o campo no update. |
| M4T-5 | P3 | `StatisticsRepository.kt:92` | `@Streaming` + `.bytes()` materializa o CSV inteiro em memória — ok nos tamanhos atuais (golden 30d ≈ 12 KB); se `year` crescer, stream direto para o arquivo. |
| M4T-6 | P3 | `PtBrFormatters.kt:24` | Moeda forçada para R$ pelo locale; o `currencySymbol` do servidor vem no DTO mas não é usado. Coerente com o produto pt-BR atual — só registrar se um dia houver símbolo configurável. |

## Síntese

| Item | Resultado |
| :--- | :--- |
| Contrato DTOs × golden | Idêntico campo a campo nos 3 payloads; ranges = enums reais do backend, nada inventado |
| Estados honestos | Loading/empty/erro+retry/stale/401/429 todos corretos e testados; sem default fabricado |
| Export CSV/PDF | FileProvider mínimo, BOM preservado, 1 GET/toque; PDF = HTML local honesto, WebView sem JS/arquivo |
| Concorrência/VM | Cache sincronizado, cancelamento relançado; M4T-1 (toque em voo) como único achado funcional |
| Anti-clobber | M3T-B1 e D1 intactos no destino; 59→77 monotônico |
| Desvio Canvas | Aceitável — Vico realmente ausente do stack; gráfico honesto nos dados |
| Reexecução | Testes 77/77 frescos, assemble OK, lint 0 errors/33 warnings |

**[APROVADO COM AJUSTES]** — liberar a fatia M4-telas; M4T-1 como follow-up imediato do PixelCraft (sem bloquear o avanço para o smoke do E2EGuardian).
