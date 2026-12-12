# CTs de caracterização — test-notification e discover (pré-condição M5, F7A)

**Data:** 2026-12-09 · **Branch:** `feat/android-native` (confirmada) · **Executor:** UnitTestEngine
**Missão:** `fase7a-unittest-m5preconds.md` — somente testes novos + este log.
**Zero edição de produção** (conferido: `git status` mostra apenas os 2 arquivos
de teste novos, both handlers sem modificação). Sem commits.

## Rotas reais localizadas

| Rota | Handler real | Método/auth |
|---|---|---|
| `POST /api/test-notification` | `src/pages/api/test-notification.ts:32` (`handleTestNotification`) | POST; sessão cookie/Bearer via `extractUserFromRequest` (`:57`); CSRF via `enforceCsrfProtection` (`:80`); rate-limit IP 10/5min (`:49`) e usuário 5/min (`:89-97`); schema zod `testNotificationPostBodySchema` (`:99`) |
| `POST /api/devices/discover` | `src/pages/api/devices/discover.ts:34` (`handleDiscoverDevices`) | POST; idem sessão (`:60`) e CSRF (`:79`); rate-limit IP 30/min (`:52`) e usuário 20/min (`:88-96`); parse de body ad-hoc (`:99-120`), sem zod |

Ambas existem com esses nomes. (`src/pages/api/push/test.ts` e
`push/send-test.ts` são rotas distintas de push e ficaram fora desta fatia.)
Pré-existência: `discover` já tinha `discoverDevices.test.ts` (6 testes) com
`sessionHelper` **mockado** — ou seja, Bearer/CSRF reais nunca tinham sido
provados através do handler. `test-notification` não tinha teste algum
(0% na auditoria anterior).

## O que foi criado

| Arquivo | Casos | Foco |
|---|---|---|
| `src/pages/api/__tests__/testNotificationContract.test.ts` | **14** | contrato completo via sessionHelper REAL |
| `src/pages/api/__tests__/devicesDiscoverContract.test.ts` | **11** | idem discover + prova de não-escrita/não-auto-seleção |
| `src/pages/api/__tests__/discoverDevices.test.ts` (legado, intocado) | 6 | reexecutado junto como regressão |

Borda mockada (padrão das suítes existentes): `prismaClient`
(usuário/sessão/config em memória), `NotificationDispatcher`,
`decryptAndMigrateConfigurationSecrets` e, no discover, `EcoFlowHttpClient`
(construtor captura credenciais/baseUrl). Reais: `sessionHelper` inteiro
(extração cookie/Bearer, `tokenVersion`, registro `jti`, CSRF por transporte),
`rateLimiter` (resetado entre testes, IPs fictícios únicos por caso), schema
zod, allowlist e value objects de credencial. Nenhum Postgres foi necessário —
nenhum caminho exigiu banco real, então o padrão gated
(`WF_REAL_PG_URL`) não foi usado e os 11 testes gated pré-existentes seguem
pulados como antes. Segredos: só constantes fictícias de teste
(`auth-secret-token-with-32-chars!` etc., mesmo padrão de
`mobileBearerContract.test.ts`).

### Cobertura dos CTs novos por tema

- **Autenticação:** sem credencial → 401 tipado nas duas rotas; cookie web
  válido → passa; **Bearer mobile válido → passa**; Bearer inválido **com**
  cookie válido → 401 sem fallback/downgrade e sem despachar/construir cliente.
- **CSRF/escopo:** cookie válido sem `Origin` → 403
  (`sessionHelper.ts:155-159`) nas duas rotas, com prova de não-efeito
  (dispatcher/construtor EcoFlow nunca chamados); Bearer válido sem `Origin`
  → passa (transporte `bearer` dispensa Origin). Escopo: `findUnique` sempre
  com `{ where: { userId: <id da sessão> } }`; `WEB_PUSH` recebe exatamente
  `{ userId }` da sessão.
- **Payload:** test-notification — canal fora do enum → 400 com a primeira
  issue do zod; token >256 → 400 do schema; TELEGRAM sem token/chat → 400
  "Preencha o Bot Token…"; WHATSAPP idem por simetria de código
  (`test-notification.ts:227-235`, exercitado via chave mascarada). Discover
  sem zod: sem credenciais → 400 "Credenciais da EcoFlow… ausentes"
  (`discover.ts:140-147`).
- **Efeitos que o M5 consome:**
  - *Mascaramento:* respostas nunca contêm token/secret (assert por
    `JSON.stringify` nas duas suítes); segredo mascarado (`••••`, via
    `isUnchangedOrMaskedSecret`, `encryptionHelper.ts:176-181`) ou ausente no
    body cai para o **armazenado descriptografado** (telegram/whatsapp no
    test-notification `:142-150,208-216`; secret EcoFlow no discover
    `:126-134`), com precedência do valor explícito do body quando presente.
  - *Discover sem auto-seleção:* handler só lê config
    (`discover.ts:104-106`); CTs provam que `update/create/upsert` de
    `userConfiguration` nunca são chamados — inclusive com lista vazia
    (200, `count: 0`) e com sucesso cheio. Nada é persistido nem selecionado.
  - *Falha de entrega tipada no corpo:* TELEGRAM recusado →
    HTTP 200 com `success:false` + `errorDetails`
    (`test-notification.ts:177-184`).
  - *Rate limit por usuário (test-notification):* 6ª chamada/minuto → 429
    sem despachar (5 sucessos antes).
  - *Método:* GET → 405 nas duas rotas, antes de auth/efeitos.

## Contrato provado × divergências do plano (achados nomeados)

