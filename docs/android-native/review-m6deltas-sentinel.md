# Revisão Sentinel — deltas pós-smoke M6 (F8K códigos F8J SetupReady F8L desamplificação) — F8M

- **Base:** `feat/android-native` (confirmada); evidência-mãe `smoke-m6-result.md` (F8I). Fatias sob revisão: F8K (backend +15/−0), F8J (perfil), F8L (`TokenAuthenticator`).
- **Método:** leitura dos três diffs + CTs + handlers reais + grep cruzado da string do código nos dois lados + reexecução própria completa: focados auth **49/49**, suíte web **744 passed + 12 skipped**, `tsc` exit 0; JVM **147/147 em 18s** (sem hang), `assembleDevDebug` OK, `lintDevDebug` **0 errors** (33 warnings + 1 info) — todos idênticos ao alegado.

## Veredito: [APROVADO] — zero bloqueios

**Liberação: micro re-smoke dos pontos corrigidos LIBERADO; commits do lote M6 LIBERADOS.**

---

## 1. F8K — `error:"invalid_current_password"` aditivo e exato: CONFIRMADO

- Diff de produção **+15/−0** conferido linha a linha: `error?: string` nas 3 interfaces e o campo **somente** nos 4 ramos de credencial errada — PATCH profile 401 (`profile.ts:225`), VERIFY 401 (`2fa.ts:230`), DISABLE 401 (`2fa.ts:346`), change-password **400 mantido** (`change-password.ts:139`). Status e `message` byte-idênticos.
- **Ausências corretas provadas por CT** (não só presenças): 401 de sessão expirada dos mesmos handlers **sem** o código; senha ausente (400 de validação) sem código; change-password sem sessão → 401 sem código (`sessionRevocation.test.ts:335+`, CTs novos de DISABLE e de ausência nos dois arquivos).
- A string é única e idêntica nos dois lados (grep próprio): 4 ramos no servidor × 1 comparação no cliente (`TokenAuthenticator.kt:122`). Nenhum outro código de 401 ganha skip.

## 2. F8J — `SetupReady` preservado no retry: CONFIRMADO

- O segredo do SETUP mora fora do estado editável em `pendingSetup` (`@Volatile`, `ProfileViewModel.kt:162-163`), gravado a cada SETUP bem-sucedido (`:485`) e limpo só em sucesso (`:541`), cancelamento explícito (`:499`) ou 409 (`:669`). A falha de VERIFY — exceção (401 senha, 400 código, rede/5xx via `onTwoFactorVerifyError:675-678`) ou `success:false` em 200 (`:534-538`) — volta ao **mesmo** `SetupReady` com `errorMessage` nomeado (`setTwoFactorVerifyFailed:656-660`), e o estado `Working` do retry não toca o pendente.
- **1 SETUP por ativação provado por contagem:** os CTs `verify_senha_errada_401_preserva_setup_ready_e_retry_conclui` (atualizado do F8G) e `verify_codigo_errado_400_preserva_setup_ready_e_retry_conclui` contam as chamadas ao fake e concluem o retry sem novo SETUP; cancelar em `SetupReady` segue coberto (`cancelar_setup_2fa_nao_emite_verify`).
- 409 de VERIFY segue `AlreadyEnabled` e limpa o pendente (`:667-674`); DISABLE intocado.
- **Cosmético com ponto único de dedupe:** `ProfileScreen.kt:236-241` — o prefixo “Senha atual incorreta:” só é anteposto quando a mensagem do servidor **não** já começa com ele (um único ponto de decisão).

## 3. F8L — desamplificação no fio: CONFIRMADO (o núcleo)

