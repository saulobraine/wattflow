# Revisão Sentinel — delta F6P (leitura explícita + log diagnóstico de export) — F6Q

- **Base:** `feat/android-native`; contexto: F6M aprovado no F6N foi refutado em runtime pelo re-smoke F6O (retry nunca disparou: delta=1 GET em 6/6 falhas). Delta F6P: 3 arquivos (`StatisticsRepository.kt`, `StatisticsViewModel.kt`, `StatisticsViewModelTest.kt`).
- **Método:** leitura do código novo no destino (helper, call-sites, `logExportFailure`, `FlakyBody`, CTs) + reexecução própria fresca: `testDevDebugUnitTest` com resultados apagados (**84/84, 0 failures/errors/skipped**), `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` **0 errors** (33 warnings + 1 info) — idênticos ao apêndice. Sem emulador nesta missão (re-smoke F6R é do E2EGuardian).

## Veredito: [APROVADO] — desenho F6M/F6N preservado, leitura confinada no escopo, log seguro; zero bloqueios

Nota de escopo (da própria missão): a classe exata da exceção real do device só fecha no re-smoke F6R via logcat. Este parecer julga o que o código **garante** — sem afirmar a classe ainda desconhecida.

---

## 1. Leitura completa explícita sob o try: CONFIRMADO

- `api.exportCsv(range).use { it.bytes() }` e `api.exportReportHtml(period).use { it.string() }` (`StatisticsRepository.kt:97-102`): chamada, consumo total do corpo e fechamento (`ResponseBody.use` → `close()`) estão integralmente dentro do lambda executado sob o `try` do helper (`:116-124`). Não existe mais caminho em que o corpo seja consumido fora do escopo retentável.
- **Desenho aprovado intacto:** o helper é o mesmo do F6N — exatamente 1 retentativa terminal, só `IOException`, máximo 2 chamadas, `HttpException` (status/401) e `CancellationException` propagam de imediato, zero mudança nas demais rotas (helper privado, 2 call-sites únicos nos GETs de export).
- **Ganho lateral correto do `use{}`:** no desenho anterior, uma leitura que lançava deixava o corpo sem fechar (conexão descartada pelo OkHttp). Agora o `close()` roda em sucesso e em falha; se o próprio `close()` lançar `IOException` após leitura completa, o helper retenta uma vez e devolve o corpo da segunda leitura (GET idempotente — bytes equivalentes, sem duplicidade de efeito).

## 2. Log diagnóstico: CONFIRMADO seguro e confinado

- **Somente nos catches de export:** único `Log.w` do par de arquivos, dentro de `logExportFailure` (`StatisticsViewModel.kt:320-327`), chamado apenas dos dois catches de export (`:260` CSV, `:293` PDF). Nenhum log em caminho de sucesso, nenhum nos demais catches (carga/refresh não logam).
- **Conteúdo mínimo:** `export <csv|pdf> falhou: <simpleName>: <message>` sob a tag `WattFlowStats` — classe + mensagem apenas. **Zero corpo de resposta, zero token, zero PII:** mensagens de `IOException` de transporte e de `HttpException` do Retrofit não carregam corpo nem credencial (o token vive no header `Authorization`, nunca em URL/mensagem), e nenhum campo concatenado além de kind+classe+message foi adicionado.
- **Test-safe de verdade:** o `Log.w` está embrulhado em `runCatching` (`:321`) — o stub `android.util.Log` de teste JVM lança e é absorvido; os 84 CTs JVM passam sem depender de Robolectric/shadow. No device, loga normalmente. O `runCatching` envolve **só** a chamada de log — não engole erro de negócio nenhum.
- **Classificação no F6R:** com classe+mensagem o re-smoke consegue separar `IOException` de outras classes do consumo e confirmar/refutar a hipótese restante do apêndice F6P. Sem stack trace por desenho (mínimo necessário) — aceitável para o objetivo diagnóstico declarado.

## 3. CTs em nível de corpo (`FlakyBody`): CONFIRMADOS, com fidelidade superior à do F6M

