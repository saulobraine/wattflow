# Certificação do Marco M1 (login+TOTP+dashboard somente-leitura) — Certifier

**Data:** 2026-12-09 · **Branch:** `feat/android-native` (confirmada por `git branch --show-current` em shell escalado nesta certificação) · **Natureza:** somente leitura de código e evidência; nenhum código alterado, nenhum commit feito. Nenhuma nota de credenciais de produção lida; nenhum `.env` real ou serviço real usado.

**Fontes obrigatórias lidas:** `plano-app-nativo.md` §5.1 (emendado) e §5.8 + §2.9/§7 (§5.2); `plano-qa-certifier.md` (DoD (c), gates G1–G9, checklist §5); `relatorio-consolidado-auditoria.md` (AUD-01..98); `review-a1-sentinel.md`, `review-a1-fixes-sentinel.md`, `review-d1-sentinel.md`, `review-m1-sentinel.md`, `review-m1-fixes-sentinel.md`; `verificacao-testes-a1fixes.md` (638), `impl-d1-logout-fix.md` (640 backend / 41 JVM); `smoke-m1-result.md` (15 PASS/1 FAIL D1), `resmoke-s16-result.md` (S16 PASS + regressão PASS, teardown limpo); `impl-a1-backend-contrato.md`, `impl-a1-fixes.md`, `impl-m1-telas-pixelcraft.md`, `impl-m1-fixes-pixelcraft.md`, `impl-proxy-bearer-log.md`. Verificações pontuais próprias (somente leitura): handler SSE sem revalidação periódica (`src/pages/api/telemetry/stream.ts:29-58` só na abertura), exposição de controle no app (só campo DTO de leitura + comentários), diretórios de UI (`splash/login/dashboard/components/theme` — sem register/shell), ausência de evidência G3/G5-instrumentado nos logs da fatia.

## VEREDITO: CERTIFICADO COM RESSALVAS

**Escopo certificado:** MVP somente-leitura funcional — contrato Bearer dual (login/refresh/logout-device/2FA-register emission), sessão Keystore com refresh single-flight/epoch, login+TOTP com anti-replay e 429 honesto, dashboard SSE→polling→offline com estados honestos, em **emulador API 35** contra backend descartável + proxy fixture, com **640 testes backend verdes, 41 JVM verdes, `tsc` limpo**, smoke Guardian 16/16 após o re-smoke do D1 e reviews Sentinel S/A1/D1/M1/M1-fixes **sem bloqueios restantes**.

**Fora do escopo certificado (não atendidos como escritos em §5.1):** tela de registro no app, shell bottom-nav 5 abas e resumos do glance (tarifa/clima/bateria/payback), queda do SSE aberto em ≤1 heartbeat após revogação (SEN-12/B4), release assinado G3, suíte instrumentada/API 36/device físico G5. Cada item vira ressalva com dono e prazo (§4) e bloqueia o marco indicado — nenhum bloqueia o commit local do M1 nem o uso somente-leitura já provado.

### Resumo item a item (§5.1 emendado)

