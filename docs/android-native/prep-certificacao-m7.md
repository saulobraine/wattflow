# PREP — NÃO é certificação; veredito final aguarda smoke F9F

**Papel:** Certifier (preparação pré-smoke) · **Data:** 2026-12-09 · **Branch:** `feat/android-native` (confirmada; HEAD `b319244` — lote M7 ainda não commitado) · **Natureza:** somente leitura + este documento. Nenhum código alterado, nenhum commit, nenhuma suíte longa reexecutada (conferência documental + grep de marcadores; o Sentinel já reexecutou tudo nas reviews F9B/F9E).

**Smoke F9F:** `smoke-m7-result.md` **ausente** nas duas conferências desta prep (início e fechamento) — todos os cenários de runtime abaixo estão **PENDING-SMOKE**. Nenhum PASS de runtime é presumido por ausência de erro.

**Fontes:** `impl-m7-backend.md` (F9A §§1–7 + Apêndice F9C fan-out/hardening), `review-m7backend-sentinel.md` (F9B), `review-m7deltas-sentinel.md` (F9E), `impl-m7-telas-pixelcraft.md` (F9D), `certificacao-m6-certifier.md` (R-M6-5), `runbook-smoke-descartavel.md`; artefatos do export para a reconciliação da §3 (`resmoke2-exports-result.md` F6R, Apêndice F6S em `impl-m4-telas-pixelcraft.md:199+`, `review-exportio-sentinel.md` F6T, `resmoke3-exports-result.md` F6U).

---

## 1. Mapa de evidência S1–S7 (documental × runtime pendente)

Legenda: **DOC** = provado em CT/review/gated já registrados · **PENDING** = só o smoke F9F pode provar · **N/A** = impossível neste ambiente (nomeado, nunca PASS por ausência).

