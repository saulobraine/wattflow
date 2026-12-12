# Certificação do Marco M2 (controles AC/storm + backend SEN + ESLint/CI) — Certifier

**Data:** 2026-12-09 · **Branch:** `feat/android-native` (confirmada em shell escalado; workflows `ci.yml` modificado e `android-ci.yml` ainda não rastreados) · **Natureza:** somente leitura de código e evidência; nenhum código alterado, nenhum commit feito. Nenhuma nota de credenciais de produção lida; nenhum `.env` real ou serviço real usado.

**Fontes lidas:** `plano-app-nativo.md` §5.2 (emendado) e §5.8; `plano-qa-certifier.md` (DoD (d), gates G1–G9) e `certificacao-m1-certifier.md` (R3/R6); `impl-m2-backend.md` + `review-m2backend-sentinel.md`; `impl-m2-telas-pixelcraft.md` + `impl-m2-fixes-pixelcraft.md` + `review-m2telas-sentinel.md` + `review-m2fixes-sentinel.md`; `smoke-m2-result.md` + `resmoke-m2-storm-result.md`; `etapa0-evidencia-web.md`, `impl-ci-android-log.md`, `impl-eslint-playwright-ci-log.md`, `review-eslint-sentinel.md`. Verificações pontuais próprias: revalidação SEN-12 presente no handler (`stream.ts:130,149`); nenhum `api/sync`/“Sincronizar” no app; `git ls-files` confirma workflows fora do índice.

## VEREDITO: CERTIFICADO COM RESSALVAS

**Escopo certificado:** controles físicos **somente em fixture** — storm (sheet N2/1 toque) e teste AC (palavra tipada N3) com trava de voo, chave de idempotência por intenção e readback honesto no cliente; backend SEN-02/04/05/06 + SEN-12 implementados com prova determinística (suíte **661/661**, 21 testes M2 novos no modo vermelho→verde; JVM Android **50/50** com os 8 de controle); smoke Guardian contado por log (7 PASS + re-smoke R1/R2/R3 PASS com chaves distintas e readback storm em LIVE sem reopen); Etapa-0 web com build/coverage/Playwright-smoke evidenciados e lint ESLint real (0 errors, gate provado com probe). Reviews Sentinel de backend, telas, fixes e ESLint: **zero bloqueios restantes** nas três fatias.

**Fora do escopo certificado:** botão Sincronizar manual (item de §5.2 não entregue), prova dos handlers/claim/idempotência contra **Postgres real descartável** (toda a prova de servidor é Vitest com fakes; o smoke intercepta os endpoints no proxy e nunca toca os handlers reais), release assinado G3/R4, suíte instrumentada/API 36/device físico G5/R5, cobertura % nativa medida (G4-piso), e execução dos jobs de CI no GitHub (workflows ainda não commitados).

### Resumo item a item (§5.2 emendado)