| Aceite §5.1 | Situação | Evidência principal |
|---|---|---|
| Splash/sessão: sobrevive Recentes/kill/cold-boot; 5xx/offline não desloga; logout só este aparelho; morte no `/refresh` sem falso reuse (B-02) | **Atendido** | Smoke S11 force-stop+reopen PASS, S12 offline sem logout PASS, S13 502 no restore preserva sessão PASS (`smoke-m1-result.md:29-31`); D1 corrigido e re-provad o: 1º `logout-device` 200 pós-ativação TOTP via cookie + regressão PASS (`resmoke-s16-result.md:20-30`); graça 60s single-use + ordem anti-kill (`impl-a1-backend-contrato.md:111-116,146`; JVM `TokenAuthenticatorTransientTest` em `review-m1-fixes-sentinel.md:35-44`). Cold-boot de aparelho não executado (force-stop é mais forte no eixo processo; persistência é arquivo Keystore) |
| Login N01/N02 (1 POST; inválidas sem sessão parcial) | **Atendido** | S02 PASS com trava de voo sem POST duplicado observável (`smoke-m1-result.md:20`); `LoginViewModelTest` 5/5 (`impl-m1-telas-pixelcraft.md:82`) |
| TOTP N03/N04 + replay/429/expirado | **Atendido** | S03 sem sessão antes + código errado recusado PASS; S05 replay recusado e código novo aceito PASS; S15 429 com `Retry-After` decrescente e **delta de POSTs = 0** (`smoke-m1-result.md:21-23,33`); anti-replay atômico pré-existente (PC-02 do consolidado) + `twoFactorFlow` verde na suíte 640 |
| Registro N05 (senha <12 por campo; flag off ⇒ some/bloqueia) | **Não atendido (UI)** | Backend emite par no register (`impl-a1-backend-contrato.md:93-94`), mas a fatia de telas declarou o registro fora da entrega (`impl-m1-telas-pixelcraft.md:105`) e não há pasta/tela de registro no app. Sem evidência de app dos dois ramos da flag. → **R1** |
| Painel N07/N08/N09 (baseline→queda→fallback 48/240/0→recupera 87/910/360, 1 conexão) + loading em camadas + banner B1 | **Atendido no núcleo; parcial nos resumos** | S06/S07/S08/S09/S10 PASS com valores exatos da timeline e selos Ao Vivo→Polling→Ao Vivo (`smoke-m1-result.md:24-28`); 1 stream por `start()` idempotente (`impl-m1-telas-pixelcraft.md:41-44`, review M1); banner não-navegável sem botão no código (`impl-m1-telas-pixelcraft.md:35`). Resumos tarifa/clima/bateria/payback do glance completo **não entraram** (desvio declarado `:106`); clima fora é a alternativa conforme de A10 → **R2**. Banner não-configurado não foi exercitado no smoke (conta sintética configurada) — evidência é código+review |
| SSE/revogação B4: revogar com stream aberto ⇒ cai ≤1 heartbeat, reconectar = 401, sessão web preservada | **Não atendido** | §7.2 prometia SEN-12 junto no M1, mas o handler SSE só autentica na abertura (`stream.ts:29-58`, conferido) e o smoke S14 provou apenas reopen-após-kill (401 na restauração), não a queda do stream vivo. Cliente só descobre na expiração/refresh ou reconexão. → **R3** (bloqueia M2, não o M1 somente-leitura) |
| Shell: Etapa-0 nominal; G1–G6 (G4 fatiado); debug+release em emulador API 36 + 1 físico API 35+; secure storage | **Parcial** | Etapa-0 funcional provado pelo ambiente descartável do smoke/resmoke (Postgres próprio, proxy promovido, teardown limpo); secure storage/Keystore/`allowBackup=false` verificados linha a linha (`review-m1-sentinel.md:79-82,108-117`). Faltam: shell 5 abas (desvio `:104`), release assinado G3 (nenhuma evidência `assembleRelease`/dispatch nos logs), instrumentado API 36 + físico (smoke foi API 35 emulador, manual Guardian) → **R2/R4/R5** |
| Gate somente-leitura (M2 fora de escopo) | **Atendido** | Smoke: `Controle sintético = 0` no proxy e POSTs `test-control`/`storm-mode` = **0** no backend (`smoke-m1-result.md:36`); conferência própria no código: só campo DTO `isStormModeActive` de leitura + comentários “voltam no M2”, nenhuma chamada/botão de controle; rodapé “Painel somente-leitura no M1” nos dumps |
| Regressão web (cookie/CSRF intactos) | **Atendido por testes + proxy** | Suíte 640/640 incl. `mobileBearerContract` (CSRF por transporte: Bearer sem Origin passa, cookie sem Origin 403, escopo/sem-fallback), `failClosedEndpoints`, `sessionRevocation`, `sessionsApi` (`impl-a1-backend-contrato.md:172`; `review-a1-sentinel.md:88-91`); P5 do proxy: dashboard só-cookie 200 (`impl-proxy-bearer-log.md:44`); `Set-Cookie`/sliding web inalterados por construção (`impl-a1-backend-contrato.md:65,132-136`). Ressalva de evidência: `next build`/lint web não constam dos logs → **R6** |

### Gates (§5.8, ordem M1=(c) G1–G6 + G8/G9-subconjunto)

