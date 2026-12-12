# Auditoria E2E — E2EGuardian (inventário, lacunas de concorrência/offline e matriz para o app nativo)

- Repositório: `G:\projetos\wattflow` (Next.js 15 + React 19 + TypeScript + Prisma/PostgreSQL; `android/` atual é invólucro TWA sobre a PWA, conforme `android/README.md:3`).
- Escopo auditado: `e2e/**` (incluindo `e2e/fixtures/android-proxy.mjs`), `playwright.config.ts`, `test-results/` e `playwright-report/` apenas como histórico, e `src/pages/*.tsx` (raiz) apenas para mapear jornadas.
- Fase: auditoria/inventário/plano. Nenhum código de produção foi corrigido, nenhum app Android foi implementado e nenhum commit/PR foi feito.
- Segurança respeitada: a nota "Credenciais EcoFlow (PROD)" não foi lida; o `.env` real não foi lido nem usado; nenhuma API real da EcoFlow nem serviço de produção foi chamado. As tentativas de execução estão registradas na seção 3, com resultado real.

## Resumo executivo

A suíte Playwright atual tem 12 arquivos e **74 testes em tempo de execução** (verificado por `npx playwright test --list`, seção 3), um único projeto Chromium desktop. Ela cobre bem contratos de API (auth/TOTP, BYOK, headers, CSRF, tarifação, BMS, payback, exportações) e persistência de configurações em `/automations` e `/settings`. Ela cobre mal, ou não cobre, exatamente os fluxos de maior risco do app nativo: **controle físico de dispositivo** (`POST /api/test-control` com confirmação digitada e `POST /api/storm-mode` não aparecem em nenhuma spec), a jornada `/devices` inteira, queda e retorno de SSE em navegador, comportamento offline real, cliques duplos e concorrência entre sessões. O smoke que exercita esses fluxos hoje é manual, via `e2e/fixtures/android-proxy.mjs` + `adb reverse`, documentado em `android/README.md:41-49`, sem asserções automatizadas de contagem de POST. Nesta sessão, nem a suíte completa nem o smoke puderam ser executados até o fim dentro do sandbox (detalhes e comandos reais na seção 3); a única execução completa foi a listagem de testes.

Padrões que enfraquecem a suíte (quantificados por busca textual em `e2e/*.spec.ts`): 25 ocorrências de guarda `includes("/login")` com retorno antecipado (o teste passa sem asserções sobre a tela privada quando o cookie de setup falha), 19 `test.skip()`, 9 aceites frouxos `[401, 500]` para rota não autenticada e 4 asserções condicionais `if (await ...isVisible())`. Esses padrões são citados por arquivo na seção 2.

## 1. Harness atual

### 1.1 Configuração do Playwright

Fonte: `playwright.config.ts` e `package.json`.

- Diretório de testes `./e2e` (`playwright.config.ts:7`); um único projeto `chromium` com `devices["Desktop Chrome"]` (`playwright.config.ts:17-22`). Não há projeto mobile, WebKit ou Android na suíte; os viewports mobile são simulados via `page.setViewportSize` dentro das specs.
- `fullyParallel: true` (`playwright.config.ts:8`), mas em CI `workers: 1` e `retries: 1` (`playwright.config.ts:10-11`); `forbidOnly` em CI (`playwright.config.ts:9`).
- Reporter `list` + `html` com `open: "never"` (`playwright.config.ts:12`); `trace: "on-first-retry"` (`playwright.config.ts:15`). Não há screenshot/video em modo `only-on-failure`.
- `baseURL` padrão `http://127.0.0.1:3005` (`playwright.config.ts:3-4`), porta ajustável por `E2E_PORT`.
- Web server automático quando `E2E_BASE_URL` não está definida: `npx next start -p <port> -H 127.0.0.1`, aguardando `<baseURL>/login`, `reuseExistingServer` fora de CI, timeout de 120s (`playwright.config.ts:23-29`). Implicações: (a) a suíte exige um build Next prévio (`next start` não compila); (b) fora de CI, um servidor já escutando na porta é reutilizado sem verificação de origem.
- Ambiente injetado no web server (`playwright.config.ts:30-54`): segredos sintéticos de fallback para `CRON_SECRET_TOKEN` (mín. 32 chars) e `AUTH_SECRET`, `ALLOW_PUBLIC_REGISTRATION` padrão `true`, `ENCRYPTION_KEY` sintética de 64 hex não repetitiva, e — ponto de atenção — `DISABLE_LOCAL_CRON` padrão **`false`** (`playwright.config.ts:44-45`), ou seja, o cron local do servidor pode rodar durante a suíte salvo se `E2E_DISABLE_LOCAL_CRON` for definido. O espalhamento `...process.env` (`playwright.config.ts:31`) significa que variáveis reais do ambiente (incluindo um `.env` carregado pelo Next) entram no processo de teste; a suíte não é hermética por construção.
- Script registrado: `"test:e2e": "playwright test"` (`package.json:14`), dependência `@playwright/test ^1.65.1` (`package.json:32`).

### 1.2 Artefatos históricos (não são evidência de execução atual)

- `test-results/` contém apenas `.last-run.json`, com `{"status": "passed", "failedTests": []}` (`test-results/.last-run.json:1-4`). O arquivo não tem timestamp interno; é um marcador da última execução no ambiente anterior, não prova sobre o código atual.
- `playwright-report/index.html` existe com 536.246 bytes e `LastWriteTime` 20/11/2026 09:39:08 (verificado por `Get-Item` nesta sessão; a tentativa de `--list` falhou ao tentar sobrescrevê-lo, seção 3, então ele permanece intacto). É histórico de uma execução anterior a esta auditoria e não foi usado como oráculo.

### 1.3 Totais

Contagem declarativa (`test(`) e contagem em tempo de execução (a suíte lista 74; a diferença vem dos loops de viewport em `mobile-pwa.spec.ts`):

| Arquivo | Linhas | `test()` declarados | Testes em runtime | Foco |
| --- | ---: | ---: | ---: | --- |
| `e2e/analytical-reports.spec.ts` | 321 | 7 | 7 | `GET /api/reports/export` (JSON/CSV/HTML) + modal em `/statistics` |
| `e2e/auto-storm-flow.spec.ts` | 393 | 8 | 8 | `/api/weather/forecast`, WeatherWidget, card Auto-Storm, banner, kiosk |
| `e2e/battery-health.spec.ts` | 323 | 6 | 6 | `/api/battery/health`, card térmico, BatteryHealthWidget, kiosk |
| `e2e/live-telemetry-sse.spec.ts` | 254 | 6 | 6 | Headers SSE + indicador de conexão em `/`, `/statistics`, `/kiosk` |
| `e2e/mobile-pwa.spec.ts` | 258 | 6 | 12 | Manifest/SW/offline estáticos + layout mobile em 3 viewports |
| `e2e/multitemporal-kiosk.spec.ts` | 279 | 5 | 5 | `/api/statistics/history` e `/export`, Modo Kiosk, pills de estatísticas |
| `e2e/payback-roi.spec.ts` | 435 | 10 | 10 | `/api/finance/payback`, CAPEX em `/settings`, curva em `/statistics` |
| `e2e/sec-etapa2.spec.ts` | 193 | 2 | 2 | TOTP completo (UI+API) e mascaramento BYOK |
| `e2e/sec-etapa3.spec.ts` | 161 | 4 | 4 | Senha 12+, passkeys 501, revogação por `tokenVersion`, rate-limit de login |
| `e2e/sec-etapa4.spec.ts` | 209 | 4 | 4 | Security headers, CSRF, métodos/query-token, anti-replay TOTP |
| `e2e/security-hardening.spec.ts` | 88 | 4 | 4 | Tela `/login`, gate de rota, endpoints fail-closed, SSRF em `/api/settings` |
| `e2e/tariff-time-of-use.spec.ts` | 322 | 6 | 6 | `/api/tariff/status`, card Tarifa Branca, badge no dashboard, kiosk |
| Total | — | 68 | **74** | Projeto único `chromium` |

O total em runtime foi corroborado por execução real: `npx playwright test --list` terminou com `Total: 74 tests in 12 files` (seção 3), batendo com a soma estática (68 declarados − 6 de `mobile-pwa` + 12 gerados pelos loops de viewport em `mobile-pwa.spec.ts:80-127` e `mobile-pwa.spec.ts:167-257`).

### 1.4 Padrão de pré-condição dominante (conta sintética) e suas consequências

Quase todas as specs repetem o mesmo ritual de setup: registrar uma conta sintética `e2e-<tema>-${Date.now()}@wattflow.local` via `POST /api/auth/register`, capturar o cookie `wattflow_session` do `Set-Cookie` e, quando a spec precisa de estado, semear configurações via `POST /api/settings` com chave/segredo/serial fictícios (`ak-...`, `as-...`, `EF-DELTA2-...`) e coordenadas de São Paulo (-23.5505, -46.6333), sempre com header `origin` igual à base URL (exigência anti-CSRF do servidor).

Consequências verificadas na leitura integral das specs:

