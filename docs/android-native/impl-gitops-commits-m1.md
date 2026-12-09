# Commits locais do M1 — GitOps (fase3j, 2026-12-09)

**Branch:** `feat/android-native` (base `0ed4df3` = `origin/main`, sem upstream).
**Liberação:** `certificacao-m1-certifier.md` §2 — "Sim — commit local na
`feat/android-native`, sem push, sem PR e sem release", com as 4 condições
lá listadas (árvore das reviews, materiais de segredo fora, tabela F7
39→41 corrigida neste commit — feita em `impl-m1-fixes-pixelcraft.md` — e
mensagem convencional mirando Bearer dual + telas M1). Nenhum push, fetch,
PR ou merge foi executado nesta missão. Stage somente por paths explícitos
por fatia; nunca `git add -A`.

**Hooks (`.githooks/pre-commit`, sem `--no-verify` em nenhum commit):**
a 1ª tentativa do commit de docs no sandbox falhou no gate de testes por
permissão do ambiente isolado — saída exata (trecho decisivo):
`EPERM: operation not permitted, open 'G:\projetos\wattflow\node_modules\.vite-temp\vitest.config.mts.timestamp-….mjs'`
seguida de `[pre-commit] Testes falharam. Commit bloqueado.` O mesmo commit
foi repetido fora do sandbox (permissões do dono) com o hook rodando por
inteiro (`tsc --noEmit` + `vitest run`) e passou; as fatias seguintes também
rodaram o hook completo fora do sandbox, todas exit 0.

## Commits criados (4)

### 1. `d1725bb` — docs(android): registrar auditorias, planos, revisões e logs do M1

34 arquivos, todos `docs/android-native/*.md` de primeiro nível:

```text
docs/android-native/auditoria-e2e-guardian.md
docs/android-native/auditoria-frontend-pixelcraft.md
docs/android-native/auditoria-sentinel.md
docs/android-native/auditoria-testes-unitarios.md
docs/android-native/avaliacao-devops-stacks.md
docs/android-native/certificacao-m1-certifier.md
docs/android-native/impl-a1-backend-contrato.md
docs/android-native/impl-a1-fixes.md
docs/android-native/impl-a2-scaffold.md
docs/android-native/impl-d1-logout-fix.md
docs/android-native/impl-m1-fixes-pixelcraft.md
docs/android-native/impl-m1-telas-pixelcraft.md
docs/android-native/impl-proxy-bearer-log.md
docs/android-native/inventario-funcional-e-stacks.md
docs/android-native/inventario-produto-ux.md
docs/android-native/m0-toolchain-log.md
docs/android-native/plano-app-nativo.md
docs/android-native/plano-build-ci-nativo.md
docs/android-native/plano-gitops.md
docs/android-native/plano-qa-certifier.md
docs/android-native/prep-smoke-m1.md
docs/android-native/relatorio-consolidado-auditoria.md
docs/android-native/resmoke-s16-result.md
docs/android-native/review-a1-fixes-sentinel.md
docs/android-native/review-a1-sentinel.md
docs/android-native/review-d1-sentinel.md
docs/android-native/review-m1-fixes-sentinel.md
docs/android-native/review-m1-sentinel.md
docs/android-native/revisao-plano-certifier.md
docs/android-native/revisao-plano-pulse.md
docs/android-native/revisao-plano-sentinel.md
docs/android-native/smoke-m1-result.md
docs/android-native/verificacao-testes-a1.md
docs/android-native/verificacao-testes-a1fixes.md
```

Inclui a correção F7 (39→41 testes JVM em `impl-m1-fixes-pixelcraft.md`).
Evidências brutas de smoke **excluídas por dúvida** (ver "O que ficou fora").

### 2. `e00ae68` — feat(auth): implementar contrato Bearer mobile com correções R1 e D1

21 arquivos (`src/` + `prisma/`):

```text
prisma/migrations/20261209030000_add_mobile_session_families/migration.sql
prisma/schema.prisma
src/domain/services/AuthenticationTokenService.ts
src/infrastructure/auth/__tests__/mobileBearerContract.test.ts
src/infrastructure/auth/mobileSessionHelper.ts
src/infrastructure/auth/sessionHelper.ts
src/infrastructure/auth/sessionRegistry.ts
src/pages/api/auth/2fa.ts
src/pages/api/auth/__tests__/mobileRefreshFlow.test.ts
src/pages/api/auth/__tests__/twoFactorFlow.test.ts
src/pages/api/auth/login-2fa.ts
src/pages/api/auth/login.ts
src/pages/api/auth/logout-device.ts
src/pages/api/auth/logout.ts
src/pages/api/auth/me.ts
src/pages/api/auth/refresh.ts
src/pages/api/auth/register.ts
src/pages/api/auth/sessions/[id].ts
src/pages/api/auth/sessions/index.ts
src/pages/api/dashboard-status.ts
src/pages/api/sync.ts
```

### 3. `8ed257e` — feat(android): implementar scaffold Compose e telas M1 somente-leitura

46 arquivos (`android/`, incluindo deleções da TWA `app/build.gradle`,
`settings.gradle` e `WattFlowActivity.java`):

