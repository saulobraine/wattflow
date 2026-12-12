# F9A — Backend M7 Fase 0 (push): MobileDevice + push-token + dispatcher FCM + freeze de registro

Branch: `feat/android-native` (confirmada). Escopo: somente backend web (`src/`, `prisma/`) + CTs +
este log. Sem `android/`, sem commits, sem credencial FCM real (nada foi configurado nem impresso).

Baseline medido antes das edições: **744 passed + 12 skipped** (80/83 arquivos), idêntico ao pós-F8K.
Suíte depois: **764 passed + 14 skipped** (82/86 arquivos), **0 falhas**. `tsc --noEmit`: **0 erros**.
Delta: +20 testes (13 push-token unit + 6 FCM + 1 registro 409) e +2 gated (corridas, skipped sem env).

## 1) Modelo `MobileDevice` + migration (offline, sem banco real)

`prisma/schema.prisma` (relação inversa `User.mobileDevices`):

| Campo | Tipo | Notas |
| :--- | :--- | :--- |
| `id` | uuid PK | |
| `userId` | FK → `users.id` CASCADE | dono atual do registro |
| `deviceId` | String | id de instalação informado pelo app |
| `tokenHash` | String **@unique** | SHA-256 hex do token FCM — chave de upsert/transferência |
| `tokenEncrypted` | String | token cifrado em repouso (`encryptSecret`, `enc:v1:`) |
| `platform` | String | ex.: `"android"` |
| `appVersion` | String? | opcional |
| `lastSeenAt` | DateTime | atualizado a cada registro (upsert) |
| `revokedAt` | DateTime? | revogação lógica (auditoria; DELETE e UNREGISTERED) |
| `createdAt`/`updatedAt` | DateTime | padrão do repo |

O token em claro **nunca** é persistido nem ecoado (CT assevera a ausência na resposta e o formato
cifrado no banco fake). Índice `[userId]` para o teto e a resolução por usuário.

Migration **gerada offline** via `migrate diff` (schema pré-F9A → novo), no padrão SEN-44:
`prisma/migrations/20261209130000_add_mobile_devices/migration.sql` (CREATE TABLE + unique index +
FK CASCADE). Nada foi aplicado em banco real; a única aplicação foi no container descartável dos
gateds (§5). Coerência com o entrypoint: o schema é a fonte única — o caminho de `db push`/`migrate`
existente passa a enxergar o modelo sem nenhuma mudança de script (nenhum entrypoint foi tocado).

## 2) POST /api/mobile/devices/push-token — freeze

Handler `src/pages/api/mobile/devices/push-token.ts`. Auth por sessão validada (cookie web **ou**
Bearer mobile, mesmo `sessionHelper`; CSRF do transporte aplicado como nos demais handlers).
`userId` é **sempre** derivado da sessão (posse B-10).

Request (zod `mobilePushTokenPostBodySchema`): `{token (1–4096), deviceId (1–128), platform (1–32),
appVersion? (≤32)}` — todos strings com trim.

| Caso | Resposta |
| :--- | :--- |
| sem/inválido Bearer (e sem cookie) | `401 {success:false, message:"Não autenticado."}` — nunca upsert anônimo |
| corpo com campo `userId` | `400 {error:"user_id_not_allowed"}` (antes de qualquer persistência) |
| campo obrigatório inválido/ausente | `400 {error:"invalid_push_registration", message:<primeira issue do zod>}` |
| rate-limit | `429` — 10/h por usuário (`push-register:user:{id}`) e 30/h por IP (`push-register:ip:{ip}`), infra existente `checkRateLimit` |
| token já registrado (qualquer dono) | `200` upsert: atualiza deviceId/platform/appVersion/token cifrado/lastSeenAt e limpa `revokedAt`; se o dono era outro usuário, **a posse migra** para o Bearer atual (aparelho compartilhado) |
| token novo, usuário com 10 ativos | `409 {error:"device_limit"}` (upsert de existente **não** conta no teto) |
| sucesso token novo | `200 {success:true, data:{deviceId, platform, lastSeenAt}}` |

