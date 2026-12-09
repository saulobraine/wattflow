# Revisão Sentinel — backend M7 Fase 0 (F9A: MobileDevice + push-token + dispatcher FCM + freeze de registro) — F9B

- **Base:** `feat/android-native` (confirmada); baseline 744+12 → **764 passed + 14 skipped**.
- **Método:** leitura linha a linha (schema/migration, handler, dispatcher, schemas, CTs) + reexecução própria: focados **38/38**, gated de corridas **2/2 ×2** em container descartável próprio (`wattflow-f9b-pg`/55447; schema via `migrate diff`→`psql`, sem `db push`; índices conferidos via `pg_indexes`; teardown container+volume+SQL temporário), suíte **764+14**, `tsc` exit 0. Nota de método: a primeira suíte completa desta revisão saiu com 4 arquivos gated falhando porque `WF_REAL_PG_URL` vazou da sessão do gated para um container já derrubado — reexecução limpa sem a env: **764+14, exit 0** (a falha era do meu harness, não da fatia).

## Veredito: [APROVADO COM AJUSTES] — zero bloqueios

**Liberação: cliente push do PixelCraft sobre o contrato congelado LIBERADO; commits do lote M7 LIBERADOS.** A fiação do fan-out automático é fatia de integração nomeada (§6), não bloqueia o cliente.

---

## 1. Modelo/migration: CONFIRMADO

- `MobileDevice` fiel entre schema e migration gerada por `migrate diff` (padrão SEN-44): `tokenHash @unique` → `mobile_devices_tokenHash_key`, FK `onDelete: Cascade`, `@@index([userId])` → `mobile_devices_userId_idx` — os três conferidos em `pg_indexes` no meu container.
- Token em claro nunca persiste nem ecoa: persiste-se `SHA-256(token)` + `encryptSecret(token)`; o CT assevera hash + forma cifrada (`enc:v1:`) e ausência do claro na resposta; o handler não loga token/corpo (só `console.error` genérico com o erro em falha interna, `:246`).
- Entrypoint/`db push` coerente sem script tocado (schema é a fonte; a migration é aditiva de tabela nova — sem risco de duplicados pré-existentes, diferente do SEN-44).

## 2. Posse B-10 e fronteiras do POST: CONFIRMADO

- `userId` só da sessão validada (`extractSessionWithMetaFromRequest` — cookie **ou** Bearer, CSRF por transporte como nos demais handlers); sem sessão ⇒ **401 sem upsert anônimo** (`push-token.ts:98-101`).
- Corpo com `userId` (≠ `undefined`, incluído `null`) ⇒ **400 `user_id_not_allowed`** em `:112-119`, **antes** de rate-limit, parse e qualquer escrita — vale para POST e DELETE.
- Campos inválidos ⇒ 400 tipado `invalid_push_registration` com a primeira issue do zod; schemas com trim/limites (token ≤4096, deviceId ≤128, platform ≤32, appVersion ≤32).
- **Rate-limit antes da escrita:** IP 30/h (`push-register:ip:{ip}`) e usuário 10/h (`push-register:user:{id}`) via `checkRateLimit` existente, aplicados em `:134-152` antes do parse e da transação — chaves exatamente as do freeze.

## 3. Atomicidade do teto e da transferência: CONFIRMADO

- `$transaction` interativa com `SELECT … FOR UPDATE` na linha do usuário (`:173`) serializando a contagem do teto por usuário; leitura do token existente, contagem de ativos e create/update sob o mesmo lock.
- Corrida de transferência (dois donos, mesmo `tokenHash`): o perdedor toma P2002 e a segunda tentativa cai no ramo de update — sem 500 cru (padrão SEN-44, `:212-223`).
- **Gated reexecutado por mim 2/2 ×2:** transferência simultânea ⇒ exatamente 1 linha, dono ∈ {A,B}, ambos 200; teto concorrente (9 + 2 POSTs) ⇒ exatamente 10 com par `[200, 409]` e corpo `device_limit` — os índices únicos conferidos antes das corridas.
- Upsert de token existente não conta no teto (ramo `existing` antes da contagem, `:176-191`).
- **Residual P3 (teto × transferência/revival):** o ramo `existing` não reconta o teto quando a posse migra **para** um usuário já no limite (ou quando um token revogado do próprio usuário é reativado estando no limite) — o invariante “máx. 10 ativos” pode ser excedido por 1 via transferência/revival, nunca via criação. Exige o token físico do aparelho; impacto é soft-limit anti-abuso, não isolamento. Sugestão de uma guarda no ramo `existing` quando `existing.userId !== userId || existing.revokedAt != null`: contar antes de atribuir/reativar. Não bloqueia (freeze atual manda não contar upsert existente; registrar como ajuste de hardening).

