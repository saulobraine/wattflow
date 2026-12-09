# Log de implementação — Job CI com Postgres real para a prova gated (R-M2-1)

- **Papel:** PipelineForge · **Branch:** `feat/android-native` · **Natureza:** somente `.github/workflows/ci.yml` (job novo) + este log. **Sem commit/push, sem tocar código de app.**
- **Problema (F2 da review do Sentinel):** `realPgM2Proof.it.test.ts` é gated por `describe.skipIf(!WF_REAL_PG_URL)` (`src/pages/api/__tests__/realPgM2Proof.it.test.ts:139`) e o `ci.yml` não tinha service Postgres nem a env — a prova de concorrência real (claim atômico, SEN-12, SEN-01, idempotência pós-restart) rodava uma vez na mão e a regressão ficava escondida atrás de 4 `skipped`.

## 1. O que foi implementado — job separado `real-pg` no `ci.yml`

Diff limpo contra o HEAD atual (os workflows das fases 3j/4c já foram commitados pelo GitOps — `987fd4b`, `fb94354`): **+58 linhas, 0 remoções**, anexadas após o job `e2e` (`.github/workflows/ci.yml:146`).

| Aspecto | Implementação |
| --- | --- |
| Job | `real-pg` — `Real PG proof (R-M2-1)`, `timeout-minutes: 15`, roda em todo push/PR do workflow (mesmos gatilhos dos demais jobs) |
| Service | `postgres:16-alpine` efêmero, `POSTGRES_DB: wattflow_realpg_test`, healthcheck `pg_isready` (5s/3s/10 retries), porta `5432:5432` do runner |
| Env | `DATABASE_URL` = `DIRECT_URL` = `WF_REAL_PG_URL` = `postgresql://user:pass@localhost:5432/wattflow_realpg_test` — credenciais **dummy de CI**, nunca de produção; `ENCRYPTION_KEY`/`AUTH_SECRET`/`CRON_SECRET_TOKEN` dummy no padrão do job `test`; `DISABLE_LOCAL_CRON=true`, `NODE_ENV=test` |
| Gate (padrão prep-smoke/etapa0) | Antes de qualquer push, confere que `DATABASE_URL` **e** `WF_REAL_PG_URL` apontam para `localhost:5432/wattflow_realpg_test`; imprime só `postgresql: 127.0.0.1 5432 /wattflow_realpg_test`; fora disso, `::error::` + exit 1 (sem isso a prova viraria `skipped` silencioso outra vez) |
| Schema | `npx prisma db push` **somente** nesse banco (após o gate), como no smoke isolado |
| Prova | `npx vitest run src/pages/api/__tests__/realPgM2Proof.it.test.ts` — os 4 casos R-M2-1/SEN-12/SEN-01/idempotência |

**Por que job separado e só com o arquivo gated (justificativa):**

1. **Isolamento de infra:** o job `test` principal (tsc/lint/unit mocked/coverage/build) continua determinístico e rápido; uma falha de service Postgres ou um stall de runner não encadeia falsos vermelhos nesses gates — e o `real-pg` tem nome próprio para ser exigido (ou não) no branch protection com intenção.
2. **Sensibilidade de relógio:** o caso SEN-12 mede queda do stream aberto em ≤17s contra heartbeat de 15s — a review do Sentinel registra que um stall >2s no CI o tornaria flaky. Isolado, um rerun desse job é barato e o sinal (só a prova real) fica legível.
3. **Escopo exato do F2:** o arquivo no escopo do `vitest run` desse job. A suíte completa segue rodada pelo job `test` (com os 4 gated `skipped` lá, por desenho); somados, os dois jobs cobrem os 689 testes sem duplicar os 680 mockados.
4. **Evidência local de que suíte completa neste job seria o escopo errado agora:** a árvore atual tem 5 falhas pré-existentes de M3 em WIP (ver §2, iguais com e sem env) — rodar a suíte inteira no `real-pg` encadearia falhas alheias na prova de Postgres. Quando a árvore voltar a verde, estender o job é um step a mais, não um redesign.

## 2. Simulação local executada (Docker descartável, cópia sem `.env`)

Ambiente: cópia do repo em `%TEMP%\wattflow-fase5c-test` **sem `.env`** (robocopy excluindo `.env`/`node_modules`/artefatos; conferido `copia .env existe? False`), `npm ci` limpo + `prisma generate`. Postgres descartável: container `wattflow-fase5c-pg` (`postgres:16-alpine`, volume `wattflow_fase5c_pgdata`, `127.0.0.1:55441`, senha aleatória de sessão nunca impressa — o gate imprimiu apenas `postgresql://***@127.0.0.1:55441/wattflow_fase5c_test`). Teardown conferido: container, volume e cópia removidos.

| Execução | Comando | Resultado real |
| --- | --- | --- |
| **Antes** — gated sem env | `npx vitest run src/pages/api/__tests__/realPgM2Proof.it.test.ts` (sem `WF_REAL_PG_URL`) | **4 skipped** (1 arquivo skipped), exit 0, 642ms |
| Schema | `npx prisma db push --skip-generate` (só no container, após o gate) | exit 0 |
| **Depois** — gated com env | `WF_REAL_PG_URL` = URL do container efêmero, mesmo comando | **4 passed (0 skipped)**, 17.32s — SEN-12 levou 15.237s (1º heartbeat) |
| Suíte completa sem env gated | `npx vitest run` (680 passed) | 680 passed · **5 failed** · **4 skipped** (689) |
| Suíte completa com env gated | `npx vitest run` com `WF_REAL_PG_URL` | 684 passed · **5 failed** · **0 skipped** (689) |

Os 5 failures são **idênticos com e sem env** e alheios a esta missão: `settingsConflict.test.ts` (1) e `automationsAtomicity.test.ts` (4), arquivos M3 em andamento na cópia snapshotada — pré-existentes, não causados pelo Postgres real (a prova gated passa 4/4 nas duas configs em que roda). O delta com/sem env é exatamente a prova: 4 skipped → 4 passed, nada mais muda.

## 3. Validação de sintaxe

```text
ci.yml: OK jobs=['test', 'e2e', 'real-pg']        (service postgres + WF_REAL_PG_URL conferidos no parse)
android-ci.yml: OK jobs=['verify', 'release']
deploy.yml: OK jobs=['deploy']
```

Parse real via PyYAML (`yaml.safe_load`) sobre os três workflows; o `ci.yml` foi normalizado para LF após a edição (diff final: +58/−0).

## 4. Limites declarados

- O job **não foi executado no GitHub** (sem push nesta missão): a prova executada é a simulação local idêntica em comandos (§2). A primeira execução real é o PR do GitOps com este `ci.yml`.
- O caso SEN-12 tem margem de ~2s sobre o heartbeat de 15s: se só ele falhar por timing em runner carregado, rerun do job é o diagnóstico correto; falha repetida >17s é regressão real de revalidação.
- `prisma db push` reflete o `schema.prisma` atual no banco efêmero (mesmo padrão do prep-smoke), não o histórico de migrations — suficiente para a prova, que cria e limpa seus próprios dados (`afterAll` apaga o usuário de teste).
- Nenhum job existente foi alterado além do acréscimo: `test` (tsc/lint/unit/coverage/build) e `e2e` (Playwright) intactos.
