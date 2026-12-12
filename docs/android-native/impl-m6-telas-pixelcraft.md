# Impl M6 — Telas de Perfil/Segurança/Sessões (PixelCraft, F8E)

- Branch confirmada antes de codar: `feat/android-native` (topo `98f63f9`).
- Base: freeze `docs/android-native/impl-m6-backend.md` (SEN-04/05/02/03/00, F8A/F8D aprovados).
- Escopo: somente `android/` + este log. Sem commits. Sem credenciais reais, sem chamadas reais.

## O que entrou

### Contrato (DTOs + APIs)
- `data/remote/dto/ProfileDtos.kt` (novo): `ProfileGetResponseDto/ProfileDataDto`,
  `ProfilePatchRequestDto/ResponseDto`, `ChangePasswordRequestDto`,
  `SimpleAuthResponseDto`, `TwoFactorRequestDto/ResponseDto/DataDto`,
  `SessionsListResponseDto/DataDto`, `SessionItemDto`, `RevokeSessionsResponseDto/DataDto`,
  `SyncResponseDto/SyncResultDto` (sem `triggeredAt` — não inventado).
- `data/remote/api/ProfileApi.kt` (novo): GET/PATCH `api/auth/profile`,
  POST `api/auth/change-password`, POST `api/auth/2fa`,
  GET/DELETE `api/auth/sessions[/{id}]`.
- `data/remote/api/SyncApi.kt` (novo): POST `api/sync` (Bearer do usuário).
- `data/remote/api/AuthApi.kt`: +`logoutAll()` (`POST /api/auth/logout`, tokenVersion global).
- `core/di/NetworkModule.kt`: providers de `ProfileApi`/`SyncApi` (+14 linhas, diff conferido).

### ProfileViewModel + ProfileScreen (`ui/profile/`, novos)
- **Dados**: nome/email; email só muda com a senha atual (pré-checagem local espelha o 400).
  PATCH parcial por ausência (nome sem senha quando só o nome muda; senha omitida quando
  email não muda). Erros nomeados: `EmailNeedsPassword` (400), `WrongPassword` (401 —
  **sessão local intacta**, não é expiração), `EmailInUse` (409), `Failed`.
  Campo de senha do email é limpo ao concluir qualquer desfecho.
- **Senha**: checklist factual do servidor (12–128) antes do POST; 400 vira
  `WrongCurrent` inline com sessão intacta e campos limpos; sucesso mostra o aviso
  nomeado e **só então** `confirmPasswordChangedLogout()` chama o `clearSession()`
  epoch-guarded existente (a família mobile é invalidada pelo tokenVersion++ do servidor).
- **2FA**: SETUP expõe segredo + `otpauthUrl` + QR (`data:image/png;base64` decodificado
  para bitmap; fallback textual completo com botão "Copiar chave secreta" quando o
  decode/PNG falha). VERIFY_AND_ENABLE **nunca** envia `secret` (o DTO nem tem o campo)
  e **não** encerra a sessão. 409 vira `AlreadyEnabled` nomeado. DISABLE exige
  confirmação nomeada + senha; cancelar não emite POST. Senhas/TOTP limpos ao concluir.
- **Sessões**: lista legível (userAgent · IP · desde/visto em pt-BR, selo "atual");
  revogar a atual é recusado localmente com mensagem nomeada; revogar outra e
  "encerrar outras" têm confirmação nomeada, trava de voo única (duplo toque = 1 DELETE),
  recarga pós-sucesso e pós-404 (pelo `finally`, após liberar a trava). 501 vira
  `Unavailable` nomeado. Epoch na lista + estado em campo do VM (corrida
  sessões-antes-do-perfil coberta por CT dedicado — mesmo padrão do fix de saúde F7J).
- **Logout global**: confirmação nomeada (consequência explícita) → `logoutAll()` →
  `clearSession()` local só após o sucesso do servidor. Cancelar = zero chamadas.
- Passkey: **não mencionada** em tela/código (inexistente no servidor).

