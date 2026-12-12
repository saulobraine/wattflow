# Cobertura medida — JVM Android (JaCoCo) + EcoFlowTestUseCase fora do 0% (Fase 5A / R-M2-4)

**Data:** 2026-12-09 · **Branch:** `feat/android-native` (confirmada; sem commit)
**Executor:** UnitTestEngine · **Missão:** `fase5a-unit-coverage.md`

Resumo dos dois eixos:

| Eixo | Antes | Depois (medido) |
|---|---|---|
| **Android `:app` (JaCoCo, testes JVM devDebug)** | Sem nenhuma ferramenta/relatório de cobertura configurada | **Linhas 38.23%** (916/2396) · **Branches 21.91%** (369/1684) · Instruções 28.29% · Métodos 39.20% · Classes 37.50% — 50 testes JVM, 0 falhas |
| **`EcoFlowTestUseCase.ts` (Vitest/v8)** | **0%** em tudo (linhas 0/21, funções 0/4, statements 0/21, branches 0/16) | **100%** em tudo (21/21, 4/4, 21/21, 16/16) com 10 testes novos passando |

## Parte 1 — Cobertura JVM Android com JaCoCo

### Configuração usada (mínima, 3 arquivos tocados — 2 com diff final)

Stack atual: AGP 8.9.2, Kotlin 2.0.21, Compose BOM 2024.10.01
(`android/gradle/libs.versions.toml:2-7`), módulo único `:app` com flavors
`dev/staging/prod` e tipo `debug` (`android/app/build.gradle.kts:77-108`).

Escolha: **JaCoCo** (não foi preciso Kover). Os testes unitários existentes são
JVM pura (JUnit + MockWebServer + coroutines-test, `app/build.gradle.kts:169-171`,
sem Robolectric), então o agente JaCoCo core do Gradle 8.11.1 instrumenta sem
atrito com Compose — Compose só entra no compilador, não no runtime dos testes.

Diferenças finais (`git diff`, +36 linhas):

1. `android/gradle/libs.versions.toml`: entrada de plugin core sem versão —
   `jacoco = { id = "jacoco" }` ao fim de `[plugins]`.
2. `android/app/build.gradle.kts`:
   - `alias(libs.plugins.jacoco)` no bloco `plugins`;
   - `enableUnitTestCoverage = true` no `buildTypes.debug`
     (vale para `devDebug`, derivado de `debug`);
   - tarefa `jacocoDevDebugUnitTestReport` (`JacocoReport`) dependente de
     `testDevDebugUnitTest`, com XML+HTML, classes de
     `intermediates/javac/devDebug` e `tmp/kotlin-classes/devDebug`
     (excluindo só `R`, `BuildConfig`, `Manifest*`, `*Test*`, `*IT*`),
     fontes de `src/main/java` e `executionData` de
     `outputs/unit_test_code_coverage/**/*.exec` + `jacoco/**/*.exec`.

Bloqueio encontrado e revertido (só a minha linha): declarar o plugin core no
root como `alias(libs.plugins.jacoco) apply false` quebra a configuração com o
erro exato do Gradle:

```text
Error resolving plugin [id: 'jacoco', apply: false]
> Plugin 'jacoco' is a core Gradle plugin, which is already on the classpath.
  Requesting it with the 'apply false' option is a no-op.
BUILD FAILED (exit 1, 27s, nenhum teste rodou)
```

Removi **somente** essa linha do root (`android/build.gradle.kts` voltou ao
original via `git checkout`, diff final vazio nele) e o build passou — ou seja,
o JaCoCo é viável na stack atual; inviável era só a declaração idiomática
`apply false` para plugin core. Nenhuma outra reversão foi necessária.

Warnings residuais da configuração: 4 avisos de depreciação
`'getter for buildDir: File!' is deprecated` em `app/build.gradle.kts:198-210`
(leitura para Gradle 9; funcionais no 8.11.1, deixados para manter o diff mínimo).

### Execuções e números

Ambiente por sessão: `JAVA_HOME`/`ANDROID_HOME` lidos do escopo User
(Temurin 17.0.21.1 confirmado), `--no-daemon`.

