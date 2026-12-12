# F6A — Passthrough promovido ao fixture do repo (E2EGuardian)

- **Data:** 2026-12-09 · **Branch:** `feat/android-native` @ `c837815` (fixture alterado, **sem commit** nesta missão — GitOps comita)
- **Problema (R-M3-5, certificação M3):** `e2e/fixtures/android-proxy.mjs` do repo respondia **404** a `POST /api/automations`; os smokes M2/M3 usaram cópia em `%TEMP%` com passthrough. Sem a promoção, o smoke M4 (statistics/export etc.) repetiria o workaround.
- **Mudança:** `e2e/fixtures/android-proxy.mjs`, **+10 linhas** (SHA256 `ED6793CE…` F3G → `3D8BB0BB…`), `node --check` exit 0. Diff integral em `impl-fixture-passthrough-evidence/counts.txt`.
  1. Novas leituras na allowlist SSRF (`ALLOWED_UPSTREAM_PATHS`) e em `upstreamReads` (GET/HEAD): `/api/statistics/aggregates`, `/api/statistics/export`, `/api/reports/export`.
  2. Novo `upstreamWrites` (`Map` path→método): `POST /api/automations`, `POST /api/settings`, verificado no roteador **antes** do gate de métodos sintéticos e repassado por `proxy()` (que já encaminha `authorization`+`cookie` e valida a allowlist estática).
  3. Nada mais tocado: modos `success/failure/rate-limit`, sequências SSE, contadores de `test-control` e o `GET /api/settings` sintético permanecem. As specs Playwright não usam este fixture (`webServer` do `playwright.config.ts` sobe `next start` na 3005) — consumidores são os smokes manuais do `android/README.md`; rotas sintéticas mantêm método/status idênticos.
- **Veredito: passthrough promovido e validado de verdade** contra backend descartável próprio + **proxy do repo** na 3001 — tabela abaixo.

## Incidentes operacionais (transparência)

1. **`prisma:push` não alcançou o descartável:** o CLI do Prisma carregou `DATABASE_URL` do `.env` do repo (precedência do arquivo sobre a variável de shell nesta versão) e sincronizou o banco configurado lá — identidade **não inspecionada** (regra de segurança), sem `--accept-data-loss`; o backend (env de shell) apontava para o descartável vazio (0 tabelas conferido por `psql`). Correção determinística: `prisma migrate diff --from-empty --to-schema-datamodel … --script` → SQL aplicado via `psql ON_ERROR_STOP` no container (11 tabelas). **Recomendação:** neste repo, não confiar em variável de shell para o CLI do Prisma; usar `migrate diff`→`psql` ou `.env` temporário isolado.
2. **Bearer não emitido na primeira tentativa:** a `ENCRYPTION_KEY` de fallback do `playwright.config.ts` é rejeitada como trivial/conhecida (`isTrivialHexKey`) → `encryptSecret` lançava → `issueMobileSession` retornava `null` (log `[MobileSession] Falha ao emitir par mobile: code unknown` ×2; login web seguia por cookie). Com chave hex aleatória de 32 bytes (só no descartável), o login passou a emitir `mobileSession{accessToken,…}` e zero erros. **Nota para futuros smokes:** gerar chave aleatória quando o backend precisar emitir par Bearer/cifrar segredo.
3. Artefato de probe (não do fixture): corpo de settings derivado do GET tinha Access Key/Serial vazios do seed → 400 tipado do backend; corpo mínimo sintético destravou 200/409.

## Probes (proxy do repo :3001 → backend descartável :3000, conta sintética, Bearer)

| Probe | Resultado | Evidência |
|---|---|---|
| `POST /api/automations` no estado sem-configuração (linha removida só no descartável, `DELETE 1`; GET direto prévio: defaults 90/30/5, `updatedAt:null`) | **200 criação** "Automations saved successfully." `turnOnThreshold:95` (antes: 404 do fixture) | log do proxy/backend no counts; GET seguinte reflete 95 |
| `GET /api/automations` | **200**, reflete o criado | counts |
| `POST /api/settings` (corpo mínimo sintético + `expectedUpdatedAt` do GET direto) | **200** salvo, `updatedAt:2026-12-09T13:08:58.179Z` | counts |
| `POST /api/settings` repetido com versão stale | **409** tipado `settings_conflict` | counts |
| `GET /api/statistics/aggregates` | **200** `{"success":true,"granularity":"hour","buckets":[]}` | counts |
| `GET /api/statistics/export?range=24h` | **200** `text/csv` (header `Data_Hora,…`) | counts |
| `GET /api/reports/export?format=json&period=30d` | **200** JSON com `data.summary` | counts |
| `GET /api/finance/payback` | **200** (já era passthrough; sanidade) | counts |
| `GET /api/settings` via proxy | **200 sintético** `FIXTURE-LOCAL` — precedência sintética do GET mantida (só o POST é passthrough) | counts |
| `POST /api/test-control` modo **success** | **200** `success:true` + log "Controle sintético #1 (success)" | counts |
| `POST /api/test-control` modo **failure** | **200** `success:false` "Falha sintética de controle." + log #1 (failure) | counts |
| `POST /api/test-control` modo **rate-limit** | **429** + `Retry-After: 30` + log #1 (rate-limit) | counts |
| Negativo: `POST /api/statistics/export` | **404 do proxy** "Rota fora do smoke sintético." (leitura promovida é GET-only) | counts |
| Negativo: `GET /api/nao-existe` | **404 do proxy** (allowlist intacta) | counts |
| `GET /api/statistics/export` **sem auth** | **401 tipado do backend** "Usuário não autenticado." — passthrough alcança o backend, nunca 404 do proxy | counts |

## Teardown (executado e conferido)

Proxy e backend encerrados pelos pidfiles; container `wattflow-f6a-pg` e volume `wattflow_f6a_pgdata` removidos; `%TEMP%\f6a-evidence` apagado (token, jars, chave e logs completos só existiram lá). **Portas 3000, 3001 e 55440 livres**; a `55432` da fatia paralela (`wattflow-f5d-pg`) segue intocada, como o emulador preexistente. Evidência sem segredos em `docs/android-native/impl-fixture-passthrough-evidence/counts.txt` (diff, SHA antes/depois, linhas de log do backend e dos três modos do proxy, gate redigido).