| Cenário | Já provado documentalmente (fonte) | Pendente do F9F (oráculo exigido) | Status prep |
|---|---|---|---|
| **S1 — Startup sem Firebase** (app abre limpo sem `google-services.json`; push = `Unavailable` honesto) | Build condicional reproduzido: plugin só com o json presente (`build.gradle.kts:19-20`, conferido), json ausente da árvore e gitignored (`.gitignore:8`, `Test-Path=False` conferido), assemble sem json reexecutado pelo Sentinel (F9E §5). Guarda de leitura: sem `FirebaseApp`, `fetchToken()` devolve null sem lançar (`impl-m7-telas:15-17`; F9E §10) | Abrir o app no emulador **neste estado** (sem json): Dashboard sem crash + Perfil›Notificações exibindo “Indisponível” (não “Ativas”) — dumps | **PENDING-SMOKE** (M7-R3 do F9E) |
| **S2 — Push-token tallies a–f** (contador no backend) | Contrato congelado e provado por CT/gated: posse B-10 (401 sem upsert anônimo; `user_id_not_allowed` antes de persistir), teto 10 sob `SELECT…FOR UPDATE` + transferência P2002→update (gated 2/2 ×2 executores), DELETE indistinguível escopado, 409/429/404 nomeados no cliente (`impl-m7-backend:42-68`; F9B §§2–4; CTs JVM `PushRepositoryTest` 13 — `impl-m7-telas:78-84`) | Um tally por pernada no log do backend descartável + linhas `MobileDevice` (hash/lastSeen/revokedAt): **a)** registro pós-sessão (1 POST, payload sem `userId`, 1 linha ativa) · **b)** idempotência local (2º estabelecimento = 0 POST extra) · **c)** rotação `onNewToken` re-registra (1 POST) · **d)** rotação sem sessão guarda e registra no login (1 POST) · **e)** sem Firebase = 0 POST + `Unavailable` (sobrepõe S1) · **f)** delete-antes-do-logout nos dois fluxos (DELETE 200 antes do logout; cancelar/falhar não bloqueia; 409-limit no 11º aparelho nomeado na UI) | **PENDING-SMOKE** (tallies) |
| **S3 — Registro flag ON** (conta nasce; com par ⇒ sessão+Dashboard; sem par ⇒ Login c/ prefill, sem sessão presumida) | Freeze backend (201 + cookie; `mobileSession` aditivo fail-closed; 409 duplicado sem transação — `impl-m7-backend:105-119`, F9B §7) + JVM `RegisterViewModelTest` 7 (403/409/400 nomeados; com/sem par; duplo toque = 1 POST; senha limpa) | Conta sintética nova no descartável (`ALLOW_PUBLIC_REGISTRATION=true`): registrar no app ⇒ tally (POST register 201 ×1) + destino observado (Dashboard c/ par **ou** Login c/ aviso+prefill sem par — registrar qual ramo o ambiente exerceu) + push registra se houve sessão | **PENDING-SMOKE** |
| **S4 — Registro flag OFF = 403** | Backend: flag ≠ `"true"` (inclusive ausente) ⇒ 403 como **primeira** checagem, sem abrir a transação (CT existente) + cliente nomeia `RegistrationDisabled` (JVM) | Backend descartável com flag desligada: registrar no app ⇒ **403** nomeado na tela, **0 usuários criados** (contagem no DB), sem sessão | **PENDING-SMOKE** |
| **S5 — Fan-out observável / N/A** | Dispatcher por usuário sem broadcast, payload genérico, `UNREGISTERED` pontual, dedupe 30s sem 2ª chamada, **não-configurado honesto** `{configured:false, sentCount:0}` sem construir sender (F9B §5); fiação F9C: gate compartilhado pré-fan-out (finally sempre libera), ramo isolado com `userId`, opt-out explícito (F9E §§1–2; CTs `fanoutFcm` 7) | Sem credencial neste ambiente: provar o **honesto** — evento/alertas no descartável não geram entrega nem erro falso (estado não-configurado nos logs/resultado). **Entrega real = N/A** (sem `FCM_SERVICE_ACCOUNT_JSON` nem `google-services.json` — nunca PASS por ausência de erro) | **PENDING (honesto) + N/A (entrega)** |
| **S6 — Regressão** | Suítes completas verdes nas duas plataformas (contagens da §2); marcadores M3T-B1/M4T-1/D1/toggle/AdvancedDto/B-1/SetupReady/skip-401 verdes nas reexecuções F9B/F9E | Smoke curto: Dashboard/Stats/Automações/Ajustes abrem, login/logout limpos, **nenhum comportamento novo quebrado pelo classpath Firebase** (startup é o risco específico — coberto em S1) | **PENDING-SMOKE** |
| **S7 — Deep link** | Por leitura+CT: sombra genérica (detail nunca no texto), `PendingIntent` **explícito** à `MainActivity` (extras sem token/comando), consumo da rota só na área autenticada, `routeFor` (health→Ajustes; resto→Dashboard) — F9E §8 | Sem entrega real não há notificação para tocar: **N/A runtime** neste ambiente. (Abrir via `adb am start` com extras manuais **não** conta como prova de deep link de push — no máximo registra mecanismo de intent, rotulado como simulação) | **N/A (runtime)** / DOC |

Observação de roteamento já registrada (não bloqueia o smoke): os `eventType` reais do fan-out (`solar_battery`/`grid`, de `actionState`) nunca contêm “health” — alertas de saúde via fan-out caem no Dashboard com o detalhe visível no card (F9E §8, M7-R6). O smoke não deve esperar Ajustes para esses eventos.

## 2. Conferência de contagens declaradas (documental + grep)

Nenhuma suíte longa foi reexecutada nesta prep; os números abaixo vêm dos logs e das **reexecuções próprias do Sentinel** (F9B/F9E), conferidos por leitura e por marcadores no código.