| Aceite §5.2 | Situação | Evidência principal |
|---|---|---|
| Storm N14: 1 POST/alternância, ligar via sheet, desligar 1 toque | **Atendido** | JVM `storm_sheet_cancela_zero_post_e_desligar_e_um_toque`; smoke C5 com duplo toque = 1 POST `active=true` e OFF = 1 POST chave distinta; re-smoke R1/R2 com chaves `bbf13abb…`/`90de60db…` e confirmado sem reopen via `pollNow()` (B2) |
| Sincronizar manual idempotente (duplo toque = 1 voo) + banner por `triggeredAt` (C16) | **Não atendido / sem evidência** | Desvio declarado em `impl-m2-telas-pixelcraft.md:78` (“nenhum botão morto no lugar”); conferência própria: zero ocorrências de `api/sync`/`Sincronizar` no app. Banner por `triggeredAt` sem cenário de smoke dedicado (o espelho vem do poll). → **R-M2-2** |
| Teste AC N10–N13 (certa=1, cancelar=0, inválida=0→corrige=1, taps=1) | **Atendido** | JVM (palavra validada também no VM, sem bypass por Enter) + smoke C1–C4 por contagem literal: ON=1 (seg. A), cancelar=0, inválida=0 e corrigida com duplo toque = 1 `ControlReq` |
| N15 failure 200 `success:false` ⇒ estado igual, erro sem travar | **Atendido** | JVM `BusinessError` com mensagem do servidor e trava liberada; smoke C6-failure: feedback honesto, UI destravada, 1 POST, delta zero sem toque |
| N16 429 sem rajada | **Atendido** | JVM com relógio falso (retry dentro da janela = 0 POST; após 31s, mesma chave) + smoke C6-rate-limit idêntico com `Retry-After: 30` exibido |
| N17 kill no meio reconcilia, nunca reenvia | **Parcial** | Mecanismo provado em VM (timeout ambíguo → retry manual com a mesma chave, 1 efeito no fake). Morte de processo com chave pendente **não** sobrevive (sem outbox — N4): nova confirmação reexecuta com chave nova; custo aceito no M2 (AC redundante = no-op; storm = claim único no servidor). → **R-M2-3** |
| N18 duas sessões convergem | **Parcial** | Lógica provada em CT com fake Prisma (corrida storm com `updateMany` adiado ⇒ 1 física/1 ciclo, `controlEndpointsM2.test.ts:288` via review backend). Runtime com 2 clientes contra backend real não executado (smoke = 1 app + proxy). → **R-M2-1** |
| Domínio: outbox UUID retry + claim reducer golden; `EcoFlowTestUseCase` sai do 0% | **Parcial** | Retry com chave provado em memória (`ControlViewModel`); outbox persistida não existe (N4/M7). Claim/ciclo provados nos testes `sen02AcFailurePaths`/`controlEndpointsM2`, mas a saída do 0% do arquivo `EcoFlowTestUseCase` específico não está evidenciada (sem medição de coverage na fatia). → **R-M2-3/R-M2-4** |
| Readback em 3 tempos (confirmado só com estado real) | **Atendido para storm; degradado para AC** | Storm: confirmado em LIVE sem reopen no re-smoke (B2 `pollNow()`). AC: em LIVE estável o fixture não emite snapshot novo e o app não faz `pollNow` pós-test-control ⇒ todo confirm termina “Não confirmado” honesto (smoke C1/C3, re-smoke R3) — seguro, mas controle bem-sucedido nunca confirma nesse ambiente. → **R-M2-5** |
| Pré-condição P0-5..P0-8 (SEN-02/04/05/06) verdes em backend descartável real, 2 atores | **Parcial — lógica sim, letra não** | Implementação completa e CTs determinísticos verdes (661/661 reexecutados pelo Sentinel): SEN-02 nos 5 caminhos + endpoint, SEN-04 domínio [0,3600]W sem clamp residual, SEN-05 claim `updateMany` + rate-limit 10/min, SEN-06 `Idempotency-Key` persistida replay/409/24h. **Porém** a prova é suíte mockada/fakes (“testes so com mocks/fakes”, `impl-m2-backend.md:4`; migration gerada offline e **nunca aplicada**, `:103-108`), e o smoke M2/re-smoke interceptam `test-control`/`storm-mode` no proxy — os handlers reais (Prisma `@@unique`/`P2002`, claim no Postgres) **nunca foram exercitados** contra um banco descartável. → **R-M2-1** |
| SEN-12/R3 do M1: revogar derruba stream aberto ≤1 heartbeat | **Atendido em código+CT; runtime não evidenciado** | Handler revalida a cada heartbeat de 15s (extração completa + família Bearer; `stream.ts:130-169` conferido) com cleanup idempotente; `streamRevocation.test.ts` (3) prova família revogada e bump de `tokenVersion` derrubando o stream com timers fake. Nenhum cenário de runtime revogando com stream vivo nos smokes M1/M2. → entra em **R-M2-1** como prova pendente |
| Etapa-0/R6: build + coverage + Playwright smoke + lint | **Atendido como evidência; enforcement pendente** | `next build` exit 0; coverage re-medida com ratchet verde (56.82/45.85/50.75/57.30, época 640); Playwright isolado 4/4 (`security-hardening`) contra Postgres descartável (`etapa0-evidencia-web.md:32-36,158-161`); lint resolvido depois: ESLint flat, **0 errors** (180 warnings de débito), gate provado com probe plantado e removido, produção sem enfraquecimento (review ESLint reexecutou). Jobs `ci.yml` (lint+build+e2e) e `android-ci.yml` (verify/release) existem na árvore, **não commitados e nunca executados no GitHub** — a 1ª execução real é o PR do GitOps. → **R-M2-6** |
| Gate somente-fixture (nunca real) | **Atendido** | Backend dev dos smokes com **zero** POSTs de controle recebidos; todos os POSTs contados só no log do proxy sintético; teardown limpo nos dois smokes (portas livres, volumes removidos) |

