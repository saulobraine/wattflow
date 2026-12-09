# Impl A2 — Scaffold Compose (fundação compilável)

> Fatia **somente fundação** em `android/`: Gradle moderno, camadas do plano §3.2 (parcial, ver desvios), rede/DI/token store/SSE como serviços, APIs tipadas do contrato A1 e shell placeholder. **Nenhuma tela funcional de negócio**, nenhum código Android de domínio, nenhum commit.
> Segurança: nota de credenciais de produção e `.env` real não lidos; nenhum serviço de produção/EcoFlow chamado; nenhuma credencial real no código (apenas origens fictícias em propriedades de build quando aplicável).

## 0. Branch e toolchain confirmados (saída real)

```text
git -C G:\projetos\wattflow branch --show-current
feat/android-native
```

Toolchain consumida do M0 (`m0-toolchain-log.md` lido na íntegra): JDK Temurin 17.0.21.1 em `%LOCALAPPDATA%\Programs\Temurin\jdk-17`, SDK em `%LOCALAPPDATA%\Android\Sdk` com `platforms;android-36` + `build-tools;36.0.0`, Gradle Wrapper **8.11.1 mantido** (arquivos atuais preservados). `java -version` na sessão de build: `openjdk version "17.0.21.1"`.

## 1. Estrutura criada

Módulo único `:app` evoluído do TWA atual (plano §1.3/§3.2), mesmo `namespace`/`applicationId` `app.wattflow.android`, `rootProject.name='WattFlow'`, ícone `@drawable/wattflow_icon` e `allowBackup="false"` preservados. Removidos: dependência `com.google.androidbrowserhelper`, `WattFlowActivity.java`, meta-datas TWA (`asset_statements`/`DEFAULT_URL`), tema translucent e os builds Groovy (`settings.gradle`, `app/build.gradle`) convertidos para Kotlin DSL.

```text
android/
  settings.gradle.kts            (novo; FAIL_ON_PROJECT_REPOS mantido)
  build.gradle.kts               (raiz: só plugins `apply false`)
  gradle/libs.versions.toml      (catálogo único de versões)
  gradle.properties              (+kotlin.code.style, nonTransitiveRClass)
  .gitignore                     (+*.jks/*.keystore/key.properties/google-services.json)
  app/
    build.gradle.kts             (flavors/origens/R8/assinatura condicional)
    proguard-rules.pro           (keeps mínimos Retrofit/serialization)
    src/main/AndroidManifest.xml (MainActivity LAUNCHER; INTERNET; networkSecurityConfig)
    src/main/res/values/themes.xml
    src/main/res/xml/network_security_config.xml        (base: cleartext negado)
    src/dev/res/xml/network_security_config.xml         (dev: cleartext só 127.0.0.1)
    src/main/java/app/wattflow/android/
      app/      WattFlowApplication (@HiltAndroidApp), MainActivity (ComponentActivity),
                WattFlowNavHost (Login→Dashboard placeholders)
      core/di/  NetworkModule (Hilt: TokenStore, OkHttp authenticado/limpo p/ refresh, Retrofit, SSE)
      core/security/TokenStore.kt
                (interface + KeystoreTokenStore AES-GCM; access só em memória)
      core/network/AuthHeaderInterceptor.kt (Bearer + Idempotency-Key em POST)
      core/network/TokenAuthenticator.kt    (refresh single-flight, replay 1×)
      core/network/AppError.kt              (§3.8: 401/429/409/Offline/Server…)
      core/network/TelemetrySseClient.kt    (interface + OkHttp SSE com Bearer)
      data/remote/dto/AuthDtos.kt           (DTOs fiéis ao contrato A1)
      data/remote/api/AuthApi.kt            (login, login-2fa, refresh, logout-device, me, dashboard-status)
      ui/theme/Theme.kt                     (Material 3; tokens iniciais do plano §8.2)
      ui/login/LoginScreen.kt + LoginViewModel.kt          (placeholder com StateFlow)
      ui/dashboard/DashboardScreen.kt + DashboardViewModel.kt (placeholder com StateFlow)
    src/test/java/app/wattflow/android/core/network/
      TokenAuthenticatorTest.kt (5) · IdempotencyKeyInterceptorTest.kt (3, MockWebServer)
```