| Declaração | Declarado em | Conferência |
|---|---|---|
| Web pós-F9C: **775 passed + 14 gated skipped**, `tsc` 0 | `impl-m7-backend:224` (764+11 novos) | Sentinel F9E reexecutou suíte completa **775+14, exit 0** (`review-m7deltas:76`) e focados **49/49** (`:74`). Gated de corridas **2/2** em container próprio do Sentinel (`:75`) e 2/2 ×2 do ApexDev (`impl:220-223`) |
| Android JVM **167/167** | `impl-m7-telas:91` (147+20) | Sentinel F9E reexecutou **167/167 em 41s** (`review-m7deltas:78`); F9B não cobre JVM (backend) |
| `assembleDevDebug` OK **com/sem** `google-services.json` | `impl-m7-telas:92-93` (arquivo não existe no repo) | Conferido por mim: `Test-Path=False`; plugin condicional em `build.gradle.kts:19-20`; `.gitignore:8` efetivo. Sentinel reproduziu o assemble **sem** o json (`:40,79`). “Com json” = mesmo caminho de build com plugin ligado — **não executado** (sem credencial neste ambiente); fica como pendência de provisionamento, não de código |
| `lintDevDebug` **0 errors** | 44 warnings (`impl-m7-telas:94-96`) | Sentinel reexecutou **0 errors/44 warnings** e julgou os warnings (`review-m7deltas:80-82`): 36 `GradleDependency` + 3 `AndroidGradlePluginVersion` informacionais; `ImplicitSamInstance` no `@Body` do DELETE é falso-positivo conferido por leitura. Gate de lint web segue o dos checks (0 errors) |
| Marcadores no código (grep próprio) | — | `model MobileDevice` em `prisma/schema.prisma:346` (`tokenHash @unique :350`); migration `20261209130000_add_mobile_devices` presente; `session_revoke_unsupported` 4 hits; `invalid_current_password` 13 hits; `sendFcmToUser` 11 hits; nome `FCM_SERVICE_ACCOUNT_JSON` 11 menções (nenhum valor); job `real-pg` roda **só** `realPgM2Proof.it.test.ts` (`ci.yml:202`) — golden M4 fora do escopo; `jacoco` **0 hits** nos dois workflows; `m4Golden` **0 hits** nos workflows |

---

## 3. Reconciliação R-M6-5 (export `@Streaming`): recomendo FECHAR a perna do export

A certificação M6 manteve o export como ressalva aberta (“R-M4-1 segue aberto — não tocado no M6”, R-M6-5), agrupada com enforcement/(d)/(e). Isso ficou **defasado**: a causa-raiz foi diagnosticada e fechada em runtime **antes** do M6, e esta prep reconfere a cadeia completa:

1. **Diagnóstico (F6R):** `resmoke2-exports-result.md` classificou **6/6** falhas de export no cliente como `NetworkOnMainThreadException` via logcat `WattFlowStats` — leitura bloqueante do `ResponseBody` retomando na Main, apesar do `use{}` do F6P. O backend sempre respondeu 200 com Δ=1 GET/toque.
2. **Correção (F6S):** chamada + consumo completo + retry confinados a `Dispatchers.IO` (`StatisticsRepository.kt:115,123-132`), mantidos retry terminal só-`IOException` (F6M) e o `Log.w` só-em-falha (F6P); StrictMode não relaxado (zero hits).
3. **Review (F6T, APROVADO):** CT de confinamento genuíno (thread capturada por leitura, incl. retentativa), auditoria de vizinhos confirmada (só os 2 reads de export são bloqueantes; DTOs via conversor na thread do OkHttp estavam corretos) — “a R-M4-1 fecha no F6U, não aqui” (`review-exportio-sentinel.md:60`).
4. **Runtime (F6U, limpo):** `resmoke3-exports-result.md:7,14-15` — **sucesso no 1º toque dos dois exports**, Δ=1 GET por toque, arquivo byte-true (6668B, BOM, 97 linhas), **zero linhas `WattFlowStats` de falha**; retry terminal nunca disparou em nenhum smoke da cadeia.
5. **Sem evidência nova em contrário:** M6/M7 não tocaram o caminho de leitura (`StatisticsRepository` fora dos deltas; confinamento IO reverificado como marcador verde nas reexecuções F8/F9).

