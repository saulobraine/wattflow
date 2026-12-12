# F3C — Correcoes da revisao A1 (Sentinel R1-01/R1-02/R1-03 + ajustes N)

- Branch confirmada: `feat/android-native` (saida real de `git branch --show-current`).
- Escopo: SOMENTE backend web (`src/`, `prisma/`). Nenhum arquivo de `android/` editado nesta fatia
  (as alteracoes pendentes em `android/` sao da fatia A2, nao commitadas).
- Sem commits (regra: GitOps comita apos revisao do Sentinel). Sem `.env` real, sem banco real,
  sem `prisma push`/`migrate` aplicado, sem servicos de producao/EcoFlow.

## R1-01 (bloqueante) — refresh respeita revogacao da Session

Causa: revogar uma sessao na lista de dispositivos (`revokeSessionById` em
`src/infrastructure/auth/sessionRegistry.ts`) so anulava o `Session` web; a
`MobileSessionFamily` vinculada continuava viva e o `/api/auth/refresh` ainda emitia tokens.

Correcao (defesa em profundidade, dois pontos):

1. `sessionRegistry.ts` — revogacao cruzada best-effort: ao revogar a sessao atual
   (`revoked`) ou ao revogar outra sessao (`revoked-other`), marca
   `mobileSessionFamily.revokedAt = now` onde `userId + sessionJti` casam. Falha dessa
   escrita nao derruba a revogacao principal (try/catch isolado com log code-only).
2. `refresh.ts` — antes de rotacionar ou consumir a graca, exige a `Session` da familia
   viva (`findFirst` por `jti` + `userId`, `revokedAt=null`, `expiresAt > now`). Ausente,
   revogada ou expirada => `401 invalid_refresh_token`, sem rotacionar nada. Apos uma
   corrida de rotacao decidida, a familia e relida e a sessao viva e reconfirmada antes
   de emitir o par retornado.

Testes novos (`mobileRefreshFlow.test.ts`): revogar pela lista mata familia e refresh
(`401 invalid_refresh_token`); sessao ausente e sessao expirada barram o refresh sem
rotacionar (hash corrente intacto, predecessor nulo).

## R1-02 (bloqueante) — hash consumido na mesma transacao da rotacao

Causa: em `mobileSessionHelper.ts`, o push do hash consumido (`consumedRefreshHashes`)
rodava apos o `updateMany` de rotacao, com erro engolido (`catch` silencioso). Se o push
falhasse, a reuse detection degradava em silencio.

Correcao: `rotateMobileFamily` agora executa, em UMA transacao interativa Prisma
(`database.$transaction`):
1. o `updateMany` condicional da rotacao (perdedor da corrida => marcador interno =>
   rollback + retorno `null`, sem push);
2. o push do hash consumido.
Qualquer outra falha (incluindo push) propaga a excecao: o handler responde `500` e NAO
emite token novo. Nao ha mais swallow. Sem `$transaction` disponivel, a rotacao lanca
erro explicito em vez de seguir sem atomicidade.
Observacao honesta: o fake de teste nao implementa rollback real; no caminho vencedor
com push falhando, o `updateMany` do fake fica aplicado (o Prisma real faria rollback).
O comportamento observavel no contrato e identico: `500` sem `mobileSession`.

Teste novo: falha simulada no push => `500`, sem `mobileSession` no corpo.

## R1-03 (bloqueante) — tabela criada no deploy

Evidencia verificada no repo:
- `docker-entrypoint.sh:20-21` executa `prisma db push --skip-generate` na subida do
  container (schema como fonte de verdade) — cobre `mobile_session_families`.
- `prisma/migrations/` segue a convencao db-push: 4 migrations existentes, SEM
  `migration_lock.toml`; a migration anterior ja documenta que o deploy usa db push e
  que o SQL e complementar para um futuro `migrate deploy`.
- Workflows `ci.yml`/`deploy.yml` nao aplicam migrations.

