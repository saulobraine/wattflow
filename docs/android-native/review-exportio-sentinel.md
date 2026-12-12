# Revisão Sentinel — delta F6S (confinamento IO do fetch de export) — F6T

- **Base:** `feat/android-native`; causa provada no re-smoke F6R (`resmoke2-exports-result.md`): `NetworkOnMainThreadException` em 6/6 toques falhos via logcat `WattFlowStats`. Delta: 2 arquivos (`StatisticsRepository.kt`, `StatisticsViewModelTest.kt`).
- **Método:** leitura do helper/CTs no destino + auditoria de vizinhos por grep + reexecução própria fresca: `testDevDebugUnitTest` com resultados apagados (**85/85, 0 failures/errors/skipped**), `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` **0 errors** (33 warnings + 1 info) — idênticos ao apêndice F6S. Sem emulador (re-smoke F6U é do E2EGuardian).

## Veredito: [APROVADO] — o confinamento em IO fecha a causa sem quebrar o desenho aprovado; zero bloqueios

---

## 1. Confinamento: CONFIRMADO nas duas tentativas, com retomada limpa

- O bloco **inteiro** do helper roda sob `withContext(exportDispatcher)` com `exportDispatcher = Dispatchers.IO` (`StatisticsRepository.kt:115,123-132`): a chamada Retrofit, o consumo completo do corpo (`use { bytes()/string() }`, F6P) **e a retentativa** executam no dispatcher de IO; o resultado (`ByteArray`/`String` já lidos) é o que atravessa de volta ao dispatcher do chamador. Nenhuma leitura de rede acontece após a retomada — a publicação na VM segue sendo atribuição de `StateFlow` em memória.
- **Fecha exatamente o mecanismo provado:** no desenho anterior a chamada suspendia no IO do OkHttp, mas `bytes()`/`string()` executavam na thread de retomada (Main do `viewModelScope`) — leitura bloqueante de socket na Main, barrada pelo StrictMode como `NetworkOnMainThreadException` (RuntimeException, mensagem nula → o fallback silencioso dos smokes). Confinado em IO, não há syscall de rede na Main em nenhuma das tentativas.
- **Nada relaxado:** busca por `StrictMode`/`NetworkPolicy`/`permitAll` em `app/`, `ui/statistics/` e no repositório — zero hits. Sem `GlobalScope`, sem troca do escopo do VM (o `withContext` vive dentro da `suspend fun` do repositório; o VM segue em `viewModelScope`).

## 2. Desenho aprovado preservado: CONFIRMADO

- 1 retentativa terminal só em `IOException`, máximo 2 chamadas, sem loop — o `try/catch` interno é o mesmo do F6N/F6P, apenas embrulhado no `withContext` (`:125-131`).
- HTTP (incl. 401 terminal) e `CancellationException` propagam de imediato nas duas tentativas — inclusive um cancelamento que chegue com o bloco já em IO: o `withContext` propaga o cancelamento ao bloco e o catch específico relança.
- `Log.w` segue **somente** nos catches de export do VM (classe+mensagem, sem corpo/PII — conferido no F6Q, arquivo intocado neste delta) e agora tende a ficar silencioso em sucesso: com a causa removida, o caminho feliz não passa pelos catches. Nenhum log novo foi adicionado em IO ou no helper.

## 3. CT de confinamento: prova genuína; CTs antigos sem afrouxamento

