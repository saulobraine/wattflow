# Impl A1 — Contrato de backend mobile (Bearer dual)

> Log da fatia A1 (somente backend web). Nenhum código Android foi escrito.
> Nenhum commit foi feito (GitOps comita após revisão do Sentinel).
> Nenhum segredo real é reproduzido neste documento — todos os exemplos são fictícios.

## 0. Branch confirmada e método

Comando executado no terminal (shell escalado, porque o usuário do sandbox não é o dono do repositório e o `git` recusou por *dubious ownership*):

```text
git -C G:\projetos\wattflow branch --show-current
feat/android-native
```

Resultado: **`feat/android-native`** (confirmado com saída real antes de qualquer edição).

Segurança desta fatia: sem leitura da nota de credenciais de produção, sem `.env` real como fonte de testes, sem chamadas a serviços/EcoFlow reais. Testes Vitest com mocks/fakes em memória e `DATABASE_URL` fictícia de loopback no ambiente do shell. `prisma generate` foi executado apenas para validar o schema e regenerar o client em `node_modules` (não versionado); **nenhum** `prisma push`/`migrate` foi executado (ver Desvio D1).

## Parte 1 (documental, antes do código) — PulseDesign no plano

`docs/android-native/plano-app-nativo.md` teve o texto normativo corrigido e a rastreabilidade registrada no Apêndice B.4:

- **B1:** banner BYOK do M1 virou status informativo não-navegável (sem botão); destino decidido no plano, CTA só no M5 (§5.0, §5.1, §10.1).
- **B2:** M3 com load-failure bloqueando Salvar, sem defaults editáveis; caso **N20-load** no aceite (§5.3).
- **B3:** biometria removida do M1 (sessão Keystore pura), entregue no M6 (§5.1, §2.5).
- **A1–A8 incorporados:** storm/sync ausentes do glance M1, loading em camadas, estados de Sessões, confirmação ao trocar estação, entrada do kiosk, M7 com entradas próprias, ownership §9.1 ratificado, waiver do M2 expira no M2 + remissivo PDF §1.1→D-10/§6.6.

## 1. Arquivos alterados (13 modificados + 5 novos de código/teste)

Modificados:

| Arquivo | O que mudou |
|---|---|
| `prisma/schema.prisma` | Novo modelo `MobileSessionFamily` (+ relação em `User`) |
| `src/domain/services/AuthenticationTokenService.ts` | Escopos `mobile_access`/`mobile_refresh`, criação/inspeção Bearer |
| `src/infrastructure/auth/sessionHelper.ts` | Extração Bearer dual, `transport` no meta, CSRF transporte-aware, `hasBearerAuthorization`/`hasBearerSessionToken` |
| `src/infrastructure/auth/mobileSessionHelper.ts` | **Novo** — emissão/rotação/graça/reuse/revogação de famílias |
| `src/pages/api/auth/login.ts` | Emite `mobileSession` aditivo + `rememberMeEffective` |
| `src/pages/api/auth/login-2fa.ts` | Idem, com `rememberMe` do corpo da etapa 2 |
| `src/pages/api/auth/register.ts` | Emite `mobileSession` (rememberMe=true/30d) |
| `src/pages/api/auth/refresh.ts` | **Novo** — `POST /api/auth/refresh` com rotação atômica |
| `src/pages/api/auth/logout-device.ts` | **Novo** — `POST /api/auth/logout-device` por dispositivo |
| `src/pages/api/auth/me.ts` | B-05 (Bearer inválido ⇒ 401), campos Bearer, sliding só cookie |
| `src/pages/api/auth/logout.ts` | B-03: extrai antes do CSRF e passa o transporte (semântica web preservada) |
| `src/pages/api/auth/sessions/index.ts` | CSRF com `sessionMeta.transport` |
| `src/pages/api/auth/sessions/[id].ts` | B-03: extrai antes do CSRF e passa o transporte |
| `src/pages/api/auth/2fa.ts` | CSRF por transporte; VERIFY/DISABLE reemitem par mobile da família (A-08) |
| `src/pages/api/sync.ts` | B-04: gate por presença de credencial (cookie **ou** Bearer de sessão) no POST |
| `src/pages/api/dashboard-status.ts` | B-05: Bearer inválido ⇒ 401 |
| `docs/android-native/plano-app-nativo.md` | Parte 1 (PulseDesign) — ver seção acima |