**Recomendação: FECHAR a perna export da R-M6-5 (origem R-M4-1) nesta prep**, registrando que a certificação M6 a manteve aberta por agrupamento defasado. O que **segue aberto** da R-M6-5 são só enforcement/baselines (CI nunca rodado no GitHub, golden fora do job, JaCoCo fora do `verify`) — esses migram para a ressalva R-M7-6 abaixo, sem o export. Resíduo que **não** reabre o export: IO-P3 do F6T (`Thread.sleep` polling no helper de teste — higiene de teste P3, dono PixelCraft/UnitTest, hardening).

## 4. Rascunho de ressalvas M7 (dono + condição de fechamento)

| ID | Ressalva (rascunho) | Dono → condição de fechamento |
|---|---|---|
| R-M7-1 | **FCM real não provado**: sem `FCM_SERVICE_ACCOUNT_JSON` no servidor nem `google-services.json` no build deste ambiente, entrega fg/bg/killed e deep link tocável são **N/A** — prováveis apenas startup sem Firebase (S1) e estado honesto não-configurado (S5). Corresponde ao M7-R2 do F9E | ApexDev+PixelCraft (provisionamento) → credenciais no entorno (nunca no repo) + entrega observada fg/bg/killed sem vazamento entre usuários; bloqueia declarar push ponta a ponta/(d), não o commit |
| R-M7-2 | **Biometria adiada (fora do M7)**: exige infra instrumentada + casos A11 verdes (enrol/cancelar/fallback/gating 26–27×28+/lockout/morte de processo), ou sai do plano por escrito (decisão CPO) — herda R-M6-1 | PixelCraft+PipelineForge → job instrumentado + casos A11, ou registro formal de saída do plano |
| R-M7-3 | **Kiosk só com device real ≥1h** (WakeLock correto, sem dreno anormal); emulador não substitui. Telefone-glance pode existir sem essa prova; tablet/wall-panel completo, não | PixelCraft+E2EGuardian → sessão ≥1h em device real com WakeLock/bateria registrados; bloqueia a alegação wall-panel, não o glance |
| R-M7-4 | **Widget pós-release** (fora do caminho crítico do (e) — B2): quando entrar, casos próprios com IDs (cadência declarada, frame stale/offline âmbar, tap navega, zero comando) + dono/device nomeados (G5/G6 próprios) | PixelCraft (fatia própria pós-release) → casos verdes antes de qualquer alegação de widget |
| R-M7-5 | **D-1 (deploy)**: dedupe `(userConfigurationId, name)` obrigatório **antes** da migration SEN-44 em banco populado (provada só em descartável vazio) | ApexDev/PipelineForge → passo de deploy com contagem de duplicadas registrada; bloqueia **deploy**, não commit |
| R-M7-6 | **Enforcement/baselines**: workflows nunca rodados no GitHub (sem push); golden M4 fora do escopo do job `real-pg` (`ci.yml:202` só `realPgM2Proof`); JaCoCo fora do `verify` (0 hits) e sem re-medição M6/M7 (167 testes sem %); BT-1 do runbook (kill por árvore de PID) | PipelineForge/GitOps → na 1ª janela push/PR: jobs verdes + golden no escopo gated + `jacocoDevDebugUnitTestReport` no `verify` com ratchet nos baselines do M3; bloqueia alegar regressão contínua |
| R-M7-7 | **R4 release assinado e R5 instrumentado/API 36/device físico inalterados** (job `release` pronto e nunca despachado; `verify` sem emulador) | PipelineForge+E2EGuardian → dispatch de homologação + job instrumentado; bloqueiam só **(d)/(e)** |
| R-M7-8 | Residuais P3 das reviews F9B/F9E: F9-P3c/M7-R1 (catch de auth ecoa `authError.message` no 500 — ApexDev), corrida register×unregister sem mutex comum (M7-R4, PixelCraft), idempotência local só em memória (M7-R5, PixelCraft — persistir só o hash elimina o re-POST), rota `health`→Ajustes que não dispara p/ `actionState` reais (M7-R6 cosmético), IO-P3 helper de teste com `Thread.sleep` (PixelCraft/UnitTest) | Donos por item → hardening pós-M7; nenhum bloqueia smoke/commits |

