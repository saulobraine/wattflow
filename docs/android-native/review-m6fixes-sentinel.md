# Revisão Sentinel — re-review rápida do delta F8G (B-1 do F8F: 401 do 2FA) — F8H

- **Base:** `feat/android-native` (confirmada); parecer anterior F8F (`review-m6telas-sentinel.md`, REPROVADO com B-1 único). Todo o restante do F8E já estava aprovado e fora deste delta.
- **Método:** leitura do ponto corrigido + varredura completa de `clearSession()` no VM + leitura dos 2 CTs novos + reexecução fresca cronometrada: `testDevDebugUnitTest` (**142/142, 0 falhas, 18s**), `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` **0 errors** (33 warnings + 1 info).

## Veredito: [APROVADO] — B-1 resolvido no ponto exato; zero bloqueios

**Liberação: smoke M6 LIBERADO; commits do lote M6 LIBERADOS.**

---

## 1. Correção no ponto exato: CONFIRMADO

- `onTwoFactorError` (`ProfileViewModel.kt:619-637`) não tem mais branch `Unauthorized` nem qualquer `clearSession()`: o 401 “Senha atual incorreta.” do VERIFY/DISABLE (`2fa.ts:225,339`) cai no `else` → `TwoFactorUiState.Failed` com a **mensagem do corpo do servidor** (`appError.message`). O ramo `Conflict409 → AlreadyEnabled` segue intacto; o comentário no código registra a razão (B-1/F8G) corretamente.
- **Nenhum caminho novo de “fingir sessão viva”:** a expiração real continua coberta pelo `TokenAuthenticator` — com a família morta, o refresh terminal limpa a sessão no nível do authenticador e o `sessionState` navega para o login como antes. O VM apenas deixou de tratar credencial digitada errada como expiração.

## 2. CTs genuínos: CONFIRMADO

- `verify_senha_errada_401_nomeado_e_sessao_intacta` (`ProfileViewModelTest.kt:630-656`): fluxo completo SETUP → VERIFY com senha errada → estado `Failed` com a mensagem **exata** do corpo (`"Senha atual incorreta."`) e `SessionState.Authenticated` intacto asseverado. Não é “não crashou” — é contrato.
- `disable_senha_errada_401_nomeado_sessao_intacta_e_permite_nova_tentativa` (`:659+`): mesma asserção de mensagem + sessão intacta, `twoFactorEnabled` permanece `true` após o erro, e a nova tentativa com a senha certa conclui (guarda liberada, fluxo recuperável).

## 3. Auditoria de irmãos: CONFIRMADA completa

Varredura de todos os `clearSession()` restantes em `ProfileViewModel.kt` — nenhum caminho com credencial digitada limpa a sessão em erro:

| Ponto | Comportamento | Julgamento |
| :--- | :--- | :--- |
| GET perfil, catch 401 (`:175`) | limpa | Correto — sem credencial digitada; 401 = expiração |
| PATCH perfil, `WrongPassword` | não limpa | Correto (aprovado no F8F) |
| Troca de senha, erros | não limpa | Correto (aprovado no F8F) |
| `confirmPasswordChangedLogout` (`:424`) | limpa | Correto — intenção confirmada pós-sucesso, caminho epoch-guarded existente |
| 2FA (SETUP/VERIFY/DISABLE) via `onTwoFactorError` | não limpa mais | **Corrigido (B-1)** |
| Sessões, catch 401 (`:779`) | limpa | Correto — GET/DELETE sem credencial digitada; 401 = expiração |
| Logout global, sucesso (`:842`) | limpa | Correto — só após sucesso do servidor |

## 4. Reexecução cronometrada: CONFIRMADA

| Verificação | Declarado | Observado |
| :--- | :--- | :--- |
| `testDevDebugUnitTest` fresco | 142/142 em ~1min sem hang | **142/142 em 18s** (15 suítes; Profile 24→26) |
| `assembleDevDebug` | OK | **BUILD SUCCESSFUL** |
| `lintDevDebug` | 0 errors/33 warnings | **0 errors, 34 issues (33W+1I)** |

## 5. Anti-clobber: CONFIRMADO

- Delta restrito aos 2 arquivos declarados (+ log); o restante do F8E (aprovado no F8F) intocado.
- Marcadores verdes na reexecução: M3T-B1 (`AutomationsViewModelTest` 11/11), M4T-1 + confinamento IO (`StatisticsViewModelTest` 20/20), D1 (`SessionRepositoryTest` 12/12), `toggleSimulation` no fio (`AppliancesViewModelTest` 7/7), `AdvancedDto` @EncodeDefault (dentro dos 11 de Automações).

## Síntese

| Item | Resultado |
| :--- | :--- |
| B-1: 401 de senha errada no 2FA sem limpar sessão, mensagem do corpo nomeada | **Resolvido** — branch removida, `Failed` com a mensagem do servidor |
| Expiração real sem caminho de sessão fingida | Preservada via `TokenAuthenticator`/`sessionState` |
| CTs VERIFY/DISABLE senha-errada com sessão intacta | Genuínos (mensagem exata + `Authenticated` + retry conclui) |
| Irmãos (PATCH/troca de senha/GETs/logout) | Auditados: nenhum outro caminho de credencial digitada limpa sessão |
| Reexecução / anti-clobber | 142/142 em 18s, assemble OK, lint 0 errors; marcadores verdes |

**[APROVADO]** — liberar o smoke M6 do E2EGuardian e os commits do lote M6 como estão. O B-1 do F8F está fechado; os residuais nomeados no F8F (ambiguidade do replay no PATCH, `Validation` heurístico de troca de senha) seguem não-bloqueantes para o hardening seguinte.