## 2. Versões fixadas (catálogo)

| Peça | Versão |
|---|---|
| Gradle Wrapper | 8.11.1 (mantido, com SHA atual) |
| AGP | 8.9.2 |
| Kotlin + Compose Compiler + Serialization plugins | 2.0.21 |
| KSP | 2.0.21-1.0.28 |
| Hilt (+ compiler via KSP) | 2.51.1 |
| Compose BOM | 2024.10.01 |
| Core-ktx / Activity-Compose / Lifecycle | 1.13.1 / 1.9.3 / 2.8.6 |
| Navigation-Compose / Hilt-Navigation-Compose | 2.8.5 / 1.2.0 |
| Retrofit (+ converter kotlinx-serialization) | 2.11.0 |
| OkHttp + okhttp-sse + MockWebServer | 4.12.0 |
| kotlinx-serialization-json / coroutines | 1.7.3 / 1.9.0 |
| JUnit4 / AndroidX TestExt / Espresso | 4.13.2 / 1.2.1 / 3.6.1 |
| compileSdk / targetSdk / minSdk / buildToolsVersion | **36 / 36 / 26 / 36.0.0** |

Nota de reconciliação: a tabela de SDKs do `plano-build-ci-nativo.md` §2.2 (target 35, min 23, build-tools 35.0.0) está **superseded** pela missão A2 e pelo plano §1.4 emendado (36/26/36.0.0, alinhamento A4) — o M0 instalou Platform 36 + build-tools 36.0.0, e é esse par que o build usa.

### Flavors e `BASE_URL` (fail-fast preservado)

Dimensão `env` × `debug`/`release`; sufixo `.debug` só no buildType debug (como hoje). O validador `httpsOrigin` do build TWA foi portado para Kotlin DSL e o `BuildConfig.BASE_URL` é injetado por variante via `androidComponents.onVariants` com **provider preguiçoso**:

| Variante | `BASE_URL` |
|---|---|
| `dev*` (qualquer buildType) | `http://127.0.0.1:3000/` (override HTTPS opcional `-PwattflowDebugOrigin` validado) |
| `stagingDebug`/`prodDebug` | idem loopback/override debug |
| `stagingRelease` | `-PwattflowStagingOrigin` (HTTPS validada) — **sem a propriedade, a geração do BuildConfig falha** |
| `prodRelease` | `-PwattflowCanonicalOrigin` (HTTPS validada) — **sem a propriedade, a geração do BuildConfig falha** |

Cleartext só no flavor `dev` e só para `127.0.0.1` (`src/dev/res/xml/network_security_config.xml`); base nega cleartext. Assinatura `release` é montada **somente** se `signing.storeFile` existir (senhas/alias só via propriedades `-Psigning.*` da CI, nunca literais) — sem propriedades, release sai sem assinatura como hoje. `versionCode` vem de `-PversionCode` (CI) ou `1` local documentado. R8/shrink ligados no `release` com keeps mínimos em `proguard-rules.pro` (ainda não exercitados nesta fatia — ver desvios).

## 3. Contrato consumido (tipos da fatia A1)

`AuthApi` + DTOs são fiéis a `impl-a1-backend-contrato.md` §2, **sem campos inventados**:

- `POST api/auth/login` → `LoginResponse` (`mobileSession` aditivo nullable; `rememberMeEffective` quando presente).
- `POST api/auth/login-2fa` → mesmo `LoginResponse`; `LoginTwoFactorRequest.rememberMe` documenta repetir a escolha da etapa 1.
- `POST api/auth/refresh` → `Response<RefreshResponse>` (consumido pelo authenticator; `error` = `invalid_refresh_token`/`refresh_token_reused`).
- `POST api/auth/logout-device` → `LogoutDeviceResponse` (`scope="current_session"`; 501 legado via exceção/`error` tratado no marco de sessão).
- `GET api/auth/me` → `MeResponse`; Bearer inválido volta HTTP 401 no servidor ⇒ `HttpException` no Retrofit (mapear com `toAppError()`), sem credencial volta 200 `isAuthenticated=false`.
- `GET api/dashboard-status` → `JsonObject` pass-through fiel (DTO completo de telemetria é do M1 — ver desvios).

