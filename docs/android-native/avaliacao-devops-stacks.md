# Avaliação DevOps — Stack Android Nativa (Flutter vs Kotlin/Jetpack Compose)

- **Papel:** PipelineForge (DevOps Engineer) — avaliação de build, CI, distribuição e backend mobile
- **Escopo desta fase:** auditoria, inventário e plano. Nenhum código de produção foi corrigido, nenhum app Android foi implementado, nenhum commit/PR foi feito e nada foi instalado.
- **Repo auditado:** `G:\projetos\wattflow` — Next.js 15 + React 19 + TypeScript + Prisma/PostgreSQL (`package.json:24`, `package.json:26`, `package.json:20`)
- **Estado atual do Android:** invólucro TWA (Trusted Web Activity) sobre a PWA, não um app nativo (ver seção 2.4)
- **Evidência:** toda afirmação estrutural usa o formato `arquivo:linha`.

## 0. Segurança desta auditoria (cumprida)

- A nota "Credenciais EcoFlow (PROD)" **não foi lida, impressa nem copiada**.
- A API real da EcoFlow e nenhum serviço de produção foram chamados.
- O `.env` real **não foi lido**. De `.env.example` foram extraídos apenas os nomes das variáveis, sem valores.
- A leitura limitou-se a código, docs, workflows, Dockerfiles e ao proxy/fixtures locais de teste já documentados (`e2e/fixtures/android-proxy.mjs`).

## Resumo executivo

1. **A máquina local não compila Android hoje, em nenhuma das duas stacks.** Não há JDK (`java`/`javac` ausentes), não há Flutter/Dart, não há Gradle global, e `JAVA_HOME`/`ANDROID_HOME`/`ANDROID_SDK_ROOT` estão vazias. O que existe é o Android SDK em disco (platform android-35, build-tools 34/35, imagem google_apis x86_64) e um emulador Android 15 (API 35, AVD `televault`) rodando. Esse SDK bastou para o smoke da TWA, mas sem JDK nem a Platform 36 exigida pelo build atual (`android/app/build.gradle:28`), nenhum `assembleDebug`/`flutter build` roda ainda.
2. **Para este projeto, Kotlin + Jetpack Compose é a recomendação DevOps**, por reaproveitar o que já existe e é versionado: Gradle Wrapper 8.11.1 com SHA-256 fixado (`android/gradle/wrapper/gradle-wrapper.properties:3`), AGP 8.9.2 (`android/app/build.gradle:5`), o padrão de origem por variante (`android/app/build.gradle:45`) e o AVD/SDK locais. Flutter só se justifica se iOS/desktop entrarem no roadmap como requisito explícito — hipótese que hoje não consta no objetivo ("app Android NATIVO").
3. **O backend não está pronto para um cliente nativo sem ajustes.** A autenticação é exclusivamente por cookie `HttpOnly` com proteção CSRF por `Origin`/`Host`; não há suporte a `Authorization: Bearer`, não há CORS e não há tokens mobile. O push atual é Web Push/VAPID de navegador — inútil em app nativo; o caminho é FCM HTTP v1 com um novo registro de tokens por dispositivo. SSE e exportação já funcionam por HTTPS e são reaproveitáveis, desde que a autenticação mobile seja resolvida.
4. **Ordem de implantação:** primeiro os ajustes de backend atrás de contrato de testes (Bearer + refresh/revogação, política CSRF, registro FCM), depois o scaffold do app, depois o pipeline Android em CI com emulador. Detalhes nas seções 5 e 6.

---

## 1. Toolchain local — resultado real do terminal

Verificação executada nesta máquina, sem instalar nada. Onde o comando falhou, a ausência foi confirmada por uma segunda rota independente (`Get-Command`, `where.exe`, caminhos padrão em disco e variáveis de ambiente em escopo de usuário/máquina/registro).

### 1.1 Comandos pedidos

| Comando | Resultado real |
| --- | --- |
| `java -version` | **Não encontrado** — "O termo 'java' não é reconhecido..." |
| `javac -version` | **Não encontrado** — idem |
| `flutter --version` | **Não encontrado** — idem |
| `dart --version` | **Não encontrado** — idem |
| `gradle --version` (global) | **Não encontrado** — idem; existe apenas o Wrapper do repo (§2.4) |
| `adb version` (PATH) | `Android Debug Bridge version 1.0.41`, `Version 37.0.0-14910828`, em `C:\ProgramData\chocolatey\lib\scrcpy\tools\adb.exe` (via Chocolatey/scrcpy) |
| `adb version` (SDK) | `Version 37.0.3-16887417`, em `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe` — **segundo adb, versão diferente da do PATH** |
| `sdkmanager` / `avdmanager` / `emulator` (PATH) | Não encontrados no PATH; existem como `.bat`/`.exe` dentro do SDK, mas `sdkmanager`/`avdmanager` exigem JDK e falham sem ele |

### 1.2 Variáveis de ambiente

| Variável | Valor nesta sessão | Registro (User/Machine) |
| --- | --- | --- |
| `JAVA_HOME` | vazia | vazia |
| `ANDROID_HOME` | vazia | vazia |
| `ANDROID_SDK_ROOT` | vazia | vazia |

O PATH também não contém entradas de Java, Android SDK ou Flutter. Ou seja: mesmo o SDK existente não é referenciado pelo ambiente.

### 1.3 O que existe em disco (segunda rota de verificação)

SDK presente em `C:\Users\admin\AppData\Local\Android\Sdk` com:

- `platforms\android-35` (única platform instalada)
- `build-tools\34.0.0` e `build-tools\35.0.0`
- `system-images\android-35\google_apis\x86_64`
- `cmdline-tools\latest\bin\` com `sdkmanager.bat`, `avdmanager.bat`, `apkanalyzer.bat`, `lint.bat` etc.
- `emulator\emulator.exe` — `Android emulator version 37.3.10.0 (build_id 16970787)`
- `platform-tools\adb.exe` (versão acima)
- pasta `licenses\` presente

Ausentes em todos os caminhos padrão verificados (`Program Files\Java`, `Program Files\Eclipse Adoptium`, Android Studio e seu JBR embutido, `C:\Program Files\Android`, `%USERPROFILE%\.jdks`, scoop/chocolatey Temurin/OpenJDK, `C:\flutter`, `C:\tools\flutter`, `C:\src\flutter`, `D:\flutter`, `C:\dev\flutter`): **nenhum JDK e nenhum Flutter/Dart instalados**.

Contexto da máquina (para o pipeline atual): `node v24.22.3`, `npm 11.19.1`, `docker 29.10.1`, `git 2.51.0.windows.1` — stack web/container viável localmente; builds Android, não.

### 1.4 Dispositivos e emuladores

```
$ adb devices -l
List of devices attached
emulator-5554          device product:sdk_gphone64_x86_64 model:sdk_gphone64_x86_64 device:emu64xa transport_id:14
```

`getprop` do dispositivo: `ro.build.version.release=15`, `ro.build.version.sdk=35`, `ro.product.model=sdk_gphone64_x86_64`, `ro.product.brand=google`, `ro.kernel.qemu=1`, `ro.boot.qemu.avd_name=televault`. Pasta `%USERPROFILE%\.android\avd` contém `televault.avd`/`televault.ini`. Nenhum dispositivo físico conectado.

### 1.5 Leitura DevOps do §1

- **Pronto hoje:** emulação e smoke (AVD API 35 rodando, adb funcional, SDK com build-tools 35.0.0 que casa com `android/app/build.gradle:29`).
- **Bloqueante comum às duas stacks:** instalar JDK 17 (requisito já documentado em `android/README.md:22`) e definir `JAVA_HOME`/`ANDROID_HOME`. Sem isso, nem Gradle Wrapper nem Flutter compilam.
- **Bloqueante específico do build atual:** `compileSdk 36` (`android/app/build.gradle:28`) contra apenas `android-35` instalado. Com JDK, o próximo erro seria a Platform 36 ausente (instalável via `sdkmanager`, que por sua vez exige o JDK).
- **Flutter exigiria ainda** o download completo do Flutter SDK + Dart (ausente em disco). Kotlin exigiria apenas o JDK sobre o SDK que já existe.
- Não foi instalado nada nesta fase, conforme instruído. A instalação do JDK 17 + Platform 36 é o passo zero da seção 6.

---

## 2. Inventário do estado atual (build, CI, Docker, Android)

### 2.1 GitHub Actions — web (`ci.yml`) e deploy (`deploy.yml`)

`.github/workflows` contém exatamente dois arquivos: `ci.yml` e `deploy.yml`.

**`ci.yml` (job único `test`, `ubuntu-latest`, `.github/workflows/ci.yml:17`):**

- Gatilhos: `push` e `pull_request` para `main`/`develop` (`.github/workflows/ci.yml:3`).
- `permissions: contents: read` (`.github/workflows/ci.yml:9`) e cancelamento de execuções concorrentes da mesma ref (`.github/workflows/ci.yml:12`).
- Segredos **falsos de CI**, nunca de produção — padrão correto a manter: `DATABASE_URL` `postgresql://user:pass@localhost:5432/wattflow`, `ENCRYPTION_KEY`/`AUTH_SECRET`/`CRON_SECRET_TOKEN` sintéticos (`.github/workflows/ci.yml:21`).
- Passos: `actions/checkout@v4` → `actions/setup-node@v4` com Node 20 e cache npm (`.github/workflows/ci.yml:31`) → `npm ci` → `prisma generate` → `npx tsc --noEmit` → `npx vitest run --coverage` → upload de coverage por 14 dias (`.github/workflows/ci.yml:49`).
- **Lacunas relevantes para o mobile:** não roda `next lint` (existe o script em `package.json:10`, mas o CI não o chama), não roda `npm run build`, não roda E2E (Playwright existe em `package.json:14`), não constrói o Dockerfile e **não há nenhum job Android** (nem um `assembleDebug` de smoke da TWA atual).

**`deploy.yml` (job único `deploy`, `.github/workflows/deploy.yml:17`):**

- Gatilhos: `push` em `main` e `workflow_dispatch` (`.github/workflows/deploy.yml:3`); concorrência `production-deploy` sem cancelar em andamento (`.github/workflows/deploy.yml:13`).
- Deploy por SSH via `appleboy/ssh-action` fixado por SHA (`.github/workflows/deploy.yml:23`), com segredos `VPS_*` (`.github/workflows/deploy.yml:25`).
- No VPS: `git reset --hard origin/main`, exigência do `.env` **já existente no servidor** com `chmod 600` (`.github/workflows/deploy.yml:60`), `docker compose build app` + `docker compose up -d --wait` (`.github/workflows/deploy.yml:67`), `docker image prune -f` e `docker compose ps`.
- O workflow de deploy **não roda a suíte de testes** — ele pressupõe que o commit em `main` já passou no `ci.yml`. Não há job de rollback automático nem smoke HTTP pós-deploy além do `--wait` do Compose (que depende do healthcheck da seção 2.2).
- Conclusão para o futuro pipeline mobile: o padrão "segredos de produção só no job de deploy, nunca em PR/teste" já está correto e deve ser estendido ao keystore (seção 6.3). Falta apenas um job Android de PR que **não** toque em produção.

### 2.2 Dockerfile e docker-compose.yml

**`Dockerfile` — multi-stage, Node 20 Alpine:**

- `deps`: `npm ci` + montagem de um `prisma-cli` enxuto copiando só as dependências do Prisma (`Dockerfile:12`).
- `builder`: `prisma generate` + `npm run build` com saída standalone (`Dockerfile:22`, combinando com `next.config.js:40`).
- `runner`: usuário não-root `nextjs` uid/gid 1001 (`Dockerfile:48`), `USER nextjs` (`Dockerfile:66`), `ENTRYPOINT docker-entrypoint.sh` + `CMD node server.js` (`Dockerfile:71`).
- Pontos fortes para reuso no futuro: imagem final leve, não-root, healthcheck por `curl` no compose.

**`docker-compose.yml` — três serviços na rede isolada `wattflow_isolated_net`:**

- `postgres:16-alpine` **sem porta no host** (só rede interna), senha obrigatória via ambiente, `pg_isready` como healthcheck (`docker-compose.yml:5`).
- `app`: build do `Dockerfile`, `read_only: true`, `cap_drop: ALL`, publicado **somente em loopback** `127.0.0.1:3050` (`docker-compose.yml:45`), healthcheck `curl -f http://localhost:3000/api/health` (`docker-compose.yml:83`), limites de CPU/memória (`docker-compose.yml:89`).
- `cron-scheduler` (Alpine): a cada `WATCHDOG_INTERVAL_SECONDS` (padrão 300) chama `GET /api/mqtt-stream` com `Authorization: Bearer $CRON_SECRET_TOKEN` (`docker-compose.yml:98`) — ou seja, hoje o único Bearer do sistema é esse token interno de cron, **não** um token de usuário mobile (ver §4.1).
- Variáveis do serviço `app` (`docker-compose.yml:70`): `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET_TOKEN`, `TRUST_PROXY=true` etc. **Não há nenhuma variável de push mobile (FCM) nem `VAPID_*`** — ver achado no §4.3.

### 2.3 Rotas de API existentes (superfície que o app nativo consumiria)

37 rotas em `src/pages/api/**` (excl. testes), entre elas: `auth/login`, `auth/login-2fa`, `auth/me`, `auth/logout`, `auth/register`, `auth/2fa`, `auth/change-password`, `auth/profile`, `auth/passkey`, `auth/sessions`; `telemetry/stream`; `dashboard-status`; `statistics`, `statistics/history`, `statistics/export`, `statistics/aggregates`; `reports/export`; `battery/health`; `finance/payback`; `automations`, `appliances`; `settings`, `devices/discover`; `storm-mode`, `tariff/status`, `weather/forecast`, `test-control`, `test-notification`; `push/public-key`, `push/subscribe`, `push/send-test`, `push/test`; `health`, `sync`, `mqtt-stream`, `cron/daily-report`, `cron/telemetry-rollup`. O inventário rota→API já está documentado em `android/README.md:5`. **Nenhuma rota é específica de mobile** (sem prefixo `/mobile`, sem versão de API).