- **O fake** (`StatisticsViewModelTest.kt:367-382`) é um `ResponseBody` real cujo `source()` devolve um `ForwardingSource` sobre `Buffer` que lança a falha enfileirada no `read()` — ou seja, a falha acontece **durante o consumo do corpo**, depois de a chamada retornar o corpo, exatamente a camada onde o device falha. Os CTs do F6M lançavam `EOFException` no nível da chamada (o handler nem devolvia corpo): cobriam o desenho do helper, mas não a geometria real da falha. Os novos são estritamente mais fiéis; os antigos seguem presentes e verdes (desenho continua correto para `IOException` em qualquer ponto do bloco).
- **Transitório** (`:385-412`): EOF no primeiro `read` → sucesso na retentativa com exatamente **2 GETs**, conteúdo íntegro asseverado (BOM `\uFEFF` + linhas com o range), sem `exportError`.
- **Persistente** (`:415-432`): cada chamada cria um `FlakyBody` novo que falha no read → exatamente **2 GETs** e erro na tela, sem conteúdo publicado.
- **Cancelamento na leitura** (`:435-454`): `CancellationException` lançada do `read` → propaga **sem retentar** (exatamente **1 GET**), sem conteúdo, guarda liberada (`exportingCsv == false`), sem `exportError` fabricado. Este caso fecha em substância o residual E-P3 do F6N (cancelamento durante a leitura de export não tinha CT).
- Nuance de fidelidade aceita: o `FlakyBody` lança no primeiro `read` (zero bytes entregues), enquanto um corte real no meio do corpo entregaria bytes parciais antes do EOF — para o contrato de `.bytes()`/`.string()` (completo-ou-exceção) a distinção é invisível ao chamador. Suficiente.

## 4. Anti-clobber e contagens: CONFIRMADO

- **M4T-1 intacto:** `pendingRange` em `StatisticsViewModel.kt:120,154,213` (fora do delta); CT de voo com gate verde na reexecução.
- **M3T-B1/D1 intactos:** `AutomationsViewModelTest` 9/9 e `SessionRepositoryTest` 12/12 na reexecução fresca.
- **JVM monotônica:** 81 → **84** (+3 CTs de nível de corpo; `StatisticsViewModelTest` 16→19). Tabela por suíte confere com o apêndice F6P.
- **Lint/assemble:** BUILD SUCCESSFUL; 0 errors, 33 warnings inalterados.

---

## O que este delta **não** fecha (declarado, para o Maestro)

| Item | Estado |
| :--- | :--- |
| Classe exata da exceção real do device | **Pendente do re-smoke F6R** (logcat `WattFlowStats`). O código garante: se for `IOException` em qualquer ponto do bloco (chamada, leitura ou close), a retentativa cobre; se for outra classe, o log agora a nomeia para a correção seguinte (alargar o catch só para essa classe, com evidência). |
| R-M4-1 (confiabilidade do export) | Não fecha neste delta — fecha no F6R com 1 toque = sucesso repetido nos dois exports. |
| M4T-5 (stream p/ arquivo) | Backlog M5 inalterado, como declarado. |

Nenhum bloqueador novo: nenhuma mudança de timeout, nenhuma escrita envolvida, nenhuma rota fora dos dois GETs de export tocada.

## Síntese

| Item da missão | Resultado |
| :--- | :--- |
| Leitura completa sob o try (`use{}`), desenho F6M/F6N preservado | Confirmado — helper idêntico, consumo+close dentro do escopo, máx. 2 chamadas |
| Log só nos catches de export, classe+mensagem, zero corpo/token, test-safe | Confirmado — único `Log.w`, `runCatching` sobre o stub JVM, nada em sucesso |
| CTs nível de corpo (transitório/persistente/cancelamento) c/ fidelidade | Confirmados — falha no `read` do Source; contagens 2/2/1 exatas; fecha o E-P3 do F6N |
| Anti-clobber + reexecução | M3T-B1/D1/M4T-1 intactos; JVM 81→84 fresca, assemble OK, lint 0 errors |

**[APROVADO]** — liberar o delta F6P como está; o veredito de causa-raiz em runtime é do re-smoke F6R.
