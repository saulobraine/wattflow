# Revisão Sentinel — delta F6M (retry único na leitura de export) — F6N

- **Base:** `feat/android-native`; causa no smoke F6I (`smoke-m4-result.md` S5/S6, ressalva R-M4-1 do Certifier). Delta: 2 arquivos (`StatisticsRepository.kt`, `StatisticsViewModelTest.kt`).
- **Método:** leitura do helper e de todos os call-sites + CTs/fake no destino + reexecução própria: `testDevDebugUnitTest` com resultados apagados (**81/81, 0 failures/errors/skipped**), `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` **0 errors** (33 warnings + 1 info). Nenhum arquivo editado pelo Sentinel.

## Veredito: [APROVADO] — retry seguro e confinado como declarado; zero bloqueios

---

## 1. Confinamento do retry: CONFIRMADO em todos os eixos

O helper é privado e minúsculo (`StatisticsRepository.kt:112-120`):

```kotlin
private suspend fun <T> readExportOnceWithTerminalRetry(block: suspend () -> T): T {
    try { return block() }
    catch (cancellation: CancellationException) { throw cancellation }
    catch (error: IOException) { return block() }
}
```

- **Exatamente 1 retentativa terminal:** o segundo `block()` está dentro do `catch` — se ele lançar (inclusive outro `IOException`), a exceção sai direto, sem re-entrar no `try`. Máximo de 2 chamadas, sem loop por construção.
- **Somente os GETs de export:** os dois únicos call-sites são `fetchCsv` (`StatisticsRepository.kt:93-94`) e `fetchReportHtml` (`:97-98`). Nenhuma outra rota (history/statistics/payback, telemetria, controle, auth) passa pelo helper — busca integral no arquivo confirma. As cargas de tela seguem com 1 chamada por range, como no smoke S1.
- **Somente `IOException` de transporte:** erro HTTP de status chega como `HttpException` do Retrofit (não é `IOException`) e propaga sem retentar; 401 terminal pós-authenticator idem — o `TokenAuthenticator` retorna `null` no 401 definitivo (`TokenAuthenticator.kt:84`), o OkHttp devolve a resposta 401 original e o Retrofit lança `HttpException` tipada (a VM limpa a sessão uma vez, sem segunda chamada). Nuance verificada e aceitável: uma `IOException` **transitória de renovação** dentro do authenticator (`TokenAuthenticator.kt:73-77`, que preserva a sessão por desenho M1-B1) também seria retentada uma vez pelo helper — comportamento limitado a 2 chamadas e coerente com a semântica transitória; não é bypass de nenhuma regra.
- **Cancelamento:** `CancellationException` é relançada antes do catch de `IOException` e nunca conta como falha retentável — cancelar a tela durante a retentativa aborta na hora, sem segunda chamada.

## 2. CTs de contagem exata: CONFIRMADOS, e o fake reproduz a assinatura observada

Os 4 casos em `StatisticsViewModelTest.kt:306-396` travam os números com contadores do fake (não com mocks de expectativa vaga):

| Caso | Fake | Asserções |
| :--- | :--- | :--- |
| CSV transitório → sucesso (`:306`) | 1ª leitura `EOFException()`, 2ª devolve CSV com BOM | exatamente **2 chamadas**, `ExportContent.Csv` com primeiro char `\uFEFF`, `exportError == null`, `exportingCsv == false` |
| PDF transitório → sucesso (`:333`) | 1ª `EOFException()`, 2ª devolve HTML | exatamente **2 chamadas**, HTML contém “Relatório Analítico”, sem erro |
| CSV persistente (`:360`, substitui o antigo “não faz retry cego”) | toda leitura `EOFException()` | exatamente **2 chamadas** (nunca loop), `exportContent == null`, `exportError` presente, guarda liberada |
| CSV erro HTTP (`:380`) | `httpError(500)` | exatamente **1 chamada**, erro na tela |

