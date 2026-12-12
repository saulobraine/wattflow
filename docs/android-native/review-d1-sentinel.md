# Review Sentinel (delta) — Correção D1 (logout-device 401) backend + Android

Revisão somente-leitura contra `impl-d1-logout-fix.md`, o código atual e
`review-m1-sentinel.md` (M1-B1/B2/B3). Nenhum código alterado.

## VEREDITO: APROVADO COM AJUSTES

**Zero bloqueios.** A causa raiz H1 está provada e a correção é mínima e
cirúrgica; H2 fecha o caminho do logout com renew proativo único sem loop
nem deadlock. O epoch global sobrevive exatamente onde deve
(change-password e logout web — conferido por grep: únicos
`{ increment: 1 }` restantes em produção são
`change-password.ts:163` e `logout.ts:55`). Restam 4 ajustes
não-bloqueantes, sendo o principal a perda consciente da expulsão de
sessões web alheias no toggle de 2FA (F1) — aceitável pelo desenho, desde
que não vista-se de "revogação" em UI/texto.

Verificação pelo revisor: backend focado (`mobileRefreshFlow` 16 +
`twoFactorFlow` + `sessionRevocation` + `sessionsApi` +
`mobileBearerContract`) **38/38**; Android JVM reexecutado
**:app:testDevDebugUnitTest 41/41** + `assembleDevDebug` OK. A suíte
backend completa de 640 do log é consistente (638 anteriores + 2 novos);
não a reexecutei por inteiro nesta revisão delta.

## H1 (backend) — CONFIRMADA E CORRIGIDA

- Mecanismo conferido no código atual: `VERIFY_AND_ENABLE` e `DISABLE` não
  incrementam `tokenVersion` (`src/pages/api/auth/2fa.ts:267-283` e
  `:346-358`, com comentário normativo). O refresh compara a versão
  embutida no token com a do usuário e a extração Bearer idem — sem bump,
  a família emitida antes do toggle segue válida e o `logout-device`
  volta 200, como no smoke.
- `nextTokenVersion` agora vem da linha devolvida pelo `update`
  (`updatedUser?.tokenVersion`), não mais de `snapshot + 1`: um bump
  concorrente (change-password no meio do voo) não gera mais cookie com
  versão fantasma — a rotação reflete o DB real.
- A reemissão da família do **próprio Bearer** continua existindo nos dois
  ramos (`:296-313`, `:371-386`), consumindo o refresh corrente via
  `rotateFamilyForReissue` com a versão vigente — sem acumular refresh
  válido, sem 500 pós-operação (N1 preservado).
- CTs vermelho→verde corretos nos dois sentidos (enable `:581` e disable
  `:628` em `mobileRefreshFlow.test.ts`): asseveram `tokenVersion === 0`,
  refresh 200 pós-toggle e, no enable, `logout-device` 200 com a família
  revogada. A expectativa antiga em `twoFactorFlow.test.ts` foi atualizada
  para o novo contrato de forma explícita (removido o `increment`
  esperado), sem afrouxar outras asserções do update.

### Regressão de segurança do H1? Não material — com um resíduo nomeado

- **Revogação continua funcionando**: `DELETE /sessions` e
  `sessions/[id]` matam linha `Session` + família cruzada (R1-01) sem
  depender de `tokenVersion`; trocar a senha segue derrubando tudo,
  inclusive a família mobile de **outro** aparelho (versão embutida no
  refresh diverge do DB ⇒ `invalid_refresh_token` terminal) e o logout
  web idem. Nenhum caminho de revogação perdeu força.
- **O que muda**: ativar/desativar 2FA não expulsa mais sessões alheias
  (web nem mobile). Uma sessão web sequestrada sobrevive ao dono ativando
  o 2FA — mas operar o toggle exige a senha atual (enable `:246-248`
  pré-existente, disable `:337-344`), então o sequestrador sem senha não
  ganha nada novo; e o dono tem dois kills globais intactos (trocar a
  senha; revogar da lista). A cópia antiga do cookie também segue válida
  após a "rotação" (mesma versão+`jti`), como já acontecia fora o bump.
  Trade-off aceito no log e proporcional — ver F1 para o fechamento fino
  opcional.

## H2 (Android) — CONFIRMADA NA CAMADA ERRADA, CORRIGIDA NO LUGAR CERTO