### Gates (§5.8 na ordem M2=(d) G1–G9)

| Gate | Situação | Evidência |
|---|---|---|
| G1 build/lint/tsc web + G2 debug Android | **Atendido** | Build web exit 0 (Etapa-0 + cópia limpa do CI), `tsc` 0 em todas as verificações, lint 0 errors; `assembleDevDebug` + install/smoke em emulador |
| G3 release assinado (R4) | **Não atendido** | Job `release` do `android-ci.yml` pronto com fail-fast dos 5 secrets + `apksigner verify`, mas **nunca despachado** (sem secrets de Environment na evidência); sem ele, dispatch falha por desenho. Continua bloqueando só release/(e) → **R-M2-7** |
| G4 cobertura/ratchet | **Parcial** | Web: thresholds verdes medidos (56.82/45.85/50.75/57.30); suíte cresceu p/ 661 sem nova medição anexada. Nativo: 50 JVM verdes, **sem % medido** — o piso de 80% (sessão/TOTP/SSE/toggle fatiado) segue não evidenciado. → **R-M2-4** |
| G5 instrumentado (R5) | **Não atendido** | `android-ci.yml` roda só lint+unit+assemble no `verify`; nenhum job instrumentado/emulador, nenhuma imagem API 36 executada, nenhum device físico — a prova de runtime segue sendo o smoke manual do Guardian em API 35. Bloqueia (d), não o M2 fixture. → **R-M2-7** |
| G6 E2E/smoke | **Atendido no recorte M2** | Smoke M2 (7 PASS, contagens literais) + re-smoke storm (R1/R2/R3 PASS); job Playwright do CI roda só `security-hardening` (desenho) e ainda não executou no GitHub |
| G7 segredo real | **Atendido** | Env dummy literal nos jobs, gate de Postgres efêmero, keystore só via secret no runner; chaves de idempotência nunca logadas no app; respostas gravadas sem segredos (review backend) |
| G8 regressão web/PWA | **Atendido** | Mudanças de backend aditivas (novas checagens/idempotência com legado sem header); suíte web 661 verde inclui regressões de sessão/CSRF; smokes M1/M2 com cookie (ativa TOTP pela web) PASS |
| G9 concorrência 2 atores | **Parcial** | Lógica provada em CTs determinísticos de corrida (storm claim, replay, 429 mesma chave); runtime 2-cliente contra backend real pendente → **R-M2-1** |

---

## 1. Ressalvas aceitas (dono, prazo e o que cada uma bloqueia)

