# F8A — Backend M6: V9 (200-sem-revogar → 501) + freeze sessões/perfil + fix web W-1

Branch: `feat/android-native` (confirmada). Escopo: backend web + CTs + a correção pontual W-1 em
`src/pages/settings.tsx`. Sem `android/`, sem redesign da página de settings, sem commits.

Baseline medido antes das edições: **732 passed + 12 skipped** (79/82 arquivos), idêntico ao pós-M5.
Suíte depois: **739 passed + 12 skipped** (80/83 arquivos), **0 falhas**. Focados M6: **62/62**
(8 arquivos). `npx tsc --noEmit`: **0 erros**. Delta: +7 testes (2 V9 novos em arquivo novo,
2 sessões 404/não-vazamento, 2 SETUP, 1 W-1), +1 arquivo de teste.

## 1) V9/AL-05 — "200 sem revogar" localizado, caracterizado, corrigido para 501

**Alvo real localizado com evidência arquivo:linha** (não era passkey — `passkey.ts` é implementação
real GET/POST/DELETE de credenciais web, intocado):

- `src/infrastructure/auth/sessionRegistry.ts:206-218` — `revokeSessionById` retorna `"unsupported"`
  quando o delegate `session` não tem `findFirst`/`update` funcionais; `:248-250` —
  `revokeOtherSessions` retorna `null` quando falta `updateMany`.
- `src/pages/api/auth/sessions/[id].ts` (antes do fix): o handler tratava `is_current` (400) e
  `not_found` (404) e **caía no 200 genérico** `"Sessão revogada com sucesso."` também para
  `"unsupported"` — sucesso sem revogar nada (AL-05 da auditoria de inventário).
- `src/pages/api/auth/sessions/index.ts` (antes do fix): `revokedCount ?? 0` respondia
  `200 "Sessões secundárias revogadas…"` com count 0 quando o registry estava unsupported.

**Caracterização primeiro** (ordem da missão): CT novo
`src/pages/api/auth/__tests__/sessionRevokeUnsupported.test.ts` com delegate sem
`findFirst`/`updateMany` afirmou o comportamento atual — DELETE `/:id` → 200 "revogada com sucesso" e
DELETE `/` → 200 `revokedCount:0` — **verde antes do fix** (2/2), provando o 200-sem-revogar.

**Correção na fronteira** (somente nos handlers; registry intocado):

- `[id].ts`: outcome `"unsupported"` → `501 {success:false, error:"session_revoke_unsupported",
  message:"Revogação de sessão não suportada pelo servidor neste momento."}`.
- `index.ts` (DELETE): `revokedCount === null` → mesmo `501 {error:"session_revoke_unsupported"}`.
- O CT foi virado para o contrato final (501 tipado nos dois DELETEs; mensagem já não afirma
  revogação) e fechou **verde** junto dos vizinhos obrigatórios: `sessionRevokeUnsupported` (2),
  `sessionsApi` (6), `sessionRevocation` (5), `mobileRefreshFlow` e `mobileBearerContract` —
  **35/35 sem regressão** (refresh tokenizado MJ-1 intacto: logout-device e refresh não passam por
  estes handlers e nenhum teste deles mudou).

## 2) Sessões — freeze do contrato (M6 consome exatamente isto)

Extração de sessão aceita cookie web **ou** Bearer mobile (mesmo `sessionHelper`); os CTs de sessão
usam cookie e os de Bearer cobrem a extração compartilhada. Token/jti **nunca** aparecem no payload
(provado por CT novo: o corpo serializado do GET não contém o jti atual nem a substring `token`).

- **GET /api/auth/sessions** → `200 {success:true, message, data:{sessions:[{id, userAgent, ip,
  createdAt, lastSeenAt, expiresAt, isCurrent}]}}` (registry `listActiveSessions`; datas ISO;
  `ip`/`userAgent` podem ser `null`; sessão com `expiresAt` vencida é excluída da lista).
- **DELETE /api/auth/sessions/:id** (exige CSRF no transporte cookie):
  - **atual** → `400 {success:false, message:"Use o logout para encerrar a sessão atual."}`;
  - **outra sessão sua** → `200 {success:true, message:"Sessão revogada com sucesso."}` (a revogação
    marca `revokedAt` e, best-effort, revoga a família mobile do mesmo jti — R1-01);
  - **inexistente, já revogada ou de outro usuário** → `404 {success:false, message:"Sessão não
    encontrada ou já revogada."}` (indistinguíveis de propósito: a busca é escopada por
    `{id, userId, revokedAt:null}` — sem vazar existência alheia);
  - **registry unsupported** → `501 {error:"session_revoke_unsupported"}` (§1).
  - As três distinções são asseridas em CT: 400-atual e 200-outra já existiam em `sessionsApi.test.ts`;
    **404 tipado e não-vazamento de jti/token foram adicionados nesta fatia** (2 casos).
