# Revisão Sentinel — telas M6 (PixelCraft F8E) — F8F

- **Base:** `feat/android-native` (confirmada); contrato = freeze F8A aprovado no F8D.
- **Método:** leitura integral do `ProfileViewModel` (861 linhas), DTOs/APIs, tela nos pontos de contrato, `ControlViewModel` delta, e **handlers reais do backend** (`2fa.ts`, `logout.ts`, `sync.ts`) + reexecução fresca cronometrada: `testDevDebugUnitTest` (**140/140, 0 falhas, 13s** — sem hang), `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` **0 errors** (33 warnings + 1 info) — idênticos ao log.

## Veredito: [REPROVADO] — 1 bloqueio estreito (B-1, senha errada no 2FA expulsa o usuário)

**Liberação: smoke M6 e commits do lote M6 (telas) NÃO liberados até o B-1.** Todo o resto da fatia está correto e aprovado por esta revisão — a correção é pequena (2 linhas + 1 CT) e a re-review pode ser rápida.

---

## B-1 (BLOQUEANTE) — VERIFY/DISABLE com senha errada limpa a sessão local

- **O servidor:** VERIFY_AND_ENABLE com senha atual incorreta responde **401** `"Senha atual incorreta."` (`2fa.ts:223-230`); DISABLE idem (`:337-343`). É erro de credencial digitada, não sessão expirada (essa é o 401 `"Usuário não autenticado."` de `:104`).
- **O cliente:** `onTwoFactorError` mapeia **qualquer** `AppError.Unauthorized` para `sessionRepository.clearSession()` (`ProfileViewModel.kt:627-632`) — ou seja, errar a senha uma vez no VERIFY ou no DISABLE destrói os tokens locais e ejeta o usuário para o login no meio do fluxo (o `SetupReady`/segredo em tela se perde; o pendente no servidor fica órfão até novo SETUP). Contradiz o padrão que a **mesma VM** aplica corretamente no PATCH de perfil (401 → `WrongPassword` nomeado, sessão intacta, CT `email_senha_errada_401_nomeado_e_sessao_intacta`).
- **Sem cobertura:** nenhum dos 24 CTs de perfil exercita VERIFY/DISABLE com senha errada asseverando sessão intacta — o defeito está fora da rede.
- **Correção mínima (PixelCraft):** no caminho de erro do 2FA, **não** chamar `clearSession()` — deixar a expiração real ser tratada pelo `TokenAuthenticator`/`sessionState` (que já navega para o login em falha terminal de refresh), exatamente como o PATCH de perfil. Mensagem visível continua a do corpo do servidor via `Failed`. Acrescentar CT: VERIFY (e DISABLE) com 401 “Senha atual incorreta.” → estado nomeado + `sessionState` continua logado.

## Restante da fatia: aprovado item a item

### 1. Perfil/email: CONFIRMADO

- PATCH parcial por ausência: só-nome envia sem `currentPassword`; email inalterado omite a senha (`ProfileViewModel.kt:250-256`); pré-checagem local espelha o 400 sem POST (`:229-239`, CT 0 POST).
- 401 nomeado `WrongPassword` **sem** limpar sessão no VM (`:274-282`); replay pelo authenticator é seguro (corpo em memória, PATCH aplicado uma única vez no servidor; com senha errada o servidor nunca persiste). A ambiguidade registrada no log é real e aceitável: se o refresh também falhar, o authenticator limpa e a navegação para o login governa — a mensagem transitória pode rotular como senha errada um 401 de expiração, mas nenhum caminho finge sessão viva nem limpa sessão por senha errada. Smoke deve confirmar a mensagem do corpo (residual nomeado, não bloqueante).
- 409 `EmailInUse` nomeado; campo de senha limpo em todo desfecho (`finally` `:306-311`); bug `applyProfile`/`Saved` corrigido preservando `profileSaveState` (`:196`, CT `salvar_nome_sucesso`).
- **HTTP 2xx-`success:false`** do PATCH vira `Failed` nomeado com a mensagem (`:259-266`) — nunca sucesso fingido.

### 2. Trocar senha: CONFIRMADO

