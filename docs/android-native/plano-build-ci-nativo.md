# Plano concreto de toolchain, build e CI — App Android Nativo (Kotlin + Jetpack Compose)

- **Papel:** PipelineForge (DevOps Engineer) — plano executável de preparação de máquina, estrutura Gradle, pipeline CI, ambientes de desenvolvimento e checklist do marco M0.
- **Decisão de stack (fechada, não reaberta aqui):** Kotlin + Jetpack Compose, app Android somente nativo. Flutter segue descartado salvo requisito futuro explícito de iOS/desktop (`inventario-funcional-e-stacks.md:494`, `avaliacao-devops-stacks.md:165`).
- **Natureza desta fase:** somente plano. Nada foi instalado, nenhum código de produção foi alterado, nenhum commit/PR foi feito. Os comandos da seção 1 são para o ApexDev executar no M0.
- **Segurança cumprida:** a nota "Credenciais EcoFlow (PROD)" não foi lida; nenhum serviço de produção foi chamado; o `.env` real não foi lido nem usado nos comandos propostos (todo ambiente de teste é descartável e de sessão, §4).

## 0. Leitura dos relatórios da fase 1 e estado confirmado

Relatórios lidos integralmente ou nas seções decisivas: `avaliacao-devops-stacks.md` (toolchain/CI/backend), `inventario-funcional-e-stacks.md` §6–§8 (gaps de backend, toolchain, decisão de stack), `plano-qa-certifier.md` §2–§3 e Apêndices A–D (gates G1–G9, DoD, decisões pendentes), `auditoria-e2e-guardian.md` §1.5, §5 e §6 (proxy fixture e harness nativo), `auditoria-testes-unitarios.md` §8 (testes JVM/instrumentados) e `auditoria-sentinel.md` (P1/P2 que viram contrato de teste: idempotência, sessão no SSE, VAPID efêmero). Os achados de UI/produto (PixelCraft, UX) não alteram o plano de build/CI e foram apenas confrontados nos gates.

**Rechecagem somente-leitura nesta sessão (nada instalado):** `java`/`javac`/`flutter`/`gradle` seguem não encontrados; `JAVA_HOME`/`ANDROID_HOME`/`ANDROID_SDK_ROOT` vazias; `adb devices` mostra `emulator-5554`; `sdkmanager.bat --list_installed` falha com `ERROR: JAVA_HOME is not set...` — exatamente o estado da fase 1 (`avaliacao-devops-stacks.md:25`, `inventario-funcional-e-stacks.md:433`). **Nenhuma evidência nova contra a decisão Kotlin/Compose foi encontrada**; portanto nenhuma seção separada de reconsideração é aberta.

Premissas herdadas que este plano operacionaliza: backend Next/Prisma permanece como BFF — o nativo não fala com EcoFlow/MQTT/banco direto (`inventario-funcional-e-stacks.md:408`); Bearer+CSRF e FCM são entregas de backend anteriores às telas (`inventario-funcional-e-stacks.md:415`); o ambiente de prova permitido é backend descartável em loopback + proxy fixture (`plano-qa-certifier.md:285`).

---

## 1. Preparação da máquina — passo a passo para o M0 (PowerShell, Windows)

Estado de partida confirmado (§0): SDK em `%LOCALAPPDATA%\Android\Sdk` com `platforms;android-35`, `build-tools;34.0.0` e `35.0.0`, `cmdline-tools/latest`, `emulator 37.3.10.0` e o AVD `televault` (API 35, `google_apis/x86_64`) já criado; nenhum JDK. Ordem obrigatória: **JDK → variáveis → licenças/Platform 36 → PATH/`local.properties` → emulador → Wrapper**. Não inverter: `sdkmanager` sem `JAVA_HOME` falha (§0).

### 1.0 Foto do estado atual (registrar antes de mudar qualquer coisa)

```powershell
java -version; javac -version; adb devices
"JAVA_HOME=[$env:JAVA_HOME] ANDROID_HOME=[$env:ANDROID_HOME] ANDROID_SDK_ROOT=[$env:ANDROID_SDK_ROOT]"
& "$env:LOCALAPPDATA\Android\Sdk\cmdline-tools\latest\bin\sdkmanager.bat" --list_installed   # hoje: erro JAVA_HOME
```

Esperado hoje: `java`/`javac` não encontrados, `emulator-5554 device`, variáveis vazias. Guardar essa saída no checklist (§5, item M0-01).

### 1.1 Instalar o JDK 17 (Temurin, escopo de usuário)

Opção A — winget (preferencial; descarta download manual):

```powershell
winget install --id EclipseAdoptium.Temurin.17.JDK --exact --scope user `
  --accept-package-agreements --accept-source-agreements
winget list --id EclipseAdoptium.Temurin.17.JDK
```

Se o instalador exigir elevação (UAC) ou ignorar `--scope user` e instalar em `C:\Program Files\Eclipse Adoptium\...`, aceitar somente esse instalador — o restante do plano funciona igual, pois só depende de `JAVA_HOME` apontar para a pasta do JDK. Opção B — ZIP manual sem admin: baixar o JDK 17 (hotspot, Windows x64 `.zip`) na página oficial do Adoptium, extrair para `%LOCALAPPDATA%\Programs\Temurin\jdk-17` (criar as pastas) e seguir para o passo 1.2 apontando `JAVA_HOME` para essa pasta. Não usar JDK 21+ neste marco: o requisito documentado do projeto é JDK 17 (`android/README.md:22`) e é ele que o AGP da seção 2 espera.

Localizar a pasta instalada de forma determinística (funciona nas opções A e B):

```powershell
$candidatos = @(
  (Get-ChildItem "$env:LOCALAPPDATA\Programs\Temurin\jdk-17*" -Directory -ErrorAction SilentlyContinue),
  (Get-ChildItem "C:\Program Files\Eclipse Adoptium\jdk-17*" -Directory -ErrorAction SilentlyContinue)
) | Where-Object { $_ }
$jdk = $candidatos | Select-Object -First 1
$jdk.FullName   # anotar: é o futuro JAVA_HOME
```

### 1.2 Definir `JAVA_HOME`, `ANDROID_HOME`, `ANDROID_SDK_ROOT` (escopo User) e PATH

```powershell
# Rederivar $jdk (o bloco anterior pode ter rodado em outro terminal):
$candidatos = @(
  (Get-ChildItem "$env:LOCALAPPDATA\Programs\Temurin\jdk-17*" -Directory -ErrorAction SilentlyContinue),
  (Get-ChildItem "C:\Program Files\Eclipse Adoptium\jdk-17*" -Directory -ErrorAction SilentlyContinue)
) | Where-Object { $_ }
$jdk = $candidatos | Select-Object -First 1
if (-not $jdk) { throw 'JDK 17 nao encontrado nos caminhos esperados. Rever o passo 1.1.' }
[Environment]::SetEnvironmentVariable('JAVA_HOME', $jdk.FullName, 'User')
$sdk = "$env:LOCALAPPDATA\Android\Sdk"
[Environment]::SetEnvironmentVariable('ANDROID_HOME', $sdk, 'User')
[Environment]::SetEnvironmentVariable('ANDROID_SDK_ROOT', $sdk, 'User')  # legado: sdkmanager/AGP antigos ainda leem