A assinatura reproduzida é a observada no smoke: falha de leitura **após** o 200, `EOFException` sem mensagem (a mesma classe que produzia o fallback de mensagem nula na tela). O fake lança na fronteira da API (`exportCsvHandler`), que é exatamente onde uma `IOException` de leitura de corpo emerge para o repositório no cliente real (Retrofit suspend + `.bytes()`) — a retentativa exercita o caminho inteiro helper→VM→estado. Não é um erro inventado mais fácil: o caso HTTP prova o negativo com o mesmo contador.

## 3. Integridade e VM: CONFIRMADO

- **Sem concatenação nem corpo meio-lido reusado:** cada tentativa invoca o `block()` do zero — nova chamada Retrofit, novo `ResponseBody`. `.bytes()`/`.string()` só entregam o corpo completo ou lançam; o buffer parcial da tentativa morta é local ao primeiro `ResponseBody` e descartado com a exceção. O CT do CSV assevera o BOM no conteúdo final (primeiro char), e o do PDF assevera título/HTML íntegros da segunda leitura.
- **Cancelamento/epoch preservados:** o retry vive dentro da mesma corrotina de export da VM, sob a guarda `exportInFlight`: um segundo toque durante a retentativa retorna sem chamar a rede (nada de resultado duplo/velho); cancelamento do `viewModelScope` propaga `CancellationException` nas duas tentativas e o `finally` libera a guarda sem publicar `ExportContent` velho. A semântica “1 toque = no máximo 2 GETs idempotentes, 0 escritas” está intacta.
- **Timeouts intocados:** nenhum valor de timeout foi alterado nesta fatia (a eliminação da hipótese de timeout no apêndice está correta: 15s configurados vs respostas ≤774ms no log do backend, e timeout lançaria exceção com mensagem, não o fallback nulo observado).

## 4. Anti-clobber e contagens: CONFIRMADO

- **M4T-1 intacto:** `pendingRange` em `StatisticsViewModel.kt:120,154,213` (arquivo fora do delta F6M, reconferido no destino); CT de voo com gate segue verde na reexecução.
- **M3T-B1/D1 intactos:** `AutomationsViewModelTest` 9/9 e `SessionRepositoryTest` 12/12 na minha reexecução fresca.
- **JVM monotônica:** 78 → **81** (+3 líquidos: 1 caso substituído, 3 novos de retry; `StatisticsViewModelTest` 13→16). Tabela por suíte idêntica à do apêndice F6M.
- **Lint/assemble:** BUILD SUCCESSFUL; lint 0 errors, 33 warnings inalterados.

---

## Residual menor nomeado (não-bloqueante)

| ID | Sev. | Onde | Nota |
| :--- | :--- | :--- | :--- |
| E-P3 | P3 | `StatisticsViewModelTest.kt` (ausência) | Não há CT de cancelamento **durante** a retentativa (toque→cancelar no meio da 1ª leitura). O caminho é estruturalmente seguro (catch específico + guarda no `finally`, lido no código), mas um caso com gate+cancel seria o fechamento simétrico dos CTs de contagem. Oportunidade no hardening M5, junto de M4T-5 (stream p/ arquivo) — com a ressalva do apêndice mantida: corpo inteiro segue lido antes de entregar, como no desenho atual. |

## Síntese

| Item da missão | Resultado |
| :--- | :--- |
| 1 retentativa, só exports, só `IOException` de transporte | Confirmado por leitura do helper + call-sites únicos; HTTP/401/cancelamento propagam sem retentar |
| CTs de contagem exata c/ assinatura real (EOF sem mensagem) | Confirmados: transitório 2+sucesso (CSV c/ BOM, PDF c/ título), persistente exatamente 2, HTTP exatamente 1 |
| Integridade pós-retry + cancelamento/epoch da VM | Confirmado: corpo novo por tentativa, sem concatenação; guarda de voo e cancelamento intactos |
| Anti-clobber + reexecução | M4T-1/M3T-B1/D1 intactos; JVM 78→81 fresca, assemble OK, lint 0 errors |

**[APROVADO]** — liberar o delta F6M como está. A prova final da causa-raiz em runtime (re-smoke S5/S6 com 1 toque) é do E2EGuardian (F6O), conforme a missão; R-M4-1 só fecha com esse re-smoke, mas o desenho do retry está correto e confinado.