```text
android/.gitignore
android/app/build.gradle
android/app/build.gradle.kts
android/app/proguard-rules.pro
android/app/src/dev/res/xml/network_security_config.xml
android/app/src/main/AndroidManifest.xml
android/app/src/main/java/app/wattflow/android/WattFlowActivity.java
android/app/src/main/java/app/wattflow/android/app/MainActivity.kt
android/app/src/main/java/app/wattflow/android/app/WattFlowApplication.kt
android/app/src/main/java/app/wattflow/android/app/WattFlowNavHost.kt
android/app/src/main/java/app/wattflow/android/core/di/NetworkModule.kt
android/app/src/main/java/app/wattflow/android/core/network/AppError.kt
android/app/src/main/java/app/wattflow/android/core/network/AuthHeaderInterceptor.kt
android/app/src/main/java/app/wattflow/android/core/network/TelemetrySseClient.kt
android/app/src/main/java/app/wattflow/android/core/network/TokenAuthenticator.kt
android/app/src/main/java/app/wattflow/android/core/security/TokenStore.kt
android/app/src/main/java/app/wattflow/android/core/time/WattFlowClock.kt
android/app/src/main/java/app/wattflow/android/data/remote/api/AuthApi.kt
android/app/src/main/java/app/wattflow/android/data/remote/api/TelemetryApi.kt
android/app/src/main/java/app/wattflow/android/data/remote/dto/AuthDtos.kt
android/app/src/main/java/app/wattflow/android/data/remote/dto/TelemetryDtos.kt
android/app/src/main/java/app/wattflow/android/data/repository/SessionRepository.kt
android/app/src/main/java/app/wattflow/android/data/repository/TelemetryRepository.kt
android/app/src/main/java/app/wattflow/android/ui/components/ConnectionStatusIndicator.kt
android/app/src/main/java/app/wattflow/android/ui/dashboard/DashboardScreen.kt
android/app/src/main/java/app/wattflow/android/ui/dashboard/DashboardViewModel.kt
android/app/src/main/java/app/wattflow/android/ui/login/LoginScreen.kt
android/app/src/main/java/app/wattflow/android/ui/login/LoginViewModel.kt
android/app/src/main/java/app/wattflow/android/ui/splash/SplashScreen.kt
android/app/src/main/java/app/wattflow/android/ui/splash/SplashViewModel.kt
android/app/src/main/java/app/wattflow/android/ui/theme/Theme.kt
android/app/src/main/res/values/themes.xml
android/app/src/main/res/xml/network_security_config.xml
android/app/src/test/java/app/wattflow/android/core/network/AppErrorTest.kt
android/app/src/test/java/app/wattflow/android/core/network/IdempotencyKeyInterceptorTest.kt
android/app/src/test/java/app/wattflow/android/core/network/TokenAuthenticatorTest.kt
android/app/src/test/java/app/wattflow/android/core/network/TokenAuthenticatorTransientTest.kt
android/app/src/test/java/app/wattflow/android/data/repository/SessionRepositoryTest.kt
android/app/src/test/java/app/wattflow/android/data/repository/TelemetryRepositoryTest.kt
android/app/src/test/java/app/wattflow/android/support/TestFakes.kt
android/app/src/test/java/app/wattflow/android/ui/login/LoginViewModelTest.kt
android/build.gradle.kts
android/gradle.properties
android/gradle/libs.versions.toml
android/settings.gradle.kts
```

### 4. `4eba0ce` — test(e2e): promover fixture proxy para o contrato Bearer mobile

```text
e2e/fixtures/android-proxy.mjs
```

## O que ficou fora dos commits

- **Evidências brutas de smoke** (`docs/android-native/smoke-m1-evidence/` e
  `docs/android-native/resmoke-s16-evidence/`: dumps XML, PNGs, `counts.txt`,
  `health.json`, cópia `android-proxy-bearer.mjs.txt`): excluídas por dúvida
  de política, conforme a missão. Conferência feita só por contagem, sem
  imprimir conteúdo: 28 arquivos de texto de evidência com **0** matches de
  token Bearer [REDACTED]; os PNGs binários não são auditáveis por essa varredura.
  Os resultados escritos (`smoke-m1-result.md`, `resmoke-s16-result.md`)
  entraram no commit 1.
- **Untracked alheios pré-existentes (baseline M0):** `.claude`, `.gemini`,
  `.mcp.json`, `codeql_ssrf_fix_summary.md`, `diagnostico_automacao_2026-12-08.md`,
  `fix_summary.md`, `fix_summary_v2.md`, `pr_body.md`, `pr_production_body.md`.
- **Ignorados pelo `.gitignore`** (nunca adicionados): `local.properties`,
  builds (`**/build/`, `.gradle/`), `.env*`, keystores/`key.properties`/
  `google-services.json`; guarda por nome foi conferida antes de cada stage.
- **Este arquivo** (`impl-gitops-commits-m1.md`): escrito depois dos hashes,
  portanto não rastreado nesta missão — entra em commit futuro autorizado.
- Nenhum push, PR ou merge: `feat/android-native` segue local, à frente de
  `origin/main` exatamente nos 4 commits acima.
