# Certificação do Marco M5 (Settings BYOK mascarado + Dispositivos) — Certifier

**Data:** 2026-12-09 · **Branch:** `feat/android-native` (confirmada em shell escalado; fatias M5 na working tree) · **Natureza:** somente leitura; nenhum código alterado ou commit feito. Nenhuma credencial de produção ou `.env` real usado; segredos dos smokes são fictícios e as evidências foram varridas (Bearer/token: 0 hits nos smokes).

**Fontes lidas:** `plano-app-nativo.md` §5.5/§5.6; `certificacao-m4-certifier.md` §3 (porteiras); `impl-ct-testnotification-discover.md` (F7A); `impl-m5-backend.md` (F7C) + `review-m5backend-sentinel.md` (F7F); `impl-fixture-m5-log.md` + `review-fixturem5-sentinel.md` (F7D/F7E); `impl-m5-telas-pixelcraft.md` (F7G + Apêndices F7J/F7L/F7O), `review-m5telas-sentinel.md` (F7H), `review-m5fixes-sentinel.md` (F7K), `review-m5fixes2-sentinel.md` (F7M), `review-m5duplicada-sentinel.md` (F7P); `smoke-m5-result.md` (F7I), `resmoke-m5-result.md` (F7N), `resmoke2-m5-result.md` (F7Q); `runbook-smoke-descartavel.md` (F7B). Verificações próprias (somente leitura): migration SEN-44 e `@@unique` presentes (`schema.prisma:247`); web em `settings.tsx:345` (rota nova) e `:356` (`json.data.devices` — o resíduo W-1); zero `api/sync`/`Sincronizar` no app; zero `jacoco` no `android-ci.yml`.

**Números conferidos nas fontes:** backend **732 passed + 12 skipped**, 0 falhas, `tsc` 0 (focados F7C 50/50 reexecutados pelo Sentinel F7F); gated SEN-44 **1/1 ×2 pelo ApexDev + 1/1 ×2 em container próprio do Sentinel**; JVM Android **109/109** (85 pré-M5 +17 F7G +3 F7J +2 F7L +2 F7O; reexecuções frescas nas reviews F7H/F7K/F7M/F7P), lint 0 errors; smokes Guardian F7I (5 PASS + S6 ressalva + S7 FAIL toggle), F7N (toggle PASS, health PASS c/ ressalva, duplicada FAIL-visibilidade), F7Q (duplicada PASS t0/t+2s, BYOK PASS, regressão PASS).

## VEREDITO: CERTIFICADO COM RESSALVAS

**Escopo certificado:** Settings BYOK mascarado/versionado ponta a ponta (wizard sem configuração, três seções com saves separados, segredo vazio omitido/nunca exibido, 409/400 tipados sem sobrescrita silenciosa), discover sem auto-seleção com confirmação nomeada de troca de serial, test-notification julgada pelo corpo em 200, Dispositivos/health honestos (nulo = `—`, 404 nomeado, sem Loading eterno), Cargas com batch toggle **provado no fio em runtime**, duplicada 409 **visível** em t0/t+2s e some no sucesso, simulador só com totais do servidor; backend com os três fixes provados (discover 400 tipado A1, SEN-44 seed idempotente sob corrida com `@@unique` novo, SEN-14/15 MQTT no save); fixture do repo com passthrough M5 e modos sintéticos intactos; runbook permanente **F7B escrito** (fecha R-M4-6 como documento — ver R-M5-6 p/ BT-1).

**Fora do escopo certificado:** paridade **web** do discover (W-1: a URL foi corrigida, a leitura do corpo segue quebrada — pré-existente, sem regressão); fidelidade de escrita do grupo `advanced` de Automations (**irmão AdvancedDto confirmado**, superfície M3 pré-existente — leitura retroativa na §2); deploy da migration SEN-44 sobre banco populado (exige dedupe prévio — D-1, bloqueia deploy, não o commit); regressão contínua no GitHub, G3/R4 e G5/R5 inalterados; Sincronizar manual e readback AC em LIVE herdados.

### Matriz critério → evidência (DoD M5 §5.5 + porteiras da certificação M4 §3)

