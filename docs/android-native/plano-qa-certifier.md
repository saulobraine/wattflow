# Plano de QA e Certificação — App Android Nativo (Certifier)

**Papel:** Analista de QA (Certifier) · **Data:** 2026-12-09 · **Fase:** auditoria/inventário/plano (sem correção de produção, sem implementação do nativo, sem commits/PRs)

## 0. Escopo, método e regras de segurança

**Objetivo desta fase:** deixar a matriz de rastreabilidade, os critérios de aceitação (DoD) por marco, os gates de qualidade, os riscos de migração PWA/TWA → nativo e o checklist de certificação prontos para assinar (ou recusar) a entrega futura do app Android nativo (stack a decidir: Flutter ou Kotlin/Jetpack Compose) sobre o backend Next.js 15 + React 19 + TypeScript + Prisma/PostgreSQL existente.

**Regras aplicadas nesta auditoria (e obrigatórias em todo o plano):**

1. Somente leitura de código/docs e testes com mocks/fixtures locais documentados. Nenhuma chamada à API real da EcoFlow nem a serviços de produção; nenhum uso do `.env` real; nenhuma leitura/cópia de credenciais de produção.
2. Ambiente de teste permitido é o já documentado para o TWA: backend descartável em loopback, conta sintética, `DISABLE_LOCAL_CRON=true`, sem credenciais EcoFlow/de notificações reais (`android/README.md:31`, `android/README.md:37-39`).
3. Telemetria/controles em QA somente via fixture local (`e2e/fixtures/android-proxy.mjs`, `e2e/fixtures/live-telemetry.json`) nos moldes de `android/README.md:41-49`; detalhes no Apêndice A.
4. O app atual é PWA; o `android/` atual é invólucro TWA sobre ela (`android/README.md:3`, `android/app/build.gradle:75-77`, `android/app/src/main/AndroidManifest.xml:10-22`). Nada neste plano certificaria "nativo" rodando WebView/TWA por dentro nas telas de autenticação e controle físico.

**Fontes primárias lidas integralmente ou por inventário com evidencia arquivo:linha:**

| Fonte | O que sustenta neste plano |
|---|---|
| `android/README.md` | Inventário de rotas/APIs (linhas 7-18), build (22-33), backend local (35-45), fixtures (41-49), release/Digital Asset Links (51-80), validação de viewport/sessão (82-91), smoke Android (93-101) |
| `docs/qa/coverage-baseline.md` | Cobertura global e por diretório, Top 20 descoberto, ratchet do CI (detalhes na §1.3) |
| `docs/specs/*.md` (15 arquivos) | Especificações por tela/fluxo; mapa na §1.4. Inclui PWA/UX, Live Sync SSE, ATS, AutoStorm, Tarifa Branca, Estatísticas/Kiosk, Suíte de Inteligência Etapas 1-4, Saúde BMS, Economia/Payback, Relatórios CSV/PDF, Redesign Stitch |
| `docs/mobile-pwa-plan.md` | Riscos de cron/MQTT local, causas de perda de login, arquitetura MQTT-first, plano PWA/mobile 360-430px |
| `docs/security-audit-report.md` / `docs/security-remediation-plan.md` | Achados SEC-01..SEC-14 e plano de remediação em 4 etapas (contexto de segurança) |
| `docs/android-native/auditoria-sentinel.md` | Auditoria paralela de backend/bugs/concorrência: 0×P0, 4×P1, 22×P2, 18×P3 (`auditoria-sentinel.md:45-52`), achados SEN-01..SEN-44 |
| `docs/android-native/auditoria-frontend-pixelcraft.md` | Auditoria paralela frontend/concorrência: achados C01..C28, mapa polling/SSE por tela (`:228`), contagens (`:281`), inventário de UI para o nativo (`:286`) |
| `package.json`, `vitest.config.mts`, `playwright.config.ts`, `.github/workflows/ci.yml` | Scripts e gates atuais: `test`/`test:coverage`/`test:e2e`/`lint`/`build` (`package.json:8-16`), dependências `mqtt`/`web-push` (`package.json:23`, `:28`), CI com type-check + unitários + cobertura |
| Código `src/**`, `e2e/**`, `android/**`, `prisma/schema.prisma`, `next.config.js`, `public/sw.js` | Evidência arquivo:linha citada em cada risco; modelos Prisma apenas inventariados (`schema.prisma:12,32,48,63,182,197,217,245,272`) |

> Divergência de inventário já detectada: `src/pages/devices.tsx` existe, mas a tabela de rotas do TWA não lista `/devices` (`android/README.md:7-16`). A reconciliação fecha o marco (a) — ver §2(a).

---

## 1. Matriz de rastreabilidade

Legenda de tipos de teste — **UT** unitário · **CT** contrato/API · **IT** instrumentado Android · **E2E** ponta a ponta · **SEC** segurança · **CONC** concorrência/caos · **REG** regressão PWA/TWA · **PERF** desempenho/bateria/rede. "Crítico" = bloqueante de release (§3/§5).

### 1.1 Tela/fluxo → APIs → risco principal → teste exigido

Todas as APIs abaixo usam prefixo `/api/` (`android/README.md:18`). Sessão web atual: cookie `HttpOnly; SameSite=Lax; Secure` em produção, persistida no servidor (`android/README.md:18`).

