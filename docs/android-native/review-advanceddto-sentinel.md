# Revisão Sentinel — fatia `AdvancedDto` (F8B / R-M5-1) — F8C

- **Base:** `feat/android-native` (confirmada), topo `98f63f9` + delta F8B não commitado (2 arquivos).
- **Método:** leitura campo a campo do DTO + **sonda de fio refeita** no padrão B-1 (payload real de Automações com defaults, config exata do app; sonda executada e removida, árvore limpa) + reexecução fresca: `testDevDebugUnitTest` (**111/111, 0 falhas**), `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` **0 errors** (33 warnings + 1 info).

## Veredito: [APROVADO] — seletividade exata, prova de fio genuína, R-M5-1 fechada

**Liberação: commit desta fatia LIBERADO no lote M6, fechando a R-M5-1.**

---

## 1. Seletividade exata: CONFIRMADA (21 anotações, nem uma a mais)

Contagem campo a campo em `AutomationsDtos.kt:81-126` (leitura integral):

- **21× `@EncodeDefault(EncodeDefault.Mode.ALWAYS)`**, exatamente sobre os 21 campos com default não-nulo (`isAutoStormActive` … `maxAdaptiveThreshold`), incluindo os dois blocos antes/depois dos anuláveis.
- Os 2 anuláveis `intermediateStartTime`/`intermediateEndTime` (`:110-111`, default `null`) estão **sem anotação** — continuam omitidos do fio quando nulos (a sonda abaixo assevera).
- `@OptIn(ExperimentalSerializationApi::class)` restrito à classe `AdvancedDto` (`:79`), com o import necessário no topo do arquivo (`:3`). Nenhum outro DTO do pacote ganhou anotação (varredura `EncodeDefault` em `dto/` só retorna este arquivo — os demais hits são comentários pré-existentes do B-1).
- **`encodeDefaults` NÃO ligado globalmente:** `NetworkModule.kt:46-51` inalterado (`ignoreUnknownKeys`, `explicitNulls=false`) — a lição do B-1 respeitada; o efeito é só nos 21 campos.

## 2. Prova de fio refeita: CONFIRMADA (sonda independente + CT fiel)

- **Minha sonda** (teste temporário, removido após o uso): serializando `AutomationsPostRequest(..., advanced = AdvancedDto())` — todos os campos advanced com valores **iguais aos defaults** — com a config exata do app, o corpo real contém os 21 campos (`"isAutoStormActive":false`, `"autoStormReserveThreshold":85`, `"peakStartTime":"17:30"`, `"minAcChargingWatts":200`, `"maxAdaptiveThreshold":60`, …) e **não** contém `intermediateStartTime` (null omitido, como deve ser). É exatamente o conjunto que sumia no mecanismo provado no F7K/F7M.
- **CT permanente fiel** (`advanced_campo_igual_ao_default_presente_no_fio`, `AutomationsViewModelTest.kt:96-114`): replica a config do `NetworkModule` nos pontos que afetam codificação (`ignoreUnknownKeys=true`, `explicitNulls=false`, `encodeDefaults` default) e assevera 5 dos campos que sumiam. Idêntica em desenho à sonda — e agora vive na suíte.

## 3. Decode N4 intacto: CONFIRMADO

- Os defaults do DTO (espelho do servidor) não foram tocados — só ganharam anotação de **encode**. CT `advanced_decode_ausente_aplica_default_espelhado` (`:119-133`): `{"peakStartTime":"18:00","autoStormReserveThreshold":70}` decodifica com presentes prevalecendo e ausentes recebendo os defaults espelhados (`isAutoStormActive=false`, `minAcChargingWatts=200`, `peakEndTime="21:00"`, anulável permanece `null`). Os CTs de parsing do M3 seguem verdes sem expectativa alterada.

## 4. Semântica M3T-B1 preservada: CONFIRMADA

- Diff do teste contra HEAD: **+48 inserções, 0 deleções** — puramente aditivo (os 2 CTs novos); nenhuma asserção dos 9 CTs anteriores foi tocada.
- Determinismo da chave preservado: com `ALWAYS`, mesmo form ⇒ mesmo corpo ⇒ mesmo payload ⇒ mesma chave de idempotência (a comparação é sobre o DTO, e o encode agora é função pura do form). Os 9 CTs do M3T-B1 (chave por payload, 409 sem sobrescrever, `forceNewKey` pós-409, dirty guard) passam na reexecução sem mudança de expectativa.
- `AutomationsViewModel.kt` fora do diff (construção do payload intocada) — o ponto único `forceNewKey` está estruturalmente preservado.

## 5. Anti-clobber e reexecução: CONFIRMADO

- Somente os 2 arquivos declarados (`AutomationsDtos.kt` +32/−1 vs HEAD, `AutomationsViewModelTest.kt` +48/−0). No status, `src/**` mostra apenas a fatia paralela F8A do ApexDev em arquivos disjuntos (`auth/sessions/*`, `settings.tsx`) — divergência de escopo: nenhuma (o F8B não tocou backend/web; o paralelo era esperado pela missão).
- Marcadores verdes na reexecução fresca: M3T-B1 (`AutomationsViewModelTest` 11/11), M4T-1 + confinamento IO do export (`StatisticsViewModelTest` 20/20), D1 (`SessionRepositoryTest` 12/12), fio do toggle F7L (`AppliancesViewModelTest` 7/7, incl. CT de fio).
- **Reexecução própria:** JVM **111/111** fresco (14 suítes; Automations 9→11), `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` 0 errors/33 warnings. Sonda removida antes da contagem — árvore limpa do artefato temporário.

## Síntese

| Item | Resultado |
| :--- | :--- |
| Seletividade (21× `ALWAYS`, anuláveis fora, `OptIn` na classe, sem `encodeDefaults` global) | Confirmada campo a campo |
| Prova de fio (sonda repetida + CT fiel) | Confirmada — 21 campos presentes com valores-default; nulos omitidos |
| Decode N4 | Intacto (CT dedicado + parsing M3 sem alteração) |
| M3T-B1 | Preservado — diff de teste +48/−0, chave determinística, 9 CTs sem expectativa tocada |
| Reexecução / escopo | 111/111 fresco, assemble OK, lint 0 errors; só 2 arquivos (paralelo F8A disjunto) |

**[APROVADO]** — liberar o commit desta fatia no lote M6, fechando a R-M5-1: a escrita `advanced` deliberadamente igual ao default agora chega ao fio nos 21 campos, sem tocar decode, chave de idempotência nem a config global do Json.
