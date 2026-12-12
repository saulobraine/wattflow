# WattFlow — Inventário funcional e stacks para Android nativo

## 0. Resumo executivo, método, segurança e contagens

**Veredito em uma frase:** o WattFlow atual é um PWA Next.js completo, com backend, regras e integrações
funcionais no servidor; o app Android atual é só TWA sobre a PWA, sem UI nativa.

**Recomendação de stack:** Kotlin + Jetpack Compose, módulo único sobre `android/` atual, substituindo
a launcher TWA por UI Compose, mantendo o backend Next/Prisma como BFF com os gaps da seção 6 corrigidos.

### Método

- Auditoria somente leitura, por síntese dos investigadores de telas/rotas, APIs (conta/auth,
  dispositivos/EcoFlow e restante), modelo/regras, integrações/backend, toolchain/stacks, crítico de
  cobertura e follow-up de lacuna.
- Cada achado factual abaixo cita `arquivo:linha` do corpo aberto pelos investigadores.
- Cobertura nominal conferida: 11 arquivos em `src/pages` fora de `api/` (9 rotas + `_app` +
  `_document`) e 56 arquivos em `src/pages/api` (38 endpoints não-teste + 18 testes).
- O crítico refutou `complete=true` simples: ver seção 10. Este relatório **não** afirma auditoria
  linha a linha de todos os corpos citados como lacunas.

### Segurança desta auditoria

- Nenhum `.env*`, nota de credenciais ou segredo foi lido, impresso ou copiado.
- Nenhuma API real da EcoFlow nem serviço de produção foi chamado.
- Nenhum código de produção foi corrigido e nenhum app Android foi implementado.
- Efeitos físicos (ligar/desligar AC, sync, push, cron) são descritos a partir do código, não de execução.

### Contagens por severidade (seção 9)

| Severidade | Quantidade |
|---|---:|
| CRITICA | 6 |
| ALTA | 10 |
| MEDIA | 8 |
| BAIXA | 6 |
| **Total** | **30** |

### Leitura rápida para a decisão nativa

1. O risco principal não é a tela; é perder semântica de servidor: precedência térmica/storm/ponta,
   ATS indireta via AC EcoFlow, telemetria MQTT-push e economia com 3 definições (seção 5).
2. O backend hoje é cookie-only e anti-CSRF por `Origin`; um cliente nativo puro precisa de Bearer
   e de isenção CSRF para mutações autenticadas por Bearer (seção 6).
3. WebPush/VAPID não entrega em app nativo; é preciso FCM novo, com tabela/endpoint próprios.
4. Passkey no servidor é stub 501: login por passkey Android exige implementar WebAuthn no servidor.
5. Sem JDK/Android SDK 36 no terminal, nenhum build nativo roda hoje (seção 7).

## 1. Mapa de telas e rotas

Guard global de cliente, centralizado: `_app.tsx:26` envolve a árvore com `AuthProvider`;
`src/context/AuthContext.tsx:36` define `PUBLIC_ROUTES=[/login,/register]`;
`AuthContext.tsx:119` chama `GET /api/auth/me` com `credentials:same-origin`;
em 401, `AuthContext.tsx:128-130` faz `router.replace(/login)`.
Cache em `localStorage`: `AuthContext.tsx:39-90`; revalidação em `visibilitychange`:
`AuthContext.tsx:193-200`; logout `POST /api/auth/logout`: `AuthContext.tsx:214-222`.
O `Layout` não redireciona sozinho: splash por `isLoading` em `src/components/Layout.tsx:109-129`,
navegação principal em `Layout.tsx:89-95` (`/`, `/statistics`, `/automations`, `/devices`, `/settings`),
mais `/kiosk` (`Layout.tsx:235-236`), `/profile` (`Layout.tsx:259-260`) e sair (`Layout.tsx:293-294`).

Base tempo-real do cliente: `src/hooks/useLiveTelemetry.ts:85` usa `/api/telemetry/stream`;
fallback polling 5s em `/api/dashboard-status` (`useLiveTelemetry.ts:86,268`);
`EventSource` em `useLiveTelemetry.ts:197`, evento `telemetry` em `useLiveTelemetry.ts:207`;
`src/hooks/useVisibilityPolling.ts:178-224` suspende oculto/offline e repolla ao voltar visível/online.

| Rota | Arquivo | Objetivo e evidência principal | Fetches próprios |
|---|---|---|---|
| `/` | `src/pages/index.tsx` | Dashboard “Painel de Energia EcoFlow & ATS” (`index.tsx:467-479`); `Layout:401`; widgets `StormAlertBanner:405`, `TariffStatusBadge:484`, `WeatherWidget:1238`, `BatteryHealthWidget:1393`, `AtsHealthWidget:1397`, `PaybackSummaryWidget:1038` | `GET /api/appliances:130`, `POST /api/appliances:150`, `GET /api/dashboard-status:176`, `GET /api/settings:192`, `GET /api/statistics:211`, `POST /api/storm-mode:263`, `POST /api/sync:298`; SSE `useLiveTelemetry:95`, polling 8s/30s (`:248-251`) e 120s stats (`:254-257`) |
| `/login` | `src/pages/login.tsx` | Login e-mail/senha + 2FA TOTP, sem `Layout` (pública); `useAuth.refreshUser:23,76` | `POST /api/auth/login:39`, `POST /api/auth/login-2fa:95`; sucesso navega para `/` (`:77,125`); esqueci-senha/passkey são stubs toast (`:143-158`); link `/register:416` |
| `/register` | `src/pages/register.tsx` | Cadastro BYOK, sem `Layout` (pública); `getServerSideProps:15-21` expõe `isRegistrationEnabled` | `POST /api/auth/register:46`; senha 12–128 (`:36`); gate desabilita inputs/botão (`:108,144,195-213`); sucesso `refreshUser:77` + `/` (`:78`) |
| `/profile` | `src/pages/profile.tsx` | “Perfil e Segurança”: dados, senha, 2FA, passkeys, sessões; `Layout:693`, `useAuth:68` | `GET /api/auth/profile:121`, `GET /api/auth/sessions:147`, `DELETE` sessões (`:191`, `:229`), `PATCH /api/auth/profile:286`, `POST /api/auth/change-password:338`, `POST /api/auth/2fa` SETUP/VERIFY/DISABLE (`:369,400,441`), `POST /api/auth/passkey` (`:488,548,586`) + `navigator.credentials.create:508`; sem SSE próprio |
| `/settings` | `src/pages/settings.tsx` | Configurações: credenciais EcoFlow, notificações/push, tarifas, payback; `Layout:757` | `GET /api/settings:170`, `POST /api/settings:281`, `POST /api/ecoflow/discover-devices:345` (rota inexistente — ver AL-06), `POST /api/test-notification` Telegram/WhatsApp (`:394,424`), `GET /api/push/public-key:474`, `POST /api/push/subscribe:505`, `POST /api/push/test:549`; segredos mascarados (`:161-166`); sem SSE próprio além do shell |
| `/automations` | `src/pages/automations.tsx` | “Gatilhos & Regras”: histerese ATS, Auto-Storm, SmartCharging, Tarifa Branca/ToU; `Layout:418` | `GET /api/automations:179` + `GET /api/settings:180` + `GET /api/weather/forecast:238`; `POST /api/automations:340` e `POST /api/settings:362` (salvamento em 2 etapas); `Toggle/ToggleRow` locais (`:42,77`); sem SSE direto |
| `/statistics` | `src/pages/statistics.tsx` | Balanço energético, histórico multitemporal e payback; `Layout:393`; `ReportExportModal:5,429` | `GET /api/statistics/history?range=:139`, `GET /api/statistics:162`, `GET /api/finance/payback:186`; SSE `useLiveTelemetry:111` + polling 2s (`:200-203`); export em `src/components/ReportExportModal.tsx:107,151,198` |
| `/devices` | `src/pages/devices.tsx` | “Central de Hardware”: BMS/saúde, ATS, cargas, testes EcoFlow; `Layout:647` | `GET /api/settings:142`, `GET /api/appliances:176`, `POST /api/settings:206`, `POST /api/appliances:256`, `DELETE /api/appliances?id=:298`, `POST /api/test-control:460`, `POST /api/devices/discover:557`, `GET /api/reports/export?...:600`; SSE `useLiveTelemetry:61`; modal de confirmação por palavra LIGAR/DESLIGAR/TELEMETRIA (`:409-454`) |
| `/kiosk` | `src/pages/kiosk.tsx` | Wall Panel/OLED fullscreen, sem `Layout`, sob `AuthProvider` (`_app.tsx:26`) | Relógio (`:70-86`), WakeLock (`:89-118`), Fullscreen (`:121-135`), auto-hide 5s (`:138-157`); `GET /api/statistics?t=:162` + polling 2s (`:191-194`); SSE `useLiveTelemetry:54-58`; widgets compactos (`:802-810`); sair para `/` (`:395`) |
| shell | `src/pages/_app.tsx`, `src/pages/_document.tsx` | Sem rota própria | `AuthProvider:26`, `Toaster:39`, Service Worker `/sw.js` (`_app.tsx:10-22`); `lang=pt-BR` dark, manifest e `theme-color` (`_document.tsx:5,10,11`), fontes (`:17-22`) |

Widgets filhos e seus fetches: `/api/tariff/status` em `src/components/TariffStatusBadge.tsx:50`;
`/api/weather/forecast` em `src/components/WeatherWidget.tsx:72`;
`/api/battery/health` em `src/components/BatteryHealthWidget.tsx:49`;
`/api/statistics` em `src/components/AtsHealthWidget.tsx:55`;
`/api/finance/payback` em `src/components/PaybackSummaryWidget.tsx:39` e em
`src/components/PaybackAmortizationChart.tsx:65`.
`StormAlertBanner` é props-only, sem fetch (`src/components/StormAlertBanner.tsx:5-13`);
`ConnectionStatusIndicator` tem `useLiveTelemetry` próprio (`src/components/ConnectionStatusIndicator.tsx:20`).