# PATH de usuário, idempotente, com platform-tools ANTES do adb do Chocolatey/scrcpy:
$novos = @("$($jdk.FullName)\bin", "$sdk\platform-tools", "$sdk\cmdline-tools\latest\bin", "$sdk\emulator")
$pathUser = [Environment]::GetEnvironmentVariable('Path','User')
foreach ($p in $novos) { if ($pathUser -notlike "*$p*") { $pathUser = "$pathUser;$p" } }
[Environment]::SetEnvironmentVariable('Path', $pathUser, 'User')

# Recarregar na sessão atual (ou abrir um PowerShell novo — terminais já abertos não enxergam):
$env:JAVA_HOME = [Environment]::GetEnvironmentVariable('JAVA_HOME','User')
$env:ANDROID_HOME = [Environment]::GetEnvironmentVariable('ANDROID_HOME','User')
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:Path = [Environment]::GetEnvironmentVariable('Path','User') + ';' + [Environment]::GetEnvironmentVariable('Path','Machine')
```

O item `platform-tools` primeiro no PATH resolve a divergência das fase 1: o `adb` do PATH era o do scrcpy/Chocolatey (`37.0.0-14910828`), enquanto o do SDK é `37.0.3-16887417` (`inventario-funcional-e-stacks.md:442`). Daqui em diante `adb` é sempre o do SDK.

### 1.3 Aceitar licenças e instalar a Platform 36

```powershell
sdkmanager --sdk_root="$env:ANDROID_HOME" --licenses
# responder "y" a cada licença (cria/atualiza %LOCALAPPDATA%\Android\Sdk\licenses\android-sdk-license)

sdkmanager --sdk_root="$env:ANDROID_HOME" "platforms;android-36" "build-tools;35.0.0"
# build-tools 35.0.0 já existe (§0) e é a versão que o projeto declara (android/app/build.gradle:29);
# "platform-tools" só se o --list_installed mostrar versão divergente da seção 1.4
```

Por que a Platform 36: o projeto declara `compileSdk 36` (`android/app/build.gradle:28`) e o README exige "Android SDK Platform 36" (`android/README.md:22`), mas em disco só há `android-35`. Sem ela, o primeiro erro de build seria plataforma ausente, não código.

### 1.4 Verificar instalação (critério de saída do passo)

```powershell
java -version            # esperado: openjdk version "17.x" (Temurin)
javac -version           # esperado: javac 17.x
sdkmanager --sdk_root="$env:ANDROID_HOME" --list_installed
# esperado conter: platforms;android-36 | build-tools;35.0.0 | platform-tools;... | emulator;...
adb version              # esperado: instalado em ...\Android\Sdk\platform-tools\adb.exe
avdmanager.bat list avd  # esperado: Name: televault, Target: Google APIs (API level 35)
```

### 1.5 `local.properties`, emulador `televault` e Gradle Wrapper

```powershell
# sdk.dir explícito (arquivo já ignorado: android/.gitignore:4 — nunca commitar):
Set-Content -Path 'G:\projetos\wattflow\android\local.properties' `
  -Value ("sdk.dir=" + ($env:ANDROID_HOME -replace '\\','\\')) -Encoding ascii
git -C 'G:\projetos\wattflow' check-ignore android/local.properties   # esperado: o próprio caminho

# AVD existente API 35 — reutilizar, não criar outro:
& "$env:ANDROID_HOME\emulator\emulator.exe" -list-avds               # esperado: televault
adb devices                                                          # se não houver device, subir numa janela separada:
#   & "$env:ANDROID_HOME\emulator\emulator.exe" -avd televault
adb wait-for-device
while ((adb shell getprop sys.boot_completed) -ne '1') { Start-Sleep -Seconds 3 }
adb shell getprop ro.build.version.release   # esperado: 15
adb shell getprop ro.build.version.sdk       # esperado: 35

# Wrapper do repo (dist gradle-8.11.1 já em cache, inventario-funcional-e-stacks.md:447):
Set-Location 'G:\projetos\wattflow\android'
.\gradlew.bat --version   # esperado: Gradle 8.11.1, JVM 17.x, OS Windows
```

Só depois disso o ApexDev roda o primeiro build do scaffold (§2): `.\gradlew.bat :app:assembleDevDebug` (nome exato conforme os flavors da §2.3). Se o boot do AVD demorar, usar `-no-snapshot-load` na subida; não recriar o AVD nem trocar a imagem — a API 35 `google_apis x86_64` existente é a mesma família da CI (§3.3).

### 1.6 Como desfazer (rollback da máquina)

```powershell
# 1) Variáveis de usuário (não mexe em Machine):
[Environment]::SetEnvironmentVariable('JAVA_HOME', $null, 'User')
[Environment]::SetEnvironmentVariable('ANDROID_HOME', $null, 'User')
[Environment]::SetEnvironmentVariable('ANDROID_SDK_ROOT', $null, 'User')
#    PATH de usuário: remover manualmente as 4 entradas do passo 1.2 em sysdm.cpl > Variáveis de Ambiente
# 2) JDK:
winget uninstall --id EclipseAdoptium.Temurin.17.JDK
#    (Opção B/ZIP: apagar a pasta %LOCALAPPDATA%\Programs\Temurin\jdk-17*)
# 3) Pacote instalado nesta fase (exige JAVA_HOME ainda válido, fazer antes do item 2):
sdkmanager --sdk_root="$env:LOCALAPPDATA\Android\Sdk" --uninstall "platforms;android-36"
# 4) Arquivo gerado pelo passo 1.5:
Remove-Item 'G:\projetos\wattflow\android\local.properties' -ErrorAction SilentlyContinue
```

Não desfazer nesta fase, por serem pré-existentes: o SDK, suas licenças anteriores, `android-35`, build-tools e o AVD `televault`. Apagar o SDK/AVD exigiria decisão separada e recriação do ambiente de smoke atual.