### 2.4 O `android/` atual é TWA, não app nativo

- `android/settings.gradle:9`: repositórios `google()`/`mavenCentral()` com `FAIL_ON_PROJECT_REPOS` — política correta a preservar num projeto Kotlin futuro.
- `android/app/build.gradle:5`: AGP `8.9.2`; `:28` `compileSdk 36`; `:29` `buildToolsVersion '35.0.0'`; `:33` `minSdk 23`; `:34` `targetSdk 35`; `:35` `versionCode 1`; `:40` sufixo `.debug` no debug.
- **Não há `signingConfig` nenhum** (busca por `signingConfig|keystore|keyAlias|storeFile` em `android/`: zero ocorrências). Release sem assinatura é o comportamento documentado: "O APK e o AAB saem sem assinatura" (`android/README.md:59`) — confirmar por `apksigner` no §6.3.
- Origem por variante com fail-fast: release **exige** `-PwattflowCanonicalOrigin` HTTPS válida ou o Gradle lança `GradleException` (`android/app/build.gradle:45`); debug aceita `-PwattflowDebugOrigin` e cai para `http://127.0.0.1:3000/` (`android/app/build.gradle:66`). Esse padrão é diretamente reaproveitável como `baseUrl` por *flavor* no app nativo.
- Dependência única: `com.google.androidbrowserhelper:androidbrowserhelper:2.6.2` (`android/app/build.gradle:76`).
- Wrapper: Gradle `8.11.1-bin` com `distributionSha256Sum` fixado e `validateDistributionUrl=true` (`android/gradle/wrapper/gradle-wrapper.properties:3`) — cadeia de suprimento boa; manter igual ou superior no projeto nativo.
- `WattFlowActivity.java` tem 11 linhas: estende `LauncherActivity` da TWA e só devolve `R.string.wattflow_url` (`android/app/src/main/java/app/wattflow/android/WattFlowActivity.java:6`). O manifesto declara a TWA com fallback para Custom Tab (`android/app/src/main/AndroidManifest.xml:10`), `allowBackup=false` (`android/app/src/main/AndroidManifest.xml:4`) e **nenhuma permissão** (sem `INTERNET` explícita — a do Browser Helper —, sem `POST_NOTIFICATIONS`, sem geolocalização própria).
- `.gitignore` do Android cobre apenas `.gradle/`, `build/` e `local.properties` (`android/.gitignore:1`). O `.gitignore` raiz cobre `.env*` (exceto `.env.example`) em `.gitignore:12`, mas **nenhum dos dois ignora `*.jks`, `*.keystore`, `key.properties` ou `google-services.json`** — lacuna a fechar **antes** de criar qualquer keystore (§6.3).
- Lição do smoke já executado: sessão de 30 dias via cookie persistente sobrevive ao `force-stop` apenas após gravação em lote do Chromium (~51 s vs ~1,75 s) (`android/README.md:91`) — evidência empírica de que cookie de navegador como mecanismo de sessão mobile é frágil; reforça a recomendação de token no §4.1.

---

## 3. Flutter vs Kotlin + Jetpack Compose — visão de build/CI/distribuição

Escopo desta comparação: o que muda no pipeline e na distribuição **para este projeto** (Android-only, backend HTTP existente, time hoje em TypeScript/React). Tempos e tamanhos sem protótipo são **estimativas de ordem de grandeza** e devem ser medidos no spike da seção 6 — não são promessas.

| Dimensão | Kotlin + Jetpack Compose | Flutter (Dart) |
| --- | --- | --- |
| Pré-requisito local novo | JDK 17 sobre o SDK que já existe (§1.3) | JDK 17 **mais** o SDK Flutter/Dart completo (ausente) |
| Reuso do `android/` atual | Evolui o projeto: mesmo Wrapper/AGP (`android/app/build.gradle:5`), mesmo padrão de origem/flavor (`android/app/build.gradle:45`) | Gera um **novo** `android/` do Flutter; o atual vira projeto separado a aposentar |
| Build debug incremental | Minutos na primeira vez; dezenas de segundos incrementais com daemon quente | Minutos na primeira vez; *hot reload* em segundos (vantagem real em iteração de UI) |
| Build release em CI frio | Tipicamente o mais lento dos dois (javac + Compose Compiler + R8) | Tipicamente alguns minutos a menos (AOT Dart + Gradle do Android embutido), mas baixa o cache do SDK Flutter |
| Cache em CI | Cache Gradle (`gradle/actions/setup-gradle`) madura e eficaz | Cache dupla: pub-cache **e** Gradle; ganho menor por runner efêmero |
| Testes sem emulador | JUnit unitários + Robolectric (JVM) | `flutter test` de widget/unitário roda em VM Dart, rápido e sem emulador |
| Testes com emulador em CI | Igual dos dois lados: runner `ubuntu` com KVM, action de emulador (API 35/36 `google_apis` x86_64), boot de 2–6 min | Idem; o emulador é do Android SDK, não do Flutter |
| Tamanho do AAB | Menor para app Android-only: sem engine gráfica extra; R8/`shrinkResources` enxuga | Carrega a engine Flutter fixa por ABI; previsível, mas há um piso maior mesmo num app simples. Medir com `bundletool`/analisador no spike |
| Assinatura / keystore | `signingConfigs` no Gradle + secret no CI (§6.3) | Mesmo modelo: `key.properties` fora do repo + secrets no CI. Nenhuma vantagem de um lado |
| Play Console / rollout | AAB, *staged rollout*, tracks interna/fechada — idêntico | Idêntico |
| Atualização de código sem nova versão na loja | Não há canal oficial; qualquer mudança exige novo AAB | Idem (soluções de *code push* de terceiros ficam fora do escopo até avaliação de segurança própria) |
| Push nativo (FCM) | SDK Firebase Android direto, sem camada de plugin | `firebase_messaging` (plugin oficial), maduro, mas adiciona manutenção de plugin/versões |
| SSE em tempo real | OkHttp SSE ou cliente HTTP com *streaming* de linhas, direto na plataforma | Plugin de *event source*/HTTP streaming; viável, com um intermediário a mais |
| Risco de plataforma | Nenhum para Android: é a stack de referência do Android 15 já emulado aqui (§1.4) | Baixo, mas APIs Android muito novas (permissões, *background*) chegam via plugin com atraso |

### 3.1 Leitura DevOps para o WattFlow