Regras do cliente (plano §2.5/§3.5) já embutidas na fundação: refresh **só** cifrado via Keystore (`KeystoreTokenStore`, alias `wattflow_refresh_v1`, AES-GCM-256, arquivo interno `refresh.enc` com escrita via temp+rename); access **só em memória**; ordem anti-kill (persistir sucessor antes de descartar antecessor) implementada no authenticator (`saveRefreshToken` após `/refresh` antes do replay); single-flight com `synchronized` + comparação do token da requisição (rajada ⇒ **um** refresh, provado em teste); interceptor de idempotência injeta `Idempotency-Key` UUID em POSTs sem chave (a chave por *intenção* da outbox é do marco de escrita, §4); erros tipados em `AppError` (401/429 com `Retry-After` em segundos ou data HTTP/409/Offline/5xx).

## 4. Comandos rodados e resultados reais

Ambiente de sessão (a cada comando): `JAVA_HOME=%LOCALAPPDATA%\Programs\Temurin\jdk-17`, `ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk`, `PATH` com `jdk-17\bin` + `platform-tools` à frente.

| # | Comando | Resultado real |
|---|---|---|
| 1 | `git -C G:\projetos\wattflow branch --show-current` (escalado) | `feat/android-native` |
| 2 | `.\gradlew.bat :app:assembleDebug :app:testDevDebugUnitTest` (1ª tentativa) | **FAIL** na configuração: o resolver de origem de release era ansioso (`.get()` em `onVariants`) e quebrava até o `assembleDebug` sem `-PwattflowStagingOrigin` |
| 3 | Correção: `BASE_URL` via **provider preguiçoso** do `MapProperty` por variante | — |
| 4 | Mesmo comando (2ª tentativa) | **FAIL** de compilação do script: overload de `BuildConfigField` sem `Provider` no AGP 8.9 (ajustado para `put(key, providerOfBuildConfigField)`) |
| 5 | Mesmo comando (3ª tentativa) | **FAIL** de compilação Kotlin nas 3 variantes debug: assinatura `onEvent` do `okhttp-sse` (`type: String?`) e constante `KeyProperties.BLOCK_MODE_GCM` |
| 6 | Mesmo comando (final) | **BUILD SUCCESSFUL in 1m 35s** — `assembleDebug`: **sim** · `testDevDebugUnitTest`: **sim** |
| 7 | `.\gradlew.bat :app:lintDevDebug` | **BUILD SUCCESSFUL in 1m 19s** (exit 0). Relatório: `app/build/reports/lint-results-devDebug.html`; XML: **33 issues, todas `Warning` (0 errors)**. Aviso observado: daemon sem `org.gradle.jvmargs` (512 MiB) roda e expira por metaspace — backlog de ambiente (§5) |
| — | `assembleRelease`/`bundleRelease`/instrumentado/emulador | **Não executados nesta fatia** (sem keystore/origens reais; fora do escopo A2) |

APKs gerados (`:app:assembleDebug`, todos debug assinados com chave debug local):

| APK | Tamanho |
|---|---|
| `android/app/build/outputs/apk/dev/debug/app-dev-debug.apk` | 10.862.579 bytes (~10,4 MiB) |
| `android/app/build/outputs/apk/staging/debug/app-staging-debug.apk` | 10.862.491 bytes |
| `android/app/build/outputs/apk/prod/debug/app-prod-debug.apk` | 10.862.487 bytes |

Testes JVM (relatórios em `app/build/test-results/testDevDebugUnitTest/`): `TokenAuthenticatorTest` **5 tests, 0 failures** (refresh+replay, token já trocado, refresh recusado limpa store, sem refresh, rajada concorrente = 1 refresh) · `IdempotencyKeyInterceptorTest` **3 tests, 0 failures** (MockWebServer: POST ganha chave, chave explícita preservada, GET sem chave). **Total: 8 tests, 0 failures/errors/skipped.** Observações não-bloqueantes do log: nota de API depreciada no componente Hilt gerado e warning de `ResponseBody.create` depreciado no teste (cosmético).