| Rodada | Comando | Exit | Resultado |
|---|---|---|---|
| Baseline (antes da config) | `:app:testDevDebugUnitTest` | 0 | `BUILD SUCCESSFUL`; tarefa `UP-TO-DATE` (cache); XMLs: **50 testes, 0 falhas/erros/skips** (8 suítes) |
| JaCoCo 1ª tentativa (com root `apply false`) | `:app:testDevDebugUnitTest :app:jacocoDevDebugUnitTestReport` | **1** | Falha de configuração acima; revertida só a linha do root |
| JaCoCo final | idem | **0** | `BUILD SUCCESSFUL in 2m 11s` (132s de parede), **50 testes, 0 falhas**, relatório gerado |

Relatório gerado (**não commitar**, já ignorado por `android/.gitignore:3`
`**/build/`):

- XML: `android/app/build/reports/jacoco/jacocoDevDebugUnitTestReport/jacocoDevDebugUnitTestReport.xml`
- HTML: `android/app/build/reports/jacoco/jacocoDevDebugUnitTestReport/html/index.html`
- Exec: `android/app/build/outputs/unit_test_code_coverage/devDebugUnitTest/testDevDebugUnitTest.exec` (91895 bytes)

### Percentual do módulo `:app` e por pacote (XML do JaCoCo)

| Escopo | Linhas | Branches |
|---|---|---|
| **Módulo `:app` (total)** | **38.23%** (916/2396) | **21.91%** (369/1684) |
| `data/repository` | 80.54% (414/514) | 60.35% (207/343) |
| `data/remote/dto` | 74.02% (94/127) | — (sem branches) |
| `data/remote/api` | — (0/0, interfaces) | — |
| **data (agregado)** | **79.25%** (508/641) | **60.35%** (207/343) |
| `core/network` | 62.91% (95/151) | 45.76% (54/118) |
| `core/security` | 0% (0/58) | 0% (0/12) |
| `core/di` | 0% (0/47) | 0% (0/2) |
| `core/time` | 0% (0/2) | — |
| **core (agregado)** | **36.82%** (95/258) | **40.91%** (54/132) |
| `ui/dashboard` | 23.76% (215/905) | 9.45% (79/836) |
| `ui/login` | 30.82% (98/318) | 14.95% (29/194) |
| `ui/splash` | 0% (0/81) | 0% (0/66) |
| `ui/theme` | 0% (0/58) | 0% (0/32) |
| `ui/components` | 0% (0/33) | 0% (0/31) |
| **ui (agregado)** | **22.44%** (313/1395) | **9.32%** (108/1159) |
| `app` (MainActivity etc.) | 0% (0/90) | 0% (0/50) |
| `hilt_aggregated_deps` + `dagger/...` (gerado) | 0% (0/12) | — |

Instruções 28.29% (5884/20798), métodos 39.20% (245/625), classes 37.50% (81/216).
Leitura: `data` é a camada hoje bem exercitada pelos 50 testes JVM (repositórios +
DTOs); `ui` aparece baixo porque os testes JVM cobrem ViewModels, não as telas
Compose (splash/theme/components 0% — cobertura de UI é do `androidTest`, fora
desta medição). Classes geradas Hilt/Dagger entram no total do módulo (12 linhas,
efeito desprezível).

## Parte 2 — EcoFlowTestUseCase fora do 0%

### Confirmação do 0% e prova de que não é código morto

- `src/application/EcoFlowTestUseCase.ts` (95 linhas): `executeTestAc` (`:24-59`)
  e `executeTestTelemetry` (`:61-94`).
- Coverage focado prévio (rodando só
  `src/infrastructure/security/__tests__/rateLimiterAndTestControl.test.ts --coverage`,
  que **mocka** o use case em `:30-34`): **0/21 linhas, 0/4 funções, 0/16 branches**,
  linhas descobertas 29–88. (O exit 1 dessa rodada é só o ratchet global de
  threshold sobre a suíte inteira; os 8 testes passaram.)
- **Não é morto:** chamador real em produção —
  `src/pages/api/test-control.ts:259` instancia `new EcoFlowTestUseCase()` e
  `:263-267` despacha `executeTestTelemetry`/`executeTestAc(..., true/false)`.
  Portanto o caminho correto é o de testes (nada foi apagado; nenhuma proposta
  de remoção ao ApexDev é necessária).

### Testes criados