| Tela/fluxo | APIs | Risco principal | Teste exigido |
|---|---|---|---|
| `/` Dashboard — estado EcoFlow/ATS, telemetria, tarifa, tempestade, controle (`android/README.md:9`) | `dashboard-status`, `telemetry/stream` (SSE), `tariff/status`, `storm-mode`, `test-control`, `weather/forecast` | **Físico + concorrência:** comutação AC/ATS duplicada ou fora de ordem; snapshot velho vencendo dado novo (C06); 2ª conexão SSE (C02); falha silenciosa contando ciclo ATS (SEN-02, `auditoria-sentinel.md:122`) | UT (reducer de estado/telemetria) · CT (payloads) · IT/E2E com fixture (sequência SSE `android/README.md:47`) · CONC (double-tap, retry, app+PWA simultâneos) · SEC (401/403) |
| `/login`, `/register` | `auth/login`, `auth/login-2fa`, `auth/register` (`android/README.md:10`) | **Sessão/2FA:** bypass ou replay de TOTP (SEC-01 em `docs/security-audit-report.md`); corrida de sessão derrubando login válido (C05); `ALLOW_PUBLIC_REGISTRATION` divergente entre ambientes | UT/CT (challenge, expiração, `tokenVersion`) · IT (fluxo completo senha→TOTP) · SEC (replay, brute force/429, challenge expirado) · REG (cookie PWA continua) |
| `/profile` — perfil, senha, TOTP, passkeys, sessões, logout (`android/README.md:11`) | `auth/me`, `auth/profile`, `auth/change-password`, `auth/2fa`, `auth/passkey`, `auth/logout`, `auth/sessions` | **Sessão/2FA:** revogação que não vale (token sem `jti` — SEN-18, `auditoria-sentinel.md:420`); logout que derruba todas ou nenhuma sessão (SEN-19, `:439`); passkey web retorna **501** ao criar (`src/pages/api/auth/passkey.ts:155`) — paridade não pode fingir suporte | UT/CT · IT (ativar/desativar TOTP, trocar senha, revogar por dispositivo) · SEC (replay na ativação — SEN-20 `:455`; setup concorrente — C25) · REG |
| `/settings` — BYOK EcoFlow, descoberta, geolocalização, teste de notificações (`android/README.md:12`) | `settings`, `devices/discover`, `test-notification` | **Segurança + concorrência:** segredos BYOK mascarados na leitura (`src/pages/api/settings.ts:223-235`) mas read-modify-write integral perde escrita concorrente (SEN-01, `auditoria-sentinel.md:101`); descoberta com rate limit (`src/pages/api/devices/discover.ts:24-25,52-90`) | CT (mascaramento, campos opcionais) · IT (salvar/limpar chaves sintéticas) · SEC (SSRF/allowlist, segredo nunca em log/UI) · CONC (settings × automations simultâneos) |
| `/devices` (existe no código; fora da tabela do TWA) | `devices/discover`, `dashboard-status`, `battery/health` (a confirmar na reconciliação) | **Inventário:** rota sem dono na matriz atual; seleção de simulação reseta/diverge do Dashboard (C22) | Inventário + CT/IT/E2E após reconciliação do marco (a); até lá, **não certificável** |
| `/automations` — gatilhos e perfis de carga (`android/README.md:13`) | `automations`, `appliances` | **Concorrência:** salvar = 2 POSTs sequenciais não-atômicos, salvamento parcial silencioso (C07); limiares conflitantes com stream MQTT em voo — `invalidate` existe no desenho (`docs/mobile-pwa-plan.md:72`) mas precisa de prova no nativo | CT (atomicidade/idempotência proposta) · IT (criar/editar perfil, ligar/desligar) · CONC (salvar 2× rápido; editar enquanto telemetria muda limiar) |
| `/statistics` — histórico, indicadores, bateria, ROI, exportação (`android/README.md:14`) | `statistics`, `statistics/history`, `statistics/export`, `battery/health`, `finance/payback`, `reports/export` | **Dados:** cache/stampede sem invalidação por settings (SEN-24, `auditoria-sentinel.md:526`); filtro errado por range/fuso; exportação divergente do gráfico (§4.6) | UT (agregação/payback — domínio já coberto, §1.3) · CT (ranges `24h/7d/Hoje vs Ontem`, `android/README.md:48`) · IT/E2E incl. download · PERF (séries grandes) |
| `/kiosk` — painel contínuo (`android/README.md:15`) | telemetria de `dashboard-status`/`telemetry/stream` (via `src/lib/kioskTelemetry.ts`) | **Operação:** WakeLock vazado/estado mentiroso = tela apaga num wall-panel (C17, evidência `src/pages/kiosk.tsx:89-118` relatada na auditoria); polling eterno drena bateria | IT em device real (rotacionar visibilidade, bloquear/desbloquear) · PERF (bateria/rede em 1h) · REG (kiosk web intacto) |
| Notificações (settings + alertas ATS/clima) | `push/public-key`, `push/subscribe`, `push/test`, `push/send-test`, `test-notification` | **Migração:** web-push/VAPID (`src/infrastructure/notifications/WebPushService.ts:1,55-79`) não vira FCM por reaproveitamento; subscribe anônimo/sem CSRF (SEN-22, `auditoria-sentinel.md:493`) | Ver §4.3: IT com FCM de teste, troca de usuário no mesmo aparelho, logout desregistra |
| Infra servidor (sem tela) | `health`, `sync`, `mqtt-stream`, `cron/daily-report`, `cron/telemetry-rollup` (`android/README.md:16`) | **Físico/multi-tenant:** cron local contra hardware real (`docs/mobile-pwa-plan.md:28-49`); poda global por usuário comum (SEN-03, `auditoria-sentinel.md:142`); overlap de cron sem trava (SEN-08 `:235`) | CT/SEC com `CRON_SECRET_TOKEN` de teste · CONC (cron duplo) · REG obrigatória a cada mudança de backend para o nativo (§3, gate G8) |

### 1.2 Riscos transversais (valem para todas as linhas)

| Risco transversal | Evidência | Consequência para o nativo |
|---|---|---|
| Premissa de instância única (locks, cooldowns, rate limit, caches e stream MQTT em memória) | SEN-26 (`auditoria-sentinel.md:563`), SEN-07 (`:217`), SEN-11 (`:293`) | O cliente nativo não pode assumir "só existe um app": dois aparelhos/PWA+nativo do mesmo usuário disputam o mesmo equipamento. Testar sempre com 2 clientes |
| Nenhum POST crítico aceita chave de idempotência; retry repete efeito físico/cadastro | SEN-06 (`auditoria-sentinel.md:195`) | Timeout de rede no meio de um toggle AC é **ambíguo**: o nativo deve bloquear reenvio automático, mostrar estado desconhecido e reconciliar por leitura — nunca repetir o comando às cegas |
| Sessão SSE não é revalidada; revogação não encerra o stream | SEN-12 (`auditoria-sentinel.md:309`); stream aceita e mantém conexão (`src/pages/api/telemetry/stream.ts:44-66`) | Teste obrigatório de revogação com stream aberto nos dois clientes funcionarem após o ajuste (ver §4.4) |
| Telemetria montada de pacotes parciais/fora de ordem; automação sobre campo stale | SEN-16 (`auditoria-sentinel.md:384`) | O nativo deve exibir timestamp/idade do dado e nunca esconder "dado velho" como tempo real (C06/C10) |
| Multi-aba/multi-tela sem sincronização; formulário velho sobrescreve o novo | C08/C09 (auditoria frontend, §2) | No nativo: edição concorrente web+nativo e nativo+nativo precisa de detecção de conflito ou `updatedAt` otimista (SEN-01) |
| Falha de API exibindo saúde perfeita fabricada | C10 (auditoria frontend, §2) | Estado degradado/offline é requisito de paridade: ATS/bateria **nunca** em 100% "Excelente" sem dado real |

### 1.3 O que a coverage-baseline muda no plano

Medida em 2026-12-02 com `vitest run --coverage` sobre `src/**/*.{ts,tsx}` (`docs/qa/coverage-baseline.md:3-5`):

