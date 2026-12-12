# Certificação do Marco M6 (Perfil/Sessões/Segurança) — Certifier

**Data:** 2026-12-09 · **Branch:** `feat/android-native` (confirmada; HEAD `98f63f9` — lote M6 ainda não commitado) · **Natureza:** somente leitura; nenhum código alterado ou commit feito. Nenhuma credencial de produção ou `.env` real usado; segredo TOTP dos smokes nunca impresso em artefato (comparado por igualdade no harness).

**Fontes lidas:** `plano-app-nativo.md` §5.6/§5.7; `certificacao-m5-certifier.md` §3 (porteiras) e R-M5-1..7; `impl-m6-backend.md` (F8A + Apêndice F8K) + `review-m6backend-sentinel.md` (F8D); `impl-m6-telas-pixelcraft.md` (F8E + Apêndices F8G/F8J/F8L) + `review-m6telas-sentinel.md` (F8F), `review-m6fixes-sentinel.md` (F8H), `review-m6deltas-sentinel.md` (F8M); Apêndice F8B em `impl-m5-telas-pixelcraft.md:180+` + `review-advanceddto-sentinel.md` (F8C); `smoke-m6-result.md` (F8I), `resmoke-m6-result.md` (F8N); `impl-gitops-commits-m5.md` (F7S — fatia web A3 parada no gate1). Verificações próprias (somente leitura): leitura W-1 corrigida na raiz (`settings.tsx:357`); sync presente no app desde o M6 (`SyncApi.kt`, botão “Sincronizar agora”); menções a biometria/passkey são **só comentários de ausência** (zero superfície de UI — conferido linha a linha); registro: zero hits; zero `jacoco` no `android-ci.yml`.

**Números conferidos nas fontes:** web **744 passed + 12 skipped** (739 do F8A + 5 do F8K; focados auth 49/49 e 62/62 reexecutados pelo Sentinel F8D/F8M), `tsc` 0 erros; JVM Android **147/147** (109 do M5 +2 F8B +29 F8E +2 F8G +1 F8J +4 F8L; reexecuções frescas em F8F/F8H/F8M), lint 0 errors; smokes Guardian F8I (S1–S8 + regressão PASS, com ressalvas nomeadas) e F8N (R1/R2/R3 PASS).

## VEREDITO: CERTIFICADO COM RESSALVAS

**Escopo certificado:** Perfil e segurança ponta a ponta — dados pessoais com troca de e-mail exigindo senha atual (400/401/409 nomeados, sessão intacta em credencial errada), troca de senha com checklist factual e logout pós-aviso, 2FA completo (SETUP com QR+fallback textual, VERIFY sem enviar `secret` e **sem novo SETUP no retry**, DISABLE confirmado), sessões legíveis com semântica 400/404/501 distinguível e revogação nomeada (“esta sessão” protegida, “encerrar outras” com contagem), logout do dispositivo (default) × logout global (explícito, só após sucesso), **V9 fechado na fronteira** (caracterizado antes, 501 tipado depois), desamplificação do 401 de credencial (F8K+F8L: 1 POST, 0 refresh em runtime), Sincronizar manual entregue e readback AC com `pollNow`; **AdvancedDto fechado e provado em runtime** (R-M5-1 sai — §2); fix web A3+W-1 em código com teste de gate no mesmo diff.

**Fora do escopo certificado:** biometria de reabertura (fora do M6 por decisão registrada — sem casos A11/infra instrumentada, R5 aberto); registro de conta no app (fora — contrato não congelado como fatia própria); paridade **runtime** da página web de discover (leitura corrigida em código, zero prova de página nesta cadeia); passkey continua oculta (zero superfície — correto por D-11).

### Matriz critério → evidência (DoD M6 §5.6 + porteiras da cert. M5 §3)