Novos testes:

| Arquivo | Casos |
|---|---|
| `src/infrastructure/auth/__tests__/mobileBearerContract.test.ts` | 8 — extração Bearer/cookie, sem fallback, escopo errado, Bearer vence cookie alheio, CSRF por transporte |
| `src/pages/api/auth/__tests__/mobileRefreshFlow.test.ts` | 10 — login par, rotação+graça+reuse, ancestral reuse, escopo trocado no refresh, logout-device (isolamento/CSRF/501), login-2fa 1d, `/me` expirado, rate-limit 429 |

## 2. Contrato final endpoint a endpoint

Base: token HMAC existente (`AuthenticationTokenService`), **sem JWT novo**. Escopos aceitos como Bearer de acesso: `session` (web, H1) e `mobile_access` (20 min). `mobile_refresh` **nunca** é aceito como Bearer de acesso (401).

### 2.1 `POST /api/auth/login`
Corpo inalterado (`{email,password,rememberMe?}`). Resposta de sucesso **sem 2FA** ganha campos aditivos; o `Set-Cookie` web continua idêntico.

```json
// request (fictício)
{ "email": "pessoa@exemplo.com", "password": "********", "rememberMe": true }

// response 200 (fictício; tokens truncados)
{
  "success": true,
  "requiresTwoFactor": false,
  "message": "Autenticação realizada com sucesso.",
  "rememberMeEffective": true,
  "mobileSession": {
    "accessToken": "eyJ…(fictício)….assinatura",
    "accessExpiresAt": "2026-12-09T12:20:00.000Z",
    "refreshToken": "eyJ…(fictício)….assinatura",
    "refreshExpiresAt": "2027-01-08T12:00:00.000Z",
    "tokenType": "Bearer"
  },
  "user": { "id": "usr-ficticio", "email": "pessoa@exemplo.com", "fullName": "Pessoa" }
}
```

Ramo 2FA (`{requiresTwoFactor:true, challengeToken}`) **não emite par** (inalterado). Se a fronteira mobile estiver indisponível (delegate ausente/pré-migração), `mobileSession` é omitido e o login web segue normal (Desvio D1).

### 2.2 `POST /api/auth/login-2fa`
Corpo inalterado (`{challengeToken, token, rememberMe?}`). Sucesso emite o mesmo par, com a duração do `rememberMe` **desta etapa** (30d se `true`/ausente; 1d se `false`) — o cliente nativo deve repetir a mesma escolha nas duas etapas (Desvio D10). Anti-replay de TOTP/challenge inalterado (reuso ⇒ 401).

### 2.3 `POST /api/auth/register`
Sucesso `201` ganha `mobileSession` (rememberMe=true ⇒ refresh 30d), além do cookie atual. Gate `ALLOW_PUBLIC_REGISTRATION` inalterado.

### 2.4 `POST /api/auth/refresh` (novo)
Troca o refresh **no corpo** (nunca via `Authorization`) por par novo rotacionado.

```json
// request
{ "refreshToken": "eyJ…(fictício)….assinatura" }

// response 200
{
  "success": true,
  "message": "Sessão mobile renovada com sucesso.",
  "mobileSession": { "accessToken": "…", "accessExpiresAt": "…", "refreshToken": "…(novo)…", "refreshExpiresAt": "…", "tokenType": "Bearer" }
}
```

Regras: (`401 {success:false, error:"invalid_refresh_token"}` para token/escopo/expiração/família revogada/`tokenVersion` divergente; `401 {error:"refresh_token_reused"}` para reuse fora da tolerância, com revogação da família; `429` com `Retry-After` ao exceder **30 refresh/15min por família** ou **120/15min por IP**; `405` não-POST.)