Atomicidade: upsert + teto dentro de `$transaction` interativa com `SELECT … FOR UPDATE` na linha do
usuário (serializa a contagem do teto por usuário); colisão `P2002` do tokenHash em corrida cai para
uma segunda tentativa que encontra a linha e atualiza (padrão SEN-44/M3-B1) — nunca 500 cru.

## 3) DELETE /api/mobile/devices/push-token — freeze

Request (zod `mobilePushTokenDeleteBodySchema`): `{token}`. Mesmas fronteiras do POST
(401 sem sessão; `400 user_id_not_allowed` com campo `userId` no corpo; 400 tipado sem token).

- **Próprio token ativo** → revogação **lógica** (`revokedAt=now`, linha preservada para auditoria)
  e `200 {success:true, message:"Registro de push removido."}`.
- **Não encontrado / já revogado / de outro usuário** → `404 {success:false, message:"Registro de
  push não encontrado."}` — indistinguíveis de propósito (a busca é escopada por
  `{tokenHash, userId, revokedAt:null}`), sem vazar existência nem posse alheia.
- O `logout-device` do contrato MJ-1 **não** passa por este endpoint e segue intacto (nenhum teste
  vizinho mudou).

## 4) Dispatcher FCM HTTP v1 — `sendToUser(userId, payload)`, sem broadcast

Novo `src/infrastructure/notifications/FcmPushService.ts` + ramo em `NotificationDispatcher`
(`sendFcmToUser`), ao lado dos canais Telegram/WhatsApp/WebPush existentes (nenhum deles alterado).

- **Credencial (servidor):** variável de ambiente `FCM_SERVICE_ACCOUNT_JSON` com o JSON da conta de
  serviço do Firebase (`client_email`, `private_key`, `project_id`). **Nenhum valor foi criado,
  impresso ou commitado.** Sem a variável (ou JSON inválido/incompleto): resultado honesto
  `{configured:false, sentCount:0}` — o sender real nunca é construído e produção jamais finge sucesso.
- **Sender real** (`FcmHttpV1Sender`): OAuth2 via JWT RS256 (node:crypto) com cache do access token;
  `POST https://fcm.googleapis.com/v1/projects/{project_id}/messages:send` com prioridade HIGH.
  Erros HTTP v1 são mapeados por `errorCode`; timeout de rede vira `network_error` (falha contada).
- **API por usuário:** `sendToUser`/`sendFcmToUser` resolvem **somente** `MobileDevice` com
  `userId` igual e `revokedAt=null` (decifra o token em memória por aparelho). Não existe caminho
  broadcast/sem-usuário; `userId` vazio é erro explícito.
- **Payload montado:** `notification:{title:"WattFlow"}` (genérico — nenhum detalhe da casa vai para
  a tela de bloqueio) + `data:{eventType, detail:<detalhe operacional>, deepLink:"wattflow://<eventType>", …extras}`.
  Os eventos são os mesmos que hoje disparam alertas pelo dispatcher (storm/bateria/troca de
  fonte/saúde entram como `eventType`); nenhum evento novo foi criado. A fiação automática no
  fan-out de alertas fica para a fatia de integração — nesta Fase 0 a superfície é a API por usuário.
- **`UNREGISTERED`** do FCM ⇒ revogação lógica daquele registro (`revokedCount`), os demais seguem.
- **Dedupe 30s (SEN-38):** `sendFcmToUser` reivindica a chave `fcm:{userId}:{eventType}:{detail}`
  no mesmo `claimDispatchSlot` dos demais canais antes de enviar; repetição dentro da janela retorna
  `{suppressed:true, sentCount:0}` **sem segunda chamada ao sender**; falhas liberam a chave
  (mesma semântica dos canais atuais). Nos testes, o sender é um fake injetado
  (`setSenderForTests`) e a forma HTTP v1 montada é assertada sobre as mensagens capturadas
  (destino = token decifrado do usuário certo, título/prioridade/data exatos, sem segredo além do
  próprio token-destino).

## 5) Registro — freeze (POST /api/auth/register, sem mudança de produção)

Comportamentos verificados no código e travados por CT (nenhum defeito encontrado; nada corrigido):

- **Campos aceitos** (`registerBodySchema`): `{email, password, fullName?}` — validados pelos value
  objects `UserEmail`/`RawPassword` (e-mail inválido ou senha fora do formato ⇒ `400` com a
  mensagem do VO; senha **< 12 caracteres** ⇒ `400`, provado por CT existente).
