# Relatório Consolidado da Auditoria — WattFlow (Fase 1 → plano nativo)

**Papel:** Certifier (QA) · **Data:** 2026-12-09 · **Natureza:** consolidação somente-leitura dos relatórios da Fase 1. Nenhum código de produção foi alterado, nenhuma toolchain foi instalada e nenhum commit/PR foi feito. Nenhum `.env` real, credencial de produção ou API real da EcoFlow foi usado.

**Fontes consolidadas:** `auditoria-sentinel.md` (SEN-01..SEN-44), `auditoria-frontend-pixelcraft.md` (C01..C28 + H01..H08), `inventario-funcional-e-stacks.md` §9 (CR/AL/ME/BA, ApexDev), `auditoria-testes-unitarios.md` (F-01..F-20, UnitTestEngine), `auditoria-e2e-guardian.md` (E2EGuardian; lacunas E2E-C1..C11). Contexto de apoio: `avaliacao-devops-stacks.md`, `inventario-produto-ux.md`, `plano-qa-certifier.md`, `android/README.md`, `docs/qa/coverage-baseline.md`.

**Stack (decisão vigente, não reaberta):** Kotlin + Jetpack Compose, Android somente nativo. Flutter descartado salvo requisito futuro explícito de iOS/desktop.

---

## 1. Resumo executivo

### 1.1 Números brutos por auditoria (confiança separada)

| Auditoria | Escopo | Contagem bruta | Confiança |
|---|---|---|---|
| Sentinel (backend) | 44 achados | P0 0 · P1 4 · P2 22 · P3 18 (`auditoria-sentinel.md:47-53`) | **Confirmado 24** · provável 19 · hipótese 1. P1: 4/4 confirmados; P2: 8 confirmados + 14 prováveis; P3: 12 confirmados + 5 prováveis + 1 hipótese (SEN-28) |
| PixelCraft (frontend) | 28 achados + 8 hipóteses | P0 1 (C01) · P1 9 (C02–C10) · P2 15 (C11–C25) · P3 3 (C26–C28) (`auditoria-frontend-pixelcraft.md:283-284`) | **28 confirmados** (caminho de código demonstrável) · 8 hipóteses H01–H08 **sem severidade** |
| ApexDev (paridade) | 30 achados (§9) | CRITICA 6 · ALTA 10 · MEDIA 8 · BAIXA 6 (`inventario-funcional-e-stacks.md:29-37`) | Severidade = **impacto na paridade/segurança do nativo**, não urgência web nem confiança (`:500-501`); cada item cita `arquivo:linha` de leitura integral. O crítico refutou completude simples (`:19-20`, §10) |
| UnitTestEngine (testes) | 20 achados | ALTA 3 (F-01..F-03) · MEDIA 11 (F-04..F-14) · BAIXA 6 (F-15..F-20) (`auditoria-testes-unitarios.md:255-260`) | **Confirmados por execução + leitura** (suíte rodada 2×, §1.2) |
| E2EGuardian (E2E) | Sem escala de severidade | 12 arquivos / **74 testes listados**, **0 executados** nesta fase; 11 lacunas de cenário (E2E-C1..C11, §4 do relatório); harness com falsos-verdes quantificados | Contagens estáticas confirmadas; execução **bloqueada** (§1.3) — comportamento E2E atual é inferência de código, não observação |

### 1.2 Números consolidados (deduplicados, §2)

Após fundir sobreposições Sentinel×PixelCraft×ApexDev×UnitTest×E2E (**98 grupos AUD-01..AUD-98**):

| Severidade final | Grupos | Núcleo confirmado | Contém provável/hipótese |
|---|---:|---:|---:|
| P0 | 1 | 1 | 0 |
| P1 | 22 | 22 | 0 |
| P2 | 49 | 37 | 12 |
| P3 | 26 | 20 | 6 |
| **Total** | **98** | **80** | **18** |

Leitura: o risco dominante **não** é quantidade — são três cadeias de causa raiz (§3): (i) escrita concorrente sem transação/idempotência em torno de **comando físico**; (ii) estado **em memória de instância única** apresentado como garantia; (iii) cliente sem máquina de estado única (single-flight/epoch/timestamp), que fabrica saúde e troca dado velho por novo. As hipóteses (19 prováveis Sentinel + 8 hipóteses PixelCraft + inferências E2E) estão **fora** da tabela-mestra de confirmados quando são o núcleo do achado; quando um grupo confirmado tem faceta provável, isso está marcado na coluna de severidade.

### 1.3 Saúde da suite e toolchain (estado real verificado)

- **Unitários Vitest: 616/616 verdes** em 64 arquivos, em duas execuções independentes (16,01s e 14,85s), 0 pulados/`skip`/`only`, com `DATABASE_URL`/`ECOFLOW_BASE_URL` dummy em `127.0.0.1:1` — prova de que a suíte não depende de banco/API reais, **exceto F-01** (`auditoria-testes-unitarios.md:42-59`). `tsc --noEmit` limpo, exit 0 (`:68-77`). **Lint não executado:** não há config ESLint no repo; `next lint` exigiria setup (`:79-82`).
- **Cobertura (medição 09/12):** linhas 56,59% (5343/9440), margem de **0,59pp** sobre o ratchet de 56% (`auditoria-testes-unitarios.md:178-186`). Domínio segue forte (90,41% linhas); **páginas, componentes e contexto em 0%** (35 arquivos com 0%, incl. `EcoFlowTestUseCase` 0/21) (`:190-251`). Ou seja: a suíte prova o miolo no servidor, não prova telas/sessão/cliente — exatamente onde moram P0/P1 do PixelCraft.
- **E2E Playwright: não executado nesta fase.** A listagem (`--list`) confirmou 74 testes/12 arquivos (`auditoria-e2e-guardian.md:53`), mas a suíte completa foi bloqueada por: sem PostgreSQL descartável confirmado, `.env` real proibido mas carregável pelo Next via `...process.env` (`playwright.config.ts:31`), cron local ligado por padrão (`playwright.config.ts:44-45`) e sandbox negando escrita/listen (`auditoria-e2e-guardian.md:202-222`). `test-results/` e `playwright-report/` são histórico de 20/11/2026 — **não são evidência do código atual** (`:28-31`).
- **Toolchain Android: bloqueado para as duas stacks.** Sem JDK (`java`/`javac` ausentes), sem Flutter/Dart, sem Gradle global; `JAVA_HOME`/`ANDROID_HOME`/`ANDROID_SDK_ROOT` vazias; SDK presente só com platform android-35 + build-tools 34/35; `compileSdk 36` exige Platform 36 ausente (`avaliacao-devops-stacks.md:18,31-84`; `inventario-funcional-e-stacks.md:433-474`). Há emulador API 35 (`televault`) rodando e `adb` funcional — serve para smoke, não para compilar. Nenhum device físico conectado. Kotlin precisa só de JDK 17 + Platform 36 sobre o SDK existente; Flutter exigiria baixar o SDK completo — um dos pilares do consenso já tomado.

### 1.4 Decisão de stack — revisão

Não encontrei evidência nova forte contra **Kotlin + Jetpack Compose** nos relatórios lidos: ApexDev (`inventario-funcional-e-stacks.md:8-9`) e DevOps (`avaliacao-devops-stacks.md:19-21`) convergem, e os achados de maior risco (sessão Bearer, push FCM, SSE com headers, MVVM single-flight) são **independentes de stack** — nascem no contrato do backend e na máquina de estado do cliente. As menções neutras a Flutter nos relatórios de teste são anteriores à decisão e tratam de sugestões de teste, não de recomendação. **A decisão permanece; nenhuma reabertura proposta.**