**Para paridade nativa:** replicar as 9 rotas acima; `/login` e `/register` são as únicas públicas;
todo o resto exige sessão válida pelo guard, e as telas de dados dependem dos fetches listados.

## 2. Inventário completo de APIs

Enumeração: 56 arquivos em `src/pages/api` = 38 endpoints não-teste + 18 testes
(`src/pages/api/__tests__/`: 14; `src/pages/api/auth/__tests__/`: 4).
Auth comum: cookie `wattflow_session` (`src/infrastructure/auth/sessionHelper.ts:9`);
validação HMAC/escopo/expiração (`sessionHelper.ts:161-166`), `tokenVersion` vs DB (`:175-191`),
registro `jti` não revogado/não expirado (`:193-197,227-258`), token legado sem `jti` aceito
(`:231-233`), `touch` de `Session.lastSeenAt` throttled (`:198-200`).
CSRF (`sessionHelper.ts:43-96`): `Origin`/`Referer` == `Host` + `Sec-Fetch-Site`.
Cookie: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` só em produção (`sessionHelper.ts:303-319`);
persistente 30d (`:10`), curta 24h (`:11`).

| Método | Rota | Auth | Payload | Resposta | Efeitos colaterais |
|---|---|---|---|---|---|
| POST | `/api/auth/login` | Pública + rate-limit IP 20/15min, conta 5/15min (`src/pages/api/auth/login.ts:30-31,62-71,116-128`) | `email/password/rememberMe?` (`src/infrastructure/security/apiSchemas.ts:4-11` via `login.ts:88-98`) | 200 `{user}` ou `{requiresTwoFactor,challengeToken}` sem cookie (`login.ts:156-169,196-205`); 401 genérico | `user.findUnique` (`login.ts:130-132`), hash dummy anti-timing (`:134-135`), `registerSession` best-effort (`:179-185`), cookie 30d/24h por `rememberMe` (`:172-175,194`). Sem EcoFlow/MQTT/push |
| POST | `/api/auth/login-2fa` | `challengeToken` (não cookie) + rate-limit (`src/pages/api/auth/login-2fa.ts:31-32,60-68,101,117-125`) | `challengeToken` + `token\|code` 6 dígitos + `rememberMe?` (`apiSchemas.ts:13-30` via `login-2fa.ts:85-99`) | 200 `{user}` (`login-2fa.ts:239-247`) | Migra segredo TOTP legado (`:150-155`), anti-replay atômico `updateMany lastTotpCounter<matched` (`:191-207`), registra sessão + cookie (`:222-237`) |
| POST | `/api/auth/register` | Pública, gate `ALLOW_PUBLIC_REGISTRATION==='true'` senão 403 (`src/pages/api/auth/register.ts:54-60`) + rate-limit (`:28-30,62-71,111-119`) | `email/password/fullName?` (`apiSchemas.ts:32-49` via `register.ts:85-92`) | 201 `{user}` (`register.ts:182-190`); 409 duplicado (`:121-131`) | Transação cria `User` + `UserConfiguration` defaults (`register.ts:139-158`), registra sessão + cookie persistente (`:165-180`) |
| POST | `/api/auth/logout` | CSRF antes da auth (`src/pages/api/auth/logout.ts:32-34`); auth opcional (`:37`) | Nenhum | Sempre 200 `{success,message}` (`logout.ts:58`) | Se autenticado, `tokenVersion++` revoga todos os tokens (`:44-51`); não seta `Session.revokedAt`; limpa cookie (`:57`) |
| qualquer | `/api/auth/me` | Sessão; **sem checagem de método** (`src/pages/api/auth/me.ts:32-40`) | Nenhum | 200 `{isAuthenticated:false}` sem sessão (`me.ts:53-56`); 200 `{isAuthenticated:true,user}` (`:96-103`) | Sliding refresh só se restam >24h e <29d (`me.ts:77-81`): novo cookie mesmo `jti` (`:82-89`) + `extendSessionExpiresAt` (`:90-93`) |
| POST | `/api/auth/2fa` | Sessão + CSRF + rate-limit (`src/pages/api/auth/2fa.ts:36-37,74-120`) | `action=SETUP\|VERIFY_AND_ENABLE\|DISABLE`, `token?`, `currentPassword?`, `secret?` rejeitado na ativação (`apiSchemas.ts:68-75` via `2fa.ts:122-132,199-205`) | 200 por ação; SETUP devolve `{secret,otpauthUrl,qrCodeDataUrl,twoFactorEnabled:false}` (`2fa.ts:177-186`) | SETUP grava `pendingTwoFactorSecret` cifrado (`:156-164`); VERIFY ativa e rotaciona cookie/`tokenVersion` (`:259-279`); DISABLE limpa segredos (`:291-329`) |
| POST | `/api/auth/change-password` | Sessão + CSRF + rate-limit (`src/pages/api/auth/change-password.ts:29-30,52-103`) | `currentPassword` + `newPassword` (`apiSchemas.ts:51-66` via `change-password.ts:105-116`) | 200 `{success,message}` (`change-password.ts:178-181`); 400 senha atual errada (`:131-139`) | Atualiza hash + `tokenVersion++` (`:159-165`), rotaciona cookie mesmo `jti` (`:167-176`); outras sessões caem por `tokenVersion`, não por `revokedAt` |
| GET/PATCH | `/api/auth/profile` | Sessão; CSRF só no PATCH (`src/pages/api/auth/profile.ts:56-83`); resto 405 (`:296-300`) | PATCH `email?/fullName?/currentPassword?` (`apiSchemas.ts:77-81` via `profile.ts:145-155`) | 200 `data{id,email,fullName,twoFactorEnabled,createdAt,passkeysCount,passkeys[]}` (`profile.ts:92-132`) | Troca de e-mail exige senha + unicidade + `tokenVersion++` (`profile.ts:196-240`); `user.update` executa mesmo sem campos (`:244-252`) |
| GET/POST | `/api/auth/passkey` | Sessão (`extractUserFromRequest`, `src/pages/api/auth/passkey.ts:36-57`); CSRF só POST (`:59-63`) | POST `action` + `passkeyId?` (`apiSchemas.ts:83-86` via `passkey.ts:105-116`) | GET lista passkeys (`passkey.ts:70-102`); DELETE 200 (`:127-138`); **outra ação = 501** (`:155-160`) | DELETE via `userPasskey.deleteMany` (`:127-132`). Registro/desafio WebAuthn desabilitados; sem login por passkey no arquivo |
| GET/DELETE | `/api/auth/sessions` | Sessão (`src/pages/api/auth/sessions/index.ts:31-44`); DELETE + CSRF (`:61-65`) | Nenhum | GET `data.sessions[]` com `isCurrent` (`sessionRegistry.ts:91-119`); DELETE `data.revokedCount` | GET lista ativas não revogadas/não expiradas (`sessions/index.ts:52`); DELETE revoga as outras via `updateMany revokedAt` exceto `jti` atual (`sessionRegistry.ts:175-195`) |
| DELETE | `/api/auth/sessions/:id` | Sessão + CSRF (`src/pages/api/auth/sessions/[id].ts:24-47`) | `id` na query (`[id].ts:49-54`) | 200 sucesso (`[id].ts:79-82`); 400 `is_current` (`:63-69`); 404 `not_found` (`:71-77`) | `update revokedAt` (`sessionRegistry.ts:168-172`). Outcome `unsupported` (delegate ausente) cai em 200 sem revogar (`[id].ts:79-82`) |
| GET/POST | `/api/settings` | Sessão (`src/pages/api/settings.ts:155-176`); POST + CSRF (`:178-182`); resto 405 (`:979-983`); `bodyParser` 64kb (`settings.ts:3`) | POST ~80 campos opcionais EcoFlow/Tuya/Telegram/WhatsApp/tarifas/alertas/smart-charging/storm/ToU/térmico/CAPEX/heartbeat (`apiSchemas.ts:88-378`, desestruturados em `settings.ts:350-431`) | GET 200 `data` ~90 campos, `ecoflowAccessKey` em claro, segredos só `has*`/mascarados, `ecoFlowStatus` de tracker em memória (`settings.ts:191-235,323`); POST 200 `{success,message}` (`:964-967`) | GET pode migrar segredo legado p/ `enc:` com update no DB (`src/infrastructure/security/secretMigrationHelper.ts:103-115`); POST exige key+secret+serial e região allowlist (`settings.ts:433-444,489-495`), cifra e faz `upsert` (`:509-512,795-960`), `stopStream(userId)` MQTT (`:962`). Sem chamada HTTP EcoFlow |
| POST | `/api/push/subscribe` | **Anônima/opcional, sem CSRF** (`src/pages/api/push/subscribe.ts:17,34-51`) | `subscription{endpoint,keys{p256dh,auth},expirationTime?}` ou `endpoint+keys` (`apiSchemas.ts:478-496` via `subscribe.ts:53-74`) | 200/500 (`subscribe.ts:80-90`) | `WebPushService.saveSubscription`: Map em memória + `webPushSubscription.upsert` por endpoint, `userId` nullable (`src/infrastructure/notifications/WebPushService.ts:89-118`); falha de DB silenciosa cai p/ memória (`:115-117`) |
| GET | `/api/push/public-key` | Pública + rate-limit IP 60/5min (`src/pages/api/push/public-key.ts:24-38`) | Nenhum | 200 `{success,publicKey}`, `Cache-Control: public, max-age=3600` (`public-key.ts:22,40-47`) | Se VAPID ausente, gera par efêmero em `globalThis`, não persiste (`WebPushService.ts:55-70`) |
| POST | `/api/push/test` | Sessão + CSRF + rate-limit (`src/pages/api/push/test.ts:23-24,41-88`) | `title?<=128/message?<=512/subscription?` (`apiSchemas.ts:498-502` via `test.ts:90-99`) | 200 `{totalSent,failed}`; 502 falha total (`test.ts:129-163`) | Com `subscription`, envia direto (`test.ts:111-127`); sem, broadcast ao usuário (`:137`); remove inscrição em 404/410 (`WebPushService.ts:219-221`) |
| POST | `/api/push/send-test` | Idêntico a `/api/push/test` | Idêntico | Idêntico | Re-exporta `./test` (`src/pages/api/push/send-test.ts:1-4`). Alias retrocompatível |
| POST | `/api/test-notification` | Sessão + CSRF + rate-limit (`src/pages/api/test-notification.ts:22-23,48-97`) | `channel=TELEGRAM\|WHATSAPP\|WEB_PUSH` (`apiSchemas.ts:468-476` via `test-notification.ts:99-113`) | **Sempre HTTP 200** `{success,message,channel,errorDetails}` mesmo em falha (`test-notification.ts:177-198,239-246`) | WEB_PUSH via `dispatchWebPushOnly` (`:188-199`); Telegram/WhatsApp usam token do body ou segredo salvo decifrado (`:139-175,201-237`) |
| GET/POST/DELETE | `/api/appliances` | Sessão (`src/pages/api/appliances.ts:83-89`); POST/DELETE + CSRF (`:167-170`) | POST batch-toggle/toggle/create (3 schemas, `:177-261`); DELETE `id` query/body (`:265-286`) | GET lista + `totalSimulatedWatts`/runtime (`:144-163`) | GET pode escrever: cria `UserConfiguration` se ausente e auto-seed de 6 aparelhos default (`:98-127`); POST/DELETE `createMany/updateMany/create/deleteMany` (`:116-121,180-188,201-204,227-236,272-274`). Dispositivos simulados, sem EcoFlow/push |
| GET/POST | `/api/automations` | Sessão (`src/pages/api/automations.ts:46-52`); POST + CSRF (`:54-58`); resto 405 (`:168-172`) | `{turnOnThreshold,turnOffThreshold,isAutomationActive,hysteresisWindowMinutes}` (`:105,119-133`) | GET thresholds ou defaults 90/30/true/12 + `deviceMax/MinSoc` ao vivo (`:65-103`); POST 200 | POST faz `upsert` em `UserConfiguration` (`:136-151`). Sem EcoFlow/MQTT/push; efeito físico só via `/api/sync`/`/api/storm-mode` posterior |
| GET | `/api/battery/health` | Sessão (`src/pages/api/battery/health.ts:109-115`); só GET (`:85-92`) | Nenhum | `BatteryHealthMetrics` (`:206-209`) | Lê config + último `SyncExecutionLog` + MQTT ≤300s (`:123-162`). Só se temp/cycles/soh todos nulos dispara, throttled 15min, fetch EcoFlow em background + `updateBmsTelemetry` (`:23-75,164-171`). Avaliação em si pura (`BatteryHealthService.ts:227-299`) |
| POST | `/api/cron/daily-report` | Cron-secret OU sessão+CSRF, sessão só p/ si (`src/pages/api/cron/daily-report.ts:73-106`); 401 fail-closed | `{force}` query/body fura dedupe/horário (`:108`) | Contadores/detalhes; `userId` só p/ cron (`:284,301,310`) | Lê configs ativas, monta relatório 24h/mês, despacha WhatsApp/Telegram, `update lastDailyReportSentAt` (`:83-94,108,115-149,151-252`) |
| POST | `/api/cron/telemetry-rollup` | Cron-secret OU sessão+CSRF só na própria config (`src/pages/api/cron/telemetry-rollup.ts:57-97`) | `from,to,backfill` query/body (`:99-106`) | Contadores `configsProcessed/hourly/daily/rawDeleted/pruned` (`:114-121`) | Agrega horário → diário → poda bruto só pós-agregado e não-backfill (`src/infrastructure/services/TelemetryRetentionService.ts:195-221,277-284,289-319,325-401`); pula `pruneHourlyAggregates` se backfill (`telemetry-rollup.ts:110-112`). Sem EcoFlow/MQTT/push |
| GET | `/api/dashboard-status` | **Auth flexível**: sem sessão 200 `isAuthenticated:false` com defaults (`src/pages/api/dashboard-status.ts:83-110`); só GET (`:57-64`) | Nenhum | Bateria/solar/output/thresholds/logs/kiosk (`:209-250`) | Com sessão lê config + 10 logs + MQTT <60s (`:117-142,173-193`); kiosk extras (`:195-207`). Se MQTT desconectado dispara `syncIfStale(90s)` em background, que pode rodar `OrchestratorSyncUseCase` e comutar AC (`src/infrastructure/services/LiveTelemetryService.ts:53-157`) |
| POST | `/api/devices/discover` | Sessão + CSRF + rate-limit IP30/user20/min (`src/pages/api/devices/discover.ts:42-96`); só POST (`:42-49`) | `accessKey\|ecoflowAccessKey`, `accessSecret\|ecoflowAccessSecret`, `baseUrl\|endpointRegion` (`:108-156`), ou credenciais salvas decifradas (`:104-138`) | `{success,message,devices[],count}` (`:178-183`); 400 sem credenciais (`:140-147`) | GET assinado EcoFlow `/iot-open/sign/device/list`, timeout 8s (`src/infrastructure/http/EcoFlowHttpClient.ts:253-265` via `fetchBoundDevices:214-233`). Sem persistir device/push; pode migrar segredo legado |
| GET/POST | `/api/finance/payback` | Sessão (`src/pages/api/finance/payback.ts:65`); POST + CSRF (`:78`) | POST CAPEX `{totalCapexBrl,installationDate,annualEnergyInflationRate?,targetPaybackYears?,capexNotes?}` (`:105`) | GET `PaybackAnalysisResponse` com `X-Cache HIT/MISS` (`:152,168`) | POST `upsert` config + invalida cache 5min; GET soma economia desde `installationDate` (`take 5000`) (`:105,152,164-230`) |
| qualquer | `/api/health` | Sem auth, sem checagem de método (`src/pages/api/health.ts:4-13`) | Nenhum | `{status:healthy,timestamp,ecoFlow}` (`health.ts:4`) | Somente leitura do tracker em memória, atualizado por telemetria EcoFlow (`EcoFlowHttpClient.ts:458-489`) |
| qualquer (cron) | `/api/mqtt-stream` | Cron-secret ≥32, sem sessão (`src/pages/api/mqtt-stream.ts:12-32`); 500 sem segredo, 401 token inválido | Query opcional `userId<=128` (`:46-50`) | `{success,isConnected,latestTelemetry}` (`:69-76`); `DISABLE_LOCAL_CRON=true` → skipped 200 (`:34-43`) | `startWithActiveConfiguration` se desconectado (`:58-63`): busca certificação EcoFlow e conecta MQTT (`EcoFlowMqttStreamService.ts:281-302,540-557`) |
| GET | `/api/reports/export` | Sessão (`src/pages/api/reports/export.ts:47`) | Query `{format json\|csv\|pdf,period,startDate?,endDate?,delimiter}` (`:60`) | csv=attachment; pdf=HTML inline imprimível; json=`{success,data:report}` (`:98,110-141`) | Só leitura via `AnalyticalReportService` sobre logs da janela (`:47,60,98`) |
| GET | `/api/statistics` | Sessão (`src/pages/api/statistics.ts:669`) | Nenhum (`fresh=true` ignora cache) | `{current/peak/avg W,kWh gerado/consumido/líquido,chartPoints 30min,recentLogs,atsHealth,financialSavings,autonomyEstimate,solarForecast,bmsAnalytics,applianceSimulation}` (`:697,717,763`) | Cache memória 10min/usuário (`:669`); `syncIfStale` em background e fetch OpenMeteo se lat/long (`:443,763`). Sem escrita direta além de cache |
| GET | `/api/statistics/aggregates` | Sessão (`src/pages/api/statistics/aggregates.ts:55`) | Query `{granularity hour\|day,from?,to?,format json\|csv}` (`:87`) | `{success,granularity,buckets}` ou CSV attachment (`:114,141`) | Só leitura de `TelemetryHourly/DailyAggregate` do usuário (`:114-139`) |
| GET | `/api/statistics/export` | Sessão (`src/pages/api/statistics/export.ts:39`) | Query `{range}` via schema (`:52`) | CSV attachment `wattflow-telemetria-{range}-{data}.csv` (`:105,115-127`) | Só leitura via `AggregationEngine.exportToCsv` (`:105`) |
| GET | `/api/statistics/history` | Sessão (`src/pages/api/statistics/history.ts:46`) | Query `{range}` via schema (`:59`) | Agregação multitemporal (`:100`) | Só leitura via `loadTelemetryLogsForWindow` + `AggregationEngine.aggregate` (`:59,100`) |
| POST | `/api/storm-mode` | Sessão + CSRF (`src/pages/api/storm-mode.ts:55-65`); só POST (`:31-38`) | `{isStormModeActive}` (`:72-83`) | `{isStormModeActive,acSwitchedToGrid}` (`:139-146`) | `upsert` config (`:92-96`); só na transição false→true com credenciais+AC ligada: telemetria + `setAcOutputState(false)` + incrementa ATS (`:99-127`). Idempotente anti-race (`:99-106`) |
| GET/POST | `/api/sync` | Cron OU sessão+CSRF (`src/pages/api/sync.ts:38-110`); GET sessão = 405 (`:47-55`); sem segredo cron ≥32 = 500 (`:57-64`); sem auth = 401 | Nenhum (usuário da sessão ou todos no cron) | `SyncExecutionResult(s)` (`:132-146`); `DISABLE_LOCAL_CRON` → skipped (`:113-121`) | Via `OrchestratorSyncUseCase`: telemetria EcoFlow/fornecida, `setAcOutputState`, `setAcChargingSpeed`, ciclos ATS/térmico/BMS, log throttled, alertas (`:95-136,260-275,395-419,565-689,880-887`; `OrchestratorSyncUseCase.ts:1443-1457`) |
| GET | `/api/tariff/status` | Sessão (`src/pages/api/tariff/status.ts:51-57`); só GET (`:25-32`) | Nenhum | `TariffStatusDetail` + `nextTransition{period,time,minutesRemaining}` (`:80-90`) | Nenhum externo/escrita; `TariffScheduleService.evaluateTariffPeriod` puro, America/Sao_Paulo (`src/domain/services/TariffScheduleService.ts:161-188,232-261`) |
| GET (SSE) | `/api/telemetry/stream` | Sessão obrigatória (`src/pages/api/telemetry/stream.ts:44-63`); só GET (`:20-27`); `bodyParser:false` (`:10-14`) | Nenhum | `event: telemetry` snapshot inicial + `kioskExtras`, depois live; heartbeat `:keep-alive` 15s (`:66-128`) | Auto-start MQTT `startForUser` se desconectado (`:78-82`); subscribe/unsubscribe com cleanup em close/finish (`:97-144`). Sem escrita EcoFlow/push no endpoint |
| POST | `/api/test-control` | Sessão + CSRF (`src/pages/api/test-control.ts:73-83`); só POST (`:42-49`); rate-limit + cooldown AC 10s (`:51-56,90-98,176-191`) | `actionTarget=ECOFLOW_ON\|ECOFLOW_OFF\|ECOFLOW_TELEMETRY` (`:100-113`) + credenciais opcionais do body ou salvas (`:115-164`) | `{success,message,data:EcoFlowTestResult}` (`:224-228`) | `EcoFlowTestUseCase`: PUT `/quota` p/ AC ou GET telemetria (`EcoFlowTestUseCase.ts:30`; `EcoFlowHttpClient.ts:317-355,441-455`). Sucesso em toggle incrementa ATS e registra override manual (`test-control.ts:211-222`). Sem push |
| GET | `/api/weather/forecast` | Sessão (`src/pages/api/weather/forecast.ts:62-68`); só GET (`:34-41`) | Nenhum (lat/lng da config, `:76-95`; 404 sem config, 400 sem coordenadas) | Clima + `autoStorm` + solar (`peakSunHours/irradiance/sunrise/sunset/isDaylight`) (`:117-135`) | GET externo Open-Meteo (`src/infrastructure/services/OpenMeteoSolarForecastService.ts:607-613,801-807`, cache memória). Sem escrita DB/EcoFlow/MQTT/push no endpoint |

Sem arquivo de endpoint para: `kiosk` dedicado (contrato embutido em `dashboard-status` e
`telemetry/stream` via `src/lib/kioskTelemetry.ts:18,132-148`), `upload`/`import`
(`settings.ts:3` só limita body a 64kb), e `reset/forgot` de senha (busca só achou comentário em
`src/pages/api/statistics.ts:386`). Os 18 arquivos de teste em `__tests__` não são endpoints.

## 3. Modelo de dados

Fonte: `prisma/schema.prisma` integral (linhas 12–284). Nove modelos, **zero enums Prisma**;
uniões de status/tarifa são tipos TS (`src/domain/services/TariffScheduleService.ts:1`;
`src/pages/api/statistics.ts:351`).

| Modelo | Linha | Papel resumido |
|---|---|---|
| `User` | `schema.prisma:12` | Conta, `email @unique` (`:14`), hash, TOTP, `tokenVersion` |
| `Session` | `schema.prisma:32` | `jti @unique` (`:35`), `userId`, `revokedAt`, `expiresAt`, `lastSeenAt`; índice `(userId,revokedAt)` (`:44`) |
| `UserPasskey` | `schema.prisma:48` | `credentialId @unique` (`:52`), chave pública, contador, transports. Modelo existe, mas auth WebAuthn é stub (seção 4) |
| `UserConfiguration` | `schema.prisma:63` | Concentra **toda** a regra por usuário: `userId @unique` (`:65`), histerese 90/30 e automação (`:75-77`), ATS 10000 ciclos/atual/último (`:78-80`), custo/capacidade (`:81-83`), storm (`:84`), tarifa (`:113-129`), térmico (`:98-107`), BMS (`:109-112`), smart charging (`:137-143`), auto-storm 85%/20mm (`:144-147`), CAPEX/payback (`:154-157`) |
| `ApplianceLoadProfile` | `schema.prisma:182` | Perfil de carga p/ simulação de autonomia; não é dispositivo físico |
| `SyncExecutionLog` | `schema.prisma:197` | Telemetria bruta + auditoria de ação: bateria%, solarW, outputW, temp, SoH, ciclos, `actionTriggered`, `executedAt` (`:197-214`); índices `(userConfigurationId,executedAt)` e `(executedAt)` (`:211-212`) |
| `TelemetryHourlyAggregate` | `schema.prisma:217` | Médias ponderáveis, min/max SOC+temp, `solarKwh`, `consumptionKwh`, `sampleCount`, `acOnMinutes` (`:217-243`) |
| `TelemetryDailyAggregate` | `schema.prisma:245` | Mesma forma em bucket diário (`:245-270`) |
| `WebPushSubscription` | `schema.prisma:272` | `endpoint @unique` (`:275`), `p256dh`, `auth`, `userId?`; índice `userId` (`:282`). Não serve p/ FCM |

Relações: `User` 1–1 `UserConfiguration` e 1–N `Session`/`UserPasskey`/`WebPushSubscription`;
`UserConfiguration` 1–N `ApplianceLoadProfile`/`SyncExecutionLog`/agregados, tudo `onDelete Cascade`
(`schema.prisma:65-66,166-177,192,209,237,265,280`).
Unicidades extras: `@@unique(userConfigurationId,bucketStart)` nos dois agregados (`:239,267`).
**Não há** entidade de regra/automação nem de tarifa/bandeira: não existe `model Automation/Tariff/Flag`;
automações são flags+limiares em `UserConfiguration` (`schema.prisma:12-284`).

## 4. Integrações — estado real

### EcoFlow BYOK (HTTP, só servidor)

- Armazenamento por usuário em `UserConfiguration`: `ecoflowAccessKey` em texto, `ecoflowAccessSecret`
  cifrado AES-256-GCM `enc:v1:<iv>:<tag>:<ct>` (`schema.prisma:71-74`;
  `src/infrastructure/security/encryptionHelper.ts:3,66-80,116-123`).
- Escrita: `POST /api/settings` cifra com `encryptSecretIfPresent` antes de persistir; entrada mascarada/
  inalterada preserva o segredo antigo (`settings.ts:485-487,509-512`). `ENCRYPTION_KEY` exige 64 hex/32B,
  fail-closed, chaves triviais/repetidas rejeitadas (`encryptionHelper.ts:32-60`).
- Leitura: GET devolve `ecoflowAccessKey` em claro e segredo só mascarado (`settings.ts:220-224`);
  `decryptAndMigrateConfigurationSecrets` recifra legado plaintext lazy (`secretMigrationHelper.ts:46-61,69-115`).
- Uso: MQTT e discover decifram e montam `EcoFlowCredentials` (`EcoFlowMqttStreamService.ts:516-525`;
  `devices/discover.ts:128-161`).
- Chamadas: assinatura HMAC-SHA256 + headers `accessKey/nonce/timestamp/sign`, timeout 8s
  (`EcoFlowHttpClient.ts:136-161,427-455`); telemetria `GET /iot-open/sign/device/quota/all?sn=`
  (`:441,66,441-455`); lista `GET /iot-open/sign/device/list` (`:253`); certificação MQTT
  `GET /iot-open/sign/certification` (`:148,130-161`); comando AC `PUT /iot-open/sign/device/quota`
  (`:317-355,690-705`); recarga `acChgCfg` moduleType 5, clamp 100–3600 (`:361-388`).
- Allowlist: só `https://api.ecoflow.com` e `https://api-e.ecoflow.com`; outro host cai p/ global
  (`EcoFlowHttpClient.ts:74,83-93`; `ecoflowAllowlist.ts:1-11,35-45`); retry regional em 401/accesskey (`:101-116,220-230`).