- Rotação normal: `updateMany` condicional em `id + currentRefreshHash + revokedAt=null` (só um vencedor em corrida). O apresentado vira **predecessor** com graça de **60s, um uso**.
- Tolerância B-02: reapresentar o predecessor dentro da graça, **uma vez**, devolve o **sucessor corrente** (access novo + refresh corrente decifrado do armazenamento cifrado) **sem rotacionar de novo** e **sem revogar**.
- Reuse: ancestral consumido, predecessor reusado pela 2ª vez ou fora da janela ⇒ **revoga família inteira** (tabela + linha `Session` mobile) e responde `refresh_token_reused`.
- TTL rolling: cada refresh novo vale 30d/1d cheios a partir da emissão (A-07).

### 2.5 `POST /api/auth/logout-device` (novo)
Revoga **só** a sessão/família atual — sem `tokenVersion++` global. Aceita Bearer validado (sem `Origin`) ou cookie (com CSRF). Corpo vazio ou `{deviceId}` opcional (ignorado nesta fatia; o desregistro FCM entra com a Fase 0 — Desvio D4).

```json
// response 200
{ "success": true, "scope": "current_session", "message": "Sessão encerrada neste dispositivo." }
// 401 sem credencial válida · 403 CSRF no transporte cookie
// 501 { "error": "legacy_session_without_jti" } para sessão legada sem jti
// 500 se a revogação no banco falhar (nunca sucesso fingido)
```

### 2.6 `GET /api/auth/me`
- Bearer válido: `{isAuthenticated:true, user:{…}, authTransport:"bearer", mobileExpiresAt:"…"}`. Sliding de cookie **não** é aplicado ao transporte Bearer.
- `Authorization` presente e inválido/expirado: **`401` `{isAuthenticated:false, message:"Credencial Bearer inválida ou expirada."}`** (B-05).
- Sem nenhuma credencial: `200 {isAuthenticated:false}` **inalterado**. Cookie web + sliding: inalterados.

### 2.7 Rotas existentes via helper central
- Toda rota que usa `extractUserFromRequest`/`extractSessionWithMetaFromRequest` aceita `Authorization: Bearer` (escopos `session`/`mobile_access`) com as mesmas checagens de HMAC, `tokenVersion` no DB e `Session`/`jti`. Bearer inválido ⇒ `null` (401 na rota) **sem cair para o cookie**.
- CSRF: mutações via Bearer **validado** dispensam `Origin` (o transporte validado é registrado pela extração por requisição e/ou passado via `sessionMeta.transport`); mutações via cookie **continuam** exigindo Origin==Host + Sec-Fetch. Corrigidos explicitamente: `logout` e `sessions/[id]` (extrair antes do CSRF — B-03), `sessions` DELETE, `2fa`, `sync`. Os demais handlers mutantes herdam pelo registro da extração.
- `POST /api/auth/2fa`: VERIFY_AND_ENABLE/DISABLE via Bearer reemitem `mobileSession` no corpo (top-level), consumindo o refresh corrente da família (A-08); via cookie, resposta inalterada.
- `GET /api/dashboard-status`: Bearer inválido ⇒ `401 {success:false,isAuthenticated:false,…}`; sem credencial mantém os defaults públicos atuais.
- `POST /api/sync`: ramo sessão agora aceita **cookie ou Bearer com formato de token de sessão** (`hasBearerSessionToken`), mantendo a precedência cron intacta (Bearer de usuário nunca é cron; tentativas de Bearer de cron não são confundidas com sessão — ver testes fail-closed). GET de sessão segue o comportamento atual.
- Cron (`cronAuthHelper`, rotas `/api/cron/*`, `mqtt-stream`): **não tocados** como auth de usuário.

## 3. Regras que o cliente nativo deve seguir