| # | Critério | Situação | Evidência principal |
|---|---|---|---|
| 1 | Perfil: nome parcial sem senha; e-mail exige senha atual; 409 nomeado | **Atendido** | JVM (só-nome sem senha; sem senha = bloqueio local 0 POST; 409) + runtime S1 (1 PATCH 200) e S2a/b/c (divergiu sem senha = Δ0; errada = nomeado c/ sessão intacta; certa = 200). Nota documentada: após o sucesso a sessão do app encerra na sequência (`tokenVersion++` do freeze) e o relogin funcionou — comportamento do contrato, não defeito (R-M6-4) |
| 2 | Senha: checklist 12–128 factual; atual errada inline c/ sessão intacta; sucesso só encerra após aviso | **Atendido** | JVM + runtime S3 (curta = 0 POST + checklist; errada = 1 POST 400 inline, campos limpos; certa = aviso nomeado → login; relogin com a nova = Dashboard) |
| 3 | 2FA: SETUP (segredo cifrado pendente + QR/fallback), VERIFY sem `secret`, DISABLE confirmado | **Atendido** | Backend: SETUP caracterizado nesta fatia (cifrado `enc:v1:`, 409 sem persistir). Cliente: DTO de VERIFY sem campo `secret`; fallback textual sempre presente. Runtime S4: ciclo completo SETUP→VERIFY→login+TOTP→DISABLE com contagens |
| 4 | B-1: senha errada no 2FA **não** encerra a sessão | **Atendido** | F8F reprovou com prova no handler; F8G removeu o branch (CTs VERIFY/DISABLE sessão-intacta); F8H re-review aprovou + auditoria de irmãos; runtime F8I-S4b/f e F8N: 401 nomeado, sessão intacta no Perfil, retry possível |
| 5 | SetupReady preservado em falha de VERIFY (retry sem novo SETUP) | **Atendido** | F8I reprovou a cláusula (voltava a Idle); F8J guardou o pendente fora do estado editável + `errorMessage` no `SetupReady`; runtime F8N-R1: sequência `200 SETUP → 401 → 400 → 200 VERIFY` com **SETUP=1** e segredo idêntico nas duas falhas (igualdade no harness, sem imprimir o valor) |
| 6 | Desamplificação do 401 de credencial (F8K código + F8L teto) | **Atendido** | Backend: `error:"invalid_current_password"` só nos 4 ramos de credencial (status/message byte-idênticos; ausências em sessão-expirada/ausente provadas por CT). Cliente: peek ≤8KiB sem consumir/logar → skip sem refresh/replay/clear; teto estrutural `priorResponse` (máx. 1 replay/cadeia). Runtime F8N-R2: **Δ=1 POST, Δrefresh=0 nas 3 pernadas** (PATCH/VERIFY/DISABLE); R3 sessão morta: Δrefresh=1 terminal → login estável sem loop |
| 7 | Sessões legíveis + revogação nomeada; 400×404 distinguíveis; 501 nomeado (V9) | **Atendido** | V9: caracterização verde afirmando o 200-sem-revogar **antes** do fix → `501 session_revoke_unsupported` só nos handlers (registry intocado; refresh/logout-device fora do caminho, vizinhos verdes no F8D/F8M). Lista com selo “atual”, revogar-atual recusada local (0 DELETE), outra c/ confirmação = 1 DELETE (runtime S5), “encerrar outras” c/ contagem, 404 indistinguível escopado por usuário (CT + corpo sem jti/`token`), erro de lista não derruba o perfil (CT) |
| 8 | Logout do dispositivo (default) × sair de todos (explícito) | **Atendido** | Global: confirmação nomeada → servidor → `clearSession` só pós-sucesso (handler real Bearer+`tokenVersion` conferido no F8F); dispositivo: caminho M1 intacto (regressão F8I/F8N com `logout-device 200` ×1 e relogin). Cancelar global = 0 chamadas (CT) |
| 9 | AdvancedDto (ex-R-M5-1) | **Fechado** | F8B: `@EncodeDefault(ALWAYS)` seletivo nos 21 campos não-nulos (anuláveis fora; sem `encodeDefaults` global) + CT de fio fiel + decode N4 intacto + M3T-B1 preservado (F8C aprovou com sonda própria). **Runtime F8I-S8:** seed `"18:00"` → app recoloca `"17:30"` (default do DTO) → 1 POST 200 → GET **`"17:30"` persistido** (antes do F8B ficaria `"18:00"`). → leitura retroativa na §2 |
| 10 | Sincronizar manual (fecha a perna sync de R-M2-2) + readback AC `pollNow` (fecha o mecanismo de R-M2-5) | **Atendido** | Sync: trava de voo, 429 por `Retry-After`, detalhe do servidor; runtime S6 = exatamente 1 POST 200 com mensagem honesta do descartável. AC: `pollNow()` pós-POST (CT) + readback **confirmado em runtime** F8I-S7 (estável t+3s/t+7s, nunca falso-confirmado) — a contagem do poll **não é observável no fio** (fixture não loga `dashboard-status`) → evidência fica em CT+runtime-comportamental (R-M6-3) |
| 11 | Ausências deliberadas: passkey oculta; biometria e registro fora | **Atendido como decisão registrada** | Passkey: zero superfície de UI (menções são comentários de ausência — conferido). Biometria: fora do M6 (ver R-M6-1). Registro: fora (R-M6-2). Nenhuma das três é prometida em tela |
| 12 | Web A3+W-1 | **Parcial — código sim, runtime não** | A3 (URL) + W-1 (`json.devices` na raiz, `settings.tsx:357`) no mesmo diff do CT de gate `W-1 (F8A)` — gate1 satisfeito **sem bypass**, consolidando a fatia 2 parada do lote M5 (F7S). Auto-seleção legada da página preservada (pré-existente; o mobile nunca auto-seleciona). **Nenhuma prova runtime da página web** nesta cadeia → **R-M6-2**: paridade web do discover não é declarada |

