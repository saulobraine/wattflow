# Auditoria de Testes Unitários e de Integração — WattFlow

**Data:** 2026-12-09
**Escopo:** inventário/auditoria da suíte existente (Vitest) em `G:\projetos\wattflow`.
Nenhuma correção de produção foi feita nesta fase e o app Android nativo não foi implementado.
**Auditor:** UnitTestEngine (testes unitários e de integração, TypeScript/React).

## 0. Segurança desta auditoria

- Não foi lida, impressa nem copiada a nota "Credenciais EcoFlow (PROD)".
- O `.env` real não foi lido nem usado como fonte de valores. As chaves esperadas foram
  coletadas apenas de `.env.example` (somente nomes de variáveis).
- Nenhuma chamada foi feita à API real da EcoFlow e nenhum serviço de produção foi acessado.
  Todas as execuções usaram `DATABASE_URL`/`DIRECT_URL` dummy em `127.0.0.1:1` e
  `ECOFLOW_BASE_URL=http://127.0.0.1:1` (ver §1). A suíte passou integralmente com esses
  valores, o que prova que nenhum teste depende do banco real nem da URL base real da EcoFlow.
- **Divulgação relevante:** os testes de `CriticalAlertService` da Etapa 3
  (`src/infrastructure/services/__tests__/IntelligenceSuiteEtapa3.test.ts:38,157-161`)
  não mockam o `NotificationDispatcher`, que faz HTTPS real para
  `https://api.telegram.org` (`src/infrastructure/notifications/NotificationDispatcher.ts:278-287`)
  com o token literal fictício `"mock-token"` do arquivo de teste. Portanto, durante as
  execuções desta auditoria houve tentativas de rede externa ao Telegram com credencial
  fictícia (sem conta real envolvida), nenhuma chamada à EcoFlow e nenhum acesso a banco.
  Isso é o achado **F-01** deste relatório.

## 1. Execuções realizadas

### 1.1 Suíte unitária completa (`npm test`)

Comando executado a partir de `G:\projetos\wattflow` (o script `test` é `vitest run`,
`package.json:11`), com guardas de ambiente para impedir qualquer uso de banco/API reais:

```powershell
cd G:\projetos\wattflow
$env:DATABASE_URL='postgresql://test:test@127.0.0.1:1/wattflow_test_dummy'
$env:DIRECT_URL='postgresql://test:test@127.0.0.1:1/wattflow_test_dummy'
$env:ECOFLOW_BASE_URL='http://127.0.0.1:1'
$env:NODE_ENV='test'
npm test
```

Resultado (1ª execução válida, após rerun escalonado — ver nota abaixo):

| Métrica | Resultado |
|---|---|
| Arquivos de teste | **64 passed (64)** |
| Testes | **616 passed (616)** |
| Falhas | **0** |
| Pulados (`skip`/`todo`/`only`) | **0** (busca textual sem ocorrências em `src/**/*.test.*`) |
| Duração total | **16.01s** (import 62%, tests 21%, transform 16%, worker 1%) |
| Exit code | 0 |

Nota de execução: a primeira tentativa falhou no startup do Vite com
`EPERM` ao escrever `node_modules/.vite-temp/...` por causa do sandbox da sessão.
O mesmo comando foi repetido com permissão escalonada e passou com os números acima.
Não é falha da suíte nem do código.

Segunda execução (cobertura, §1.3) confirmou a mesma suíte: 64 arquivos, 616 testes,
duração de 14.85s.

Testes individuais mais lentos observados: arquivo
`IntelligenceSuiteEtapa3.test.ts` com 10509ms (testes de 2269ms, 2025ms e 6117ms —
causa no achado F-01); `statisticsEtapa2.test.ts` com 1267ms (1 teste de 1261ms);
`IntelligenceSuiteEtapa4.test.ts` 1134ms; fluxos com `scrypt` real entre 334ms e 667ms
por teste (ex.: `sessionRevocation.test.ts`, `twoFactorFlow.test.ts`,
`persistentSessionFlow.test.ts`, `passwordValues.test.ts`).

### 1.2 Typecheck (`tsc --noEmit`)

```powershell
cd G:\projetos\wattflow
npx tsc --noEmit
```

Resultado: **exit code 0, sem nenhuma saída** (configuração em `tsconfig.json:1-23`,
com `"noEmit": true` em `tsconfig.json:8`). Este é o mesmo comando do CI
(`.github/workflows/ci.yml:44`).