1. **A suíte não é isolada por fixtures.** Ela exercita o backend real (Next + PostgreSQL) com contas sintéticas e credenciais EcoFlow fictícias gravadas no banco de teste. Os testes estritas são as de segurança (`sec-etapa*.spec.ts`, `security-hardening.spec.ts`), que fazem `expect(registerRes.status()).toBe(201)`. As specs de feature são lenientes: se o registro não retorna 201, tentam `POST /api/auth/login`; se ainda assim não há cookie, muitos testes fazem `test.skip()` ou retornam cedo. Exemplo do padrão em `e2e/live-telemetry-sse.spec.ts:7-39` e `e2e/mobile-pwa.spec.ts:133-165`.
2. **Falsos-verdes estruturais.** 25 guardas `if (page.url().includes("/login")) return;` fazem testes de UI passarem sem afirmar nada sobre a tela autenticada quando o cookie falha (ex.: `e2e/mobile-pwa.spec.ts:191-199`, `e2e/battery-health.spec.ts:170-172`, `e2e/tariff-time-of-use.spec.ts:265-269`). Quatro asserções condicionais `if (await locator.isVisible())` idem para banner/kiosk (`e2e/auto-storm-flow.spec.ts:336`, `e2e/auto-storm-flow.spec.ts:387`, `e2e/battery-health.spec.ts:317`, `e2e/tariff-time-of-use.spec.ts:316`).
3. **Aceites frouxos de status.** Nove testes de "não autenticado" aceitam `[401, 500]` (ex.: `e2e/live-telemetry-sse.spec.ts:45`, `e2e/auto-storm-flow.spec.ts:69`), o que mascara regressões fail-closed que viram erro 500. As specs de segurança, em contraste, asseveram status exatos.
4. **Paralelismo sobre estado compartilhado.** Com `fullyParallel` local, cada spec usa um e-mail único por `Date.now()`, mas o rate-limit de login (`e2e/sec-etapa3.spec.ts:131-160`) depende de contador por IP/e-mail compartilhado com as demais specs em execução — risco de sensibilidade à ordem (inferência a partir do código; não observada em execução nesta sessão).
5. **Dependência de rede externa em um contrato.** O teste de sucesso de `GET /api/weather/forecast` (`e2e/auto-storm-flow.spec.ts:124-166`) espera HTTP 200 com `assessment` completo; nada na spec mocka o provedor meteorológico, então esse teste depende de serviço externo real responder no formato esperado (inferência: não há `page.route` nem stub para essa rota nessa spec; a única interceptação da suíte é o banner em `e2e/auto-storm-flow.spec.ts:302-314`).

### 1.5 O substrato manual de smoke Android: `e2e/fixtures/android-proxy.mjs`

Este proxy **não** é usado por nenhuma spec do Playwright (busca por `android-proxy` em `e2e/*.spec.ts`: 0 ocorrências — as specs falam com o Next em `127.0.0.1:3005`). Ele é um servidor HTTP manual em loopback para exercitar a PWA/TWA com dados sintéticos, documentado em `android/README.md:35-49`. Inventário verificado por leitura integral (277 linhas):

- Sobe somente em `127.0.0.1:3001` (`e2e/fixtures/android-proxy.mjs:277`), com upstream fixo `http://127.0.0.1:3000` (`e2e/fixtures/android-proxy.mjs:4`). Modo de controle por argv: `success` (padrão), `failure`, `rate-limit` (`e2e/fixtures/android-proxy.mjs:8-11`).
- Allowlist estática de paths (`e2e/fixtures/android-proxy.mjs:15-32`), métodos por rota-fixture (`e2e/fixtures/android-proxy.mjs:34-39`), leituras upstream GET/HEAD (`e2e/fixtures/android-proxy.mjs:40-43`), paths de autenticação repassados (`e2e/fixtures/android-proxy.mjs:44-47`: register, login, login-2fa, me, 2fa, logout, profile — note: `change-password` e `passkey` **não** são repassados) e páginas (`e2e/fixtures/android-proxy.mjs:48`: `/`, `/login`, `/register`, `/profile`, `/settings`, `/statistics`, `/automations`, `/kiosk` — note: **`/devices` não está na allowlist**). Qualquer outra rota recebe 404 "Rota fora do smoke sintético." (`e2e/fixtures/android-proxy.mjs:239-241`); é esse caminho que bloqueia descoberta de dispositivos, previsão do tempo, notificações e MQTT no smoke, como documentado em `android/README.md:45`.
- Validação de host/path de entrada: só aceita `127.0.0.1:3000|3001`, rejeita `//` e `\` (`e2e/fixtures/android-proxy.mjs:49`, `e2e/fixtures/android-proxy.mjs:227-231`); método divergente da rota-fixture retorna 405 com `Allow` (`e2e/fixtures/android-proxy.mjs:244-247`).
- Rotas-fixture exigem usuário autenticado: `authenticatedUser()` consulta `GET /api/auth/me` no upstream com o cookie da requisição (`e2e/fixtures/android-proxy.mjs:82-89`) e retorna 401 sem sessão (`e2e/fixtures/android-proxy.mjs:248-252`). Portanto o proxy depende de um backend descartável real escutando em `:3000` — ele não substitui o backend, apenas telemetria/controles/estatísticas.
- Estado por conta em memória: `Map` de sessões `{ acOn, storm, streamStartedAt, controls }` criado na primeira requisição autenticada (`e2e/fixtures/android-proxy.mjs:13`, `e2e/fixtures/android-proxy.mjs:253-254`). Reiniciar o processo zera tudo.
- Telemetria basal em `e2e/fixtures/live-telemetry.json:1-9`: 95% de bateria, 1.400 W de solar, 420 W de saída, AC ligada, 32 °C, SOH 100, 50 ciclos.
- Linha do tempo SSE scriptada (contada a partir do primeiro stream de cada conta): baseline imediata; segunda amostra (72% / 620 W / 180 W) aos 2,5s; fechamento do stream aos 6s (`e2e/fixtures/android-proxy.mjs:157-160`); entre 6s e 13s o stream responde HTTP 503 "Interrupção SSE sintética." (`e2e/fixtures/android-proxy.mjs:145-148`) e o `dashboard-status` sintético devolve a amostra de fallback (48% / 240 W / 0 W, AC desligada, `e2e/fixtures/android-proxy.mjs:93-95`); a partir de 13s, telemetria recuperada (87% / 910 W / 360 W, `e2e/fixtures/android-proxy.mjs:7`, `e2e/fixtures/android-proxy.mjs:96`). Heartbeat SSE a cada 15s (`e2e/fixtures/android-proxy.mjs:159`). Esse roteiro é exatamente o passo manual 1 de `android/README.md:47`.
- Controles sintéticos: contador por conta incrementado a cada POST válido, com log no terminal apenas de ação, cenário e contagem — `Controle sintético #<n>: <ação> (<cenário>)` (`e2e/fixtures/android-proxy.mjs:182-183`). `rate-limit` responde 429 com `Retry-After: 30` (`e2e/fixtures/android-proxy.mjs:184-187`); `failure` responde HTTP 200 com `success:false` ("Falha sintética de controle.", `e2e/fixtures/android-proxy.mjs:188-195`); `success` alterna `acOn` e devolve `isAcOutputEnabled` coerente (`e2e/fixtures/android-proxy.mjs:189-195`). Ações aceitas: `ECOFLOW_ON`, `ECOFLOW_OFF`, `ECOFLOW_TELEMETRY` (`e2e/fixtures/android-proxy.mjs:177-181`).
- Demais respostas sintéticas: `dashboard-status` (`e2e/fixtures/android-proxy.mjs:100-110`), `statistics` (`e2e/fixtures/android-proxy.mjs:112-127`), `battery/health` (`e2e/fixtures/android-proxy.mjs:129-139`), `statistics/history` por faixa incluindo `today-vs-yesterday` com séries de hoje e ontem (`e2e/fixtures/android-proxy.mjs:198-223`), `settings` com identificadores `FIXTURE-LOCAL` e `hasEcoflowAccessSecret: true` (`e2e/fixtures/android-proxy.mjs:261-263`), `storm-mode` e `sync` apenas ecoam sucesso (`e2e/fixtures/android-proxy.mjs:265-272`).
- Fragilidade observada (inferência a partir do código, não executada): a função de proxy valida a allowlist contra o path completo incluindo query string (`e2e/fixtures/android-proxy.mjs:59`) recebendo `` `${pathname}${search}` `` (`e2e/fixtures/android-proxy.mjs:238`); uma leitura upstream com query (ex.: `/api/tariff/status?x=1`) não casaria com a allowlist e retornaria 400. As rotas com query do smoke são atendidas como fixture, não como proxy.
- A garantia de isolamento declarada em `android/README.md:45` ("A garantia se aplica às requisições feitas pelo proxy. Mantenha o upstream descartável em loopback com a coleta automática desativada.") depende de disciplina operacional (backend descartável + coleta desligada), não de trava no código além do bind em loopback e da allowlist.

## 2. Inventário dos cenários E2E existentes

Leitura integral das 12 specs. Para cada arquivo: fluxo, pré-condições/dados e o que é de fato validado (incluindo o que **não** é validado apesar do título). Referências `arquivo:linha` são à spec citada.

### 2.1 Segurança e autenticação (base estrita)

**`e2e/security-hardening.spec.ts` (4 testes, sem conta exceto no SSRF).**
- Render de `/login`: título, heading, `#login-email-input`, `#login-password-input` e botão Entrar visíveis (`security-hardening.spec.ts:4-12`). Não submete o formulário.
- Gate de rota: `GET /` sem cookie redireciona para `/login` com espera explícita de URL (`security-hardening.spec.ts:14-21`).
- Fail-closed sem sessão/token: `GET /api/mqtt-stream` (sem token e com `?token=invalid-token-e2e`) aceita `[401, 500]`; `GET` e `POST /api/sync` exigem 401 exato (`security-hardening.spec.ts:23-41`).
- SSRF em `POST /api/settings`: sem sessão retorna 401; com conta sintética recém-registrada (201 exigido, `security-hardening.spec.ts:65`), cada `ecoflowEndpointRegion` fora da allowlist (metadata `169.254.169.254`, `127.0.0.1:3000`, `evil.example.com`) retorna 400 com `success:false` (`security-hardening.spec.ts:67-86`). Valida rejeição de região, não o caminho feliz de descoberta.