Encerradas antes do M7 (não viram ressalva): perna export da R-M6-5 (§3), R-M5-1/AdvancedDto (cert. M6 §2), sync manual + mecanismo de readback (cert. M6).

## 5. Critérios de aceite propostos para a certificação final do M7 (DoD)

Para o veredito final (após o F9F), proponho exigir **todos**:

1. **S1 PASS em runtime**: app abre sem `google-services.json`, sem crash, Perfil›Notificações = “Indisponível” (dump), 0 POST push-token.
2. **S2 tallies a–f PASS** com contagens literais do backend descartável **e** linhas `MobileDevice` conferidas (1 ativa pós-registro; 0 extras na idempotência; rotação = 1 linha atualizada; delete antes dos dois logouts; 409-limit e 429 nomeados sem derrubar sessão).
3. **S3 PASS** num dos dois ramos exercitados **declarado** (com par → Dashboard+sessão; sem par → Login+prefill) com ΔPOST exato; **S4 PASS** (403 nomeado, 0 usuários criados no DB).
4. **S5**: não-configurado honesto provado em runtime (`configured:false` observável, 0 entregas afirmadas) **e** entrega real registrada como **N/A nomeado** (nunca PASS). Gate compartilhado/dedupe seguem provados por CT, não por este smoke.
5. **S6 PASS** (regressão curta incl. startup) e **S7 = N/A nomeado** (ou PASS apenas se o Guardian dispuser de injeção de sender que entregue de verdade ao device — simulação por intent manual não conta).
6. **Gates do recorte**: G1/G2/G6/G7/G8/G9 conforme §2 (contagens já reexecutadas pelo Sentinel; o smoke é a perna runtime que falta). G3/G5/R4/R5 seguem fora por R-M7-7 — a certificação final os carrega como ressalva (d)/(e), não como passivo do M7.

**Fatias de commit recomendadas (1 linha cada; execução do GitOps após a certificação):**

1. Backend Fase 0 + fan-out/hardening (schema/migration `MobileDevice`, push-token, `FcmPushService`, dispatcher, schemas + CTs/gated) — **sem** segredo FCM, sem D-1 (migration é tabela nova, sem risco de duplicados pré-existentes).
2. Android push client + tela de registro + build condicional (BoM/messaging/DataStore/plugin sob condição) — **`google-services.json` fora** (gitignored).
3. Docs/evidências (logs F9A/F9D, reviews F9B/F9E, smoke F9F textual + counts varridos, certificações M6/M7/prep).
4. (Opcional, fatia própria se o PipelineForge executar junto) CI: golden no escopo do job `real-pg` + JaCoCo no `verify` — não é porteira do commit do M7.

**Checklist mínimo de captura para o F9F** (para a certificação final não depender de re-smoke): tallies por rota com Δ por ação (padrão dos smokes anteriores), linhas `MobileDevice` antes/depois de cada pernada S2, dump de S1 (Notificações indisponíveis), destino observado de S3 declarado, contagem de usuários em S4, e os dois checks de existência (`smoke-m7-result.md` carimbado com caminho/linha ao ser incorporado).

---

*Fim da prep — nenhum veredito sobre o M7 é emitido aqui. A certificação final aguarda o smoke F9F (`smoke-m7-result.md`).*