# F7C — Backend M5: freeze de contrato + fix A1 (discover 400) + SEN-44 + SEN-14/15

Branch: `feat/android-native` (confirmada). Escopo: somente backend web (`src/`, `prisma/`) + CTs + este
log. Sem `android/`, sem `src/pages/settings.tsx` (A3 é do PixelCraft), sem commits.

Pré-leituras: `impl-ct-testnotification-discover.md` (F7A: A1–A6 com donos), `certificacao-m4-certifier.md`
§3 (porteiras M5), `plano-app-nativo.md` §5.5, `runbook-smoke-descartavel.md` (nunca `prisma db push` com
`.env` presente; pre-flight allowlist; PG só descartável loopback).

Baseline medido antes das edições: **725 passed + 11 skipped** (77 arquivos passed, 79 no total), idêntico
ao F7A. Suíte depois: **732 passed + 12 skipped** (79 passed, 82 no total) — delta exato: +7 testes unit
novos, +1 gated novo (skipped sem env). Focados F7C: **50/50** (7 arquivos). `npx tsc --noEmit`: **0 erros**.

## 1) GET /api/settings — freeze (mascarado)

Auth por cookie web ou Bearer mobile (transporte CSRF do contrato A1). Sem sessão = 401 tipado.

- **Sem configuração salva:** `200 {success:true, message:"Nenhuma configuração cadastrada."}` **sem campo
  `data`** (o cliente deve tratar `data` ausente como "sem configuração"; `updatedAt` efetivo é null).
- **Com configuração:** `200 {success:true, message, data:{...}}`. Segredos **nunca** trafegam: só
  `has*` (boolean) + `*Masked` (máscara irreversível `maskSecretIrreversible`). `data.updatedAt` (ISO) é a
  versão otimista que o POST versionado exige (§2).

Campos de `data` por seção (tipos da interface `SettingsResponseData`, `settings.ts:35-145`):

- **Credenciais EcoFlow/Tuya:** `ecoflowEndpointRegion:string`, `ecoflowAccessKey:string` (access key em
  texto — não é segredo), `hasEcoflowAccessSecret:boolean`, `ecoflowAccessSecretMasked:string`,
  `ecoflowSerialNumber:string`; `tuyaAccessId`, `hasTuyaAccessSecret`, `tuyaAccessSecretMasked`,
  `tuyaDeviceId`, `tuyaEndpointRegion`.
- **Notificações:** `hasTelegramBotToken`, `telegramBotTokenMasked`, `telegramChatId`,
  `whatsappPhoneNumber`, `hasWhatsappApiKey`, `whatsappApiKeyMasked`, `isNotificationActive`,
  `isWebPushActive`, `criticalAlertChannel`, `isDailyReportActive`, `dailyReportTime`,
  `dailyReportMetricGeneration/Savings/AtsCycles/Soc` (booleans), `lastDailyReportSentAt:string|null`.
- **Economia/CAPEX/tarifas:** `energyCostPerKwh:number`, `currencySymbol`, `batteryCapacityWh:number`,
  `totalCapexBrl:number`, `installationDate:string|null`, `annualEnergyInflationRate:number`,
  `targetPaybackYears:number`, `capexNotes:string|null`, `latitude:number|null`, `longitude:number|null`,
  `isDynamicTariffActive`, `peakTariffPerKwh`, `intermediateTariffPerKwh`, `offPeakTariffPerKwh`,
  `peakStartTime/peakEndTime`, `intermediateStartTime1/EndTime1`, `intermediateStartTime2/EndTime2`,
  `intermediateStartTime/EndTime:string|null`, `peakReserveThreshold:number`, `peakDischargeReserveLimit`,
  `isTimeOfUseActive`, `timeOfUseWeekdaysOnly`, `blockAcChargingDuringPeak`, `inverterMaxWatts`.
- **Alertas:** `isAlertOnBlackout`, `isAlertOnGridRestore`, `isAlertOnThermalRisk`, `isAlertOnAtsFailure`,
  `alertCooldownMinutes:number`.
- **BMS/ATS (leitura):** `atsLifespanCycles:number`, `atsCurrentCycles:number`,
  `atsLastSwitchedAt:string|null`, `lastBatteryTempCelsius:number|null`, `lastBatterySoh:number|null`,
  `lastBatteryCycles:number|null`, `maxRecordedBatteryTemp:number|null`, `thermalWarningThreshold`,
  `thermalShutdownThreshold`, `isThermalProtectionActive`, `isThermalThrottleActive`, `isThermalCutoffActive`,
  `thermalThrottleTempThreshold`, `thermalCutoffTempThreshold`, `thermalRecoveryTempThreshold`,
  `thermalThrottleSpeedWatts`, `lastThermalEventAt:string|null`, `lastThermalActionMessage:string|null`,
  `ecoFlowStatus` (handshake/status tracker, pode ser `null`).