- Global: statements **56,59%**, branches **45,95%**, functions **50,00%**, lines **57,07%** (`docs/qa/coverage-baseline.md:9-14`). Ratchet do CI em 55/44/48/56 — falha se cair, nunca desce (`:59-76`).
- Forte onde o nativo **não** vai morar: `src/domain` 90,41% linhas e `src/application` 85,68% (`:20-21`); `src/infrastructure` 78,94% (`:22`); `src/pages/api` 65,34% (`:23`).
- Zero onde o usuário mora: `src/pages` (fora de api) **0,00%** sobre 1.751 linhas (`:26`) e `src/components` 2,78% (`:25`). Top descoberto: `profile.tsx` 340 linhas, `settings.tsx` 302, `devices.tsx` 294, `statistics.tsx` 228, `automations.tsx` 175, `index.tsx` 168, `kiosk.tsx` 111, `AuthContext.tsx` 99, `login.tsx` 78 — todos **0%** (`:33-45`).
- Pontos quentes de infraestrutura com buraco relevante: `EcoFlowHttpClient.ts` 48,29% (197 linhas descobertas, `:37`), `EcoFlowMqttStreamService.ts` 122 descobertas (`:40`), `useLiveTelemetry.ts` 66,32% (`:48`), `api/auth/2fa.ts` 50,92% (`:51`), `api/battery/health.ts` 32,43% (`:52`), `api/finance/payback.ts` 23,07% (`:49`).

**Leitura de QA:** a paridade do nativo não pode ser "provada" pela suíte web atual — ela é forte de domínio/backend e quase nula de UI/sessão. Por isso este plano exige (i) testes de caracterização (contrato) das APIs antes de qualquer mudança mobile no backend, (ii) suíte nativa própria com ratchet (§3, G4), (iii) elevação dos thresholds web sempre que um módulo do Top 20 for tocado (regra já escrita em `docs/qa/coverage-baseline.md:66-76`), sem nunca baixar o ratchet.

### 1.4 Mapa spec → telas/APIs → prova exigida

| Spec (`docs/specs/`) | Cobre | Prova mínima no nativo |
|---|---|---|
| `Especificacao-PWA-Mobile-UX.md` | Bottom nav, safe-areas, touch 360-430px, offline | IT/E2E nos viewports do Apêndice B; sem overflow horizontal; alvos ≥44px |
| `Especificacao-Live-Sync-SSE-Status-Header.md` | SSE, event bridge, indicador de status | IT/CONC §4.4 (reconectar, heartbeat 15s `src/pages/api/telemetry/stream.ts:120-128`, fallback polling) |
| `Especificacao-ATS-Saude.md` | Saúde ATS, ciclos, alertas | UT/CT dos contadores; E2E com fixture provando que ciclo só conta em transição real (SEN-02) |
| `Especificacao-Automacoes-Meteorologicas-AutoStorm.md` | AutoStorm/no-break preventivo, `storm-mode` | CONC: ON→OFF concorrente sem dupla comutação (SEN-05, `auditoria-sentinel.md:176`); degradação honesta sem previsão (SEN-34 `:678`) |
| `Especificacao-Tarifacao-Horaria-TarifaBranca.md` | Tarifa horária/ponta, `tariff/status` | UT (domínio já testado) + CT de fronteiras de horário/fuso no cliente |
| `Especificacao-Estatisticas-Avancadas-Kiosk.md` | Multitemporais, kiosk/wall panel | IT/PERF §1.1 linha kiosk; downsampling não muda os valores exibidos vs web (golden fixture) |
| `Especificacao-Saude-Bateria-BMS-Termica.md` | BMS, ciclos LiFePO4, térmica, `battery/health` | CT/UT de limites; E2E sem fabricar SOH (C10) |
| `Especificacao-Economia-Real.md` + `Especificacao-Payback-Amortizacao-Solar.md` | Economia R$, ROI, payback (`finance/payback`) | UT domínio + CT; mesmos inputs de settings ⇒ mesmos valores do web (tolerância documentada) |
| `Especificacao-Relatorios-Exportacao-CSV-PDF.md` | Relatórios CSV/PDF (`reports/export`, `statistics/export`) | E2E de arquivo §4.6, incl. quirk PDF=HTML (`src/pages/api/reports/export.ts:125-129`) decidido explicitamente |
| `Especificacao-Suite-Inteligencia-Etapa1.md` … `Etapa4.md` | Inteligência operacional 1-4 (incl. `ApplianceLoadProfile`, `prisma/schema.prisma:182`) | Cada etapa: CT dos campos novos em `UserConfiguration` (`schema.prisma:63`) + IT de salvar/simular |
| `Redesign-Stitch.md` | Design system/telas 02-07 | Revisão visual lado a lado (mesma prática dos laudos em `docs/stitch/evidencias/`) — não substitui teste funcional |

---

## 2. Critérios de aceitação (DoD) por marco

Convenção: item **[B]** bloqueante — sem ele o marco não fecha e eu não assino. Evidência = artefato reproduzível (log de CI, relatório, fixture, vídeo/print em device de teste), nunca afirmação verbal.

### (a) Auditoria concluída

- [ ] **[B]** Inventário reconciliado: toda rota de `src/pages/*.tsx` e toda API de `src/pages/api/**` está na §1.1 ou fora dela com justificativa — resolve explicitamente `/devices` (existe no código, ausente em `android/README.md:7-16`) e as rotas `auth/sessions`, `push/*`, `cron/telemetry-rollup`.
- [ ] **[B]** Cada achado P0/P1 das auditorias paralelas tem caso de reprodução local (fixture/mock) ou refutação escrita: SEN-01..SEN-04 (`auditoria-sentinel.md:101-175`) e C01/C02/C05/C06/C07/C10 (frontend). P2/P3 entram triados com severidade aceita, dono e ID de caso de teste futuro — nenhum P2 "some" sem registro.
- [ ] **[B]** Linha de base congelada: números de `docs/qa/coverage-baseline.md:9-27` registrados como referência; nenhum threshold web (55/44/48/56) rebaixado durante a migração.
- [ ] Relatório espelha este plano: matriz §1.1 aprovada por Sentinel (segurança/concorrência) e por mim (rastreabilidade), com divergências anotadas em vez de resolvidas em silêncio.
- [ ] Ambiente de prova documentado e repetido por outra pessoa só com o Apêndice A (backend descartável + proxy), sem credencial real em nenhum passo.

### (b) Plano nativo aprovado

- [ ] **[B]** Decisão de stack registrada com critérios de QA (não só de gosto): custo de testar SSE/push/secure-storage em cada opção, suporte a instrumentação/E2E em CI, comportamento em background/killed, matriz de dispositivos. A escolha entre Flutter e Kotlin/Jetpack Compose consta como decisão; este plano é neutro e vale para as duas.
- [ ] **[B]** Contrato mobile do backend enumerado item a item, cada um com teste de caracterização web **antes** da mudança: transporte de sessão nativo (§4.1), registro de dispositivo push (§4.3), cliente SSE (§4.4), exportação binária (§4.6), decisão sobre chave de idempotência (SEN-06) e sobre revalidação de sessão no SSE (SEN-12). Mudança aditiva/compatível com PWA+TWA é requisito — quebrar cookie web para nascer o nativo é **não**.
- [ ] **[B]** Escopo de paridade explícito por linha da §1.1 (inclui o que **não** entra: ex. passkey 501 — implementar de verdade via Credential Manager ou declarar fora de escopo; nunca simular suporte).
- [ ] Estratégia de coexistência PWA + TWA + nativo no mesmo backend (rollout, versionamento de API, feature flag, rollback) aprovada; regressão web vira gate permanente (§3 G8).
- [ ] Matriz de dispositivos/emuladores e orçamento de suítes (UT/CT/IT/E2E/SEC/CONC) por linha da §1.1 aprovados por UnitTestEngine, E2EGuardian, Sentinel e Certifier.