| ID | Pendência | Dono → prazo / bloqueia |
|---|---|---|
| R-M2-1 | **Prova em Postgres descartável real pendente**: handlers `test-control`/`storm-mode` (claim, `@@unique`/`P2002`, expiração de chave) e SEN-12 em runtime nunca exercitados contra banco real — migration `20261209040000` gerada offline, nunca aplicada em evidência; smokes interceptam os endpoints no proxy. A lógica está provada com fakes determinísticos (incl. corrida simulada), mas a letra de §5.2/B1 (“descartável real, 2 atores”) não está cumprida | ApexDev + UnitTestEngine/E2EGuardian → aplicar a migration num Postgres efêmero e rodar (a) os CTs de controle contra Prisma real ou (b) smoke sem proxy nos dois endpoints com conta sintética + EcoFlow fake de ambiente; **condição de saída do M3** e de qualquer uso fora de fixture |
| R-M2-2 | **Sincronizar manual** (§5.2) não entregue e banner `triggeredAt`/C16 sem evidência dedicada; alvo `ECOFLOW_TELEMETRY` também omitido | PixelCraft → patch M2.1 ou junto do **M3** (sync é pré-requisito de confiança do AutoStorm); até lá §5.2 não está integralmente entregue |
| R-M2-3 | Chave de intenção não sobrevive à morte do processo (sem outbox — N4 telas); `PROCESSING` preso por 24h sem lease (N1 telas/backend) | PixelCraft (outbox Room, **M7** ou antes de fila offline) + ApexDev (lease de expiração no store, **M3**). No M2 o custo é aceito: AC redundante é no-op, storm é claim único, e `InProgress` já orienta dispensar e confirmar de novo |
| R-M2-4 | Cobertura % não medida na fatia: piso 80% nativo (sessão/TOTP/SSE/toggle) sem número; `EcoFlowTestUseCase` segue sem prova de saída do 0%; suíte web 661 sem re-medição de coverage anexada | UnitTestEngine → medir cobertura nativa e coverage web no **M3**; bloqueia declarar G4 no (d) |
| R-M2-5 | Readback AC em LIVE estável nunca confirma (sem `pollNow` pós-test-control; só o storm ganhou) + palavra inválida sem texto de erro visível no diálogo (`WordRejected` sem mensagem legível no dump) + botões AC `enabled` offline (C7: bloqueio só no envio) | PixelCraft → `pollNow` também após test-control, mensagem legível de palavra inválida e estado desabilitado offline, no **M3** (hardening de telemetria/controles). Segurança não é afetada: 0 POST offline e nenhum falso-confirmado |
| R-M2-6 | Enforcement de CI pendente: `ci.yml` (lint+build+e2e) e `android-ci.yml` (verify/release) **não commitados**, nunca executados no GitHub; job e2e roda só `security-hardening` por desenho; suíte Playwright completa nunca rodada | PipelineForge/GitOps → entram no commit do M2 (§2 abaixo); a 1ª execução verde no GitHub é a prova. Burn-down dos 180 warnings e ajustes N1–N6 da review ESLint (sw.js no lint, diretivas `no-var`, churn EOL→`.gitattributes`, gate exato do Postgres, meta warnings<50) seguem como follow-ups com dono |
| R-M2-7 | **R4** release assinado nunca despachado (job pronto, secrets/Environment não provisionados) e **R5** sem instrumentado/API 36/device físico (job `verify` não tem emulador) | PipelineForge (+E2EGuardian) → dispatch de homologação + job instrumentado API 36 + 1 físico API 35+; bloqueiam **(d)/(e)**, não o M2 fixture nem o M3 |
| R-M2-8 | Backend N1–N8 (perdedor ecoa pedido, create inicial sem comutar, `begin` fora do `try`, relida expirada, poda de chaves, chave só-espaços, KDoc, resíduo SEN-13) + recorrentes M1 F1–F6 (epoch atômico, polling pós-teto, graça decrypt-after-claim, TTL rolling × cap, marcador `$transaction`) — todos nomeados nas reviews, nenhum com efeito físico incorreto provado | ApexDev (backend) / PixelCraft (cliente) → lotes baratos antes/de M3 conforme review; N2 (create sem comutar) merece atenção na próxima vez que `storm-mode` for tocado |

Nenhuma ressalva acima invalida o que foi provado em fixture. O que esta certificação **não** estende: “Sincronizar entregue”, “handlers provados em Postgres real”, “G3/G5 verdes” ou “CI verde no GitHub” — nada disso está evidenciado.

---

## 2. Commits locais do M2 ao GitOps: quais fatias

**Liberados (locais, sem push/PR/release), por fatia:**