---

## 2. Tabela-mestra deduplicada

**Regras de consolidação.** (1) Sobreposição Sentinel×PixelCraft×ApexDev×UnitTest×E2E sobre a **mesma causa raiz** aparece **uma vez** (AUD-xx), com todas as referências cruzadas na evidência. (2) Severidade final = a mais grave entre as fontes, com conversão ApexDev CRITICA→P1 (P0 reservado a duplicação física confirmada no cliente), ALTA→P1, MEDIA→P2, BAIXA→P3 — exceto AUD-06, elevado a P1 pelo critério do próprio UnitTest (comando físico duplicável). (3) Confiança: `conf` = mecanismo provado no código/execução; `prov` = mecanismo no código + condição de implantação/corrida estreita. (4) **Gap** = não é bug do produto web atual, é ausência de contrato para o nativo puro (coluna Impacto diz isso). (5) P3 entra completo no mapa do Apêndice (§6); hipóteses PixelCraft H01–H08 não têm AUD próprio (H01 fundida em AUD-01/AUD-24; H02–H08 só no Apêndice).

### P0

| ID | Título curto | Área | Sev. final | Evidência principal | Impacto (1 linha) |
|---|---|---|---|---|---|
| AUD-01 | Double-submit do toggle AC na janela de fechamento do modal | frontend | **P0·conf** | C01 (`auditoria-frontend-pixelcraft.md:34`); apoio E2E-C4/C5 (`auditoria-e2e-guardian.md:233-234`) e H01 (`:241-244`) | Um toque vira dois comandos físicos ligando/desligando a saída AC |

### P1

| ID | Título curto | Área | Sev. final | Evidência principal | Impacto (1 linha) |
|---|---|---|---|---|---|
| AUD-02 | Settings/automations: read-modify-write sem transação nem optimistic lock | backend | **P1·conf** | SEN-01 (`auditoria-sentinel.md:101`); F-03 (`auditoria-testes-unitarios.md:309`); faceta cliente C08 (`auditoria-frontend-pixelcraft.md:83`) | Escrita concorrente (app×web, dois aparelhos) perde configuração em silêncio |
| AUD-03 | Falha silenciosa da EcoFlow conta ciclo ATS que não aconteceu | backend | **P1·conf** | SEN-02 (`auditoria-sentinel.md:122`) | Saúde/ciclos da ATS exibidos e alertados sobre evento físico inexistente |
| AUD-04 | Qualquer autenticado dispara poda global de agregados (todos os tenants) | backend | **P1·conf** | SEN-03 (`auditoria-sentinel.md:142`) | Usuário comum apaga/encurta histórico agregado de todos os usuários |
| AUD-05 | `setAcChargingSpeed(0)` clampado para 100W no cliente, 0W no banco | backend | **P1·conf** | SEN-04 (`auditoria-sentinel.md:159`) = CR-05 (`inventario-funcional-e-stacks.md:515-516`) | O aparelho recebe 100W enquanto UI/DB afirmam 0W na ponta |
| AUD-06 | Storm mode check-then-act: comuta e incrementa ciclo duas vezes | backend | **P1·conf** | SEN-05 (`auditoria-sentinel.md:176`, P2) + F-02 ALTA (`auditoria-testes-unitarios.md:292`) | ON/OFF concorrentes duplicam comando físico e contador ATS |
| AUD-07 | Economia de energia tem 3 definições divergentes no produto | backend | **P1·conf** | CR-06 (`inventario-funcional-e-stacks.md:517-518`) | Dashboard, relatório e cron mostram R$ economizados diferentes para o mesmo período |
| AUD-08 | Tela Settings chama rota de descoberta inexistente | frontend | **P1·conf** | AL-06 (`inventario-funcional-e-stacks.md:531-533`): `settings.tsx:345` → `/api/ecoflow/discover-devices` (inexistente) | Descoberta de dispositivos pela tela de Configurações sempre falha |
| AUD-09 | Indicador de conexão abre uma segunda conexão SSE sempre | frontend | **P1·conf** | C02 (`auditoria-frontend-pixelcraft.md:41`); mapa (`:230-236`); apoio E2E-C10 | Custo dobrado de stream por tela e estados de conexão divergentes na mesma página |
| AUD-10 | Polling sem guarda de voo: requests se sobrepõem | frontend | **P1·conf** | C03 (`auditoria-frontend-pixelcraft.md:48`); apoio E2E-C3 | Respostas fora de ordem; `finally` limpa estado de um voo mais novo |
| AUD-11 | Fetch por intervalo/medição sem epoch nem abort | frontend | **P1·conf** | C04 (`auditoria-frontend-pixelcraft.md:55`) = F-09 (`auditoria-testes-unitarios.md:402`) | Resposta antiga sobrescreve a nova e a tela volta no tempo |
| AUD-12 | Sessão de autenticação: chamadas sobrepostas sem ordem | frontend | **P1·conf** | C05 (`auditoria-frontend-pixelcraft.md:62`) | Login válido é derrubado por resposta atrasada de uma chamada anterior |
| AUD-13 | Snapshot SSE congelado vence polling mais fresco (sem timestamp) | frontend | **P1·conf** | C06 (`auditoria-frontend-pixelcraft.md:69`); causa servidor AUD-33 | Dashboard mostra valor velho como tempo real após reconectar |
| AUD-14 | Salvar Automações faz dois POSTs sequenciais não-atômicos | frontend | **P1·conf** | C07 (`auditoria-frontend-pixelcraft.md:76`) | Falha no meio deixa limiar novo com automação velha, sem erro visível |
| AUD-15 | Carga inicial sobrescreve edição em andamento (sem guarda de "sujo") | frontend | **P1·conf** | C09 (`auditoria-frontend-pixelcraft.md:90`); apoio E2E-C7 (cron durante edição) | O que o usuário digitou é substituído pelo polling de fundo |
| AUD-16 | Falha de API exibe saúde perfeita fabricada (ATS 100%, SOH 100) | frontend | **P1·conf** | C10 (`auditoria-frontend-pixelcraft.md:97`); facetas AUD-49/AUD-80 | Em erro de rede/API, a tela afirma equipamento saudável sem dado algum |
| AUD-17 | Testes da Etapa 3 fazem HTTPS real para o Telegram | teste | **P1·conf** | F-01 (`auditoria-testes-unitarios.md:269`; divulgação `:17-24`) | Suíte depende de rede externa: lenta/flaky em CI e com "token" fictício em trânsito real |
| AUD-18 | Caminho de controle físico sem teste automatizado direto | teste | **P1·conf** | F-04 (`auditoria-testes-unitarios.md:327`) + F-12 (`:465`, `EcoFlowTestUseCase` 0/21); E2E: zero specs com `test-control`/`storm-mode` (`auditoria-e2e-guardian.md:10`) | O fluxo mais perigoso do produto é o menos provado por teste |
| AUD-19 | Falsos-verdes estruturais na suíte E2E web | teste | **P1·conf** | `auditoria-e2e-guardian.md:12,61-65`: 25 guardas `includes("/login")`, 19 `test.skip`, 4 asserts condicionais, 9 aceites `[401,500]` | E2E "verde" sem ter asseverado a tela/fluxo pretendido |
| AUD-20 | Contrato de sessão mobile inexistente: cookie-only + CSRF por Origin + sem refresh | backend | **P1·conf (gap)** | CR-02 (`inventario-funcional-e-stacks.md:508-509`) + AL-07 (`:534`); DevOps §4.1 (`avaliacao-devops-stacks.md:178`) | Cliente nativo puro não autentica nem muta: exige Bearer + isenção CSRF p/ Bearer + refresh rotativo |
| AUD-21 | Push nativo inexistente (web-push/VAPID não entrega em app) | backend | **P1·conf (gap)** | CR-03 (`inventario-funcional-e-stacks.md:510-511`) + AL-01/AUD-39 (subscribe atual) | Sem FCM + registro de token por dispositivo, o nativo nasce sem alerta algum |
| AUD-22 | ATS é indireta (AC+debounce+claim+rollback): semântica deve ficar no servidor | backend | **P1·conf (gap/paridade)** | CR-04 (`inventario-funcional-e-stacks.md:512-514`); controles em AUD-33/§5 PC-01 | Recriar "ATS" no cliente quebra contagem de ciclos, debounce e rollback |
| AUD-23 | Passkey é stub 501: login Android por passkey exige WebAuthn no servidor | backend | **P1·conf (gap)** | AL-03 (`inventario-funcional-e-stacks.md:525-526`) + BA-01 parcial (`:562-563`); `passkey.ts:155-160` | Credential Manager no app bate em servidor que não verifica attestation/desafio |