## 4. DELETE indistinguível: CONFIRMADO

- Revogação lógica escopada `{tokenHash, userId, revokedAt:null}` via `updateMany` (`:272-275`): próprio ativo → 200; outro usuário / inexistente / já revogado → **404 idêntico** com o registro alheio intacto (CT assevera as duas pontas). Fronteiras 401/400 (`user_id_not_allowed`, token ausente tipado) iguais às do POST, antes da query.

## 5. Dispatcher por usuário: CONFIRMADO

- **Sem broadcast por construção:** a única API é `sendToUser`/`sendFcmToUser(userId, …)` resolvendo só `MobileDevice` do usuário com `revokedAt=null`; `userId` vazio (após trim) é erro explícito nos dois níveis (`FcmPushService.ts:229-231`, `NotificationDispatcher.ts` ramo FCM). Busca por caminho sem usuário: nenhum.
- **Payload:** `notification.title="WattFlow"` genérico + `data{eventType, detail, deepLink:"wattflow://<eventType>"}` (+extras); o token decifrado existe só em memória por aparelho, nunca logado (o `console.error` de rede registra só a mensagem do erro, `:182-185`).
- **`UNREGISTERED` ⇒ revoga só aquele registro** (`update` por `id` com `revokedAt=now`, `revokedCount++`, os demais seguem — CT dedicado).
- **Não configurado honesto:** sem `FCM_SERVICE_ACCOUNT_JSON` (ou JSON inválido/incompleto) → `{configured:false, sentCount:0}` sem construir o sender real nem resolver dispositivos; nenhum valor de credencial no diff/log (só o nome da env). Sender real (JWT RS256 + cache de access token com skew, timeout 8s, `network_error` contado como falha) só é construído com conta válida.
- **Dedupe 30s (SEN-38):** `claimDispatchSlot("fcm:{userId}:{eventType}:{detail}")` antes de enviar; repetição ⇒ `{suppressed:true, sentCount:0}` **sem segunda chamada ao sender** (CT conta chamadas do fake); `sentCount==0` libera a chave (mesma semântica dos demais canais).
- Observação P3: os `data` extras do chamador são espalhados **por último** (`FcmPushService.ts:262`) e podem sobrescrever `eventType`/`detail`/`deepLink` — hoje sem chamadores externos; na fatia de fiação, espalhar antes das chaves de contrato ou filtrar as reservadas.

## 6. Julgamento explícito — fiação automática do fan-out de alertas

**Decisão: fatia de integração nomeada, NÃO bloqueia o cliente push.** Dono: **ApexDev (backend)**. Prazo: **antes de qualquer declaração de “push funcionando ponta a ponta”** (release notes M7 / DoD da certificação), e pode andar em paralelo às telas do PixelCraft.

Razões: (i) o contrato de que o cliente depende — registro (POST/DELETE), teto, payload (`title`/`data`/`deepLink`) e dedupe — está congelado e provado por CT/gated nesta revisão; (ii) a API `sendFcmToUser` é aditiva e estável, então ligar os eventos existentes (storm/bateria/troca de fonte/saúde) ao fan-out não muda contrato nenhum; (iii) o slot de dedupe é compartilhado com os canais atuais, e a fiação precisa deliberar o fail-open/closed entre canais — decisão de integração, não de contrato. O que fica vedado até lá: **afirmar entrega push em runtime** — o micro-smoke do cliente deve validar registro/exibição com o sender fake ou com conta de serviço de teste, não com promessa de fan-out.