Lint **não** foi executado: o script `lint` é `next lint` (`package.json:10`), mas não
existe configuração de ESLint na raiz do projeto (nenhum `.eslintrc*`/`eslint.config.*`),
portanto `next lint` exigiria setup interativo. Conforme a missão ("apenas se forem
rápidos"), foi executado somente o `tsc --noEmit`.

### 1.3 Cobertura (`npm run test:coverage`)

Mesmas guardas de ambiente da §1.1:

```powershell
cd G:\projetos\wattflow
$env:DATABASE_URL='postgresql://test:test@127.0.0.1:1/wattflow_test_dummy'
$env:DIRECT_URL='postgresql://test:test@127.0.0.1:1/wattflow_test_dummy'
$env:ECOFLOW_BASE_URL='http://127.0.0.1:1'
$env:NODE_ENV='test'
npm run test:coverage
```

Resultado: exit code 0, 64/616 testes verdes em 14.85s, thresholds aprovados.
Os números atualizados estão na §3. O script é `vitest run --coverage`
(`package.json:13`), com provider v8 e escopo `src/**/*.{ts,tsx}`
(`vitest.config.mts:24-37`). O CI roda o mesmo comando (`.github/workflows/ci.yml:47`).

### 1.4 O que não foi executado

- **E2E (Playwright):** existem 11 specs em `e2e/` (ex.: `live-telemetry-sse.spec.ts`,
  `mobile-pwa.spec.ts`), mas não foram executadas. O `playwright.config.ts:24-40`
  sobe `next start` herdando `process.env` (incluindo um `DATABASE_URL` real se
  presente), o que violaria a regra de nunca usar o `.env`/banco real nesta fase.
  Ver achado F-19.
- Nenhum teste foi criado ou alterado. Nenhum arquivo de produção foi modificado
  (`git status` ao final só mostra arquivos untracked pré-existentes alheios a esta pasta).

### 1.5 Toolchain verificado

| Ferramenta | Versão observada | Fonte |
|---|---|---|
| Node.js | v24.22.3 | `node --version` |
| npm | 11.19.1 | `npm --version` |
| TypeScript | 5.9.3 | `npx tsc --version` (declarado `^5.8.2`, `package.json:44`) |
| Vitest | 5.1.2 | banner da execução (declarado `^5.1.0`, `package.json:45`) |
| Runner | Vitest, `environment: "node"`, `testTimeout: 10000` | `vitest.config.mts:18-23` |

## 2. Como os testes isolam banco e rede (evidência)

A suíte é unitária por construção: **não existe nenhum teste de integração com banco real**.
Busca por `new PrismaClient` nos 64 arquivos de teste: **0 ocorrências**.

Padrões de isolamento observados (contagens medidas nesta auditoria):

- **39 dos 64 arquivos** usam `vi.mock` (93 chamadas `vi.mock` no total); **26 arquivos**
  mockam diretamente o singleton `src/infrastructure/database/prismaClient`
  (ex.: `src/pages/api/__tests__/dashboardStatusMqttFirst.test.ts:18`,
  `src/pages/api/auth/__tests__/sessionRevocation.test.ts:10`,
  `src/infrastructure/auth/__tests__/persistentSessionFlow.test.ts:12`).
- Os outros **25 arquivos sem nenhum `vi.mock`** são puros ou usam injeção de fakes:
  domínio puro (`AggregationEngine.test.ts`, `paybackCalculator.test.ts`,
  `TariffScheduleService.test.ts`), controllers de hook extraídos para teste
  (`src/hooks/__tests__/useLiveTelemetry.test.ts:8`,
  `src/hooks/__tests__/useVisibilityPolling.test.ts:7`), objeto fake de repositório
  (`src/infrastructure/repositories/__tests__/AtsHealthBackend.test.ts:160-177` injeta
  `mockClient`/`mockRepository` no `OrchestratorSyncUseCase`) ou fake de Prisma casteado
  (`src/infrastructure/repositories/__tests__/ConfigurationRepository.test.ts:95` e seguintes,
  `as unknown as PrismaClient`).
- **EcoFlow HTTP:** suítes de automação mockam `EcoFlowHttpClient`
  (ex.: `src/infrastructure/services/__tests__/automationConcurrencyAndLock.test.ts:26`),
  ou stubam `global.fetch` antes de usar o cliente real
  (`src/infrastructure/http/__tests__/EcoFlowHttpClientDiscover.test.ts:39,69`;
  `src/infrastructure/security/__tests__/ecoflowAllowlist.test.ts:182,203`;
  `src/infrastructure/security/__tests__/etapa4Hardening.test.ts:162,238`), ou usam
  `vi.spyOn(EcoFlowHttpClient.prototype, ...)`
  (`src/infrastructure/repositories/__tests__/IntelligenceSuiteEtapa1.test.ts:276`).
  MQTT é mockado (`vi.mock("mqtt")` em `automationConcurrencyAndLock.test.ts:20`).
- **Prod singleton:** `src/infrastructure/database/prismaClient.ts:8` instancia
  `new PrismaClient()` no import. Construir o cliente não conecta; conectar só ocorre
  numa query. Como toda query dos testes passa por mock/fake, a suíte passou com
  `DATABASE_URL` dummy inalcançável (§1.1) — prova empírica de isolamento atual.
- **Limite estrutural (achado F-06):** `vitest.config.mts:18-23` **não define
  `setupFiles`** nem força `DATABASE_URL` dummy. O isolamento depende da disciplina
  por arquivo: um teste futuro que importe um handler sem mockar o singleton herdaria
  o `DATABASE_URL` do ambiente (a fonte é `env("DATABASE_URL")` em
  `prisma/schema.prisma:3`). Vários testes ainda salvam/restauram valores reais de
  `process.env.AUTH_SECRET`/`ENCRYPTION_KEY` (ex.:
  `src/infrastructure/auth/__tests__/persistentSessionFlow.test.ts:84-111`), sem nunca
  imprimi-los.
- **Exceção confirmada:** `IntelligenceSuiteEtapa3.test.ts` mocka apenas
  `EcoFlowHttpClient` (`:38`) e **não** stubba `fetch` nem mocka
  `NotificationDispatcher`; `CriticalAlertService.dispatchAlert` chama o dispatcher
  real (`src/infrastructure/services/CriticalAlertService.ts:111`), que faz HTTPS
  real com timeout de 8000ms (`NotificationDispatcher.ts:34,278-287`). Achado F-01.

## 3. Mapa de cobertura por área

Fontes: arquivos de teste existentes (64) + baseline `docs/qa/coverage-baseline.md`
(medição de 2026-12-02, `docs/qa/coverage-baseline.md:3-5`) + **medição nova desta
auditoria** (2026-12-09, §1.3, `coverage/coverage-summary.json` regenerado).

### 3.1 Totais (baseline 02/12 → medição 09/12)

| Métrica | Baseline 02/12 | Medição 09/12 | Threshold CI atual |
|---|---|---|---|
| Statements | 56.59% | **56.12%** | 55% (`vitest.config.mts:42`) |
| Branches | 45.95% | **45.27%** | 44% (`vitest.config.mts:43`) |
| Functions | 50.00% | **49.79%** | 48% (`vitest.config.mts:44`) |
| Lines | 57.07% | **56.59%** (5343/9440) | 56% (`vitest.config.mts:45`) |

Os thresholds continuam aprovados no CI (`.github/workflows/ci.yml:47`), mas a margem
de linhas é de apenas **0.59 ponto percentual** (achado F-14).

### 3.2 Cobertura por diretório (medição 09/12)

| Diretório | Test files | Prod files | Lines % | Stmts % | Funcs % | Branches % |
|---|---|---|---|---|---|---|
| `src/domain` | 9 | 31 | 90.41 | 90.24 | 85.65 | 80.19 |
| `src/application` | 0 | 2 | 83.80 | 83.62 | 80.95 | 76.82 |
| `src/lib` | 1 | 2 | 91.11 | 92.16 | 90.91 | 97.44 |
| `src/infrastructure` | 31 | 20 | 76.90 | 76.72 | 79.51 | 69.05 |
| `src/pages/api` | 18 | 38 | 65.34 | 65.17 | 72.46 | 60.80 |
| `src/hooks` | 2 | 3 | 63.12 | 59.60 | 59.38 | 63.68 |
| `src/utils` | 2 | 3 | 54.17 | 54.17 | 37.50 | 77.36 |
| `src/components` | 1 | 14 | 2.78 | 2.67 | 3.81 | 4.56 |
| `src/context` | 0 | 1 | 0.00 | 0.00 | 0.00 | 0.00 |
| `src/pages` (fora de api) | 0 | 11 | 0.00 | 0.00 | 0.00 | 0.00 |

Notas de leitura:

- `src/application` tem **0 arquivos de teste no diretório**, mas 83.80% de linhas:
  a cobertura é indireta, via suítes de `infrastructure/services` que exercitam
  `OrchestratorSyncUseCase`. O agregado esconde `EcoFlowTestUseCase.ts` com **0/21 linhas**
  (achado F-12). O arquivo cresceu desde a baseline (419 linhas v8 → 448;
  1469 linhas físicas atuais em `src/application/OrchestratorSyncUseCase.ts`).
- `src/infrastructure` concentra 31 dos 64 arquivos de teste; ainda assim
  `EcoFlowHttpClient.ts` está em 48.29% (184/381) e `EcoFlowMqttStreamService.ts`
  em 77.56% (484/624) na medição nova (baseline: 197 linhas descobertas em 381 e
  122 em 606, `docs/qa/coverage-baseline.md:37,40`).
- `src/pages` fora de api tem 0% nas duas medições. Em linhas físicas atuais são
  12085 linhas em 11 arquivos (ex.: `statistics.tsx` 2376, `devices.tsx` 1882,
  `index.tsx` 1880, `settings.tsx` 1712, `profile.tsx` 1619), sem nenhum teste unitário.

### 3.3 Áreas críticas sem testes (ou com cobertura residual)

Arquivos com **0% de linhas** na medição de 09/12 (35 arquivos; totais em linhas v8):

- **Páginas (11):** `profile.tsx` (340), `settings.tsx` (302), `devices.tsx` (294),
  `statistics.tsx` (265), `automations.tsx` (175), `index.tsx` (168), `kiosk.tsx` (111),
  `login.tsx` (78), `register.tsx` (47), `_app.tsx` (7), `_document.tsx` (1).
  Mesma lista do Top-20 da baseline (`docs/qa/coverage-baseline.md:33-45`).
- **Componentes (13 de 14):** `ReportExportModal.tsx` (94),
  `PaybackAmortizationChart.tsx` (74), `WeatherWidget.tsx` (58),
  `BatteryHealthWidget.tsx` (48), `PwaInstallPrompt.tsx` (39),
  `PaybackSummaryWidget.tsx` (37), `AtsHealthWidget.tsx` (32), `TariffStatusBadge.tsx` (32),
  `ui/toast.tsx` (26), `Layout.tsx` (23), `TransitionLink.tsx` (11), `StormAlertBanner.tsx` (8).
  Único componente testado: `ConnectionStatusIndicator.tsx` (7/7 linhas,
  `src/components/__tests__/ConnectionStatusIndicator.test.tsx`).
- **APIs de controle/operação:** `src/pages/api/automations.ts` (0/49),
  `src/pages/api/test-notification.ts` (0/80), `src/pages/api/weather/forecast.ts` (0/36),
  `src/pages/api/health.ts` (0/1), `src/pages/api/push/send-test.ts` (0/0).
  Nenhuma referência a esses handlers em arquivos de teste (busca por
  `api/automations|api/test-notification|api/weather/forecast` em `src/**/*.test.*`: 0).
  A página chama o endpoint sem cobertura em `src/pages/automations.tsx:179,340`.
- **Aplicação/contexto/hooks/lib/utils:** `src/application/EcoFlowTestUseCase.ts` (0/21),
  `src/context/AuthContext.tsx` (0/99), `src/hooks/use-toast.ts` (0/7),
  `src/utils/transitionNavigate.ts` (0/22), `src/lib/utils.ts` (0/1),
  `src/domain/values/SwitchState.ts` (0/5), `src/domain/values/TimestampEpoch.ts` (0/8).
- **Cobertura baixa em código sensível:** `EcoFlowSignatureCalculator.ts` 28.57% (18/63;
  baseline idêntica, `docs/qa/coverage-baseline.md:37` para o cliente HTTP),
  `src/pages/api/finance/payback.ts` 23.07% (18/78),
  `src/pages/api/battery/health.ts` 32.43% (24/74),
  `src/domain/values/SolarGenerationWatts.ts` 36.36% (4/11),
  `UserEmail.ts` 50% (6/12), `SignatureDigest.ts` 57.14% (4/7),
  `src/pages/api/storm-mode.ts` 48% (24/50), `src/pages/api/auth/2fa.ts` 50.93% (55/108),
  `LiveTelemetryService.ts` 58.57% (41/70), `sessionRegistry.ts` 62.5% (25/40),
  `useVisibilityPolling.ts` 60.98% (50/82), `useLiveTelemetry.ts` 66.32% (128/193).

## 4. Sumário de achados por severidade

| Severidade | IDs | Qtd |
|---|---|---|
| ALTA | F-01, F-02, F-03 | **3** |
| MÉDIA | F-04, F-05, F-06, F-07, F-08, F-09, F-10, F-11, F-12, F-13, F-14 | **11** |
| BAIXA | F-15, F-16, F-17, F-18, F-19, F-20 | **6** |
| **Total** | | **20** |

Critério: ALTA = pode causar comando físico duplicado/errado, perda de credencial/config
ou quebra de isolamento com rede real em CI; MÉDIA = gap de cobertura em caminho
crítico ou comportamento concorrente não verificado; BAIXA = gap pontual, risco
limitado ou higiene de suíte.

## 5. Detalhamento dos achados

### F-01 (ALTA) — Testes da Etapa 3 fazem HTTPS real para o Telegram

- Evidência: `IntelligenceSuiteEtapa3.test.ts:38` mocka apenas `EcoFlowHttpClient`;
  nenhum stub de `fetch` no arquivo. Os testes chamam
  `CriticalAlertService.getInstance().dispatchAlert` (`:155,171-182,184-205,207-248`)
  com `telegramBotToken: "mock-token"` (`:157-161`).
- `CriticalAlertService.ts:37` instancia `new NotificationDispatcher()` real e
  `:111` aguarda `dispatchNotification`; o dispatcher monta
  `https://api.telegram.org/bot.../sendMessage` (`NotificationDispatcher.ts:278`)
  com `AbortSignal.timeout(8000)` (`:34,287`). WhatsApp/CallMeBot idem (`:328-339`).
- Observado nas execuções: testes de 2269ms, 2025ms e 6117ms; arquivo de 10509ms
  (66% da duração de parede da suíte). O orçamento por teste é 10000ms
  (`vitest.config.mts:23`); offline, cada envio pode consumir até 8s — o teste de
  resolução cruzada (`IntelligenceSuiteEtapa3.test.ts:207`) faz até 3 envios reais.
- Agravante de asserção: `wasSent: true` é retornado sem checar sucesso de entrega
  (`CriticalAlertService.ts:111-112`), então o teste passa tanto com rede (401 do
  token fictício) quanto sem rede — a latência é a variável flaky, não o resultado.
- Contraste correto na mesma suíte: `automationConcurrencyAndLock.test.ts:433,495,537`
  usa `vi.spyOn(globalThis, "fetch")`; `batteryHealth.test.ts:61` mocka o dispatcher.
- Cooldown é resetado entre testes (`IntelligenceSuiteEtapa3.test.ts:148-150` chama
  `clearCooldownForTests`, definido em `CriticalAlertService.ts:48`), então o
  problema é rede/latência, não vazamento de estado.

### F-02 (ALTA) — Idempotência do storm-mode não é atômica (check-then-act)

- O comentário afirma "garantia de idempotência atômica"
  (`src/pages/api/storm-mode.ts:99-100`), mas o fluxo é: `findUnique` (`:86-88`),
  cálculo de `isAlreadyInDesiredState` (`:90`), `upsert` (`:92-96`) e só depois o
  gate de comutação (`:101-106`), com incremento de ciclo ATS em `:120-126`.
- Dois POSTs concorrentes com `isStormModeActive=true`: ambos leem `false`, ambos
  passam pelo gate, ambos executam `setAcOutputState` (`:119`) e ambos incrementam
  `atsCurrentCycles` (`:123`). Não há `updateMany` condicional nem claim.
- O teste chamado "Race Condition & Idempotency"
  (`SecurityRegressionSuite.test.ts:216-259`) é **sequencial**: banco já em `true`
  (`mockResolvedValueOnce` em `:222-236`) e um único POST; não entrelaça dois POSTs.
  A segunda prova (`:261-284`) é só validação de tipo. Cobertura do handler: 48%.
- APIs de controle em geral não aceitam `Idempotency-Key`: busca por `idempot`
  em `src/` retorna apenas comentários/testes (ex.: `storm-mode.ts:99`,
  `IntelligenceSuiteEtapa1.test.ts:387,427` — relatório diário, sequencial).

### F-03 (ALTA) — POST /api/settings é read-modify-write sem transação

- O handler lê a configuração (`src/pages/api/settings.ts:458-460`), decide valores
  mascarados a partir da leitura (fallback para segredos existentes em `:475-507`,
  ex.: `resolvedPlainEcoFlowSecret` em `:485-487`) e grava a linha inteira via
  `upsert` (`:795` em diante, dezenas de campos resolvidos um a um até `:839+`).
- Não há `$transaction` nem versionamento otimista: em todo `src/` de produção
  existe **uma** ocorrência de `$transaction`
  (`src/pages/api/auth/register.ts:139`).
- Corrida concreta: duas abas salvam ao mesmo tempo; a segunda, aberta antes da
  rotação de um segredo na primeira, regrava o segredo antigo (lido por ela) por
  cima do novo — rollback silencioso de credencial. POSTs concorrentes de
  `/api/automations` (`automations.ts:136-151`, upsert de 4 campos da mesma linha)
  se somam ao mesmo risco de last-writer-wins campo a campo.
- Testes existentes são sequenciais: `settingsAdvancedPersistence.test.ts:135`
  (um POST) e `settingsMasking.test.ts` (GET/POST isolados). Nenhum POST concorrente
  entrelaçado foi encontrado.

### F-04 (MÉDIA) — APIs sem nenhum teste direto

- `src/pages/api/automations.ts`: 0/49 linhas. GET lê config
  (`:65-68`, **sem try/catch** em volta do `findUnique` — erro de banco vira 500
  não tratado do framework, diferente do POST em `:152-159`) e telemetria
  (`:70-72`); POST valida schema (`:106`), valida o par de limiares no domínio
  (`:119-133`) e faz upsert (`:136-151`). É a escrita dos limiares da ATS usada pela
  página em `src/pages/automations.tsx:179,340`.
- `src/pages/api/test-notification.ts`: 0/80 linhas. POST autenticado
  (`:55-78`), CSRF (`:80-82`), rate-limit por usuário (`:89-97`), schema (`:99-110`),
  lê a config salva (`:115-117`) e despacha com token salvo descriptografado ou do
  body (`:139-149`). Nenhum teste exercita o caminho feliz nem o mascarado.
- `src/pages/api/weather/forecast.ts`: 0/36 linhas (GET autenticado em `:34-63`).
  `health.ts` 0/1 e `push/send-test.ts` 0/0 são triviais, mas também sem teste.

### F-05 (MÉDIA) — Nenhum teste de integração com Postgres real

- 0 ocorrências de `new PrismaClient` nos testes (§2). Toda atomicidade de banco é
  verificada apenas contra fakes que reproduzem a semântica esperada:
  `tryClaimAtsSwitch` é de fato um `updateMany` condicional atômico em produção
  (`ConfigurationRepository.ts:368-382`), mas seu teste
  (`ConfigurationRepository.test.ts:128-144`) roda contra fake em memória que
  devolve `count` programado — não prova comportamento sob isolamento/concorrência
  reais do PostgreSQL (bloqueio de linha, conflitos de `upsert` simultâneo,
  visibilidade entre transações).
- Idem para `rollbackAtsSwitchClaim` (`ConfigurationRepository.test.ts:262-327`),
  rollup/poda (`TelemetryRetentionService.test.ts:224-307`) e claim cross-process
  (`automationConcurrencyAndLock.test.ts:494` usa mock `claimed: false`).

### F-06 (MÉDIA) — Isolamento de banco é procedimental, não estrutural

- `vitest.config.mts:18-23`: sem `setupFiles`, sem forçar `DATABASE_URL` dummy.
- `prismaClient.ts:8` instancia o cliente no import; qualquer handler importado
  sem mock do singleton consultaria o `DATABASE_URL` do processo
  (`prisma/schema.prisma:3`).
- Hoje a suíte passa com banco dummy inalcançável (§1.1), mas nada impede regressão:
  falta um setup global que fixe `DATABASE_URL` para um valor inválido/local e
  falhe cedo se um teste tentar conectar.

### F-07 (MÉDIA) — Sobreposição de cron sem cobertura concorrente

- **Sync:** `src/pages/api/sync.ts:141` chama `executeSyncAll()` sem guarda no
  handler. A deduplicação existente é o `Map` em memória por usuário do processo
  (`OrchestratorSyncUseCase.ts:84,104-119`), testada entre chamadas concorrentes
  **no mesmo processo** (`automationConcurrencyAndLock.test.ts:133,189`). Entre
  processos, só a comutação física é protegida pelo claim de DB
  (`ConfigurationRepository.ts:361-382`); logs/telemetria duplicam.
- **Rollup:** `src/pages/api/cron/telemetry-rollup.ts:109-112` roda
  rollup+poda sem trava de execução. A idempotência testada é sequencial
  ("rodar 2x não duplica", `TelemetryRetentionService.test.ts:307`);
  duas invocações sobrepostas contra o mesmo banco não são testadas (e sem banco
  real, F-05).
- **Relatório diário:** o handler lê `lastDailyReportSentAt` da listagem
  (`src/pages/api/cron/daily-report.ts:131-139`) e envia depois; a marcação de
  envio não é um claim atômico. Duas invocações concorrentes passam ambas no
  check e duplicam o envio. O teste existente é sequencial
  (`IntelligenceSuiteEtapa1.test.ts:427`).
- Guardas de ambiente (`DISABLE_LOCAL_CRON` em `sync.ts:113`,
  `mqtt-stream.ts:34`) desligam o cron inteiro, não impedem sobreposição.

### F-08 (MÉDIA) — Cache de estatísticas: chave por usuário correta, sem invalidação nem testes multiusuário

- A chave do cache em memória é o `userId`
  (`src/pages/api/statistics.ts:717-718` na leitura e `:1174` na escrita), com TTL de
  10 minutos (`:123`). Vazamento cross-user **não** foi encontrado no código atual.
- Porém `statisticsCache.test.ts` exercita um único usuário (MISS/HIT em `:84,117`,
  telemetria viva sobre o cache em `:164`, bypass em `:215`): não há teste com dois
  usuários intercalados provando isolamento da chave.
- `clearStatisticsCache` (`statistics.ts:125-126`) **não tem nenhum chamador em
  produção** — só os testes a importam (`statisticsCache.test.ts:49,81`). Mudanças de
  settings/tarifa/limiares não invalidam o cache: por até 10 min, `GET /api/statistics`
  serve o agregado antigo (com watts ao vivo costurados em `:722-756`).
- Sem single-flight: dois GETs simultâneos em MISS executam a agregação duas vezes
  (checagem `:717` → cálculo → `set` em `:1174`). Não testado.

### F-09 (MÉDIA) — Ordem de respostas em polling não é protegida

- `LiveTelemetryController.pollFallback` (`src/hooks/useLiveTelemetry.ts:264-308`)
  não tem guarda de requisição em voo, `AbortController` nem comparação de
  sequência/timestamp antes de `handleNewSnapshot` (`:298`). O intervalo chama
  `pollFallback` a cada tick (`:249-252`); uma resposta lenta antiga pode resolver
  depois de uma nova e sobrescrever o snapshot com dado velho. Há guardas de
  `isDestroyed` (`:61,166,181,201,208,219,250`), mas elas não ordenam respostas
  entre polls vivos.
- Os testes cobrem transições sequenciais com fake timers
  (`useLiveTelemetry.test.ts:128` "executa fallback polling chamando fetch
  periodicamente"; `:166,203` backoff/RECONNECTING), sem resolver duas promises
  fora de ordem.
- `VisibilityPollingController.triggerPoll` (`src/hooks/useVisibilityPolling.ts:100-109`)
  é fire-and-forget, sem guarda de sobreposição; o retorno da visibilidade dispara
  poll imediato (`:119-122` + teste em `useVisibilityPolling.test.ts:73`) podendo
  sobrepor um poll em voo do intervalo.
- Polling em componentes (sem testes, F-13) segue o mesmo padrão sem abort:
  ex. `WeatherWidget.tsx:72` (fetch), `:95-98` (intervalo cuja limpeza só para o
  timer); idem `AtsHealthWidget.tsx:71`, `BatteryHealthWidget.tsx:65`,
  `PaybackSummaryWidget.tsx:55`, `TariffStatusBadge.tsx:66`.

### F-10 (MÉDIA) — Revogação de sessão: caminho sem `jti` (fail-open) sem teste direto

- `registerSession` é best-effort por desenho: sem delegate `session` ou com erro
  de `create`, retorna `false` e o login prossegue, com token **sem jti**
  (sessão não revogável) — `src/infrastructure/auth/sessionRegistry.ts:57-85`
  (comentário em `:57`, avisos em `:65,83`). Chamadores: `login.ts:179`,
  `login-2fa.ts:222`, `register.ts:165`.
- Na validação, token sem `jti` **pula** a consulta ao registro de sessão
  (`src/infrastructure/auth/sessionHelper.ts:222-231,243-250`): revogar sessões
  não afeta tokens legados/sem registro até expirar ou até um bump de
  `tokenVersion`.
- Nenhum teste importa `registerSession`/`revokeSessionById`/`revokeOtherSessions`
  diretamente (busca nos 64 arquivos: 0). O caminho fail-open é exercido
  incidentalmente — os warnings `[SessionRegistry] Cliente Prisma sem delegate`
  apareceram no stderr das execuções (ex.: `persistentSessionFlow.test.ts`,
  `twoFactorFlow.test.ts`) — sem asserção sobre o comportamento.
- `DELETE /api/auth/sessions/:id` protege cross-user no código
  (`sessionRegistry.ts:158` filtra `userId`), mas `sessionsApi.test.ts:115-191`
  só testa o próprio usuário (listar, revogar outras, recusar a atual, revogar
  secundária): não há caso tentando revogar a sessão de outro usuário.
- O que está bem coberto (sequencial): mismatch de `tokenVersion` rejeita
  (`sessionRevocation.test.ts:94`), logout incrementando versão (`:119`),
  change-password (`:173`) e troca de e-mail no profile (`:218`) rotacionando
  cookie. Os incrementos são atômicos (`{ increment: 1 }` em
  `change-password.ts:163`, `profile.ts:239`, `logout.ts:48`).

### F-11 (MÉDIA) — Assinatura EcoFlow e cliente HTTP com cobertura indireta e baixa

- `EcoFlowSignatureCalculator.ts` (28.57%, 18/63): `flattenParameters` (`:27`),
  `buildStringToSign` (`:113`) e `calculateSignature` (`:147-161`) montam a string
  assinada de toda chamada à EcoFlow. A suíte exercita o calculador quase só por
  trás de `EcoFlowHttpClient` mockado (a maioria das suítes de automação mocka o
  cliente inteiro, ex. `automationConcurrencyAndLock.test.ts:26`).
- `EcoFlowHttpClient.ts` em 48.29% (184/381): os testes reais do cliente são
  `EcoFlowHttpClientDiscover.test.ts` (fetch stubado, ex. `:39-66` e retry 401 em
  `:68`) e os trechos de certificação MQTT em `ecoflowAllowlist.test.ts:153-219`
  e `etapa4Hardening.test.ts:236-244`. Restam ~197 linhas sem cobertura (baseline
  `docs/qa/coverage-baseline.md:37`), incluindo caminhos de erro de comandos de
  controle além do descoberto.
- Valores de apoio baixos no mesmo caminho: `SignatureDigest.ts` 57.14% (4/7).

### F-12 (MÉDIA) — `EcoFlowTestUseCase` (atuação AC real) com 0% de cobertura

- `src/application/EcoFlowTestUseCase.ts:24-94` implementa `executeTestAc` e
  `executeTestTelemetry` chamando o cliente EcoFlow real por injeção. Cobertura
  nova: **0/21 linhas v8, 0 funções**.
- O endpoint que o usa, `src/pages/api/test-control.ts:200-208`, tem 69.76% e é
  testado com o use case **mockado**
  (`rateLimiterAndTestControl.test.ts:30` faz `vi.mock` de
  `application/EcoFlowTestUseCase`). Portanto a lógica real — detecção de falha por
  substring `"Falha"/"Erro"` na mensagem (`EcoFlowTestUseCase.ts:31`), montagem do
  resumo e captura de exceção (`:51-58,86-93`) — nunca é executada em teste.
- Risco de fragilidade: se o cliente devolver sucesso com a palavra "Erro" no
  feedback (ou falha sem essas substrings), o resultado inverte sem teste que pegue.

### F-13 (MÉDIA) — Massa de páginas/componentes/contexto com 0% (a reimplementar no nativo)

- Páginas fora de api: 11 arquivos, 0% nas duas medições (§3.3). Nenhum teste unitário
  renderiza `index.tsx`, `settings.tsx`, `automations.tsx`, `login.tsx` etc.
  O que existe de proteção para essas telas é E2E não executado nesta auditoria (F-19).
- Componentes: 13 de 14 com 0%; só `ConnectionStatusIndicator.tsx` tem teste
  (7 testes). Inclui widgets com polling próprio (F-09) e o modal de exportação.
- `src/context/AuthContext.tsx`: 0/99 linhas, sem teste — é a fonte de sessão do
  lado cliente que o app nativo precisará reimplementar (incl. reação a 401/revogação).
- Para a fase nativa, toda essa lógica de tela terá de ser reconstruída sem rede de
  segurança unitária prévia; os contratos hoje só estão implícitos nas páginas.

### F-14 (MÉDIA) — Baseline documentada está defasada e a margem do ratchet é fina

- `docs/qa/coverage-baseline.md:3` mediu em 2026-12-02 (9256 linhas v8);
  a medição de 09/12 totaliza 9440 linhas v8 e lines% caiu de 57.07 → 56.59
  (threshold 56, margem de 0.59pp — `vitest.config.mts:42-45`).
- Por área, baseline × medição nova: `infrastructure` 78.94% → 76.90% de linhas;
  `application` 85.68% → 83.80% de linhas (o `OrchestratorSyncUseCase` cresceu:
  v8 419 → 448 linhas; `statistics.tsx` 228 → 265 v8).
- O documento continua útil como foto de 02/12, mas não deve ser usado como número
  corrente para planejar a fase nativa; a fonte corrente é a §3 deste relatório
  (e o `coverage/coverage-summary.json` regenerado).

### F-15 (BAIXA) — Teardown de SSE: caminho feliz coberto, bordas não

- Bem coberto: headers/snapshot inicial (`telemetryStream.test.ts:126`), broadcast
  (`:142`), keep-alive de 15s (`:161`) e cancelamento ao fechar (`:179` —
  "previne vazamento de memória cancelando intervalo e removendo listener").
- O handler é defensivo: escrita em try/catch (`stream.ts:101-116,122-128`),
  cleanup idempotente com guarda (`:131-139`) registrado em `close`/`finish` de
  request e response (`:141-144`).
- Bordas sem teste: (a) desconexão **durante** o `await buildKioskTelemetryExtras`
  inicial (`:86-90`), pois o primeiro `response.write` (`:95`) está fora de try;
  (b) fechamento duplo (close+finish) — a guarda existe (`:132-135`) mas não é
  exercitada duas vezes no teste; (c) consumidor lento: o retorno de
  `response.write` (`:111,124`) é ignorado (sem backpressure); (d) refresh
  assíncrono de extras a cada telemetria (`:105-109`) pode concluir após o cleanup e
  só atualiza a variável local — inofensivo hoje, mas a ordem extras×snapshot não
  é fixada por teste. Cobertura do handler: 78.69% das linhas.

### F-16 (BAIXA) — `rollbackAtsSwitchClaim` restaura timestamp incondicionalmente

- O rollback decrementa o contador (com guarda `> 0`) e restaura
  `atsLastSwitchedAt` para o valor anterior
  (`src/infrastructure/repositories/ConfigurationRepository.ts:332-343`).
  O próprio código registra a limitação: "trava exata por claimedAt só se surgir
  corrida real" (`:331`).
- Se outro processo reivindicar uma nova comutação entre o claim e o rollback
  tardio, o rollback sobrescreve o timestamp do claim novo e decrementa o ciclo
  dele. Testes são sequenciais (`ConfigurationRepository.test.ts:286,307,319`).
  A janela de debounce de 15s (`ConfigurationRepository.ts:361-366`) torna o caso
  raro — daí BAIXA.

### F-17 (BAIXA) — Corridas benignas em revogação/validação de sessão

- `revokeSessionById` faz leitura (`sessionRegistry.ts:158-164`) e depois
  `update` (`:170`) sem condição sobre `revokedAt`: dois DELETEs concorrentes na
  mesma sessão ambos retornam sucesso em vez de o segundo receber 404. Efeito
  apenas semântico (a sessão é revogada uma vez no banco).
- A validação lê `tokenVersion`/registro e só então a requisição prossegue
  (`sessionHelper.ts:180-199`): uma revogação que aterrissa entre a checagem e o
  handler ainda serve aquela requisição. Janela intrínseca de qualquer checagem
  prévia; registrada para a fase nativa não depender de revogação instantânea
  no cliente (o cliente deve tratar 401 na requisição seguinte).

### F-18 (BAIXA) — Lentidão determinística e relógios reais (watchlist de flakiness)

- **`scrypt` real:** hashing/verificação de senha custam 334–667ms por teste
  (`passwordValues.test.ts` 402ms; `sessionRevocation.test.ts` 491ms/392ms;
  `twoFactorFlow.test.ts` 352ms/415ms; `persistentSessionFlow.test.ts` 667ms).
  Determinístico nesta máquina, mas são os testes de auth mais sensíveis a CPU de CI.
- **Sleep real de 50ms:** `mqttFirstTelemetry.test.ts:539`
  (`await new Promise((resolve) => setTimeout(resolve, 50))`) — único sleep real
  direto em teste; depende de escalonamento do SO.
- **Relógio real:** 12 usos de `Date.now` em 6 arquivos de teste
  (`sessionTouch.test.ts`, `AtsHealthBackend.test.ts`,
  `ecoflowBmsUnifiedDecoding.test.ts`, `weatherRisk.test.ts`,
  `sessionsApi.test.ts`, `dashboardStatusMqttFirst.test.ts`), nem todos com fake
  timers (10 arquivos usam `useFakeTimers`). Testes de janela temporal que leem o
  relógio real podem flakar perto de viradas de minuto/dia.
- **Teste único pesado:** `statisticsEtapa2.test.ts` tem 1 teste de 1261ms
  (arquivo de 1267ms) — agregações reais em memória; margem até o timeout de 10s
  é confortável, mas é o maior teste não-relacionado a rede/senha.
- Nenhum `Math.random` em testes (busca: 0), nenhum `.skip/.only/.todo` — a suíte
  não tem flakiness "declarada", só os pontos acima + F-01.

### F-19 (BAIXA) — E2E (Playwright) existe mas não foi executado nesta fase

- 11 specs em `e2e/` (`analytical-reports`, `auto-storm-flow`, `battery-health`,
  `live-telemetry-sse`, `mobile-pwa`, `multitemporal-kiosk`, `payback-roi`,
  `sec-etapa2/3/4`, `security-hardening`, `tariff-time-of-use` — contagem por
  arquivo) + fixtures (`e2e/fixtures/android-proxy.mjs`, `live-telemetry.json`).
- `playwright.config.ts:24-40` sobe `next start` com `...process.env` no
  `webServer.env`: rodar E2E exigiria um banco descartável dedicado e ambiente
  isolado, fora do permitido nesta fase (nunca o `.env`/banco real). O script
  `test:e2e` está em `package.json:14`.
- Consequência: a cobertura **comportamental** das páginas (0% unitário, F-13)
  depende desses specs, cujo estado atual (verde/vermelho) é **desconhecido**
  nesta auditoria — não foram rodados nem lidos como evidência de execução.

### F-20 (BAIXA) — Persistência de telemetria com read-modify-write em `maxRecordedBatteryTemp`

- `ConfigurationRepository.ts:204-233` monta `updateData` a partir da leitura
  anterior — inclusive `Math.max(previousMax, bms.tempCelsius)` (`:216`) — e grava
  com `update` (`:231-233`). Duas escritas de telemetria concorrentes para o mesmo
  usuário podem perder o recorde intermediário (lost update do máximo).
- Impacto limitado a uma estatística de saúde da bateria; sem teste concorrente
  (os testes de repositório são sequenciais, ex. `ConfigurationRepository.test.ts:24,111`).
- Contraste positivo no mesmo arquivo: `incrementAtsCycle` usa
  `{ increment: 1 }` atômico (`:345-355`) e `tryClaimAtsSwitch`, `updateMany`
  condicional (`:368-382`) — o padrão atômico já existe no código, só não foi
  aplicado aqui.

## 6. Matriz de concorrência (cobertura por tema)

| Tema | Estado | Evidência principal |
|---|---|---|
| Transações/race em **settings** | **Sem cobertura** (F-03) | read-modify-write `settings.ts:458,795`; testes sequenciais `settingsAdvancedPersistence.test.ts:135` |
| Transações/race em **automations** | **Sem cobertura** (F-03/F-04) | `automations.ts:136-151` upsert sem teste; handler 0/49 linhas |
| Mutex de sync por usuário (mesmo processo) | Coberto | `automationConcurrencyAndLock.test.ts:133,189`; prod `OrchestratorSyncUseCase.ts:104-119` |
| Claim cross-process de comutação ATS | Parcial (fake DB) | prod atômico `ConfigurationRepository.ts:368-382`; teste c/ fake `ConfigurationRepository.test.ts:129-144`; abort c/ mock `automationConcurrencyAndLock.test.ts:494` |
| Idempotência de POSTs de controle | **Parcial/frágil** (F-02) | storm-mode check-then-act `storm-mode.ts:86-126`; teste sequencial `SecurityRegressionSuite.test.ts:217`; sem `Idempotency-Key` em `src/` |
| Teardown de SSE | Parcial (F-15) | feliz coberto `telemetryStream.test.ts:179`; bordas §F-15 sem teste |
| Sobreposição de cron | **Sem cobertura concorrente** (F-07) | `sync.ts:141`, `telemetry-rollup.ts:109-112`, `daily-report.ts:131-139` |
| Cache cross-user | Parcial (F-08) | chave=`userId` correta `statistics.ts:717,1174`; teste single-user `statisticsCache.test.ts:84-215`; sem invalidação (`statistics.ts:125` sem chamadores) |
| Revogação de sessão | Parcial (F-10/F-17) | sequencial coberto `sessionRevocation.test.ts:94-218`, `sessionsApi.test.ts:115-191`; fail-open sem jti `sessionRegistry.ts:57-85` sem teste direto; cross-user DELETE sem caso |
| Ordem de respostas em polling | **Sem cobertura** (F-09) | sem guarda em `useLiveTelemetry.ts:264-298` e `useVisibilityPolling.ts:100-109`; testes sequenciais com fake timers |
| Rollback de claim ATS | Parcial (F-16) | sequencial `ConfigurationRepository.test.ts:286,307,319`; limitação em `ConfigurationRepository.ts:331` |
| Max de temperatura (telemetria) | **Sem cobertura concorrente** (F-20) | read-modify-write `ConfigurationRepository.ts:204-233` |

## 7. Testes flaky/lentos evidentes (síntese)

Ordem decrescente de risco de flakiness observada:

1. **F-01 — Etapa 3 / Telegram real (10509ms no arquivo; testes de 2025–6117ms).**
   Latência de rede externa com timeout de 8000ms por envio
   (`NotificationDispatcher.ts:34`) contra orçamento de 10000ms/teste
   (`vitest.config.mts:23`). Offline, tende a timeout; lento, tende a estourar.
2. **scrypt real em auth (334–667ms/teste)** — `passwordValues.test.ts:402ms`,
   `sessionRevocation.test.ts:491,392ms`, `twoFactorFlow.test.ts:352,415ms`,
   `persistentSessionFlow.test.ts:667ms`. Sensível a CPU de CI, com folga de ~15x.
3. **`statisticsEtapa2.test.ts` — 1261ms num único teste** de agregações.
4. **Sleep real de 50ms** em `mqttFirstTelemetry.test.ts:539`.
5. **Relógio real** (`Date.now`) em 6 arquivos (§F-18), nem todos sob fake timers.
6. **Custo de import/spawn:** 16.01s de parede com import 62% e workers isolados
   (~847ms de startup por arquivo, 64 workers) — a suíte é dominada por partida de
   worker, não pelos asserts. Não é flaky, mas limita detectar regressão de lentidão.

Nenhum teste usa `.skip/.only/.todo`, `Math.random` não aparece nos testes, e duas
execuções independentes (simples e com cobertura) produziram **616/616 verdes** com os
mesmos guardas de ambiente.

## 8. Sugestões de testes para o app nativo (somente sugestões — nada implementado)

O `android/` atual é um invólucro TWA: `android/app/src/main/AndroidManifest.xml`
declara a atividade `.WattFlowActivity` com `DEFAULT_URL` de Custom Tab
(`android.support.customtabs.trusted.DEFAULT_URL`), e em `android/app/src` há um
único Java (`WattFlowActivity.java`), sem Kotlin/Dart/testes. As sugestões abaixo
servem tanto a um app JVM/Kotlin (coroutines/Compose) quanto a Flutter, e miram
diretamente os achados desta auditoria:

### 8.1 Unitários (JVM `test/` ou Flutter `test/`)

- **Guarda de rede zero:** regra de suíte que falha qualquer HTTP não mockado
  (MockWebServer sem dispatcher permissivo no JVM; `HttpOverrides`/`MockClient` no
  Flutter) — lição direta do F-01. Nenhum teste deve conhecer `api.telegram.org`,
  CallMeBot ou a EcoFlow por URL real.
- **Settings/automations concorrentes:** repositório fake com atraso injetável
  entre leitura e escrita; dois saves sobrepostos provando que (a) segredo rotacionado
  não volta (F-03), (b) edição de aba A não perde campo da aba B; se o contrato ganhar
  versão otimista/`updatedAt`, testar o conflito 409 → retry com merge mascarado.
- **Comandos de controle idempotentes:** toda ação física (AC on/off, storm-mode)
  com UUID gerado no cliente (outbox) e reenvio em retry seguro; testar duplicidade
  de toque, retry após timeout sem resposta e resposta tardia (F-02). No JVM,
  `runTest` + `TestDispatcher`; no Flutter, `fakeAsync`/providers com `Future`
  controlável por `Completer`.
- **Claim e debounce:** extrair a máquina de estados da comutação (claim → comando →
  confirmação/rollback) como reducer puro testável sem Android: claim vencido,
  rollback tardio **não** sobrescreve claim novo (F-16), falha silenciosa da API
  libera retry exatamente 1x (já bem testado hoje em
  `automationConcurrencyAndLock.test.ts:361,401` — portar os casos como golden).
- **Assinatura EcoFlow:** vetores dourados (flatten/buildStringToSign/HMAC) gerados
  dos casos atuais do `EcoFlowHttpClient` (F-11), com params aninhados, arrays,
  nulos e ordenação de chaves; o mesmo vetor deve passar em TS e no nativo.
- **Telemetria/SSE:** cliente SSE com lifecycle explícito — conectar, snapshot,
  broadcast, keep-alive, **desconectar durante o handshake**, fechar 2x, reconexão
  com backoff; provar unsubscribe único e zero escrita após close (F-15).
- **Polling ordenado:** `StateFlow`/notifier que descarta resposta mais velha que a
  última aplicada (ou serializa polls com guarda em voo); testar duas respostas
  resolvendo fora de ordem com deferreds manuais, pausa em background e retomada
  com refresh único (F-09). Equivalente web hoje ausente.
- **Cache por usuário:** chave composta `userId+endpoint+params`, teste com dois
  usuários intercalados e invalidação ao mutar settings/automations (F-08); no nativo,
  cache em disco (Room/Hive/SQLite) por usuário com troca de conta limpando o anterior.
- **Sessão/revogação:** testar token sem registro/`jti` ausente como caso explícito
  (decidir fail-open vs fail-closed **antes** de portar, F-10); 401 em qualquer
  repositório limpa tokens e volta ao login; revogar outra sessão não derruba a atual;
  tokens legados expiram como previsto. Armazenamento em Keystore/Keychain
  (EncryptedSharedPreferences/Keystore no JVM; flutter_secure_storage no Flutter)
  com teste de rotação de chave em instrumentado.
- **Cron/tarefas em segundo plano:** trabalho único por tipo (WorkManager
  `enqueueUniqueWork` com política explícita; no Flutter, workmanager/
  background-fetch equivalente), provando que segunda invocação sobreposta é
  ignorada ou enfileirada — nunca duplicada (F-07).
- **Tempos:** virtual clock em tudo (injetar `Clock`/fonte de tempo, usar
  `TestScope`/fake async); proibir sleep real e `Date.now()` direto em teste (F-18).
  Manter `scrypt`/hash pesado fora de teste unitário de UI (fake hasher) para não
  repetir a lentidão de auth (334–667ms/teste).

### 8.2 Instrumentados / UI (JVM `androidTest/` ou Flutter `integration_test/`)

- Fluxos ponta a ponta contra **servidor fake local** (mesmo MockWebServer com
  roteiro SSE/polling): login, 2FA, dashboard (estados LIVE/POLLING/OFFLINE),
  settings com segredos mascarados, automations (limiares), storm-mode, push.
- Ciclo de vida: rotacionar/background/kill no meio de um comando de controle e de
  um poll; voltar do background deve reconciliar estado sem reemitir comando (F-02/F-09).
- Teardown de SSE/stream ao sair da tela e ao trocar de usuário; verificar ausência
  de vazamento por contagem de assinaturas (F-15).
- Troca de conta: logout/login de outro usuário não pode reusar cache, snapshot nem
  stream do anterior (F-08/F-10); revogação remota (outro aparelho revoga) derruba
  a sessão no próximo 401.
- Acessibilidade/screenshot para dashboard e kiosk, paridade de contratos com a PWA
  atual via fixtures JSON compartilhadas (os `format` de resposta de hoje em
  `e2e/fixtures/live-telemetry.json` são bons candidatos a golden files).
- E2E web atual (11 specs Playwright, F-19) deve ser refeito **antes** de qualquer
  corte de paridade: rodar primeiro contra banco/server descartáveis dedicados.

### 8.3 Processo (aprender com a suíte atual)

- Setup global de teste que torne vazamento impossível por construção: banco/servidor
  fake obrigatório, rede externa negada por padrão, relógio virtual (F-01/F-06).
- Thresholds de cobertura **por camada** com baseline datada (evitar o agregado que
  escondeu `EcoFlowTestUseCase` 0% e páginas 0% — F-12/F-14): telas novas nascem com
  teste de widget/componente correspondente.
- Toda alegação de atomicidade/idempotência no código exige um teste **concorrente**
  entrelaçado (dois atores), não só sequencial repetido (F-02/F-07).

## 9. Pontos fortes verificados (não são achados)

- **Suíte verde e completa no escopo unitário:** 616/616 em duas execuções
  independentes (simples e com cobertura), 0 pulados, `tsc --noEmit` limpo, CI com
  typecheck + coverage (`ci.yml:44,47`) e ratchet de cobertura configurado
  (`vitest.config.mts:41-46`).
- **Mutex de automação por usuário bem testado:** deduplicação no mesmo processo
  e independência entre usuários (`automationConcurrencyAndLock.test.ts:133,189`),
  cooldown de override manual com bypass crítico (`:223,230,286`), falha silenciosa
  da EcoFlow liberando retry sem registrar comutação (`:361,401`) e dedup de
  Telegram liberando slot em falha (`:535`).
- **Claim cross-process existe no código** (`updateMany` condicional,
  `ConfigurationRepository.ts:368-382`) e o caminho `claimed=false` aborta comando
  e alerta (`automationConcurrencyAndLock.test.ts:494`) — o gap é só a prova contra
  Postgres real (F-05), não o desenho.
- **SSE defensivo:** cleanup idempotente multi-evento (`stream.ts:131-144`),
  escritas protegidas por try/catch (`:101-128`) e teste de vazamento (`:179`).
- **Sessão:** incrementos atômicos de `tokenVersion`, validação contra o banco a
  cada request (`sessionHelper.ts:180-199`), revogação por `jti` com checagem de
  dono (`sessionRegistry.ts:158`) e suítes dedicadas (`sessionRevocation`,
  `sessionsApi`, `persistentSessionFlow`, `sessionTouch`).
- **Controllers de hook testáveis:** lógica de SSE/polling/visibilidade extraída em
  classes puras com testes de transição de estado
  (`useLiveTelemetry.test.ts:8`, `useVisibilityPolling.test.ts:7`) — o padrão a
  portar para o nativo é esse, não a tela.
- **Domínio bem coberto:** 90.41% de linhas em `src/domain` (tarifas, payback,
  agregações, bateria, histerese), com defaults/fail-safe exercitados
  (ex.: `nightfallAcTransition.test.ts`, `daylightOnlyAutomation.test.ts`).

## Apêndice A — Inventário de testes existentes (64 arquivos)

Incluídos por `vitest.config.mts:20` (`src/**/*.test.{ts,tsx}` e
`src/**/*.spec.{ts,tsx}`; todos os arquivos atuais são `.test.*`):

| Área | Arquivos de teste | Destaques |
|---|---|---|
| `src/infrastructure/services/__tests__` | 15 | automação/concorrência, MQTT-first, retenção, weather, daylight/nightfall |
| `src/infrastructure/security/__tests__` | 7 | regressão, hardening, rate-limit, criptografia, headers PWA |
| `src/infrastructure/auth/__tests__` | 4 | sessão persistente, touch, segredo, TOTP |
| `src/infrastructure/repositories/__tests__` | 3 | repositório de configuração, ATS health, etapa 1 |
| `src/infrastructure/http/__tests__` | 1 | discover/credenciais EcoFlow |
| `src/infrastructure/notifications/__tests__` | 1 | web-push + dispatcher |
| `src/pages/api/__tests__` | 14 | settings, estatísticas (6), SSE, rollup cron, fail-closed |
| `src/pages/api/auth/__tests__` | 4 | registro/passkey, revogação, sessões, 2FA |
| `src/domain/services/__tests__` | 8 | agregação, bateria, payback, tarifas, rollup |
| `src/domain/values/__tests__` | 1 | senhas (scrypt) |
| `src/hooks/__tests__` | 2 | telemetria ao vivo, polling por visibilidade |
| `src/components/__tests__` | 1 | indicador de conexão |
| `src/lib/__tests__` | 1 | telemetria do kiosk |
| `src/utils/__tests__` | 2 | saúde ATS, moeda |
| **Total** | **64** | |

E2E fora do Vitest: 11 specs Playwright em `e2e/` (F-19), não executados aqui.

## Apêndice B — Resumo executivo para a próxima fase

- Suíte atual: **verde** (616/616, duas execuções), typecheck limpo, cobertura
  global de linhas **56.59%** (margem de 0.59pp sobre o ratchet).
- Bloqueios para confiar na migração nativa sem antes endereçar (sugestões, não
  correções desta fase): **F-01** (teste com rede real), **F-02** (idempotência
  não atômica do storm-mode), **F-03** (race de settings), **F-04** (APIs de
  controle sem teste), **F-05/F-06** (integração com banco real e guarda estrutural
  de isolamento), **F-13** (telas 0% a reimplementar).
- Nenhum código de produção foi alterado por esta auditoria. Os únicos artefatos
  gerados são este relatório e a pasta `coverage/` (já existente, regenerada pela
  medição da §1.3).