### P2 — backend (AUD-24..AUD-50)

| ID | Título curto | Área | Sev. final | Evidência principal | Impacto (1 linha) |
|---|---|---|---|---|---|
| AUD-24 | POSTs críticos sem chave de idempotência no servidor | backend | **P2·conf** | SEN-06 (`auditoria-sentinel.md:195`); H01 (`auditoria-frontend-pixelcraft.md:241-244`); apoio E2E-C5 | Retry pós-timeout repete efeito físico/cadastro sem prova de deduplicação |
| AUD-25 | Premissa de instância única: cooldowns, rate-limit, caches e MQTT só em memória | backend | **P2·conf/prov** | SEN-11 conf (`auditoria-sentinel.md:293`) + SEN-07 prov (`:217`) + SEN-26 prov (`:563`) = AL-09 (`inventario-funcional-e-stacks.md:537-538`) | Escalar p/ 2 instâncias multiplica orçamento de rate-limit/cooldown e parte o stream |
| AUD-26 | Crons sem trava de sobreposição (rollup apaga bruto; relatório duplica/"enviado" fantasma) | backend | **P2·conf/prov** | SEN-08 prov (`auditoria-sentinel.md:235`) + SEN-09 prov (`:257`) + SEN-10 conf (`:276`) = F-07 (`auditoria-testes-unitarios.md:366`) | Execuções sobrepostas perdem dado bruto ou avisam sucesso sem entrega |
| AUD-27 | Scheduler de fundo não versionado no repo (quem chama sync/rollup/relatório?) | backend | **P2·conf (gap)** | CR-01 (`inventario-funcional-e-stacks.md:505-507`): Docker só watchdog MQTT | Paridade não confirmável: cadência de produção fora do código auditado |
| AUD-28 | Conexões SSE nunca revalidam a sessão de abertura | backend | **P2·prov** | SEN-12 (`auditoria-sentinel.md:309`) | Sessão revogada continua recebendo telemetria pelo stream já aberto |
| AUD-29 | SSE sem `id:`/`retry:` (sem resume) e cliente web sem headers | backend | **P2·conf (gap)** | AL-08 (`inventario-funcional-e-stacks.md:535-536`) | Reconectar exige snapshot novo; retomada incremental impossível hoje |
| AUD-30 | Teardown do SSE depende de eventos após `await` (vazamento/backpressure) | backend | **P2·prov** | SEN-13 (`auditoria-sentinel.md:326`); borda de teste F-15→AUD-93 | Conexão morta pode vazar handler e travar escrita sem pressão de retorno |
| AUD-31 | `stopStream` durante start em voo deixa cliente MQTT órfão executando automação | backend | **P2·prov** | SEN-14 (`auditoria-sentinel.md:345`) | Trocar credencial/serial pode deixar automação antiga atuando |
| AUD-32 | Falha de subscribe MQTT só logada: stream fantasma "conectado" | backend | **P2·conf** | SEN-15 (`auditoria-sentinel.md:366`) | UI/servidor creem em tempo real sem receber dado nenhum |
| AUD-33 | Snapshot MQTT mescla pacotes parciais/fora de ordem; automação age sobre campo stale | backend | **P2·prov** | SEN-16 (`auditoria-sentinel.md:384`) | Decisão ATS/térmica tomada sobre SOC/potência de pacotes misturados |
| AUD-34 | Rollback do claim ATS inexato (decrementa ciclo errado, reabre debounce) | backend | **P2·prov** | SEN-17 (`auditoria-sentinel.md:402`) + F-16 BAIXA (`auditoria-testes-unitarios.md:520`) | Contadores/debounce divergem após falha exatamente no caminho de segurança |
| AUD-35 | Token legado/sem `jti` aceito e irrevogável por dispositivo (fail-open) | backend | **P2·conf** | SEN-18 (`auditoria-sentinel.md:420`) = AL-02 (`inventario-funcional-e-stacks.md:524`); teste F-10 (`auditoria-testes-unitarios.md:424`) | Sessão antiga não pode ser revogada só naquele aparelho |
| AUD-36 | Revogação/logout inconsistentes (engole falha, derruba todas, 200 sem revogar) | backend | **P2·conf** | SEN-19 (`auditoria-sentinel.md:439`) + AL-05 (`inventario-funcional-e-stacks.md:529-530`) + ME-08 (`:557-558`) | Usuário crê que encerrou a sessão (ou só a sua) e continua válido — ou perde todas |
| AUD-37 | Replay de TOTP na ativação do 2FA (verificar×gravar não-atômicos) | backend | **P2·prov** | SEN-20 (`auditoria-sentinel.md:455`) | Mesmo código vale duas vezes na janela de ativação |
| AUD-38 | Migração lazy de segredos pode ressuscitar credencial já rotacionada | backend | **P2·prov** | SEN-21 (`auditoria-sentinel.md:474`) | Segredo trocado volta a valer por caminho de migração atrasado |
| AUD-39 | Subscribe de push anônimo e sem CSRF sequestra endpoint alheio | backend | **P2·prov** | SEN-22 (`auditoria-sentinel.md:493`) = AL-01 (`inventario-funcional-e-stacks.md:522-523`) | Atacante registra endpoint de vítima e recebe/desvia seus alertas |
| AUD-40 | Cooldown de alerta crítico consumido mesmo quando o disparo falha | backend | **P2·conf** | SEN-23 (`auditoria-sentinel.md:509`) | Primeira falha consome a janela e o alerta real seguinte é suprimido |
| AUD-41 | Caches de statistics/payback: stampede sem single-flight nem invalidação | backend | **P2·prov** | SEN-24 (`auditoria-sentinel.md:526`) = F-08 (`auditoria-testes-unitarios.md:387`) | Rajada recalcula agregações; settings novo não invalida cache e tela mostra dado velho |
| AUD-42 | "Revogar outras sessões" perde para login concorrente | backend | **P2·prov** | SEN-25 (`auditoria-sentinel.md:548`) | Login aberto na corrida sobrevive à revogação em massa |
| AUD-43 | `/auth/me`: sem checagem de método e 200 para não-autenticado | backend | **P2·conf** | AL-04 (`inventario-funcional-e-stacks.md:527-528`) | Cliente que confia no status (não no corpo) trata deslogado como sucesso |
| AUD-44 | `hysteresisWindowMinutes` persistido e exposto, sem nenhum efeito | backend | **P2·conf** | AL-10 (`inventario-funcional-e-stacks.md:539-540`) | Usuário configura histerese que o motor ignora silenciosamente |
| AUD-45 | Defaults térmicos divergentes (42/48 vs 45/50) entre caminhos | backend | **P2·conf** | ME-01 (`inventario-funcional-e-stacks.md:544-545`) | Proteção térmica muda conforme a rota que responde |
| AUD-46 | `targetPaybackYears` persistido e não usado no cálculo | backend | **P2·conf** | ME-02 (`inventario-funcional-e-stacks.md:546-547`) | Meta de payback configurável não altera payback/amortização exibidos |
| AUD-47 | Toggles `dailyReportMetric*` não lidos pelo relatório diário | backend | **P2·conf** | ME-03 (`inventario-funcional-e-stacks.md:548-549`) | Preferência de métricas do relatório não tem efeito |
| AUD-48 | Duplicidades legadas de tarifa com precedência delicada | backend | **P2·conf** | ME-04 (`inventario-funcional-e-stacks.md:550-551`) | Qualquer refatoração ingênua muda tarifa/ponta sem ninguém perceber |
| AUD-49 | `dashboard-status` foge do fail-closed: 200 com defaults públicos sem sessão | backend | **P2·conf** | ME-05 (`inventario-funcional-e-stacks.md:552-553`) | Sem login, endpoint devolve valores padrão que parecem estado real |
| AUD-50 | `ecoflowAccessKey` devolvida em claro no GET de settings | backend | **P2·conf** | ME-07 (`inventario-funcional-e-stacks.md:555-556`) | Identificador sensível trafega/loga no cliente mesmo com segredo mascarado |