| # | Critério | Situação | Evidência principal |
|---|---|---|---|
| 1 | Wizard não-configurado; segredo vazio mantém; versionado com 409/400 nomeados | **Atendido** | JVM CTs 1–4/8–10 (cria sem versão; secret omitido/substitui; 409 com versão do servidor e edição intacta; `version_required` = exatamente 1 chamada sem retry). Runtime F7I: S1 cancelar 0 POST; S3a confirmação nomeada + duplo toque = 1 POST + máscara (`hasEcoflowAccessSecret=true`); S3b secret vazio preservado; S4 409 real com reload zero-overwrite |
| 2 | Discover sem auto-seleção; serial trocado exige confirmação nomeada; inválido tipado | **Atendido** | JVM CT5 (escolher = 0 POST; divergente abre confirmação, cancelar = 0, confirmar = 1 POST) + CT6 (`invalid_endpoint_region` visível). Runtime S2: sem creds e com fictícias = erros tipados, **0 POST settings** |
| 3 | Test-notification julgada pelo corpo, canal falho nomeado em 200 | **Atendido (runtime parcial)** | CT F7A 14 itens (sempre-200, status por canal, `errorDetails` verbatim) + JVM CT7. Runtime app só exercitou o pré-check 400 (`smoke-m5:41` declara que o `200 success:false` via app **não** foi exercitado) → R-M5-7 |
| 4 | Health: nulos `—`, 404 nomeado, sem loading eterno | **Atendido** | JVM CT11 + gate determinístico F7J (404 pré-config ⇒ `NotConfigured`, reentrada recarrega). Runtime: F7I achou o Loading preso; F7N provou saída sozinha + reload ao reentrar (1×404 + 1×200 contados) — pernada pré-config sem superfície observável (wizard em tela cheia), declarada no smoke |
| 5 | Cargas: batch 1 POST, 409 duplicada visível e some no sucesso, excluir confirmado, simulador do servidor | **Atendido ao fim da cadeia** | F7I: duplicada backend 409 ✓, excluir cancelar 0/confirmar 1 ✓, toggle FAIL (vira R-M5-0 abaixo). F7N: toggle **PASS no fio** (2 POSTs 200, `400 ×0`, totais conferidos). F7Q: duplicada **visível t0 (inline) e t+2s (inline+snackbar)**, formulário retido, renomear→201, sucesso **zera** o erro. Simulador: totais/formatados sempre do GET (JVM + runtime 100 W/16h23m) |
| 6 | Segredo nunca em log/print/repo | **Atendido** | Formulários nascem vazios e limpam pós-save; grep `Log.*` zerado (F7H); dumps dos 3 smokes varridos com 0 hits de Bearer/token; credenciais dos smokes fictícias |
| 7 | Porteiras M4 §3: P0-4 verde (já M3) reutilizado; CTs `test-notification`/`discover` **antes** das telas; runbook F6B | **Atendido** | F7A caracterizou os dois contratos (14 + 8+10) antes do backend/telas; telas consomem `expectedUpdatedAt` sempre (Bearer com linha) com 409/`version_required` como estados nomeados; `runbook-smoke-descartavel.md` §§1–4 escrito e **aplicado** nos smokes F7N/F7Q (pre-flight, `migrate diff`→`psql`, chave aleatória, teardown) |
| 8 | Backend: A1 discover 400 tipado; SEN-44 seed sob corrida; SEN-14/15 MQTT no save | **Atendido** | A1: CT vermelho→verde (400 + código + host não ecoado + 0 construções de cliente). SEN-44: vermelho em PG real (500 sob corrida) → verde ×2 containers (schema novo, 6 linhas, nomes únicos) + unidade 4/4 (upsert c/ fallback P2002, `skipDuplicates`, 409). SEN-14/15: CTs lifecycle vermelhos antes (subscribe-falho sem `end`; connect após stop) → 3/3 verdes com regressões MQTT verdes (prova é de CT com fake; runtime via save não foi fumado — mesma evidência dos fixes) |
| 9 | Fixture M5 no repo, sintéticos intactos | **Atendido** | Reads (`battery/health`, `appliances`, `devices/discover`, `test-notification`) + writes exatos (`POST settings/automations`, `POST/DELETE appliances[/:id]`) antes da gate sintética; probes diretos contra o proxy do repo (health 404 nomeado, seed 200, discover 400, notification 200-corpo, negativos 404, modos intactos — log F7D, review F7E reprova por conta em container próprio). GET settings segue sintético (assimetria declarada, inalterada) |
| 10 | Fix web A3 (1 linha) | **Atendido como correção de URL; paridade web NÃO declarada** | `settings.tsx:345` → `/api/devices/discover`; zero chamadores restantes da rota velha (F7H conferiu). Corpo segue lido errado (`:356 json.data.devices`) ⇒ discover web cai sempre no erro — pré-existente (antes era 404), sem regressão. → **R-M5-2 (W-1)** |
| 11 | Irmão `AdvancedDto` (achado F7M §3) | **Confirmado real — fora do escopo M5, com leitura retroativa** | 21 defaults não-nulos espelho do servidor; valor deliberadamente igual ao default do DTO é omitido do fio (`encodeDefaults=false`) e o servidor mantém o antigo = **escrita advanced silenciosamente perdida** na superfície de Automations (M3). Mecanismo confirmado por leitura (F7M) + padrão idêntico ao B-1 provado por sonda. → **R-M5-1** |