- **DELETE /api/auth/sessions** (revogar todas as outras): `200 data:{revokedCount}` preservando a
  atual (e as famílias mobile alheias, best-effort) — **conforme documentado, sem endpoint novo**;
  unsupported → `501` (§1). `logout-device` do contrato MJ-1 **não** passa por aqui e segue intacto.

## 3) Perfil e 2FA — freeze (caracterização; nenhuma mudança de contrato)

- **GET /api/auth/profile** → `200 data:{id, email, fullName, twoFactorEnabled, createdAt,
  passkeysCount, passkeys:[{id,name,createdAt,lastUsedAt}]}`.
- **PATCH /api/auth/profile** (CSRF no cookie; rate-limit 5/15min por IP+usuário):
  - trocar **email exige a senha atual**: sem `currentPassword` → `400`; senha errada → `401`
    (tipados por `message`); nos dois casos **nada é persistido** (`update` nunca chamado) —
    provado pelo CT existente `sessionRevocation.test.ts:218-275`, que segue verde como regressão.
  - email já em uso por outra conta → `409`; sucesso → `200` com novo `fullName/email`, sessões
    web anteriores invalidadas (`tokenVersion++`) e cookie de sessão rotacionado.
- **POST /api/auth/change-password**: apenas regressão (CTs existentes verdes; nenhuma mudança).
- **POST /api/auth/2fa** — fluxos que a tela M6 consome, agora todos com CT:
  - `SETUP` (**caracterizado nesta fatia**, era o único sem cobertura): gera segredo TOTP, persiste
    **pendente cifrado** (`pendingTwoFactorSecret` `enc:v1:…`, nunca em claro) e responde
    `200 data:{secret, otpauthUrl, qrCodeDataUrl, twoFactorEnabled:false}`; com 2FA já ativo →
    `409` sem persistir (`twoFactorFlow.test.ts`, bloco SETUP novo, 2 casos).
  - `VERIFY_AND_ENABLE`: CTs existentes (senha atual válida obrigatória, código TOTP, estado
    pendente) — regressão verde; ativa sem incrementar `tokenVersion` (D1 preservado).
  - `DISABLE`: CT existente em `mobileRefreshFlow.test.ts` (exige senha atual) — regressão verde.

## 4) W-1 (web) — tela de settings lê `devices` na raiz, no mesmo diff do teste de gate

Bug: `src/pages/settings.tsx` lia `json.data.devices` com guarda `json.success && json.data`, mas
`POST /api/devices/discover` responde `devices`/`count` na **raiz** (sem campo `data`) — todo
sucesso de descoberta caía no ramo de erro na tela web.

Correção mínima (5 inserções/3 deleções no arquivo, sobre a linha A3 pendente que segue intacta —
URL `/api/devices/discover` preservada no mesmo diff):

```tsx
const devices: DiscoveredDeviceItem[] = Array.isArray(json.devices) ? json.devices : [];
if (json.success) { /* bloco histórico de seleção automática preservado sem alteração */ }
```

O ramo de erro (`json.success === false`, incluindo o 400 tipado `invalid_endpoint_region` da
F7C) continua caindo na mensagem de falha já existente (`json.message`). Nenhum redesign da página:
o bloco pós-descoberta (auto-seleção legada A3, badge, toast) não foi tocado.

Teste de gate no **mesmo diff**: caso nomeado `W-1 (F8A)` em `devicesDiscoverContract.test.ts`
(elo que faltava — os casos anteriores asseveravam o shape do handler, não o consumo pela web):
sucesso com `devices`/`count` na raiz e `data === undefined`; endpoint inválido com
`400 {error:"invalid_endpoint_region", devices:[], count:0}` também na raiz.

## 5) Verificação real (antes/depois)

Ambiente: `DATABASE_URL`/`DIRECT_URL` dummy loopback + `DISABLE_LOCAL_CRON=true` (nunca `.env` real;
nenhum Postgres real foi necessário nesta fatia — os mocks de prisma dos CTs bastam).