**`e2e/sec-etapa2.spec.ts` (2 testes, os mais completos de jornada).**
- TOTP ponta a ponta: registra conta (201), abre `/profile`, clica "Configurar Autenticação em 2 Etapas", captura `data.secret` da resposta de `POST /api/auth/2fa` SETUP, gera o código no próprio teste (HMAC-SHA1/base32 em `sec-etapa2.spec.ts:28-43`; para ativar usa o código de 30s atrás, `sec-etapa2.spec.ts:77`), preenche `#totp-code-input` + senha atual, ativa 2FA (200, `twoFactorEnabled:true`), desloga via API, entra com senha em `/login` e asseveram `requiresTwoFactor:true` + `challengeToken` presente **e ausência do cookie `wattflow_session` antes do 2FA** (`sec-etapa2.spec.ts:115-117`), completa com código em `#login-totp-input`, asseveram cookie presente e redirect para `/` (`sec-etapa2.spec.ts:133-136`). É o único teste que dirige o login por UI até o dashboard.
- BYOK mascarado: salva chave/segredo/serial sintéticos pela UI de `/settings`, recarrega e asseveram em três camadas — corpo bruto do `GET /api/settings` não contém o segredo (`sec-etapa2.spec.ts:178-179`), payload tem `hasEcoflowAccessSecret:true` + `ecoflowAccessSecretMasked` sem o segredo e `ecoflowAccessSecret` undefined (`sec-etapa2.spec.ts:183-186`), DOM não contém o segredo, campo volta vazio e texto "Configurada (" visível (`sec-etapa2.spec.ts:188-191`).

**`e2e/sec-etapa3.spec.ts` (4 testes, API).**
- Senha curta: `POST /api/auth/register` com senha < 12 chars retorna 400 (`sec-etapa3.spec.ts:4-17`).
- Passkeys desabilitadas: com conta registrada, `CHALLENGE` e `REGISTER` em `POST /api/auth/passkey` retornam 501 (`sec-etapa3.spec.ts:19-51`). Valida o stub atual (consistente com `android/README.md:11`), não um fluxo WebAuthn.
- Revogação por `tokenVersion`: alterar e-mail sem `currentPassword` retorna 400 (`sec-etapa3.spec.ts:78-86`); trocar a senha (200) invalida o cookie antigo reusado num segundo contexto (`playwrightRequest.newContext`, `sec-etapa3.spec.ts:98-106`); logout (200) invalida o cookie então ativo (401, `sec-etapa3.spec.ts:120-128`). É a única multi-sessão da suíte, mas é sequencial (reuso de cookie revogado), não controle concorrente entre duas sessões vivas.
- Rate-limit de login: até 7 tentativas com senha errada devem produzir um 429 com `Retry-After` > 0 (`sec-etapa3.spec.ts:131-160`). Depende do estado do limitador compartilhado (ver 1.4.4).

**`e2e/sec-etapa4.spec.ts` (4 testes, API).**
- Security headers em `/login`: `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, CSP com `default-src 'self'` e `frame-ancestors 'none'`, `Permissions-Policy` com `camera=()`, HSTS `max-age=31536000` (`sec-etapa4.spec.ts:46-58`).
- CSRF: com sessão, `Origin: https://evil.example.com` em `POST /api/settings` e `PATCH /api/auth/profile` retorna 403 (`sec-etapa4.spec.ts:60-100`).
- Métodos e query-token: com sessão, `GET /api/auth/logout` e `GET /api/sync` retornam 405; `GET /api/sync?token=<cron>` e `GET /api/mqtt-stream?token=<cron>` sem sessão retornam 401 (`sec-etapa4.spec.ts:102-139`). Observação: o token de fallback é reimplementado na spec (`sec-etapa4.spec.ts:124-128`) em vez de reutilizar a configuração.
- Anti-replay TOTP: setup+enable via API, logout, login senha (`requiresTwoFactor`), primeiro uso do código em `POST /api/auth/login-2fa` retorna 200 e o reuso do mesmo código+challenge retorna 401 (`sec-etapa4.spec.ts:141-208`).

### 2.2 PWA, mobile e telemetria

**`e2e/mobile-pwa.spec.ts` (12 testes em runtime).**
- Assets estáticos: `/manifest.webmanifest` 200 com nome/ícones 192/512 `any`+`maskable` (`mobile-pwa.spec.ts:10-46`); `/sw.js` 200 com `Cache-Control` anti-cache, `Service-Worker-Allowed: /` e conteúdo esperado (`mobile-pwa.spec.ts:48-66`); `/offline.html` 200 contendo "Sem Conexão"/"Tentar Reconectar" (`mobile-pwa.spec.ts:68-76`). Nenhum teste navega offline de fato (sem `setOffline`, sem abort de rota; busca textual: 0 ocorrências de `setOffline`/`route abort` nas specs).
- Login mobile em 3 viewports (360×800, 390×844, 430×932; `mobile-pwa.spec.ts:3-7`): zero overflow horizontal, fontes ≥ 16px, inputs e botão ≥ 44px, checkbox "manter conectado" visível e marcado (`mobile-pwa.spec.ts:80-127`). Não submete login.
- Dashboard/BottomNav mobile: com cookie de setup, asseveram zero overflow e `nav[aria-label="Navegação Mobile Inferior"]` com 5 links ≥ 44px (`mobile-pwa.spec.ts:167-222`) — mas se a página redireciona para `/login`, o teste apenas confere overflow da tela de login e retorna (`mobile-pwa.spec.ts:191-199`).
- `/statistics` mobile: apesar do título mencionar gráfico touch-friendly, asseveram apenas overflow (ou retorno imediato se `/login`, `mobile-pwa.spec.ts:246-248`); não há asserção sobre o gráfico (`mobile-pwa.spec.ts:224-256`).

**`e2e/live-telemetry-sse.spec.ts` (6 testes).**
- `GET /api/telemetry/stream` sem autenticação: aceita `[401, 500]` com `success:false` (`live-telemetry-sse.spec.ts:41-48`).
- Headers SSE com cookie: requisição HTTP crua (módulo `node:http`) espera 200 e destrói após os headers; asseveram `Content-Type` com `text/event-stream`, `X-Accel-Buffering: no` e `Cache-Control` com `no-cache` (`live-telemetry-sse.spec.ts:50-95`). Não lê nenhum evento `telemetry`, não mede cadência nem queda/reconexão. Sem cookie, `test.skip()` (`live-telemetry-sse.spec.ts:53-55`).
- Indicador de conexão: presença de `[role="status"][aria-live="polite"]` com `aria-label` contendo "Status da Conexão" no header de `/`, `/statistics` e `/kiosk`, ponto luminoso na home e tooltip no hover (`live-telemetry-sse.spec.ts:121-253`) — todos com retorno antecipado se redirecionar para `/login`. Não valida transição de estado (LIVE/POLLING/OFFLINE) nem valores exibidos.

O comportamento de queda/fallback/reconexão existe hoje apenas fora do navegador: no controlador `src/hooks/useLiveTelemetry.ts` (fallback polling a cada 5s por padrão em `useLiveTelemetry.ts:85-87`, reconexão agendada em erro de SSE em `useLiveTelemetry.ts:218-233`, estados OFFLINE por `navigator.onLine`/evento de rede em `useLiveTelemetry.ts:95-108` e `useLiveTelemetry.ts:165-178`, reconexão ao voltar visibilidade se não estiver LIVE em `useLiveTelemetry.ts:180-185`) e em testes unitários Vitest com `EventSource` mockado/falho (`src/hooks/__tests__/useLiveTelemetry.test.ts:66-104` e `src/hooks/__tests__/useLiveTelemetry.test.ts:166-187`, localizados por busca). Nenhuma spec Playwright quebra o stream em navegador real (busca: 0 `EventSource`, 0 abort de rota nas specs).

### 2.3 Módulos de feature (API + render/persistência de UI)

Padrão repetido: setup via `POST /api/settings` com asserção estrita de 200 (`expect(setupRes.status()).toBe(200)`), depois contrato de endpoint (401 frouxo `[401,500]` + método 405 + headers `Cache-Control` + campos tipados), depois UI com edição de formulário, clique em salvar, feedback `role="alert"` contendo "salvas com sucesso", `page.reload()` e conferência de persistência, e widgets no dashboard/kiosk frequentemente condicionais.

**`e2e/auto-storm-flow.spec.ts` (8 testes).** Setup com `isAutoStormActive`, reserva 85, chuva 20mm, pré-carga AC (`auto-storm-flow.spec.ts:42-61`).
- `GET /api/weather/forecast`: 401 frouxo sem sessão; POST/PUT/DELETE → 405 `Allow: GET`; usuário sem coordenadas → `[400,404]` com mensagem de coordenadas quando 400 (`auto-storm-flow.spec.ts:94-122`); com coordenadas → 200 com `assessment` completo e reflexo dos parâmetros semeados (`auto-storm-flow.spec.ts:124-166`). Este 200 depende de provedor externo (ver 1.4.5).
- WeatherWidget no dashboard: seção `aria-label="Previsão do Tempo e Defesa Meteorológica"`, badge de severidade e botão de atualização clicável (`auto-storm-flow.spec.ts:170-211`).
- Card Auto-Storm em `/automations`: checkbox, sliders de reserva (50–100) e chuva (5–150), pré-carga; edita para 90/35, salva, feedback e persistência após reload (`auto-storm-flow.spec.ts:215-288`).
- StormAlertBanner: injeta `isStormAlertActive:true` via `page.route` sobre `dashboard-status` (`auto-storm-flow.spec.ts:302-314`), mas só asseveram o conteúdo se `banner.isVisible()` (`auto-storm-flow.spec.ts:336-349`) — se o banner não renderizar, o teste passa em branco.
- Mini-widget no kiosk: condicional `isVisible()` após `waitForTimeout(1000)` (`auto-storm-flow.spec.ts:356-391`).

**`e2e/battery-health.spec.ts` (6 testes).** Setup térmico (throttle 42 °C, cutoff 48 °C, recovery 44 °C, 200 W; `battery-health.spec.ts:42-62`).
- `GET /api/battery/health`: contrato com `thermalRiskLevel` no enum, limiares ordenados, `nominalLifespanCycles === 3000` (`battery-health.spec.ts:134-135`), saúde em (0,100], `recentThermalTrend` array (`battery-health.spec.ts:96-146`).
- Card de proteção térmica em `/automations`: switch + 3 sliders com min/max asseverados, edita para 41/49/250, persiste após reload (`battery-health.spec.ts:150-228`).
- BatteryHealthWidget no dashboard: SOH/ciclos/grandezas/temperatura, `progressbar` e link "Ajustar Limiares Térmicos" → `/automations` (`battery-health.spec.ts:232-278`).
- Mini-widget térmico no kiosk: condicional (ver 1.4.2).