Scripts de espaçamento: o `java` fora do PATH quebrado foi resolvido prefixando `jdk-17\bin` na sessão (procedimento do M0 §3); o daemon do Gradle usa `JAVA_HOME` mesmo assim.

## 5. Desvios do plano / fora da fundação (explícitos)

- **D-A — Tag `pre-native-scaffold` não criada.** O procedimento G8 (plano §8.1/A13) pede a tag do último TWA executável **antes** de remover; esta fatia é *sem commits/refs* (GitOps comita após revisão), então a remoção existe só na árvore de trabalho. Antes de commitar, o GitOps deve marcar o baseline TWA (HEAD atual, ainda com Groovy/TWA) — nada foi perdido: o TWA continua no `HEAD`.
- **D-B — Sem `domain/`, repositórios, Room/DataStore/Vico.** A fundação entrega `app/`, `core/`, `data/remote` e `ui/` placeholders. `domain/` (reducers/validadores), `AuthRepository`/`TelemetryRepository`, Room (cache/outbox) e DataStore (preferências) entram no M1 conforme §3.2/§3.5; Vico entra com os gráficos do M1/M4.
- **D-C — SSE sem reconnect/backoff/epoch.** `TelemetrySseClient` abre **uma** conexão com Bearer e repassa eventos/cancela; backoff+jitter desacoplado de lifecycle, close+reopen antes de `accessExpiresAt` e fallback polling pertencem ao `TelemetryRepository` do M1 (§3.5). Nada de segunda conexão por widget.
- **D-D — `dashboard-status` como `JsonObject`.** Pass-through fiel sem DTO inventado; o modelo de telemetria tipado (§6) nasce no M1 ao ligar o Painel real.
- **D-E — Rotas string, não type-safe.** O `NavHost` usa constantes `"login"`/`"dashboard"`; as rotas type-safe do §3.7 entram quando as telas ganham argumentos (SavedStateHandle de IDs/parâmetros).
- **D-F — Release não exercitado.** `assembleStagingRelease`/`bundleProdRelease` não rodaram (exigem origens via `-P` e, para assinar, keystore fora do repo); R8/shrink e os keeps mínimos estão configurados mas **não provados** num build release — o job `unit` de CI do plano de build-CI (§3.2, com origens `*.example`) é quem deve provar. `versionCode` local continua `1` sem `-PversionCode` (monotônico é do job de release).
- **D-G — `org.gradle.jvmargs` não fixado no repo.** O daemon estourou metaspace com o default de 512 MiB (build concluiu e reiniciará na próxima). Fixar heap/metaspace é backlog de ambiente/CI (`~/.gradle/gradle.properties` ou workflow), não desta fatia.
- **D-H — `KeystoreTokenStore` sem teste automatizado nesta fatia.** A implementação usa Keystore real do aparelho; a JVM não a exercita (o contrato foi provado via `FakeTokenStore` nos testes do authenticator). O teste instrumentado do store (emulador/device) entra com o login do M1.
- **D-I — Idempotência por chamada, não por intenção.** O interceptor gera UUID por POST; a chave **persistida por intenção** (sobrevivendo a retry/kill, §4) pertence à outbox do marco de escrita física (M2+).

## Fechamento

Fundação compilável entregue e provada na máquina do M0: **BUILD SUCCESSFUL** em `assembleDebug` (3 APKs debug ~10,4 MiB) + `testDevDebugUnitTest` (**8/8 JVM verdes**) + `lintDevDebug` (**exit 0, 0 errors / 33 warnings**), sem telas de negócio, sem commits e sem tocar produção. Próximos passos naturais (fora desta fatia): revisão do Sentinel sobre este diff, tag `pre-native-scaffold` + commit pelo GitOps, e o M1 (login+TOTP+dashboard real) sobre esta fundação.