- **O custo de CI é dominado pelo emulador, não pela linguagem.** Nos dois casos o job instrumentado precisa de KVM no `ubuntu-latest`, boot do AVD API 35/36 e instalação do artefato — esse job deve ser noturno ou por PR apenas no que muda em telas/fluxos. A diferença real entre stacks em CI está no job rápido (lint + testes JVM/VM + build sem assinatura), onde ambos cabem em poucos minutos com cache.
- **O gargalo local imediato é o mesmo (JDK 17 ausente, §1.5)**; o segundo gargalo só existe no Flutter (SDK inteiro ausente, §1.3). Para a pessoa que for desenvolver nesta máquina, Kotlin destrava com **uma** instalação; Flutter, com duas.
- **A continuidade do `applicationId`** (`app.wattflow.android`, `android/app/build.gradle:32`) importa para a loja e para o Digital Asset Links já documentado (`android/README.md:63`): manter o mesmo id no app nativo permite tratar TWA e nativo como substitutos na mesma track, sem cadastro duplicado. As duas stacks permitem isso; Kotlin torna a migração menos traumática porque o projeto Gradle pode evoluir no mesmo lugar.
- **Veredito (condicional):** adotar **Kotlin + Jetpack Compose**, salvo se surgir um requisito explícito e datado de iOS/desktop — caso em que Flutter passa a compensar o custo extra de toolchain e de AAB. Registrar a decisão e o spike de medição (tempo de build frio/quente e tamanho do AAB nas duas, se o spike comparativo for feito) antes de scaffold definitivo (§6, fase 1).

---

## 4. Backend para o app nativo — o que falta

As 37 rotas em `src/pages/api` (§2.3) foram pensadas para o navegador. Um cliente HTTP nativo (OkHttp/Retrofit em Kotlin, `http`/Dio em Flutter) **não tem SOP (same-origin policy), não tem `EventSource` e não tem Web Push** — três pressupostos embutidos no backend atual. A avaliação abaixo separa o que já serve do que precisa mudar.

### 4.1 Autenticação: cookie de sessão não basta — é preciso um modo token mobile

**Como é hoje (evidência):**

- A sessão vive **somente** no cookie `wattflow_session` (`src/infrastructure/auth/sessionHelper.ts:9`). A extração lê apenas o header `Cookie` (`src/infrastructure/auth/sessionHelper.ts:150`); busca por `authorization`/`Bearer` em `src/infrastructure/auth/sessionHelper.ts` e em `src/pages/api/auth/**` retornou **zero** ocorrências (o único Bearer do sistema é o `CRON_SECRET_TOKEN` interno, `docker-compose.yml:98`).
- O cookie é `HttpOnly; SameSite=Lax` e `Secure` só em produção (`src/infrastructure/auth/sessionHelper.ts:313`), com validade de 30 dias no modo "manter conectado" ou 24 h no curto (`src/infrastructure/auth/sessionHelper.ts:10`, `src/pages/api/auth/login.ts:98`).
- Há revogação de verdade: `tokenVersion` conferido a cada request (`src/infrastructure/auth/sessionHelper.ts:188`) e registro `Session` com `jti` único, `revokedAt`/`expiresAt` (`prisma/schema.prisma:32`), incluindo renovação deslizante em `GET /api/auth/me` (`src/pages/api/auth/me.ts:77`). O login com 2FA emite um `challengeToken` de 5 min em vez de sessão (`src/pages/api/auth/login.ts:156`).
- **Proteção CSRF por origem:** toda mutação autenticada por cookie exige `Origin`/`Referer` com host igual ao `Host` esperado e rejeita `Sec-Fetch-Site` cross-site (`src/infrastructure/auth/sessionHelper.ts:43`, com 403 em `src/infrastructure/auth/sessionHelper.ts:83`). Busca por `Access-Control`/CORS em `src/` e `next.config.js`: **zero** ocorrências.
- Rate limit de login por IP (20/15 min) e por conta (5/15 min) antes mesmo de conferir a senha (`src/pages/api/auth/login.ts:29`, `src/pages/api/auth/login.ts:63`, `src/pages/api/auth/login.ts:116`).

**Por que o cookie "funciona mas não serve" num app nativo:**

1. Um cliente nativo **consegue** guardar o `Set-Cookie` (cookie jar) e reenviá-lo, e para `GET`s isso até funciona. Mas toda **mutação** esbarra na checagem de `Origin`: o cliente teria de forjar `Origin: https://<host-da-api>` idêntico ao `Host` — comportamento frágil, que acopla o app a um detalhe pensado para navegador e que some se qualquer proxy normalizar headers.
2. Não há renovação silenciosa desenhada para cliente: a renovação deslizante acontece como efeito colateral de `GET /api/auth/me` (`src/pages/api/auth/me.ts:82`). Um app que só chama comandos ficaria sem janela de refresh.
3. O stream SSE (§4.2) e downloads (§4.4) com cookie exigem cookie jar em clientes de streaming/download separados do cliente principal — cada biblioteca nova é uma chance de perder a sessão.
4. A evidência do smoke TWA (§2.4, `android/README.md:91`) mostra até o cookie do **navegador** sendo traiçoeiro; num processo nativo, o cookie jar é responsabilidade do app.

**Recomendação (modo dual, sem quebrar a web):**

- Aceitar, em `extractSessionWithMetaFromRequest` (`src/infrastructure/auth/sessionHelper.ts:146`), **também** `Authorization: Bearer <token>` como alternativa ao cookie, mantendo cookie para o navegador. O token mobile reutiliza a infraestrutura existente: mesmo `AuthenticationTokenService`/`AUTH_SECRET`, mesmo `jti` na `Session` (`prisma/schema.prisma:32`) e a mesma revogação por `tokenVersion`/`revokedAt` — ou seja, "sair de todos os dispositivos" continua funcionando para web e app.
- Emitir **par access/refresh** no login mobile: access curto (15–60 min) + refresh longo (~30 dias, alinhado à sessão persistente atual) com **rotação a cada uso** e endpoint de refresh/logout dedicado; o `challengeToken` de 2FA (§4.1) continua existindo entre senha e emissão do par.
- **Política CSRF assimétrica:** isenção de `Origin` **somente** para requests autenticados por Bearer (token não é ambient credential, logo não é vetor de CSRF); requests por cookie mantêm a exigência atual (`src/infrastructure/auth/sessionHelper.ts:43`). Testar os dois lados: Bearer sem `Origin` passa; cookie sem `Origin` continua 403.
- No app: guardar o refresh no Keystore do Android (Kotlin) / armazenamento seguro equivalente (Flutter) — nunca em preferências em texto claro — e access token só em memória.
- Não é preciso CORS para cliente nativo que fala direto com a API (CORS é regra de navegador). CORS só entraria se um WebView com origem distinta lesse a API — fora do desenho atual.

### 4.2 SSE (`telemetry/stream`) — reaproveitável, com ressalvas de cliente

**Como é hoje:**