**`e2e/tariff-time-of-use.spec.ts` (6 testes).** Setup Tarifa Branca completa em horário de São Paulo (`tariff-time-of-use.spec.ts:42-70`).
- `GET /api/tariff/status`: `currentPeriod` no enum, `currentRate > 0`, `nextTransition` com `period` no enum e `minutesRemaining` numérico (`tariff-time-of-use.spec.ts:103-141`). Não fixa o relógio: qualquer período corrente passa, e nenhuma transição de fronteira (início/fim de ponta) é exercitada.
- Card Tarifa Branca em `/automations`: switches, horários pico/intermediário, slider de reserva 10–50 e tarifas; edita e persiste (`tariff-time-of-use.spec.ts:145-243`).
- TariffStatusBadge no dashboard por texto (`PONTA|INTERMEDIÁRIO|FORA DE PONTA|...|R$`, `tariff-time-of-use.spec.ts:247-278`) e mini-indicador no kiosk condicional (`tariff-time-of-use.spec.ts:282-320`).

**`e2e/payback-roi.spec.ts` (10 testes).** Setup com `totalCapexBrl: 0` para o estado não configurado (`payback-roi.spec.ts:42-58`).
- `GET /api/finance/payback`: contrato de amortização/break-even/projeção 10 anos (`payback-roi.spec.ts:130-160`); POST sem `Origin`/`Referer` aceita `[403, 400]` (`payback-roi.spec.ts:93-111`) — mais frouxo que o CSRF estrito de `sec-etapa4`.
- Dashboard não configurado: CTA "Configurar Investimento (CAPEX)" → `/settings` (`payback-roi.spec.ts:164-202`). Formulário CAPEX em `/settings`: preenche 9500, data, inflação, meta e notas, persiste após reload (`payback-roi.spec.ts:206-274`). Dashboard configurado: `progressbar` de amortização, valor 9500/`Amortizado` no texto e link para `/statistics` (`payback-roi.spec.ts:278-323`). Curva em `/statistics`: SVG `preserveAspectRatio`, ponto de break-even implícito por presença do gráfico e cards de projeção (`payback-roi.spec.ts:327-375`).
- Mobile: alvos checados com `Math.max(width,height) >= 38` (`payback-roi.spec.ts:428-432`) — limiar menor que os 44px das demais specs — e apenas sobre links/botões dentro de `#curva-payback`, se existirem.

**`e2e/analytical-reports.spec.ts` (7 testes).** Setup de tarifa dinâmica (`analytical-reports.spec.ts:42-60`).
- `GET /api/reports/export`: 401 frouxo; métodos mutantes → 405; `Cache-Control` `no-store`+`no-cache`; JSON 30d com `summary` (KPIs, economia pico/fora de pico, cobertura solar), métricas ATS com duty cycles somando ~100 (`analytical-reports.spec.ts:153-156`) e `bmsHealthSummary` (`analytical-reports.spec.ts:111-165`); CSV 7d com `text/csv`, `Content-Disposition: attachment` nomeando `wattflow-relatorio-7d` e cabeçalhos de texto (`analytical-reports.spec.ts:167-191`); `format=pdf` retorna `text/html` inline com `@page { size: A4 portrait;` — ou seja, valida a página de impressão, não um PDF binário (`analytical-reports.spec.ts:193-216`).
- Modal em `/statistics`: botão "Exportar Relatório" abre `role="dialog"` `aria-modal="true"`, períodos 24h/7d/30d/mês/personalizado com datas condicionais, delimitador `;`/`,`, botões CSV/PDF presentes, fechamentos por Escape, X e backdrop (`analytical-reports.spec.ts:220-319`). Não asseveram o download em si pela UI (o download é validado só via API).

**`e2e/multitemporal-kiosk.spec.ts` (5 testes).**
- `GET /api/statistics/history`: 401 frouxo; `range=24h` 200 com `points[]`; `range=today-vs-yesterday` com `comparison.todayPoints`/`yesterdayPoints` (`multitemporal-kiosk.spec.ts:40-72`).
- `GET /api/statistics/export?range=7d`: CSV com BOM UTF-8 (`charCodeAt(0) === 0xfeff`), `attachment`, cabeçalhos `Data_Hora` etc. (`multitemporal-kiosk.spec.ts:74-105`). O título promete sanitização anti formula-injection, mas o corpo só asseveram BOM e cabeçalhos — nenhuma célula maliciosa é plantada/conferida.
- Kiosk: botão de acesso no header → `/kiosk` (`multitemporal-kiosk.spec.ts:131-159`); fundo OLED `rgb(0, 0, 0)`, relógio, cards Geração/Carga/Balanço, diagrama (Painéis PV, EcoFlow BMS, Chave ATS, Residência) e botão fullscreen (`multitemporal-kiosk.spec.ts:161-212`), com retorno antecipado se `/login`.
- `/statistics`: pills Hoje vs Ontem/24 Horas/7 Dias/30 Dias/Anual, link de export CSV e botão "Imprimir relatório" (`multitemporal-kiosk.spec.ts:238-278`). Não clica nas pills nem baixa arquivo pela UI.

### 2.4 Cobertura de rotas (contagem de `goto`)

Busca textual por `page.goto("...")` nas specs: `/` 11×, `/statistics` 6×, `/kiosk` 5×, `/login` 3×, `/automations` 3×, `/settings` 2×, `/profile` 1×, **`/devices` 0×, `/register` 0×**. Consequências:

- A tela de cadastro (`register.tsx`) nunca é dirigida por UI; o registro é exercitado só como API de setup.
- `/profile` aparece uma vez (setup de TOTP em `sec-etapa2.spec.ts:61`); troca de dados/senha por UI, lista de sessões e remoção de passkeys da tela não têm teste de UI (há cobertura de API em `sec-etapa3`/`sec-etapa4`).
- `/settings` por UI só cobre BYOK (`sec-etapa2`) e CAPEX (`payback-roi`); descoberta de dispositivos, geolocalização e notificações push/teste não têm E2E.
- Buscas textuais nas specs: `test-control` **0**, `storm-mode` **0** (o POST manual do toggle e o POST de controle AC nunca são disparados por spec), `EventSource` **0**, clique duplo **0**, `setOffline`/abort de rota **0**. As únicas ocorrências de `/api/sync` são guardas de método/token (`sec-etapa4.spec.ts:121-133`, `security-hardening.spec.ts:34-40`); o POST de sincronização manual não é exercitado.

### 2.5 Mapa de jornadas das páginas (`src/pages/*.tsx`, raiz)

Mapeamento por leitura/busca dos componentes (exports, chamadas `/api/`, títulos/`aria-label`); detalhe interno de cada tela é responsabilidade das demais auditorias.

- `src/pages/index.tsx` — `DashboardPage` (`index.tsx:94`): `dashboard-status` (`index.tsx:176`), `settings` (`index.tsx:192`), `statistics` (`index.tsx:211`), toggle storm `POST /api/storm-mode` (`index.tsx:263`, handler em `index.tsx:259-292`, sem confirmação digitada), `POST /api/sync` (`index.tsx:298`, handler `index.tsx:294-313`), `appliances` (`index.tsx:130`); telemetria ao vivo via hook (seção 2.2) e polling de estatísticas pesadas a cada 120s condicionado à visibilidade (`index.tsx:253-257`).
- `src/pages/login.tsx` — `LoginPage` (`login.tsx:21`): `POST /api/auth/login` (`login.tsx:39`), `POST /api/auth/login-2fa` (`login.tsx:95`), campo TOTP e "manter conectado" (`#login-remember-me` conferido em `mobile-pwa.spec.ts:123-125`).
- `src/pages/register.tsx` — `RegisterPage` (`register.tsx:23`): `POST /api/auth/register` (`register.tsx:46`). UI sem E2E.
- `src/pages/profile.tsx` — `ProfilePage` (`profile.tsx:67`): `auth/profile` (`profile.tsx:121`, `profile.tsx:286`), `auth/sessions` listar/revogar (`profile.tsx:147`, `profile.tsx:191`, `profile.tsx:229`), `change-password` (`profile.tsx:338`), `2fa` setup/enable/disable (`profile.tsx:369`, `profile.tsx:400`, `profile.tsx:441`), `passkey` listar/remover (`profile.tsx:488`, `profile.tsx:548`, `profile.tsx:586`); seções "Dados Pessoais e E-mail" (`profile.tsx:844`), "Segurança & Alteração de Senha" (`profile.tsx:974`), "Autenticação em Duas Etapas (2FA)" (`profile.tsx:1129`), "Chaves de Acesso (Passkeys / Biometria)" (`profile.tsx:1341`), "Sessões Ativas e Dispositivos Autorizados" (`profile.tsx:1447`).
- `src/pages/settings.tsx` — `SettingsPage` (`settings.tsx:74`): `GET/POST /api/settings` (`settings.tsx:170`, `settings.tsx:281`), descoberta (`settings.tsx:345`, path `/api/ecoflow/discover-devices` conforme escrito na página), `test-notification` (`settings.tsx:394`, `settings.tsx:424`), push `public-key`/`subscribe`/`test` (`settings.tsx:474`, `settings.tsx:505`, `settings.tsx:549`).
- `src/pages/automations.tsx` — `AutomationsPage` (`automations.tsx:108`): `automations`+`settings` (`automations.tsx:179-180`, `automations.tsx:339-362`), `weather/forecast` (`automations.tsx:238`); cartões de limiares AC (ligar/desligar), Auto-Storm, pré-carga, Tarifa Branca/reserva de ponta, histerese e cortes solar/nublado (`automations.tsx:571-1041`, pelos `aria-label`).
- `src/pages/statistics.tsx` — `StatisticsPage` (`statistics.tsx:110`): `statistics/history` (`statistics.tsx:139`), `statistics` (`statistics.tsx:162`), `finance/payback` (`statistics.tsx:186`); histórico multitemporal ("Histórico Multitemporal e Curva Sobreposta", `statistics.tsx:1011`), botão de imprimir (`statistics.tsx:1061`), tabela de amostras (`statistics.tsx:2149`, `statistics.tsx:2274`).
- `src/pages/kiosk.tsx` — `KioskPage` (`kiosk.tsx:52`): `statistics` (`kiosk.tsx:162`), relógio com `setInterval` de 1s (`kiosk.tsx:84`), fullscreen/sair (`kiosk.tsx:387`, `kiosk.tsx:396`), título sr-only (`kiosk.tsx:285`).
- `src/pages/devices.tsx` — `DevicesPage` (`devices.tsx:60`): **a jornada de controle físico**. Modal de confirmação de segurança com palavra esperada (`devices.tsx:96-105`; palavras esperadas montadas em `devices.tsx:409-445`), gate que retorna sem POST se o texto não casar (`devices.tsx:447-454` — conferência em `devices.tsx:449-450`, fechamento do modal antes do envio em `devices.tsx:452`), `POST /api/test-control` (`devices.tsx:460`, corpo em `devices.tsx:463-468`), descoberta (`devices.tsx:557`), `appliances` (`devices.tsx:176`, `devices.tsx:206`, `devices.tsx:256`, `devices.tsx:298`), `reports/export` (`devices.tsx:600`), botões de telemetria/ligar/desligar (`devices.tsx:1468-1486`) e o diálogo renderizado (`devices.tsx:1783-1836`). **Cobertura E2E: nenhuma** (0 `goto("/devices")`, 0 `test-control`/`storm-mode` nas specs) e fora do smoke (`/devices` ausente da allowlist do proxy, `android-proxy.mjs:31` e `android-proxy.mjs:48`; seguir esse link dentro da PWA sob o proxy cairia em 404 de página não listada no proxy — inferência a partir das listas lidas).
- `_app.tsx`/`_document.tsx` (`_app.tsx:8`, `_document.tsx:3`): shell, sem jornada própria auditável aqui.