| ID | Achado (comportamento real provado) | Evidência | Dono sugerido |
|---|---|---|---|
| **A1** | `endpointRegion`/`baseUrl` fora da allowlist no body do discover: o resolver **lança** e o handler responde **500** genérico — não 400 tipado de entrada. Fail-closed correto (cliente nunca é construído p/ host arbitrário; CT prova 0 construções), mas status 500 p/ input do usuário é contrato pobre p/ o app nativo | `ecoflowAllowlist.ts:40` + catch em `discover.ts:184-190`; CT em `devicesDiscoverContract.test.ts` (último caso) | **ApexDev** mapear rejeição da allowlist → 400 no handler; Sentinel valida. Se mudar, atualizar o CT junto |
| **A2** | `test-notification` responde **sempre 200** em sucesso/falha de entrega; o resultado mora no corpo (`success`/`errorDetails`) — plano V7 confirmado | `test-notification.ts:177-184,239-246`; CT "falha de entrega…" | **PixelCraft**: nativo M5 trata pelo corpo, nunca por toast-de-status |
| **A3** | A tela web chama rota **inexistente** `/api/ecoflow/discover-devices`; a real é `POST /api/devices/discover` — plano V2 vigente | `src/pages/settings.tsx:345` vs `discover.ts:34` | **PixelCraft** corrige a web; nativo M5 usa a rota real |
| **A4** | Plano §5.5 descreve escrita de settings como "PATCH ausente=não-toca (P0-4)", mas a certificação M4 §3 registra o contrato vigente como **escrita condicional versionada** (`expectedUpdatedAt`, 409 tipado), não PATCH puro — divergência documental plano↔cert | `plano-app-nativo.md:392` vs `certificacao-m4-certifier.md` §3 (P0-4) | **Certifier** atualiza o plano; ApexDev é a fonte do contrato |
| **A5** | `test-notification` aceita 3 canais (`TELEGRAM`, `WHATSAPP`, `WEB_PUSH`); o plano V7 só menciona telegram/whatsapp. WebPush web ≠ push nativo (FCM é M7) | schema em `apiSchemas.ts` (`channel: z.enum([...])`) + `test-notification.ts:188-199`; CT WEB_PUSH | **PixelCraft**: não prometer WebPush como push do app |
| **A6** | Discover **não tem schema zod**: payload inválido vira 400 genérico de "credenciais ausentes" ou o 500 do A1, sem erros por campo (≠ test-notification, 400 = primeira issue tipada) | `discover.ts:99-120` vs `test-notification.ts:99-110` | **ApexDev** se quiser tipar erros por campo; nativo mapear por status/corpo |

Nenhum achado A1–A6 é bug de segurança novo: Bearer sem fallback, CSRF por
transporte, escopo por `userId` da sessão, máscara→armazenado e
não-persistência do discover comportam-se como desenhado. A1 é o único ponto
em que um CT chegou a "falhar" contra a minha expectativa inicial (fallback
200); ajustei o **teste** para o comportamento real e registrei aqui — produção
intocada, conforme a missão.

## Verificação real (antes/depois)

Ambiente: `DATABASE_URL='postgresql://u:p@127.0.0.1:1/db'` +
`DISABLE_LOCAL_CRON=true` (loopback fictício), do diretório do repo.

| Execução | Arquivos | Passed | Failed | Skipped | Duração | Exit |
|---|---|---|---|---|---|---|
| **Antes** — `npm test` completo | 75 passed \| 2 skipped (77) | **700 passed** | 0 | 11 skipped | 13.06s | 0 |
| Focados novos + legado discover | 3 passed (3) | **31 passed** (14 + 11 + 6) | 0 | 0 | 0.95s | 0 |
| **Depois** — `npm test` completo | 77 passed \| 2 skipped (79) | **725 passed** | 0 | 11 skipped | 13.41s | 0 |
| `npx tsc --noEmit` | — | — | — | — | — | **0** |

Delta exato: **+2 arquivos, +25 testes** (14 + 11), zero regressões; os
11 skipped gated permanecem intactos. Tempos dos arquivos novos na rodada
focada: `testNotificationContract` 56ms, `devicesDiscoverContract` 30ms,
legado 10ms. O `stderr` com `Região de endpoint EcoFlow inválida` na rodada
focada é o log esperado do caso A1 (caminho de erro simulado), com teste verde.

## Limites

- Mocks na borda (Prisma/dispatcher/EcoFlow/decrypt): o CT prova o contrato
  HTTP/auth/CSRF/máscara/escopo, não a entrega real a Telegram/WhatsApp/EcoFlow
  (proibida nesta missão) nem comportamento sob Postgres real.
- Rate-limit por IP não exercitado (IPs fictícios únicos por caso isolam o
  limite); limite por usuário exercitado só no test-notification
  (o helper em si já tem suíte própria).
- O caminho `500` de erro de autenticação/configuração
  (`test-notification.ts:58-69`, `discover.ts:61-69`) não foi exercitado
  (exigiria quebrar o `extractUserFromRequest` real).
- A suíte completa foi medida antes e depois nesta sessão; fatias paralelas
  no mesmo repo podem mover os totais absolutos — o delta atribuível a esta
  missão é exatamente +2 arquivos/+25 testes.

## Veredito

Pré-condição de CTs do M5 **atendida no eixo web**: `test-notification`
(14 CTs, antes 0 testes) e `POST /api/devices/discover` (11 CTs novos com
Bearer/CSRF reais + 6 legados) caracterizados e verdes, com o contrato real
provado acima e as divergências A1–A6 nomeadas com donos para as fatias de
implementação do M5. Nenhuma edição de produção foi feita ou é requerida
pelos CTs para seguirem verdes.