### Gates (§5.8, recorte M6) e o que só o runtime provou

| Gate | Situação | Evidência |
|---|---|---|
| G1/G2 | **Atendido** | Web 744+12 + `tsc` 0 (focados auth 49/49 reexecutados no F8M); JVM 147/147 reexecutada três vezes pelo Sentinel; lint 0 errors; assemble+install nos smokes |
| G3/R4 + G5/R5 | **Inalterados** | Nenhum dispatch de release, nenhum instrumentado/API 36/físico na cadeia M6 (a ausência da biometria herda daqui) → R-M6-5 |
| G4 | **Parcial** | Contagens verdes dos dois lados; coverage % não re-medido no M6 (web segue a medição da Etapa-0; JaCoCo nativo segue o baseline do M3 sem tarefa no `verify`) → R-M6-5 |
| G6 | **Atendido no recorte** | F8I (S1–S8+regressão) + F8N (R1/R2/R3) com oráculos contados; Playwright web não reexecutado (mudança web = leitura do corpo + teste de gate) |
| G7 | **Atendido** | Segredo TOTP nunca impresso (igualdade no harness, screenshots omitidos com segredo em quadro), varreduras 0 hits, `peekBody` sem logar corpo |
| G8 | **Atendido** | F8K puramente aditivo (+15/−0; status/message idênticos; ausências provadas); V9 muda só o ramo unsupported (antes 200 mentiroso); W-1 corrige consumo sem tocar o handler |
| G9-M6 (sessão/credencial) | **Atendido no recorte** | Contagens de fio em runtime (Δ=1/0 refresh) + CTs MockWebServer de expiração (renova+repete 1×) e replay-que-para; o que **só** o runtime provou: retry sem novo SETUP, mensagem exata do corpo uma única vez, sessão morta → login sem loop. O que ficou em JVM/CT: expiração 2×/para, corpo ilegível→fluxo atual, estados internos de lista/perfil |

---

## 1. Ressalvas R-M6-* (dono e condição de saída)