---

## 2. Estrutura Gradle do projeto Kotlin/Compose

### 2.1 Evoluir o `android/` atual, não criar projeto paralelo

O projeto TWA tem 12 arquivos e um único módulo `:app` (`android/settings.gradle:18`); a recomendação da fase 1 é módulo único sobre esse mesmo `android/`, substituindo a `WattFlowActivity` TWA por UI Compose (`inventario-funcional-e-stacks.md:494`). Este plano mantém isso: mesmo diretório, mesmo `applicationId` `app.wattflow.android` (hoje `android/app/build.gradle:32` — continuidade de loja/DAL), mesmo Wrapper 8.11.1 com SHA-256 fixado (`android/gradle/wrapper/gradle-wrapper.properties:3`) e mesma política de repositórios `FAIL_ON_PROJECT_REPOS` (`android/settings.gradle:9`). A dependência `androidbrowserhelper` (`android/app/build.gradle:76`) sai junto com a TWA; `WattFlowActivity.java` (11 linhas, `WattFlowActivity.java:6`) é substituída pela `MainActivity` Compose — o TWA continua existindo como artefato separado até a decisão de coexistência/aposentadoria do marco (b) da QA (`plano-qa-certifier.md:323`, item 8), agora em pasta irmã se preciso, nunca misturada ao módulo nativo.

Migração de DSL: converter `app/build.gradle` (Groovy) para `app/build.gradle.kts` e criar o `build.gradle.kts` raiz só com os plugins; `settings.gradle` passa a `settings.gradle.kts` mantendo `google()`/`mavenCentral()`/`gradlePluginPortal()` e o `FAIL_ON_PROJECT_REPOS`. Nenhuma versão fora do catálogo (§2.2) — regra que vale também para o CI (§3.4).

### 2.2 Versões — combinação primária pinada e validação no spike M0

| Peça | Versão proposta | Âncora |
| --- | --- | --- |
| JDK | 17 (Temurin) | `android/README.md:22`; AGP 8.9 exige JDK 17 |
| Gradle Wrapper | 8.11.1 (manter arquivos atuais, não regenerar) | `android/gradle/wrapper/gradle-wrapper.properties:3` |
| AGP | 8.9.2 (manter o plugin atual) | `android/app/build.gradle:5` |
| Kotlin + Compose Compiler plugin | 2.0.21 (plugin `org.jetbrains.kotlin.plugin.compose` na mesma versão do Kotlin) | combinação estável com AGP 8.9/Gradle 8.11 no spike |
| Compose BOM | 2024.10.01 (UI 1.7.x via BOM) | par do Kotlin 2.0.21 |
| compileSdk / targetSdk / minSdk | 36 / 35 / 23 | hoje `android/app/build.gradle:28` / `:34` / `:33` |
| buildToolsVersion | 35.0.0 (já instalada) | `android/app/build.gradle:29` |

Justificativas e limites honestos:

- **Por que essas versões:** são a vizinhança imediata do que o repo já pina (AGP/Gradle/build-tools/compileSdk), minimizando peças novas simultâneas. `targetSdk 35` é mantido porque é o que o TWA usa e o que a imagem/CI da fase 1 conhecem; subir para 36 é uma decisão de release (política da Play na data do envio + spike), não do M0.
- **`minSdk 23` mantido no MVP** com a justificativa que a QA exige (`plano-qa-certifier.md:119`): paridade de cobertura com o TWA atual. Credential Manager/passkey entram via AndroidX com degradação por API quando expostos (a API de plataforma de passkey é gated por nível); se a fase de passkey (`plano-qa-certifier.md:329`, item 5) exigir piso maior, a elevação é decisão registrada dela, não surpresa do scaffold.
- **Validação obrigatória no M0 (spike de 1 build):** scaffold vazio com a tabela acima → `assembleDevDebug` + `testDevDebugUnitTest`. Se houver incompatibilidade, ajustar **somente** versões do catálogo, nesta ordem de preferência: (a) Kotlin 2.0.21 + BOM 2024.09.03 (mais conservadora); (b) AGP 8.7.3 mantendo Gradle 8.11.1/Kotlin 2.0.21. Nunca trocar o `distributionSha256Sum` do Wrapper à mão — regenerar com `gradlew wrapper --gradle-version <x>` e commitar o par wrapper+sha juntos.
- **Bibliotecas do scaffold** (todas via catálogo, §2.3): `androidx.core:core-ktx`, `activity-compose`, `lifecycle-viewmodel-compose` + `lifecycle-runtime-compose`, `navigation-compose`, `compose-ui`/`material3` pela BOM; rede `okhttp` + `mockwebserver` (testes, `auditoria-testes-unitarios.md:643`); `kotlinx-serialization-json` 1.7.x (par do Kotlin 2.0); `retrofit` 2.11.x sobre OkHttp **ou** OkHttp direto com serialização — escolher um no scaffold e não os dois. Testes: JUnit4, `androidx.test.ext:junit`, Espresso, `compose-ui-test-junit4` (BOM), coroutines-test e Turbine para `Flow` (SSE), Robolectric somente se um teste JVM precisar de sombra Android (não é pré-requisito do M0).
- **Armazenamento de token:** não pinar `security-crypto`/`EncryptedSharedPreferences` sem decisão do Sentinel — a API foi descontinuada (`deprecated`) em favor de abordagens com Keystore/DataStore. O plano fixa apenas a regra: refresh token somente via Android Keystore, nunca em `SharedPreferences` comum (`plano-qa-certifier.md:123`); a biblioteca é entregue da F1 com teste de rotação (`auditoria-testes-unitarios.md:677`).

### 2.3 Version catalog e esqueleto de arquivos

`android/gradle/libs.versions.toml` (única fonte de versões; o CI cacheia por hash deste arquivo, §3.4):