## 3. Execução nesta sessão: comandos reais, resultados reais e bloqueios

Nada abaixo foi inventado: cada item corresponde a uma chamada de shell executada nesta sessão de auditoria. Nenhum comando tocou o `.env` real, credenciais reais, a API da EcoFlow ou qualquer serviço de produção. As skills de navegador/dispositivos não foram acionadas; todo o shell rodou sob o sandbox da sessão, que só permite escrita dentro da pasta da role e do temp da sessão — restrição que explica a maioria dos bloqueios.

### 3.1 Ambiente observado (somente leitura)

- Portas 3000, 3001, 3005 e 5432 **livres** (`Get-NetTCPConnection -State Listen` filtrado): nenhum backend ou PostgreSQL escutando no momento da checagem.
- Ferramentas no PATH: `node` v24.22.3, `npm`, `npx`, `docker`, `adb` presentes; `psql` ausente. `.next/BUILD_ID` presente (existe build anterior); `@playwright/test` presente em `node_modules`.

### 3.2 Listagem de testes (`--list`): sucesso parcial com erro do reporter HTML

- Tentativa 1: `npx playwright test --list` (cwd no repo). Resultado: exit 1, `EPERM: operation not permitted, mkdir 'C:\Users\admin\AppData\Local\Temp\playwright-transform-cache\8e'` — o sandbox nega escrita no Temp real do usuário.
- Tentativa 2: mesmas variáveis `TEMP`/`TMP` redirecionadas para a raiz temporária permitida da sessão, mesmo comando. Resultado: a listagem completa das 74 specs foi impressa, terminando em `Total: 74 tests in 12 files`, e então exit 1 com `EPERM: operation not permitted, open 'G:\projetos\wattflow\playwright-report\index.html'` — o reporter HTML tenta escrever o relatório dentro do repo, fora da raiz gravável do sandbox. O arquivo pré-existente não foi alterado (tamanho 536.246 bytes e `LastWriteTime` 20/11/2026 09:39:08 inalterados, conferidos depois com `Get-Item`).
- Escopo seguro respeitado: `--list` não sobe o `webServer` da configuração, não abre navegador e não executa teste; nenhum banco, `.env` ou API externa foi tocado. O total 74 confere com a contagem estática da seção 1.3.

### 3.3 Suíte completa (`npm run test:e2e`): não executada — bloqueios

Não rodei a suíte completa. Bloqueios concretos, em ordem de dureza:

1. **Banco descartável não confirmado.** As specs exigem registro real com 201 (nas de segurança) e `POST /api/settings` 200 (nas de feature), ou seja, um PostgreSQL funcional. O smoke documentado exige explicitamente um "PostgreSQL descartável" com `DATABASE_URL` própria do checkout de teste (`android/README.md:31`, `android/README.md:37`). Nesta máquina não há listener na 5432, não há `psql` e nenhum lugar no repo auditado confirma uma instância descartável isolada; usar qualquer `DATABASE_URL` preexistente arriscaria gravar contas/dados sintéticos num banco real. `prisma:push` contra um banco não confirmado foi descartado por segurança.
2. **`.env` real proibido e carregável pelo Next.** A missão veda o `.env` real. O `webServer` da configuração espalha `...process.env` (`playwright.config.ts:31`) e o Next carrega os arquivos `.env*` do checkout no `next start`; sem um checkout descartável com `.env` próprio de teste, não há garantia de isolamento total de segredos apenas com overrides pontuais.
3. **Cron local ligado por padrão.** `DISABLE_LOCAL_CRON` cai em `false` salvo `E2E_DISABLE_LOCAL_CRON` definido (`playwright.config.ts:44-45`); com o banco errado, o cron local poderia coletar/exercitar integrações durante a suíte.
4. **Escritas do repo negadas pelo sandbox.** Comprovado em 3.2 (reporter HTML) e em 3.4 (listen): a sessão não escreve em `playwright-report/`, `.next` etc. Um `next start` completo + suíte tenderia a falhar de forma espúria ou, pior, reutilizar um servidor alheio (`reuseExistingServer`, `playwright.config.ts:28`).
5. **Contrato com rede externa.** O 200 de `/api/weather/forecast` (`auto-storm-flow.spec.ts:124-166`) depende de provedor meteorológico real (1.4.5), o que fere a exigência de rodar somente com fixtures locais documentados.

Para rodar a suíte de forma segura, o pré-requisito é o ambiente do próprio README de smoke: checkout descartável, PostgreSQL descartável confirmado (`android/README.md:37`), `npm ci`, `npm run prisma:push` só com a URL de teste confirmada, segredos sintéticos próprios, `ALLOW_PUBLIC_REGISTRATION=true`, `DISABLE_LOCAL_CRON=true` (`android/README.md:31`) — mais, para esta suíte, `E2E_DISABLE_LOCAL_CRON=true`. Esse ambiente não existia nesta sessão.

### 3.4 Smoke do proxy Android: tentativas com resultado real (não executado até o fim)

O smoke documentado (`android/README.md:43-49`) exige, nesta ordem: backend descartável em `127.0.0.1:3000`; `node e2e/fixtures/android-proxy.mjs` em `127.0.0.1:3001`; navegador/APK apontando para o proxy (`adb reverse tcp:3000 tcp:3001` no dispositivo, `android/README.md:43`); conta sintética; e conferência manual dos valores e do log de controles (`android/README.md:47-49`). Nesta sessão:

- Tentativa 1 (inválida, descartada): `Start-Process` com o mesmo arquivo para stdout e stderr falhou no próprio PowerShell ("RedirectStandardOutput e RedirectStandardError são iguais"); o proxy **nunca subiu**. As sondagens `curl` seguintes foram interceptadas pelo proxy HTTP do ambiente (`HTTP_PROXY=http://127.0.0.1:54222`, observado na tentativa 2) e retornaram um 502 textual de terceiros (respostas 2–4) — **não são evidência do nosso proxy** e foram descartadas.
- Tentativa 2 (válida): saídas separadas + `curl --noproxy '*'`. O processo Node subiu como PID 21960 e **terminou imediatamente** com `Error: listen EACCES: permission denied 127.0.0.1:3001` (`node:net`, stack no stderr capturado). `Get-NetTCPConnection` confirmou "listener3001 => NENHUM"; as sondagens saíram vazias; o processo foi encerrado/limpo e a porta conferida livre ao final. Ou seja: **o sandbox desta sessão nega escuta em loopback**, então nem o proxy (3001) nem um backend descartável (3000) podem subir aqui.
- Mesmo sem o bloqueio de porta, o smoke completo estava inviável: não há backend descartável na 3000 (porta livre, 3.1) e as rotas-fixture chamam o upstream para autenticar (`android-proxy.mjs:82-89`), retornando 502 sem ele; e a conferência pelo APK/emulador com `adb reverse` está fora do escopo seguro desta sessão (exigiria o backend descartável acima).

Conclusão da seção: a evidência executável produzida é (a) a listagem de 74 testes, (b) a prova de EPERM/EACCES do sandbox para escritas no repo e escuta em loopback, e (c) a análise estática integral das seções 1, 2 e 4. Os comportamentos do proxy descritos na seção 1.5 são leitura de código + documentação (`android/README.md:47-49`), não observação de execução do smoke. Nenhuma escalação para fora do sandbox foi tentada (não autorizada) e nenhum processo ficou rodando: a porta 3001 foi conferida livre após as tentativas.

## 4. Cenários de concorrência/offline hoje sem cobertura E2E

Escala: "0 nas specs" = busca textual com zero ocorrências em `e2e/*.spec.ts` nesta sessão. "Só unitário/manual" indica onde a cobertura existe hoje fora do Playwright.

