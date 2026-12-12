# Commits locais do M2 — GitOps (fase4i, 2026-12-09)

**Branch:** `feat/android-native`, base desta missão `4eba0ce` (topo do M1).
**Liberação:** `certificacao-m2-certifier.md` §2 (4 fatias: backend,
Android, Etapa-0/CI web, android-ci; condições gerais de escopo/segredo).
Por ordem da missão `fase4i-gitops-m2`, os docs do ciclo foram agrupados em
commit dedicado (padrão do M1) em vez de embutidos nas fatias de código como
listava o §2 da certificação — mesmos arquivos, agrupamento distinto.
Nenhum push, fetch, PR ou merge foi executado. Stage somente por paths
explícitos por fatia, com `git diff --cached --stat` conferido antes de cada
commit; hooks (`.githooks/pre-commit`: `tsc --noEmit` + `vitest run`)
rodaram em todos os commits, fora do sandbox pelas permissões do dono
(mesma limitação `EPERM` em `node_modules/.vite-temp` registrada no M1),
todos exit 0, sem `--no-verify`.

## Commits criados (5, sobre `4eba0ce`)

### 1. `953d455` — feat(api): completar backend SEN-02/04/05/06 e SEN-12 do M2

14 arquivos: `src/pages/api/telemetry/stream.ts`,
`src/application/OrchestratorSyncUseCase.ts`,
`src/infrastructure/http/EcoFlowHttpClient.ts`, `src/pages/api/storm-mode.ts`,
`src/pages/api/test-control.ts`,
`src/infrastructure/security/idempotencyStore.ts`, `prisma/schema.prisma`,
`prisma/migrations/20261209040000_add_idempotency_keys/migration.sql`,
`src/pages/api/telemetry/__tests__/streamRevocation.test.ts`,
`src/infrastructure/http/__tests__/ecoflowChargingSpeed.test.ts`,
`src/infrastructure/services/__tests__/sen02AcFailurePaths.test.ts`,
`src/pages/api/__tests__/controlEndpointsM2.test.ts`,
`src/pages/api/__tests__/telemetryStream.test.ts`,
`src/infrastructure/security/__tests__/SecurityRegressionSuite.test.ts`.

### 2. `c54ef68` — feat(android): implementar controles AC e storm do M2 com correções

13 arquivos: `NetworkModule.kt`, `AppError.kt`, `ControlApi.kt`,
`ControlDtos.kt`, `SessionRepository.kt` (correção D1 do M1 preservada),
`TelemetryRepository.kt`, `ControlViewModel.kt`, `DashboardScreen.kt`,
`DashboardViewModel.kt`, `AppErrorTest.kt`, `SessionRepositoryTest.kt`,
`TestFakes.kt`, `ControlViewModelTest.kt` (caminhos completos sob
`android/app/src/main/java/app/wattflow/android/…` e
`android/app/src/test/java/app/wattflow/android/…`, conforme `--stat`
conferido no stage). Nota de registro: o último bullet do corpo deste
commit ficou com redação imperfeita ("fakes digitalização"); subject e
demais bullets estão corretos e nenhum `--amend` foi usado.

### 3. `987fd4b` — chore(config): adicionar ESLint e Etapa-0 ao CI web

11 arquivos: `eslint.config.mjs`, `package.json`, `package-lock.json`,
`.github/workflows/ci.yml`, `src/infrastructure/database/prismaClient.ts`,
`src/infrastructure/notifications/WebPushService.ts`,
`src/pages/api/battery/health.ts`, `src/hooks/useLiveTelemetry.ts`,
`src/hooks/__tests__/useLiveTelemetry.test.ts`, `src/pages/kiosk.tsx`,
`src/pages/settings.tsx`. (Classificação backend × ESLint dos arquivos
`src/` ambíguos conferida nos logs `impl-m2-backend.md` e
`impl-eslint-playwright-ci-log.md` antes do stage.)

### 4. `fb94354` — build(android): adicionar workflow de CI Android com verify e release

1 arquivo: `.github/workflows/android-ci.yml`.

### 5. `c837815` — docs(android): registrar ciclo M2, certificação e log de commits do M1

14 arquivos `.md` em `docs/android-native/`: `certificacao-m2-certifier.md`,
`etapa0-evidencia-web.md`, `impl-ci-android-log.md`,
`impl-eslint-playwright-ci-log.md`, `impl-gitops-commits-m1.md` (deixado fora
no M1, agora incluído), `impl-m2-backend.md`, `impl-m2-fixes-pixelcraft.md`,
`impl-m2-telas-pixelcraft.md`, `resmoke-m2-storm-result.md`,
`review-eslint-sentinel.md`, `review-m2backend-sentinel.md`,
`review-m2fixes-sentinel.md`, `review-m2telas-sentinel.md`,
`smoke-m2-result.md`.

## O que ficou fora dos commits

- **Evidências brutas de smoke** (todas as pastas `*evidence/` de M1 e M2:
  dumps XML, PNGs, contagens e saúde): excluídas pela dúvida de política e
  pelo padrão já aplicado no M1; só os resultados escritos em `.md` entraram.
- **Untracked alheios pré-existentes:** `.claude`, `.gemini`, `.mcp.json`,
  `codeql_ssrf_fix_summary.md`, `diagnostico_automacao_2026-12-08.md`,
  `fix_summary.md`, `fix_summary_v2.md`, `pr_body.md`, `pr_production_body.md`.
- **Ignorados pelo `.gitignore`:** `.env*`, `local.properties`, builds e
  materiais de distribuição; guarda por nome conferida antes dos stages.
- **Este arquivo** (`impl-gitops-commits-m2.md`): escrito após as hashes,
  não rastreado nesta missão — candidato ao commit docs do próximo ciclo.
- `feat/android-native` segue local e sem upstream, 5 commits à frente de
  `4eba0ce` (9 no total sobre `origin/main`, até `c837815`); nenhuma tarefa de
  push/PR/merge foi executada.