| Gate | Situação | Evidência |
|---|---|---|
| G1 web build+tsc+lint | **Parcial** | `tsc` exit 0 e suíte web 640 verdes em três verificações independentes (`verificacao-testes-a1fixes.md:51-55`; `impl-d1-logout-fix.md:69-70`); `next build` e lint web (ESLint Etapa-0) sem evidência nos logs da fatia → R6 |
| G2 debug instala | **Atendido** | `assembleDevDebug` SUCCESSFUL repetido; APK instalado/lançado no emulador nos dois smokes |
| G3 release assinado | **Não atendido (sem evidência)** | Nenhum `assembleRelease`/`bundleProdRelease`/`apksigner`/dispatch nos logs; N4 (versionCode default 1, assinatura opcional) aberto por desenho (`review-m1-fixes-sentinel.md:98`). → R4 |
| G4 cobertura/ratchet | **Parcial** | Web: 640 testes (contagem, não coverage re-medida na fatia). Nativo: 41 JVM verdes com comportamento provado, mas **nenhum % de cobertura** nos logs — o piso 80% de sessão/TOTP/SSE (fatiado A2 no §5.8 emendado) não foi medido. → R6 |
| G5 instrumentado | **Parcial** | Sem `connectedAndroidTest`, sem imagem API 36, sem device físico: a prova de runtime é o smoke manual do Guardian em emulador API 35 (16 cenários), que é evidência forte de comportamento, mas não é a suíte G5 emendada. → R5 |
| G6 E2E | **Parcial-forte** | Nativo: smoke+re-smoke Guardian cobrem N01–N09/N26–N27 do subconjunto M1 com oráculos contados. Web: Playwright não executado na fatia (regressão coberta por Vitest de contrato). → R6 |
| G7 segredo real | **Atendido** | Sem segredo em evidência (logs redigidos, teardown apaga `%TEMP%` com tokens — `smoke-m1-result.md:46-51`); nenhum `Log`/interceptor no app; `FLAG_SECURE` no login (`impl-m1-fixes-pixelcraft.md:46`) |
| G8 PWA/TWA mesma rodada | **Parcial** | Perna web provada (acima). Perna TWA não executável por desenho nesta branch (scaffold substitui a TWA — §1.3 do plano); a baseline TWA/G8 durante a transição é o ajuste A13 da revisão de plano, ainda sem procedimento nomeado nos logs → R6 |
| G9-M1 (sessão/SSE, 2 atores) | **Parcial** | Isolamento web×mobile e revogação cruzada provados em CT (`mobileRefreshFlow` R1-01 `:501,523`; `review-a1-fixes-sentinel.md:26-46`); dois clientes vivos simultâneos contra backend real só no re-smoke sequencial (app+cookie web na ativação TOTP) — o caso “stream aberto do aparelho A cai ao revogar A na lista” é justamente o não atendido B4 → R3 |

---

## 1. Ressalvas aceitas (dono, prazo e marco que cada uma bloqueia)