- O replay do authenticator já existia e está provado para o path real:
  `TokenAuthenticatorTest:187` monta o POST `/api/auth/logout-device`
  401 + refresh válido e assevera replay único do POST original com o
  access novo. O defeito era só a ausência de renovação proativa no
  repositório — dois motores de refresh (lock do authenticator × mutex do
  repositório) disputando o mesmo token no 401.
- `SessionRepository.logout()` atual (`:264-298`): CAS single-flight;
  epoch próprio; com access em memória vencido/na margem **e** mutex livre
  (`tryLock`, nunca `lock()` bloqueante — a condição estreitada que matou
  o deadlock do CT), renova **uma** vez via `refreshInternalLocked`
  (mesmo voo de restore/refresh). Sem loop: uma chamada, sem retry;
  terminal ⇒ pula o POST (a sessão já caiu no servidor — não é sucesso
  fingido, é o estado real); transiente ⇒ segue ao `logout-device` com
  o authenticator como backstop de um retry. O `finally` epoch-checked
  limpa só se a geração ainda for a do logout (CT
  `logout_tardio_nao_apaga_login_novo` verde na suíte).
- Ordem de locks sem inversão: o mutex é liberado antes do
  `logoutDevice()`; o refresh do authenticator roda no client limpo e o
  callback `clearSession()` não toma o mutex do repositório — sem ciclo.
- O CT `logout_com_access_vencido_renova_antes_de_revogar`
  (`SessionRepositoryTest:283`) prova 1 refresh, POST apresentado com o
  access novo, store limpa e `Unauthenticated` — o comportamento exato
  do smoke S16 corrigido.

## Ajustes não-bloqueantes

### F1 — Toggle de 2FA não expulsa mais sessões web alheias (decisão de produto pendente)

- `2fa.ts:273-292,348-367`: nem bump nem revogação de linhas — a sessão
  web sequestrada sobrevive à ativação do 2FA pelo dono.
- Correção: ou revogar as demais linhas `Session` **web** no toggle
  (sem tocar nas famílias — a validação web lê a linha, a mobile lê
  versão+família), ou deixar explícito em texto/UI que ativar/desativar
  2FA não encerra outras sessões. Não mudar o comportamento em silêncio
  nas duas direções.

### F2 — Dois motores de refresh seguem concorrentes (resíduo já nomeado no log)

- `TokenAuthenticator` (lock próprio) × mutex do `SessionRepository`:
  rajadas simultâneas apresentam o mesmo refresh 2× (a graça de 60s
  absorve) e uma 3ª apresentação vira reuse ⇒ revoga a família (no logout
  é inócuo; em uso normal força relogin).
- Correção: follow-up já registrado — o authenticator delegar ao
  `refreshAccess` do repositório, um motor só. Pré-condição ao abrir
  superfícies com rajadas (push/pull frequentes) no M2+.

### F3 — Lapsos de cobertura dos CTs novos

- Backend: não há CT ponta-a-ponta "change-password ⇒ refresh de outro
  aparelho morre" guardando o epoch global que o H1 preservou (os CTs de
  `sessionRevocation` cobrem o bump, não a família), nem CT do ramo Bearer
  do toggle com reemissão de par nesta fatia.
- Android: o CT do logout proativo cobre o caminho feliz; faltam os dois
  ramos de decisão — proativo **terminal** pula o `logout-device` e
  proativo **transiente** ainda o chama (com o backstop), ambos com a
  limpeza local íntegra.
- Correção: adicionar os quatro CTs na caracterização do próximo marco
  (baratos, com os fakes atuais).

### F4 — `clearSession()` público segue incondicional (recorrente)

- `SessionRepository.kt:301-306`: mesma observação F1 da revisão
  M1-fixes — único clear terminal fora do funil epoch-checked, usado pelo
  callback do authenticator e pelo polling 401. Na prática coberto pelas
  gerações dos chamadores; a garantia formal pede um parâmetro de geração.
- Correção: `clearSession(expectedEpoch)` conferido antes de limpar.

## Conclusão

**APROVADO COM AJUSTES** — H1 e H2 resolvidas com prova vermelho→verde
dos dois lados, epoch global preservado nos dois pontos certos e logout
honesto nos três ramos (terminal/transiente/sem access). Commit liberado;
F1 é decisão de produto (revogar web no toggle ou documentar), F2–F4 são
follow-ups nomeados sem nova rodada de revisão.