### (c) MVP nativo instalável

Escopo mínimo do MVP: instalar, autenticar (senha + TOTP), ver dashboard **somente-leitura** com telemetria de fixture, sair/revogar, estados offline/erro honestos.

- [ ] **[B]** Build debug **e** release assinado instalam limpo (install -r e install novo) no emulador mínimo e em 1 device físico (Apêndice B), sem erro de assinatura/pacote; `minSdk` justificado (o TWA usa 23 — `android/app/build.gradle:33`).
- [ ] **[B]** Login/register/logout + `login-2fa` funcionam contra backend descartável; sessão nativa sobrevive a fechar/reabrir, Recentes e morte de processo; logout revoga **aquele** dispositivo sem derrubar os demais (prova contrária de SEN-19).
- [ ] **[B]** Nenhum controle físico neste marco **ou**, se entrar, só com fixture/proxy (contagem de POSTs = 1 por confirmação, `android/README.md:49`) — jamais contra equipamento real.
- [ ] Gates G1-G6 (§3) verdes; smoke manual roteirizado (Apêndice A) executado em emulador + device, com evidência anexada.
- [ ] Token/segredo só em armazenamento seguro da plataforma; logcat/repo sem segredo; `allowBackup=false` mantido (hoje em `android/app/src/main/AndroidManifest.xml:4`).

### (d) Paridade funcional

- [ ] **[B]** 100% das linhas críticas da §1.1 com teste nativo verde (UT+CT+IT/E2E conforme a coluna "Teste exigido") e **zero P0/P1 abertos**; P2 só com waiver escrito, prazo e workaround visível ao usuário.
- [ ] **[B]** Controles físicos provados só com fixture dupla (web + nativo simultâneos): double-tap, retry pós-timeout, 429 com `Retry-After`, falha de negócio HTTP 200 e rate-limit HTTP 429 — os três cenários já previstos no proxy (`android/README.md:49`).
- [ ] **[B]** Push FCM entregue com app em foreground, background e killed; troca de usuário no mesmo aparelho não recebe notificação alheia; logout desregistra.
- [ ] **[B]** Exportações (CSV/PDF/relatórios) conferidas por conteúdo contra golden fixture; estatísticas `24h/7d/Hoje vs Ontem` idênticas às do web para a mesma fixture.
- [ ] **[B]** Regressão PWA/TWA verde na mesma rodada: lint/build/testes web + E2E Playwright + smoke TWA (§3 G8), porque o backend mudou para o nativo.
- [ ] Kiosk e automações aprovados em device real (rotação, WakeLock, salvar perfil com telemetria mudando em paralelo).

### (e) Release

- [ ] **[B]** Checklist §5 inteiro assinado; qualquer **[B]** "não" = **não assino** (só prossigo com waiver formal Sentinel+Certifier, com expiração e plano de correção).
- [ ] **[B]** Artefato de distribuição identificado por hash/commit (AAB/APK release + backend), assinatura fora do repositório, permissões e data-safety coerentes com o uso real (notificação, localização só se usada, arquivos só via seletor do sistema).
- [ ] Rollout gradual com rollback ensaiado (versão anterior do nativo **e** PWA/TWA seguem funcionais; backend compatível nos dois sentidos durante a janela).
- [ ] Observabilidade mínima: versão do app em todo erro/log de suporte, sem payload sensível; canal de reporte reproduzível (passos, versão, fixture) definido.
- [ ] TaskMaster atualizado pelo orquestrador somente após minha certificação (fluxo do papel: a certificação final é comunicada ao TaskMaster, nunca antes dos gates).

---

## 3. Gates de qualidade obrigatórios antes de declarar pronto

Regra geral: gate vermelho = marco parado. Waiver só escrito (Certifier + Sentinel), com prazo e teste de regressão; teste flaky conta como vermelho até ser consertado ou quarentenado com bug aberto — nunca ignorado. Comandos web são os atuais do repo (`package.json:8-16`; CI `.github/workflows/ci.yml` já roda type-check + unit + coverage).

| Gate | O que roda / evidência exigida | Limiar |
|---|---|---|
| **G1 Build web** | `npm run build` + `npx tsc --noEmit` + `npm run lint` contra o backend tocado | zero erro; baseline web (`docs/qa/coverage-baseline.md:80-84`) |
| **G2 Build nativo debug** | Kotlin: `:app:assembleDebug :app:lintDebug` (mesmo espírito de `android/README.md:25`); Flutter: `flutter build apk --debug` + `flutter analyze` | artefato instala no emulador mínimo |
| **G3 Build nativo release** | Kotlin: `:app:assembleRelease :app:bundleRelease :app:lintRelease` com origem canônica protegida — sem `-PwattflowCanonicalOrigin` o release **falha por desenho** (`android/app/build.gradle:45-49`, `android/README.md:53-59`); Flutter: `build appbundle --release` assinado fora do repo | AAB/APK release gerados, `aapt2 dump resources` conferido (`android/README.md:61`), assinatura verificável com `apksigner verify --print-certs` (`android/README.md:63,80`) |
| **G4 Unitários + cobertura** | Web: `npm run test:coverage` (`vitest.config.mts`, thresholds 55/44/48/56). Nativo: UT de domínio/reducers/cliente API em CI com relatório de cobertura próprio | Web nunca abaixo do ratchet (`docs/qa/coverage-baseline.md:59-64`). Nativo: ratchet criado no MVP (medir → fixar ~1 ponto abaixo, mesma regra de `:66-76`) e módulos críticos (sessão, crypto/TOTP, cliente SSE, máquina de toggle AC) com piso próprio de 80% de linhas — são exatamente os que hoje estão em 0%/baixos no web (`:33-52`) |
| **G5 Instrumentados Android** | Kotlin: `connectedAndroidTest` (Compose Test); Flutter: `integration_test`. Inclui permissão negada/concedida, rotação, processo morto, relógio adiantado (TOTP) | 100% verde em emulador + 1 device físico da matriz (Apêndice B) |
| **G6 E2E / smoke** | Web: `npm run test:e2e` (Playwright, `e2e/*.spec.ts`: `live-telemetry-sse`, `mobile-pwa`, `auto-storm-flow`, `battery-health`, `payback-roi`, `tariff-time-of-use`, `analytical-reports`, `multitemporal-kiosk`, suítes `sec-*`). Nativo: roteiro do Apêndice A espelhando `android/README.md:93-99` contra o proxy fixture | Críticos 100%; smoke manual com evidência em emulador **e** device |
| **G7 Revisão de segurança** | Diff revisado (Sentinel) + varredura: segredos no repo/logs, dependências (audit), armazenamento local, superfícies `exported`/deep links, TLS/pinning se houver. Contexto: SEC-01..SEC-14 (`docs/security-audit-report.md`), CSRF/`enforceCsrfProtection`, rate limits e allowlist EcoFlow já testados no web | **[B]** zero segredo real em código/log/print; achado crítico/alto sem waiver = não assino |
| **G8 Regressão PWA/TWA** | A cada mudança de backend para o nativo: G1+G4-web+G6-web + smoke TWA (`android/README.md:93-99`: abrir pelo ícone, cadastrar→TOTP→logout, navegar 5 abas, exportar/baixar, offline, reconexão) | PWA e TWA indistinguíveis do comportamento anterior; cookie de sessão web intacto (`android/README.md:18,89-91`) |
| **G9 Contrato/concorrência** | CT das APIs tocadas + CONC §4.5 (2 clientes, retry, 429, revogação com stream aberto) | Nenhum efeito físico duplicado; nenhuma perda de escrita silenciosa (SEN-01/SEN-06) |