| ID | Pendência | Classe | Dono → prazo/marco |
|---|---|---|---|
| R1 | Registro no app inexistente (N05 sem evidência de UI nos dois ramos da flag) | Ressalva aceita — fora do escopo certificado | PixelCraft → entra com Perfil/registro no **M6** (ou patch M1.1); até lá, cadastro só via web |
| R2 | Shell 5 abas não montado; resumos tarifa/clima/bateria/payback do glance ausentes (clima fora = alternativa A10 conforme) | Ressalva aceita — fora do escopo certificado | PixelCraft → shell mínima ao abrir o **M3**; resumos com suas telas (M4/M5) |
| R3 | SEN-12/B4: revogação não derruba SSE aberto em ≤15s (servidor não revalida; cliente descobre na expiração/refresh) | Ressalva aceita para o M1 somente-leitura; **bloqueia M2** | ApexDev (revalidação no heartbeat/stream) + PixelCraft (caso revogar→cai→401) → **antes de abrir escrita/telemetria confiável no M2** |
| R4 | G3 sem evidência: release assinado/versionado (N4: versionCode default 1, assinatura opcional silenciosa) | Ressalva aceita; **bloqueia distribuição/release (e)** | PipelineForge (+GitOps) → dispatch manual de homologação antes de qualquer track; fail-fast no build de release |
| R5 | G5 incompleto: sem suíte instrumentada, sem imagem API 36, sem device físico (prova atual = smoke manual API 35) | Ressalva aceita; **bloqueia (d)** | E2EGuardian + PipelineForge → job instrumentado API 36 (dispatch de milestone) + 1 físico API 35+ antes do M2→(d) |
| R6 | G1/G4/G6-web parciais: `next build`, lint web ESLint (Etapa-0), coverage re-medida/ratchet e Playwright web sem evidência na fatia; baseline G8-TWA pós-scaffold sem procedimento (A13) | Ressalva aceita; **bloqueia cobrar G1–G9 do M2** | UnitTestEngine + PipelineForge → Etapa-0 executada (build+lint+coverage+Playwright críticos verdes uma vez) como entrada do M2 |
| R7 | F1 `clearSession()` público incondicional (fora do funil epoch-checked) | Ressalva P3 | PixelCraft → parâmetro de geração conferido antes de limpar, no **M2** |
| R7 | F2 epoch check-then-act não-atômico frente a preempção (janela de instruções) | Ressalva P3 | PixelCraft → checagem+mutação sob o mesmo lock das escritas de sessão, no **M2** |
| R7 | F3 pós-teto de refresh, polling real segue a cada 5s (12/min vs teto 30/15min da família; CT do teto usa fake sem authenticator) | Ressalva com efeito observável | PixelCraft → pausar polling no teto (só `retryNow` destrava) no **M2**, antes de superfícies com rajada |
| R7 | F4 graça single-predecessor decifra depois do claim (erro queima a tolerância ⇒ reuse revoga a família) | Ressalva P3 | ApexDev → decifrar antes do claim ou reverter `predecessorUsedAt`; **antes do M2** (correção barata em `mobileSessionHelper.ts`) |
| R7 | F5 TTL “rolling” limitado pelo cap absoluto da `Session` (30d/1d desde o login) — texto do contrato × comportamento divergem | Ressalva — decisão pendente | ApexDev/CPO → decidir e registrar **antes de o cliente depender do rolling (M2)**: estender `Session.expiresAt` na rotação ou emendar o contrato para “cap absoluto” |
| R7 | F6 marcador de corrida por texto de exceção no `$transaction` (degrada p/ 500 fail-closed se o Prisma embrulhar) | Ressalva P3 | ApexDev → veredito por valor da transação; confirmar na **1ª ativação real/staging** |
| R7 | F7 contagem de testes do log defasada (39 escritos × 41 reais) | Ressalva documental trivial | PixelCraft/GitOps → corrigir a tabela **neste commit** |
| R8 | N6 poda de `consumedRefreshHashes` (cresce 1 hash/rotação; ~2 mil em 30d de uso contínuo) | Ressalva backlog aceita | ApexDev (dono já nomeado em `impl-a1-fixes.md:87-89`) → poda por idade/janela de reuse antes de rotina de manutenção; sem impacto de correção no M1 |
| R9 | “Atualizado agora (tempo real)” em LIVE sem evento novo (heartbeat ≠ snapshot) | Ressalva aceita | PixelCraft → **M2**: pós-N3 a idade já aparece em LIVE (re-smoke: “há 8s/6s (tempo real)”), mas o rótulo “tempo real” persiste com snapshot velho e stream só com heartbeat; relabelar stale sem snapshot novo (ex.: >30s ⇒ POLLING/degradado) no hardening de telemetria do M2. Não bloqueia o M1 porque Offline/POLLING honestos estão provados (S08/S12) |
| R10 | D1-F1 toggle de 2FA não expulsa mais sessões web alheias (trade-off consciente da correção H1; epoch global preservado em change-password/logout web) | Ressalva — decisão pendente | CPO/ApexDev → até o **M6**: revogar linhas web no toggle **ou** documentar em texto/UI que ativar/desativar 2FA não encerra outras sessões. Nunca mudar em silêncio nas duas direções |
| R10 | D1-F2 dois motores de refresh concorrentes (authenticator × mutex do repositório; graça de 60s absorve a 2ª, a 3ª vira reuse) | Ressalva; **pré-condição M2** | PixelCraft → authenticator delegando ao `refreshAccess` do repositório (um motor só), antes de superfícies com rajada no M2 |
| R10 | D1-F3 quatro CTs faltantes (change-password⇒refresh alheio morre; ramo Bearer do toggle; logout proativo terminal/transiente) | Ressalva barata | UnitTestEngine + ApexDev → caracterização do próximo marco (**M2**), com os fakes atuais |

Nenhuma ressalva acima é “bloqueio escondido” do M1 certificado: todas estão nomeadas, com dono e com o marco que param. O que esta certificação **não** faz é estender o selo para registro/shell/resumos/B4/G3/G5 — esses itens não estão provados e não devem ser citados como entregues pelo M1.

---

## 2. O M1 pode ser commitado localmente pelo GitOps?

**Sim — commit local na `feat/android-native`, sem push, sem PR e sem release.** Fundamentos: Sentinel liberou o commit nas três reviews de delta (`review-a1-fixes-sentinel.md:161-167`, `review-d1-sentinel.md:137-141`, `review-m1-fixes-sentinel.md:184-190`, esta última com “zero bloqueios restantes”); as contagens foram reexecutadas por terceiros (UnitTestEngine 638 verdes independentes; Sentinel D1/M1-fixes reexecutaram 38 focados backend e 41 JVM); o único FAIL de runtime (D1/S16) foi corrigido na causa, re-testado em vermelho→verde nos dois lados e re-fumado com PASS + regressão PASS e teardown limpo.

Condições deste commit (conferência do GitOps antes de assinar):