## 7. Freeze de registro: CONFIRMADO (sem mudança de produção)

- Handlers de register fora do diff (nenhuma linha de produção tocada nesta parte).
- Flag desligada/ausente ⇒ **403 como primeira checagem, sem abrir a transação de criação** (CT existente); **duplicado ⇒ 409 sem transação** (CT novo `registrationAndPasskey` +1, verde); senha <12 ⇒ 400 por CT existente.
- Sucesso 201 + cookie web e `mobileSession` aditivo só com família persistida (fail-closed herdado, inalterado) — regressão dos focados verde.

## 8. Reexecução própria: CONFIRMADA

| Verificação | Declarado | Observado |
| :--- | :--- | :--- |
| Focados F9A (pushToken 13 + fcmDispatcher 6 + registration 6 + WebPushAndAts 13) | 38/38 | **38/38** |
| Gated corridas (container próprio) | 2/2 ×2 | **2/2 ×2** (índices conferidos; teardown completo) |
| Suíte completa | 764 passed + 14 skipped | **764 passed + 14 skipped, exit 0** (reexecução limpa sem env vazada) |
| `tsc --noEmit` | 0 erros | **exit 0** |

## 9. Higiene/anti-clobber: CONFIRMADO

- `android/` intocado pelo F9A (status vazio neste review); nenhum valor de credencial FCM no diff/log — só o **nome** `FCM_SERVICE_ACCOUNT_JSON`; sender fake injetado nos testes, sem rede.
- Deltas restritos aos arquivos declarados (schema+migration, handler novo, `FcmPushService` novo, ramo no dispatcher, +2 schemas, 4 arquivos de teste).

## Ajustes/residuais nomeados (nenhum bloqueia cliente ou commits)

| ID | Sev. | Item |
| :--- | :--- | :--- |
| F9-P3a | P3 | Teto não recontado na transferência-para-usuário-cheio nem no revival de revogado — guarda sugerida no ramo `existing` (§3). |
| F9-P3b | P3 | `data` extras espalhados por último podem sobrescrever chaves de contrato — filtrar na fatia de fiação (§5). |
| F9-P3c | P3 | O `catch` de auth ecoa `authError.message` no corpo 500 (`push-token.ts:92`) — padrão pré-existente do repo; mensagem estática seria mais consistente com os handlers vizinhos. |
| FANOUT | integração | **Fiação automática do fan-out de alertas ao `sendFcmToUser`** — dono ApexDev (backend), prazo: antes de declarar push ponta a ponta (§6). Não bloqueia o cliente. |

## Síntese

| Item | Resultado |
| :--- | :--- |
| 1. Modelo/migration fiéis; claro nunca persistido/ecoado/logado | Confirmado (índices em `pg_indexes` no meu container) |
| 2. Posse B-10 (401 sem upsert anônimo; `user_id_not_allowed` antes de persistir; rate-limit antes da escrita) | Confirmado |
| 3. Atomicidade (FOR UPDATE + P2002→update; gated 2/2 ×2 meu) | Confirmado (residual P3a de teto na transferência) |
| 4. DELETE indistinguível escopado | Confirmado |
| 5. Dispatcher sem broadcast, payload genérico, UNREGISTERED pontual, dedupe sem 2ª chamada, não-configurado honesto | Confirmado |
| 6. Freeze registro (403/409 sem transação; produção intocada) | Confirmado |
| 7–8. Reexecução/higiene | 38/38 focados, gated 2/2 ×2, 764+14, tsc 0; `android/` intocado, sem credencial no diff |

**[APROVADO COM AJUSTES]** — liberar o cliente push do PixelCraft sobre o contrato congelado (registro + payload + dedupe) e os commits do lote M7 como estão; registrar a **fiação do fan-out como fatia de integração do ApexDev com prazo pré-release** (vedado declarar push ponta a ponta até lá) e os residuais P3a/P3b/P3c como hardening nomeado.