```toml
[versions]
agp = "8.9.2"
kotlin = "2.0.21"
composeBom = "2024.10.01"
coreKtx = "1.13.1"
activityCompose = "1.9.3"
lifecycle = "2.8.6"
navigationCompose = "2.8.5"
okhttp = "4.12.0"
kotlinxSerialization = "1.7.3"
coroutines = "1.9.0"
junit = "4.13.2"
androidxTestExtJunit = "1.2.1"
espresso = "3.6.1"

[libraries]
androidx-core-ktx = { group = "androidx.core", name = "core-ktx", version.ref = "coreKtx" }
androidx-activity-compose = { group = "androidx.activity", name = "activity-compose", version.ref = "activityCompose" }
androidx-lifecycle-viewmodel-compose = { group = "androidx.lifecycle", name = "lifecycle-viewmodel-compose", version.ref = "lifecycle" }
androidx-navigation-compose = { group = "androidx.navigation", name = "navigation-compose", version.ref = "navigationCompose" }
compose-bom = { group = "androidx.compose", name = "compose-bom", version.ref = "composeBom" }
compose-ui = { group = "androidx.compose.ui", name = "ui" }
compose-material3 = { group = "androidx.compose.material3", name = "material3" }
okhttp = { group = "com.squareup.okhttp3", name = "okhttp", version.ref = "okhttp" }
mockwebserver = { group = "com.squareup.okhttp3", name = "mockwebserver", version.ref = "okhttp" }
kotlinx-serialization-json = { group = "org.jetbrains.kotlinx", name = "kotlinx-serialization-json", version.ref = "kotlinxSerialization" }
kotlinx-coroutines-android = { group = "org.jetbrains.kotlinx", name = "kotlinx-coroutines-android", version.ref = "coroutines" }
junit = { group = "junit", name = "junit", version.ref = "junit" }
androidx-test-ext-junit = { group = "androidx.test.ext", name = "junit", version.ref = "androidxTestExtJunit" }
espresso-core = { group = "androidx.test.espresso", name = "espresso-core", version.ref = "espresso" }

[plugins]
android-application = { id = "com.android.application", version.ref = "agp" }
kotlin-android = { id = "org.jetbrains.kotlin.android", version.ref = "kotlin" }
kotlin-compose = { id = "org.jetbrains.kotlin.plugin.compose", version.ref = "kotlin" }
kotlin-serialization = { id = "org.jetbrains.kotlin.plugin.serialization", version.ref = "kotlin" }
```

- `packaging`/`buildFeatures`: `compose = true`, `buildConfig = true` (para `BASE_URL` por flavor, §2.4); `compileOptions`/`kotlinOptions` JVM 17; `packaging { resources { excludes += ... } }` só quando uma duplicidade real aparecer (MockWebServer/OkHttp costumam colidir em `META-INF`).
- Árvore mínima do módulo (só o esqueleto de build entra no M0; telas são do ApexDev depois): `app/src/main/java/app/wattflow/` com `MainActivity.kt` e pacotes `core/network`, `core/auth`, `feature/dashboard` — nomes livres para o ApexDev, sendo proibido criar módulos Gradle extras no M0 (monomódulo, §2.1).
- `gradle.properties`: manter `android.useAndroidX=true` (hoje `android/gradle.properties:1`); acrescentar apenas `kotlin.code.style=official` e, se o spike exigir, `android.nonTransitiveRClass=true`. Nada de `org.gradle.parallel` forçado no repo — paralelismo é decisão de CI (§3).

### 2.4 Variantes/flavors, origem por ambiente e assinatura

Uma dimensão de flavors `env` × dois buildTypes (`debug`, `release`) = 6 variantes. O sufixo `.debug` de hoje (`android/app/build.gradle:40`) continua só no buildType debug.

| Flavor | `applicationIdSuffix` | `BASE_URL` (BuildConfig) | Cleartext | Uso |
| --- | --- | --- | --- | --- |
| `dev` | `.dev` | `http://127.0.0.1:3000/` | permitido **só** para `127.0.0.1` (networkSecurityConfig do flavor) | Emulador local via `adb reverse` (§4.3); mesmo destino do debug TWA (`android/app/build.gradle:67`) |
| `staging` | `.staging` | `https://<host-de-homologação>` por propriedade/secret de CI | negado | Backend descartável publicado ou proxy em host de teste; D.A.L. de homologação próprio (`android/README.md:86`) |
| `prod` | *(nenhum — `app.wattflow.android` puro)* | origem canônica validada (abaixo) | negado | Release; mesma origem exigida hoje pela TWA (`android/app/build.gradle:45`) |

- **Validador de origem reaproveitado:** portar a função `httpsOrigin` atual (`android/app/build.gradle:8` — exige HTTPS, sem credenciais/caminho/query/fragmento) para Kotlin DSL e mantê-la como única fonte da regra nos três flavors release-like. Slots:
  - `prodRelease`: **exige** `-PwattflowCanonicalOrigin` (propriedade protegida de processo/CI de release), sem default, falhando igual hoje (`android/app/build.gradle:45`); em CI de PR, a propriedade recebe o host reservado `https://wattflow-test.example` só para compilar (`android/README.md:59`) — nunca um host real em PR.
  - `stagingRelease`: exige `-PwattflowStagingOrigin` HTTPS válida vinda do GitHub Environment `staging`; sem a propriedade, falha (mesmo espírito fail-fast).
  - `devDebug`: default `http://127.0.0.1:3000/` (o validador HTTPS **não** se aplica ao loopback de desenvolvimento, explicitamente); override opcional `-PwattflowDebugOrigin=https://...` para testar HTTPS de homologação no emulador, como já existe (`android/app/build.gradle:50`).
- **Tarefas por variante (para a CI da §3):** `:app:assembleDevDebug`, `:app:testDevDebugUnitTest`, `:app:lintDevDebug`, `:app:connectedDevDebugAndroidTest`, `:app:assembleStagingRelease`, `:app:bundleProdRelease`. Rodar `test`/`lint` sem qualificador roda todas as variantes (lento) — a CI usa as qualificadas do flavor `dev` para unit/lint e compila `staging`/`prod` release só no job de build (§3.1).
- **Assinatura:** `signingConfigs` com duas entradas — `debug` (keystore debug padrão do Gradle, gerado por máquina/runner, nunca versionado) e `release` **condicional**: só é montada se existirem as propriedades `signing.storeFile`/`signing.keyAlias` (caminho/senha como propriedades `-P` ou variáveis de ambiente da CI, nunca literals no `build.gradle.kts`). Sem elas, `assembleRelease`/`bundleRelease` geram artefato **sem assinatura** (comportamento atual documentado, `android/README.md:59`) — é o que PR/CI usam para compilar. A assinatura de verdade acontece unicamente no job `android-release` (§3.5), que decodifica o keystore de secret (§6 da avaliação anterior: keystore **fora** do repo, `*.jks`/`key.properties`/`google-services.json` no `.gitignore` **antes** de gerar qualquer chave — hoje ausentes, `android/.gitignore:1`). `versionCode` deixa de ser o `1` fixo (`android/app/build.gradle:35`): no M0, `-PversionCode` vindo de CI (nº da execução) ou `1` local documentado; no release, monotônico obrigatório.
- **R8/minify:** `release { isMinifyEnabled = true; isShrinkResources = true }` com `proguard-android-optimize.txt` + `proguard-rules.pro` versionado contendo só keeps provados (serialização/Retrofit/FCM quando entrarem; começar vazio e acrescentar por falha de teste em build R8, nunca `keep` amplo preventivo). `debug` sem minify. `shrinkResources` só junto com minify. Consequência operacional: o CI **precisa** montar o release com R8 em todo PR (§3.1) para pegar keep faltando em PR, não na release; o `mapping.txt` de cada build `prodRelease` vira artefato de CI com retenção curta para `retrace` de crash (`plano-qa-certifier.md:139` observabilidade).