### Dashboard/NavHost
- `DashboardScreen`: botão "Perfil e segurança" (48dp, contentDescription) +
  botão "Sincronizar agora" com estados `Running/Done/Failed/RateLimited` do
  `ControlViewModel` (janela 429 respeitada dentro do VM).
- `WattFlowNavHost`: rota `PROFILE` com `onSessionExpired` padrão (popUpTo graph).

### Hardening do ControlViewModel (contrato claro confirmado no servidor)
- **AC em LIVE**: após POST 200 do test-control, `telemetryRepository.pollNow()`
  forçado (mesmo desenho do storm em M2-B2) antes de aguardar o readback.
  O DTO de poll não carrega o campo AC, então a confirmação continua dependendo
  de leitura nova (SSE) — nada é confirmado só pelo poll.
- **Sync manual**: `syncNow()` com trava de voo, detalhe do servidor
  (`detailMessage`/`actionTaken`), 429 → `RateLimited(until)` derivado do
  `Retry-After`, 401 → limpa sessão, demais erros → `Failed` nomeado. Sem fila,
  sem escrita local.

## Testes (JVM, fakes apenas — sem emulador nesta fatia)

Novos CTs: **24** em `ProfileViewModelTest` + **5** em `ControlViewModelTest`
(1 readback AC em LIVE via pollNow + 4 de sync). Harness do `ControlViewModelTest`
ganhou `FakeSyncApi` injetável (param default — testes antigos intactos).
`FakeAuthApi` (support) ganhou `logoutAll` + contador; o fake local de
`TokenAuthenticatorTest` ganhou o override obrigatório.

Cobertura por comportamento: carga OK; corrida sessões×perfil; PATCH só-nome;
email sem senha (local, 0 POST); email 401 nomeado + sessão intacta + senha limpa;
email 409 nomeado; PATCH 400 `email_requires_password`; senha curta (0 POST);
senha atual errada 400 inline + campos limpos + sessão intacta; sucesso só encerra
após o aviso; duplo toque = 1 POST; SETUP expõe segredo/QR; VERIFY sem `secret`
e sem logout; VERIFY 409 nomeado; DISABLE exige confirmação+senha (sem senha = 0 POST);
cancelar setup = 0 VERIFY; sessões 501 nomeado; revogar atual recusado local;
revogar outra duplo-toque = 1 DELETE + recarga; revogar 404 nomeado + recarga;
encerrar outras mostra contagem; logout global cancelado = 0 chamadas;
logout global confirmado limpa sessão; carga 401 limpa sessão; lista de sessões
falha sem tocar o perfil carregado; sync sucesso (detalhe do servidor)/recusa 200/
429-janela-offline; readback AC em LIVE (pollNow +1 chamada, confirma só com SSE novo).

Bug real encontrado pelo CT `salvar_nome_sucesso`: `applyProfile()` reconstruía o
`Loaded` e apagava o `Saved` recém-setado. Corrigido preservando `profileSaveState`
ao aplicar dados do servidor.

## Números (reais, desta execução)

- `:app:testDevDebugUnitTest` — **140 testes, 0 falhas/erros** (111 da F8B + 29 novos).
- `:app:assembleDevDebug` — OK.
- `:app:lintDevDebug` — **0 errors / 33 warnings** (baseline inalterada).
- Trio completo em ~46s (escalado; `JAVA_HOME` Temurin 17, `ANDROID_HOME` SDK local).

## Anti-clobber

Cópia staging→real arquivo a arquivo, com `git diff --no-index --stat` conferido
antes (AuthApi +9, NetworkModule +14, ControlViewModel +86/-2, DashboardScreen
+47/-1, NavHost +18, TestFakes +179, ControlViewModelTest +160/-4).
Marcadores anteriores reverificados na árvore real e intactos: `AdvancedDto`
`@EncodeDefault` (F8B), `Dispatchers.IO` em StatisticsRepository (F6S),
`SessionRepository` (D1/F3G) — nenhum desses arquivos foi tocado nesta fatia.

## Fora deliberado (backlog nomeado)