- **E-mail duplicado** ⇒ `409` (busca prévia por e-mail antes de criar).
- **Flag desligada** (`ALLOW_PUBLIC_REGISTRATION` diferente de `"true"`, inclusive ausente):
  `403 {success:false, message:"O cadastro público de novas contas está desativado no momento."}`
  **sem criar usuário** (a checagem é a primeira do handler; CT existente prova que a transação de
  criação nem é aberta).
- **Sucesso** ⇒ `201 {success:true, message, user:{id,email,fullName}}` + cookie de sessão web
  (`Set-Cookie`) com `Session` registrada — a conta já nasce logada na web. O campo aditivo
  `mobileSession` (par Bearer do contrato A1) só é emitido quando a família mobile persiste
  (fail-closed `null` sem delegate — comportamento herdado, inalterado).
- Rate-limits existentes preservados: IP 10/15min e e-mail 5/15min (`429`).
- **CT novo nesta fatia:** duplicado → `409` sem abrir a transação de criação
  (`registrationAndPasskey.test.ts`, arquivo 6/6 verde).

## 6) Verificação real (antes/depois)

Ambiente das suítes: `DATABASE_URL`/`DIRECT_URL` dummy loopback + `DISABLE_LOCAL_CRON=true`.
Postgres real somente no container descartável dos gateds (runbook: pre-flight allowlist
`wattflow_f9a_test`@55443, senha aleatória só na sessão, schema via `migrate diff`→`psql`,
**teardown completo de container+volume**).

| Execução | Resultado |
| :--- | :--- |
| Suíte completa **antes** | 744 passed + 12 skipped (80/83 arquivos) |
| Focados F9A (pushTokenContract 13, fcmDispatcher 6, registrationAndPasskey 6, regressão WebPushAndAts 13) | **38/38 passed** |
| Gated corridas (transferência simultânea + teto concorrente) | **2/2 verde ×2 execuções** (1 linha/dono válido/sem 500; exatamente 10 com `[200,409]`) |
| Suíte completa **depois** | **764 passed + 14 skipped** (82/86 arquivos), 0 falhas |
| `npx tsc --noEmit` | **0 erros** |

## 7) Arquivos tocados (diff final)

Produção: `prisma/schema.prisma` + `prisma/migrations/20261209130000_add_mobile_devices/migration.sql`,
`src/pages/api/mobile/devices/push-token.ts` (novo),
`src/infrastructure/notifications/FcmPushService.ts` (novo),
`src/infrastructure/notifications/NotificationDispatcher.ts` (ramo FCM),
`src/infrastructure/security/apiSchemas.ts` (+2 schemas).

Testes: `src/pages/api/mobile/__tests__/pushTokenContract.test.ts` (novo, 13),
`src/pages/api/mobile/__tests__/pushTokenRace.it.test.ts` (novo, gated ×2),
`src/infrastructure/notifications/__tests__/fcmDispatcher.test.ts` (novo, 6),
`src/pages/api/auth/__tests__/registrationAndPasskey.test.ts` (+1 caso 409).

Doc: este log (`docs/android-native/impl-m7-backend.md`, novo). Sem commits, sem `android/`, sem
`.env` real, sem credencial FCM real configurada, sem rede externa nos testes (sender fake injetado).

---

## Apêndice F9C — Fan-out FCM nos eventos existentes + hardening F9B (P3a/P3b)

Branch confirmada: `feat/android-native`. Sem commits (GitOps comita após revisão).

### Desenho do dedupe cross-channel (deliberado)

Antes do F9C cada canal tinha o próprio claim de 30s (`telegram:…`, `whatsapp:…`,
`webpush:…`, `fcm:…`), mas um segundo dispatch **concorrente** do mesmo evento
re-enviava em todos os canais já liberados a tempo — PWA e app recebiam duplicado.
Desenho adotado em `NotificationDispatcher.dispatchNotification`:

1. **Slot-gate compartilhado pré-fan-out** (`dispatch:{userId ?? chat ?? phone ??
   "broadcast"}:{actionState}:{title}`, mesmo `claimDispatchSlot` de 30s): claimado
   **antes** de qualquer canal e liberado no `finally`. Duplicado concorrente durante
   o voo é suprimido inteiro (retorno precoce com `fcmResult.suppressed=true` e
   sucessos legados `true`, sem reenviar nada). Não altera retry sequencial: liberado
   ao fim do voo, os claims por canal (liberados em falha de cada canal) seguem
   governando repetições/retry como antes.
2. **Ramo FCM isolado após o WebPush**, ainda dentro do voo: `eventType =
   (actionState ?? "INFO").toLowerCase()`, `detailMessage = payload.message`, só com
   `config.userId`. `try/catch` próprio — throw do sender FCM vira
   `fcmResult = {configured, sentCount: 0, failedCount: 1}` e **nunca** derruba os
   canais do mesmo evento; falha de Telegram/WhatsApp/WebPush nunca impede o ramo.
   Não-configurado honesto (`configured: false`) sem tocar o banco.
3. `sendFcmToUser(userId, input, { skipDeduplication })` ganha opt-out explícito;
   o fan-out repassa `skipDeduplication: !shouldDeduplicate` do config (default
   `false` preserva o comportamento F9A dos chamadores diretos).
4. Resultado **aditivo**: `NotificationDispatchResult.fcmResult?` (ausente sem
   `userId` no config — contratos legados intactos).

Call sites cobertos sem tocar chamadores: o funil único existente
`OrchestratorSyncUseCase.dispatchSafeAlert → dispatchNotification` (config carrega
`userId`) — alertas de tempestade/bateria/troca de fonte/saúde passam a ir também
ao FCM por usuário, quando configurado.

### Hardening da revisão F9B

- **P3a (teto na transferência/revival)** — `push-token.ts`, ramo `existing`:
  transferência de posse (`existing.userId !== userId`) ou revival
  (`existing.revokedAt !== null`) agora contam vaga sob a mesma transação +
  `SELECT … FOR UPDATE` do dono: `count(ativos) >= 10` ⇒ `409 device_limit`
  **sem** atribuir/reativar (registro fica intacto com o dono original).
  Re-registro do próprio token ativo segue idempotente sem consumir vaga.
- **P3b (chaves reservadas do `data`)** — `FcmPushService.sendToUser`: extras do
  chamador são espalhados **antes** das chaves de contrato; `eventType`, `detail` e
  `deepLink` definidos pelo serviço sempre vencem (extras com essas chaves são
  ignorados, demais preservados).

Residual nomeado e **fora do escopo F9C**: F9-P3c (catch de auth ecoa
`authError.message` no 500 de push-token) — não tocado.

### Arquivos alterados (F9C)

Produção: `src/infrastructure/notifications/NotificationDispatcher.ts` (gate +
ramo FCM + `fcmResult` + opt-out no `sendFcmToUser`),
`src/infrastructure/notifications/FcmPushService.ts` (P3b),
`src/pages/api/mobile/devices/push-token.ts` (P3a).
Testes: `src/infrastructure/notifications/__tests__/fanoutFcm.test.ts` (novo, 7),
`fcmDispatcher.test.ts` (+1 P3b), `pushTokenContract.test.ts` (+3 P3a; fake `seed`
ganha `{revoked}`).

### Verificação (números reais)

- Vermelho primeiro: 10 failed | 20 passed nos 3 arquivos (P3a×2, P3b×1, fan-out×7).
- Focados verdes: pushTokenContract (16) + fcmDispatcher (7) + fanoutFcm (7) = 30/30;
  vizinhos WebPushAndAtsNotification (13) + registrationAndPasskey = 19/19.
- Gated `pushTokenRace.it.test.ts` **1×** em Postgres descartável novo
  (`wattflow-f9c-pg`@55444, allowlist loopback+db conferida, schema via
  `migrate diff --from-empty`→`psql`, senha só na sessão): **2/2 passed**; teardown
  completo (container+volume removidos, SQL temporário apagado).
- Suite completa: **775 passed | 14 skipped** (764 + 11 novos); `npx tsc --noEmit` = 0.
- Ambiente das suítes: `DATABASE_URL`/`DIRECT_URL` dummy loopback + `DISABLE_LOCAL_CRON=true`;
  fakes de fetch/web-push/FCM — nenhuma rede externa, nenhum `.env` real.