| ID | Cenário | Cobertura hoje | Onde tratado hoje / risco |
| --- | --- | --- | --- |
| C1 | **Duas abas/sessões controlando o mesmo dispositivo** (AB ligam/desligam AC, salvam settings, alternam storm) | 0 nas specs. O mais próximo é reuso sequencial de cookie revogado (`sec-etapa3.spec.ts:98-128`) | Semântica de conflito (último vence? versão otimista?) nunca é exercitada por duas sessões vivas. No código web, o modal fecha antes do POST (`devices.tsx:452`) e o storm aplica o valor otimista local após sucesso (`index.tsx:269-270`): uma segunda aba só converge na próxima leitura/polling — comportamento nunca asseverado em E2E. |
| C2 | **SSE cai e volta** (queda no meio, janela de erro, telemetria recuperada) | 0 nas specs (0 `EventSource`); headers e presença do indicador apenas (`live-telemetry-sse.spec.ts:50-95`, `live-telemetry-sse.spec.ts:121-253`) | Sequência completa só como roteiro manual do proxy (fecha 6s → 503 entre 6–13s → recupera 13s, `android-proxy.mjs:145-166`) e transição de estados em unitários com mock (`useLiveTelemetry.test.ts:66-104`, `useLiveTelemetry.test.ts:166-187`). O caminho do controlador está em `useLiveTelemetry.ts:218-233` (fallback + reconexão agendada). Falta E2E em navegador: valor na tela durante a janela, selo POLLING→LIVE, sem piscar para zero. |
| C3 | **Polling sobreposto** (SSE+polling 5s, polling pesado 120s, sync manual, visibility) | 0 nas specs | Guardas em código: timer único (`useLiveTelemetry.ts:243-244`), `stopPolling` ao abrir LIVE (`useLiveTelemetry.ts:200-205`), reconexão ao voltar visibilidade se não-LIVE (`useLiveTelemetry.ts:180-185`), estatísticas pesadas com polling por visibilidade (`index.tsx:253-257`) ao lado do sync manual (`index.tsx:294-313`). Unitários cobrem reconexão/backoff com fakes; montagem dupla em React (StrictMode), flap de visibilidade em navegador e concorrência sync×poll em voo nunca são asseverados em E2E (contagem de requisições). |
| C4 | **Clique duplo / tap repetido em controle AC e storm-mode** | 0 nas specs (0 clique duplo) | AC: texto inválido retorna antes do POST (`devices.tsx:449-450`) e o modal fecha antes do envio (`devices.tsx:452-453`), o que reduz reenvio pelo modal — mas nada prova "exatamente 1 POST". Storm/sync marcam estado `isToggling*`/`isSyncing` (`index.tsx:260`, `index.tsx:295`, com `finally` resetando em `index.tsx:289-291` e `index.tsx:310-312`); se o botão não desabilitar em voo, dois POSTs com o mesmo `nextMode` negado são possíveis pela negação local (`index.tsx:262`) — hipótese de leitura, não observada. O proxy conta POSTs (`android-proxy.mjs:182-183`), mas a conferência é manual (`android/README.md:49`). |
| C5 | **App fecha/mata no meio de um POST de controle** | 0 nas specs (nenhum fechamento de página/contexto durante requisição) | Ambiguidade estado-aplicado × cliente-incerto nunca é exercitada. Os payloads lidos não carregam chave de idempotência: AC envia `{actionTarget, ecoflowEndpointRegion, ecoflowAccessKey, ecoflowSerialNumber}` (`devices.tsx:463-468`) e storm envia `{isStormModeActive}` (`index.tsx:266`). Requisito para o nativo (seção 5, N17): reconciliar pelo estado do servidor pós-reabertura, nunca reenviar automaticamente. |
| C6 | **Relógio/timeout** (fronteira TOTP ±30s, fronteira de tarifa, timeout de requisição) | Nenhuma spec lida avança relógio de página/servidor. TOTP é gerado com `Date.now()` da máquina de teste (enable usa −30s, `sec-etapa2.spec.ts:77`); tarifa asseveram só tipo/enum de `nextTransition` (`tariff-time-of-use.spec.ts:137-140`) | Teste sensível a borda de janela e a drift entre relógio do cliente/servidor. A linha do tempo do proxy também é wall-clock (`android-proxy.mjs:92`), não um relógio injetável — o nativo precisa de relógio fake dos dois lados (app + fixture). |
| C7 | **Cron do servidor durante o uso** (job muda estado/automação enquanto o usuário está na tela) | 0 asserções; e o `webServer` da suíte deixa o cron local ligado por padrão (`playwright.config.ts:44-45`) | Arquivos de cron existem no repo (`src/pages/api/cron/daily-report.ts`, `src/pages/api/cron/telemetry-rollup.ts`, listados no inventário de rotas — conteúdo fora do escopo desta auditoria). Risco concreto: estado do dashboard/automação mudar sob um formulário aberto em `/settings`/`/automations` (sobrescrita silenciosa, selo "defesa ativa" surgindo). Nenhuma spec roda um tick de cron durante uma edição. |
| C8 | **Offline real** (perda de rede com app aberto, cold start offline, retorno da rede) | Só assets estáticos (`mobile-pwa.spec.ts:48-76`); 0 `setOffline`/abort nas specs | O controlador tem estados OFFLINE/polling/reconexão por evento de rede (`useLiveTelemetry.ts:95-108`, `useLiveTelemetry.ts:165-178`) e unitários com fakes, mas a jornada de usuário (banner offline, dado velho rotulado, controle bloqueado ou erro claro, cold start sem rede, reconexão → LIVE) não tem E2E. O service worker/offline.html só é conferido como arquivo servido. |
| C9 | **Sessão expira/revogada no meio do uso** (401 durante polling/formulário) | API cobre revogação (`sec-etapa3`); UI pós-401 não | O que a tela faz ao receber 401 no meio de um save/poll (redirect preservando rascunho? erro inline? perda silenciosa?) não é asseverado. Relevante porque troca de senha/logout revogam outras sessões (`sec-etapa3.spec.ts:98-128`). |
| C10 | **Múltiplos streams SSE da mesma conta** | 0 nas specs | O proxy compartilha uma única sequência por conta entre streams (`android/README.md:47`; estado por conta em `android-proxy.mjs:253-254`) — comportamento manual. No servidor real, duas conexões da mesma conta e o custo/efeito de N kiosks são não asseverados. |
| C11 | **Export/print e download no meio de navegação/rotação** | Modal de export cobre abrir/fechar (Escape/X/backdrop, `analytical-reports.spec.ts:299-318`); download só via API | Conclusão do download/entrega do arquivo (e, no Android, permissão de armazenamento/share) não é E2E. Rotação/troca de aba durante exportação também não. |

Resumo da seção: a lógica de resiliência (SSE→polling, reconexão, offline por `navigator.onLine`) está implementada no controlador e coberta por unitários; a **prova em navegador/dispositivo** dessas transições, e qualquer prova de concorrência em torno dos POSTs de controle, não existe hoje. O único substrato que exercita esses caminhos é o smoke manual do proxy — cujos oráculos são o olho do operador e o log textual de contagem no terminal (`android-proxy.mjs:183`).

## 5. Matriz E2E proposta para o app Android nativo

Stack-agnóstica (vale para Flutter `integration_test`/Patrol ou Kotlin + Compose UI Test/UIAutomator, conforme decisão de stack fora desta auditoria). Convenções obrigatórias para todos os cenários:

- **Fixture server determinístico em loopback** reaproveitando os payloads do proxy atual: o stub deve implementar a linha do tempo SSE (baseline → queda → fallback → recuperação), os modos `success`/`failure`/`rate-limit` de controle (`android-proxy.mjs:8-11`) e as respostas sintéticas de estatísticas/settings já existentes. Reutilizar `e2e/fixtures/android-proxy.mjs` como ponto de partida é aceitável; o que não pode continuar manual é o oráculo:
- **Oráculo de POST contado.** O stub expõe contador de POSTs por rota/ação legível pelo teste (a contagem já existe no estado da sessão, `android-proxy.mjs:182-183`; falta apenas consulta asseverável). Todo cenário de controle asseveram contador: "exatamente 1 POST" ou "0 POST extra" são asserções de teste, não leitura de log.
- **Setup falhou = teste falhou.** Proibidos os padrões da suíte web: sem retorno antecipado em redirect para login, sem `if (isVisible())` para asserção principal, sem aceitar `[401, 500]`. Cada cenário começa asseverando sessão/estado no stub.
- **Relógio injetável** nos dois lados (app + stub) para fronteiras de TOTP/tarifa; **seed** por cenário (conta sintética + estado inicial explícito no stub), nunca `Date.now()` no e-mail como isolamento.
- **Evidência**: cada cenário deve produzir, em falha, screenshot/vídeo da tela + log do stub (requisições, contadores, timeline). Timeout de descoberta de elemento explícito; proibido `sleep` fixo como sincronização (esperar eventos/valores do stub).

### 5.1 Núcleo (smoke e sessão)

**N01 — Smoke de abertura e login com senha.**
Objetivo: cold start cai no login; conta sintética entra e chega ao dashboard.
Pré-condição: stub no ar com conta sintética válida (sem 2FA), backend descartável ou stub completo de auth.
Passos: abrir app → asseverar tela de login → digitar e-mail/senha → Entrar → aguardar dashboard.
Esperado: dashboard visível com valores da fixture (95% / 1.400 W / 420 W, `live-telemetry.json:1-9`); contador de `POST /api/auth/login` == 1; nenhum POST de controle.

**N02 — Login com credenciais inválidas.**
Objetivo: erro amigável sem sessão parcial.
Pré-condição: stub com conta conhecida.
Passos: senha errada → Entrar.
Esperado: mensagem de erro legível na tela, permanece no login, `GET /me` segue não autenticado (oráculo no stub), campos preservados (e-mail) sem vazar senha em log/estado.

**N03 — Jornada TOTP completa (setup → enable → logout → login com código).**
Objetivo: portar `sec-etapa2.spec.ts:46-137` para o nativo, incluindo "sem sessão antes do 2FA".
Pré-condição: conta sintética sem 2FA; relógio do emulador sincronizado com o stub (ou relógio fake compartilhado).
Passos: registro/login → Perfil → Configurar 2FA → capturar segredo → gerar código (helper do teste, como em `sec-etapa2.spec.ts:28-43`) + senha atual → Ativar → logout → login senha → asseverar tela de código sem sessão → código → Entrar.
Esperado: `requiresTwoFactor` reconhecido pela UI; nenhuma tela autenticada antes do código; após o código, dashboard; sessão persistida (ver N06).

