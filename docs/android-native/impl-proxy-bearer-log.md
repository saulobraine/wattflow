# F3G — Proxy Bearer promovido para o fixture do repo (E2EGuardian)

- **Branch:** `feat/android-native` @ `0ed4df3` · **Data:** 2026-12-09 · **Escopo:** somente `e2e/fixtures/android-proxy.mjs` + este log. Sem commits.
- **Origem:** patches mínimos validados em runtime no smoke M1 como cópia temporária em `%TEMP%` (evidência em `docs/android-native/smoke-m1-evidence/android-proxy-bearer.mjs.txt`; contexto em `smoke-m1-result.md`, "Adaptações de ambiente" item 1). O contrato nativo é Bearer dual (`impl-a1-backend-contrato.md:62-94`); o fixture original só enxergava cookie.
- **Segurança:** nenhuma leitura da nota de credenciais EcoFlow (PROD); ambiente inteiro descartável em loopback (container PostgreSQL próprio `wattflow-f3g-pg` em `127.0.0.1:55432`, banco `wattflow_f3g_test`, contas sintéticas, segredos gerados na sessão — nenhum valor de `.env` real usado; `prisma:push` somente após gate redigido do banco).

## Diff conceitual (4 patches, nada mais)

Todos os demais comportamentos foram preservados por construção: o arquivo final tem SHA-256 **idêntico** ao da cópia usada e validada no smoke M1 (`ED6793CE828CBB9C5DFB0CF00C80EBF3075A975B956126B252FBBD0EF003E7F8` — repo e `smoke-m1-evidence/android-proxy-bearer.mjs.txt` conferem). Sequências SSE sintéticas, modos `failure`/`rate-limit` e o contador de POSTs não foram tocados (mesmas linhas, validado em runtime abaixo).

| # | Patch | Antes | Depois | Linhas (arquivo atual) |
|---|---|---|---|---|
| 1 | Allowlist compara o path sem query string | `ALLOWED_UPSTREAM_PATHS.has(path)` | `ALLOWED_UPSTREAM_PATHS.has(path.split('?')[0])` | `android-proxy.mjs:59` |
| 2 | Proxy encaminha `Authorization` ao upstream | lista `['accept','content-type','content-length','cookie','origin','referer']` | idem + `'authorization'` | `android-proxy.mjs:65` |
| 3 | `authenticatedUser` aceita Bearer além de cookie | `headers: { cookie: request.headers.cookie ?? '' }` | idem + `...(request.headers.authorization ? { authorization: request.headers.authorization } : {})` | `android-proxy.mjs:84` |
| 4 | Auth allowlist ganha refresh/logout-device | `'/api/auth/2fa', '/api/auth/logout', '/api/auth/profile'` (×2 conjuntos) | `'/api/auth/2fa', '/api/auth/logout', '/api/auth/logout-device', '/api/auth/refresh', '/api/auth/profile'` | `android-proxy.mjs:29` (ALLOWED) e `:46` (authPaths) |

Contagens pós-patch no arquivo: `auth/refresh` ×2, `auth/logout-device` ×2, `path.split('?')[0]` ×1. O patch 4 é necessário para o cliente nativo funcionar através do proxy: `restore` usa `POST /api/auth/refresh` e o logout do aparelho usa `POST /api/auth/logout-device` (contrato A1 §2.4/§2.5), ambos fora da allowlist original.

## Validações (saídas reais)

### Estáticas

- `node --check e2e/fixtures/android-proxy.mjs` → **exit 0**.
- SHA-256 do fixture promovido == SHA-256 da cópia de evidência do smoke M1 (acima): o código que rodou no smoke é, byte a byte, o que entrou no repo.
- Leitura comparativa patch-a-patch (repo antes × depois × cópia de evidência): somente os 4 trechos da tabela diferem; o restante do arquivo (timeline SSE em `currentSample`/`stream`, `control()` com contador, modos por argv) está intacto.

### Ambiente descartável (mesmo padrão do smoke M1)