- Checklist factual 12–128 pré-POST com estado nomeado (`:340-360`); 400 → `WrongCurrent` inline com sessão intacta e campos limpos no `finally` (`:398-418`).
- Sucesso **não** limpa na hora: estado `Changed` (aviso) primeiro; `confirmPasswordChangedLogout()` chama o `clearSession()` epoch-guarded existente só após a confirmação (`:422-425`).
- **Ramo “sair sem confirmar” julgado seguro:** o servidor já invalidou a família (tokenVersion++ do change-password); sair sem confirmar deixa o acknowledge pendente só na UI — o próximo refresh toma 401 terminal e o caminho existente assume o login. Nenhum caminho chama `logout-device` esperando sucesso com a família morta, e nenhum deixa a UI fingindo sessão viva além do próximo ciclo de renovação.
- Observação P3: aqui o `Unauthorized` genérico cai em `Failed` (sem clear no VM) — a expiração real é coberta pelo authenticator/`sessionState`, mesmo desenho do item 1.

### 3. 2FA: CONFIRMADO exceto B-1

- SETUP expõe segredo + otpauth + QR com decode `data:image/png;base64`→`BitmapFactory` em try/catch (`ProfileScreen.kt:465-470`); **fallback textual completo sempre presente** — segredo em texto, otpauth e botão “Copiar chave secreta” fora do ramo do QR (`:399-420`), com texto de erro explícito quando o decode falha (`:392-397`).
- VERIFY_AND_ENABLE **sem campo `secret`** no DTO (`TwoFactorRequestDto` = action/token/currentPassword — impossível enviar; o servidor ainda rejeita com 400 se vier, `2fa.ts:207-213`) e **sem logout** (D1 preservado; sucesso só marca `Enabled`).
- 409 → `AlreadyEnabled` nomeado (`:622-626`); DISABLE exige confirmação nomeada + senha — cancelar ou senha em branco = **0 POST** (CTs); senhas/código limpos ao concluir (`clearTwoFactorSecrets` no `finally` de VERIFY/DISABLE). Nenhum log de segredo TOTP em qualquer arquivo novo (busca zerada).

### 4. Sessões: CONFIRMADO

- Lista legível com selo da atual; falha da lista **não derruba o perfil** (`setSessionsState` só toca o campo `sessions`; CT `lista_de_sessoes_falha_nao_toca_o_perfil_carregado`); corrida sessões-antes-do-perfil coberta no padrão F7J (`sessionsStateField` `@Volatile` + leitura no `applyLoaded`, `:149-151,202` + epoch `:653,657`).
- Revogar a atual recusado **localmente** com mensagem nomeada (`:679-686`, 0 DELETE; o 400 do servidor segue como backstop nomeado via `onSessionsError`); trava única de voo (mesmo `sessionsInFlight` de load/revoke/logoutAll) — duplo toque = 1 DELETE (CT); no `finally`, a trava libera (`:766`) **antes** do reload (`:770`) — ordem conferida, inclusive no 404 que também recarrega (`:762-764`).
- 501 → `Unavailable` nomeado (`:776-779`, checado antes do `toAppError`); “encerrar outras” mostra o `revokedCount` do servidor (`:750`).

### 5. Logout global: CONFIRMADO no handler real

- Só com confirmação nomeada; cancelar = 0 chamadas (CT); `clearSession()` local **só após** sucesso do servidor (`:843-844`).
- **Handler real conferido:** `POST /api/auth/logout` aceita Bearer mobile — extração compartilhada `extractSessionWithMetaFromRequest` + CSRF por transporte validado (Bearer isento, `:32-42` de `logout.ts`), e incrementa o `tokenVersion` (epoch global que invalida todas as famílias) em `:52-57`. Sem bloqueio de contrato: o fake dos CTs representa fielmente um endpoint que funciona com Bearer.
- Observação: com sessão já totalmente morta o handler responde 200 sem incrementar (identidade nula) — aceitável: o cliente limpa o local de qualquer forma e não há família viva para revogar.

### 6. Hardening (AC em LIVE + sync manual): CONFIRMADO

