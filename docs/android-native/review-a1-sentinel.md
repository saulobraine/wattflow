# Review Sentinel — Fatia A1 (contrato Bearer backend), diff não commitado

Revisão linha a linha do diff real em `feat/android-native` (13 arquivos
modificados, +5 novos), cruzada com `plano-app-nativo.md` §2 e com
SEN-18/SEN-19/SEN-25 de `auditoria-sentinel.md`. Nenhum código foi alterado
nesta revisão. Referências ao plano B-01…B-11 são à revisão anterior
(`revisao-plano-sentinel.md`).

## VEREDITO: APROVADO COM AJUSTES

O contrato está implementado com fidelidade alta ao §2: rotação condicional
no banco, escopos incomensuráveis, sem downgrade Bearer→cookie, CSRF só
para Bearer validado, revogação por dispositivo isolada, web por cookie
intacta. Há **2 bloqueios de código** (R1-01, R1-02 — correções localizadas
na fatty de refresh) que devem entrar **antes do commit**, e **1 bloqueio de
deploy** (R1-03/D1, migration) antes de ativar em produção. O restante são
ajustes não-bloqueantes e desvios aceitos com condição registrada.

Verificação executada pelo revisor (shell escalado, mocks, sem `.env` real,
sem Prisma push/migrate): suíte completa **66 arquivos, 634 testes passando**
(confirma o log §4) e `npx tsc --noEmit` **exit 0**.

## Bloqueios (must-fix antes do commit)

### R1-01 — [P2] `/refresh` ignora a revogação da linha `Session` da família; revogar pela lista de sessões não mata o refresh

- Evidência: o handler só confere a linha da família
  (`src/pages/api/auth/refresh.ts:109-117`); nunca lê a `Session` por
  `family.sessionJti`. As revogações pela tela de sessões
  (`revokeOtherSessions`/`revokeSessionById` em
  `src/infrastructure/auth/sessionRegistry.ts:157-194`, via
  `sessions/index.ts` DELETE e `sessions/[id].ts`) marcam só
  `Session.revokedAt` e não tocam `MobileSessionFamily`. Pior: a cada
  rotação, `expiresAt` da família é estendido em TTL cheio
  (`mobileSessionHelper.ts:290`), além do `Session.expiresAt` original.
- Cenário: usuário revoga o aparelho na lista de sessões → access morre na
  hora (a validação de acesso confere a `Session`,
  `sessionHelper.ts:275,333-335`), mas o refresh continua mintando pares
  200 (access inutilizável) e rolando a expiração da família indefinidamente.
  A revogação que o usuário vê não encerra o ciclo de vida do credential
  mobile, e um cliente insistente fica em loop 401→refresh200→401 até o
  rate limit.
- Correção: em `refresh.ts`, carregar a `Session` por `family.sessionJti` e
  rejeitar revogada/ausente/expirada como `invalid_refresh_token` antes de
  rotacionar/consumir graça (a classificação de reuse pode ficar como está
  para famílias cuja sessão segue viva). Idealmente, os caminhos de
  revogação em `sessionRegistry` também revogam a família pelo `jti`.

### R1-02 — [P2] Hash consumido é gravado fora da transação da rotação e a falha é engolida: reuse detection degrada em silêncio

- Evidência: a rotação é atômica e correta (`updateMany` condicional em
  `id + currentRefreshHash + revokedAt=null`,
  `mobileSessionHelper.ts:276-293`), mas o registro do hash consumido é um
  segundo `update` separado (`:298-307`) com `catch` que só loga
  `console.warn`. O reuse de ancestral depende dessa lista:
  `findMobileFamilyByHash` (`:213-221`) só encontra a família por hash
  consumido se o push aconteceu.
- Cenário: crash/erro de DB entre o `updateMany` e o push; na rotação
  seguinte o hash perdido não é current, predecessor nem consumido ⇒
  apresentação de ancestral vira `invalid_refresh_token` em vez de
  `refresh_token_reused` com revogação da família. O sinal anti-roubo some
  justamente no caminho de erro, sem alarme além do warn.
