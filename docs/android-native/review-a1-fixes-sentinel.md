# Review Sentinel (delta) — Correções R1 da fatia A1

Revisão somente-leitura das correções aplicadas sobre os bloqueios
R1-01/R1-02/R1-03 e ajustes N1–N6 de `review-a1-sentinel.md`, contra o
código real atual e o log `impl-a1-fixes.md`. Nenhum código alterado.

## VEREDITO: APROVADO COM AJUSTES

Os três bloqueios estão **resolvidos no código** (detalhes abaixo) e o
bloqueio de deploy R1-03 está **descarregado**: a tabela é criada pelo
`prisma db push` do entrypoint a partir do schema, e a migration SQL é
fiel ao modelo para a adoção futura de `migrate deploy`. Não restam
bloqueios de código. Restam 6 ajustes não-bloqueantes (F1–F6), dos quais
o único com impacto de contrato é a verdade sobre o "TTL rolling" (F1).

Verificação executada pelo revisor (mocks, sem `.env` real, sem banco
real): focados `mobileRefreshFlow` (14) + `mobileBearerContract` (8) +
`sessionsApi` (4) + `sessionRevocation` (5) = **31/31**; suíte completa
**66 arquivos, 638 testes passando** (confirma o log); `tsc --noEmit`
exit 0.

## R1-01 — refresh respeita a revogação da `Session`: RESOLVIDO

Defesa em profundidade real, nos dois pontos pedidos:

1. **Barreira no refresh (fail-closed)** — `src/pages/api/auth/refresh.ts:121-135`:
   antes de rotacionar ou consumir a graça, o handler exige a linha
   `Session` da família viva (`findUnique` por `jti`, `revokedAt=null`,
   `expiresAt > now`). Ausente/revogada/expirada ⇒
   `401 invalid_refresh_token` sem tocar hash/predecessor (provado pelos
   testes novos `mobileRefreshFlow.test.ts:501,523`, que asseveram hash
   corrente intacto). Erro de DB na leitura cai no `catch` externo ⇒ 500
   sem emitir token — direção correta.
2. **Revogação cruzada nas listas** —
   `src/infrastructure/auth/sessionRegistry.ts:63-106,235-237,260`:
   `revokeSessionById` e `revokeOtherSessions` agora também marcam
   `mobileSessionFamily.revokedAt` (best-effort com log só de código). Mesmo
   se essa escrita falhar, a barreira (1) mantém o refresh morto — o
   desenho não depende da varredura.

Janela residual: entre a checagem (1) e o commit da rotação, uma revogação
concorrente pode deixar a rotação concluir e emitir um par cujo access já
nasce morto (a validação de acesso confere a `Session`); o refresh seguinte
morre na barreira. Nenhum token utilizável escapa — sem janela prática.
O caminho do perdedor relê a família e reconfirma a sessão antes da graça
(`refresh.ts:173-177`).

## R1-02 — hash consumido na mesma transação: RESOLVIDO

- `src/infrastructure/auth/mobileSessionHelper.ts:329-366`: sem
  `$transaction` ⇒ exceção explícita (fail-closed); com transação, o
  `updateMany` condicional (`id + currentRefreshHash + revokedAt=null`) e o
  push do consumido executam no mesmo `$transaction` interativo. Falha no
  push ⇒ rollback integral no Prisma real e exceção propagada ⇒ handler
  500 **sem** `mobileSession` (teste `:551` assevera status e ausência do
  par; a ausência de rollback no fake está honestamente declarada no log).
- O swallow em warn desapareceu: restam apenas o marcador interno de
  corrida perdida (→ `null`, sem push) e propagação de todo o resto.
- Mintagem/criptografia do par ocorrem antes da transação
  (`:303-319`): falha de `encryptSecret` também propaga sem persistir nada.

## R1-03 — migration e deploy: RESOLVIDO (sem condição pendente)

Conferência linha a linha de
`prisma/migrations/20261209030000_add_mobile_session_families/migration.sql`
contra o modelo `MobileSessionFamily` no schema: tabela, PK, tipos e
nulidades, `consumedRefreshHashes TEXT[] DEFAULT ARRAY[]::TEXT[]`,
`rememberMe DEFAULT true`, `createdAt DEFAULT CURRENT_TIMESTAMP`,
`updatedAt` sem default (padrão `@updatedAt`), índice único
`sessionJti`, índice `(userId, revokedAt)` e FK com `ON DELETE CASCADE`
— **fiel**, incluindo os nomes convencionais gerados pelo Prisma.

Coerência de deploy verificada no repo: `docker-entrypoint.sh` executa
`prisma db push --skip-generate` na subida (antes do `server.js`), o
Dockerfile roda `prisma generate` no build e copia `prisma/`; CI só gera
client; não há `migration_lock.toml` e as 4 migrations anteriores seguem
a mesma convenção db-push documentada. Ou seja: em produção a tabela
nasce do schema via db push, e o SQL novo é o artefato correto para o
futuro `migrate deploy` — sem dupla aplicação hoje (ninguém roda
migrations), sem buraco pré-ativação.

## Ajustes N1–N6 — conferência