---

## 3. Pipeline CI proposto (GitHub Actions)

Novo arquivo `.github/workflows/android.yml`, **sem tocar** nos jobs web existentes (`ci.yml` roda type-check + unit + coverage, `.github/workflows/ci.yml:44`). Princípio herdado da avaliação anterior: job rápido como gate de PR, emulador como job noturno/dispatch, release manual protegido (`avaliacao-devops-stacks.md:269`). Este plano concretiza tarefas, gatilhos e tempos.

### 3.1 Jobs, gatilhos por path e ordem

| Job | Gatilho | Comandos (em `android/`) | Timeout | Segredos |
| --- | --- | --- | --- | --- |
| `unit` (gate de PR) | PR/push `main`+`develop` com path `android/**` ou o próprio workflow; `workflow_dispatch` | `lintDevDebug` → `testDevDebugUnitTest` → `assembleDevDebug` → `assembleStagingRelease` (R8) → `bundleProdRelease -PwattflowCanonicalOrigin=https://wattflow-test.example` | 20 min | Nenhum |
| `contract` (backend) | PR/push que muda `src/pages/api/**`, `src/infrastructure/auth/**`, `src/infrastructure/security/**`, `prisma/**` (paths abaixo) | API descartável (§4.1) + suíte web existente (`npm ci`, `prisma generate/push`, `vitest` dos arquivos de contrato de auth/SSE/429) + `curl /api/health` | 20 min | Dummy de CI, padrão `ci.yml:21` |
| `instrumented` (emulador) | `schedule` noturno; `workflow_dispatch`; PR com label `android-e2e` | `connectedDevDebugAndroidTest` no AVD API 35 (§3.3) contra backend descartável/proxy (§4) | 45 min | Nenhum |
| `release` | somente `workflow_dispatch` (tag) + GitHub Environment `production` com aprovação | §3.5 | 30 min | Keystore/Play — só aqui |

Gatilhos por path (o `contract` é o espelho do que a avaliação chamou de job de contrato; sem ele, uma mudança de auth quebra o app sem nenhum sinal):

```yaml
on:
  pull_request:
    paths: [".github/workflows/android.yml", "android/**"]
  push:
    branches: [main, develop]
    paths: [".github/workflows/android.yml", "android/**"]
  schedule: [{ cron: "37 6 * * *" }]        # 06:37 UTC = 03:37 em Brasília (UTC-3), fora do horário de pico
  workflow_dispatch:
permissions: { contents: read }
concurrency:
  group: android-${{ github.ref }}
  cancel-in-progress: true                  # PR: cancela o obsoleto, como ci.yml:14
```