- **Outros:** `isStormModeActive`, smart charging (`isSmartChargingActive`, `min/max/currentAcChargingWatts`,
  `chargeOnlyOffPeak`, `cloudyPrechargeActive`, `lastSmartChargeAdjustAt`), auto-storm
  (`isAutoStormActive`, `autoStormReserveThreshold`, `autoStormRainThresholdMm`, `autoStormPrechargeAc`,
  `isStormAlertActive`, `lastStormAlertCode/Description/TriggeredAt/EndedAt`), `isAdaptiveHysteresisActive`,
  `isDaylightOnlyActive`, `minAdaptiveThreshold`, `maxAdaptiveThreshold`, `hysteresisWindowMinutes`, `updatedAt:string|null`.

## 2) POST /api/settings — freeze (semântica vigente pós-M3D-B1/M4)

- **Auth/CSRF:** sessão cookie (exige `Origin`) ou Bearer (dispensa `Origin`). Sem sessão = 401.
- **Corpo:** validado por `settingsPostBodySchema` (zod, `apiSchemas.ts:88`). Chave fora do schema é
  **descartada silenciosamente** (strip do zod). Server-owned (presentes no GET, **ausentes** do schema de
  POST — enviar não tem efeito): `atsLastSwitchedAt`, `lastBatteryTempCelsius`, `lastBatterySoh`,
  `lastBatteryCycles`, `maxRecordedBatteryTemp`, `lastDailyReportSentAt`, `lastSmartChargeAdjustAt`,
  `lastThermalEventAt`, `lastThermalActionMessage`, `ecoFlowStatus` e os ecos de leitura
  `has*`/`*Masked`. Graváveis (estão no schema): `atsLifespanCycles`, `atsCurrentCycles` e todo o restante
  das seções da §1.
- **Segredos:** valor mascarado (`••••`, via `isUnchangedOrMaskedSecret`) ou vazio = **mantém o armazenado**;
  valor novo explícito substitui (cifrado no servidor). Vale para EcoFlow/Tuya/Telegram/WhatsApp secrets.
- **Versionamento otimista (contrato vigente, não PATCH puro — Certifier M4 §3):** campo
  `expectedUpdatedAt` (ISO lido do GET; `null` explícito ≡ ausente = primeira configuração).
  - Bearer **com** linha existente **sem** versão → `400 {success:false, error:"version_required"}`.
  - Versão stale → `409 {success:false, error:"settings_conflict", data:{updatedAt:<versão atual>}}`
    (null quando a linha não existe).
  - **Sem linha** → cria a configuração (qualquer transporte).
  - Cookie web legado sem versão → preservado (upsert histórico); com versão → mesma escrita condicional.
  - Escrita condicional é uma instrução atômica no banco (padrão SEN-01): comparar versão e escrever na
    mesma operação; campo ausente no corpo = não toca o campo (partial update por ausência).
- **Sucesso:** `200 {success:true, data:{updatedAt:<nova versão ISO>}}` e **só então** limpa os caches
  SEN-24 (`clearStatisticsCache()` + `clearPaybackCache()`, `settings.ts:1028-1029`). 409/400/500 **nunca**
  limpam. O save também chama `stopStream(userId)` do MQTT (`settings.ts:1031`) para o stream reiniciar com
  as credenciais novas — SEN-14 (§7) protege starts em voo dessa troca.

## 3) POST /api/devices/discover — freeze + fix A1

Handler real `src/pages/api/devices/discover.ts:34`. Auth/CSRF como §2; rate-limit IP 30/min e
usuário 20/min (429). Parse de corpo **ad-hoc, sem zod** (A6 segue backlog — fora desta fatia).

Request (todos opcionais; precedência corpo > salvo > default):

- Credenciais: `accessKey` ou `ecoflowAccessKey`; `accessSecret` ou `ecoflowAccessSecret`. Secret
  mascarado (`••••`) ou ausente cai para o **armazenado descriptografado**. Sem access key/secret
  efetivos → `400` "Credenciais da EcoFlow … ausentes".
- Endpoint: `baseUrl` tem precedência sobre `endpointRegion`; ausentes → região salva ou
  `https://api.ecoflow.com`. Allowlist estrita: apenas `https://api.ecoflow.com` e
  `https://api-e.ecoflow.com` (`ecoflowAllowlist.ts`).