1. **Access só em memória** (20 min): nunca persistir em disco/log/backup. Usar `accessExpiresAt` devolvido pelo servidor (nunca decidir validade só pelo relógio do aparelho).
2. **Refresh só no Keystore**: cifrar com chave AES-GCM do Android Keystore (arquivo/DataStore cifrado com essa chave); nunca em `SharedPreferences` de texto claro, log ou `allowBackup`.
3. **Ordem anti-kill (B-02) ao rotacionar/refreshar:** receber o par → **persistir o sucessor cifrado e confirmar a escrita antes de descartar o antecessor**. Se o app for morto no caminho, o servidor tolera **uma** reapresentação do predecessor em 60s devolvendo o sucessor vigente — não trate isso como logout.
4. **Single-flight:** um único `/refresh` por rajada de 401 (OkHttp `Authenticator`); replay da requisição original **uma vez**; novo 401 após replay ⇒ limpar sessão local e ir ao login.
5. **Refresh sempre no corpo** `{refreshToken}`, nunca no header `Authorization` e nunca o access como refresh. Proativamente renovar antes de `accessExpiresAt` (margem ≥2 min), inclusive para reabrir o SSE.
6. **Erros terminais:** `invalid_refresh_token` ou `refresh_token_reused` ⇒ limpar access (memória) + refresh (Keystore) e exigir login com senha (+TOTP se habilitado). Não fazer retry automático de escrita física após esses erros.
7. **Logout do aparelho:** chamar `POST /api/auth/logout-device` com o access vigente **antes** de limpar o armazenamento local (após o `200`, limpar tudo). “Sair de todos” continua sendo o fluxo global existente (`POST /api/auth/logout`), com nome distinto na UI.
8. **2FA em dois passos:** enviar o **mesmo** `rememberMe` no login e no login-2fa; exibir a duração real retornada (`rememberMeEffective`/expirações), nunca prometer 30d quando o par veio de 1d.
9. **`401` com corpo:** o cliente deve tratar o **corpo** além do status (ex.: `/me` 401 com `isAuthenticated:false` significa credencial inválida presente; sem credencial o mesmo corpo vem com 200).

## 4. Testes — resultado exato

Ambiente: Vitest com mocks/fake em memória (sem banco real), `DATABASE_URL` fictícia `postgresql://u:p@127.0.0.1:1/db` e `DISABLE_LOCAL_CRON=true` no shell. Nenhum `.env` real foi lido/impresso para os testes (o `prisma generate` reportou a linha padrão “Environment variables loaded from .env” do Prisma, sem imprimir valores e sem conectar ao banco).

Pré-implementação (falha autêntica observada): as duas suítes novas falharam na coleta (módulos/endpoint ainda inexistentes), como esperado.

Pós-implementação:

| Rodada | Resultado exato |
|---|---|
| Focados novos (`mobileBearerContract` + `mobileRefreshFlow`) | **2 arquivos, 18 passed (18)** — 8 + 10 |
| Suíte completa, 1ª rodada | 65 arquivos passed, 1 failed; **632 passed, 2 failed (634)** — ambas em `failClosedEndpoints` (`/api/sync`): tentativa de Bearer de cron era confundida com Bearer de sessão e a extração estourava config de `AUTH_SECRET` antes do fail-closed de cron |
| Correção | Filtro `hasBearerSessionToken` (formato/escopo do payload) no gate do `/api/sync`; revalidação do arquivo afetado: **failClosedEndpoints 14 passed** |
| Suíte completa final | **Test Files 66 passed (66) · Tests 634 passed (634)** (616 anteriores + 18 novos), duração 12,44s |
| `npx tsc --noEmit` (1ª rodada) | exit 2 — incompatibilidade de tipos do delegate gerado (`MobileDatabase`) + 1 tipo no teste novo |
| `npx tsc --noEmit` (final) | **exit 0, sem erros** |
| `npx prisma generate` | exit 0 (Prisma Client v6.19.3 regenerado em `node_modules`); **sem** push/migrate e sem conexão com banco |

Casos exigidos pela missão e onde estão provados: Bearer válido aceito (`mobileBearerContract`), Bearer inválido 401 **sem fallback** para cookie (helper retorna `null`; rotas respondem 401), escopo errado rejeitado nos dois sentidos (refresh como access no helper; access como refresh no endpoint), refresh rotaciona e invalida o anterior (1ª reapresentação só pela tolerância, visto o sucessor), reuse de refresh revoga a família (predecessor 2ª vez **e** ancestral), cookie web continua (transporte cookie + login `Set-Cookie` + suíte anterior verde), mutação Bearer sem `Origin` passa e cookie sem CSRF continua barrado (helper + `logout-device` 403 via cookie).

