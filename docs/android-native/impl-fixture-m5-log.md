# F7D — Fixture M5: passthrough discover + test-notification no proxy do repo (E2EGuardian)

- **Data:** 2026-12-09 · **Branch:** `feat/android-native` @ `55beab5` (fixture F6A já commitado na base; esta fatia adiciona +3 linhas **não commitadas** — GitOps comita)
- **Escopo:** somente `e2e/fixtures/android-proxy.mjs` + este log/evidência textual. Sem código de app/backend, sem `android/`, sem commits.
- **Veredito: passthrough promovido e validado de ponta a ponta** — as duas rotas novas respondem pelo backend descartável via proxy do repo (400/401 tipados, nunca 404 do proxy), negativos GET seguem 404 do proxy e os modos sintéticos do test-control permanecem intactos.

## Mudança no fixture (+3 linhas, mesma mecânica F6A)

`e2e/fixtures/android-proxy.mjs` (SHA256 `3d8bb0bb…` → `bcde7eba…`, `node --check` exit 0; o arquivo validado é o próprio arquivo do repo):

1. `ALLOWED_UPSTREAM_PATHS`: novos paths estáticos `/api/devices/discover` e `/api/test-notification` (grupo "Upstream writes (POST only)").
2. `upstreamWrites`: `['/api/devices/discover', 'POST']` e `['/api/test-notification', 'POST']` — o roteador já checa o mapa **antes** da gate sintética e repassa por `proxy()` (valida allowlist, encaminha `authorization`+`cookie`+corpo), logo GET nas duas rotas continua caindo no 404 sintético por desenho, e nenhum modo sintético foi tocado.

**Consistência S-P2 (asseverada por script no patch, abortaria sem escrever):** todos os conjuntos de roteamento são subconjuntos da allowlist estática — `upstreamWrites` n=4, `upstreamReads` n=8, `authPaths` n=9, `pages` n=8, `fixtureMethods` n=9, zero divergências. Nenhuma divergência pré-existente encontrada; a única regra estrutural é a já vigente (`proxy()` rejeita com 400 qualquer path fora da allowlist, então path em `upstreamWrites` sem allowlist falharia alto — o patch garante os dois lados juntos).

## Validação (backend descartável próprio + proxy do repo na 3001)

Runbook `runbook-smoke-descartavel.md` seguido: pre-flight registrado antes de qualquer escrita (`host=127.0.0.1 port=55445 db=wattflow_f7d_test allowlist=True porta_livre=True`; portas 3000/3001 livres conferidas com a fatia paralela ativa); schema via `migrate diff`→SQL→`psql` (11 tabelas, sem `db push` com `.env` presente); `ENCRYPTION_KEY` aleatória de 32B só no processo descartável; proxy do repo (modo `success`); conta sintética via API (201, login com sessão mobile emitida). Contadores brutos em `impl-fixture-m5-evidence/counts.txt` (varredura de segredos zerada).

| Probe (via proxy 3001) | Esperado | Obtido |
|---|---|---|
| `POST /api/devices/discover` sem credenciais semeadas (sessão válida) | 400 do backend | **400** "Credenciais da EcoFlow (Access Key e Secret Key) ausentes. Preencha os campos ou salve a configuração antes de buscar." |
| `POST /api/devices/discover` com credenciais fictícias semeadas (seed via `POST /api/settings` pelo proxy → 200) | resposta do backend (200 com lista ou erro tipado do fake; sem EcoFlow real) | **400** do backend: `[EcoFlow] Erro ao listar dispositivos: accessKey is invalid`, `devices:[]`, `count:0` — a chave fictícia foi rejeitada pela API EcoFlow de forma tipada; nenhuma credencial real envolvida |
| `POST /api/test-notification` canal fora do enum (`SMS`) | 400 do backend | **400** "Canal de notificação inválido. Utilize TELEGRAM, WHATSAPP ou WEB_PUSH." |
| `POST /api/test-notification` `TELEGRAM` sem token/chat semeados | 400 "Preencha o Bot Token…" | **400** "Preencha o Bot Token e o Chat ID do Telegram antes de realizar o teste." Nenhum envio real tentado (validação ocorre antes do dispatcher) |
| `POST` nas duas rotas **sem** Authorization | 401 tipado do backend (não sintético, não 404) | **401** nas duas ("Não autenticado. Por favor, realize login." / "…Faça login para testar as notificações.") |
| `GET` nas duas rotas (com sessão) | 404 do proxy quando aplicável pelo desenho | **404** "Rota fora do smoke sintético." nas duas (método POST-only no `upstreamWrites`) |
| `GET /api/nao-existe` | 404 do proxy | **404** "Rota fora do smoke sintético." (allowlist intacta) |
| Regressão `POST /api/automations` versionado pelo proxy | 200 (passthrough F6A) | **200** "Automations saved successfully." |
| Regressão `POST /api/settings` mínimo pelo proxy (**usado também como seed** das credenciais fictícias) | 200 | **200** "Credenciais e configurações de notificação salvas com sucesso!" |
| Regressão test-control modo `success` | 200 `success:true` + contador | **200** + log `Controle sintético #1: ECOFLOW_TELEMETRY (success)` |
| Regressão test-control modo `failure` | 200 `success:false` | **200** "Falha sintética de controle." + log `#1 (failure)` |
| Regressão test-control modo `rate-limit` | 429 + `Retry-After: 30` | **429** "Aguarde 30s entre controles sintéticos." + header `Retry-After: 30` + log `#1 (rate-limit)` |

**Nota A1 (F7A):** o caminho do 500 por `endpointRegion` fora da allowlist **não foi exercitado** (a probe com credenciais fictícias usou a região padrão, allowlisted) — comportamento registrado como está, sem ajustar expectativa; o fix tipado é da fatia F7C em paralelo e não afeta esta promoção (o proxy só encaminha; status/corpo são do backend).

## Teardown (executado e conferido)

Proxy e backend encerrados pelos pidfiles; container `wattflow-f7d-pg` e volume `wattflow_f7d_pgdata` removidos; `%TEMP%\f7d-evidence` apagado (sessão, jar, chave e logs completos só existiram lá). **Portas 3000, 3001 e 55445 livres**; a `55432` da fatia paralela (`wattflow-f5d-pg`), os demais containers (`rea-sandbox`, `meus-envelopes-db-dev`) e o emulador preexistente seguem intocados — esta missão nem usou `adb reverse`. Evidência permanente somente textual redigida em `docs/android-native/impl-fixture-m5-evidence/counts.txt` (varredura com padrão do runbook §5: **0 hits**).

## Limitações

- A probe de discover com credenciais fictícias faz o backend descartável chamar o host da API EcoFlow **apenas com chave/segredo inventados** (rejeitados com erro tipado "accessKey is invalid"). Nenhuma credencial real foi usada; se a rede da máquina bloquear essa saída em repetição futura, o status esperado é o erro tipado/timeout **do backend** — o oráculo desta fatia (nunca 404 do proxy; resposta gerada pelo backend) permanece válido.
- Contadores de dispatcher do test-notification não foram medidos (nenhum envio é alcançado nas probes de validação — os 400 ocorrem antes; contadores viveriam só no backend descartável e não agregam à prova do passthrough).
- Rate-limit das rotas reais (usuário/IP) não foi exercitado: fora do escopo do passthrough.
