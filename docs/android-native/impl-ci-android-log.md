# Log de implementação — Workflow Android de CI + gates web da Etapa-0 (R4/R6)

- **Papel:** PipelineForge · **Branch:** `feat/android-native` (confirmada por `git branch --show-current`) · **Natureza:** arquivos locais de workflow + este log. **Sem commit, sem push, sem PR, sem tocar código de app.**
- **Fontes:** `.github/workflows/ci.yml`/`deploy.yml` atuais, `plano-build-ci-nativo.md` §3, `certificacao-m1-certifier.md` (R4 = G3 release sem evidência, fail-fast no build de release; R6 = G1/G4/G6-web parciais: `next build`, lint ESLint Etapa-0, coverage re-medida e Playwright sem evidência).
- **Segurança:** nenhum segredo de produção nos arquivos; keystore fora do repo (só secret decodificado no runner do job manual); nenhum `.env` real usado nos testes locais (cópia descartável em `%TEMP%` com env dummy de CI, já removida).

## 1. Arquivos criados/alterados

| Arquivo | Ação | Resumo |
| --- | --- | --- |
| `.github/workflows/android-ci.yml` | **criado** (novo, não rastreado até o commit do GitOps) | Workflow Android com jobs `verify` e `release` (§2) |
| `.github/workflows/ci.yml` | **alterado (mínimo)** | + step `Build (G1)` (`npm run build`) e nome do job; diff de 2 hunks, verificado com `git diff` (§3) |
| `docs/android-native/impl-ci-android-log.md` | **criado** (este arquivo) | Jobs, gatilhos, validação, como testar localmente e limites |

Nenhum arquivo de app (`android/app/src/**`, `src/**`, `prisma/**`) foi tocado nesta missão.

## 2. `android-ci.yml` — gatilhos, jobs e segredos

**Gatilhos** (convenções herdadas de `ci.yml`: `permissions: contents: read`, actions `@v4`, cancelamento de run obsoleta):

- `pull_request` e `push` (`main`, `develop`, `feat/android-native`) com filtro de path `android/**` + o próprio workflow.
- `workflow_dispatch` com input booleano `release` (default `false`): sem marcar, roda só o `verify`; marcando, roda o `release`.

| Job | Condição | Steps decisivos | Segredos |
| --- | --- | --- | --- |
| `verify` | qualquer evento, exceto dispatch com `release=true` | `setup-java@v4` (Temurin 17, `cache: gradle`) → `setup-android@v3` (`platforms;android-36 build-tools;36.0.0 platform-tools`) → `./gradlew lintDevDebug testDevDebugUnitTest assembleDevDebug` → upload de relatórios/APK (`retention-days: 14`, `if: always()`) | **nenhum** |
| `release` | só `workflow_dispatch` com `release=true`; GitHub Environment `production` | guarda fail-fast dos 5 secrets → decodifica keystore para `$RUNNER_TEMP/upload.jks` → `./gradlew bundleProdRelease assembleProdRelease -PwattflowCanonicalOrigin=… -Psigning.*=… -PversionCode=${{ github.run_number }}` → `apksigner verify --print-certs` do APK (só a linha `SHA-256 digest`) → upload AAB/APK/`mapping.txt` → `rm` do keystore (`if: always()`) | `WATTFLOW_CANONICAL_ORIGIN`, `WATTFLOW_UPLOAD_KEYSTORE_B64`, `WATTFLOW_UPLOAD_KEY_ALIAS`, `WATTFLOW_UPLOAD_STORE_PASSWORD`, `WATTFLOW_UPLOAD_KEY_PASSWORD` |

Decisões ligadas ao R4/G3 (fail-fast de release por desenho, como já está no build):