### P2 — frontend e teste (AUD-51..AUD-72)

| ID | Título curto | Área | Sev. final | Evidência principal | Impacto (1 linha) |
|---|---|---|---|---|---|
| AUD-51 | Guarda de edição do ATS furada pelo toggle "automação ativa" | frontend | **P2·conf** | C11 (`auditoria-frontend-pixelcraft.md:104`) | Campo supostamente travado muda pelo toggle vizinho |
| AUD-52 | Fallback de polling continua após `destroy()` e notifica UI desmontada | frontend | **P2·conf** | C12 (`auditoria-frontend-pixelcraft.md:111`) | Callback pós-unmount: warning/estado em componente morto |
| AUD-53 | `VisibilityPollingController.stop()` chama setState no cleanup | frontend | **P2·conf** | C13 (`auditoria-frontend-pixelcraft.md:118`) | Update em componente desmontando a cada pausa de polling |
| AUD-54 | Widgets de polling sem guarda de montagem (setState após unmount) | frontend | **P2·conf** | C14 (`auditoria-frontend-pixelcraft.md:125`) | Vazamento de estado e ruído em toda troca de tela |
| AUD-55 | `initialData` dessincroniza (bateria/tarifa ignoram prop; ATS/payback param de poll) | frontend | **P2·conf** | C15 (`auditoria-frontend-pixelcraft.md:132`) | Widget mostra dado inicial velho e nunca atualiza |
| AUD-56 | Banner de tempestade dispensado nunca reaparece na mesma sessão | frontend | **P2·conf** | C16 (`auditoria-frontend-pixelcraft.md:139`) | Alerta de segurança some até reload completo da página |
| AUD-57 | WakeLock do kiosk vaza locks anteriores e escreve estado após unmount | frontend | **P2·conf** | C17 (`auditoria-frontend-pixelcraft.md:146`; `src/pages/kiosk.tsx:89-118` via auditoria) | Painel de parede apaga a tela afirmando wake-lock ativo |
| AUD-58 | `closeModal` (180ms) fecha modal reaberto e escreve estado após unmount | frontend | **P2·conf** | C18 (`auditoria-frontend-pixelcraft.md:153`) | Timer de fechamento derruba modal recém-aberto |
| AUD-59 | Flag única de toggle de aparelhos sobrescrita entre itens concorrentes | frontend | **P2·conf** | C19 (`auditoria-frontend-pixelcraft.md:160`) | Um aparelho termina o voo e libera/apaga o estado do outro |
| AUD-60 | Modal de relatório: `onClose` inline recria scroll-lock a cada render | frontend | **P2·conf** | C20 (`auditoria-frontend-pixelcraft.md:167`) | Churn de listeners; Escape/scroll-lock piscam a cada telemetria (2s) |
| AUD-61 | `useLiveTelemetry` ignora mudanças de opções (stale closure) | frontend | **P2·conf** | C21 (`auditoria-frontend-pixelcraft.md:174`) | Trocar URL/intervalo em runtime não surte efeito |
| AUD-62 | Seleção de simulação em Dispositivos reseta a cada recarga e diverge do Dashboard | frontend | **P2·conf** | C22 (`auditoria-frontend-pixelcraft.md:181`) | Duas telas mostram simulações diferentes do mesmo equipamento |
| AUD-63 | Ciclos ATS exibidos são incrementados localmente, sem reconciliação | frontend | **P2·conf** | C23 (`auditoria-frontend-pixelcraft.md:188`); irmão servidor AUD-03 | Contador da tela diverge do contador real do banco |
| AUD-64 | "Restaurar Padrões de Fábrica" descarta edições sem confirmação | frontend | **P2·conf** | C24 (`auditoria-frontend-pixelcraft.md:195`) | Perda de edição em um clique acidental |
| AUD-65 | Setup de 2FA sem trava de voo gera segredos concorrentes | frontend | **P2·conf** | C25 (`auditoria-frontend-pixelcraft.md:202`); irmão servidor AUD-37 | Dois segredos TOTP pendentes; ativação usa o inesperado |
| AUD-66 | Sem integração com Postgres real; isolamento de banco só procedimental | teste | **P2·conf** | F-05 (`auditoria-testes-unitarios.md:342`) + F-06 (`:356`); matriz (`:600`) | Claim/constraint só provados com fake DB; teste errado pode tocar banco real |
| AUD-67 | Assinatura EcoFlow e cliente HTTP com cobertura indireta e baixa | teste | **P2·conf** | F-11 (`auditoria-testes-unitarios.md:450`); `EcoFlowHttpClient` 48,29%, assinatura 28,57% (`:211-251`) | Código que monta comando físico tem a menor prova unitária |
| AUD-68 | Massa de páginas/componentes/contexto com 0% (35 arquivos) | teste | **P2·conf** | F-13 (`auditoria-testes-unitarios.md:479`); mapa (`:222-251`); `/devices` fora de specs e da allowlist do proxy (`auditoria-e2e-guardian.md:72`) | Não há rede de caracterização para portar telas ao nativo |
| AUD-69 | Baseline de cobertura defasada; margem do ratchet de linhas em 0,59pp | teste | **P2·conf** | F-14 (`auditoria-testes-unitarios.md:491`); medição (`:178-186`) | Qualquer arquivo novo mal coberto derruba o CI ou força rebaixar o ratchet |
| AUD-70 | Harness E2E não-hermético (1 projeto desktop, env herdado, cron ligado, rede externa) | teste | **P2·conf** | `auditoria-e2e-guardian.md:20-26,65,202-212` (`playwright.config.ts:31,44-45`); F-19 (`auditoria-testes-unitarios.md:566`) | Resultado do E2E depende da máquina/banco/rede, não só do código |
| AUD-71 | Lacunas E2E: relógio, offline real, multi-stream e download em navegação | teste | **P2·conf** | E2E-C6/C8/C10/C11 (`auditoria-e2e-guardian.md:235,237,239-240`); apoio PixelCraft H03/H07 | Bordas de TOTP/tarifa, cold start offline e arquivo em voo nunca provados em navegador |
| AUD-72 | Botão "esqueci a senha" é só toast (stub de UX sem backend) | frontend | **P2·conf** | BA-01 parcial (`inventario-funcional-e-stacks.md:562`) | Recuperação de conta anunciada na UI não existe no servidor |