1. Árvore exatamente a examinada nas reviews: backend A1+A1-fixes+D1 (`src/`, `prisma/` incl. migration `20261209030000_add_mobile_session_families`), Android A2+M1+M1-fixes+D1-H2 (`android/`), proxy promovido (`e2e/fixtures/android-proxy.mjs`, hash conferido em `impl-proxy-bearer-log.md:9`) e a documentação da fatia. Branch confirmada: `feat/android-native` (51 entradas de status na conferência desta certificação — recompor a lista por path, nunca `add .` cego).
2. Fora do commit: `.env`, `local.properties`, keystores/`*.jks`, `key.properties`, `google-services.json`, artefatos de build/smoke com token — o `.gitignore` do Android já cobre os materiais de distribuição (`review-m1-sentinel.md:115-116`); conferir antes do `add`.
3. Corrigir neste commit a tabela F7 (39→41 testes JVM no log de fixes) para a contagem histórica não divergir.
4. Mensagem convencional do fluxo do projeto mirando o escopo “contrato Bearer dual + telas M1 somente-leitura”; **nenhum** push/PR/release está autorizado por esta certificação — publicação segue dependendo de R4 (G3) e do fluxo GitOps.

---

## 3. Pré-condições concretas para liberar o M2 (P0-5..P0-8 + herdadas desta certificação)

O M2 é o primeiro marco de **escrita física** (storm + test-control). Pelas emendas já feitas no plano (§5.2/B1) e pelas ressalvas acima, a entrada exige — tudo verde em CT/CONC contra **backend descartável real**, com dois atores entrelaçados (contagem em MockWebServer sozinha não libera, porque prova só a emissão do cliente):

1. **P0-5 / AUD-03 (SEN-02):** `isAcCommandFailure` + claim atômico nos 5 caminhos não-histerese; ciclo e alerta só após sucesso confirmado da EcoFlow (fixture de falha ⇒ 0 ciclo contado, tela em “comando não confirmado”).
2. **P0-6 / AUD-05 (SEN-04):** velocidade 0W permitida no clamp **ou** rejeição <mínimo sem gravar 0; CT enviado = persistido = readback.
3. **P0-7 / AUD-06 (SEN-05):** claim de storm via `updateMany` condicional + rate-limit no `storm-mode`; CONC: dois clientes alternando ⇒ exatamente 1 comutação e 1 ciclo por alternância (N14/N18).
4. **P0-8 / AUD-24 (SEN-06):** `Idempotency-Key` deduplicada no servidor em `test-control`/`storm-mode`/`appliances`/`sync` (retenção curta) + contar ciclo só em transição real; CONC: kill pós-execução ⇒ reabre e reconcilia sem reenviar (N17), retry da mesma intenção reusa a chave, intenção nova gera chave nova (N13/N15/N16).
5. **Herdadas do M1:** R3 fechada (revogar derruba SSE aberto ≤15s + caso B4 verde); R10/D1-F2 um motor de refresh só; R7-F3 polling pausa no teto de refresh; R7-F4 graça decifra-antes-de-reivindicar; R7-F5 decisão TTL rolling registrada; R6 Etapa-0 executada (G1 build/lint + coverage + Playwright críticos verdes uma vez, para G1–G9 do M2 serem cobráveis).
6. **Prova do caminho físico:** `EcoFlowTestUseCase` sai de 0% com vetor real (AUD-18) e N10–N18 automatizados contra stub contado **e** CT de servidor acima; hardening de waiver conforme §5.8 emendado (só mitigação no servidor, aprovadores Certifier+Sentinel nomeados, expira no fim do M2 — nenhum waiver de cliente para P0-5..P0-8).

Sem os itens 1–4 verdes, as telas do M2 só podem existir atrás de flag desligada e sem saída de escrita — exatamente como o §5.2 emendado determina. SEN-01/P0-4 (lock de settings) **não** bloqueia o M2: é pré-condição do M3/M5.

---

## 4. Assinatura

| Campo | Valor |
|---|---|
| Marco certificado | M1 somente-leitura (login+TOTP+dashboard), escopo e exclusões da §“Veredito” |
| Evidência-chave | Backend 640/640 + `tsc` 0 (`impl-d1-logout-fix.md:67-73`); JVM 41/41 reexecutado por Sentinel; smoke Guardian 15 PASS + D1 corrigido no re-smoke (16/16 efetivos); proxy Bearer promovido byte-idêntico ao validado (`impl-proxy-bearer-log.md:9`) |
| Parecer Certifier | **CERTIFICADO COM RESSALVAS** (R1–R10 acima, com dono e marco bloqueado nomeados) |
| Commit local GitOps | **Liberado** nas condições da §2 (sem push/PR/release) |
| Assinatura/data | _Certifier — Analista de QA · 2026-12-09_ |