Arquivo novo: **`src/application/__tests__/EcoFlowTestUseCase.test.ts`** (10 casos,
cliente EcoFlow fake injetado por parâmetro — sem rede, sem banco, no padrão das
suítes existentes):

| Caso | Caminho exercitado |
|---|---|
| Liga AC com sucesso (`LIGADA` + Solar/Bateria) | `EcoFlowTestUseCase.ts:41-44` lado `true` |
| Desliga AC com sucesso (`DESLIGADA` + Concessionária) | `:41-44` lado `false` |
| Feedback com `Falha` ao ligar → `isSuccess=false` | `:31` (1º operando), `:36` |
| Feedback com `Erro` ao desligar → `isSuccess=false` | `:31` (2º operando), `:36` |
| Cliente rejeita com `Error` ao acionar | catch `:51-57`, lado `Error` |
| Cliente rejeita com string não-Error | catch, fallback `"Erro desconhecido ao acionar saída AC."` (`:52`) |
| Telemetria OK, AC ligada (73%, 450W) | `:66-85`, ternário `:80` lado `true` |
| Telemetria OK, AC desligada (12%, 0W) | `:80` lado `false` |
| Telemetria rejeita com `Error` | catch `:86-92`, lado `Error` |
| Telemetria rejeita não-Error | catch, fallback `"Erro desconhecido na leitura de telemetria."` (`:87`) |

Execuções (ambiente `DATABASE_URL` fictícia de loopback + `DISABLE_LOCAL_CRON=true`):

| Rodada | Resultado |
|---|---|
| `npx vitest run src/application/__tests__/EcoFlowTestUseCase.test.ts --coverage` | **10 passed (10)** em 12ms de testes; arquivo em **100%** — linhas 21/21, funções 4/4, statements 21/21, branches 16/16 (`coverage/coverage-summary.json`). Exit 1 apenas pelo ratchet global do run focado (esperado; os testes passaram) |
| `npx tsc --noEmit` (após o arquivo novo) | **exit 0**, sem diagnósticos |

Observação de fragilidade coberta pelos testes: sucesso/falha do AC é decidido
por substring `"Falha"`/`"Erro"` no feedback (`:31`) — os casos 3–4 fixam esse
contrato; se o cliente EcoFlow mudar o texto, o teste quebra junto (desejado).

A suíte completa não foi reexecutada nesta fatia (a missão pede testes novos +
coverage focado); a contagem global esperada pós-5A é 640 + 10 = **650 passed**
(estimativa aritmética, não medida aqui).

## Arquivos desta fatia (sem commit)

Modificados:

- `android/gradle/libs.versions.toml` (+1 linha: plugin `jacoco`)
- `android/app/build.gradle.kts` (+35 linhas: plugin, `enableUnitTestCoverage`
  no `debug`, tarefa `jacocoDevDebugUnitTestReport`)
- `android/build.gradle.kts`: **diff final vazio** (linha `apply false`
  revertida por inviável para plugin core — ver Parte 1)

Criado:

- `src/application/__tests__/EcoFlowTestUseCase.test.ts` (10 testes)

Gerados e ignorados (não commitar): `android/app/build/**` — incluindo
`outputs/unit_test_code_coverage/**` e `reports/jacoco/**`
(`android/.gitignore:3`), e `coverage/` da web (`.gitignore:43`).

## Limites desta medição

- Android: cobertura só dos **testes JVM `devDebug`** (50 testes, sem
  Robolectric). **Não** inclui `androidTest` instrumentado
  (`connectedDevDebugAndroidTest`) — cobrir telas Compose exigiria
  `testCoverageEnabled`/relatório instrumentado separado, fora do escopo.
  Outros flavors/build types (`staging`/`prod`/`release`) não foram medidos.
- JaCoCo conta classes geradas presentes nos diretórios de classe da variante
  (Hilt/Dagger, ~0%) e código Compose gerado; os percentuais por pacote
  `core/data/ui` acima são os agregados dos pacotes-fonte correspondentes.
- Web: o 100% é do arquivo `EcoFlowTestUseCase.ts` na medição v8 focada
  (21 linhas executáveis); caminhos do endpoint `/api/test-control` seguem
  cobertos pela suíte pré-existente com o use case mockado.
- Nenhum código de produção foi alterado: web só ganhou o arquivo de teste;
  Android só ganhou a configuração de cobertura listada acima.