**N04 — TOTP errado e repetido (anti-replay).**
Objetivo: portar `sec-etapa4.spec.ts:141-208` + caso negativo.
Pré-condição: conta com 2FA ativo no stub.
Passos: login senha → código errado → Entrar; depois fluxo correto → reusar o mesmo código+challenge.
Esperado: primeiro erro mantém na tela de 2FA com mensagem clara; código válido entra; reuso retorna erro amigável e **não** cria sessão (oráculo no stub).

**N05 — Registro (somente se a tela migrar) e política de senha.**
Pré-condição: stub com `ALLOW_PUBLIC_REGISTRATION` alternável.
Passos: registrar com senha < 12 chars; depois com senha válida; (variante) registro desabilitado.
Esperado: erro no campo para senha curta (porta `sec-etapa3.spec.ts:4-17`); sucesso cria conta e entra; com registro desabilitado, entrada de cadastro some/bloqueia com mensagem.

**N06 — Persistência de sessão e logout.**
Objetivo: cobrir o risco que hoje só está documentado manualmente para cookie de TWA (`android/README.md:89-91`), agora no armazenamento nativo.
Pré-condição: sessão ativa (N01/N03).
Passos: `force-stop` + reabrir; Recentes → voltar; logout → Back do sistema → tentar abrir rota protegida (ex.: deep link/dashboard).
Esperado: após reabrir, continua autenticado sem redigitar; após logout, rota protegida redireciona ao login e Back não restaura tela autenticada. Registrar também o intervalo login→force-stop no relatório do teste (a lição do `android/README.md:91` é não presumir persistência imediata).

### 5.2 Dashboard em tempo real, queda e retorno

**N07 — Telemetria ao vivo inicial.**
Pré-condição: stub em modo timeline desde o início; sessão ativa.
Passos: abrir dashboard e observar as duas primeiras amostras.
Esperado: 95% / 1.400 W / 420 W e, sem qualquer ação, atualização para 72% / 620 W / 180 W (`android-proxy.mjs:6`, `android/README.md:47`) — prova de que o stream (SSE ou equivalente) atualiza a UI.

**N08 — SSE cai, app usa fallback, SSE volta (automatiza o passo manual 1 do README).**
Pré-condição: N07 estável; stub com janela de queda programada (fechar stream aos 6s, erro 6–13s, recuperar aos 13s, `android-proxy.mjs:145-166`).
Passos: aguardar a janela de queda; observar selo/valores; aguardar recuperação.
Esperado: durante a queda, indicador sai de "tempo real" para fallback/polling e os valores passam aos da amostra de fallback (48% / 240 W / 0 W, AC desligada, `android-proxy.mjs:93-95`) **sem zerar nem congelar**; após a recuperação, 87% / 910 W / 360 W e selo de tempo real de volta (`android/README.md:47`). Asserções devem falhar se qualquer etapa não ocorrer no prazo — é o substituto automatizado da conferência manual.

**N09 — Sem polling duplicado em transições.**
Objetivo: provar a guarda de timer único (`useLiveTelemetry.ts:243-244`) em dispositivo, incluindo background/foreground.
Pré-condição: N08 em janela de fallback; stub contando requisições por rota.
Passos: forçar background → foreground repetidas vezes durante o fallback; rotacionar (se a tela permitir).
Esperado: cadência de polling no stub ≈ intervalo contratado (sem rajadas duplicadas); uma única conexão de stream por tela; estado final correto após foreground.

### 5.3 Controle de dispositivo com confirmação (o bloco que hoje é manual)

Pré-condição comum: conta sintética "configurada" no stub (identificadores fictícios habilitam os botões, como em `android/README.md:45`), stub contando POSTs de `test-control`/`storm-mode`, modo `success` salvo indicação contrária.

**N10 — Confirmar com a palavra certa = exatamente 1 POST.**
Passos: ação de ligar saída AC → modal de confirmação → digitar exatamente a palavra esperada → confirmar uma vez.
Esperado: contador `POST /api/test-control` com `ECOFLOW_ON` == 1; feedback de sucesso; UI reflete AC ligada (valor de saída coerente com a telemetria do stub). Espelha `android/README.md:49` ("A confirmação válida deve gerar um único POST").

**N11 — Cancelar = 0 POST extra.**
Passos: abrir o modal, Cancelar; repetir abrindo pelo outro botão (desligar).
Esperado: contador inalterado; modal fecha; estado AC inalterado na UI e no stub.

**N12 — Texto inválido = 0 POST, modal permanece.**
Passos: digitar texto diferente da palavra esperada (incluir caixa/espaços como casos) → Confirmar.
Esperado: **nenhum POST** (contador inalterado — comportamento já implementado na web em `devices.tsx:449-450`, agora provado em E2E); modal continua aberto com erro inline; em seguida, corrigir o texto e confirmar gera exatamente 1 POST. Este é o cenário explicitamente pedido no passo manual de `android/README.md:49`, automatizado.

**N13 — Cliques/taps repetidos em voo = exatamente 1 POST.**
Passos: durante o POST em andamento (stub com atraso artificial de 2–5s), tocar repetidamente em Confirmar; analogamente, tocar repetidamente no toggle de storm-mode.
Esperado: contador == 1 para cada ação; botão(ões) desabilitados durante o voo; ao concluir, um único feedback. Cobre C4.

**N14 — Storm-mode liga/desliga com um POST cada.**
Passos: dashboard → alternar storm (liga) → asseverar banner/estado; alternar de novo (desliga).
Esperado: um `POST /api/storm-mode` por alternância com o valor esperado (`index.tsx:263-267`); banner aparece/some; `dashboard-status` subsequente coerente. (Hoje: 0 cobertura, seção 2.4.)

**N15 — Falha de negócio (HTTP 200 com `success:false`) não muda o estado exibido.**
Pré-condição: stub em modo `failure` (`android-proxy.mjs:188-195`).
Passos: confirmar controle válido.
Esperado: erro amigável na tela ("Falha na comutação" ou equivalente), estado AC exibido permanece o anterior, contador == 1 (a tentativa aconteceu; o efeito, não).

**N16 — Rate-limit 429 com `Retry-After`.**
Pré-condição: stub em modo `rate-limit` (429 + `Retry-After: 30`, `android-proxy.mjs:184-187`).
Passos: confirmar controle; observar mensagem/contagem regressiva; tentar de novo dentro da janela; aguardar a janela (relógio fake do stub) e confirmar.
Esperado: mensagem cita a espera; nenhuma rajada de POSTs dentro da janela (contador não cresce em tentativas bloqueadas na UI); após a janela, um novo confirmar = +1 POST.

**N17 — Matar o app no meio do POST: reconciliar, nunca reenviar.**
Pré-condição: stub com atraso de 5s na resposta de controle e flag para aplicar ou não o efeito antes do atraso (duas variantes).
Passos: confirmar → durante o atraso, matar o app (`force-stop`/kill do processo de teste) → reabrir → resumir sessão → ler dashboard.
Esperado: ao reabrir, a UI mostra o **estado real do servidor** (de `dashboard-status`/leitura equivalente) nas duas variantes — aplicada ou não aplicada — sem reenviar o POST automaticamente (contador não cresce na reabertura). A decisão de repetir a ação é do usuário. Cobre C5.

**N18 — Duas sessões, um dispositivo (concorrência).**
Pré-condição: mesmo stub/conta em dois clientes (dois emuladores, ou app + sessão web contra o mesmo stub).
Passos: sessão A liga AC e alterna storm; sessão B (já aberta) deve refletir sem ação local; B desliga AC; A reflete; salvamentos de settings concorrentes (A e B editam campos diferentes e o mesmo campo).
Esperado: convergência ao estado do servidor em ambas em até um ciclo de atualização; nenhum crash/estado fantasma; para o mesmo campo, comportamento determinístico documentado pelo teste (último POST confirmado vence, com a UI de quem perdeu recarregando o valor do servidor em vez de exibir o rascunho como salvo). Cobre C1/C10. Se a stack nativa for single-instance por dispositivo, o segundo cliente pode ser a web atual contra o mesmo backend de teste.

### 5.4 Automações e configurações

**N19 — Salvar automação persiste (1 cartão por teste).**
Objetivo: portar os testes de persistência de `/automations` (`auto-storm-flow.spec.ts:215-288`, `battery-health.spec.ts:150-228`, `tariff-time-of-use.spec.ts:145-243`) sem depender do backend real.
Pré-condição: stub de settings/automations com estado servível.
Passos (parametrizar um cartão por cenário: Auto-Storm, Térmico BMS, Tarifa Branca): alterar switch/sliders/horários → Salvar → aguardar feedback → matar/reabrir app (ou navegar e voltar).
Esperado: valores relidos de um `GET` subsequente idênticos aos salvos; feedback de sucesso visível; valor inválido (ex.: slider fora da faixa, horário invertido) é rejeitado na UI sem POST.

**N20 — Mudança externa durante edição (cron/servidor) não sobrescreve rascunho.**
Pré-condição: formulário de settings/automações aberto com edição não salva; stub altera o estado "do servidor" (como um tick de cron/automação faria, C7).
Passos: stub muda um campo sob edição → usuário salva outro campo → reler.
Esperado (contrato a fixar na implementação e asseverar aqui): ou o save preserva o campo externo, ou a UI avisa conflito/recarrega com aviso — nunca sobrescreve em silêncio nem exibe "salvo" para um valor que o servidor não tem. Este cenário nasce da lacuna C7; o esperado exato é decisão de produto do app nativo.

### 5.5 Estatísticas, exportação e configurações sensíveis

**N21 — Filtros multitemporais e comparativo.**
Pré-condição: stub `statistics/history` com séries distintas por faixa (`android-proxy.mjs:198-223`).
Passos: abrir Estatísticas → 24h → 7d → Hoje vs Ontem.
Esperado: séries mudam por faixa (valores asseverados contra o stub, não só "gráfico visível"); Hoje vs Ontem exibe pontos dos dois dias (`android/README.md:48` automatizado).