- `GET /api/telemetry/stream` exige sessão por cookie (`src/pages/api/telemetry/stream.ts:29`, 401 em `src/pages/api/telemetry/stream.ts:44`) e responde `text/event-stream` com `Cache-Control: no-cache, no-transform`, `Connection: keep-alive` e `X-Accel-Buffering: no` para proxies (`src/pages/api/telemetry/stream.ts:66`).
- Cada conexão recebe primeiro um snapshot (`event: telemetry`, `src/pages/api/telemetry/stream.ts:95`), depois eventos ao vivo por assinatura (`src/pages/api/telemetry/stream.ts:98`), com heartbeat `: keep-alive` a cada 15 s (`src/pages/api/telemetry/stream.ts:121`) e limpeza de timers/assinatura no `close` (`src/pages/api/telemetry/stream.ts:141`). **Não há campo `id:`/Last-Event-ID**: a recuperação após queda é pelo novo snapshot inicial — desenho simples e suficiente para telemetria.
- O cliente web já implementa o contrato que o nativo deve espelhar: `EventSource` para `stream` com fallback de polling a `dashboard-status` a cada 5 s (`src/hooks/useLiveTelemetry.ts:85`), backoff exponencial 2 s→15 s com jitter na reconexão (`src/hooks/useLiveTelemetry.ts:319`) e estados `LIVE/POLLING/RECONNECTING/OFFLINE` (`src/hooks/useLiveTelemetry.ts:3`).
- O serviço de stream é um singleton em memória (`EcoFlowMqttStreamService.getInstance()`, `src/pages/api/telemetry/stream.ts:75`): hoje a app roda num único container (`docker-compose.yml:45`), mas essa é a primeira coisa a revisitar se um dia houver réplicas — SSE longo por trás de balanceador exige afinidade ou barramento externo.

**Para o app nativo:**

- Android não tem `EventSource` de plataforma: usar cliente HTTP com leitura incremental de linhas (`text/event-stream`) — no Kotlin, OkHttp (com ou sem `okhttp-sse`); no Flutter, um pacote de SSE/HTTP streaming. **Com o Bearer do §4.1**, esse cliente envia o header de autorização que o `EventSource` web não consegue enviar — vantagem concreta do modo token.
- Manter a conexão **somente em primeiro plano**: o SO vai matar o socket em background de qualquer forma; o desenho correto é reconectar ao voltar à tela, mostrando o estado de conexão como a web já faz (`POLLING`/`RECONNECTING`). Não prometer telemetria ao vivo com o app fechado — isso é papel do push (§4.3).
- Replicar no cliente o fallback já existente: se o stream cair, polling de `dashboard-status` a cada ~5 s até o stream voltar. O proxy de teste atual já exercita exatamente essa sequência (stream fecha em 6 s → polling mostra o estado intermediário → stream recupera), conforme `android/README.md:47` — reusar esse roteiro como teste de aceitação do cliente nativo.
- Validar em staging que o proxy reverso da VPS não buffera nem corta conexões longas (timeout de leitura normalmente ≥ 60–120 s; o heartbeat de 15 s ajuda). O header `X-Accel-Buffering: no` (`src/pages/api/telemetry/stream.ts:69`) cobre Nginx; outros proxies precisam de confirmação operacional (GitOps), sem credenciais nesta fase.

### 4.3 Push: Web Push atual não serve em app nativo — caminho é FCM

**Como é hoje:**

- O canal "push" é **Web Push de navegador (VAPID/RFC 8292)**: dependência `web-push` (`package.json:28`), serviço `WebPushService` que lê `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT` ou gera chaves efêmeras em memória (`src/infrastructure/notifications/WebPushService.ts:55`), payload com `TTL` de 1 h e urgência por tipo de alerta (`src/infrastructure/notifications/WebPushService.ts:204`) e limpeza de inscrições mortas em 404/410 (`src/infrastructure/notifications/WebPushService.ts:219`).
- A inscrição é um objeto de navegador `{endpoint, keys{p256dh, auth}}` persistido em `WebPushSubscription` (`prisma/schema.prisma:272`) via `POST /api/push/subscribe` (que até permite inscrição anônima por dispositivo, `src/pages/api/push/subscribe.ts:49`) e a chave pública sai de `GET /api/push/public-key` (`src/pages/api/push/public-key.ts:41`).
- O disparo já é **multi-canal com deduplicação**: `NotificationDispatcher` distribui para Telegram/WhatsApp/Web Push respeitando a configuração do usuário e uma janela anti-duplicação de 30 s (`src/infrastructure/notifications/NotificationDispatcher.ts:35`, `src/infrastructure/notifications/NotificationDispatcher.ts:163`). Os endpoints `https://fcm.googleapis.com/...` que aparecem nos testes são endpoints de push **de navegador** roteados pelo serviço de push do Chrome — não são tokens FCM de app (`src/infrastructure/notifications/__tests__/WebPushAndAtsNotification.test.ts:110`).
- **Achado operacional:** nenhuma variável `VAPID_*` aparece em `docker-compose.yml:70` (ambiente do serviço `app`) nem nos nomes de `.env.example`. Se o VPS não tiver essas variáveis definidas à mão fora do Compose, o sistema gera um par VAPID novo a cada restart (`src/infrastructure/notifications/WebPushService.ts:63`) e invalida as inscrições existentes. GitOps deve confirmar a **presença** (sem imprimir valores) dessas variáveis no servidor — item P0 da seção 6, mesmo antes do mobile.

**Por que não serve no nativo e qual é o caminho:**

- Um app Android instalado não cria `PushSubscription` de navegador nem tem chaves `p256dh`/`auth`: ele obtém um **token de registro FCM** do SDK Firebase. Web Push e FCM de app são sistemas de inscrição incompatíveis; manter os dois canais é possível (PWA continua recebendo Web Push), mas são registros e despachos distintos.
- Backend necessário: novo modelo de dispositivo (ex.: `MobileDevice`: `userId`, `fcmToken` único, plataforma, `appVersion`, `lastSeenAt`, revogação) + endpoints autenticados por Bearer (§4.1) `POST/DELETE /api/mobile/devices/push-token` (registrar/atualizar token, remover no logout) + ramificação no `NotificationDispatcher` para **FCM HTTP v1** com credencial de conta de serviço **somente no servidor** (secret de CI/VPS, nunca no repo nem no app; o `google-services.json` do app é configuração de projeto, mas deve ser injetado pelo CI, §6.3). Mapear o payload atual (`title`, `message`, `actionState`, `batteryPercentage`, `solarWatts`, `url`, `tag` em `src/infrastructure/notifications/WebPushService.ts:179`) para `notification`+`data` do FCM preserva o contrato dos alertas de ATS.
- Limpeza como hoje: token inválido na resposta do FCM ⇒ revogar/remover o registro, espelhando a limpeza 404/410 do Web Push (`src/infrastructure/notifications/WebPushService.ts:219`). Deduplicação de 30 s (`src/infrastructure/notifications/NotificationDispatcher.ts:35`) deve valer para os dois canais, senão o mesmo alerta chega duplicado em PWA e app.
- No app: Firebase Cloud Messaging + permissão `POST_NOTIFICATIONS` (Android 13+) solicitada no contexto certo, canal de notificação próprio e tratamento em background pelo SO. Nada disso existe no manifesto atual (§2.4).

### 4.4 Exportação de relatórios/download — serve, com três ajustes de cliente