Respostas:

- Sucesso: `200 {success:true, message:"<n> dispositivo(s) encontrado(s)…", devices:[EcoFlowBoundDevice], count:n}`.
  Lista vazia é sucesso (`count:0`), não erro.
- Falha upstream da EcoFlow: `400 {success:false, message:<erro>, devices:[], count:0}`.
- **Endpoint fora da allowlist (fix A1/F7C):** `400 {success:false, error:"invalid_endpoint_region",
  message:"Região de endpoint EcoFlow inválida ou não permitida…", devices:[], count:0}` — antes era
  500 genérico com a mensagem do resolver ecoando o input. A mensagem nova é estática (não ecoa
  host/segredo do corpo) e o cliente EcoFlow **nunca é construído** nesse ramo (provado por CT:
  0 construções, fetch não chamado). Outros 500 (auth/config) intactos.
- **Não escreve nada:** o handler só lê a configuração (`findUnique`); nenhuma persistência e nenhuma
  auto-seleção de serial (CTs F7A provam `update/create/upsert` nunca chamados, inclusive com lista
  vazia e com sucesso cheio). Salvar a estação escolhida é um `POST /api/settings` separado, após
  seleção+confirmação explícitas na tela M5 (plano A4/§5.5).

## 4) POST /api/test-notification — freeze (A2/A5, sem mudança de produção)

Nenhum defeito novo exposto pelos CTs focados (14 do F7A verdes na suíte): **nenhuma linha de produção
alterada** nesta rota.

- **Sempre 200 no desfecho de entrega:** `{success:boolean, message:string, channel, errorDetails:string|null}`
  — sucesso e falha de entrega do canal têm o mesmo status; o resultado mora no corpo (`success` +
  `errorDetails`). O cliente M5 deve tratar pelo corpo, nunca por toast de status.
- Canais reais (enum do schema): `TELEGRAM`, `WHATSAPP`, `WEB_PUSH`. Pré-requisitos por canal:
  - `TELEGRAM`: bot token + chatId (corpo > armazenado; mascarado/vazio = armazenado). Falta algum →
    `400 {success:false, message, channel:"TELEGRAM"}`.
  - `WHATSAPP`: telefone (com DDI/DDD) + API key (mesma precedência/máscara). Falta algum → `400` análogo.
  - `WEB_PUSH`: só sessão (destino `{userId}`); **web-push ≠ push do app** (FCM é M7 — não prometer
    WebPush como push nativo).
- `500` só em falha interna (ex.: descriptografia da chave WhatsApp salva). Rate-limit: IP 10/5min,
  usuário 5/min → `429` sem despachar. Segredos nunca ecoados no corpo (só resultado + hora formatada).

## 5) GET /api/battery/health — freeze

- `200 {success:true, data:BatteryHealthMetrics}`; sem configuração → `404`; sem sessão → `401`.
- Campos de `data` (`BatteryHealthService.ts:3-27`): `currentTempCelsius`, `maxRecordedTempCelsius`,
  `thermalRiskLevel` (`OPTIMAL|WARM|THROTTLED|CRITICAL_CUTOFF`), `isThermalProtectionActive`,
  `isThermalThrottleActive`, `isThermalCutoffActive`, `thermalWarningThreshold`,
  `thermalShutdownThreshold`, `thermalThrottleSpeedWatts`, `bmsSohPercentage`, `bmsCycleCount`,
  `nominalLifespanCycles`, `remainingCyclesEstimate`, `estimatedHealthPercentage`,
  `estimatedYearsRemaining`, `dailyCycleRate`, `voltageVolts`, `amperageAmps`, `powerWatts`,
  `recentThermalTrend[{time,temperatureCelsius}]`, opcionais `isAnalyticalBms`, `hardwareStatus`,
  `isVoltageEstimated` (nulos quando sem fonte).
- Fontes por campo (cadeia): telemetria viva MQTT (≤5 min) → último log (`syncExecutionLog`) →
  `config.last*` (temp/cycles/soh). Volts/amps vêm **só** da telemetria viva (`powerWatts = V×A` quando
  ambos presentes). `batteryPercentage` da cadeia live→log alimenta os cálculos.
- Efeito de leitura: se temp+cycles+soh estiverem todos nulos, dispara fetch BMS da EcoFlow em
  background (no máximo 1×/15min por usuário, throttle em memória) e grava o resultado na configuração
  (`updateBmsTelemetry`). Com EcoFlow mockada no golden, os valores são os fixos do mock (§7 do log M4).

## 6) GET/POST/DELETE /api/appliances — freeze (+ SEN-44)