| Execução | Resultado |
| :--- | :--- |
| Suíte completa **antes** | 732 passed + 12 skipped (79/82 arquivos) |
| Caracterização V9 (comportamento atual) | 2/2 verde afirmando 200-sem-revogar |
| Focados M6 (8 arquivos: sessionsApi, sessionRevokeUnsupported, sessionRevocation, mobileRefreshFlow, mobileBearerContract, twoFactorFlow, devicesDiscoverContract, discoverDevices) | **62/62 passed** |
| Suíte completa **depois** | **739 passed + 12 skipped** (80/83 arquivos), 0 falhas |
| `npx tsc --noEmit` (inclui `settings.tsx`) | **0 erros** |

Residuais: nenhum de V9/W-1. `passkey.ts` segue fora desta fatia (implementação real existente; a
tela M6 apenas oculta a seção — decisão de UI do plano, dono PixelCraft). Backlog anterior
(A6 zod no discover; N1/N3/N4/N5/N6 do review F6C) inalterado.

## 6) Arquivos tocados (diff final)

Produção (3): `src/pages/api/auth/sessions/[id].ts` (V9 501),
`src/pages/api/auth/sessions/index.ts` (V9 501), `src/pages/settings.tsx` (W-1, sobre a linha A3
pendente preservada).

Testes: `src/pages/api/auth/__tests__/sessionRevokeUnsupported.test.ts` (novo, 2 casos),
`src/pages/api/auth/__tests__/sessionsApi.test.ts` (+2 casos 404/não-vazamento),
`src/pages/api/auth/__tests__/twoFactorFlow.test.ts` (+2 casos SETUP),
`src/pages/api/__tests__/devicesDiscoverContract.test.ts` (+1 caso W-1).

Doc: este log (`docs/android-native/impl-m6-backend.md`, novo). Sem commits, sem `android/`, sem
`.env` real, sem redes externas (todos os CTs com mocks no padrão do repo).

## 7) Apêndice F8K — `error:"invalid_current_password"` aditivo nos ramos de credencial errada

Motivação (smoke F8I): senha errada em PATCH perfil / VERIFY / DISABLE respondia 401 sem código —
o `TokenAuthenticator` do app amplificava cada toque em ×4 POSTs (refresh+replay) e queimava o
limiter. O cliente agora distingue "401 credencial errada" de "401 sessão expirada" **sem parse de
mensagem**: campo `error` machine-readable, status e `message` **idênticos** aos atuais.

Ramos que receberam `error: "invalid_current_password"` (somente o campo novo; nenhum outro byte muda):

| Handler | Ramo | Status antes/depois | Linha do diff |
| :--- | :--- | :--- | :--- |
| `PATCH /api/auth/profile` | senha atual incorreta (troca de e-mail) | 401 → 401 | `profile.ts` (+campo na interface e no json) |
| `POST /api/auth/2fa` VERIFY_AND_ENABLE | senha atual incorreta | 401 → 401 | `2fa.ts` ramo VERIFY |
| `POST /api/auth/2fa` DISABLE | senha atual incorreta | 401 → 401 | `2fa.ts` ramo DISABLE |
| `POST /api/auth/change-password` | senha atual incorreta | **400 → 400** (medido no smoke; mantido) | `change-password.ts` |

Não tocados de propósito: os **401 de sessão expirada** ("Usuário não autenticado.") dos mesmos
handlers **não** ganham o código — o authenticator continua renovando sessão neles. Também sem o
código: senha **ausente** (400 de validação em profile/2FA — ausência ≠ incorreta) e demais erros.

CTs (vermelho→verde: 4 falhas exatas nos quatro ramos antes do fix; 13 verdes incluindo as ausências):

- `sessionRevocation.test.ts`: asserções de `error`+`message` no caso existente de senha errada do
  PATCH e ausência no 400 de senha ausente; casos novos — PATCH sem sessão (401 sem código),
  change-password senha errada (400 tipado, `update` não chamado) e change-password sem sessão
  (401 sem código).
- `twoFactorFlow.test.ts`: asserção de `error` no caso existente de VERIFY com senha errada; describe
  novo DISABLE — senha errada → 401 tipado sem persistir; POST 2FA sem sessão → 401 sem código.
- Regressão: focados de auth (6 arquivos) **49/49**; suíte completa **744 passed + 12 skipped**
  (baseline F8A: 739 + 12; +5 its novos); `tsc` **0 erros**. Diff de produção puramente aditivo:
  3 arquivos, **+15/−0 linhas** (interfaces `error?:string` + um campo por ramo).

Contrato para a fatia seguinte (PixelCraft, fora deste escopo): com
`error === "invalid_current_password"`, o `TokenAuthenticator` do app pula refresh+replay — a prova
de contagem de requisições vem nos CTs Android.