- `docker run` efêmero `wattflow-f3g-pg` (`postgres:16-alpine`, porta só `127.0.0.1:55432`, volume próprio `wattflow_f3g_pgdata`) → `pg_isready: accepting connections`.
- Gate redigido impresso antes do schema: `postgresql: 127.0.0.1 55432 /wattflow_f3g_test` (somente protocolo/host/porta/banco; senha nunca impressa).
- `npm run prisma:push` → **exit 0**, "Your database is now in sync with your Prisma schema" no datasource `wattflow_f3g_test`.
- Backend dev (`npm run dev -- -H 127.0.0.1 -p 3000`, `DISABLE_LOCAL_CRON=true`, `ALLOW_PUBLIC_REGISTRATION=true`) → `GET /api/health` **HTTP 200** `{"status":"healthy",...}`.
- Contas sintéticas A e B registradas via API → **HTTP 201** com `mobileSession` (access/refresh só registrados por comprimento no log da sessão; valores nunca impressos).

### Probes contra o proxy do repo em `127.0.0.1:3001`

| Probe | Requisição | Resultado real |
|---|---|---|
| P1 dashboard com Bearer | `GET /api/dashboard-status` + `Authorization: Bearer <access A>` | **HTTP 200**, `isAuthenticated:true`, baseline `95 / 1400 / 420` |
| P2 SSE com Bearer | `GET /api/telemetry/stream` + Bearer (4s) | **200 `text/event-stream`**; eventos `95/1400/420` e, aos ~2,5s, `72/620/180` — sequência sintética preservada |
| P3 refresh via proxy | `POST /api/auth/refresh` `{refreshToken A}` | **HTTP 200**, `success:true`, par novo emitido (access 306 chars, refresh 307; valores não impressos) |
| P4 logout-device via proxy | `POST /api/auth/logout-device` + Bearer novo | **HTTP 200** `{"success":true,"scope":"current_session",...}` |
| P5 regressão cookie | `GET /api/dashboard-status` só com cookie da conta A | **HTTP 200** `isAuthenticated:true` (amostra 72 na janela da timeline) — caminho cookie continua funcionando |
| P6 modo `failure` | proxy reiniciado com argv `failure`; `POST /api/test-control` `ECOFLOW_ON` com Bearer (conta B) | **HTTP 200** `success:false`, "Falha sintética de controle."; log do proxy: `Controle sintético #1: ECOFLOW_ON (failure)` |
| P7 modo `rate-limit` | proxy com argv `rate-limit`; mesmo POST | **HTTP 429** com header `Retry-After: 30`, corpo "Aguarde 30s entre controles sintéticos."; log `#1 ... (rate-limit)` |
| P8 modo `success` (contador) | proxy sem argv; `POST /api/test-control` `ECOFLOW_TELEMETRY` com Bearer | **HTTP 200** `success:true`, "Comando sintético confirmado: ECOFLOW_TELEMETRY."; log `#1 ... (success)` — contador e cenário existentes preservados |

### Observação de harness descoberta durante a validação (não é regressão do patch)

A primeira bateria de P6–P8 retornou **400 "Ação sintética inválida."** (antes do incremento do contador): o arquivo de corpo gerado com `Set-Content -Encoding UTF8` do Windows PowerShell 5.1 vai com BOM, e o `readJson` do fixture (`JSON.parse`) rejeita o BOM, retornando `null`. Repetidas as sondas com corpo escrito sem BOM via .NET (`UTF8Encoding($false)`), os três modos responderam como esperado (tabela acima). Clientes HTTP reais não enviam BOM em JSON; `readJson` não foi alterado por esta fatia (comportamento idêntico ao anterior). Registrado para quem reutilizar o fixture via PowerShell: gerar corpos com `WriteAllText` sem BOM ou via `curl --data-binary` de arquivo .NET.

## Teardown (executado e conferido)

- Proxy encerrado (árvore do PID, nas quatro subidas success/failure/rate-limit/success2), backend dev encerrado (árvore do PID).
- Container `wattflow-f3g-pg` e volume `wattflow_f3g_pgdata` removidos; diretório temporário de evidência/segredos (`%TEMP%\wattflow-f3g-evidence`: env-file, respostas com tokens, cookie jars, corpos) apagado integralmente.
- **Portas 3000, 3001 e 55432 livres** (nenhum listener), nenhum container `wattflow-f3g-pg` restante. Nada desta fatia ficou rodando.

## Arquivos alterados nesta fatia

- `e2e/fixtures/android-proxy.mjs` — os 4 patches Bearer da tabela (hash final idêntico à cópia validada no smoke M1).
- Este log: `docs/android-native/impl-proxy-bearer-log.md`.

Sem commits (GitOps comita após revisão).