- `GET /api/statistics/export` devolve CSV com `Content-Disposition: attachment` e `Cache-Control: no-store` após validar sessão e parâmetros (`src/pages/api/statistics/export.ts:115`). `GET /api/reports/export` devolve CSV (attachment), "PDF" ou JSON (`src/pages/api/reports/export.ts:110`).
- **Atenção:** o `format=pdf` atual não é PDF — é HTML imprimível com `Content-Type: text/html` em resposta `inline` (`src/pages/api/reports/export.ts:125`). No navegador isso abre para imprimir/salvar; num app nativo o correto é ou gerar PDF de verdade no servidor, ou abrir esse HTML num WebView/`PrintManager` no caminho de compartilhar — decidir antes de prometer "exportar PDF" na UI mobile.
- Ambos os endpoints carregam a janela inteira de logs para agregação em memória antes de responder (`src/pages/api/statistics/export.ts:90`). Para 24 h/7 dias é aceitável; para 365 dias em rede móvel lenta, o cliente precisa de progresso e cancelamento, e o servidor de um teto/timeout explícitos — hoje não há `Content-Length` planejado nem streaming da resposta.
- Lado cliente nativo: baixar com o Bearer (§4.1), respeitar o `filename` do `Content-Disposition`, gravar via `DownloadManager`/MediaStore ou compartilhar via `Intent` (Kotlin) — nunca presumir armazenamento livre. Com cookie, cada um desses caminhos precisaria replicar o cookie jar (§4.1, item 3).
- `Cache-Control: no-store` já está correto nos dois endpoints (`src/pages/api/statistics/export.ts:120`, `src/pages/api/reports/export.ts:25`) e dispensa tratamento de cache no app.

### 4.5 Rate limit 429 + `Retry-After` — contrato já existe; falta o cliente respeitar

- O servidor já responde no formato certo: `sendRateLimitExceeded` grava o header `Retry-After` (segundos) e devolve 429 JSON (`src/infrastructure/security/rateLimiter.ts:187`). O `retryAfterSeconds` é calculado do fim da janela fixa (`src/infrastructure/security/rateLimiter.ts:134`). Vale para login (§4.1), endpoints de push (`src/pages/api/push/subscribe.ts:35`) e demais rotas que usam `checkRateLimit`.
- O proxy de teste já exercita o cenário no cliente: modo `rate-limit` responde 429 com `Retry-After: 30` nos controles sintéticos (`e2e/fixtures/android-proxy.mjs:184`, documentado em `android/README.md:49`). A missão desta fase não precisou de novo teste: o contrato está provado nos dois lados (servidor real + fixture).
- **O que o app nativo deve fazer (especificar como requisito, não como detalhe):** ler `Retry-After` em segundos (com fallback para data HTTP), **não** repetir a chamada antes do prazo, aplicar backoff com jitter nas retentativas, desabilitar/hold no botão de controle enquanto o cooldown estiver ativo e nunca retentar cegamente um `POST` de controle (risco de comando duplicado no ATS) sem idempotência — o cooldown de servidor entre acionamentos já existe como utilitário (`checkCooldown`, `src/infrastructure/security/rateLimiter.ts:159`).
- Limitação a registrar: o rate limiter é um `Map` em memória do processo (`src/infrastructure/security/rateLimiter.ts:15`). Com um único container (`docker-compose.yml:45`) funciona; com réplicas, cada réplica terá seu próprio contador. Se um dia houver escala horizontal, migrar para store compartilhado (ex.: Redis) — fora do escopo mobile inicial, mas anotado para não virar surpresa.

### 4.6 Síntese — lacunas do backend para o mobile

| # | Lacuna | Evidência | O que criar | Bloqueia |
| --- | --- | --- | --- | --- |
| B1 | Auth por cookie + CSRF por `Origin` | `src/infrastructure/auth/sessionHelper.ts:9`, `src/infrastructure/auth/sessionHelper.ts:43` | Bearer em modo dual + par access/refresh com rotação; isenção CSRF só para Bearer | Qualquer mutação nativa confiável |
| B2 | Sem refresh/revogação desenhados para cliente | `src/pages/api/auth/me.ts:77` (renovação só via `/me`) | Endpoints de refresh/logout; revogar `Session` existente (`prisma/schema.prisma:32`) | Sessão longa no app |
| B3 | SSE só por cookie, sem `EventSource` no Android | `src/pages/api/telemetry/stream.ts:29`, `src/hooks/useLiveTelemetry.ts:85` | Cliente HTTP streaming com Bearer + fallback polling já existente | Telemetria ao vivo |
| B4 | Push só Web Push/VAPID de navegador | `src/infrastructure/notifications/WebPushService.ts:55`, `prisma/schema.prisma:272` | Modelo de dispositivo FCM + dispatcher FCM HTTP v1 (segredo só no servidor) | Alertas com app fechado |
| B5 | `VAPID_*` ausentes do Compose/`.env.example` | `docker-compose.yml:70`; nomes em `.env.example` | Confirmar presença no VPS (P0) e declarar as variáveis nos modelos | Push web atual em restart |
| B6 | "PDF" é HTML; export carrega tudo em memória | `src/pages/api/reports/export.ts:125`, `src/pages/api/statistics/export.ts:90` | Decidir PDF real vs WebView; progresso/cancelamento no cliente | Exportação fiel no app |
| B7 | Rate limit em memória por processo | `src/infrastructure/security/rateLimiter.ts:15` | Registrar limitação; store compartilhado só se houver réplicas | Escala horizontal (não o MVP) |
| B8 | Sem versionamento/prefixo mobile na API | inventário §2.3 | Manter `/api/*` atual + adições `/api/mobile/*`; testes de contrato | Evolução sem quebrar web/PWA |

---

## 5. Pipeline futuro proposto

Princípio: **um workflow Android separado**, sem tocar nos jobs web existentes (`ci.yml`, `deploy.yml`, §2.1), com filtros de caminho para não rodar em PRs que só mexem no backend web — e o inverso quando o backend mobile mudar (o job de contrato roda dos dois lados).

### 5.1 Jobs do novo workflow (ex.: `.github/workflows/android.yml`)

| Job | Gatilho | Runner / setup | Faz | Segredos |
| --- | --- | --- | --- | --- |
| `android-unit` (rápido, todo PR) | PR/push com `android/**` ou `mobile/**` | `ubuntu-latest`, JDK 17 (Temurin), SDK, cache Gradle | lint, testes unitários/JVM, `assembleDebug` + `bundleRelease` **sem assinatura** com origem de teste (`*.example`, como já faz `android/README.md:59`) | Nenhum (só placeholders, como `ci.yml:21`) |
| `android-contract` | PR/push que muda `src/pages/api/**` ou o app | `ubuntu-latest`, Node 20 + JDK 17 | Sobe API com banco descartável + `DISABLE_LOCAL_CRON=true` (receita de `android/README.md:37`) e roda testes de contrato do modo Bearer (§4.1) e do `Retry-After` (§4.5) | Dummy de CI, idênticos ao padrão de `ci.yml:21` |
| `android-emulator` (noturno + PR de telas/fluxos) | `schedule`, `workflow_dispatch`, label em PR | `ubuntu-latest` com KVM habilitado, AVD API 35/36 `google_apis` x86_64 | Instala o APK debug, sobe o backend de staging/fixture (proxy atual `e2e/fixtures/android-proxy.mjs`, `android/README.md:43`) e roda o smoke: login sintético → stream SSE → queda → polling → recuperação (`android/README.md:47`); guarda logs/`logcat` como artefato | Nenhum de produção |
| `android-release` (manual, protegido) | `workflow_dispatch` em tag/`main`, GitHub Environment `production` com aprovação | `ubuntu-latest`, JDK 17 | Decodifica o keystore de secret (§6.3), assina o AAB, roda `apksigner verify --print-certs`, publica SHA-256 do artefato e sobe para a track interna da Play | Keystore/senhas + Play — **só aqui** |