- **AC em LIVE:** `pollNow()` logo após o POST 200 e a marcação `AwaitingReadback` (delta conferido em `ControlViewModel.kt`), espelhando o storm do M2-B2. Nada é confirmado pelo poll em si — o DTO de poll não carrega AC; a confirmação continua dependendo de leitura nova (CT dedicado verde).
- **Sync manual:** contrato conferido no handler real (`POST /api/sync` → `{success, message: detailMessage, data}` com `detailMessage`/`actionTaken`; `triggeredAt` **não** existe no DTO do cliente — nada inventado); trava de voo própria, 429 vira janela por `Retry-After` (default 60s), 401 limpa sessão, sem fila nem escrita local.

### 7. Ausências deliberadas: CONFIRMADO

- **Passkey:** zero menção em superfície — o único hit em `ui/profile/` é um comentário de código declarando a inexistência no servidor (`ProfileScreen.kt:58`). Nenhuma tela promete passkey, biometria ou registro; o backlog nomeia donos (backend SEN + PixelCraft) corretamente.

## Reexecução própria (cronometrada)

| Verificação | Declarado | Observado |
| :--- | :--- | :--- |
| `testDevDebugUnitTest` fresco | 140/140 | **140/140 em 13s** (15 suítes; Profile 24, Control 13) — sem hang de ticker |
| `assembleDevDebug` | OK | **BUILD SUCCESSFUL** |
| `lintDevDebug` | 0 errors/33 warnings | **0 errors, 34 issues (33W+1I)** |

## Anti-clobber: CONFIRMADO

- Somente os arquivos declarados (novos `ProfileDtos`/`ProfileApi`/`SyncApi`/`ui/profile/*` + alters em `AuthApi`, `NetworkModule`, `DashboardScreen`, `WattFlowNavHost`, `ControlViewModel`, fakes/testes); backend/web intocados pelo F8E (o delta em `src/**` é o F8A já aprovado no F8D).
- Marcadores verdes na reexecução: `AdvancedDto` @EncodeDefault (F8B — `AutomationsViewModelTest` 11/11), confinamento IO do export (F6S — `StatisticsViewModelTest` 20/20), D1 (`SessionRepositoryTest` 12/12), M3T-B1 (`AutomationsViewModelTest` 9 CTs antigos dentro dos 11), fio do toggle F7L (`AppliancesViewModelTest` 7/7).

## Correção exigida para liberar (PixelCraft)

| ID | Correção | Prova esperada |
| :--- | :--- | :--- |
| B-1 | Em `onTwoFactorError` (`ProfileViewModel.kt:627-632`), não chamar `clearSession()` no 401 do 2FA — a expiração real fica com o `TokenAuthenticator`/`sessionState` (mesmo desenho do PATCH de perfil). | CTs novos: VERIFY e DISABLE com 401 “Senha atual incorreta.” → estado nomeado + sessão local intacta; suíte verde |

## Síntese

| Item | Resultado |
| :--- | :--- |
| 1. Perfil/email (parcial, 401 nomeado, sessão intacta no VM, 409, limpeza de senha) | Confirmado (ambiguidade do replay julgada segura) |
| 2. Senha (checklist, 400 inline, aviso→clearSession, ramo sem-confirmar seguro) | Confirmado |
| 3. 2FA (SETUP+fallback, VERIFY sem `secret`/sem logout, DISABLE confirmado) | Confirmado **exceto B-1** |
| 4. Sessões (400 local, travas, reload sucesso/404, 501, contagem) | Confirmado |
| 5. Logout global (confirmação, clear só pós-sucesso, handler real Bearer+epoch) | Confirmado no handler (`logout.ts:32-57`) |
| 6. AC LIVE via pollNow + sync (contrato no handler, sem `triggeredAt`) | Confirmado |
| 7. Ausências (passkey zero superfície, biometria/registro em backlog) | Confirmado |
| 8. Reexecução cronometrada | 140/140 em 13s, assemble OK, lint 0 errors |
| 9. Anti-clobber | Confirmado (marcadores verdes; backend/web intocados pelo F8E) |

**[REPROVADO]** — não liberar o smoke M6 nem os commits do lote M6 (telas) até o B-1: senha errada no VERIFY/DISABLE do 2FA não pode encerrar a sessão local (o servidor responde 401 “Senha atual incorreta.” para credencial digitada, `2fa.ts:225,339`). A correção é de 2 linhas no `onTwoFactorError` + CTs de sessão-intacta; após ela, basta re-review rápida deste ponto e o smoke M6 está liberado. Todo o restante da fatia está aprovado por esta revisão.