---

## 3. Temas transversais (aprofundamento)

### 3.1 Transações e optimistic locking — quase tudo é read-modify-write

O dado estrutural: existe **um** `prisma.$transaction` em todo o escopo produtivo (registro de usuário, `src/pages/api/auth/register.ts:139`) e `updatedAt` de `UserConfiguration` (`prisma/schema.prisma:174`) nunca é usado como condição de escrita (`auditoria-sentinel.md:55-60`). Todo o resto — settings inteiro, automações, storm, temperatura máxima, rollback de claim — lê snapshot, decide e grava depois. Concorrência real (dois aparelhos, app+web, cron durante edição) cai em "último a gravar vence", sem erro para ninguém: AUD-02 (perda de config), AUD-06 (storm 2×), AUD-34 (rollback sobre timestamp restaurado incondicionalmente), AUD-79 (temperatura máx. RMW). No cliente, o mesmo defeito aparece como dois POSTs sequenciais (AUD-14), formulário velho sobrescrevendo novo (C08 dentro de AUD-02) e carga inicial atropelando edição (AUD-15). **Para o nativo:** não é um detalhe de backend — é o contrato. Ou o BFF ganha transação/optimistic locking (`updatedAt` na condição do `updateMany`, como já existe no claim ATS — PC-01), ou o app Compose precisa nascer com detecção de conflito e resolução visível. Recomendação: corrigir no servidor antes do par (d); cliente só com retry inteligente reproduz a perda silenciosa com outra roupa.

### 3.2 Idempotência — o elo que falta entre "cliquei" e "comando físico"

Nenhum POST crítico aceita chave de idempotência (a palavra só aparece em comentários — `auditoria-sentinel.md:57-58`; AUD-24). A cadeia completa do risco tem três elos independentes e todos falham hoje: o cliente **emite** duplicado (AUD-01, P0), a rede **ambigua** pós-timeout (servidor executou, cliente não sabe — E2E-C5), e o servidor **aceita** duplicado (AUD-24; storm ainda por cima é check-then-act, AUD-06). O claim ATS com `updateMany` condicional (PC-01) prova que o padrão atômico existe no repo — ele só não foi aplicado à borda HTTP/test-control/storm. **Para o nativo:** single-flight no ViewModel resolve o primeiro elo; só chave de idempotência (`Idempotency-Key` por comando, guardada com o resultado) resolve os outros dois. Decisão obrigatória no marco (b) do plano de QA: implementar no BFF ou aceitar formalmente que timeout em toggle = reconciliar por leitura **sem** reenvio automático (nunca repetir cegamente).

### 3.3 Estado em memória single-instance — fidelidade de um processo só

Cooldown de comutação/override (AUD-25, SEN-07), rate-limit por IP/usuário (SEN-11), caches de weather/statistics/payback (AUD-41, AUD-80), `Map` de subscriptions web-push (AUD-85), singleton MQTT e seus listeners (`EcoFlowMqttStreamService.ts:81-84`, via AL-09): tudo vive no heap de **um** processo Node. O `docker-compose` atual sobe instância única (`auditoria-sentinel.md:27-32`), então nada disso morde hoje — morde no dia em que houver 2 réplicas, um restart no meio de um cooldown, ou o usuário com app+web disputando o mesmo equipamento (que é o caso normal, não o patológico). Efeitos: orçamento de rate-limit multiplicado por instância, cooldown zerado no deploy (janela de flap), dois streams MQTT por usuário, cache weather por instância. **Para o nativo:** a premissa precisa ser decisão explícita e testada com 2 clientes/instâncias — ou o backend externaliza (Redis/DB para cooldowns e rate-limit, dono único do stream MQTT), ou o produto declara "1 instância" como invariante operacional e o app trata 429/cooldown como autoridade mesmo assim.

### 3.4 SSE/MQTT lifecycle — três máquinas de estado que ninguém termina de desenhar

Servidor MQTT: subscribe falho vira stream fantasma (AUD-32), snapshot mistura pacotes parciais/fora de ordem (AUD-33), `stopStream` durante start deixa órfão executando automação (AUD-31), reconexão fixa sem backoff (AUD-76/AUD-30 do mapa) e drenagem de `isConnecting` (SEN-30→AUD-76). Transporte SSE: sem `id:`/`retry:` não há resume (AUD-29); teardown preso a eventos registrados depois de `await`, sem backpressure (AUD-30); extras sobrescrevem valor novo com antigo (SEN-40→AUD-86); sessão revogada não derruba stream aberto (AUD-28). Cliente web: segunda conexão permanente (AUD-09), polling sem guarda de voo (AUD-10), fetch sem epoch/abort (AUD-11), snapshot velho vencendo fresco (AUD-13), polling após `destroy()` (AUD-52) e opções stale (AUD-61) — o mapa por tela (`auditoria-frontend-pixelcraft.md:230-236`) mostra Dashboard/Estatísticas/Kiosk/Dispositivos pagando 2× SSE + pollings de 2s/8s/120s/300s simultâneos. **Para o nativo (Compose):** uma única fonte de verdade por tela (ViewModel + `StateFlow`), cliente HTTP para SSE (aceita Bearer — `EventSource` web não aceita headers, AL-08), backoff com jitter, timestamp em todo snapshot, e lifecycle Android (foreground/background/process death) como casos de teste, não como improviso. Nada de MQTT da EcoFlow no cliente: credencial BYOK e automação ficam no servidor (AUD-22).

### 3.5 Sessão/2FA — núcleo forte, bordas porosas

O núcleo é bom (§5): token HMAC com escopo separado `session`×`2fa_challenge`, `tokenVersion` atômico, `jti` fail-closed **quando existe**, contador TOTP consumido atomicamente no login. As bordas porosas são todas de **ciclo de vida**: token emitido sem `jti`-tail quando o registro falha (AUD-35; legado aceito e irrevogável), logout que engole falha ou derruba todas as sessões e revogação `unsupported` com 200 (AUD-36), "revogar outras" perdendo para login concorrente (AUD-42), troca de senha/email/registro em check-then-act degradando para 500 (SEN-43→AUD-89), replay na **ativação** do TOTP (AUD-37 — o login está atômico, a ativação não), segredos concorrentes no setup (AUD-65) e migração lazy ressuscitando segredo (AUD-38). No cliente, chamadas de sessão sobrepostas sem ordem derrubam login válido (AUD-12). **Para o nativo:** o contrato (AUD-20) precisa nascer com refresh rotativo + revogação por dispositivo nomeado; o app nunca confirma "sessão encerrada" em 200 otimista — só após o servidor responder a semântica final (AUD-36/AUD-43).

### 3.6 Saúde fabricada em erro — o defeito transversal de UX

C10 (AUD-16) é a forma visível: falha de API vira ATS 100% "Excelente" e SOH 100. As formas servidor são irmãs: `dashboard-status` responde 200 com defaults públicos sem sessão (AUD-49), falha de subscribe MQTT vira "conectado" (AUD-32), Open-Meteo fora do ar vira "sem tempestade" silencioso (AUD-80), relatório diário marca "enviado" sem nenhum canal entregar (AUD-26), revogação `unsupported` responde 200 (AUD-36), cooldown consumido na falha suprime o alerta seguinte (AUD-40). O padrão é um só: **erro tratado como estado feliz com valor plausível**. **Para o nativo:** estado degradado é requisito de paridade — `Offline/Degradado` com timestamp do último dado real, nunca default de sucesso; e todo 200 precisa ser conferido por campo de negócio (`success`/estado), não só por status HTTP (o proxy `failure` já ensina isso: HTTP 200 com `success:false`).