Auth por sessão (cookie/Bearer); POST e DELETE exigem CSRF do transporte. Escopo sempre a
`userConfigurationId` da sessão. Configuração é criada preguiçosamente (upsert SEN-44) em qualquer método.

- **GET:** auto-seed dos 6 defaults quando a lista está vazia — **idempotente** (unique
  `(userConfigurationId, name)` + `createMany skipDuplicates`, SEN-44/§7; GETs concorrentes no 1º uso
  convergem para 6 linhas). Resposta `200 data:{appliances[{id,name,category,averageWatts,
  isActiveInSimulation,icon,createdAt,updatedAt}], totalSimulatedWatts, simulatedRuntimeMinutes,
  formattedSimulatedRuntime, batteryCapacityWh, batteryPercentage}`. **Atenção:**
  `batteryPercentage` sem telemetria viva usa o fallback `80` do handler (`appliances.ts`) — é
  parâmetro do simulador de autonomia, **não** SOC medido; o runtime divide por `max(10W, total)`.
- **POST** (três formas, nesta ordem): lote `{applianceIds:string[], isActive?:boolean}` → `updateMany`
  escopado (200); toggle `{applianceId, isActiveInSimulation}` → 200 ou `404` se não pertence à config;
  criação `{name(1–64), category:ESSENTIAL|COMFORT|HEAVY|CUSTOM, averageWatts:int 5–10000,
  isActiveInSimulation?, icon?}` → `201` (data com o item criado e totais parciais dele). Nome já
  existente na config → **`409 {success:false, error:"duplicate_appliance_name"}`** (SEN-44/F7C).
  Corpo inválido → `400` com a primeira issue do zod.
- **DELETE:** `?id=` na query **ou** `body.id` → `200` removido; `404` não encontrado/não pertence;
  `400` sem id. Exclusão no cliente M5 é sempre confirmada (plano §5.5) — o backend não confirma nada.

## 7) Correções da fatia (evidência vermelho→verde)

### Fix A1 — discover: allowlist → 400 tipado (obrigatório da missão)

- `src/pages/api/devices/discover.ts`: resolução do endpoint envolvida em try/catch próprio →
  `400 {error:"invalid_endpoint_region", devices:[], count:0}` com mensagem estática (sem ecoar o
  input); `error?:string` adicionado à interface de resposta. O catch externo (500 de auth/config/
  upstream inesperado) ficou intacto, assim como a prova de não-construção do cliente.
- CT `devicesDiscoverContract.test.ts` atualizado (caso A1): espera 400 + código + ausência do host
  `evil.example.com` no corpo + 0 construções. **Vermelho antes** (1 failed/10 passed, 500≠400),
  **verde depois** (17/17 com o legado `discoverDevices.test.ts`).

### SEN-44 — seed de appliances sob concorrência (provado, corrigido)

Janela real confirmada por leitura (`appliances.ts` antigo: findUnique+create da config `:98-108` e
seed read-check-write `:112-121`, sem unicidade no schema) e **provada em Postgres real descartável**:
CT gated novo `appliancesSeedRace.it.test.ts` (2 GETs simultâneos, conta sem configuração) contra o
schema antigo retornou **500** num dos GETs (P2002 da criação lazy em corrida).

Correção (prescrição da auditoria SEN-44, `auditoria-sentinel.md:846-848`):

- Schema: `@@unique([userConfigurationId, name])` em `ApplianceLoadProfile`
  (`prisma/schema.prisma`) + migration
  `prisma/migrations/20261209120000_sen44_appliance_profile_unique_name/migration.sql`
  (`CREATE UNIQUE INDEX …`, gerada por `migrate diff` schema-antigo→novo).
- Handler: configuração via `upsert` no `userId` único **com fallback P2002→leitura da vencedora**
  (o upsert do Prisma faz SELECT+INSERT e ainda perde a corrida de criação — provado no gated: sem o
  fallback, um GET seguia 500 mesmo com upsert; padrão idêntico ao M3-B1 das automations); seed via
  `createMany({skipDuplicates:true})` + releitura; criação com nome duplicado captura `P2002` →
  `409 duplicate_appliance_name`.
- Verde: gated **1/1 em duas execuções** no container com o schema novo (unique index conferido via
  `pg_indexes`), ambos 200 e exatamente 6 linhas/nomes únicos; unitário novo
  `appliancesSeedContract.test.ts` 4/4 (upsert sem find+create, skipDuplicates, 409, 201 de controle).
  O fake legado de `IntelligenceSuiteEtapa4.test.ts` foi alinhado ao novo contrato interno do handler
  (`mockUpsertConfig` + setups nos 3 casos de appliances; asserções originais intactas) — 9/9 verde.