- Correção: gravar o consumido na mesma transação interativa da rotação
  (`$transaction` com o `updateMany` condicional dentro; `count !== 1` ⇒
  rollback/no-op) ou derivar os consumidos deterministicamente dos
  predecessor changes embutidos no mesmo `updateMany`.

### R1-03 — [bloqueio de deploy, desvio D1] Migration da `MobileSessionFamily` ausente

- Evidência: `prisma/schema.prisma` ganhou o modelo, mas nenhuma migration
  foi gerada/aplicada (log §5/D1, restrição da missão — correto não aplicar
  aqui). O comportamento pré-migração é seguro: sem delegate, a emissão
  mobile retorna `null` e o login web segue (`mobileSessionHelper.ts:140-143`);
  com client regenerado e tabela ausente, `/refresh` responde 500 honesto.
- Correção: GitOps gera e aplica a migration **antes** de qualquer ativação
  do cliente nativo; o CI deve falhar se o client gerado não conhecer o
  delegate novo em ambiente pós-deploy. Não bloqueia o merge do código.

## Verificação ponto a ponto da missão

| Item | Resultado |
| --- | --- |
| Rotação atômica sem janela de duplo vencedor | **OK.** Condição no banco + re-leitura do perdedor para a graça (`refresh.ts:144-160`); um único vencedor por construção no `updateMany` condicional. A janela residual é só o bookkeeping de consumidos (R1-02). |
| Reuse detection revoga família | **OK com ressalva R1-02.** Predecessor reusado (2ª vez/fora da janela) e ancestral ⇒ `revokeMobileFamily` (tabela + `Session`) e `refresh_token_reused` (`refresh.ts:180-188`); grace de 60s single-use atômica (`mobileSessionHelper.ts:327-338`). |
| Escopos não confundíveis | **OK.** `mobile_access`/`mobile_refresh`/`session`/`2fa_challenge` separados em `inspectScopedToken` (`AuthenticationTokenService.ts` diff); refresh como access ⇒ null (teste `mobileBearerContract.test.ts:117`), access como refresh ⇒ 401 (teste `mobileRefreshFlow.test.ts:373`), challenge como Bearer ⇒ null por escopo. |
| Bearer de cron × Bearer de usuário | **OK.** Cron continua por digest (`cronAuthHelper` intocado); no `/sync` o cron é checado antes do ramo sessão (`sync.ts:38-48`) e o sniff `hasBearerSessionToken` é só roteamento — a validação HMAC integral roda na extração e token forjado com escopo no payload morre no 401 do ramo. |
| Bearer inválido = 401 sem fallback | **OK.** Branch Bearer é exclusivo (`sessionHelper.ts:219-238`); inválido + cookie válido ⇒ `null` (teste `:106`); Bearer válido vence cookie alheio (teste `:147`). |
| CSRF só para Bearer validado | **OK.** Isenção exige transporte registrado **após** extração bem-sucedida (`WeakMap` setado em `sessionHelper.ts:286`) ou parâmetro explícito dos handlers corrigidos (`logout`, `sessions/[id]`, `sessions` DELETE, `2fa`, `sync`); header inválido não isenta (teste `:190`); cookie sem Origin segue 403 inclusive no `logout-device` (teste `mobileRefreshFlow.test.ts:397`). |
| Revogação por dispositivo | **OK.** `logout-device` revoga só a família/sessão corrente, isolada por aparelho (teste `:380`), 501 explícito sem `jti` (teste `:416`), 500 sem sucesso fingido em falha (`logout-device.ts:88-95`). |
| Segredos nunca logados | **OK.** Nenhum log interpola token/secret; só objetos de erro (grep conferido nos 3 arquivos novos). Os `data` de erro do Prisma aqui contêm hash + ciphertext `enc:v1`, nunca o refresh em claro. |
| Compatibilidade web | **OK.** Cookie/`Set-Cookie`/sliding intactos; campos novos aditivos e omitidos quando o par não sai; suíte completa 634/634 reexecutada pelo revisor. |
| SEN-18 | **Fechado na fronteira mobile** (emissão fail-closed: sem delegate/`Session`/família ⇒ `null` sem tokens, `mobileSessionHelper.ts:136-191`). Web segue fail-open por D5 (aceito, ver abaixo). |
| SEN-19 | **Fechado no canal novo** (`logout-device` + 5xx honesto). Web/global inalterado por D6 (aceito). |
| SEN-25 | **Não fechado** — adiado explicitado no D2 (ver desvios). `logout-device` não cobre a corrida do "revogar outras". |