1. **Backend M2** — `src/` (stream SEN-12, orquestrador SEN-02/04, `EcoFlowHttpClient`, `storm-mode`, `test-control`, `idempotencyStore`), `prisma/schema.prisma` + migration `20261209040000`, testes novos/adaptados, `impl-m2-backend.md` + `review-m2backend-sentinel.md`. (Sentinel: “Commit liberado”, `review-m2backend-sentinel.md:192-193`.)
2. **Android telas+fixes** — `ControlApi`/`ControlDtos`/`ControlViewModel`, `pollNow` no `TelemetryRepository`, 409 tipado, textos, testes (JVM 50), `impl-m2-telas-pixelcraft.md`, `impl-m2-fixes-pixelcraft.md`, reviews de telas/fixes. (Sentinel: “Commit liberado”, `review-m2fixes-sentinel.md:151-152`.)
3. **Etapa-0/CI web** — `eslint.config.mjs`, `package.json`/`package-lock.json`, `.github/workflows/ci.yml` (lint+build+e2e), correções triviais de tipo, `etapa0-evidencia-web.md`, `impl-eslint-playwright-ci-log.md`, `review-eslint-sentinel.md`.
4. **CI Android** — `.github/workflows/android-ci.yml` (verify/release fail-fast) + `impl-ci-android-log.md`.

Condições: recompor por path (a conferência desta certificação viu `ci.yml` modificado e `android-ci.yml` untracked, mais as fatias M2 na árvore); fora do commit: `.env`, keystores/`key.properties`, `google-services.json`, artefatos de smoke com token; churn de EOL dos arquivos grandes da fatia ESLint entra consciente (sugestão N3 da review: `.gitattributes` junto). A primeira execução dos workflows no GitHub é **prova posterior** deste commit — se o job `verify`/`e2e` nascer vermelho, o conserto é commit seguinte, não reabertura desta certificação.

## 3. Liberação do M3

**Liberado para abrir — condicionalmente.** A fatia de backend do M3 (caracterização de settings/automations + SEN-01/P0-4 com semântica PATCH/§7.1-B07 + decisão D4) pode começar já; **telas de escrita do M3 só abrem com P0-4 verde em backend descartável com 2 atores**, pela mesma régua B1 do §5.3 (“sem P0-4 verde, automações somente-leitura — nunca ‘salvo’ silencioso”).

Condições concretas de entrada/saída:

- **Entrada (agora):** D4 decidida e registrada; CTs de caracterização do comportamento atual (RMW integral, handler de automations hoje sem cobertura) escritos **antes** de SEN-01 mudar o servidor.
- **Saída do M3 exige:** P0-4 provado com 2 atores (idealmente já no Postgres real da R-M2-1) + R-M2-1 fechada (handlers M2 e SEN-12 exercitados contra descartável real) + R-M2-2 (Sincronizar) entregue ou formalmente movido com aceite registrado. R-M2-3/4/5 podem atravessar o M3 como hardening nomeado; R-M2-7 (R4/R5) continua bloqueando apenas (d)/(e).

Ou seja: o M3 pode nascer; não pode **escrever** antes do seu próprio P0-4 — e não pode ser declarado pronto antes de a dívida de prova em banco real do M2 ser paga.

---

## 4. Assinatura

| Campo | Valor |
|---|---|
| Marco certificado | M2 fixture-only (storm + teste AC + backend SEN-02/04/05/06/12 + Etapa-0/CI), exclusões da §“Veredito” |
| Evidência-chave | Backend 661/661 (21 M2, vermelho→verde) + `tsc` 0; JVM 50/50; smoke M2 7 PASS + re-smoke R1/R2/R3 PASS por contagem; lint 0 errors com probe; build/coverage/Playwright-smoke da Etapa-0 |
| Parecer Certifier | **CERTIFICADO COM RESSALVAS** (R-M2-1..R-M2-8) |
| Commits GitOps | **Liberados** nas 4 fatias da §2 (locais, sem push/PR/release) |
| M3 | **Liberado para abrir** nas condições da §3 (escrita só após P0-4) |
| Assinatura/data | _Certifier — Analista de QA · 2026-12-09_ |