### SEN-14/15 — MQTT no save (provados com fake, corrigidos de forma contida)

CTs novos em `src/infrastructure/services/__tests__/mqttStreamLifecycle.test.ts` (fake MQTT no padrão
de `mqttFirstTelemetry.test.ts`), **vermelhos antes** dos fixes (SEN-15: `end` nunca chamado;
SEN-14: `mqtt.connect` chamado 1× mesmo após `stopStream`):

- **SEN-15:** `handleSubscriptionResult` recebe o cliente e, em erro de subscribe, chama
  `client.end(true)` (antes só logava) — sem stream fantasma "conectado" sem assinatura.
- **SEN-14:** mapa `streamGenerationsByUser` com token por usuário incrementado em `stopStream`
  (individual e em massa; nunca limpo). `startStream` captura a geração na entrada e confere após
  cada await (carga daylight, janela solar, certificado) — start obsoleto retorna sem conectar.
  O caminho do save (`settings.ts:1031` → `stopStream`) está coberto pelo caso SEN-14 do CT.
- Verde: lifecycle 3/3 (inclui controle start-normal) + regressão `mqttFirstTelemetry` e
  `mqttZeroSocDropoutPrevention` verdes na suíte. Nenhum handler precisou mudar fora o serviço.

### test-notification (item 5 da missão)

Nenhuma mudança de produção: os 14 CTs do F7A seguem verdes e nenhum defeito novo foi exposto.

## 8) Verificação real (antes/depois)

Ambiente das suítes: `DATABASE_URL`/`DIRECT_URL` dummy loopback + `DISABLE_LOCAL_CRON=true` (nunca o
`.env` real). Postgres real somente nos containers descartáveis SEN-44 (`wattflow-f7c-pg`, porta
55442, banco `wattflow_f7c_test`, senha aleatória só na sessão — runbook §1/§2: pre-flight allowlist,
`migrate diff`→SQL→`psql`, teardown completo de container+volume nas duas rodadas).

| Execução | Resultado |
| :--- | :--- |
| Suíte completa **antes** | 725 passed + 11 skipped (77/79 arquivos) |
| Focados F7C (7 arquivos: discover×2, testNotification, settingsConflict, statisticsInvalidation, appliancesSeedContract, mqttStreamLifecycle) | **50/50 passed** |
| Gated SEN-44 (schema antigo) | **vermelho** — 1 GET 500 (P2002 em corrida) |
| Gated SEN-44 (schema novo, 2 rodadas) | **1/1 verde ×2** (ambos 200, 6 linhas) |
| Suíte completa **depois** | **732 passed + 12 skipped** (79/82 arquivos), 0 falhas |
| `npx tsc --noEmit` | **0 erros** |

Delta de suíte: +7 testes unitários (4 `appliancesSeedContract` + 3 `mqttStreamLifecycle`), +1 gated
(`appliancesSeedRace.it`), 1 caso atualizado (`devicesDiscoverContract` A1: 500→400), fake da
`IntelligenceSuiteEtapa4` alinhado (sem casos novos). Residuais: **nenhum** de SEN-44/SEN-14/15 (os
três fechados com prova); A6 (discover sem schema zod por campo) e N1/N3/N4/N5/N6 do review F6C
seguem backlog nomeado, fora do escopo desta fatia.

## 9) Arquivos tocados (diff final)

Produção (4): `src/pages/api/devices/discover.ts` (A1), `src/pages/api/appliances.ts` (SEN-44),
`src/infrastructure/services/EcoFlowMqttStreamService.ts` (SEN-14/15), `prisma/schema.prisma` +
`prisma/migrations/20261209120000_sen44_appliance_profile_unique_name/migration.sql` (SEN-44).

Testes: `src/pages/api/__tests__/devicesDiscoverContract.test.ts` (caso A1),
`src/pages/api/__tests__/appliancesSeedContract.test.ts` (novo),
`src/pages/api/__tests__/appliancesSeedRace.it.test.ts` (novo, gated),
`src/infrastructure/services/__tests__/mqttStreamLifecycle.test.ts` (novo),
`src/infrastructure/services/__tests__/IntelligenceSuiteEtapa4.test.ts` (fake +upsert).

Doc: este log (`docs/android-native/impl-m5-backend.md`, novo). Sem commits, sem `android/`, sem
`src/pages/settings.tsx`, sem `.env` real/produção/EcoFlow/Telegram/WhatsApp reais (só mocks/fakes e
containers descartáveis com teardown).