Ordem de execução por marco: (c) exige G1-G6; (d) exige G1-G9; (e) re-roda G1-G9 sobre o artefato **final assinado** (build de homologação não certifica release).

---

## 4. Riscos e regressões prováveis na migração PWA/TWA → nativo

### 4.1 Sessão: cookie web → sessão nativa em armazenamento seguro

**Hoje:** cookie `wattflow_session` `HttpOnly; SameSite=Lax; Path=/` com `Max-Age`+`Expires` explícitos e `Secure` só em produção (`src/infrastructure/auth/sessionHelper.ts:314-325`); validação HMAC + `tokenVersion` no banco (`src/infrastructure/auth/sessionHelper.ts:143-144,188-208`); sessão persistida com `jti`/revogação (`:244-254`); sliding refresh em `GET /api/auth/me` quando perto de expirar (`src/pages/api/auth/me.ts:80-93`); cliente só desloga em `401`/`isAuthenticated:false` e preserva sessão em offline/5xx revalidando em `online`/`visibilitychange` (`src/context/AuthContext.tsx:124,160,189-208`). TTL de 30 dias com "manter conectado" e variante curta sem a opção são comportamento documentado e já observado em TWA/Custom Tab, inclusive a estranheza de gravação em lote de cookies do Chromium sob `force-stop` (`android/README.md:89-91`).

**Regressões prováveis no nativo:** token em `SharedPreferences`/arquivo comum; "lembrar-me" ignorado; refresh infinito sem revogação; logout local que não revoga no servidor (SEN-19) ou revoga tudo (SEN-19); token sem `jti` irrevogável por dispositivo (SEN-18, `auditoria-sentinel.md:420`); logout engolindo falha de revogação; login concorrente vencendo "revogar outras sessões" (SEN-25, `:548`); relógio do aparelho adiantado quebrando expiração/TOTP.

**Como testar:** IT nos dois modos de lembrar-me (30d e curto) conferindo `auth/me` após Recentes, fechar/reabrir, matar processo e reiniciar o aparelho (emulador: cold boot); revogar pelo web e provar que o nativo perde acesso **e** que o SSE aberto cai (§4.4); offline/5xx simulados (proxy failure) sem derrubar sessão; adulterar 1 caractere do token (401); relógio +5min; dois aparelhos/logout cruzado. Decisão de contrato a fechar no marco (b): mesmo serviço de token com transporte Bearer **ou** cookie gerenciado pelo cliente HTTP — nos dois casos `tokenVersion`+`jti` mandam, e o web continua no cookie.

### 4.2 2FA/TOTP e passkeys (web 501)

**Hoje:** challenge de login separado da sessão (`src/domain/services/AuthenticationTokenService.ts:30,78-103`) verificado em `POST /api/auth/login-2fa` (`src/pages/api/auth/login-2fa.ts:50-54,97-140`, com conferência de `tokenVersion`); ativação/desativação de TOTP em `POST /api/auth/2fa` com rate limit por IP e por usuário (`src/pages/api/auth/2fa.ts:36-37,64-74,113-114`), anti-replay por contador (`:240-265`) e senha atual obrigatória para ativar/desativar (`:210,295`). Passkey: listar/remover funciona, **criar retorna 501** (`src/pages/api/auth/passkey.ts:59,88,104-127,155`) e o login atual é por senha (`android/README.md:11`).

**Regressões prováveis no nativo:** aceitar o mesmo código TOTP duas vezes (replay SEN-20, `auditoria-sentinel.md:455` — verificação e gravação não-atômicas); setup concorrente gerando dois segredos (C25); challenge reutilizado após expirar/trocar senha; UX que empurra o usuário a desabilitar o 2FA; anunciar passkey no app sem backend (501 engolido como sucesso local).

**Como testar:** SEC/IT — mesmo TOTP 2× (2ª vez recusada), código de janela anterior/posterior, challenge expirado (TTL curto do token 2fa, `AuthenticationTokenService.ts:78`) e challenge de outro usuário, brute force até 429, setup com double-tap/reabrir no meio, desativar sem senha atual, trocar senha e provar que challenge/sessões antigas morrem. Passkey: ou o marco (b) aprova Credential Manager + backend WebAuthn valendo (attestation/desafio — SEC-06 no relatório de segurança), ou o app mostra honestamente "indisponível" igual ao web; CT trava o 501 atual para não regredir em silêncio.

### 4.3 Push: web-push/VAPID → FCM

**Hoje:** `web-push` no servidor (`package.json:28`; `src/infrastructure/notifications/WebPushService.ts:1`), chaves VAPID do ambiente ou **efêmeras por processo** como fallback (`WebPushService.ts:35-79` — SEN-39, `auditoria-sentinel.md:757`), subscriptions persistidas por usuário (`:89-126,135-160`, modelo `WebPushSubscription` em `prisma/schema.prisma:272`) a partir de `POST /api/push/subscribe` (`src/pages/api/push/subscribe.ts:25-29,65-72`). Nada disso é migrável automaticamente: subscription de navegador não vira token FCM.

**Regressões prováveis:** permissão Android 13+ negada sem caminho de recuperação; token não rotaciona/limpa no logout e o próximo usuário do aparelho recebe alerta do anterior; subscribe sem vínculo autenticado permitindo sequestro de endpoint (SEN-22); duplicação no período dual-send; cooldown de alerta consumido na falha (SEN-23, `auditoria-sentinel.md:509`); dedup sem `userId` nos canais externos (SEN-38, `:742`); payload com dado sensível visível na tela de bloqueio.