### 3.7 Cron sobreposto — e o scheduler que não está no repo

Duas metades: (i) ops que existem não têm trava — sync, rollup e relatório diário sobrepostos apagam bruto não agregado, sobrescrevem o diário e duplicam envio (AUD-26; SEN-08/09 prováveis, SEN-10 confirmado, sem cobertura concorrente F-07); (ii) quem dispara periodicamente sync/rollup/daily-report **não está versionado** (AUD-27/CR-01: Docker só faz watchdog MQTT de 5 min chamando `/api/mqtt-stream`). Some-se o daemon local de 2s sem guarda em voo citado como contexto (`scripts/local-sync-daemon.js:313-330`, `auditoria-sentinel.md:30-32`) e o `DISABLE_LOCAL_CRON` que segura o ambiente local. **Para o nativo:** nada disso é visível na tela — até o histórico "sumir" ou o relatório chegar 2×. O agendador precisa virar código versionado com trava de sobreposição (claim/lease por job) antes de qualquer promessa de paridade de estatísticas/relatórios; e o app não pode assumir cron local nenhum.

---

## 4. Ordem recomendada de correção — pré-requisitos do nativo vs backlog

Critério: **risco** (dano físico/dado/segurança × probabilidade em uso real com 2 clientes) × **esforço** (toca contrato BFF × só cliente × só teste). O que é P0/P1 em produção web atual se corrige **na web** independentemente do nativo; o que é padrão de cliente (AUD-09..15, AUD-51..65) **não se porta** — vira requisito de desenho do Compose, não retrabalho em React.

| Onda | Escopo (IDs) | Justificativa risco × esforço |
|---|---|---|
| **0 — Destravar prova** (antes de codar) | Instalar JDK 17 + Platform 36 e fixar `JAVA_HOME`/`ANDROID_HOME`; ambiente E2E descartável executável (Postgres de teste confirmado, `E2E_DISABLE_LOCAL_CRON=true`); AUD-17 (mock no dispatcher — suíte hermética, esforço S); AUD-69 (atualizar baseline — esforço S, destrava o ratchet) | Sem isto, nenhum build nativo nem E2E roda: risco de decidir no escuro. Custo baixo, pré-condição de tudo |
| **1 — Pré-requisitos do nativo no BFF** (bloqueiam par (d) do plano de QA) | AUD-20 Bearer+isenção CSRF+refresh rotativo (M); AUD-21 FCM+registro por dispositivo (M); AUD-27 scheduler versionado + AUD-26 travas/claim por job (M); AUD-02 transação/optimistic lock settings+automations (M); AUD-06 storm atômico (S–M, mesmo padrão do claim); AUD-24 decisão+chave de idempotência nos POSTs físicos (M); AUD-35/AUD-36/AUD-42 semântica de `jti`/revogação por dispositivo (M); AUD-28/AUD-29 SSE revalida sessão + frames com `id:` (S–M); AUD-04 guarda de tenant na poda (S, segurança — pode ir já); AUD-07 fonte única de economia (M, dados — definir antes das telas financeiras) | São contrato: o app nasce contra eles ou nasce errado. AUD-04 é o quick-win (esforço S, severidade P1 de segurança). AUD-22 não é código: é **proibição de desenho** (ATS fica no servidor) + testes de caracterização |
| **2 — P0/P1 do produto atual** (usuário web sofre hoje; nativo não pode nascer com o padrão) | AUD-01 single-flight+guarda no modal (S); AUD-03 não contar ciclo sem sucesso EcoFlow (S–M); AUD-05 corrigir clamp/registro 0W (S); AUD-08 rota de descoberta (S); AUD-16 estado degradado honesto substitui defaults fabricados (M); AUD-18/AUD-19/AUD-68 testes do caminho físico + fim dos falsos-verdes (M, vira a rede de caracterização do nativo); AUD-09..15/AUD-12 máquinas de estado do cliente (M no web; **no nativo é desenho**, não port) | Risco alto e presente em produção; esforço concentrado em poucos arquivos. AUD-23 (passkey) só entra aqui se o produto decidir suportar login por passkey — senão fica gap declarado (esforço L, benefício opcional) |
| **3 — Backlog P2** (com dono e desenho, sem bloquear MVP) | AUD-25 externalizar estado ou declarar invariante 1-instância (M–L, decisão de ops); AUD-30/31/32/33 lifecycle MQTT/SSE (M); AUD-34 rollback exato (S–M); AUD-37/38/39/40 bordas de sessão/push/alerta (S–M); AUD-41 cache single-flight+invalidação (M); AUD-43..50/44/46/47 configs mortas e defaults (S cada — ligar ou remover da API/UI, nunca portar mortas); AUD-51..65 lifecycle de telas (vira checklist de teste no Compose); AUD-66/67 Postgres real de integração + assinatura/cliente (M); AUD-70/71 harness E2E hermético e relógio fake (M); AUD-72 esqueci-senha real ou remover o botão (S–M) | Impacto real sob concorrência/edge, mas não impede MVP somente-leitura→controlado com fixture. Agrupar por tema (§3) para não virar 49 micro-tarefas soltas |
| **4 — P3 e hipóteses** | AUD-73..98 (performance/higiene); H02–H08 só se reproduzidas; SEN-28 (AUD-74) só com prova de abuso | Custo de oportunidade alto, risco baixo. Entram quando o arquivo é tocado (**ratchet sobe junto**, nunca desce) |

**O que NÃO fazer cedo demais:** otimizar hot paths (AUD-73/82/83), faxina de config morta sem decisão de produto (AUD-44/46/47/48), nem reescrever lifecycle de telas web que o Compose substituirá (AUD-51..65 são especificação de teste do nativo, não dívida de React).

---

## 5. O que NÃO é bug — controles positivos a preservar no nativo

Padrões já corretos (não regredir; no nativo viram invariante de desenho/teste):