| ID | Pendência | Dono → condição de saída / bloqueia |
|---|---|---|
| R-M6-1 | **Biometria de reabertura fora do M6**: sem contrato/servidor e sem infra instrumentada, os casos A11 (enrol, cancelar, fallback PIN/senha, gating 26–27 × 28+, lockout, morte de processo) não têm onde rodar — R5 segue aberto. Decisão registrada, não omissão: o M6 sai sem prometer fricção biométrica | PixelCraft+PipelineForge → volta pós-M6 **só** com job instrumentado (API 36/emulador+device) e os casos A11 verdes, **ou** sai do plano por escrito (decisão CPO registrada). Bloqueia só a alegação de biometria/(d) parcial, não o M6 |
| R-M6-2 | **Registro no app fora do M6** (sem tela; `register` segue só-API/web) e **paridade web do discover sem prova runtime** (leitura corrigida em código + CT de gate; auto-seleção legada preservada; página web nunca exercitada nesta cadeia) | ApexDev+PixelCraft → fatia própria nomeada (freeze do contrato mobile de registro (flag/409/senha<12) + tela) como próximo passo registrado; prova runtime web (E2EGuardian) quando a paridade web for declarada. Bloqueia só as duas declarações nomeadas |
| R-M6-3 | Evidência fina herdada (reclassificação do R-M5-7): `test-notification` em `200 success:false` segue **só em CT** (runtime exercitou o pré-check); contagem do `pollNow` de readback **não observável no fio** (fixture não loga `dashboard-status` — achado 4 do F8I; readback confirmado comportamentalmente); S5 do F8I com desvios (12 sessões acumuladas pelas sondas, wipe via “encerrar outras”, contagem literal aproximada = atual+curl; 404/501 de sessões provados em CT, N/A em runtime); **incidente ANR do F8N sem reprodução** (transitório registrado, sem veredito — nenhuma pernada foi executada durante o ANR); sessão do app encerra após troca de e-mail bem-sucedida (`tokenVersion++` do freeze; relogin funcionou — comportamento documentado, mensagem “Dados salvos” aparece antes da queda) | E2EGuardian → no smoke do M7: fixture com log de `dashboard-status`, conta com canal fictício inválido (200-falho em runtime), seed de sessões limpo p/ contagem literal; destino do ANR: reproduzir ou arquivar como transitório de emulador com 1 reabertura limpa registrada. Nenhum bloqueia o M6 |
| R-M6-4 | Backlog de telas herdado: R-1/R-2 do F7P (limpar erro por load concorrente; snackbar não repete p/ mesmo texto), M4T-4/5/6 (429 de export, CSV em memória, símbolo de moeda), resíduo SEN-13 (N8) e `Validation` heurístico da troca de senha (registrado no F8H) | PixelCraft → hardening nomeado pós-M6; todos honestos/degradáveis, nenhum bloqueia o M6 |
| R-M6-5 | **Enforcement e (d)/(e) inalterados**: workflows nunca rodados no GitHub (sem push); golden M4 fora do escopo do job `real-pg`; JaCoCo fora do `verify` (0 hits, conferido) e sem re-medição no M6; R4 release nunca despachado; R5 sem instrumentado/API 36/físico. **R-M4-1 (export `@Streaming`) segue aberto** — não tocado no M6 | PipelineForge/GitOps → na 1ª janela de push/PR: execução verde dos jobs + golden no escopo + JaCoCo no `verify` com ratchet; dispatch de homologação; job instrumentado. Export: causa raiz + re-smoke. Bloqueiam **(d)/(e)**, não o M6 |
| R-M6-6 | **D-1 segue de pé (deploy)**: dedupe `(userConfigurationId, name)` obrigatório antes da migration SEN-44 em banco populado (registrado no corpo do commit `10687b5` do lote M5; relembrado aqui porque o M6 não o altera) + BT-1 do runbook (kill por árvore de PID no teardown) | ApexDev/PipelineForge → passo de deploy/runbook, não do commit |

Herdadas encerradas nesta certificação: **R-M5-1/AdvancedDto** (fatia própria + runtime S8 — ver §2), **R-M2-2 na perna sync** (botão entregue e fumado no F8I-S6), **R-M2-5 no mecanismo** (`pollNow` pós-POST AC + reentrada; contagem no fio fica em R-M6-3), porteiras §3 do M5 (V9 caracterizado→501; sessões 400/404 distinguíveis; biometria fora por escrito com condição A11).

## 2. Leitura retroativa sobre o (d) do M3 (AdvancedDto)

A ressalva R-M5-1 **sai**. A fatia F8B (`@EncodeDefault(ALWAYS)` nos 21 campos, anuláveis fora, decode e M3T-B1 intactos — F8C aprovado com sonda própria) fechou o mecanismo, e o **runtime F8I-S8** provou o comportamento ponta a ponta: valor igual ao default do DTO (`"17:30"`) persistiu sobre o seed `"18:00"` no GET seguinte. Consequência registrada: **qualquer redeclaração de paridade (d) cobrindo a fidelidade de escrita do grupo `advanced` de Automações já pode ser feita sem a ressalva do irmão** — a certificação do M3 permanece válida no escopo que provou e o escopo viciado pelo defeito está sanado em código e em runtime.