| Ajuste | Estado |
| --- | --- |
| N1 reemissão 2FA fail-soft | **Incorporado.** `auth/2fa.ts`: try/catch local nos dois ramos (VERIFY/DISABLE) com log só de código; falha omite `mobileSession` sem 500 pós-operação. |
| N2 graça sem snapshot velho | **Incorporado.** `mobileSessionHelper.ts:396-405`: relê a família pós-claim, confere `revokedAt` e exige `hash(decifrado) === currentRefreshHash` relido antes de devolver. |
| N3 emissão transacional | **Incorporado no caminho real.** `Session`+família na mesma transação quando há `$transaction` (`:195-209`); fallback sequencial com compensação só para clientes sem transação (mocks legados). |
| N4 corrida determinística | **Incorporado.** O atraso do fake fica **antes** do matching (`mobileRefreshFlow.test.ts:162-166`), então o segundo `updateMany` lê o estado já rotacionado ⇒ exatamente 1 vencedor e 1 push, independente da ordem dos timers; as asseverações contam vencedores, não quem venceu (`:561-578`). |
| N5 `mobileExpiresAt`/logs | **Incorporado.** Comentário normativo em `auth/me.ts:116-118`; logs novos só com `code` (`errorCodeOf` em `mobileSessionHelper.ts:89-92`, idem registry/refresh/2FA); `inspectMobileAccessToken` removido (0 referências restantes — conferido). |
| N6 poda de consumidos | **Backlog com dono** (ApexDev, log da fatia) — aceito; crescimento limitado pelo teto de rotação, sem impacto de correção. |

CTs restantes (register/reemissão-2FA em handler/sync-Bearer) seguem como
caracterização do M1 com dono nomeado no log — aceito, não é regressão
desta fatia.

## Ajustes não-bloqueantes restantes

### F1 — "TTL rolling" é verdade na família/token, mentira na `Session`: teto absoluto de 30d/1d desde o login

- Evidência: a `Session` nasce com `expiresAt` = login+TTL
  (`mobileSessionHelper.ts:171`) e a rotação **não a estende** — só rola a
  família (`:325`). Com a barreira R1-01 (`refresh.ts:129`), o refresh morre
  no cap original mesmo com atividade contínua; na prática o access já
  morria ali desde a A1 (a validação de acesso confere o mesmo
  `Session.expiresAt`). O comportamento observável não muda com a correção
  (sessão utilizável até login+30d, ou +1d sem rememberMe) — mas o contrato
  documentado ("TTL rolling", log A1 §2.4) não é o comportamento real.
- Correção: escolher e registrar um dos dois — (a) estender
  `Session.expiresAt` dentro da transação de rotação (3 linhas, paridade
  com o sliding web) para o rolling ser verdade; ou (b) emendar
  log/plano para "cap absoluto desde o login". Não deixar os dois textos.

### F2 — Graça: `decryptSecret` após o claim pode queimar a tolerância e virar reuse

- Evidência: `consumePredecessorGrace` reivindica a graça (`:383-394`) e só
  então decifra (`:402`); se o decrypt lançar (chave trocada/corrompido), o
  handler responde 500 com a graça já consumida — o retry legítimo cai em
  reuse detection e revoga a família.
- Correção: decifrar/validar **antes** do claim (sobre o snapshot relido) e
  só reivindicar quando há sucessor válido para devolver; ou, no erro,
  liberar a graça (reverter `predecessorUsedAt`) antes de propagar.

### F3 — `catch` externo do refresh ainda loga o objeto de erro inteiro

- Evidência: `refresh.ts:210` mantém `console.error(..., refreshError)`,
  divergindo do padrão code-only aplicado aos demais logs desta fatia.
  Hoje nenhum `data` dessas chamadas carrega token em claro (só
  hash/ciphertext), mas o padrão não deve depender disso.
- Correção: logar `{ code }` também no 500 do refresh.

### F4 — Padrão "marcador por mensagem" para corrida perdida é frágil a wrapping do Prisma

- Evidência: `ROTATION_LOST_MARKER`/`SESSION_REGISTRATION_FAILED_MARKER`
  discriminam por igualdade de `message` após o `$transaction`
  (`mobileSessionHelper.ts:344-363,201-208`). Se uma versão do Prisma
  embrulhar erros do callback, o perdedor vira 500 (fail-closed, mas sem
  graça) em vez de `null`.
- Correção: retornar o veredito como valor da transação
  (`{ lost: boolean }`) e decidir fora, sem depender de texto de exceção.
  Verificar o comportamento no staging junto à primeira ativação.

### F5 — Baselining quando o `migrate deploy` for adotado

- Evidência: bancos que subirem pelo db push atual já terão a tabela; um
  futuro `migrate deploy` puro aplicaria o `CREATE TABLE` de novo e
  falharia. O log da fatia já nomeia a reconciliação como tarefa GitOps.
- Correção: ao adotar `migration_lock.toml`, marcar esta migration como
  aplicada nos bancos existentes (baseline/`--applied`) no mesmo PR da
  adoção — registrar como item do plano GitOps, não desta fatia.

### F6 — Precisão do log da fatia sobre a reconfirmação da sessão

- Evidência: o log afirma reconfirmação da sessão viva "antes de emitir o
  par retornado" após corrida decidida; no código, a reconfirmação existe
  no caminho do perdedor (`refresh.ts:174`) — o vencedor emite sem rechecar
  (janela de milissegundos, inofensiva porque o access valida a `Session`).
- Correção: ajustar a frase do log ou adicionar a rechecagem pós-rotação
  no caminho vencedor (retorna 401 se revogado no ínterim).

## Conclusão

R1-01, R1-02 e R1-03 estão **resolvidos e provados** (código + testes +
conferência de deploy). **Commit liberado.** F1 deve ser decidido
(estender a `Session` na rotação ou corrigir o texto do contrato) antes
do cliente nativo depender do TTL rolling; F2–F6 entram como ajustes
nomeados sem nova rodada de revisão.