## Desvios D1–D10 do log — parecer

| Desvio | Parecer |
| --- | --- |
| D1 migration ausente | **Aceito com condição de deploy** (R1-03). Degradação pré-migração é fail-safe nos dois sentidos (sem par no login; 500 honesto no refresh com client novo). |
| D2 SEN-25 adiado p/ fatia de sessões (M6) | **Aceito como dívida registrada, não como fecho.** O plano §7.2 prometia epoch no M1; emendar o plano com waiver datado dono/prazo para não virar esquecimento. Risco residual é a janela estreita login-durante-sweep (P2 prov./baixo). |
| D3 SEN-12/SSE parcial | **Aceito condicionado.** Abertura com Bearer funciona; expiração do access no meio do stream fica mitigada pela regra 5 do cliente (reabrir a cada renovação), mas revogação com stream aberto continua sem queda — o hardening do M1 (§7.2) vira pré-condição de aceite do M1, não backlog livre. |
| D4 FCM fora da fatia | **Aceito.** Sequenciamento correto; B-10 segue aberto para a Fase 0 desenhar posse/escopo antes de existir endpoint. |
| D5 web fail-open mantido | **Aceito como resíduo explícito.** Fecha SEN-18 só no mobile; o token web sem `jti` continua irrevogável por dispositivo até o bump global. Registrar como resíduo com dono (não reabrir nesta fatia). |
| D6 logout web inalterado | **Aceito como resíduo explícito** (mesma natureza do D5). O `logout.ts` mudou só na ordem CSRF/transporte (B-03); a semântica de engolir falha segue só no canal web durante a coexistência. |
| D7 `GET /sync` Bearer inalterado + sem CT dedicado | **Aceito.** GET de sync é caminho de cron; o POST (contrato B-04) está coberto pelos testes fail-closed + helper. O CT nomeado do plano entra na caracterização do M1. |
| D8 refresh corrente cifrado (`enc:v1`) além do hash | **Aceito.** Necessário à tolerância B-02; fica na mesma fronteira de confiança dos segredos já cifrados (BYOK/TOTP) — vazamento do DB sem a `ENCRYPTION_KEY` não expõe token utilizável. |
| D9 rate limit em memória | **Aceito** sob a premissa de instância única já aceita no plano (§9.3); multi-réplica multiplica os tetos de `/refresh` até a externalização do backlog. |
| D10 `rememberMe` não carregado no challenge | **Aceito com regra de cliente registrada** (log §3 regra 8): o nativo repete a escolha nas duas etapas e exibe `rememberMeEffective`/expirações. Sem isso o par de 1d nasceria mentindo — o contrato devolve a verdade, a UI nativa é obrigada a usá-la. |

## Ajustes não-bloqueantes

### N1 — Reemissão pós-2FA pode transformar sucesso parcial em 500 enganoso

- Evidência: em VERIFY/DISABLE, o estado já foi gravado (2FA +
  `tokenVersion++` + `Set-Cookie`) antes de `rotateFamilyForReissue`
  (`src/pages/api/auth/2fa.ts` diff, bloco pós-`setSessionCookie`); se a
  rotação lançar (ex.: `ENCRYPTION_KEY` rotacionada quebrando o decrypt do
  `currentRefreshEnc` em `mobileSessionHelper.ts:365`), o `catch` externo
  responde 500 para uma operação já aplicada. O estado de segurança está
  correto (refresh antigo morre pelo `tokenVersion`), só o status mente.
- Correção: envolver a reemissão em `try/catch` local que omite
  `mobileSession` (fail-soft, como no login) e loga o código do erro.

### N2 — Graça single-predecessor decifra de snapshot potencialmente velho

- Evidência: `consumePredecessorGrace` reivindica a graça atomicamente
  (`mobileSessionHelper.ts:327-338`) mas decifra o `currentRefreshEnc` do
  objeto `family` lido antes (`:340`, `refreshExpiresAt` idem `:354`). Uma
  rotação concorrente entre a leitura e o claim devolve o refresh já
  consumido como "sucessor" (e uma expiração velha); o próximo refresh
  desse token cai em reuse e revoga a família legítima.