- **Skip por código:** diante do 401, `isWrongCurrentPassword` faz `peekBody(8192)` (nunca consome — a resposta original chega intacta ao caller, que lê a mensagem do servidor), sem logar nada, e parse tolerante só do campo `error` por regex. `invalid_current_password` → `null` **sem renovar, sem repetir, sem limpar sessão** (`TokenAuthenticator.kt:115-129`). Exceção de parse/corpo ilegível → `false` → fluxo atual (renova + repete 1×) — CT nomeado cobre.
- **Teto estrutural:** `response.priorResponse != null` → `null` imediato **antes** de qualquer renovação (`:39-44`) — máximo 1 replay por cadeia para qualquer 401, sem heurística de rota. `MAX_AUTH_ATTEMPTS` removido sem referência órfã (suíte compila e os CTs antigos de transient/replay conferem o novo teto).
- **Contagens exatas no MockWebServer** (`TokenAuthenticatorAmplifyTest`, reexecutado por mim): credencial → **1 requisição, 0 refresh**, tokens intactos; expiração → refresh+replay = **2** com `Bearer access-novo` no replay; replay com novo 401 → **para** (2 requisições, refresh total **1**, 401 final propaga); corpo ilegível → fluxo atual (2, 1 refresh). É o oráculo de contagem que o smoke F8I não tinha.
- **Semântica herdada intacta:** refresh 401 definitivo limpa+sinaliza; transitório (IO/5xx/429) propaga preservando tokens — `TokenAuthenticatorTransientTest` (5) verde na reexecução.
- **SSE:** o authenticator é o mesmo do stream de telemetria; o teto novo só encurta cadeias (401 terminal segue `null` → backoff/login M1-B3 pela VM) e o skip não se aplica a corpos de stream sem o código. `TelemetryRepositoryTest` (8) verde — nenhum comportamento observável do SSE mudou além de menos amplificação.

## 4. Reexecução própria: CONFIRMADA integralmente

| Verificação | Declarado | Observado |
| :--- | :--- | :--- |
| Focados auth backend (6 arquivos) | 49/49 | **49/49** |
| Suíte web completa | 744 passed + 12 skipped | **744 passed + 12 skipped** (83 arquivos) |
| `tsc --noEmit` | 0 erros | **exit 0** |
| JVM fresca cronometrada | 147/147 em ~54s | **147/147 em 18s** (16 suítes; Profile 27, Amplify 4) — sem hang |
| `assembleDevDebug` / `lintDevDebug` | OK / 0 errors | **BUILD SUCCESSFUL / 0 errors (33W+1I)** |

## 5. Anti-clobber: CONFIRMADO

- Deltas restritos aos arquivos declarados das três fatias (backend: 3 handlers + 2 CTs; Android: `TokenAuthenticator` + `AmplifyTest` novo, `ProfileViewModel`/`ProfileScreen` + CTs de perfil).
- Marcadores verdes na reexecução: M3T-B1 (`AutomationsViewModelTest` 11/11), M4T-1 + confinamento IO (`StatisticsViewModelTest` 20/20), D1 (`SessionRepositoryTest` 12/12), `toggleSimulation` no fio (F7L, `AppliancesViewModelTest` 7/7), `AdvancedDto` (dentro dos 11 de Automações), B-1 do F8F (CTs de sessão intacta no `ProfileViewModelTest` 27), SetupReady/F8J no mesmo arquivo.

## Síntese

| Item | Resultado |
| :--- | :--- |
| 1. F8K aditivo/exato (4 ramos, ausências provadas, string única nos dois lados) | Confirmado |
| 2. F8J preserva SetupReady (401/400/rede/`success:false`, 1 SETUP contado, dedupe em ponto único) | Confirmado |
| 3. F8L no fio (peek ≤8KiB sem consumir/logar, skip sem refresh/replay/clear; teto `priorResponse`; 1×/2×/para; ilegível→fluxo atual; SSE inalterado) | Confirmado por leitura + CTs MockWebServer reexecutados |
| 4. Contrato cruzado (`invalid_current_password` exato, único ponto de skip) | Confirmado por grep nos dois lados |
| 5. Reexecução | 49 focados, 744+12 web, tsc 0, JVM 147/147 em 18s, assemble OK, lint 0 errors |
| 6. Anti-clobber | Confirmado (marcadores verdes, deltas restritos) |

**[APROVADO]** — liberar o micro re-smoke dos pontos corrigidos (critérios de aceite do smoke: senha errada em PATCH/VERIFY/DISABLE = **1 POST** no log do backend sem refresh; retry do VERIFY conclui **sem novo SETUP**; sessão expirada renova+repete **1×**) e os commits do lote M6 como estão.