**Como testar:** contrato novo de registro de dispositivo (token FCM + plataforma + vínculo ao usuário logado, desregistro no logout) com CT/SEC espelhando as correções de SEN-22; IT em device/emulador com FCM de teste: foreground/background/killed, permissão negada→concedida nos Ajustes, troca de conta no mesmo aparelho, reinstalação (token novo), dois aparelhos do mesmo usuário; E2E do alerta ATS via fixture (transição simulada dispara 1 notificação, flap dentro do cooldown não dispara). Critério de paridade: durante a coexistência, PWA continua recebendo web-push e nativo FCM — nenhum dos dois pode receber duplicado pelo mesmo evento.

### 4.4 Tempo real: SSE (cliente) — MQTT continua no servidor

**Hoje:** cliente abre SSE em `GET /api/telemetry/stream` (401 sem sessão, headers SSE com `X-Accel-Buffering: no`, heartbeat de 15s — `src/pages/api/telemetry/stream.ts:44-66,120-128`); o hook mantém **uma** conexão com fallback de polling (`src/hooks/useLiveTelemetry.ts:87,188-232`), backoff com teto de 15s (`:319-329`) e reação a `visibilitychange` (`:390-408`). No servidor, MQTT é da instância Next (singleton, credenciais BYOK, histerese/cooldowns) — **o nativo nunca fala MQTT da EcoFlow direto**: isso vazaria credencial e quebraria a fonte única de verdade da automação ATS (desenho em `docs/mobile-pwa-plan.md:63-88`). Débitos conhecidos a não importar: SSE sem revalidação de sessão (SEN-12), teardown após `await` com vazamento (SEN-13, `auditoria-sentinel.md:326`), subscribe MQTT falho logado e stream "conectado" para sempre (SEN-15, `:366`), snapshot de pacotes parciais (SEN-16), `stopStream` durante start em voo (SEN-14, `:345`), 2ª conexão SSE do indicador (C02) e snapshot SSE velho vencendo polling novo (C06).

**Regressões prováveis no nativo:** duplicar conexão ao voltar do background; polling eterno com tela bloqueada (o web já teve esse defeito e criou `useVisibilityPolling`); misturar timestamp de polling e SSE sem ordenação; perder o estado "tempo real vs atrasado" ao trocar Wi-Fi↔dados móveis; Doze/battery-saver matando reconexão silenciosamente; evento duplicado após reconexão (ciclos ATS contados 2× no cliente — C23).

**Como testar:** IT/CONC reutilizando o padrão do proxy (`e2e/fixtures/android-proxy.mjs:1-11` cenários success/failure/rate-limit; sequência em `android/README.md:47-49`: stream fecha em 6s → polling 48%/240W/0W → recupera 87%/910W/360W): matar rede no meio, trocar de rede, bloquear/desbloquear, foreground/background repetido contando **uma** conexão, revogar sessão com stream aberto (deve cair e não reconectar com token morto), relógio/NAT com heartbeat. PERF: 1h em kiosk com tela acesa e 1h bloqueado — bateria/rede registrados. O indicador de status (`CONNECTING/LIVE/POLLING/RECONNECTING/OFFLINE`, `useLiveTelemetry.ts:3`) é parte do contrato visual de paridade.

### 4.5 Controle físico de energia (o risco mais grave do plano)

**Hoje:** toggle manual da saída AC passa por POST autenticado com rate limit por IP e por usuário, cooldown de comutação AC de 10s e `Retry-After` em 429 (`src/pages/api/test-control.ts:26,42-96,176-187`); sucesso registra override manual que suspende a automação por um período (`:203-212`; serviço trata intervenção manual recente em `src/infrastructure/services/EcoFlowMqttStreamService.ts:656-687`). Storm mode só comuta fisicamente na transição para ativo (`src/pages/api/storm-mode.ts:90-103`). Débitos que o nativo **herda se o backend não mudar**: sem chave de idempotência (SEN-06), cooldown/override só em memória do processo (SEN-07 — 2 instâncias = 2× orçamento), storm em check-then-act podendo comutar 2× (SEN-05), caminhos que contam ciclo ATS mesmo com falha silenciosa da EcoFlow (SEN-02), settings read-modify-write perdendo escrita (SEN-01), clamp de velocidade divergente entre cliente e banco (SEN-04, `auditoria-sentinel.md:159`). No cliente web, o double-submit LIGAR/DESLIGAR é P0 (C01) e salvar automação em 2 POSTs é P1 (C07).

**Regra absoluta de QA:** nenhum teste de controle contra equipamento real, em nenhum marco. Toda prova usa fixture/proxy com contagem de comandos, como o cenário já documentado para o TWA ("confirmação válida deve gerar um único POST", `android/README.md:49`).

**Como testar (IT/CONC/SEC, sempre com 2 clientes — web + nativo):** double-tap e toque repetido durante o modal; rotação e morte de processo com modal aberto; timeout após o servidor executar (estado **desconhecido** → reconciliar por leitura, nunca reenviar); retry de rede em rajada; 429 respeitando `Retry-After` sem insistência; cancelar confirmação e texto de confirmação inválido (já roteirizado em `android/README.md:49`); storm ON concorrente nos dois clientes (1 comutação só); toggle manual suspendendo automação e automação retomando depois; falha de negócio HTTP 200 e rate-limit 429 do proxy (`android/README.md:49`) exibidos como erro honesto, sem ciclo contado. Auditoria: cada comando gera registro (`SyncExecutionLog`, `prisma/schema.prisma:197`) conferível na fixture.

### 4.6 Downloads e exportação (CSV/PDF/relatórios)

**Hoje:** `GET /api/reports/export` entrega CSV (`src/pages/api/reports/export.ts:110-121`) e, para `format=pdf`, entrega **HTML** com `Content-Disposition` (`:125-129`) — quirk de contrato que precisa de decisão explícita no marco (b): ou o servidor passa a gerar PDF de verdade, ou o nativo abre/renderiza o HTML como relatório, mas ninguém pode prometer "PDF" e entregar página web por engano. `GET /api/statistics/export` entrega CSV de telemetria (`src/pages/api/statistics/export.ts:105-127`). O modal de exportação web está em `src/components/ReportExportModal.tsx` com 0% de cobertura (`docs/qa/coverage-baseline.md:43`).

**Regressões prováveis no nativo:** permissão de armazenamento negada (scoped storage Android 10+); nome de arquivo colidindo/sobrescrevendo; download duplicado em rotação/retry; arquivo parcial tratado como completo; compartilhar para app errado; CSV aberto com separador/encoding errado (BOM `charset=utf-8` já declarado nas duas rotas); relatório gigante estourando memória se baixado inteiro para RAM.

**Como testar:** E2E com golden fixture — mesmos parâmetros de período/filtros nos dois clientes ⇒ conteúdo equivalente (CSV byte a byte quando determinístico; PDF/HTML por texto extraído). Casos: permissão negada e interna do app (fallback via seletor do sistema/SAF), cancelar no meio, disco cheio simulado, reabrir o arquivo fora do app, fuso de borda (virada de dia/mês no nome `wattflow-relatorio-{period}-{date}` / `wattflow-telemetria-{range}-{date}`). Sem permissão ampla de armazenamento em nenhum marco; `MANAGE_EXTERNAL_STORAGE` = não certifico.