- **Decisão nativa:** segredo EcoFlow, certificação MQTT e chave de cifra ficam no servidor; o app nunca
  chama EcoFlow/MQTT direto (seção 6).

### MQTT EcoFlow (push, coração da telemetria)

- Broker vem da certificação EcoFlow, validado p/ `mqtts`, porta 8883, host `*.ecoflow.com`
  (`ecoflowAllowlist.ts:51-82`; `EcoFlowHttpClient.ts:188-207`); lib `mqtt ^5.16.1` (`package.json:23`).
- Cliente singleton multi-tenant `Map<userId,state>`, `keepalive:60`, `clean:true`,
  `reconnectPeriod:5000`, `rejectUnauthorized:true` (`EcoFlowMqttStreamService.ts:80-95,281-302`).
- Tópico `/open/{account}/{sn}/quota` (`EcoFlowMqttStreamService.ts:286,540-557`); payload desembrulha
  `params|param|data` (`:739-747`); snapshot retém último valor por campo e **rejeita dropout SOC=0%**
  se anterior >15 (`:770-788`; guarda também em `OrchestratorSyncUseCase.ts:279-288`).
- Cada mensagem faz broadcast SSE + automação throttled + persistência throttled
  (`EcoFlowMqttStreamService.ts:559-561,585-599,618-707,832-907`). Ver seção 5.