**N22 — Exportar CSV entrega arquivo íntegro.**
Pré-condição: stub `statistics/export` e/ou `reports/export` com dados conhecidos.
Passos: exportar CSV pela UI → abrir/localizar o arquivo entregue (Downloads/share target de teste) → ler o conteúdo.
Esperado: nome `*.csv` via attachment, BOM UTF-8, cabeçalhos contratuais (`Data_Hora` etc., como em `multitemporal-kiosk.spec.ts:98-104`); **incluir uma célula maliciosa** no seed para asseverar a sanitização anti formula-injection que o teste web atual promete no título mas não verifica (`multitemporal-kiosk.spec.ts:74-105`).

**N23 — Imprimir/salvar PDF (relatório).**
Pré-condição: stub `reports/export?format=pdf` no comportamento atual (HTML A4 inline, `analytical-reports.spec.ts:201-216`).
Passos: acionar Imprimir/Salvar PDF pela UI.
Esperado: conforme decisão nativa — folha de impressão do sistema abre com o relatório A4, sem download quebrado/trailing; se o nativo gerar PDF real, asseverar arquivo `%PDF` legível. O teste deve travar a decisão, não aceitar as duas saídas.

**N24 — BYOK mascarado nas configurações.**
Objetivo: portar `sec-etapa2.spec.ts:139-192` para o nativo.
Pré-condição: settings vazia no stub.
Passos: digitar chave/segredo/serial sintéticos → Salvar → fechar/reabrir Configurações → inspecionar tela, `GET settings` do stub e árvore de acessibilidade/logs do teste.
Esperado: reabrir mostra campo do segredo vazio + indicação "Configurada"/máscara; payload de leitura sem o segredo (só flag/máscara); o segredo **não** aparece em nenhum nó de UI, texto de erro ou artefato do teste. Também asseverar que o erro de validação (ex.: serial vazio) não ecoa o segredo digitado.

**N25 — Descoberta e notificações indisponíveis no ambiente (erro amigável, sem crash).**
Pré-condição: stub bloqueando descoberta/notificações como o proxy faz hoje com 404 (`android-proxy.mjs:239-241`, `android/README.md:45`).
Passos: abrir Descobrir dispositivos e pedir notificação de teste.
Esperado: mensagem clara de indisponibilidade/falha com ação de repetir; app não fecha; nenhum dado fictício é apresentado como dispositivo real. (Documenta o limite atual do smoke em vez de fingir cobertura.)

### 5.6 Offline, erros e relógio

**N26 — Perda de rede com app aberto.**
Pré-condição: dashboard LIVE (N07); stub/rede controlável (modo avião no emulador ou bloqueio no stub).
Passos: cortar a rede → observar → tentar um controle → restaurar a rede.
Esperado: banner/estado offline com última atualização rotulada (dado velho identificado, não apresentado como ao vivo); tentativa de controle não emite POST fantasma ao voltar (contador inalterado) ou falha com erro claro sem aplicar duas vezes; ao reconectar, volta a LIVE e atualiza (sem reenviar mutações pendentes automaticamente). Cobre C8.

**N27 — Cold start offline.**
Pré-condição: app com sessão/cache prévio; rede cortada antes de abrir.
Passos: abrir o app offline.
Esperado: tela útil imediata conforme política fixada (cache rotulado como último estado conhecido e/ou tela offline amigável com "tentar de novo"), sem spinner infinito (asserção com prazo); nenhuma rota protegida acessível se não houver sessão válida em cache. O esperado exato depende da política de dados locais do nativo — o teste deve fixá-la.

**N28 — Timeout de servidor lento.**
Pré-condição: stub com atraso superior ao timeout do cliente em GET e, em variante separada, em POST.
Passos: abrir dashboard (GET lento); repetir controle (POST lento).
Esperado: timeout vira erro amigável com "tentar de novo" dentro do prazo contratado; retry manual de GET refaz a leitura; retry de POST não é automático em rajada (contador cresce só com nova confirmação do usuário). Cobre C6 (parte de timeout).

**N29 — Fronteiras de relógio.**
Pré-condição: relógio fake do app + relógio do stub (cenário C6).
Passos: (a) login TOTP com o relógio do dispositivo 31s adiantado/atrasado em relação ao stub; (b) cruzar a fronteira de ponta da Tarifa Branca com o dashboard aberto.
Esperado: (a) comportamento espelha o servidor (aceita na janela dele, erro claro fora dela — sem loop, sem sessão parcial); (b) o selo de período (PONTA/INTERMEDIÁRIO/FORA DE PONTA) muda na fronteira sem reiniciar o app, e `nextTransition` seguinte é recalculado (asserção de valor, não só de tipo como em `tariff-time-of-use.spec.ts:137-140`).

**N30 — Layout/acessibilidade mobile.**
Objetivo: portar `mobile-pwa.spec.ts` com limiares honestos.
Pré-condição: viewport 360dp (e variante maior), stub servindo login/dashboard/estatísticas.
Passos/esperado: zero overflow horizontal nas telas; alvos primários ≥ 44dp (incl. navegação inferior com os destinos atuais — 5 na web, `mobile-pwa.spec.ts:209-221`; se o nativo mudar o número, o teste trava a nova decisão); campos de login com texto ≥ 16sp para não disparar zoom; teclado não cobre o botão principal (rolar até o CTA funciona, como no passo manual de viewport/teclado de `android/README.md:87`). O limiar rebaixado de 38px visto em `payback-roi.spec.ts:430` não deve ser herdado sem justificativa registrada.

**N31 — Kiosk (somente se migrar).**
Pré-condição: requisito de modo kiosk confirmado para o nativo.
Passos/esperado: fundo OLED preto, relógio andando, cards de potência, diagrama e mini-widgets de cabeçalho (clima °C, SOH/ciclos, tarifa) **obrigatoriamente** presentes com o stub determinístico — substituindo os condicionais `isVisible()` atuais (`auto-storm-flow.spec.ts:387`, `battery-health.spec.ts:317`, `tariff-time-of-use.spec.ts:316`) e o retorno antecipado por login (`multitemporal-kiosk.spec.ts:181-183`).

### 5.7 Prioridade de implantação sugerida

1. **Bloco de controle (N07–N18)** primeiro: é o risco físico real e hoje só tem smoke manual. Inclui o oráculo de contador de POST e a reconciliação pós-kill (N17), que devem virar contrato de API do nativo.
2. **Sessão/TOTP/BYOK (N01–N06, N24)** em seguida: porta fiel das specs estritas atuais, que são as mais confiáveis da suíte web.
3. **Offline/relógio/concorrência (N09, N20, N26–N29)**: exigem stub com relógio e contadores desde o dia 1; retrofit é caro.
4. **Automações/estatísticas/export (N19, N21–N23, N25)** e **layout/kiosk (N30–N31)**.

## 6. Recomendações de harness (para não repetir os vícios da suíte web)

- **Stub único com relógio, contadores e timeline programável**, reutilizando os payloads de `e2e/fixtures/android-proxy.mjs`/`live-telemetry.json` (valores de referência em `android/README.md:47-49`). Modos `success`/`failure`/`rate-limit` já existem como argv (`android-proxy.mjs:8-11`) e devem virar parâmetro de cenário, não restart manual de processo.
- **Falha de setup = falha de teste.** Nada de `if login return`, `if isVisible asserir` ou aceitar `[401,500]`: status contratados exatos (401 para não autenticado, 403 CSRF, 405 método, 429 com `Retry-After`), presença obrigatória de widgets com stub determinístico.
- **Contadores como oráculo de efeito colateral.** Todo POST mutável (login, 2FA, settings, automations, test-control, storm-mode, sync) contado no stub e asseverado (==1, ==0, ou delta exato). É a única forma de provar "cancelar/inválido = 0 POST extra" e "duplo clique = 1 POST".
- **Dois relógios fake sincronizáveis** (dispositivo/emulador + stub) para TOTP e tarifa; proibir `Date.now()`/sleep como mecanismos de tempo no teste.
- **Kill/restart como ação de teste de primeira classe** (`force-stop`, fechar e reabrir, cortar rede no meio), com asserção pós-reabertura contra o estado do stub — nunca contra a memória da UI anterior.
- **Evidência obrigatória em falha**: screenshot + hierarquia da tela + log estruturado do stub (requisições com timestamp fake, contadores, modo). Sem isso, regressão de concorrência volta a ser "conferência de olho no terminal" como hoje (`android-proxy.mjs:183`, `android/README.md:49`).
- **Manter a suíte web até a paridade**: os 74 testes atuais continuam sendo a rede de contratos de API enquanto o nativo não os substituir cenário a cenário (N03≈`sec-etapa2`, N04≈`sec-etapa4`, N24≈BYOK de `sec-etapa2`, N21/N22≈`multitemporal-kiosk`/`analytical-reports`). Aposentar uma spec web só quando o cenário nativo correspondente estiver verde com oráculo igual ou mais forte.

## 7. Limites e riscos desta auditoria

- **Nenhuma suíte foi executada até o fim** (seção 3): inventário, contagens e lacunas são de leitura integral + buscas textuais + listagem real de 74 testes. Os helpers de TOTP das specs, os tempos do proxy e as guardas citadas foram lidos, não rodados. Comportamentos marcados como "inferência" ou "hipótese de leitura" (ex.: 1.4.4, 1.4.5, 1.5 query-string, C4 storm) precisam de confirmação executável na fase de implementação do harness.
- **Páginas foram mapeadas por extremos** (exports, chamadas `/api/`, títulos/`aria-label`) conforme o escopo; lógica interna de componentes, hooks além do controlador de telemetria citado, e rotas de API não foram auditadas aqui — cada uma pertence à auditoria do respectivo especialista. Em especial, os arquivos de cron citados em C7 foram apenas inventariados.
- **O smoke documentado pressupõe disciplina operacional** (backend descartável em loopback com coleta desligada, `android/README.md:39-45`); nada nesta auditoria confirma que um ambiente assim exista hoje na máquina do projeto — as portas 3000/3001/3005/5432 estavam livres e o sandbox negou escuta (seção 3.4).
- A matriz da seção 5 é **proposta**: cenários como N20 (conflito de edição × mudança do servidor), N23 (PDF real × HTML de impressão) e N27 (política de cache offline) encerram decisões de produto do app nativo; os testes devem fixar a decisão tomada, não a presumir.