### 4.7 Outros riscos de plataforma

| Risco | Evidência | Como testar |
|---|---|---|
| Cache offline nativo guardando resposta autenticada | SW web tem bypass Network-Only para `/api/*` e não-GET (`public/sw.js:57-73`); CSP `manifest-src/worker-src 'self'` (`next.config.js:11-12`) | IT/SEC: após navegar autenticado, inspecionar cache do app — zero payload `/api` em texto claro; logout limpa caches; outro usuário no aparelho não vê resíduo |
| Geolocalização em settings | fluxo listado em `android/README.md:12` | Permissão negada/concedida, negar 2× ("não perguntar de novo") com caminho para Ajustes; app funciona sem localização onde o web funciona |
| Kiosk/WakeLock | C17 (`src/pages/kiosk.tsx:89-118` relatado) | §1.1/depois: alternar visibilidade 20×, StrictMode/recriação — tela não apaga com "WakeLock ativo" mentiroso |
| Voltar do Android, links externos, deep links | smoke TWA exige conferir (`android/README.md:88,97`); activity TWA é `exported` (`android/app/src/main/AndroidManifest.xml:12`) | Back dentro da navegação interna, link de outra origem cai no navegador com indicação de origem (enquanto TWA coexistir), deep link do nativo não aceita token por URL nem abre controle físico por link |
| Atalho "nativo" com WebView | TWA atual delega sessão/SW/downloads ao navegador (`android/README.md:3`) | **[B]** autenticação/controle em WebView/TWA dentro do app nativo reprovam o marco (c/d), mesmo com visual bonito |
| Backup e superfícies exportadas | `allowBackup="false"` (`AndroidManifest.xml:4`); `asset_statements` só existe para TWA (`build.gradle:59-71`, `android/README.md:63-80`) | Manter backup desligado (ou revisão de segurança aprovando exclusões); inventário de deep links exportados; DAL/Play signing continua sendo problema só do TWA coexistente — não certifico nativo "por tabela" do assetlinks |

### 4.8 Coexistência e regressão PWA/TWA (o backend é um só)

1. Mudanças de backend para o nativo são **aditivas**: cookie `wattflow_session` e seus atributos (`sessionHelper.ts:314-325`), sliding refresh (`me.ts:80-93`) e bypass `/api/*` do SW (`public/sw.js:57-73`) continuam valendo para PWA/TWA durante toda a migração.
2. Nenhum endpoint mutável ganha efeito via GET por causa do app (contrato do plano PWA: mutações só POST/PUT/PATCH/DELETE com CSRF — `docs/mobile-pwa-plan.md:57`).
3. Cada PR de backend mobile roda G8 na mesma rodada; regressão de PWA/TWA bloqueia o nativo mesmo que o nativo esteja verde, porque o usuário real está nos dois.
4. Cron/MQTT locais continuam atrás de `DISABLE_LOCAL_CRON=true` em qualquer ambiente de teste (`src/pages/api/sync.ts:113-117`, `src/pages/api/mqtt-stream.ts:34-40`, `src/infrastructure/services/LiveTelemetryService.ts:15`) — teste de nativo também roda assim, sem exceção.

---

## 5. Checklist final de certificação (o que eu uso para assinar — ou não)

Marcar **SIM/NÃO** com evidência (link/log/print com versão). **[B]** = bloqueante: qualquer NÃO em **[B]** sem waiver formal ⇒ **não assino a entrega**.

### A. Artefato e instalação

- [ ] **[B]** AAB/APK release final (hash + commit backend/app) instala limpo (novo e -r) no emulador mínimo e em device físico; upgrade a partir do MVP não perde a sessão válida.
- [ ] **[B]** Assinatura válida e fora do repositório; fingerprint confere com o publicado para distribuição.
- [ ] `minSdk/targetSdk/compileSdk` justificados vs. matriz (referência TWA: 23/35/36 — `android/app/build.gradle:28-35`; `targetSdk` acompanha exigência da loja).

### B. Autenticação, sessão e segurança

- [ ] **[B]** Senha + TOTP (login, ativação, desativação) aprovados incluindo replay recusado, challenge expirado, 429 e troca de senha matando sessões/challenges velhos (§4.2).
- [ ] **[B]** Sessão nativa só em armazenamento seguro; `allowBackup=false` (ou exclusões aprovadas); zero segredo em log/print/repo/teste.
- [ ] **[B]** Logout revoga o dispositivo no servidor; revogação remota derruba acesso **e** SSE aberto; outro dispositivo do mesmo usuário segue válido.
- [ ] **[B]** Passkey: implementada de verdade **ou** fora de escopo declarado com UI honesta (web 501, `src/pages/api/auth/passkey.ts:155`) — nunca simulada.
- [ ] **[B]** BYOK continua mascarado no cliente; chave sintética de teste não aparece em log nem em print de evidência.

### C. Tempo real, automação e controle físico

- [ ] **[B]** Uma única conexão SSE por tela/app; reconexão com backoff, heartbeat e fallback polling sem dado velho como "tempo real" (§4.4).
- [ ] **[B]** Toggle AC/storm provados só com fixture: 1 POST por confirmação, double-tap/timeout/429/retry sem duplicação, web+nativo simultâneos sem efeito dobrado (§4.5).
- [ ] **[B]** Salvar automação/settings sem perda silenciosa em edição concorrente (2 clientes) e sem salvamento parcial invisível.
- [ ] Push FCM entregue em foreground/background/killed, sem duplicidade com web-push e sem vazamento entre usuários do mesmo aparelho (§4.3).

### D. Dados, arquivos e regressão

- [ ] **[B]** Estatísticas/bateria/payback conferem com o web para a mesma fixture (ranges e fuso incluídos).
- [ ] **[B]** Exportações CSV/PDF conferidas por conteúdo; quirk PDF=HTML resolvido por decisão registrada (§4.6); cancelamento/disco cheio tratados.
- [ ] **[B]** G1-G9 (§3) verdes **sobre o artefato final assinado**; PWA/TWA regredidos na mesma rodada (G8), incluindo smoke TWA de `android/README.md:93-99`.
- [ ] Kiosk aprovado em device real por ≥1h (WakeLock, reconexão, sem dreno anormal); offline mostra estado honesto, nunca saúde fabricada (C10).

### E. Release e operação

- [ ] **[B]** Permissões/data-safety da loja batem com o uso real; nenhuma permissão ampla (`MANAGE_EXTERNAL_STORAGE` = NÃO automático).
- [ ] **[B]** Rollout gradual + rollback ensaiados nos dois sentidos (nativo anterior e PWA/TWA seguem usáveis).
- [ ] Zero P0/P1 abertos; P2 residual só com waiver escrito (dono, prazo, workaround). Waivers vencidos reabrem o item como NÃO.
- [ ] Evidências anexadas e reproduzíveis por terceiros só com o Apêndice A (sem credencial real em nenhum passo).