## 5. Desvios em relação ao plano (explícitos)

- **D1 — Migração não criada/aplicada.** O modelo `MobileSessionFamily` entrou em `prisma/schema.prisma`, mas **nenhuma migration** foi gerada/aplicada nesta fatia (restrição da missão). Antes do deploy que ativa o nativo, GitOps/backend deve gerar e aplicar a migration. Até lá, em produção o helper encontra o delegate ausente e **omite** `mobileSession` (login web intacto) — o cliente nativo deve tratar ausência do par como erro honesto, nunca como sessão válida.
- **D2 — B-06 (epoch SEN-25) adiado.** O bump de `tokenVersion` + reemissão em “revogar outras sessões” (`DELETE /api/auth/sessions`) **não** foi implementado nesta fatia; o endpoint mantém a semântica atual (com CSRF por transporte). A corrida login-durante-sweep permanece aberta até a fatia de sessões (M6). O `logout-device` já cobre a revogação por dispositivo.
- **D3 — B-09/SEN-12 (ciclo de vida SSE) parcial.** A **abertura** do SSE com Bearer funciona via H1 (handler usa o helper central), mas o fechamento do stream na expiração do access e a revalidação a cada heartbeat **não** foram implementados aqui; ficam para o hardening do M1 (§7.2). O cliente deve reabrir o stream a cada renovação mesmo assim (regra 5 da §3).
- **D4 — FCM (B-10) fora desta fatia.** Os endpoints `MobileDevice`/push-token (Fase 0, paralela a M5/M6 no plano) não foram criados; por isso o `logout-device` ainda não desregistra push-token do aparelho. O passo entra com a Fase 0.
- **D5 — A-01 (web fail-closed) não alterado.** Manter compatibilidade total venceu: se o registro da sessão web falhar, o login por cookie **mantém** o comportamento atual (token sem `jti`). A emissão **mobile** é fail-closed (sem par sem `Session`+família persistidas).
- **D6 — A-02 (logout web) não alterado.** `POST /api/auth/logout` mantém a semântica atual (bump global + sempre 200 + limpa cookie) para não quebrar PWA/TWA. A semântica por dispositivo está no endpoint novo.
- **D7 — `GET /api/sync` com Bearer.** O contrato B-04 foi implementado no **POST** (ramo sessão). No GET, um Bearer não-cron continua tratado como tentativa de cron (401) — comportamento anterior preservado e coberto pelos testes fail-closed; o CT nomeado no plano para o POST Bearer não virou um teste de handler dedicado nesta fatia (a cobertura está no helper de extração/CSRF + regressão fail-closed), ficando para a caracterização do M1.
- **D8 — Refresh corrente cifrado além do hash.** Para a tolerância single-predecessor devolver o sucessor após perda de resposta, a família guarda o hash (condiciona a rotação) **e** o refresh corrente cifrado `enc:v1` (nunca em texto claro). Exige `ENCRYPTION_KEY` válida no servidor (já exigida pelos fluxos BYOK/TOTP); sem ela, a emissão mobile retorna `null` e o login web não é afetado.
- **D9 — Rate-limit em memória.** Os tetos de `/refresh` usam o limiter em memória existente (premissa de instância única do plano §9); em multi-réplica eles são por instância até a externalização prevista no backlog.
- **D10 — `rememberMe` do login-2fa.** O servidor aceita `rememberMe` no corpo da etapa 2 (como já fazia) e assume `true` quando ausente; o `challengeToken` não carrega a escolha da etapa 1 (compatibilidade). O cliente nativo deve enviar o mesmo valor nas duas etapas (regra 8 da §3).

## Fechamento

A fatia A1 implementa o contrato Bearer dual mínimo completo dos bullets da missão (extração sem downgrade, escopos corretos, emissão aditiva login/login-2fa/registro, refresh rotativo atômico com reuse detection e tolerância anti-kill, logout por dispositivo, CSRF só isento para Bearer validado) com **634/634 testes verdes e `tsc` limpo**, sem código Android, sem commits e sem tocar serviços reais. Os desvios D1–D10 ficam registrados acima para a revisão do Sentinel e para o GitOps (migration + commit).