### SSE de telemetria

- `GET /api/telemetry/stream`: `bodyParser:false` (`stream.ts:10-14`), sessão obrigatória (`:44-63`),
  headers `text/event-stream`, `no-cache`, `X-Accel-Buffering:no` (`:66-73`).
- Formato: `event: telemetry` com snapshot+kioskExtras inicial e live, `: keep-alive` a cada 15s,
  **sem `id:`/`retry:`** para resume (`stream.ts:78-128`); cleanup unsubscribe+clearInterval (`:97-144`).
- Cliente web usa `EventSource` + fallback polling 5s em `/api/dashboard-status`, backoff 2→15s c/ jitter
  (`src/hooks/useLiveTelemetry.ts:187-234,243-253,310-338`). `EventSource` não aceita header custom — não transfere p/ nativo.

### Weather/forecast (Open-Meteo, sem chave)

- Solar: `https://api.open-meteo.com/v1/forecast`, diário `shortwave_radiation_sum,sunshine_duration,
  weathercode,sunrise,sunset`, 7 dias, timeout 5s (`OpenMeteoSolarForecastService.ts:607-613`);
  clima: `weather_code,precipitation_sum,prob_max,wind,temp`, timeout 3s (`:801-807`).
- Cache em memória: solar TTL 2h por lat/lon 2dp (`:468-476,575-603`), clima TTL 1h (`:476,789-798`);
  em falha usa cache velho ou fallback hardcoded solar moderado 06:00–18:00 (`:724-760,926-950`).