Esqueleto ilustrativo do job rápido (Kotlin; no Flutter trocaria o setup por `subosito/flutter-action` **mantendo** o setup-java, §3):

```yaml
name: Android
on:
  pull_request:
    paths: ["android/**", "mobile/**", ".github/workflows/android.yml"]
  push:
    branches: [main, develop]
    paths: ["android/**", "mobile/**", ".github/workflows/android.yml"]
permissions:
  contents: read
jobs:
  unit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with: { distribution: temurin, java-version: "17", cache: gradle }
      - uses: android-actions/setup-android@v3
      - run: ./gradlew :app:testDebugUnitTest :app:lintDebug :app:bundleRelease -PwattflowCanonicalOrigin=https://wattflow-test.example
```

Notas de custo: o job de emulador é o mais lento e instável (§3.1) — por isso noturno/`workflow_dispatch` com retry, nunca gate único de PR; o job rápido é o gate. Artefatos (AAB não assinado de PR, relatórios de lint/teste, `logcat`) com retenção curta (7–14 dias, como o coverage em `ci.yml:58`); AAB **assinado** só no job de release, com retenção restrita (§6.3).

### 5.2 Ambientes — nunca credencial de produção em teste

| Ambiente | Backend | Origem/`baseUrl` do app | Credenciais | Dados |
| --- | --- | --- | --- | --- |
| `dev` (local/emulador) | `npm run dev` + Postgres descartável, `DISABLE_LOCAL_CRON=true`, `ALLOW_PUBLIC_REGISTRATION=true` (`android/README.md:31`) | `http://127.0.0.1:3000/` via `adb reverse` (padrão já existente, `android/app/build.gradle:67`) | Segredos próprios de teste gerados localmente | Conta sintética; EcoFlow/push reais proibidos (`android/README.md:31`) |
| `staging` (CI/emulador) | Mesmo backend descartável em runner efêmero, ou host de homologação HTTPS dedicado | `https://wattflow-test.example` para compile-only (`android/README.md:59`) ou host real de homologação com DAL próprio (`android/README.md:86`) | Secrets do GitHub Environment `staging`, **distintos** de produção | Fixtures do proxy (`android/README.md:41`); telemetria/controle sempre simulados |
| `production` | VPS atual via `deploy.yml` (§2.1), `.env` só no servidor (`deploy.yml:60`) | Origem canônica HTTPS via `-PwattflowCanonicalOrigin` (obrigatória, `android/app/build.gradle:45`) | Somente no job `deploy`/`android-release` (§6.3) | Reais — fora do alcance de qualquer teste automatizado |

Regras que valem para os três: EcoFlow real e credenciais de notificação reais nunca entram em dev/staging (`android/README.md:31`); telemetria e controle de teste passam pelo proxy/fixture com allowlist estática (`android/README.md:45`); `versionCode` monotônico gerado pelo pipeline (nº da execução ou tag) a partir da release — nunca fixo como o `1` atual da TWA (`android/app/build.gradle:35`).

### 5.3 O que **não** muda

- `ci.yml` continua sendo o gate web (§2.1); o novo workflow roda em paralelo e não bloqueia o deploy web exceto nos testes de contrato (§5.1).
- `deploy.yml`/Docker do backend (§2.1, §2.2) continuam como estão; as variáveis novas do backend mobile (Bearer/FCM, §4) entram no `.env` do VPS pelo mesmo caminho manual já usado hoje, com os nomes declarados em `.env.example` e no Compose — fechando o padrão que hoje falta para `VAPID_*` (§4.3, B5).
- Healthchecks atuais (`/api/health`, `docker-compose.yml:83`) passam a ser também o probe de prontidão do staging (§5.2).

---

## 6. Ordem de implantação, segredos e proteção do keystore

### 6.1 Ordem: backend de contrato primeiro, app depois

| Fase | Entrega | Por quê nesta ordem | Gate de saída |
| --- | --- | --- | --- |
| **F0 — P0 operacional** (imediato, sem código novo) | Confirmar presença de `VAPID_*` no VPS sem imprimir valores (§4.3/B5); fechar o `.gitignore` para keystore (§6.3); instalar JDK 17 + Platform 36 na máquina de dev (§1.5) | Destrava push web atual, builds locais e impede o primeiro vazamento de keystore | Checklist registrado; `java -version`/`sdkmanager --list` OK |
| **F1 — Backend mobile** | Modo Bearer dual + access/refresh com rotação e isenção CSRF só-Bearer (§4.1/B1–B2); endpoints de dispositivo FCM + dispatcher (§4.3/B4); contrato 429/Retry-After no cliente só quando o app existir (§4.5) | O app não tem como testar nada sem auth utilizável; tudo atrás de testes Vitest no estilo atual, **sem** tocar no fluxo cookie da web | Testes: Bearer sem `Origin` passa, cookie sem `Origin` segue 403; refresh rotaciona; revogação por `tokenVersion`/`revokedAt` vale nos dois modos; dispatcher FCM com mock |
| **F2 — Scaffold do app** | Projeto nativo (recomendado: Kotlin/Compose, §3.1) evoluindo o `android/` atual, mesmo `applicationId` (`android/app/build.gradle:32`), *flavors* dev/staging/prod espelhando o padrão de origem (`android/app/build.gradle:45`), `allowBackup=false` mantido (`android/app/src/main/AndroidManifest.xml:4`) | Com contrato estável, o app nasce contra stub/fixture (§5.2) sem precisar de produção | `android-unit` verde em PR (§5.1); AAB não assinado de teste publicado como artefato |
| **F3 — Fluxos ao vivo** | SSE em primeiro plano com fallback de polling (§4.2/B3) e export/download (§4.4/B6) contra o proxy de fixtures; decisão e implementação do PDF real ou WebView | São os fluxos com estado; o roteiro de aceitação já existe (`android/README.md:47`) | Smoke em emulador CI: stream → queda → polling → recuperação; download confere `filename`/conteúdo |
| **F4 — Push e release** | Registro de token FCM no login/logout, permissão `POST_NOTIFICATIONS`, alertas de ATS com deduplicação web+app (§4.3); job `android-release` (§6.3) e track interna da Play | Push depende de F1 (Bearer) e de credencial FCM só-servidor; release só depois de F2–F3 verdes | Alerta sintético chega uma única vez por canal; `apksigner verify --print-certs` confere o fingerprint esperado |