- A origem canônica é **exigida** pelo próprio Gradle para a variante `prod` (`android/app/build.gradle.kts:33`), avaliada preguiçosamente só ao gerar aquela variante (`android/app/build.gradle.kts:139`) — por isso o `verify` (só `devDebug`, loopback) **não** passa a propriedade e nunca falha por ela, enquanto `bundleProdRelease` sem `-PwattflowCanonicalOrigin` válida falha com `GradleException`. O job `release` ainda confere os secrets **antes** do Gradle e aborta com `::error::` nomeando o secret ausente, sem imprimir valor.
- A assinatura só é montada se `signing.storeFile` existir (`android/app/build.gradle.kts:65`); sem ela o release sai sem assinatura. O `release` é o único job que fornece a propriedade, apontando para o keystore decodificado no runner — nenhum `*.jks`/`key.properties` no repo.
- `versionCode` explícito via `github.run_number` no release (o default `1` de `android/app/build.gradle.kts:47` fica restrito a builds locais; monotônico é requisito de distribuição).
- Sem publicação na Play nesta missão: o job termina no artefato assinado + fingerprint conferido. Publicação (track interna, credencial Play) é passo GitOps posterior, com a mesma disciplina deste job.

**Verificação local das tasks nomeadas** (o workflow referencia tasks geradas pelos flavors `dev/staging/prod` de `android/app/build.gradle.kts:95`):

```text
$ .\gradlew.bat :app:tasks --all   (com JAVA_HOME da M0, em android/)
lintDevDebug · testDevDebugUnitTest · assembleDevDebug ·
assembleProdRelease · bundleProdRelease     → todos presentes, exit 0
```

## 3. Gates web (G1/G4/G6) — o que o `ci.yml` já rodava, o que foi aplicado e o que ficou proposto

Estado anterior confirmado em `.github/workflows/ci.yml`: `npm ci` → `prisma generate` → `npx tsc --noEmit` → `npx vitest run --coverage` (com thresholds 55/44/48/56 em `vitest.config.mts:41`) → upload de coverage. Ou seja: **type-check e coverage (G4) já eram gate**; faltavam **build (G1)**, **lint (G1)** e **Playwright (G6-web)**.

### 3.1 Aplicado: step `Build (G1)` no `ci.yml` (mínimo coerente)

Adicionados somente o nome do job (`Type-check + Unit + Coverage + Build`) e o step `npm run build` após os testes unitários (o upload de coverage, com `if: always()`, continua rodando mesmo se o build falhar). Nenhum env novo: o job já injeta os dummies de CI (`ci.yml:20`) que o build usa.

Evidência de que o step não quebra o gate — executada em **cópia descartável** do repo em `%TEMP%` (sem `.env`, `npm ci` limpo, env dummy idêntico ao do workflow, depois removida):

```text
$ npm run build
...
✓ Generating static pages ... rotas /login /settings /statistics etc. neste build
build exit=0
```

(Uma primeira tentativa com `node_modules` via junction falhou por artefato do junction no webpack — `Can't resolve .../node_modules/next/dist/client/next.js` — e foi descartada como evidência; o resultado válido acima é o do `npm ci` limpo, como no CI real.)

### 3.2 Não aplicado (controverso/tecnically bloqueado): lint e Playwright — jobs propostos

**Lint (G1) — bloqueado na configuração, não na vontade.** Não há config ESLint nem dependência `eslint` no repo (verificado: nenhum `.eslintrc*`/`eslint.config.*`, `package.json:10` só tem o script `"lint": "next lint"`). Executado na cópia descartável com stdin fechado, `next lint` abre o assistente interativo de setup (`? How would you like to configure ESLint?`) e sai com erro — um step assim no CI travaria ou falharia sempre. É exatamente o "lint web ESLint (Etapa-0)" do R6: primeiro a Etapa-0 adiciona ESLint + config (decisão do UnitTestEngine/ApexDev, fora desta missão de CI), depois o gate entra como:

```yaml
      - name: Lint (G1)
        run: npm run lint   # só após a config ESLint da Etapa-0 existir no repo
```

**Playwright (G6-web) — proposto, não aplicado.** A suíte existe (`package.json:14`, 74 testes em runtime pela auditoria do E2EGuardian), mas rodá-la no CI exige job próprio com Postgres de serviço, build prévio (`next start` não compila) e env dummy completo — e as specs atuais têm falsos-verdes conhecidos (retorno precoce em redirect de login, aceites `[401,500]`, uma spec dependente de serviço externo de clima; `auditoria-e2e-guardian.md:55`). Ligar esse job hoje reprova/a prova pelo motivo errado. Job proposto para quando a Etapa-0 endurecer o setup:

```yaml
  e2e:
    name: Playwright (G6-web, proposto)
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16-alpine
        env: { POSTGRES_USER: user, POSTGRES_PASSWORD: pass, POSTGRES_DB: wattflow }
        ports: ["5432:5432"]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: npm }
      - run: npm ci && npx prisma generate && npm run build
      - run: npx playwright install --with-deps chromium
      - run: npm run test:e2e
        env:
          DATABASE_URL: "postgresql://user:pass@localhost:5432/wattflow"
          DISABLE_LOCAL_CRON: "true"   # a config do Playwright usa false por padrão (playwright.config.ts:44) — em CI deve ser true
```

**Coverage re-medida (G4/R6)** é tarefa de evidência (rodar e registrar o % atual contra os thresholds), não mudança de workflow — o comando já é gate. Fica como pendência nomeada para o UnitTestEngine na Etapa-0, ao lado do lint.

## 4. Validação de sintaxe (parse real)

```text
$ python -c "import yaml; yaml.safe_load(open(...))"  (Python 3.14.7, PyYAML 6.0.4)
.github/workflows/ci.yml:        OK jobs=['test']
.github/workflows/android-ci.yml: OK jobs=['verify', 'release']   triggers=['pull_request','push','workflow_dispatch']
```

## 5. Como testar localmente (equivalentes, sem push)

Com o JDK 17 da M0 (recarregar da persistência User):

```powershell
$env:JAVA_HOME = [Environment]::GetEnvironmentVariable('JAVA_HOME','User')
$env:ANDROID_HOME = [Environment]::GetEnvironmentVariable('ANDROID_HOME','User')
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\cmdline-tools\latest\bin;$env:ANDROID_HOME\emulator;" + $env:Path
Set-Location 'G:\projetos\wattflow\android'
.\gradlew.bat lintDevDebug testDevDebugUnitTest assembleDevDebug
```

Com `act` (requer Docker; baixa as mesmas actions e o SDK no container — o job `release` **não** deve ser rodado via `act` com secrets reais, e inputs de `workflow_dispatch` têm suporte limitado no `act`):

```powershell
act pull_request -W .github/workflows/android-ci.yml --job verify
python -c "import yaml; yaml.safe_load(open('.github/workflows/android-ci.yml',encoding='utf-8')); print('OK')"
```

Web (na cópia descartável, nunca no checkout com `.env` real): repetir a receita da §3.1 — copiar sem `.env`, `npm ci`, env dummy do `ci.yml`, `npx prisma generate`, `npm run build`, `npx vitest run --coverage`.

## 6. Limites desta entrega

- Os workflows **não foram executados no GitHub** (sem push autorizado nesta missão): a prova executada aqui é parse YAML real + existência das tasks no Gradle + `next build` verde na cópia descartável. A primeira execução real é o PR do GitOps (job `verify`); o job `release` só roda com os 5 secrets criados no Environment `production` — até lá, qualquer dispatch com `release=true` falha no guarda fail-fast, por desenho.
- Actions de terceiros (`android-actions/setup-android@v3`) seguem major-tag como as demais do `ci.yml`; pinar por SHA (padrão do `deploy.yml` para `ssh-action`) é endurecimento recomendado antes do primeiro release, não bloqueia o `verify`.
- Artefato de release tem retenção de 14 dias e visibilidade do repositório; antes de publicação real, avaliar artefato restrito/mapping sob o Environment.
- Job instrumentado em emulador (R5/G5) **não** está neste workflow — foi fora do escopo literal desta missão (lint/unit/debug + release manual) e segue proposto no `plano-build-ci-nativo.md` §3.3 como job noturno/dispatch separado.
- Lint e Playwright web ficam propostos (§3.2) até a Etapa-0 (ESLint configurado; suíte Playwright endurecida com Postgres de serviço) — ligá-los agora quebraria ou mascararia o gate.