- Correção: após reivindicar, reler a família por `id` e só devolver se
  `hash(decifrado) === currentRefreshHash` relido; divergindo, tratar como
  reuse explícito em vez de entregar token morto.

### N3 — Emissão em duas escritas sem transação deixa `Session` órfã em crash

- Evidência: `issueMobileSession` registra a `Session` e depois cria a
  família (`mobileSessionHelper.ts:156-184`); falha do `create` é tratada
  (revoga a linha), mas morte do processo entre os dois deixa linha órfã
  listável em Perfil até expirar (sem família, o access nunca existiu —
  impacto só cosmético/operacional).
- Correção: criar `Session`+família numa transação interativa única;
  o rollback de falha do `create` vira desnecessário.

### N4 — Testes não exercitam concorrência real nem três caminhos do contrato

- Evidência: o fake de `mobileRefreshFlow.test.ts` executa `updateMany` em
  loop síncrono sequencial — rotação dupla em voo, corrida graça×rotação e
  crash entre `updateMany` e push (R1-02) não são simulados. Sem testes:
  reissue mobile no 2FA (VERIFY/DISABLE), par no `register`, POST `/sync`
  com Bearer em handler, e o cenário de R1-01 (revogar pela lista ⇒ refresh
  deve morrer).
- Correção: adicionar pelo menos o teste de R1-01 e um com `updateMany`
  adiado (deferred) provando um único vencedor; os demais entram na
  caracterização do M1.

### N5 — Nits de contrato

- `mobileExpiresAt` em `/me` devolve a expiração do token apresentado —
  para Bearer de escopo `session` é o prazo web (30d), não o do access
  mobile; renomear/documentar que o cliente deve preferir
  `accessExpiresAt` do par.
- `inspectMobileAccessToken` (`AuthenticationTokenService.ts:185`) está
  sem uso em produção — remover ou justificar como API de teste.
- Logs de erro de Prisma recebem o objeto inteiro
  (`mobileSessionHelper.ts:181,188,305`): hoje os `data` envolvidos são
  hash/ciphertext, mas prefira logar `code`/`message` para nunca depender
  dessa propriedade acidental.

### N6 — `consumedRefreshHashes` cresce sem poda

- Cada rotação faz push permanente (`mobileSessionHelper.ts:298-307`);
  família ativa por 30d com refresh a cada ~20 min acumula ~2 mil hashes e
  uma escrita extra por rotação. Aceitável no MVP; podar consumidos além da
  expiração da família quando houver rotina de limpeza (ou limitar a
  janela de reuse detectável a N recentes, documentando).

## O que está correto e não deve regredir

- Uma `Session` por transporte (B-01 resolvido no desenho): login emite
  linha web própria e família mobile própria com `sessionJti` distinto;
  `logout-device` via cookie não derruba a família e vice-versa.
- Tolerância B-02 com graça de 60s single-use e devolução do sucessor
  corrente sem rotacionar de novo; TTL rolling do refresh a cada rotação
  (A-07) via `mintPair` + `expiresAt` no `updateMany`.
- `tokenVersion` conferido no refresh contra o DB (`refresh.ts:137-141`) e
  no access (`sessionHelper.ts:269-272`); troca global de senha e-mail/2FA
  derruba famílias alheias e a reemissão da atual consome o refresh
  corrente (A-08) em vez de acumular dois válidos.
- Rate limits do `/refresh` por IP **antes** da inspeção e por família
  depois de localizar a família (não vira oráculo nem consome orçamento de
  família com token lixo).
- Emissão mobile fail-closed sem nunca devolver token não persistido;
  ausência do par é o único modo de degradação nos três logins.

## Conclusão

Commit liberado **após** R1-01 e R1-02 (mudanças contidas em
`refresh.ts`/`mobileSessionHelper.ts`); ativação em produção condicionada
à migration de R1-03. Os ajustes N1–N6 e os resíduos D2/D3/D5/D6 entram
como tarefas nomeadas dos marcos seguintes, sem nova rodada de revisão
desta fatia após os dois bloqueios.