### O que cada estágio da cadeia provou (e o que só runtime provou)

| Estágio | O que provou | O que **não** provou |
|---|---|---|
| F7I smoke (runtime) | Contrato app↔backend quebrado no fio (toggle 400 determinístico 2×), health presa em Loading, contagens literais de wizard/discover/conflito/logout; causa raiz localizada com curl de controle (forma individual 200) | Nada sobre o motivo da omissão (DTO tinha o campo) |
| F7J fixes (PixelCraft) | Health com gate determinístico; DTO com literal no objeto; discover single-flight | **Falsa confiança típica de fake**: CT asseverava o DTO pré-conversor — a suíte verde não validava o fio |
| F7K review (sonda do Sentinel) | A omissão real: `encodeDefaults=false` remove `action` do JSON (sonda executada e removida); B-2 guarda vazada no `return` precoce. Poupou um re-smoke condenado | — |
| F7L fixes (estrutural) | Sem default ⇒ omissão impossível (sonda repetida vira CT de fio permanente); CAS pós-leitura sem vazamento | Visibilidade do erro na tela (fora do escopo da fatia) |
| F7N re-smoke (runtime) | **Fio provado em runtime** (toggle 200×2, `400 ×0` — a assinatura da queda sumiu); health recarrega ao reentrar; BYOK stale observado | Duplicada: VM publicava o erro, mas ele morria fora da viewport — **só dumps t0/t+2s pegam defeito de superfície** |
| F7O/F7P fixes+review | Canal único (snackbar + inline, card do topo removido), `applyData` limpa só com dado fresco, `pollNow` na reentrada sem loop; CT honesto sem hang (17s) | A prova de tela continuava ausente |
| F7Q micro re-smoke | **Texto visível em t0 e t+2s**, formulário retido, sucesso zera o resíduo, card BYOK some com +1 poll contado, toggle/login/logout regressão limpa | — (cadeia encerrada) |

Lição registrada para os marcos seguintes: CT de JVM que inspeciona objeto pré-conversor **não** prova contrato de fio; e CT que assevera estado no VM **não** prova visibilidade na superfície. Os dois defeitos desta cadeia nasceram exatamente nesses dois buracos — e foram fechados com CT de fio (toggle) e dumps em t0/t+2s (duplicada), respectivamente.

### Gates (§5.8, recorte M5)

| Gate | Situação | Evidência |
|---|---|---|
| G1/G2 | **Atendido** | `tsc` 0, lint 0 errors (web e Android), suíte web 732+12, JVM 109; `assembleDevDebug` + install nos 3 smokes |
| G3/R4 e G5/R5 | **Inalterados** | Nenhum dispatch de release, nenhum instrumentado/API 36/físico na fatia (conf.: sem job novo) — bloqueiam só (d)/(e) |
| G4 | **Parcial** | Web: 732 verdes (focados 50/50 reexecutados; % não re-medido na fatia). Nativo: 109 JVM verdes **sem** JaCoCo novo — a medida segue a do M3 (38,23%) e o `android-ci.yml` continua sem a tarefa (0 hits, conferido) → R-M5-6 |
| G6 | **Atendido no recorte** | Cadeia F7I→F7N→F7Q com contagens literais encerra S1–S8 + R6/R7/R1/R2; Playwright web não reexecutado (mudança web = 1 linha de URL, sem superfície nova) |
| G7 | **Atendido** | Segredos fictícios nos smokes, chave aleatória só no processo, varredura 0 hits nas evidências; nenhum segredo em log/código novo |
| G8 | **Atendido** | Backend aditivo (allowlist→400 tipado é endurecimento com CT; `@@unique` novo não muda o contrato de respostas além do 409 nomeado); web intacta exceto a URL A3; suíte completa verde |
| G9 | **Atendido no recorte** | Corrida real de seed em PG (gated ×4 execuções entre ApexDev/Sentinel) + corrida de settings 409 em runtime (F7I S4); SEN-14 (geração de stream) provado em CT lifecycle |

---

## 1. Ressalvas R-M5-* (dono e condição de saída)