| # | Controle positivo | Evidência | Como preservar no nativo |
|---|---|---|---|
| PC-01 | Claim atômico de comutação ATS no banco (`updateMany` condicional por `atsLastSwitchedAt`) nos caminhos diurno e noturno, com rollback | `ConfigurationRepository.ts:361-383`; `OrchestratorSyncUseCase.ts:1036-1046,1066-1073,1339-1355,1369-1376` (`auditoria-sentinel.md:64-70`) | Semântica ATS só no servidor (AUD-22); cliente nunca decide ciclo |
| PC-02 | Consumo atômico do contador TOTP no login 2FA | `src/pages/api/auth/login-2fa.ts:190-207` (`auditoria-sentinel.md:71-72`) | Manter atômico; **estender** o mesmo padrão à ativação (AUD-37) |
| PC-03 | Single-flight de sync por usuário no mesmo processo (get→set síncrono) | `OrchestratorSyncUseCase.ts:104-122`; `LiveTelemetryService.ts:88-126` (`auditoria-sentinel.md:73-76`; prova `automationConcurrencyAndLock.test.ts:133,189` em `auditoria-testes-unitarios.md:723-727`) | Mesma semântica no cliente (1 voo por comando) + servidor como autoridade |
| PC-04 | Rollup horário idempotente (`skipDuplicates` + `@@unique`) e guarda monotônica diária | `TelemetryRetentionService.ts:216-219,262-266`; `prisma/schema.prisma:239,267` (`auditoria-sentinel.md:77-81`) | Não enfraquecer constraint ao mexer em cron (AUD-26) |
| PC-05 | Sessão com `jti` único, fail-closed quando há `jti`, `tokenVersion` atômico por request | `prisma/schema.prisma:35`; `sessionHelper.ts:180-199,247-253` (`auditoria-sentinel.md:82-84`; `auditoria-testes-unitarios.md:734-737`) | Bearer/refresh do AUD-20 nasce **sobre** esta base, não a substitui |
| PC-06 | Timeouts (`AbortSignal.timeout`) nas chamadas externas | `EcoFlowHttpClient.ts:160,264,454,704`; `OpenMeteoSolarForecastService.ts:612,806`; `NotificationDispatcher.ts:287,339` (`auditoria-sentinel.md:85-87`) | Cliente nativo com timeouts próprios; nunca POST físico sem prazo |
| PC-07 | Cron em tempo constante (digest) e CSRF Origin/Host nos POSTs autenticados | `cronAuthHelper.ts:10-14,38-58`; `sessionHelper.ts:43-96` (`auditoria-sentinel.md:88-91`) | Isenção só para Bearer autenticado (AUD-20); resto do CSRF intacto p/ web |
| PC-08 | Domínio puro/stateless (sem estado mutável de instância nos singletons) | `auditoria-sentinel.md:92-94`; domínio 90,41% linhas (`auditoria-testes-unitarios.md:192`) | Portar regras como casos de teste de caracterização, não re-derivar no cliente |
| PC-09 | Registro usuário+config em transação única com `email @unique` | `register.ts:139-158`; `prisma/schema.prisma:14` (`auditoria-sentinel.md:95-97`) | Único `$transaction` atual é o modelo para AUD-02 |
| PC-10 | `LiveTelemetryController.destroy()` limpa SSE/polling/timers/listeners; backoff com teto+jitter; `cleanupSse()` antes de reconectar | `useLiveTelemetry.ts:154-163,196,319-338,397-409` (`auditoria-frontend-pixelcraft.md:26`) | Desenho do cliente SSE do Compose (Flow+cancelamento estruturado) |
| PC-11 | Guardas `isMounted`/`cancelled` onde existem (ATS widget, Automações, payback) | `AtsHealthWidget.tsx:51-75`; `automations.tsx:174,262-263`; `statistics.tsx:182-198` (`auditoria-frontend-pixelcraft.md:27`) | Viram lifecycle-aware por construção no Compose (efeitos canceláveis) |
| PC-12 | Toggle otimista de aparelhos com rollback em falha HTTP e exceção | `src/pages/index.tsx:143-171` (`auditoria-frontend-pixelcraft.md:28`) | Manter rollback otimista; nunca confirmação otimista sem estado desconhecido pós-timeout |
| PC-13 | `disabled` em voo nos botões críticos principais (storm, sync, salvar, modal, exportar) | `index.tsx:443,522,542`; `automations.tsx:454`; `settings.tsx:800`; `devices.tsx:1467,1476,1485`; `ReportExportModal.tsx:516` (`auditoria-frontend-pixelcraft.md:29`) | Single-flight por construção (botão+ViewModel); exceção AUD-01/H02 viram teste |
| PC-14 | `AuthContext`: throttle de revalidação 30s e preservação de sessão em erro transitório/offline | `AuthContext.tsx:37,134-141,168-173,193-201` (`auditoria-frontend-pixelcraft.md:30`) | Offline/5xx não desloga no nativo; só 401/`isAuthenticated:false` |
| PC-15 | Suíte unitária hermética (exceto F-01): 616/616 com DB dummy, 0 skip, ratchet no CI | `auditoria-testes-unitarios.md:42-59,719-722`; `vitest.config.mts:41-46` | Equivalente nativo: fakes de rede/banco por padrão, Postgres de teste só nomeado (AUD-66) |
| PC-16 | Specs E2E de segurança estritas (status exatos, TOTP completo, anti-replay, headers/CSRF) | `e2e/sec-etapa2/3/4.spec.ts`, `security-hardening.spec.ts` (`auditoria-e2e-guardian.md:46-49,87-110`) | Portar as asserções exatas; aposentar os falsos-verdes (AUD-19) |
| PC-17 | Proxy de smoke com perímetro fechado (loopback, allowlist estática, cenários success/failure/rate-limit) | `e2e/fixtures/android-proxy.mjs:4,8-11,15-32,277` (`auditoria-e2e-guardian.md:71-81`) | Reusar como fixture do nativo — adicionando asserção de contagem de POSTs (hoje manual) |

---

## 6. Apêndice — mapa completo de IDs originais → IDs consolidados

Notação: `SEN-xx → AUD-yy` (identidade principal). IDs que só apoiam um grupo alheio aparecem como `apoio em AUD-yy`. `—` = sem grupo consolidado (limitação de auditoria ou hipótese sem severidade), com o motivo indicado.

### 6.1 Sentinel (`auditoria-sentinel.md`, 44 IDs)

| Original | → Consolidado | Original | → Consolidado |
|---|---|---|---|
| SEN-01 settings RMW | AUD-02 | SEN-23 cooldown alerta | AUD-40 |
| SEN-02 ciclo ATS fantasma | AUD-03 | SEN-24 cache stampede | AUD-41 |
| SEN-03 poda global | AUD-04 | SEN-25 revogar outras × login | AUD-42 |
| SEN-04 clamp 0→100W | AUD-05 | SEN-26 premissa 1 instância | AUD-25 |
| SEN-05 storm check-then-act | AUD-06 | SEN-27 hot path auth | AUD-73 |
| SEN-06 sem idempotência | AUD-24 | SEN-28 `jti`×`userId` (hipótese) | AUD-74 |
| SEN-07 cooldown em memória | AUD-25 | SEN-29 revogação não-atômica | AUD-75 |
| SEN-08 cron sem trava | AUD-26 | SEN-30 drenagem/backoff MQTT | AUD-76 |
| SEN-09 rollup sobreposto | AUD-26 | SEN-31 persistência sem transação | AUD-77 |
| SEN-10 relatório duplicado/fantasma | AUD-26 | SEN-32 throttle/log storm | AUD-78 |
| SEN-11 rate-limit em memória | AUD-25 | SEN-33 temp. máx. RMW | AUD-79 |
| SEN-12 SSE sem revalidar sessão | AUD-28 | SEN-34 Open-Meteo silencioso | AUD-80 |
| SEN-13 teardown SSE | AUD-30 | SEN-35 parse JSON fora do `try` | AUD-81 |
| SEN-14 MQTT órfão | AUD-31 | SEN-36 queries sem teto/spread | AUD-82 |
| SEN-15 subscribe fantasma | AUD-32 | SEN-37 `Intl.DateTimeFormat` quente | AUD-83 |
| SEN-16 snapshot parcial/stale | AUD-33 | SEN-38 dedup sem `userId` | AUD-84 |
| SEN-17 rollback claim inexato | AUD-34 | SEN-39 WebPush fallback/VAPID | AUD-85 |
| SEN-18 token sem `jti` | AUD-35 | SEN-40 refresh extras SSE | AUD-86 |
| SEN-19 logout/revogação | AUD-36 | SEN-41 tracker handshake global | AUD-87 |
| SEN-20 replay TOTP ativação | AUD-37 | SEN-42 batch N+1 | AUD-88 |
| SEN-21 migração lazy segredos | AUD-38 | SEN-43 auth check-then-act | AUD-89 |
| SEN-22 subscribe push anônimo | AUD-39 | SEN-44 GETs com efeito/auto-seed | AUD-90 |

### 6.2 PixelCraft (`auditoria-frontend-pixelcraft.md`, C01..C28 + H01..H08)

