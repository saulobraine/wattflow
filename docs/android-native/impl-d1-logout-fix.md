# F3G — Correcao do defeito D1 do smoke M1 (1o logout-device 401)

- Branch confirmada: `feat/android-native` (saida real de `git branch --show-current`).
- Defeito (smoke-m1-result.md, S16/D1): 1o toque em Sair -> `POST /api/auth/logout-device 401`
  seguido de `POST /api/auth/refresh 401`; a UI limpou a sessao local mesmo assim.
  Um Sair posterior, sobre sessao do fluxo TOTP completo, retornou 200.
- Sem commits, sem producao, sem `.env` real/banco real; testes so com mocks e conta sintetica.

## Veredito das hipoteses

### H1 (backend) — CONFIRMADA, com mecanismo preciso

A reemissao da familia NAO roda via cookie (guarda `transport === "bearer"` em 2fa.ts).
O mecanismo real e o bump de epoch: `VERIFY_AND_ENABLE` e `DISABLE` faziam
`tokenVersion: { increment: 1 }` no usuario. Como o `/refresh` compara o tokenVersion
EMBUTIDO no refresh token com o do usuario (`refresh.ts:156`), qualquer familia emitida
antes da ativacao/desativacao ficava orfa: refresh 401 para sempre, SEM a familia ser
revogada (zumbi). O access pre-bump tambem falha na extracao Bearer (tv divergente),
logo `logout-device 401` -> authenticator tenta refresh -> `refresh 401`: exatamente a
sequencia observada no smoke (a ativacao via cookie no S03 antecede a familia do S02).

Evidencia vermelho->verde: 2 testes novos em `mobileRefreshFlow.test.ts`
(login com par mobile -> VERIFY_AND_ENABLE via cookie -> refresh + logout-device;
e o simetrico DISABLE). Antes da correcao: 2 failed / 14 passed no arquivo
(tokenVersion esperado 0, recebido 1; refresh 401). Depois: verdes.

Correcao (`src/pages/api/auth/2fa.ts`): VERIFY_AND_ENABLE e DISABLE nao incrementam
mais `tokenVersion` (comentario normativo no codigo). A familia do proprio Bearer,
quando o transporte e Bearer, continua rotacionada e devolvida na resposta (N1).
Os bumps globais de `change-password` e do logout web foram MANTIDOS de proposito:
epoch global de revogacao continua existindo nesses dois pontos; ativar/desativar
2FA (exige senha atual + prova TOTP na ativacao) nao derruba mais sessao alheia.

### H2 (android) — PARCIAL: replay existia; faltava renovacao proativa no logout

A fiacao esta correta: `authedApi` usa o cliente com `TokenAuthenticator`
(NetworkModule.kt:140-156) e o authenticator e path-agnostic — um teste novo com
POST `/api/auth/logout-device` 401 + refresh valido replaya o POST uma vez com o
access novo (o authenticator nao foi alterado). O defeito real: `SessionRepository.logout()`
chamava `logoutDevice()` direto, sem renovacao previa; com access vencido, a unica
salvacao era o retry do authenticator, cujo refresh roda sob lock proprio, separado
do mutex do repositorio (dois motores de refresh concorrentes sobre o mesmo token).

Evidencia vermelho->verde: teste novo em `SessionRepositoryTest.kt`
(login -> relogio avancado alem do access -> logout). Antes: refresh nao era chamado
e o logout-device era apresentado com o access velho. Depois: exatamente 1 refresh
sob o mutex antes do logout-device, apresentado com o access novo, store limpa,
estado Unauthenticated.

Correcao (`SessionRepository.kt`): no logout, com access em memoria vencido/na margem
e o mutex livre (tryLock, sem bloquear), renova uma vez via `refreshInternalLocked`
(mesmo voo single-flight de restore/refresh). Refresh terminal -> sessao ja caiu no
servidor, nao chama logout-device. Refresh transiente (rede/5xx/429) -> segue para o
logout-device, com o authenticator como backstop de um retry. Sem access em memoria,
o logout nao disputa o mutex com restore em voo (gate que reproduziu deadlock em
teste existente durante a verificacao e foi corrigido estreitando a condicao).

Risco residual registrado (nao corrigido aqui): o TokenAuthenticator mantem lock e
refresh proprios, separados do mutex do SessionRepository; rajadas simultaneas dos
dois motores apresentam o mesmo refresh duas vezes (a graca single-use do backend
absorve a segunda apresentacao; uma terceira vira reuse e revoga a familia).
Unificar os motores (authenticator delegando ao `refreshAccess` do repositorio) fica
como follow-up para o proximo marco android.

## Testes (resultados reais)

- Backend focados: `mobileRefreshFlow` (16, inclui 2 novos F3G) + `twoFactorFlow` +
  `sessionRevocation` + `sessionsApi` + `mobileBearerContract` = 38/38 passed.
- Backend suite completa: `npm test` => 66 arquivos, **640 passed** (638 + 2 novos), 0 falhas.
- `npx tsc --noEmit` => exit 0.
- Android JVM: `:app:testDevDebugUnitTest` => **41 testes, 0 falhas** (inclui 2 novos:
  `logout_com_access_vencido_renova_antes_de_revogar` e
  `logout_device_com_access_expirado_replaya_post_apos_refresh`).
- Android build: `:app:assembleDevDebug` BUILD SUCCESSFUL;
  APK `android/app/build/outputs/apk/dev/debug/app-dev-debug.apk` (11.046.683 bytes).

## Arquivos alterados

- `src/pages/api/auth/2fa.ts` (H1: sem bump de tokenVersion no enable/disable)
- `src/pages/api/auth/__tests__/mobileRefreshFlow.test.ts` (+2 testes F3G/D1-H1)
- `src/pages/api/auth/__tests__/twoFactorFlow.test.ts` (expectativa do update sem increment)
- `android/.../data/repository/SessionRepository.kt` (H2: renovacao proativa unica no logout)
- `android/.../data/repository/SessionRepositoryTest.kt` (+1 teste F3G/D1-H2)
- `android/.../core/network/TokenAuthenticatorTest.kt` (+1 teste de replay no logout-device)
- Este log: `docs/android-native/impl-d1-logout-fix.md`

## Desvios e observacoes

- `twoFactorFlow.test.ts` assertava o increment removido; expectativa atualizada para
  o novo contrato (mudanca de comportamento intencional da missao, nao regressao).
- Trade-off de seguranca aceito pela missao: outras sessoes (web/mobile) sobrevivem a
  ativar/desativar 2FA; o kill global permanece em change-password e logout web.
- Reteste de smoke sugerido (E2EGuardian): repetir S16 1o logout apos ativacao de
  TOTP via cookie; esperado `logout-device 200` na primeira vez.