| ID | Pendência | Dono → condição de saída / bloqueia |
|---|---|---|
| R-M5-1 | **Irmão `AdvancedDto` (Automations/M3)**: 21 defaults não-nulos omitidos do fio quando o valor enviado iguala o default do DTO e o servidor guarda outro — escrita `advanced` perdida em silêncio (reload mostra o valor antigo). **Leitura retroativa sobre o (d) do M3:** a certificação do M3 permanece válida no escopo que provou (grupo+master, versionamento, 409, load-failure), mas qualquer **redeclaração de paridade (d) cobrindo a fidelidade de escrita do grupo advanced deve carregar esta ressalva** até a correção; não é regressão do M5 | PixelCraft (fatia Automations) → `@EncodeDefault(ALWAYS)` seletivo nos 21 campos **ou** DTO de escrita sem defaults espelhados (preservando o decode do GET) + **CT em nível de fio** análogo ao do toggle; prazo do Sentinel: **antes do próximo toque na tela de Automações ou do próximo claim de fidelidade advanced** (o que vier primeiro) |
| R-M5-2 | **W-1 web**: `settings.tsx:356` lê `json.data.devices`; o handler responde `devices`/`count` na raiz ⇒ discover web sempre cai no erro (pré-existente; o A3 não regride). **Paridade web do discover NÃO é declarada** por esta certificação (a página web ainda auto-seleciona o primeiro dispositivo — comportamento legado que o nativo corretamente não replica) | ApexDev/web → corrigir a leitura (`json.devices` + tratar `error`) na **próxima fatia web nomeada**; bloqueia só a declaração de paridade web |
| R-M5-3 | **D-1 (deploy)**: criar o `@@unique([userConfigurationId, name])` sobre banco populado **falha** se já existirem duplicadas pré-SEN-44. Toda a prova foi em banco vazio/descartável — o caso populado não está evidenciado em nenhum log | ApexDev/PipelineForge → **passo obrigatório de deploy**: dedupe por `(userConfigurationId, name)` mantendo a linha canônica (a mais antiga/ativa) **antes** de `migrate deploy` da migration `20261209120000`, com contagem de duplicadas conferida e registrada; bloqueia **deploy**, não o commit do M5 |
| R-M5-4 | Herdadas de tela/dashboard: **Sincronizar manual segue fora** (0 hits no app por conferência própria — segue sem o botão de §5.2); **readback AC em LIVE segue** dependendo de snapshot novo/reentrada (`pollNow` de reentrada existe p/ o card BYOK desde o F7O, mas a confirmação do teste AC continua sem poll pós-comando próprio); R-1/R-2 do F7P (`load()` concorrente limpa erro recém-publicado; snackbar não repete p/ mesmo texto consecutivo) | PixelCraft → hardening nomeado junto do **M6** (mesma superfície do Dashboard); até lá as ressalvas R-M2-2/R-M2-5 seguem abertas por nome |
| R-M5-5 | **R-M4-1 export intermitente segue aberto** (não tocado no M5; `@Streaming` falhando com backend 200 nos smokes M4) + backlog M4T-4/5/6 e D-P3a/b | ApexDev+PixelCraft → causa raiz + re-smoke de export; **bloqueia a paridade (d) do export**, não o M5 |
| R-M5-6 | Enforcement/baselines: workflows **nunca rodados no GitHub** (sem push — os jobs `test`/`e2e`/`real-pg`/`verify`/`release` commitados nunca executaram remotamente); golden M4 fora do escopo do job `real-pg`; JaCoCo **fora** do `verify` (0 hits, conferido) — R-M3-4/R-M3-1 seguem; BT-1 do runbook (kill por árvore de PID no teardown, plano PipelineForge) segue registrado | PipelineForge/GitOps → na 1ª janela de push/PR: execução verde dos jobs + golden no escopo gated + `jacocoDevDebugUnitTestReport` no `verify` com ratchet nos baselines do M3; bloqueia alegar regressão contínua |
| R-M5-7 | Evidência runtime fina: `test-notification` em `200 success:false` provado só em CT (runtime F7I exercitou só o pré-check 400); ramo Empty de health/estatísticas provado em JVM, com N/A documentado em runtime (seed populado) | E2EGuardian → cobrir no smoke do **M6** (conta com canal fictício inválido p/ o 200-falho; conta sem telemetria p/ o vazio) |

Herdadas encerradas nesta certificação: **R-M4-6** (runbook permanente escrito e aplicado), porteiras da §3 do M4 (CTs F7A antes das telas; fixture promovido; P0-4 reutilizado), e as pernadas pré-config da health como comportamento (F7N).

## 2. Commits locais do M5 ao GitOps: quais fatias