- Rota mescla clima + autoStorm + solar da `UserConfiguration` (`weather/forecast.ts:34-103,117-135`).

### Tariff (Tarifa Branca própria, sem provedor externo)

- Cálculo puro em America/Sao_Paulo: ponta 17:30–20:30, intermediário 16:30–17:30 + 20:30–21:30,
  fim de semana fora-de-ponta se `weekdaysOnly` (`TariffScheduleService.ts:53-63,74-126,213-261`);
  taxas default 0,92 convencional / 1,85 ponta / 1,15 intermediário / 0,65 fora-de-ponta (`:174-185`).
- **Bandeiras ANEEL não existem**: busca por bandeira/vermelha/amarela sem match de domínio;
  tarifa é taxa manual configurada (`TariffScheduleService.ts:174-185`).

### Web-push / Telegram / WhatsApp

- WebPush VAPID (`web-push ^4.0.0`, `package.json:28`): chaves de env ou efêmeras em `globalThis`
  (`WebPushService.ts:55-70`), subject de env ou `mailto:admin@wattflow.local` (`:76-80`);
  `sendNotification` TTL 3600, urgency high só p/ ALERT, remove em 404/410 (`:203-228`).
- Dispatcher também envia Telegram Bot API e WhatsApp CallMeBot com tokens BYOK da config, timeouts 8s,
  dedupe 30s (`NotificationDispatcher.ts:34-36,153-177,249-365`) — **não é FCM**.
- Ausência FCM: sem dep firebase/FCM em `package.json:18-30`; única dep Android é o browserhelper TWA
  (`android/app/build.gradle:75-77`).

### TOTP (completo, hand-rolled)

- Sem lib otplib: HMAC-SHA1 `node:crypto`, segredo Base32 ≥16B (`src/infrastructure/auth/totpHelper.ts:13-39,85-108`),
  janela ±1×30s com `timingSafeEqual` e rejeição de replay por contador (`:114-154`), URL `otpauth://` (`:164-168`).
- Fluxos: SETUP/VERIFY/DISABLE em `/api/auth/2fa` (`2fa.ts:147-187,224-288,291-339`, QR via dep `qrcode`,
  `package.json:25`); login devolve `challengeToken` 5min escopo `2fa_challenge` (`login.ts:156-170`);
  `login-2fa` verifica challenge+TOTP com guarda atômica de replay (`login-2fa.ts:101-146,165-213`).

### Passkey (parcial/stub — não usar como login)

- Só GET lista + POST DELETE; qualquer registro/desafio retorna 501 “WebAuthn/FIDO2 desabilitados até
  verificação criptográfica completa” (`passkey.ts:88-160`). Sem dep `@simplewebauthn`/webauthn
  (`package.json:18-30`). `UserPasskey` existe no schema (`schema.prisma:48-61`) sem uso p/ auth.
- Login só tem ramos senha+TOTP (`login.ts:143-205`); tela `/login` trata passkey como stub toast
  (`login.tsx:143-158`). Android Credential Manager exige implementar a verificação no servidor.

### Sessão/token (base das lacunas da seção 6)

- Token customizado HMAC-SHA256 `base64url(payload).base64url(sig)`, payload
  `{userId,email,scope,tokenVersion,expiresAt,jti?}` — **não é JWT de lib**
  (`src/domain/services/AuthenticationTokenService.ts:17-24,50-73,141-147,255-260`);
  `AUTH_SECRET` ≥32 obrigatório (`sessionHelper.ts:24-36`).
- Entrega só por cookie `HttpOnly` (`sessionHelper.ts:9,303-319`); leitura só do header `Cookie`
  (`sessionHelper.ts:146-159`); busca por `Authorization/Bearer` em auth+api = 0 hits.
- Expiração: `rememberMe` 30d vs 1d (`sessionHelper.ts:10-11`; `login.ts:172-175`); sliding só em
  `/api/auth/me` quando restam <29d e >1d, reassinando mesmo `jti` (`me.ts:77-94`). Sem endpoint refresh.
- Revogação: logout incrementa `tokenVersion` (`logout.ts:44-51`); sessões list/revoke-others existem
  (`sessions/index.ts:51-72`); token legado sem `jti` segue válido e irrevogável por registro
  (`sessionHelper.ts:221-258,231-240`).

## 5. Regras de negócio críticas para paridade

> O nativo **não** deve reimplementar estas regras na tela. Elas rodam no servidor
> (`OrchestratorSyncUseCase` + domínio). A tela nativa consome o resultado via API/SSE.

### 5.1 ATS é indireta — não há relé ATS próprio

- Núcleo de histerese: SOC ≥ upper → `ENABLE_AC`, SOC ≤ lower → `DISABLE_AC`, senão `HOLD`;
  `lower>=upper` lança erro (`src/domain/models/AutomationThresholdPair.ts:17-38`;
  validação 0–100 int em `apiSchemas.ts:430-447` + `automations.ts:119-133`).
- Semântica física: AC-on = ATS em solar-bateria, AC-off = ATS em concessionária
  (`src/domain/values/DesiredDeviceAction.ts:21-40`). **Não existe comando ATS direto**: comuta-se a saída AC EcoFlow.
- Execução segura: idempotente se já no estado alvo, debounce 15s memória+DB, claim atômico
  `updateMany` por `atsLastSwitchedAt`, rollback de ciclo/horário se a API recusar, 4 formatos de comando AC
  (`OrchestratorSyncUseCase.ts:80,1319-1404`; `ConfigurationRepository.ts:332-343,361-383`;
  `EcoFlowHttpClient.ts:317-355`).
- Ciclos: todo caminho de comutação conta ciclo (`OrchestratorSyncUseCase.ts:397,567,614,639,669`;
  `storm-mode.ts:120-126`); saúde deficits: restantes/vida útil, `CRITICAL<20%<ATTENTION<50%<GOOD<80%`,
  taxa/dia canônica → logs 30d → guarda 2/dia máx 20, anos restantes (`statistics.ts:343-396`;
  temas UI em `src/utils/atsHealthUtils.ts:14-40`). Vida útil default 10000 (`schema.prisma:78`).

### 5.2 Precedência fixa do motor (sem regras do usuário)

Cadeia em `OrchestratorSyncUseCase.ts:149-230,343-466,563-583,584-657,658-702,703-779,783-854`:

1. gate daylight-only;
2. corte térmico;
3. throttle térmico;
4. storm-mode manual;
5. ponta tarifária (prevalece sobre auto-storm);
6. auto-storm meteorológico;
7. histerese adaptativa/estática;
8. smart-charging.

Ação final é sempre `setAcOutputState`/`setAcChargingSpeed` + log + alerta.
**Não há motor genérico de regras** nem entidade de automação (seção 3).

### 5.3 Storm manual e auto-storm

- Manual: `POST /api/storm-mode` grava `isStormModeActive`; só na transição false→true lê telemetria e
  desliga AC na hora (+1 ciclo), idempotente (`storm-mode.ts:90-133`); no sync força AC-off e preserva
  100% da bateria (`OrchestratorSyncUseCase.ts:563-583`; persistência `settings.ts:558-561,817`).
- Auto-storm: risco se WMO 96/99 ou vento >65 km/h (SEVERE), ou WMO 95/65/82 ou chuva ≥ threshold
  (default 20mm) nos próximos 2 dias (`OpenMeteoSolarForecastService.ts:801,854-878`);
  máquina de alerta com throttle 4h (`OrchestratorSyncUseCase.ts:491-561`); defende com AC-off +
  pré-carga AC até reserva 85% (teto `min(config,deviceMaxChargeSoc)`) (`OrchestratorSyncUseCase.ts:658-702`).

### 5.4 Tarifa na ponta e smart charging

- Ponta: bloqueia recarga AC se `blockAcChargingDuringPeak`, descarrega só acima da reserva de ponta
  (default 20%); abaixo volta à rede (`OrchestratorSyncUseCase.ts:585-657`).
- Smart charging: precedência storm > bloqueio-ponta > pré-carga noturna 00–05h c/ `SOLAR_POOR` e SOC<85
  (400W) > SOC≥95 mínimo > SOC<30 médio; deadband 50W (`SolarSmartChargingService.ts:47-161`);
  aplicado com teto do throttle térmico (`OrchestratorSyncUseCase.ts:814-853`).
- **Bug de paridade (CR-05):** “bloquear recarga 0W na ponta” grava 0 no DB, mas o cliente EcoFlow faz
  `clamp Math.max(100,...)` — o aparelho recebe 100W (`SolarSmartChargingService.ts:96-111`;
  `OrchestratorSyncUseCase.ts:402,597`; `EcoFlowHttpClient.ts:370`).

### 5.5 Proteção térmica (precedência máxima de segurança)

- Throttle ≥42°C reduz recarga a 200W; corte ≥48°C desliga AC+recarga 0W e vai à rede;
  recuperação só ≤44°C (histerese −4) (`BatteryHealthService.ts:89-166`; efeitos em
  `OrchestratorSyncUseCase.ts:366-466`).
- Divergência menor: defaults 42/48 no schema/repository vs 45/50 no fallback de
  `settings.ts:590-597` e em `statistics.ts:516-517`. O nativo não deve inventar um terceiro default.