- **Biometria** — sem contrato no servidor; quando existir, dono: backend (SEN) + PixelCraft (tela).
- **Passkey/WebAuthn** — inexistente no servidor (sessões expõem só sessões clássicas); nunca prometer na UI. Dono: backend (SEN).
- **Registro (sign-up)** — sem contrato mobile no freeze; dono: backend (SEN) + PixelCraft (tela).
- Ambiguidade residual conhecida: PATCH 401 pode ser senha errada (contrato) — o
  `TokenAuthenticator` pode tentar refresh antes de o erro chegar ao VM; o segundo
  401 (pós-refresh) é o que o VM nomeia como `WrongPassword`. Em smoke, confirmar
  que a mensagem visível é a do corpo do servidor.
- Payload de sucesso do VERIFY tolerado com/sem `data` (leitura só de `success`).

## Próximo passo sugerido

Smoke em dispositivo pelo E2EGuardian: troca de nome, troca de email (senha certa/errada),
troca de senha (login de volta), 2FA SETUP→scan→VERIFY→DISABLE, listar/revogar sessões,
logout global, botão Sincronizar, AC ON em LIVE.

## Apêndice F8G — B-1 (review F8F): senha errada no 2FA não encerra a sessão

- **Causa**: o servidor responde 401 "Senha atual incorreta." para VERIFY_AND_ENABLE
  e DISABLE com senha digitada errada (credencial, não sessão expirada), mas
  `onTwoFactorError` mapeava todo `AppError.Unauthorized` para
  `sessionRepository.clearSession()` — errar a senha destruía os tokens locais e
  ejetava para o login no meio do fluxo (perdendo o `SetupReady` em tela).
- **Correção** (`ProfileViewModel.kt`, +4/-6): removido o branch `Unauthorized` de
  `onTwoFactorError`; o 401 cai no `else` → `TwoFactorUiState.Failed` com a mensagem
  do corpo do servidor, sessão intacta — espelhando o PATCH de perfil. A expiração
  real continua coberta pelo `TokenAuthenticator`/`sessionState`.
- **Auditoria dos demais mapeamentos** (só caminhos de credencial digitada contam):
  PATCH 401 → `WrongPassword` sem clear (correto); troca de senha: 400 →
  `WrongCurrent`, demais → `Failed`, nenhum clear (correto); carga do perfil (GET,
  sem credencial digitada) e sessões (sem credencial digitada) mantêm clear no 401
  como expiração — aprovados no F8F, sem irmão encontrado. Nenhum outro diff.
- **CTs novos** (+2): `verify_senha_errada_401_nomeado_e_sessao_intacta` e
  `disable_senha_errada_401_nomeado_sessao_intacta_e_permite_nova_tentativa`
  (inclui segunda tentativa com a senha certa concluindo o DISABLE).
- **Números**: `testDevDebugUnitTest` **142 testes, 0 falhas** (140 + 2), trio em
  ~54s; `assembleDevDebug` OK; `lintDevDebug` **0 errors / 33 warnings**.
  Marcadores reverificados intactos na árvore real (M3T-B1, IO do export, D1,
  `toggleSimulation` F7L, `AdvancedDto` F8B).

## Apêndice F8J — SetupReady preservado em falha de VERIFY (pós-smoke M6, S4/F8I)

- **Causa**: falha de VERIFY (senha errada 401, código errado 400, rede/5xx)
  trocava o estado para `Failed` e destruía o `SetupReady` em tela — o retry
  exigia novo SETUP (novo segredo), perdendo o fluxo mesmo com a sessão intacta (B-1 ok).