Acao: gerada migration offline com `prisma migrate diff` (schema base do `HEAD` git ->
schema atual, `--script`), sem aplicar nada:
`prisma/migrations/20261209030000_add_mobile_session_families/migration.sql`
(cabecalho db-push + CREATE TABLE/INDEX/FK de `mobile_session_families`, conferido
linha a linha). Quando `migration_lock.toml` for adotado (tarefa GitOps separada),
o historico e reconciliado e esta pasta passa a ser aplicada pelo `migrate deploy`.

## Ajustes baratos incorporados (N1/N2/N3/N5 + higiene)

- N1 `2fa.ts`: reemissao da familia no login-2fa virou fail-soft (reusa a familia
  existente se reciclar; log code-only `mobile_family_reissue_failed`, sem derrubar o
  login web).
- N2 `mobileSessionHelper.ts` (graca single-predecessor): rele a familia e exige o hash
  apresentado igual ao predecessor corrente antes de consumir (nao confia no snapshot).
- N3 `mobileSessionHelper.ts` (emissao): `Session` + familia criadas na mesma transacao
  quando `$transaction` existe; sem transacao, fallback sequencial (compat. com fakes).
- N5 `me.ts`: comentario normativo documentando a semantica de `mobileExpiresAt`
  (expiracao do refresh; `401` explicito quando familia revogada/expirada).
- Higiene: removido `inspectMobileAccessToken` nao usado de
  `AuthenticationTokenService.ts`; logs de revogacao de familia so com codigos
  (`errorCodeOf`), nunca payload de token.

N4 (corrida de rotacao dupla): coberto por teste novo com `updateMany` adiado no fake —
um unico vencedor, perdedor `null`, consumido gravado uma vez. CTs restantes de
register/reemissao-2FA/sync-Bearer ficam como caracterizacao M1 (dono: UnitTestEngine +
ApexDev), sem mudanca de comportamento nesta fatia.
N6 (expurgo de `consumedRefreshHashes`): backlog — dono Backend (ApexDev); hoje a lista
cresce 1 hash/rotacao e o teto de 30 rotacoes/15min limita o ritmo; poda por idade entra
quando houver job de manutencao.

## Testes (resultados reais, env dummy, mocks only)

- Focados: `mobileRefreshFlow` 14 + `mobileBearerContract` 8 + `sessionsApi` 4 = 26/26.
- Suite completa: `npm test` => 66 arquivos, **638 passed** (634 da A1 + 4 novos), 0 falhas.
- `npx tsc --noEmit` => exit 0.

## Backlog diferido (com dono)

- N6 poda de hashes consumidos — ApexDev (backend).
- CTs M1 restantes (register/2FA-reissue/sync-Bearer) — UnitTestEngine + ApexDev.
- SEN-25 epoch, D3 lifecycle SSE, D4 FCM Fase 0, D5/D6 residuais web — conforme plano,
  marcos proprios (sem mudanca nesta fatia).
- Adocao de `migration_lock.toml` + `migrate deploy` — GitOps.

## Arquivos alterados nesta fatia

- `src/infrastructure/auth/mobileSessionHelper.ts` (R1-02 transacional, N2, N3)
- `src/infrastructure/auth/sessionRegistry.ts` (R1-01 revogacao cruzada)
- `src/pages/api/auth/refresh.ts` (R1-01 guarda de sessao viva; log 500)
- `src/pages/api/auth/2fa.ts` (N1 fail-soft)
- `src/pages/api/auth/me.ts` (N5 comentario/semantica)
- `src/domain/services/AuthenticationTokenService.ts` (remocao de API nao usada)
- `src/pages/api/auth/__tests__/mobileRefreshFlow.test.ts` (+4 testes, hooks do fake)
- `prisma/migrations/20261209030000_add_mobile_session_families/migration.sql` (R1-03)
- Este log: `docs/android-native/impl-a1-fixes.md`