### 5.6 Saúde da bateria e histerese adaptativa

- SoH analítico LiFePO4 100→80% em 3000 ciclos (nominal hardcoded, fora do schema); SoH BMS prevalece se >0;
  ciclos analíticos `max(ciclos ATS, throughputKwh/capacidade)` (`BatteryHealthService.ts:168-225,195-211`);
  fallback BMS-master → genérico → analítico sinalizado `isAnalyticalBms` (`:232-280`);
  persistência em `ConfigurationRepository.ts:196-236`; API prioriza MQTT > último log > config
  (`battery/health.ts:143-204`).
- Adaptativa solar: irradiância >18 EXCELLENT / ≥12 GOOD / ≥8 MODERATE / senão POOR; limiar-off
  interpolado min..max (POOR=max) (`OpenMeteoSolarForecastService.ts:492-524`); no sync
  `lower=min(adaptativo,upper-1)`, `upper=min(config,deviceMaxChargeSoc)`,
  `lower=max(config,deviceMinDsgSoc)` (`OrchestratorSyncUseCase.ts:716-722,731-764`).
- `hysteresisWindowMinutes` (2–30min) é validado/persistido/exposto, mas **não é consumido** pelo
  Orchestrator nem por `AutomationThresholdPair` — anti-chattering real é debounce ATS 15s + throttle MQTT
  (`apiSchemas.ts:441-446`; `automations.ts:97,116-149`; `settings.ts:871`).

### 5.7 Telemetria, daylight e quem dispara o sync

- Telemetria primária é MQTT-push, não polling (seção 4); distribuição SSE com fallback polling
  (`telemetry/stream.ts:66-144`; `useLiveTelemetry.ts:187-253,310-338`; `dashboard-status.ts:118-193`).
- Daylight-only: fora da janela solar suspende sync/telemetria e faz uma comutação fim-de-janela
  AC-off→rede idempotente com rollback (`OrchestratorSyncUseCase.ts:1006-1104`); janela via Open-Meteo →
  previsão persistida 7d (`schema.prisma:96-97`) → fallback 06:00–18:00 (`OrchestratorSyncUseCase.ts:154-209`).
- Quem executa sync hoje: mensagem MQTT (`evaluateAutomationThrottled`, SOC variou ≥1, AC mudou
  ou ≥60s; override manual 5min salvo SOC≤10/temp≥48 — `EcoFlowMqttStreamService.ts:618-707,656-670`)
  e chamadas sob demanda (dashboard stale 90s, `POST /api/sync`) (`dashboard-status.ts:124-132`; `sync.ts:112-146`).
  **Não há loop periódico versionado** p/ `/api/sync` além do watchdog MQTT (CR-01).
- Override manual: store 300s (`rateLimiter.ts:204-219`), único registro de produção em
  `test-control.ts:211-222`.

### 5.8 Rollup, retenção, relatório e alertas

- Rollup: ordem obrigatória agrega(hora) → rola(dia) → poda bruto; horário nunca sobrescreve bucket,
  diário nunca encolhe, poda só até onde há agregado (`TelemetryRetentionService.ts:195-221,262-266,293-319,322-401`);
  retenção default bruto 30d, horário 180d, diário indefinido (`:19-42,408-422`);
  matemática trapézio kWh + média ponderada, bucket UTC (`TelemetryRollup.ts:47-134,173-284`).
- Relatório diário: só `isDailyReportActive`+`isNotificationActive`, 1×/dia salvo `force`, gate pela hora
  (default 21:00) (`cron/daily-report.ts:44-54,115-149,151-252`); toggles `dailyReportMetric*`
  (`schema.prisma:161-164`) **não são lidos** pelo endpoint — comportamento parcial.
- Sobrecarga inversor: output ≥90% de `inverterMaxWatts` (default 2400) dispara alerta com cooldown
  (`OrchestratorSyncUseCase.ts:468-487`; `schema.prisma:130-136`).
- Cron: POST-only, Bearer/`x-cron-token` ≥32, comparação SHA-256 constant-time, query-string ignorada,
  fail-closed 401, sessão exige CSRF e escopo forçado (`cronAuthHelper.ts:4-58`;
  `telemetry-rollup.ts:43-97`; `daily-report.ts:62-106`; `sync.ts:38-121`).

### 5.9 Economia e payback — 3 definições divergentes (CR-06)

- Payback: CAPEX≤0 → não-configurado zerado; velocidade $/dia-ativo; simples e descontado (inflação
  default 6,5%, teto 600m); projeção 10a (`PaybackCalculatorService.ts:75-266,268-348`);
  API soma desde `installationDate` (`take 5000`), cache 5min (`finance/payback.ts:24,164-230`).
- `targetPaybackYears` é persistido (`schema.prisma:157`; `payback.ts:111,119,227`) mas `calculate()`
  o recebe e **nunca usa** (`PaybackCalculatorService.ts:80`).
- Economia divergente: `AggregationEngine` conta `solarKwh*taxa` (`AggregationEngine.ts:322`) vs
  `AnalyticalReportService` conta consumo-em-bateria×taxa só quando fonte=BATTERY
  (`AnalyticalReportService.ts:351-356,355-356`) vs `daily-report` usa kWh solar × tarifa fixa
  (`cron/daily-report.ts:206-209`). O nativo deve exibir o número do servidor, sem recalcular à sua maneira.

### 5.10 Duplicidades legadas a respeitar (não “limpar” no nativo)

- `isDynamicTariffActive` vs `isTimeOfUseActive` em cadeia `??` (`ConfigurationRepository.ts:455-457,516,527`;
  `settings.ts:598-604` sincroniza ambos).
- `peakReserveThreshold` vs `peakDischargeReserveLimit` (prefere o 2º)
  (`TariffScheduleService.ts:170-171`; `ConfigurationRepository.ts:531`).
- Horários intermediários 1/2 vs legados (`TariffScheduleService.ts:216-224`).

## 6. Decisão de backend e gaps para app nativo

**Decisão:** manter o Next/Prisma atual como BFF/servidor de regras. O app nativo não fala com
EcoFlow, MQTT, Open-Meteo nem banco direto — fala HTTP(S) com estas APIs, após os gaps abaixo.
Reutilizável como está, uma vez resolvidos Bearer+CSRF: `weather/forecast`, `tariff/status`,
payload SSE, `settings`/`devices/discover`, exports, endpoints TOTP e lista/revogação de sessões.

| # | Gap | Evidência hoje | O que criar/mudar (BFF) |
|---|---|---|---|
| 1 | Auth por cookie, sem Bearer | Só cookie `wattflow_session` (`sessionHelper.ts:9,146-159,303-319`); token HMAC custom, não JWT (`AuthenticationTokenService.ts:141-147`); 0 hits `Authorization/Bearer` | `login`/`login-2fa` devolverem também o token no corpo JSON e `extractUser` aceitar `Authorization: Bearer`. Alternativa WebView c/ cookie-jar reusa sem mudança, mas é frágil — não recomendada p/ nativo puro |
| 2 | CSRF por Origin bloqueia nativo | Mutações exigem `Origin/Referer==Host` + `Sec-Fetch-Site` (`sessionHelper.ts:43-96`), ex. `settings.ts:178-182`, `discover.ts:79-81`, `2fa.ts:103-105` | Isentar mutações autenticadas por Bearer da checagem de Origin, ou POST nativo sem Origin tomará 403 |
| 3 | Sem refresh token | Só sliding em `/me` (`me.ts:77-94`); 30d/24h por `rememberMe` (`login.ts:172-175`); legado sem `jti` irrevogável (`sessionHelper.ts:231-240`) | `refresh_token` com rotação/expiração + revogação; tratar legado sem `jti` na migração |
| 4 | SSE sem resume e sem header na web | Sem `id:`/`retry:` nos frames (`telemetry/stream.ts:95,111-124`); cliente web via `EventSource` (`useLiveTelemetry.ts:187-234`) | Cliente nativo consome SSE por HTTP client com Bearer/cookie-jar sobre o mesmo payload (`stream.ts:66-144`); considerar `id:`/Last-Event-ID se retomada sem snapshot for exigida |
| 5 | Push nativo inexistente | WebPush/VAPID (`WebPushService.ts:55-228`) não entrega em app; sem FCM (`package.json:18-30`; `android/app/build.gradle:75-77`); tabela é `WebPushSubscription` (`schema.prisma:272-284`) | Serviço remetente FCM + tabela/endpoint de tokens FCM separados + ramo no `NotificationDispatcher` (hoje Telegram/WhatsApp/WebPush, `NotificationDispatcher.ts:163-176,199-242`) |
| 6 | Sem CORS declarado | 0 hits `Access-Control-Allow` em `src`; `next.config.js:19-58` só headers de segurança/CSP, `connect-src 'self'` | Nativo não-navegador não precisa CORS; WebView/cross-origin exige allowlist explícita |
| 7 | Sem upload; exports são GET | 0 hits upload/multipart; exports GET cookie-auth (`statistics/export.ts:115-127`, `reports/export.ts:110-141`) | Reusar exports como streams GET autenticados salvos em Downloads/compartilhar; upload, se um dia houver, é endpoint novo |
| 8 | Segredos BYOK devem ficar no servidor | Segredo EcoFlow cifrado no servidor (`settings.ts:509-512`), MQTT c/ certificação (`EcoFlowMqttStreamService.ts:516-525`), Open-Meteo/tarifa server-side | Nativo envia BYOK só via TLS p/ `settings`/`discover` (`settings.ts:509`; `discover.ts:163`) e nunca chama EcoFlow/MQTT direto |
| 9 | Estado em memória = instância única | Singletons MQTT/listeners (`EcoFlowMqttStreamService.ts:81-84`), caches weather em `Map` (`OpenMeteoSolarForecastService.ts:469-476`), `Map` global WebPush (`WebPushService.ts:33-38,82-87`) | Manter 1 instância long-lived ou externalizar estado MQTT/SSE/cache antes de escalar horizontal |
| 10 | Passkey stub 501 | `passkey.ts:155-160` | Implementar verificação WebAuthn no servidor p/ Credential Manager Android; TOTP segue reusável via JSON, exceto emissão de cookie |
| 11 | Scheduler de fundo ausente no repo | Docker só faz watchdog MQTT (`docker-compose.yml:98-135`); ninguém chama periodicamente `/api/sync`, `/cron/telemetry-rollup`, `/cron/daily-report`; sem `vercel.json` | Agendador externo versionado no backend, ou justificativa explícita de que disparo por mensagem MQTT + sob demanda basta; nativo não deve assumir cron local |
| 12 | Secure só em produção | `Secure` condicionado a produção (`sessionHelper.ts:303-319`) | Exigir HTTPS de ponta a ponta p/ Bearer/BYOK em qualquer ambiente além de loopback |