- **Correção**:
  - `SetupReady` ganhou `errorMessage: String?`; segredo guardado também em
    campo do VM (`pendingSetup`), porque o `Working` do retry apagaria o estado.
  - Falha de VERIFY (exceção não-409 ou 200 `success:false`) volta ao mesmo
    `SetupReady` com o erro nomeado visível; retry com código/senha novos do
    **mesmo** segredo, sem novo SETUP. Saída só em sucesso (→ `Enabled`),
    cancelamento explícito ("Cancelar ativação", renomeado na tela) ou SETUP novo.
    409 de VERIFY segue `AlreadyEnabled` (já habilitado — retry sem sentido) e limpa
    o pendente. DISABLE e SETUP inalterados.
  - Cosmético adjacente (S2b): o prefixo "Senha atual incorreta:" não é mais
    duplicado quando a mensagem do servidor já começa com ele (PATCH WrongPassword).
- **CTs**: `verify_senha_errada_401_preserva_setup_ready_e_retry_conclui`
  (atualizado do F8G: preserva segredo/QR + erro nomeado + sessão intacta + retry
  conclui com **1 SETUP** no registro) e novo
  `verify_codigo_errado_400_preserva_setup_ready_e_retry_conclui` (idem no 400).
  Cancelar em `SetupReady` já coberto (`cancelar_setup_2fa_nao_emite_verify`).
  Demais CTs de 2FA/sessão intacta (F8G) verdes sem mudança de expectativa.
- **Números**: `testDevDebugUnitTest` **143 testes, 0 falhas** (142 + 1 novo),
  trio em ~69s; `assembleDevDebug` OK; `lintDevDebug` **0 errors / 33 warnings**.
  Marcadores reverificados intactos (M3T-B1, IO do export, D1, `toggleSimulation`
  F7L, `AdvancedDto` F8B, B-1/F8G no mesmo arquivo).
- Fora desta fatia: amplificação ×4 dos 401 (F8L, depende de `invalid_current_password` da F8K).

## Apêndice F8L — Desamplificação do 401 de credencial (TokenAuthenticator)

- **Causa do ×4**: o teto antigo (`MAX_AUTH_ATTEMPTS = 3` sobre a cadeia
  `priorResponse`) permitia até 3 renovações+replays por chamada — cada toque com
  senha errada virava até 4 POSTs ao endpoint (1 original + 3 replays, cada um
  precedido de refresh ao renovar em vão), queimando o limiter do 2FA (8/15min).
- **Correção** (`TokenAuthenticator.kt`, +34/-9):
  1. **Credencial**: diante do 401, `peekBody` limitado a 8 KiB (nunca consome nem
     loga o corpo) e parse tolerante só do campo `error`. Se
     `error == "invalid_current_password"` (código F8K, confirmado em
     `profile.ts`/`2fa.ts`/`change-password.ts`) → retorna `null` **sem** renovar,
     **sem** repetir e **sem** limpar a sessão; a resposta original segue ao
     caller/VM, que nomeia `WrongPassword`/`Failed`. Parse falhou/sem código →
     comportamento atual (renova + repete 1×).
  2. **Teto estrutural**: `response.priorResponse != null` → `null` imediato (antes
     de qualquer renovação): no máximo **uma** repetição por cadeia, para qualquer
     401, sem heurística de rota. O contador `MAX_AUTH_ATTEMPTS` foi removido.
  3. Semântica aprovada preservada: refresh 401 definitivo limpa+sinaliza;
     transitório (IO/5xx/429) propaga preservando tokens; SSE intocado.
- **CTs** (`TokenAuthenticatorAmplifyTest`, MockWebServer — oráculo = contagem de
  requisições + refresh): credencial 401 → **1** requisição, **0** refresh, sessão
  intacta; expiração 401 → refresh+replay = **2** (replay com o access novo);
  replay com novo 401 → **para** (2 requisições, refresh total = 1, 401 final
  propaga); corpo ilegível → fluxo atual (2 requisições, 1 refresh).
- **Números**: `testDevDebugUnitTest` **147 testes, 0 falhas** (143 + 4), trio em
  ~54s; `assembleDevDebug` OK; `lintDevDebug` **0 errors / 33 warnings**.
  Marcadores reverificados intactos (M3T-B1, IO do export, D1, `toggleSimulation`
  F7L, `AdvancedDto` F8B, B-1/F8G e SetupReady/F8J no mesmo módulo de perfil).