## 3. Commits locais do M6 ao GitOps: quais fatias

**Liberados (locais, sem push/PR/release), por fatia:**

1. **Backend M6** — handlers de sessões (V9 501 em `[id].ts`/`index.ts`), códigos de credencial F8K (`profile.ts`/`2fa.ts`/`change-password.ts`, +15/−0) e testes (`sessionRevokeUnsupported` novo, `sessionsApi` +2, `twoFactorFlow` SETUP/DISABLE, `sessionRevocation` casos F8K).
2. **Web A3+W-1** — `settings.tsx` (URL A3 pendente do lote M5 + leitura W-1 na raiz) **com** o caso `W-1 (F8A)` em `devicesDiscoverContract.test.ts` no mesmo commit — gate1 satisfeito sem bypass; registra que consolida a fatia 2 parada do lote M5 (F7S, `impl-gitops-commits-m5.md`). A fatia web entra **neste lote M6**, como liberado no F8D.
3. **Android telas+fixes** — F8E/F8G/F8J/F8L (perfil/sessões/2FA/senha/logout global/sync/readback/`TokenAuthenticator`) + **AdvancedDto F8B** (liberado “no lote M6” pelo F8C) + testes até JVM 147.
4. **Docs/evidências** — logs F8A(+F8K)/F8E(+apêndices)/F8B, reviews F8C/F8D/F8F/F8H/F8M, smokes F8I/F8N textuais com counts varridos, certificações M5/M6 e o `impl-gitops-commits-m5.md` pendente.

Fora do commit: PNGs brutos dos smokes, `android/.kotlin/`, artefatos `build/`/`coverage/`, staging do PixelCraft, qualquer material com token/segredo TOTP. Condições: recompor por path (conferência: fatias acima na árvore, HEAD `98f63f9`, branch `feat/android-native`); hooks rodam em todas as fatias, **sem `--no-verify`** (a fatia web agora passa pelo gate1 pelo teste junto, como estava pendente desde o F7S).

## 4. Condições de entrada do M7 (plano §5.7)

**Liberado para abrir.** Nenhuma condição abaixo bloqueia a abertura do M7 — cada uma bloqueia apenas a promessa do próprio item:

- **Push (Fase 0/P0-12, fatia backend própria):** modelo `MobileDevice` + endpoints de registro/desregistro com posse fechada (B-10: token vinculado ao usuário autenticado, desregistro no logout) + dispatcher FCM. Só depois dessa fatia o push pode ser prometido; o MVP segue sem push (D-09).
- **Kiosk:** telefone primeiro como glance; tablet/wall-panel completo **só com device real ≥1h** (WakeLock correto, sem dreno anormal) — emulador não substitui essa evidência.
- **Widget:** fora do caminho crítico do release (pós-release opcional, B2) — quando entrar, casos próprios com IDs (cadência declarada, frame stale/offline âmbar, tap navega, zero comando) + dono e device/emulador nomeados.
- **Fatias nomeadas que não são M7:** registro no app (R-M6-2) e biometria (R-M6-1, condição A11/instrumentado) — têm dono e condição próprios; não viram escopo implícito do M7.

## 5. Assinatura

| Campo | Valor |
|---|---|
| Marco certificado | M6 (perfil/sessões/2FA/senha + V9 + desamplificação + sync/readback + AdvancedDto + web A3/W-1 em código), exclusões da §“Veredito” |
| Evidência-chave | Web 744+12 (auth focados 49/49), `tsc` 0; JVM 147/147, lint 0 errors; smokes F8I+F8N com contagens de fio (SETUP=1, Δ=1/0 refresh, sessão morta→login) |
| Parecer Certifier | **CERTIFICADO COM RESSALVAS** (R-M6-1..R-M6-6 e herdadas reclassificadas) |
| Commits GitOps | **Liberados** nas 4 fatias da §3 (locais, sem push/PR/release; web A3+W-1 consolida a fatia parada do F7S) |
| M7 | **Liberado para abrir** nas condições da §4 (push só após a Fase 0; kiosk ≥1h em device real; widget fora do (e)) |
| Assinatura/data | _Certifier — Analista de QA · 2026-12-09_ |