Contratos a corrigir junto, sem mudar a tela: `/api/auth/me` sem checagem de método e 200 não-autenticado
(`me.ts:32-40,53-56`); revogação `unsupported` retornando 200 (`sessions/[id].ts:79-82`);
`test-notification` sempre 200 mesmo em falha (`test-notification.ts:177-198`); `dashboard-status`
200 com defaults públicos sem sessão (`dashboard-status.ts:83-110`); `health` sem auth/método (`health.ts:4`).

## 7. Toolchain verificado no terminal (saída real)

Verificação somente leitura, um comando por vez, nada instalado. **Nenhum `.env*` lido.**

| Item | Resultado observado |
|---|---|
| `java -version` / `javac -version` | Não encontrado (`CommandNotFoundException`, exit 1); `Get-Command java` vazio |
| `flutter --version` / `dart --version` | Não encontrados (exit 1); `Get-Command flutter` vazio |
| `gradle --version` | Não encontrado; `where.exe gradle` sem localizar; `Get-Command gradle` vazio |
| `adb version` (PATH) | `Android Debug Bridge 1.0.41`, versão `37.0.0-14910828`, via shim Chocolatey/scrcpy (`C:\ProgramData\chocolatey\bin\adb.exe`) |
| SDK adb direto | `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe` = `1.0.41`, versão `37.0.3-16887417` (existe, fora do PATH) |
| `ANDROID_HOME`, `ANDROID_SDK_ROOT`, `JAVA_HOME`, `FLUTTER_HOME` | Ausentes em Process, User e Machine (3 leituras vazias); entradas `Android\|Java\|Flutter\|Dart\|Gradle\|platform-tools` no PATH: nenhuma |
| SDK em disco | `%LOCALAPPDATA%\Android\Sdk` existe; platforms: só `android-35`; build-tools `34.0.0` e `35.0.0`; `cmdline-tools/latest` + `sdkmanager.bat` existem, mas sem JDK não roda |
| JDK/Studio/Flutter em disco | `C:\Program Files\Java`=False; Adoptium=False; `studio64.exe`=False; `C:\flutter`=False; `C:\src\flutter`=False; match `java\|jdk\|android\|adoptium` em Program Files: vazio |
| Cache Gradle | `~/.gradle/wrapper/dists/gradle-8.11.1-bin` existe (dist baixada, inútil sem JDK); `android/local.properties`=False; `pubspec.yaml` na raiz=False |
| Web (preenchido pelo crítico) | `node v24.22.3`, `npm 11.19.1`, `tsc 5.9.3` presentes |

Projeto Android atual (TWA): 12 arquivos em `android/` (`.gitignore`, `gradle.properties`, `gradlew`,
`gradlew.bat`, `README.md`, `settings.gradle`, `app/build.gradle`, `AndroidManifest.xml`,
`WattFlowActivity.java`, `wattflow_icon.png`, `gradle-wrapper.jar`, `gradle-wrapper.properties`).
Corpo aberto nos 10 de texto + `public/manifest.webmanifest` + `package.json`;
`wattflow_icon.png` e `gradle-wrapper.jar` só inventariados por nome/tamanho e referências
(`AndroidManifest.xml:5`; `gradlew.bat:73`).

- Launcher TWA: `WattFlowActivity.java:6` estende `LauncherActivity`; `:9` lê `@string/wattflow_url`, sem UI própria.
- Manifest: `asset_statements` (`AndroidManifest.xml:9`), `DEFAULT_URL=@string/wattflow_url` (`:13-15`),
  `FALLBACK_STRATEGY=customtabs` (`:16-18`), activity LAUNCHER (`:10-11`).
- Build: AGP 8.9.2 (`build.gradle:5`), `compileSdk 36` (`:28`) vs SDK em disco só `android-35`,
  `buildTools 35.0.0` (`:29`), `minSdk 23` (`:33`), `targetSdk 35` (`:34`),
  `delegate_permission/common.handle_all_urls` (`:61`), fallback debug `http://127.0.0.1:3000/` (`:67`).
- Origem release sem default: exige `-PwattflowCanonicalOrigin` senão `GradleException` (`build.gradle:45-49`) — nenhum host de produção no repo.
- Wrapper: Gradle 8.11.1 com SHA-256 fixado (`gradle-wrapper.properties:3-4`); `settings.gradle:17-18`
  (`rootProject WattFlow`, `include :app`); `gradle.properties:1` `android.useAndroidX=true`.
- README confirma TWA sobre PWA e sessão do navegador (`android/README.md:3,18`) e exige JDK17,
  Platform 36, BuildTools 35, `JAVA_HOME`/`ANDROID_HOME` (`:22`) — hoje ausentes.
- PWA alvo: `public/manifest.webmanifest:5,8,12-37` (`start_url /`, `display standalone`, ícones 192/512).
- Stack web atual: Next `^15.5.29`, React `^19.0.0`, `mqtt ^5.16.1`, TypeScript `^5.8.2`,
  `vitest run`, `playwright test` (`package.json:11,14,23,24,26,44`).

**Leitura:** hoje não se compila nem roda app nativo neste terminal. Pré-requisito mínimo:
instalar JDK 17, Android Platform 36 (o projeto pede `compileSdk 36`), definir `ANDROID_HOME`/`JAVA_HOME`
e gerar `android/local.properties` — decisão de instalação fora desta auditoria.

## 8. Flutter vs Kotlin + Jetpack Compose

Tabela curta. Linhas acima marcam o que o crítico não sustentou por `arquivo:linha`; a parte factual
ancorada é `android/app/build.gradle:5,28,76` (AGP, compileSdk, dep TWA única) e o `package.json:24` (stack TS).

| Critério | Kotlin + Compose | Flutter/Dart |
|---|---|---|
| APIs nativas Android | Direto: AndroidX Keystore, Biometric, Credential Manager (passkey), FCM, WorkManager | Via plugins (`flutter_secure_storage`, `local_auth`, `passkeys`, `firebase_messaging`, `workmanager`), risco de terceiro |
| Segredo BYOK em memória | Keystore direto e limpeza controlável | Dart retém segredo no heap; plugins opacos |
| Performance em telemetria contínua | `LazyColumn`/`Canvas` nativos, menor overhead | Impeller/`ListView`/charts fluidos, mas carrega engine e platform views caras |
| Rampa do time TS/React (`package.json:24`) | Kotlin lambdas/coroutines e Compose declarativo próximos do modelo TS/hooks | Dart novo + Kotlin nos platform channels de Keystore/passkey/background = 2 linguagens |
| Build/CI no Windows | Reaproveita wrapper 8.11.1 cacheado e AGP atual (`build.gradle:5`) trocando TWA por Compose | Soma Dart SDK + engine e ainda invoca Gradle por baixo; mais peças. Sem JDK, ambos bloqueados hoje |
| Tamanho | Sem `.so` de engine; base menor | `libflutter`+`libapp`, overhead ~10MB+ mesmo em app pequeno; AAB por ABI atenua, não zera |
| Testabilidade | JUnit/Robolectric/Compose Test/Turbine p/ Flow SSE/MQTT | `flutter_test`/golden bons p/ widget, mas Keystore/biometria/background exigem testes Kotlin de qualquer forma = pilha dupla |

React Native foi considerada e rejeitada pelo investigador: reaproveita TS, mas não é claramente superior
em APIs nativas via módulos, performance de listas/gráficos, tamanho e ponte JS→Android nativo muito rápido.

**Recomendação (uma):** Kotlin + Jetpack Compose em módulo único sobre `android/` atual, substituindo
`WattFlowActivity` TWA por UI Compose — AndroidX direto sem plugins, AAB menor, melhor performance nativa,
menor rampa a partir de TS/React, reaproveitando Gradle 8.11.1 cacheado após instalar JDK17 + Platform36.

## 9. Achados classificados por severidade

Contagem: **CRITICA:6 ALTA:10 MEDIA:8 BAIXA:6** (total 30). Severidade mede impacto em paridade/segurança
do app nativo, não urgência de correção web.

### CRITICA

- **CR-01 — Scheduler de fundo não versionado.** Ninguém no repo chama periodicamente `/api/sync`,
  `/api/cron/telemetry-rollup` ou `/api/cron/daily-report`; Docker só faz watchdog MQTT
  (`docker-compose.yml:98-135`; sem `vercel.json`). Quem/cadência em produção não é confirmável por leitura.
- **CR-02 — Auth cookie-only + CSRF por Origin bloqueiam cliente nativo puro.**
  Leitura só de `Cookie` (`sessionHelper.ts:146-159`); mutações exigem Origin==Host (`sessionHelper.ts:43-96`).
- **CR-03 — Push nativo inexistente.** WebPush/VAPID (`WebPushService.ts:55-228`) não entrega em app;
  sem FCM (`package.json:18-30`); VAPID efêmero não persiste se env ausente (`WebPushService.ts:55-70`).
- **CR-04 — ATS indireta e frágil de replicar.** Comutação é via AC EcoFlow com debounce 15s, claim atômico
  e rollback (`OrchestratorSyncUseCase.ts:80,1319-1404`; `DesiredDeviceAction.ts:21-40`).
  Recriar “ATS direto” no nativo quebra contagem de ciclos, debounce e rollback.