O que fica **fora** desta ordem de propósito: passkeys no app (a web hoje retorna 501 ao criar, `android/README.md:11` — Credential Manager é fase posterior), iOS (condição do veredito em §3.1), escala horizontal do rate limiter/SSE (§4.2, §4.5/B7) e qualquer *code push* de terceiros (§3).

### 6.2 Ambientes e segredos (síntese operacional)

- **Repo:** só nomes de variáveis em `.env.example` e placeholders de CI (padrão de `.github/workflows/ci.yml:21`). Segredo nenhum em PR, em log ou em artefato.
- **GitHub Environments:** `staging` (secrets de homologação, sem aprovação) e `production` (aprovador + branch protegida; só `android-release` e o `deploy.yml` web leem daqui — estendendo a separação que o `deploy.yml` já pratica com `VPS_*`, `.github/workflows/deploy.yml:25`).
- **Servidor/VPS:** `.env` existente com `chmod 600` (`.github/workflows/deploy.yml:60`) continua sendo a fonte dos segredos de runtime; variáveis novas (Bearer é derivado de `AUTH_SECRET` já exigido em `docker-compose.yml:77`; FCM é conta de serviço nova) entram nominadas em `.env.example`, no Compose e no VPS ao mesmo tempo — sem repetir a omissão das `VAPID_*` (§4.3/B5).

### 6.3 Proteção do keystore (obrigatório antes da primeira release)

Estado atual: **não há keystore nem `signingConfig`** (§2.4) — ou seja, ainda não há nada para vazar, e essa é a hora de montar a proteção certa:

1. **Fora do repo, por construção:** gerar a *upload key* fora do checkout; adicionar a `.gitignore` **antes** de gerar qualquer arquivo: `*.jks`, `*.keystore`, `key.properties`, `google-services.json` (hoje ausentes — `android/.gitignore:1` cobre só `.gradle/`, `build/` e `local.properties`; `.gitignore:12` cobre `.env*`). Um pre-commit guard simples (padrão `.githooks` já existe no repo) rejeitando esses nomes vale mais que revisão manual.
2. **Só no job de release:** o keystore entra no CI como secret (base64) do GitHub Environment `production`, decodificado para o runner efêmero apenas no job `android-release` (§5.1), com senhas em secrets separados; nada disso em PR, em staging ou em artefato. Builds de PR/staging usam assinatura debug ou ficam sem assinatura, como já acontece hoje (`android/README.md:59`).
3. **Play App Signing ligado:** com ele, a chave de upload pode ser redefinida na Play Console se vazar ou se perder — é a rede de segurança que torna o item 2 suficiente no dia a dia. O fingerprint a publicar em `/.well-known/assetlinks.json` (se TWA e nativo coexistirem) é o do certificado que **assina a distribuição** (`android/README.md:63`), conferido com `apksigner verify --print-certs <apk>` — comando que imprime fingerprint público, nunca senha.
4. **Custódia e backup:** cópia offline criptografada do keystore + senhas fora do GitHub (cofre do responsável), com registro de quem acessa; perda da upload key **com** Play App Signing é recuperável, perda sem ele é perda do `applicationId` (`android/app/build.gradle:32`) e da base instalada. Testar a restauração a partir do backup em F4 antes da primeira publicação externa.
5. **O AAB assinado** sai do job de release direto para a Play (track interna primeiro); se ficar como artefato, retenção curta e acesso restrito ao Environment — ele é a chave de distribuição embalada.

### 6.4 Decisões que esta avaliação deixa registradas

1. **Stack:** Kotlin + Jetpack Compose, salvo requisito explícito de iOS/desktop (§3.1). Spike de tempos/tamanho de AAB antes do scaffold definitivo.
2. **Auth mobile:** Bearer dual com access/refresh rotação sobre a `Session` existente; isenção CSRF só para Bearer (§4.1/B1–B2). Cookie continua para web/PWA.
3. **Push:** FCM HTTP v1 com registro novo de dispositivo, ao lado do Web Push atual; credencial de conta de serviço só no servidor (§4.3/B4). P0 imediato: confirmar `VAPID_*` no VPS (B5).
4. **Pipeline:** workflow Android novo com job rápido como gate, emulador noturno e release manual protegido (§5.1); ambientes dev/staging/prod sem credencial de produção fora do job próprio (§5.2).
5. **Keystore:** fora do repo, só no job de release, com Play App Signing e backup testado (§6.3) — `.gitignore`/guard **antes** de gerar a primeira chave.

---

## Apêndice A — Saídas brutas da §1 (trechos decisivos)

```text
$ java -version; javac -version; flutter --version; dart --version; gradle --version
→ "não é reconhecido como nome de cmdlet..." (CommandNotFoundException) nos cinco casos

$ adb version                → 1.0.41 / Version 37.0.0-14910828 (Chocolatey/scrcpy)
$ <Sdk>\platform-tools\adb.exe version → 1.0.41 / Version 37.0.3-16887417
$ adb devices -l             → emulator-5554 device product:sdk_gphone64_x86_64 ... transport_id:14
$ getprop ro.build.version.release / .sdk / ro.boot.qemu.avd_name → 15 / 35 / televault
$ $env:JAVA_HOME; $env:ANDROID_HOME; $env:ANDROID_SDK_ROOT → (vazias, também no registro)
$ <Sdk>\emulator\emulator.exe -version → Android emulator version 37.3.10.0 (build_id 16970787)
```

## Apêndice B — Arquivos lidos (sem o `.env` real e sem a nota de credenciais)

`.github/workflows/ci.yml`, `.github/workflows/deploy.yml`, `Dockerfile`, `docker-compose.yml`, `package.json`, `next.config.js`, `.gitignore`, `android/.gitignore`, `android/settings.gradle`, `android/gradle.properties`, `android/gradle/wrapper/gradle-wrapper.properties`, `android/app/build.gradle`, `android/app/src/main/AndroidManifest.xml`, `android/app/src/main/java/app/wattflow/android/WattFlowActivity.java`, `android/README.md`, `prisma/schema.prisma` (modelos `User`/`Session`/`WebPushSubscription`), `src/infrastructure/auth/sessionHelper.ts`, `src/pages/api/auth/login.ts`, `src/pages/api/auth/me.ts`, `src/pages/api/telemetry/stream.ts`, `src/hooks/useLiveTelemetry.ts`, `src/infrastructure/notifications/WebPushService.ts`, `src/infrastructure/notifications/NotificationDispatcher.ts`, `src/infrastructure/security/rateLimiter.ts`, `src/pages/api/push/public-key.ts`, `src/pages/api/push/subscribe.ts`, `src/pages/api/statistics/export.ts`, `src/pages/api/reports/export.ts`, trecho de 429 em `e2e/fixtures/android-proxy.mjs`, e os nomes (sem valores) das variáveis em `.env.example`.