**Regra de assinatura:** assino `CERTIFICADO` somente com A-E completos e evidências anexadas ao artefato identificado por hash. Qualquer **[B]** NÃO ⇒ parecer `NÃO CERTIFICADO` com a lista exata de bloqueios, seus IDs (SEN/C/SEC/linha da matriz) e o reteste exigido. Certificação é sobre **um artefato + um backend**; troca de qualquer um reabre os gates afetados.

| Campo | Valor |
|---|---|
| Artefato nativo (versão/hash) | _preencher na entrega_ |
| Backend (commit) | _preencher na entrega_ |
| Matriz executada (emulador/device) | _Apêndice B, preencher_ |
| Parecer Certifier | ☐ CERTIFICADO ☐ NÃO CERTIFICADO |
| Assinatura/data | _Certifier — Analista de QA_ |

---

## Apêndice A — Ambiente de prova repetível (único permitido)

1. Backend **descartável** em loopback com `DISABLE_LOCAL_CRON=true`, `ALLOW_PUBLIC_REGISTRATION=true`, `DATABASE_URL` do Postgres de teste confirmado e `ENCRYPTION_KEY` de teste (32 bytes hex) — receita em `android/README.md:31,37` (usar `prisma:push` só com a URL de teste confirmada). Saúde: `GET /api/health` 200 `healthy` (`android/README.md:37`).
2. Conta **sintética** criada pelo app; nenhuma credencial EcoFlow/notificação real cadastrada (`android/README.md:31`).
3. Telemetria/controles simultâneos apenas pelo proxy local `node e2e/fixtures/android-proxy.mjs [success|failure|rate-limit]` em `127.0.0.1:3001`, com `adb reverse` apontando o device para ele e restauração ao final (`android/README.md:41-49`). Descoberta de dispositivos, clima, notificações e coleta MQTT ficam bloqueados no proxy — exatamente o perímetro seguro.
4. Proibido em qualquer evidência: `.env` real, serial/credencial reais, print com segredo, teste contra VPS/produção ou API EcoFlow real. Device de teste não é o aparelho com equipamento real vinculado.

## Apêndice B — Matriz mínima de dispositivos/viewports

- Emulador: `minSdk` declarado (hoje 23 no TWA) + 1 imagem atual (`targetSdk` 35, `android/app/build.gradle:34`).
- Físico: 1 aparelho Android com Chrome (para o smoke TWA coexistente) e FCM alcançável.
- Viewports CSS de referência (já exigidos na validação TWA em `android/README.md:87`): 360×780, 412×915, 800×1280 em retrato e paisagem, com teclado aberto; suíte web mobile usa 360×800/390×844/430×932 (`docs/mobile-pwa-plan.md:198`). Reutilizar as duas listas — não inventar uma terceira.
- Kiosk: aparelho/painel real por ≥1h (§5D).

## Apêndice C — Mapa achado → reteste exigido

| Achado | Linha da matriz | Reteste que fecha |
|---|---|---|
| SEN-01 settings read-modify-write (`auditoria-sentinel.md:101`) | settings/automations | edição concorrente 2 clientes sem perda (G9) |
| SEN-02 ciclo ATS fantasma (`:122`) | dashboard/ATS | fixture: falha EcoFlow simulada ⇒ nenhum ciclo contado |
| SEN-03 poda global multi-tenant (`:142`) | infra | SEC: usuário comum não poda aggregate alheio |
| SEN-04 clamp velocidade (`:159`) | settings/dashboard | CT: valor enviado = valor persistido = exibido |
| SEN-05 storm check-then-act (`:176`) | dashboard/storm | CONC 2 clientes: 1 comutação |
| SEN-06 sem idempotência (`:195`) | todos POST físicos | decisão (b) + teste de retry/timeout §4.5 |
| SEN-07/SEN-11 memória por instância (`:217,:293`) | sessão/controle | 2 clientes/instâncias: orçamento único respeitado **ou** risco aceito por waiver |
| SEN-12 SSE sem revalidação (`:309`) | dashboard/kiosk | revogar com stream aberto ⇒ queda + 401 ao reconectar |
| SEN-15/SEN-16 MQTT silencioso/stale (`:366,:384`) | dashboard | subscribe falho vira degradação visível; dado velho identificado |
| SEN-18/SEN-19 sessão irrevogável/logout (`:420,:439`) | login/profile/settings | §5B: revogação por dispositivo provada |
| SEN-20 replay TOTP (`:455`) | profile/login | §4.2: 2º uso recusado |
| SEN-22 subscribe push (`:493`) + SEN-39 VAPID efêmero (`:757`) | notificações | §4.3: registro autenticado por dispositivo |
| SEN-24/25/26 cache-stampede, revogação concorrente, instância única (`:526,:548,:563`) | statistics/profile/transversal | CONC dedicado; premissa documentada |
| C01 double-submit AC (frontend §2) | dashboard | fixture contando POSTs = 1 (§4.5) |
| C02/C03/C06 SSE duplicado/polling sem guarda/stale (`:228` mapa) | dashboard/kiosk | §4.4: 1 conexão, ordering por timestamp, stop sem setState pós-unmount |
| C05 corrida de sessão (`:228` / §2) | login/profile | login/logout concorrentes sem derrubar sessão válida |
| C07 dois POSTs não-atômicos | automations | salvar perfil = tudo ou nada visível (decisão b) |
| C10 saúde fabricada | dashboard/statistics | offline/erro ⇒ estado degradado explícito |
| C17 WakeLock kiosk (`src/pages/kiosk.tsx:89-118` via auditoria) | kiosk | §5D 1h em device |

## Apêndice D — Decisões pendentes que bloqueiam o marco (b)

1. Stack final (Flutter × Kotlin/Compose) e `minSdk` (o Credential Manager/push podem subir o piso vs. 23 do TWA).
2. Transporte de sessão nativa (Bearer sobre o mesmo token service × cookie gerenciado) mantendo `tokenVersion`+`jti` e sliding refresh equivalentes.
3. Push: registro FCM por dispositivo (novo contrato) e janela dual web-push+FCM sem duplicar; destino das VAPID efêmeras (SEN-39) no web.
4. Idempotência em POSTs críticos (SEN-06) e revalidação de sessão no SSE (SEN-12): corrigir no backend antes do par (d), ou aceitar formalmente com compensação no cliente.
5. Passkey: implementar (Credential Manager + WebAuthn validado) ou fora de escopo explícito.
6. PDF de relatório: gerar PDF real no servidor ou renderizar o HTML atual como relatório no app.
7. Atomicidade de salvar automação (C07/SEN-01): endpoint único ou protocolo de conflito (`updatedAt`) aceito pelo cliente.
8. Escopo de `/devices` e destino do TWA pós-nativo (coexistir, aposentar com redirect, ou manter só para kiosk).