- **Captura real de thread:** o `FlakyBody` estendido registra `Thread.currentThread().name` a cada `read()` (`StatisticsViewModelTest.kt:395,403`) numa lista sincronizada; o CT `export_leitura_roda_em_io_inclusive_na_retentativa` (`:489-518`) assevera 2 chamadas, conteúdo publicado e **todas** as leituras em threads `DefaultDispatcher*` (pool do `Dispatchers.IO`). Não é nome presumido: se o bloco rodasse no Main de teste, os nomes registrados seriam os da thread do scheduler e a asserção falharia. A 1ª tentativa (EOF) e a retentativa (sucesso) são ambas cobertas — o registro acontece antes do lançamento da falha enfileirada (`:403-404`).
- **Cancelamento sem retry** segue provado no nível do corpo: exatamente 1 GET, sem conteúdo, guarda liberada (`:464-484`).
- **Sem afrouxamento:** comparei as asserções atuais com as versões lidas no F6Q — contagens exatas (2/2/1), BOM, `contains("range,24h")`, título do PDF, `exportError` nulo/não-nulo e `exportingCsv == false` estão todos presentes com a mesma força. O que mudou foi só o dreno: `awaitExportSettled` (`:89-103`) espera o voo real em IO terminar (polling de 5ms sobre os estados, teto de 500 tentativas) antes do `runCurrent` final — se o voo não concluir, as asserções seguintes falham (fail-closed), não passam em falso.

## 4. Auditoria de vizinhos: CONFIRMADA como declarada

Busca por `.bytes()`/`.string()`/`.execute()` em `ui/statistics/`, `StatisticsRepository.kt` e `app/`:

- **Únicos pontos de leitura bloqueante:** os dois reads de export (`StatisticsRepository.kt:101,105`) — agora confinados. Nenhum outro `ResponseBody` é consumido manualmente na tela/VM.
- **DTOs (history/statistics/payback) estão corretos como declarados:** os GETs retornam DTOs via conversor kotlinx do Retrofit — o corpo é consumido e parseado na thread do dispatcher do OkHttp, antes de a continuação retomar em Main. Não há leitura bloqueante retomada em Main nesses caminhos; nenhuma correção era necessária ali (e o smoke S1/S4 com retomada em Main passou precisamente por isso).

## 5. Anti-clobber e contagens: CONFIRMADO

- **M4T-1 intacto:** `pendingRange` em `StatisticsViewModel.kt:120,154,213` (arquivo fora do delta); CT de voo com gate verde.
- **M3T-B1/D1 intactos:** `AutomationsViewModelTest` 9/9 e `SessionRepositoryTest` 12/12 na reexecução fresca.
- **JVM monotônica:** 84 → **85** (+1 CT de confinamento; `StatisticsViewModelTest` 19→20). Tabela confere com o apêndice F6S.
- **Lint/assemble:** BUILD SUCCESSFUL; 0 errors, 33 warnings inalterados.

---

## Residual menor nomeado (não-bloqueante)

| ID | Sev. | Onde | Nota |
| :--- | :--- | :--- | :--- |
| IO-P3 | P3 | `StatisticsViewModelTest.kt:89-103` | `awaitExportSettled` usa `Thread.sleep(5)` em polling com teto de 500× (≈2,5s) para esperar o voo em IO real. Funciona e é fail-closed, mas é dependência de tempo de relógio real num ambiente de scheduler virtual — sob CI muito carregado poderia flakear por timeout do helper (nunca por asserção afrouxada). Trocar por `withContext`/suspensão observando o estado eliminaria a fragilidade; oportunidade no hardening seguinte. |

## Síntese

| Item da missão | Resultado |
| :--- | :--- |
| Chamada+consumo em `Dispatchers.IO` nas 2 tentativas; retomada só com resultado | Confirmado — `withContext` envolve o bloco inteiro do helper |
| Desenho preservado (retry único, HTTP/cancel propagam, log só em falha) | Confirmado — helper idêntico por dentro; nenhum relaxamento de StrictMode; VM intocado |
| CT de confinamento genuíno + antigos sem afrouxamento | Confirmado — thread capturada por leitura, incl. retentativa; asserções de contagem/conteúdo intactas |
| Auditoria de vizinhos | Confirmada — só os 2 reads de export são bloqueantes; DTOs via conversor na thread do OkHttp |
| Anti-clobber + reexecução | M3T-B1/D1/M4T-1 intactos; JVM 84→85 fresca, assemble OK, lint 0 errors |

**[APROVADO]** — liberar o delta F6S como está. A confirmação final em runtime (delta=1 com sucesso em todos os toques, log silencioso) é do re-smoke F6U do E2EGuardian; a R-M4-1 fecha lá, não aqui.