O job `contract` vive no mesmo arquivo com `if:` por caminhos do evento (`github.event.pull_request` + `paths` próprios num segundo `on` não é possível no mesmo workflow — por isso ele roda no trigger de PR/push **sem** filtro de path e decide internamente com `paths-filter`, ou ganha workflow próprio `api-contract.yml` com os paths de `src/pages/api/**` etc. Recomendação: **workflow próprio** para o contrato, para o `unit` Android continuar disparando só com `android/**` sem pagar Node/Prisma em toda mudança de layout.

### 3.2 Job `unit` — lint, testes JVM e builds (gate de PR)

```yaml
  unit:
    name: Lint + Unit + Builds (sem assinatura)
    runs-on: ubuntu-latest
    timeout-minutes: 20
    defaults: { run: { working-directory: android } }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with: { distribution: temurin, java-version: "17", cache: gradle }   # cache: §3.4
      - uses: android-actions/setup-android@v3
        with: { packages: "platforms;android-36 build-tools;35.0.0 platform-tools" }
      - name: Lint + testes JVM + builds
        run: |
          ./gradlew :app:lintDevDebug :app:testDevDebugUnitTest \
            :app:assembleDevDebug :app:assembleStagingRelease \
            :app:bundleProdRelease "-PwattflowCanonicalOrigin=https://wattflow-test.example" \
            "-PwattflowStagingOrigin=https://wattflow-test.example"
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: android-reports-${{ github.sha }}
          path: |
            android/app/build/reports/tests/**
            android/app/build/reports/lint-results-devDebug.html
            android/app/build/outputs/mapping/prodRelease/mapping.txt
          retention-days: 14
```

Ordem dentro do job é deliberada: lint e unit primeiro (falha rápida, segundos/minutos), builds depois (o `bundleProdRelease` com R8 é o step lento e o que pega keep faltando, §2.4). Testes JVM seguem as sugestões da fase 1: rede externa negada por construção com MockWebServer sem dispatcher permissivo, relógio injetável, contadores de POST como oráculo (`auditoria-testes-unitarios.md:641`, `auditoria-e2e-guardian.md:434`). Cobertura nativa nasce com ratchet próprio no MVP (medir, fixar ~1 ponto abaixo, piso de 80% nos módulos críticos de sessão/SSE/toggle) espelhando a regra web (`plano-qa-certifier.md:153`, gate G4) — sem rebaixar nenhum threshold web existente.

### 3.3 Job `instrumented` — emulador em CI (quando e quanto custa)

- **Quando:** noturno agendado + `workflow_dispatch` + PR com a label `android-e2e` (fluxos de tela/SSE). **Não** é gate de todo PR: boot de AVD + instalação + suíte instrumentada é o job mais lento e o mais sujeito a flakiness de infraestrutura; teste flaky conta como vermelho até quarentena com bug aberto (`plano-qa-certifier.md:146`), e gate único de PR em emulador travaria o time.
- **Configuração:** runner `ubuntu-latest` com KVM habilitado (passo `echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules` + `sudo udevadm control --reload-rules && sudo udevadm trigger` antes da action), depois `reactivecircus/android-emulator-runner@v2` com `api-level: 35`, `target: google_apis`, `arch: x86_64`, `profile: pixel_6`, script `./gradlew connectedDevDebugAndroidTest`. API 35 é a imagem que já existe localmente (`televault`, §1.5) e em disco (`system-images/android-35/google_apis/x86_64`) — mesma família nos dois ambientes, sem matriz nova no M0; API 36 entra como job noturno adicional só depois que o spike confirmar imagem/tempo de boot.
- **Backend do teste:** o job sobe o backend descartável da §4.1 (Postgres service + API em loopback do runner) e, para os cenários de telemetria/controle, o proxy fixture em modo parametrizado (`success`/`failure`/`rate-limit`, `e2e/fixtures/android-proxy.mjs:8`), com o oráculo de POST contado exposto pelo stub (§4.4) — nunca o restart manual do processo como mecanismo de cenário (`auditoria-e2e-guardian.md:434`). Falha de setup = falha de teste: sem `if (login) return`, sem aceitar `[401,500]` (`auditoria-e2e-guardian.md:435`).
- **Evidência:** em falha, `upload-artifact` com screenshot/hierarquia da tela, `logcat` e log do stub (requisições, contadores, timeline) — exigência do harness da fase 1 (`auditoria-e2e-guardian.md:439`). Timeout de 45 min cobre boot + retries; retries de job inteiro: no máximo 1, com a falha original preservada como artefato antes do retry.

### 3.4 Cache de Gradle e higiene de CI

- **Setup:** `actions/setup-java@v4` com `cache: gradle` resolve dependências + wrapper de uma vez; o `setup-gradle` dedicado (`gradle/actions/setup-gradle@v4`) é a alternativa se for preciso cache de build reports/daemon. Não empilhar os dois.
- **Chave (se for `actions/cache` manual):** `gradle-${{ runner.os }}-${{ hashFiles('android/gradle/wrapper/gradle-wrapper.properties', 'android/gradle/libs.versions.toml', 'android/build.gradle.kts', 'android/app/build.gradle.kts', 'android/settings.gradle.kts') }}` com `restore-keys` por prefixo de SO. Sem incluir segredo nem `local.properties` na chave.
- **Higiene herdada do `ci.yml`:** `permissions: contents: read` (`.github/workflows/ci.yml:9`), actions de terceiros pinadas quando forem críticas (padrão do `appleboy/ssh-action` por SHA em `.github/workflows/deploy.yml:23` — aplicar pelo menos a `android-emulator-runner` e à action de publicação da Play), nenhum `pull_request_target` com código do fork, e **nenhum segredo de produção em PR** — os únicos valores são placeholders `*.example` (`android/README.md:59`) e dummies no padrão de `.github/workflows/ci.yml:21`.

### 3.5 Job `release` — único lugar com keystore (esqueleto)

```yaml
  release:
    if: github.event_name == 'workflow_dispatch'
    environment: production        # aprovador humano + branch protegida (GitHub Environments)
    runs-on: ubuntu-latest
    timeout-minutes: 30
    defaults: { run: { working-directory: android } }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with: { distribution: temurin, java-version: "17", cache: gradle }
      - uses: android-actions/setup-android@v3
        with: { packages: "platforms;android-36 build-tools;35.0.0 platform-tools" }
      - name: Decodificar keystore (secret, runner efêmero)
        run: echo "${{ secrets.WATTFLOW_UPLOAD_KEYSTORE_B64 }}" | base64 -d > "$RUNNER_TEMP/upload.jks"
      - name: Build assinado + verificação
        env:
          WATTFLOW_CANONICAL_ORIGIN: ${{ vars.WATTFLOW_CANONICAL_ORIGIN }}
        run: |
          ./gradlew :app:bundleProdRelease \
            "-PwattflowCanonicalOrigin=$WATTFLOW_CANONICAL_ORIGIN" \
            "-Psigning.storeFile=$RUNNER_TEMP/upload.jks" \
            "-Psigning.keyAlias=${{ secrets.WATTFLOW_UPLOAD_KEY_ALIAS }}" \
            "-PversionCode=${{ github.run_number }}"
          build-tools/35.0.0/apksigner verify --print-certs \
            app/build/outputs/bundle/prodRelease/app-prod-release.aab || true # AAB: verificar via bundletool no step de publicação
      - name: Publicar na track interna (action pinada, credencial só deste job)
        run: echo "publicar AAB assinado na track interna; mapping.txt como artefato restrito"
```

Dois detalhes que o esqueleto marca de propósito: `apksigner` verifica APK, não AAB — no AAB a conferência equivalente é a do passo de publicação (`bundletool`/Play) e nunca imprimir senha; e o `mapping.txt` do release sai como artefato **restrito** do Environment `production`, não como artefato público do workflow.

---

## 4. Estratégia de ambientes/backend para desenvolver o nativo

Único ambiente de prova permitido nesta fase e no M0: backend **descartável em loopback** com conta sintética e fixtures locais (`plano-qa-certifier.md:285`, Apêndice A). Nenhum passo abaixo usa o `.env` real, a VPS ou a EcoFlow real.

### 4.1 Postgres descartável + backend de teste (sem tocar no `.env` do repo)

Duas armadilhas que a receita evita de propósito: (1) `docker compose` na raiz lê o `.env` do projeto por interpolação — por isso o Postgres de teste sobe como container avulso com senha só na sessão; (2) Next/Prisma carregam `.env` do diretório de trabalho — por isso o backend de teste roda num **worktree descartável** (arquivos versionados, sem o `.env` real que é ignorado/não-versionado), nunca no checkout principal.

```powershell
# Terminal 1 — Postgres descartável (imagem e porta espelham docker-compose.yml:6 e a porta comentada :28):
docker run -d --name wattflow-test-pg `
  -e POSTGRES_USER=wattflow -e POSTGRES_DB=wattflow_test `
  -e POSTGRES_PASSWORD='<senha-descartavel-so-nesta-sessao>' `
  -p 127.0.0.1:5435:5432 postgres:16-alpine
docker logs wattflow-test-pg   # esperado: "database system is ready"

# Segredos descartáveis gerados por sessão (32 bytes hex = ENCRYPTION_KEY; >=32 chars nos demais):
function Hex32 { $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ($b | ForEach-Object { $_.ToString('x2') }) -join '' }
$env:ENCRYPTION_KEY = Hex32
$env:AUTH_SECRET = Hex32
$env:CRON_SECRET_TOKEN = Hex32
$env:DATABASE_URL = "postgresql://wattflow:<senha-descartavel-so-nesta-sessao>@127.0.0.1:5435/wattflow_test?schema=public"
$env:DIRECT_URL = $env:DATABASE_URL
$env:DISABLE_LOCAL_CRON = 'true'            # sem coleta real: android/README.md:31,39
$env:ALLOW_PUBLIC_REGISTRATION = 'true'     # conta sintética: android/README.md:31
$env:NODE_ENV = 'development'

# Trava de segurança antes de qualquer comando com banco (mostra só host:porta, nunca a senha):
if ($env:DATABASE_URL -notlike '*127.0.0.1:5435*') { throw 'DATABASE_URL nao e o Postgres descartavel. Abortando.' }
$env:DATABASE_URL -replace '://[^@]+@', '://***@'

# Checkout descartável sem .env real + schema de teste (prisma:push SO com a URL acima confirmada):
git -C 'G:\projetos\wattflow' worktree add "$env:TEMP\wattflow-dev" HEAD
Set-Location "$env:TEMP\wattflow-dev"
npm ci
npx prisma generate
npm run prisma:push
npm run dev -- -H 127.0.0.1 -p 3000
```

Em outro terminal, provar saúde sem credencial real: `curl.exe -f http://127.0.0.1:3000/api/health` → HTTP 200 com `status: healthy` (`android/README.md:37`). A conta sintética nasce pelo app `devDebug` (registro com e-mail `@wattflow.local` inventado e senha sintética) ou por `curl` equivalente durante o M0 — sem nenhuma credencial EcoFlow ou de notificação cadastrada (`android/README.md:31`). As variáveis acima vivem só na sessão; cada terminal novo reexecuta o bloco de `$env:` (ou lê um `.ps1` descartável em `%TEMP%` com os mesmos valores da sessão). Encerramento na §4.5.

### 4.2 Flags que definem o perímetro seguro

| Flag | Valor no dev | Efeito |
| --- | --- | --- |
| `DISABLE_LOCAL_CRON` | `true` | Desliga coleta/cron locais; telemetria só por fixture (§4.4) — `android/README.md:31,39` |
| `ALLOW_PUBLIC_REGISTRATION` | `true` | Permite criar a conta sintética no app; em produção segue a política do deploy (`android/README.md:12`) |
| `ENCRYPTION_KEY` | hex de teste da sessão | Exige 32 bytes em hex para exercitar TOTP (`android/README.md:37`) |
| `NODE_ENV` | `development` | Cookie sem `Secure` só existe em loopback neste ambiente; staging/prod são HTTPS (§4.6) |

### 4.3 Portas e `adb reverse`

| Host (Windows) | Processo | Porta no emulador |
| --- | --- | --- |
| `127.0.0.1:3000` | Backend de teste real (`npm run dev`) | `adb reverse tcp:3000 tcp:3000` — modo "backend real" |
| `127.0.0.1:3001` | Proxy fixture (`node e2e/fixtures/android-proxy.mjs [success\|failure\|rate-limit]`) | `adb reverse tcp:3000 tcp:3001` — modo "fixture" |

```powershell
adb devices                                   # anotar o serial, ex.: emulator-5554
adb -s emulator-5554 reverse tcp:3000 tcp:3001   # fixture (prova de telemetria/controle)
adb -s emulator-5554 reverse --list              # conferir o mapa vigente
# ... testes ...
adb -s emulator-5554 reverse tcp:3000 tcp:3000   # restaurar p/ backend real (android/README.md:43)
adb -s emulator-5554 reverse --remove tcp:3000   # ou remover de vez ao encerrar
```

O flavor `dev` usa `http://127.0.0.1:3000/` dentro do emulador (§2.4), então **só** o `adb reverse` muda o destino — nenhum rebuild ao alternar backend real ↔ fixture.

### 4.4 Proxy fixture existente — o que ele prova e o que ele bloqueia

`e2e/fixtures/android-proxy.mjs` escuta só em `127.0.0.1:3001` com upstream fixo `127.0.0.1:3000` (`auditoria-e2e-guardian.md:69`): repassa autenticação/páginas/leituras selecionadas ao backend descartável e responde localmente telemetria, controles, estatísticas, saúde de bateria, storm-mode e sync; bloqueia descoberta de dispositivos, clima, notificações e coleta MQTT — exatamente o perímetro seguro para desenvolver telas sem equipamento real (`android/README.md:45`).

- **Modos por argv** (`auditoria-e2e-guardian.md:78`): `success` (padrão) confirma comandos e alterna o AC sintético; `failure` responde HTTP 200 com `success:false`; `rate-limit` responde 429 com `Retry-After: 30`. O terminal do proxy registra só ação, cenário e contagem — nunca payload sensível (`android/README.md:49`).
- **Roteiro SSE reaproveitável como aceitação:** stream inicial fecha em 6 s, polling mostra o estado intermediário (48% / 240 W / 0 W) e o stream recupera (87% / 910 W / 360 W) (`android/README.md:47`, `auditoria-e2e-guardian.md:77`). No M0 esse roteiro prova o **backend+fixture** (via curl/navegador); como teste de UI do app nativo ele pertence ao job instrumentado (§3.3), com o contador de POSTs do stub como oráculo asseverável — hoje a contagem existe só no log do terminal (`auditoria-e2e-guardian.md:249`).
- **Limite conhecido:** a allowlist do proxy é manual e não inclui `/devices` nem `auth/change-password`/`auth/passkey` (`auditoria-e2e-guardian.md:71`); telas fora da allowlist precisam de fixture nova no spike delas, não de afrouxar o proxy inteiro.
- **Sequência honesta de dependência:** até a F1 de backend (Bearer dual, §4.6), o app `devDebug` prova build/instalação/leitura do proxy; mutações confiáveis de controle são critério do marco (c) da QA (`plano-qa-certifier.md:115`), não do M0.

### 4.5 Encerramento do ambiente de teste

```powershell
adb -s emulator-5554 reverse --remove tcp:3000
# Encerrar com Ctrl+C apenas os terminais de teste abertos nesta sessão (dev server e proxy).
# NUNCA Stop-Process -Name node em bloco: derrubaria processos Node de outros projetos.
docker rm -f wattflow-test-pg
git -C 'G:\projetos\wattflow' worktree remove --force "$env:TEMP\wattflow-dev"
```

### 4.6 Ambientes do app × backend (fechamento)

| Ambiente do app | Backend | Origem | Pode falar com EcoFlow/produção? |
| --- | --- | --- | --- |
| `devDebug` (local) | Descartável §4.1 ou fixture §4.4 em loopback | `127.0.0.1:3000` via reverse | **Não** — coleta desligada, fixture bloqueia |
| `stagingRelease` (CI/manual) | Homologação descartável ou host de teste HTTPS | `-PwattflowStagingOrigin` (§2.4) | **Não** — conta e segredos de homologação |
| `prodRelease` (release) | VPS via `deploy.yml` (inalterado) | `-PwattflowCanonicalOrigin` protegida | Sim, como produto — fora de qualquer teste |

Até a entrega F1 (Bearer + isenção CSRF só-Bearer, `inventario-funcional-e-stacks.md:415`), nenhum ambiente nativo deve ser validado contra a VPS: o contrato atual é cookie+`Origin` de navegador (§4.4), e provar o app contra produção mascararia exatamente o gap que a F1 fecha.

---

## 5. Checklist de pronto do M0 — toolchain (o ApexDev executa antes de codar)

Regra: cada item tem comando e saída esperada; anexar a saída (sem segredo) ao relatório do M0. Qualquer item vermelho = parar e corrigir ali (§1), não contornar baixando versão ou instalando SDK paralelo. A foto "antes" (§1.0) é a evidência de que a diferença veio desta preparação.

| # | Verificação | Comando | Esperado |
| --- | --- | --- | --- |
| M0-01 | Foto inicial registrada | §1.0 | Saída guardada (hoje: tudo ausente, `emulator-5554` presente) |
| M0-02 | JDK 17 ativo | `java -version`; `javac -version` | `openjdk version "17.x"` Temurin; `javac 17.x` |
| M0-03 | Variáveis de usuário | `$env:JAVA_HOME; $env:ANDROID_HOME; $env:ANDROID_SDK_ROOT` em **terminal novo** | Os três preenchidos; `JAVA_HOME` = pasta do passo 1.1 |
| M0-04 | `adb` é o do SDK | `Get-Command adb; adb version` | Caminho em `...\Android\Sdk\platform-tools\adb.exe` (não Chocolatey/scrcpy) |
| M0-05 | Pacotes instalados | `sdkmanager --sdk_root="$env:ANDROID_HOME" --list_installed` | `platforms;android-36`, `build-tools;35.0.0`, `platform-tools`, `emulator` |
| M0-06 | Licenças aceitas | `Test-Path "$env:ANDROID_HOME\licenses\android-sdk-license"` | `True` (após `--licenses` responder "y") |
| M0-07 | AVD existente utilizável | `avdmanager.bat list avd`; `adb devices`; `adb shell getprop sys.boot_completed` | AVD `televault` API 35 listado; device `device`; boot `1` |
| M0-08 | `local.properties` fora do git | `git -C 'G:\projetos\wattflow' check-ignore android/local.properties`; `git status --porcelain` | Caminho ignorado impresso; status sem `local.properties` nem keystore |
| M0-09 | Wrapper sobe na JVM 17 | `Set-Location android; .\gradlew.bat --version` | Gradle 8.11.1, JVM 17.x |
| M0-10 | Scaffold vazio compila (spike §2.2) | `.\gradlew.bat :app:assembleDevDebug :app:testDevDebugUnitTest` | BUILD SUCCESSFUL com a tabela de versões pinada (ou ajuste registrado só no catálogo) |
| M0-11 | APK instala e abre no emulador | `adb install -r app\build\outputs\apk\dev\debug\app-dev-debug.apk`; abrir pelo ícone | Instala sem erro de assinatura/pacote; tela inicial do scaffold visível |
| M0-12 | Backend descartável saudável | `curl.exe -f http://127.0.0.1:3000/api/health` (§4.1) | HTTP 200, `status: healthy`, com `DISABLE_LOCAL_CRON=true` |
| M0-13 | Fixture no ar e reversível | `node e2e/fixtures/android-proxy.mjs`; `adb reverse tcp:3000 tcp:3001`; `adb reverse --list` (§4.3–4.4) | Proxy escuta em `127.0.0.1:3001`; mapa `tcp:3000 tcp:3001` visível; restauração executada ao fim |
| M0-14 | Nenhum segredo vazou para o repo | `git status --porcelain`; buscar `*.jks|key.properties|google-services.json` no `git ls-files` | Nenhum dos três versionado; `.gitignore` já os cobre (§2.4) antes de qualquer chave existir |

**Critério de saída do M0:** M0-02…M0-11 verdes provam "dá para compilar, testar na JVM, instalar e abrir no emulador existente"; M0-12…M0-13 provam "há backend descartável e fixture seguros para desenvolver contra". Login com sessão nativa (Bearer) e controle físico só com fixture são critérios do marco (c) da QA (`plano-qa-certifier.md:115`), explicitamente fora do M0 — fechá-los aqui exigiria a F1 de backend (§4.6) e misturaria toolchain com contrato.

**Ordem de trabalho após o M0 (ponteiro, sem detalhar telas):** (1) spike Gradle registrado no catálogo (§2.2); (2) job `unit` da §3.2 verde em PR; (3) F1 de backend (Bearer/FCM) com o job `contract` da §3.1; (4) scaffold de telas MVP consumindo a fixture §4.4 com o job `instrumented` (§3.3) como evidência — exatamente os gates G2–G6 que a QA exige para o marco (c) (`plano-qa-certifier.md:151`).

---

## Apêndice — Decisões travadas por este plano

1. **Máquina:** JDK 17 Temurin (winget em escopo de usuário ou ZIP em pasta de usuário, §1.1), `JAVA_HOME`/`ANDROID_HOME` de usuário, Platform 36 sobre o SDK existente, AVD `televault` API 35 reutilizado, `adb` do SDK primeiro no PATH.
2. **Build:** AGP 8.9.2 + Kotlin 2.0.21 + Compose Compiler 2.0.21 + BOM 2024.10.01, Gradle 8.11.1 mantido, `compileSdk 36`/`targetSdk 35`/`minSdk 23`, monomódulo `:app`, catálogo único de versões, flavors `dev`/`staging`/`prod` com o validador `httpsOrigin` reaproveitado, R8 com keeps só provados, release sem assinatura fora do job de release.
3. **CI:** `unit` como gate de PR (lint+JVM+builds, sem segredos), `contract` em workflow próprio para mudanças de backend, `instrumented` noturno/dispatch/label em emulador API 35 com KVM, `release` manual com Environment `production` como único consumidor do keystore.
4. **Ambientes:** Postgres/backend descartáveis em loopback via container avulso + worktree sem `.env`, conta sintética, proxy fixture 3001 com `adb reverse` 3000↔3001, flags `DISABLE_LOCAL_CRON=true`/`ALLOW_PUBLIC_REGISTRATION=true` — produção fora de qualquer teste até a F1.