- **CR-05 — “0W na ponta” vira 100W no aparelho.** Serviço/DB registram 0 (`SolarSmartChargingService.ts:96-111`;
  `OrchestratorSyncUseCase.ts:402,597`), cliente EcoFlow faz clamp 100 (`EcoFlowHttpClient.ts:370`).
- **CR-06 — Economia tem 3 definições.** `solarKwh*taxa` vs consumo-em-bateria×taxa vs solar×tarifa fixa
  (`AggregationEngine.ts:322`; `AnalyticalReportService.ts:351-356`; `cron/daily-report.ts:206-209`).

### ALTA

- **AL-01 — `POST /api/push/subscribe` anônimo e sem CSRF** (`src/pages/api/push/subscribe.ts:41-51`),
  com fallback silencioso p/ memória (`WebPushService.ts:115-117`).
- **AL-02 — Sessão legada sem `jti` é aceita e irrevogável por registro** (`sessionHelper.ts:221-258,231-233`).
- **AL-03 — Passkey é stub 501**: registro/desafio WebAuthn desabilitados (`passkey.ts:155-160`);
  sem dep WebAuthn (`package.json:18-30`). Login Android por passkey exige implementar no servidor.
- **AL-04 — `/api/auth/me` sem checagem de método e 200 não-autenticado** (`me.ts:32-40,53-56`).
  Contrato diferente do padrão 401 das demais rotas; cliente nativo deve tratar o corpo, não o status.
- **AL-05 — Revogação `unsupported` retorna 200 sem revogar** (`sessions/[id].ts:79-82`;
  `sessionRegistry.ts:153-155`). Falso positivo de “sessão encerrada”.
- **AL-06 — Tela Settings chama rota inexistente.** `src/pages/settings.tsx:345` posta para
  `/api/ecoflow/discover-devices`; a rota real é `src/pages/api/devices/discover.ts`
  (usada corretamente em `src/pages/devices.tsx:557`).
- **AL-07 — Sem refresh token.** Só sliding em `/me` (`me.ts:77-94`); 30d/24h (`login.ts:172-175`).
- **AL-08 — SSE sem resume.** Frames sem `id:`/`retry:` (`telemetry/stream.ts:95,111-124`);
  padrão web `EventSource` não aceita headers (`useLiveTelemetry.ts:187-234`).
- **AL-09 — Estado em memória exige instância única.** MQTT/listeners (`EcoFlowMqttStreamService.ts:81-84`),
  caches weather (`OpenMeteoSolarForecastService.ts:469-476`), Map WebPush (`WebPushService.ts:33-38,82-87`).
- **AL-10 — `hysteresisWindowMinutes` persistido sem efeito.** Validado/exposto
  (`apiSchemas.ts:441-446`; `automations.ts:97,116-149`) sem consumo no Orchestrator/`AutomationThresholdPair`.

### MEDIA

- **ME-01 — Defaults térmicos divergentes:** 42/48 (schema/repository) vs 45/50 no fallback de
  `settings.ts:590-597` e `statistics.ts:516-517`.
- **ME-02 — `targetPaybackYears` persistido e não usado** no cálculo (`schema.prisma:157`;
  `payback.ts:111,119,227`; `PaybackCalculatorService.ts:80`).
- **ME-03 — Toggles `dailyReportMetric*` não lidos** pelo relatório (`schema.prisma:161-164`;
  `cron/daily-report.ts:44-54,115-149` lido integral).
- **ME-04 — Duplicidades legadas de tarifa** com precedência delicada (`ConfigurationRepository.ts:455-457,516,527,531`;
  `TariffScheduleService.ts:170-171,216-224`; `settings.ts:598-604`).
- **ME-05 — `dashboard-status` foge do fail-closed:** sem sessão responde 200 com defaults públicos
  (`dashboard-status.ts:83-110`), exceção explícita dos demais endpoints.
- **ME-06 — `/api/health` sem auth e sem checagem de método** (`health.ts:4-13`); expõe estado EcoFlow do tracker.
- **ME-07 — `ecoflowAccessKey` devolvido em claro no GET settings** (`settings.ts:220-224`), enquanto o segredo
  é mascarado. Tratar a chave como identificadora sensível no transporte/logs do cliente.
- **ME-08 — Logout não revoga registros `Session`** (`logout.ts:44-51` só `tokenVersion++`);
  mudança de senha idem (`change-password.ts:159-165`). Revogação granular depende do registro `jti`.

### BAIXA

- **BA-01 — Stubs de UX sem backend:** esqueci-senha/passkey na tela são só toast (`login.tsx:143-158`);
  `/profile` chama `navigator.credentials.create` (`profile.tsx:508`) contra servidor 501 (`passkey.ts:155-160`).
- **BA-02 — Alias duplicado de teste de push:** `/api/push/send-test` só re-exporta `./test`
  (`push/send-test.ts:1-4`). Manter por compatibilidade, não documentar como endpoint distinto.
- **BA-03 — Binários Android não auditados como texto:** ícone e `gradle-wrapper.jar` só inventariados
  por listagem/referência (`AndroidManifest.xml:5`; `gradlew.bat:73`).
- **BA-04 — 18 suites de teste sem auditoria integral** (só `describe` + amostra do crítico,
  ex. `failClosedEndpoints.test.ts:1-120`). Ver seção 10.
- **BA-05 — Caudas de parsers não integrais:** `EcoFlowHttpClient.ts:770-1110` e
  `EcoFlowMqttStreamService.ts:1040-1655` apenas amostrados (seção 10).
- **BA-06 — Erro aritmético em evidência anterior:** result5 cita “26 restantes”, mas 38−15=23
  (11 auth + 4 push + 8 statistics/reports/finance/cron-daily/test-notification), inconsistência
  apontada pelo crítico; este inventário usa 38 = 17 + 21 novos nomeados + overlaps, sem o “26”.

## 10. Lacunas não resolvidas

O crítico de cobertura **refutou** completude simples (`complete=true` de telas/toolchain e embrulhos
de integrações/regras). Contagens 11 páginas e 56 API (38+18) e a união 38/38 endpoints **se sustentam**;
auditoria integral linha a linha, não. Lacunas que permanecem:

1. **18 testes nunca abertos integralmente** (`src/pages/api/__tests__/*`, 14, e
   `src/pages/api/auth/__tests__/*`, 4; 125–528 linhas cada). Só `describe` em todos e corpo parcial
   de `failClosedEndpoints.test.ts:1-120`.
2. **JSX intermediário das páginas grandes não descrito:** `statistics.tsx:430-2249` (2376l),
   `devices.tsx:648-1881` (1882l), `index.tsx:1398-1879` (1880l), `settings.tsx:758-1711` (1712l),
   `profile.tsx:694-1618` (1619l), `automations.tsx:419-1055`. Fetches conferidos completos
   (últimos: `devices.tsx:600`, `profile.tsx:586`, `settings.tsx:549`); renderização, não.
3. **Caudas de infra não integrais:** `EcoFlowHttpClient.ts` (1110l) além de 769 e
   `EcoFlowMqttStreamService.ts` (1655l) além de 1039 — parsers de telemetria/BMS amostrados
   (`EcoFlowHttpClient.ts:690-769`; `EcoFlowMqttStreamService.ts:960-1039`), não auditados por inteiro.
   `OpenMeteoSolarForecastService.ts` além de 950 idem, por janela.
4. **`src/pages/api/statistics.ts:550-1191` (1191l)** sem leitura integral citada por um único investigador
   (janelas: result1 2×, result6 330–429, crítico 430–549). `settings.ts` (984l) idem: nenhum investigador
   sozinho leu integral (result2 1–750, result6 555–614+810–879, result1/3/crítico complementam 750–984).
5. **Corpos de suporte não abertos por regras:** `CriticalAlertService.ts`, `EcoFlowStatusTracker.ts` e
   `NotificationDispatcher.ts` (internos) — cooldown/dedupe inferidos só de call-sites
   (`OrchestratorSyncUseCase.ts:468-487,1443-1457`); `SolarReadingCollection.ts` (kWh do relatório só pelo
   call-site `cron/daily-report.ts:165-204`); `test-control.ts` foi aberto por APIs, mas o registro de
   `registerManualAcOverride` (`test-control.ts:212`) segue só localizado.
6. **Runtime não executado** (por restrição): sucesso vivo de MQTT/SSE/push, presença de delegate de
   sessão no DB e presença de `ENCRYPTION_KEY`/`AUTH_SECRET`/`VAPID_*` em produção não confirmadas;
   `.env*` proibido. `next.config.js` (61l) foi aberto pelo crítico (`:19-58`, sem CORS) — lacuna de
   result2 preenchida; `sessions/[id].ts` integral aberto pelo crítico (`:1-83`) — idem.
7. **Scheduler externo de produção ausente do repo** (sem `vercel.json`; Docker só watchdog MQTT):
   quem chama `/api/sync`, `/api/cron/*` em produção segue sem prova.
8. **Comparativos Flutter/Compose sem `arquivo:linha`** nas evidências originais do investigador de
   toolchain (performance 60/120Hz, overhead ~10MB, AAB): afirmações de engenharia, ancoradas aqui só
   em `build.gradle:5,28,76` e `package.json:24`. Toolchain web (`node/npm/tsc`) verificado pelo crítico,
   não pelo investigador original — seu `unresolved:[]` não se sustenta.
9. **Follow-up de telas limitado:** corroboração independente só em listagem (11), `_app`/AuthProvider/SW
   (`_app.tsx:4,10-13,26`) e `fetch(/api/)` em 7 páginas; JSX/caudas e 13 componentes de apoio mantêm a
   evidência do investigador original, reutilizada conforme contrato. `statistics`/`kiosk` usam fetch com
   template, fora da busca literal — linhas mantidas da fonte original.

— Fim do inventário. Nenhum segredo reproduzido; nenhum código de produção alterado por esta auditoria.