**Liberados (locais, sem push/PR/release), por fatia:**

1. **Backend** — 4 arquivos de produção (discover, appliances, `EcoFlowMqttStreamService`) + `prisma/schema.prisma` e migration `20261209120000_sen44_appliance_profile_unique_name` + testes F7A/F7C (incl. gated `appliancesSeedRace.it`) com o fake de `IntelligenceSuiteEtapa4` alinhado.
2. **Web A3** — 1 linha em `src/pages/settings.tsx` (URL do discover). Commit próprio ou junto do backend: escolha do GitOps, registrada — o resíduo W-1 **não** entra neste commit.
3. **Android telas+fixes** — DTOs/APIs/VMs/telas de Settings+Appliances, `AppError`, `NetworkModule`, `NavHost`, Dashboard (botão/banner/`onScreenEntered`), `PtBrFormatters`, fakes e testes (JVM 109) dos ciclos F7G/F7J/F7L/F7O.
4. **Fixture** — passthrough M5 no `e2e/fixtures/android-proxy.mjs`.
5. **Docs/evidências** — logs F7A/F7C/F7D, reviews F7E/F7F/F7H/F7K/F7M/F7P, smokes F7I/F7N/F7Q (relatórios + `counts.txt`/`backend-relevant-lines.txt`/prints nomeados), `runbook-smoke-descartavel.md` e esta certificação.

Fora do commit (excluir explicitamente): PNGs brutos de smoke além dos prints nomeados nos relatórios, `android/.kotlin/`, artefatos `build/`/`coverage/`, staging do PixelCraft, qualquer material com token. Condições: recompor por path (conferência: fatias acima na árvore, branch `feat/android-native`); a migration entra **só** com o passo D-1 registrado no corpo da mensagem/runbook de deploy (R-M5-3) — o commit não autoriza deploy.

## 3. Condições de entrada do M6 (Perfil/sessões/segurança + biometria)

**Liberado para abrir** a fatia de backend do M6, com as porteiras de §5.6 tornadas explícitas:

- **V9 / AL-05 (obrigatório da fatia backend M6, ApexDev):** primeiro caracterizar o comportamento atual `unsupported` → `200` sem revogar com CT web; só depois trocar para **501 explícito na fronteira** (sem quebrar o refresh tokenizado — regressão zero nos CTs de sessão). A tela de sessões só pode afirmar “revogar” sobre o contrato novo.
- **Sessões legíveis (PixelCraft, telas M6):** estados 400 vs 404 distinguíveis na UI (sessão-alvo inexistente × requisição inválida), e revogação **deste** dispositivo sempre por `logout-device` (família atual) — nunca pelo logout global. Herança verde a não regredir: `tokenVersion`/epoch do D1, SEN-12 (revogar derruba SSE em ≤1 heartbeat, M2), semântica MJ-1/M4 de isolamento por família.
- **Biometria (A11, porteira de saída):** casos instrumentados obrigatórios — enrol, cancelar, fallback PIN/senha (API 26–27 sem biometria forte), `BiometricPrompt` API 28+, lockout, morte de processo entre prompt e uso. Sem esses casos, a biometria **sai do marco** por escrito (decisão registrada), em vez de ser entregue sem prova.
- **Não bloqueiam a abertura do M6:** R-M5-1 (AdvancedDto — bloqueia o próximo toque em Automações e qualquer redeclaração (d) do advanced), R-M5-2/W-1 (só paridade web), R-M5-3/D-1 (só deploy), R-M5-5 (só (d) do export), R-M5-6/R4/R5 (só (d)/(e)).

## 4. Assinatura

| Campo | Valor |
|---|---|
| Marco certificado | M5 ponta a ponta (settings BYOK + dispositivos/cargas + fixes backend/14/15/44 + fixture + runbook), exclusões da §“Veredito” |
| Evidência-chave | Web 732+12, `tsc` 0, focados 50/50; gated SEN-44 verde ×4 execuções (2 executores); JVM 109/109, lint 0 errors; smokes F7I→F7N→F7Q encerrando toggle/duplicada/health/BYOK em runtime |
| Parecer Certifier | **CERTIFICADO COM RESSALVAS** (R-M5-1..R-M5-7 e herdadas reclassificadas) |
| Commits GitOps | **Liberados** nas 5 fatias da §2 (locais, sem push/PR/release; A3 próprio ou junto, registrado) |
| M6 | **Liberado para abrir** nas condições da §3 (V9 caracterizado antes do fix; biometria com casos A11 ou fora do marco) |
| Assinatura/data | _Certifier — Analista de QA · 2026-12-09_ |