| Original | → Consolidado | Original | → Consolidado |
|---|---|---|---|
| C01 double-submit AC (P0) | AUD-01 | C15 `initialData` dessincroniza | AUD-55 |
| C02 segunda conexão SSE | AUD-09 | C16 banner tempestade não volta | AUD-56 |
| C03 polling sem guarda de voo | AUD-10 | C17 WakeLock kiosk | AUD-57 |
| C04 fetch sem epoch/abort | AUD-11 | C18 `closeModal` 180ms | AUD-58 |
| C05 corrida de sessão | AUD-12 | C19 flag única de toggle | AUD-59 |
| C06 snapshot SSE velho vence | AUD-13 | C20 scroll-lock do modal | AUD-60 |
| C07 dois POSTs em Automações | AUD-14 | C21 opções stale no hook | AUD-61 |
| C08 multi-tela sobrescreve | AUD-02 | C22 simulação reseta/diverge | AUD-62 |
| C09 carga sobrescreve edição | AUD-15 | C23 ciclos incrementados local | AUD-63 |
| C10 saúde fabricada | AUD-16 | C24 restaurar padrões sem aviso | AUD-64 |
| C11 guarda ATS furada | AUD-51 | C25 setup 2FA sem trava | AUD-65 |
| C12 polling pós-`destroy()` | AUD-52 | C26 higiene listeners/timers | AUD-91 |
| C13 setState no `stop()` | AUD-53 | C27 listeners globais ×N | AUD-91 |
| C14 widgets sem guarda | AUD-54 | C28 "recalcular" desonesto | AUD-92 |
| H01 idempotência servidor? | apoio em AUD-01/AUD-24 | H05 Tooltip props ignoradas | — (hipótese, sem AUD) |
| H02 Enter × `disabled` | apoio em AUD-01/PC-13 | H06 navegações concorrentes | — (hipótese, sem AUD) |
| H03 cache HTTP padrão | apoio em AUD-71 | H07 ponto hovered stale | apoio em AUD-71 |
| H04 StrictMode × cleanups | apoio em AUD-52..54/AUD-57 | H08 espelho `userRef` | apoio em AUD-12 (desenho) |

### 6.3 ApexDev (`inventario-funcional-e-stacks.md` §9, 30 IDs)

| Original | → Consolidado | Original | → Consolidado |
|---|---|---|---|
| CR-01 scheduler não versionado | AUD-27 | ME-01 defaults térmicos | AUD-45 |
| CR-02 cookie-only + CSRF Origin | AUD-20 | ME-02 payback não usado | AUD-46 |
| CR-03 push nativo inexistente | AUD-21 | ME-03 toggles relatório mortos | AUD-47 |
| CR-04 ATS indireta no servidor | AUD-22 | ME-04 duplicidades de tarifa | AUD-48 |
| CR-05 clamp 0→100W | AUD-05 | ME-05 dashboard fail-open | AUD-49 |
| CR-06 economia 3 definições | AUD-07 | ME-06 `/health` sem auth | AUD-96 |
| AL-01 push subscribe anônimo | AUD-39 | ME-07 accessKey em claro | AUD-50 |
| AL-02 sessão sem `jti` | AUD-35 | ME-08 logout não revoga `Session` | AUD-36 |
| AL-03 passkey stub 501 | AUD-23 | BA-01 esqueci-senha/passkey toast | AUD-72 + AUD-23 |
| AL-04 `/auth/me` 200 sem método | AUD-43 | BA-02 alias `push/send-test` | AUD-97 |
| AL-05 revogação `unsupported` 200 | AUD-36 | BA-03 binários não auditados | — (limitação de auditoria) |
| AL-06 rota de descoberta inexistente | AUD-08 | BA-04 18 suítes sem leitura integral | — (limitação de auditoria) |
| AL-07 sem refresh token | AUD-20 | BA-05 caudas de parsers amostradas | — (limitação de auditoria) |
| AL-08 SSE sem resume/headers | AUD-29 | BA-06 erro aritmético em evidência | — (correção de evidência, sem AUD) |
| AL-09 estado em memória 1 instância | AUD-25 | | |
| AL-10 histerese sem efeito | AUD-44 | | |

### 6.4 UnitTestEngine (`auditoria-testes-unitarios.md`, F-01..F-20)

| Original | → Consolidado | Original | → Consolidado |
|---|---|---|---|
| F-01 HTTPS real Telegram | AUD-17 | F-11 assinatura/cliente baixa | AUD-67 |
| F-02 storm não-atômico (teste) | AUD-06 | F-12 `EcoFlowTestUseCase` 0% | AUD-18 |
| F-03 settings RMW (teste) | AUD-02 | F-13 telas/componentes 0% | AUD-68 |
| F-04 APIs sem teste direto | AUD-18 | F-14 baseline/ratchet fina | AUD-69 |
| F-05 sem Postgres real | AUD-66 | F-15 bordas de teardown SSE | AUD-93 |
| F-06 isolamento procedimental | AUD-66 | F-16 rollback restaura timestamp | AUD-34 |
| F-07 overlap de cron sem cobertura | AUD-26 | F-17 corridas benignas de sessão | AUD-94 |
| F-08 cache statistics sem invalidação | AUD-41 | F-18 relógios/sleep/scrypt reais | AUD-95 |
| F-09 ordem de polling desprotegida | AUD-11 | F-19 E2E não executado | AUD-98 (+AUD-70) |
| F-10 fail-open sem `jti` sem teste | AUD-35 | F-20 temp. máx. RMW | AUD-79 |

### 6.5 E2EGuardian (`auditoria-e2e-guardian.md`, lacunas C1..C11 + harness)

| Original | → Consolidado | Original | → Consolidado |
|---|---|---|---|
| E2E-C1 duas sessões no mesmo device | AUD-02 | E2E-C7 cron durante edição | AUD-26 (apoio AUD-15) |
| E2E-C2 SSE cai e volta | AUD-29 (apoio AUD-09) | E2E-C8 offline real | AUD-71 (apoio AUD-16) |
| E2E-C3 polling sobreposto | AUD-10 (apoio AUD-11) | E2E-C9 401 no meio do uso | AUD-36 |
| E2E-C4 clique duplo em controle | AUD-01 | E2E-C10 multi-stream mesma conta | AUD-09 (apoio AUD-71) |
| E2E-C5 morte no meio do POST | AUD-24 (apoio AUD-01) | E2E-C11 download em navegação | AUD-71 |
| E2E-C6 relógio/TOTP/tarifa | AUD-71 | falsos-verdes (§1.4) | AUD-19 |
| harness não-hermético (§1.1/§3.3) | AUD-70 | suíte não executada (§3) | AUD-98 |
| `/devices` fora de specs/proxy (§2.5/§1.5) | AUD-68 | controle físico zero E2E (resumo) | AUD-18 |

**Limites desta consolidação.** (i) Não reli linha a linha os corpos já auditados — cada AUD herda a evidência da fonte citada; divergência entre fontes foi resolvida pela evidência mais direta (execução > código > inferência), nunca por média de severidades. (ii) IDs SEC-* do relatório de segurança anterior não foram remapeados aqui (fora do escopo pedido); onde um SEC descreve o mesmo mecanismo (ex.: bypass 2FA, passkey sem attestation), o grupo AUD correspondente é o ponto de reteste. (iii) Severidades ApexDev medem impacto de paridade: convertê-las para P0–P3 sem essa ressalva inflaria bugs web que não existem — por isso os gaps AUD-20/21/22/23/27/29 estão marcados `(gap)` na tabela-mestra.