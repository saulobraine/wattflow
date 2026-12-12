# Commits locais do M3 — GitOps (fase6a, 2026-12-09)

**Branch:** `feat/android-native`, base desta missão `c837815` (topo do M2).
**Liberação:** `certificacao-m3-certifier.md` §2 (5 fatias locais, sem
push/PR/release). Agrupamentos desta missão: JaCoCo em `build.gradle.kts`/
`libs.versions.toml` entrou na fatia Android (ordem da missão) e o teste
`EcoFlowTestUseCase` em fatia própria `test(ecoflow)`; docs do ciclo em
commit dedicado (padrão M1/M2). Nenhum push, fetch, PR ou merge executado.
Stage somente por paths explícitos, com `git diff --cached --stat`
conferido antes de cada commit; hooks (`.githooks/pre-commit`:
`tsc --noEmit` + `vitest run`) rodaram em todos os commits, fora do sandbox
pelas permissões do dono (mesma limitação `EPERM` registrada nos ciclos
anteriores), todos exit 0, sem `--no-verify`.

## Commits criados (5, sobre `c837815`)

### 1. `8bed4d7` — feat(api): implementar settings versionado e automations atômica do M3

6 arquivos: `src/infrastructure/security/apiSchemas.ts`,
`src/pages/api/automations.ts`, `src/pages/api/settings.ts`,
`src/pages/api/__tests__/automationsAtomicity.test.ts`,
`src/pages/api/__tests__/realPgM2Proof.it.test.ts`,
`src/pages/api/__tests__/settingsConflict.test.ts`.
Nenhuma migration nova na árvore do M3 (`prisma/` sem diff nesta missão).

### 2. `f28259c` — feat(android): implementar telas de automações do M3 com correções e JaCoCo

12 arquivos: `android/app/build.gradle.kts`,
`android/gradle/libs.versions.toml` (JaCoCo),
`…/app/WattFlowNavHost.kt`, `…/core/di/NetworkModule.kt`,
`…/core/network/AppError.kt`,
`…/data/remote/api/AutomationsApi.kt`,
`…/data/remote/dto/AutomationsDtos.kt`,
`…/ui/automations/AutomationsScreen.kt`,
`…/ui/automations/AutomationsViewModel.kt`,
`…/ui/dashboard/DashboardScreen.kt`,
`…/support/TestFakes.kt`,
`…/ui/automations/AutomationsViewModelTest.kt`
(caminhos completos sob `android/app/src/…`, conforme `--stat` do stage).

### 3. `e2eabff` — test(ecoflow): cobrir EcoFlowTestUseCase com cobertura focada total

1 arquivo: `src/application/__tests__/EcoFlowTestUseCase.test.ts`.

### 4. `7acb6bd` — chore(config): adicionar job real-pg ao CI web

1 arquivo: `.github/workflows/ci.yml` (+58, job `real-pg`).

### 5. `55beab5` — docs(android): registrar ciclo M3 e certificação

15 arquivos `.md` em `docs/android-native/`: `certificacao-m3-certifier.md`,
`impl-ci-realpg-log.md`, `impl-cobertura-m3.md`,
`impl-gitops-commits-m2.md` (deixado fora no M2, agora incluído),
`impl-m3-backend-fix.md`, `impl-m3-backend.md`,
`impl-m3-fixes-pixelcraft.md`, `impl-m3-telas-pixelcraft.md`,
`impl-m3d-fix.md`, `resmoke-m3-semconfig-result.md`,
`review-m3backend-sentinel.md`, `review-m3db1-sentinel.md`,
`review-m3deltas-sentinel.md`, `review-m3telas-sentinel.md`,
`smoke-m3-result.md`.

## O que ficou fora dos commits

- **Fixture do proxy (`e2e/fixtures/android-proxy.mjs`):** conferido no
  início e no fim da missão — **sem modificação nesta árvore** durante todo
  o trabalho; nada a incluir nem a deixar pendente aqui (promoção paralela
  do E2EGuardian segue para o ciclo próprio quando entrar na árvore).
- **Evidências brutas de smoke** (pastas `*evidence/` de M1, M2 e M3,
  incluindo `smoke-m3-evidence/` e `resmoke-m3-semconfig-evidence/`):
  excluídas pela ordem da missão (sem PNG/XML brutos), divergindo do item 5
  da certificação que as citava; só os resultados escritos em `.md` entraram.
- **Untracked alheios pré-existentes:** `.claude`, `.gemini`, `.mcp.json`,
  `codeql_ssrf_fix_summary.md`, `diagnostico_automacao_2026-12-08.md`,
  `fix_summary.md`, `fix_summary_v2.md`, `pr_body.md`, `pr_production_body.md`.
- **Ignorados pelo `.gitignore`:** `.env*`, `local.properties`, builds,
  relatórios `build/`/`coverage/`; guarda por nome conferida nos stages.
- **Este arquivo** (`impl-gitops-commits-m3.md`): escrito após as hashes,
  não rastreado nesta missão — candidato ao commit docs do próximo ciclo.
- `feat/android-native` segue local e sem upstream, 5 commits à frente de
  `c837815` (14 no total sobre `origin/main`, até `55beab5`); nenhuma tarefa
  de push/PR/merge foi executada.
