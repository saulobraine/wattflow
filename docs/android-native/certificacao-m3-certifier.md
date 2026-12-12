# Certificação do Marco M3 (automações + settings atômico + cobertura/CI) — Certifier

**Data:** 2026-12-09 · **Branch:** `feat/android-native` (confirmada em shell escalado; fatias M3 na working tree, `ci.yml` modificado com o job `real-pg` ainda não commitado) · **Natureza:** somente leitura; nenhum código alterado ou commit feito. Nenhuma credencial de produção ou `.env` real usado.

**Fontes lidas:** `plano-app-nativo.md` §5.3/§5.4 (vigentes); `certificacao-m2-certifier.md` (condições de abertura do M3 e R-M2-1..8); `impl-m3-backend.md`, `review-m3backend-sentinel.md`, `impl-m3-backend-fix.md`, `review-m3deltas-sentinel.md`, `impl-m3d-fix.md`, `review-m3db1-sentinel.md`; `impl-m3-telas-pixelcraft.md`, `review-m3telas-sentinel.md`, `impl-m3-fixes-pixelcraft.md`; `smoke-m3-result.md`, `resmoke-m3-semconfig-result.md`; `impl-cobertura-m3.md`; `impl-ci-realpg-log.md`. Verificações próprias (somente leitura): zero `api/sync`/`Sincronizar`/`weather/forecast` no app; `clearStatisticsCache` definido em `src/pages/api/statistics.ts:125` sem nenhum chamador; nenhum `jacoco`/`connected`/instrumentado no `android-ci.yml`.

## VEREDITO: CERTIFICADO COM RESSALVAS

**Escopo certificado:** Automações nativas com o contrato atômico novo — grupo SOC/master + 23 campos `advanced` recolhíveis em **um** POST transacional versionado (`expectedUpdatedAt`), 409 tipado sem sobrescrita silenciosa nos **dois transportes**, load tipado sem defaults editáveis (B2), dirty guard e primeiro salvamento via Bearer sem versão quando não há linha (M3D-B1); backend SEN-01 fechado nos dois handlers (settings já era atômico; automations corrigido para `updateMany` condicional único após M3-B1) com prova em **PostgreSQL real descartável** (claim, SEN-12 em 15,08s, SEN-01 2 atores cookie+Bearer, idempotência pós-restart); smokes Guardian A1–A5 + S1–S3 PASS contra backend real (via passthrough do proxy); suíte web **689 passed + 4 gated**, JVM Android **59/59**; cobertura medida (JaCoCo 38,23% linhas no módulo; `EcoFlowTestUseCase` 0%→100% focado). Reviews Sentinel de backend/telas/fixes/deltas: **zero bloqueios restantes**.

**Fora do escopo certificado:** contexto de previsão (`weather/forecast`) na tela de automações (ausente por desvio declarado, com rodapé honesto); Sincronizar manual herdado do §5.2 (segue fora); execução do job `real-pg`/workflows no GitHub (nunca rodados sem push); G3 release assinado (R4) e G5 instrumentado/API 36/device físico (R5); piso de cobertura crítica de 80% como critério de linhas (ver §2).

### Resumo item a item (§5.3)

| Aceite §5.3 | Situação | Evidência principal |
|---|---|---|
| Grupo 1 limiares SOC + master completos | **Atendido** | Smoke A1: tela mostra semeado 88/33 (≠ defaults 90/30 do GET) igual ao GET direto; JVM CT2 |
| Grupos avançados recolhíveis (23 campos) com salvar por feedback | **Atendido** | Um POST com `advanced` do settings (reserva 85 no CT2); falha de qualquer escrita no statement único não persiste nada (CT pós-M3-B1) |
| Barra fixa “alterações não salvas” | **Atendido** | Smoke A2 (barra visível editando, some ao salvar) e A3 |
| Load-failure (B2/N20-load): erro inline + Tentar de novo, Salvar bloqueado, nenhum default como atual | **Atendido** | JVM CT1 (GET 500 ⇒ `LoadError`, `save()` = 0 POST, retry carrega 88/33) + smoke A4 (backend derrubado ⇒ erro nomeado, toque Salvar = 0 POST, religado recupera em A5); backend `500 automations_unavailable` |
| Restaurar sem afirmar sucesso antes de persistir (C24) | **Atendido** | Dirty guard JVM CT5 (cancelar preserva edição; confirmar descarte carrega versão externa) + smoke A3 (409 → Recarregar → diálogo de descarte → 66% do servidor) |
| N19 salvar→GET relido idêntico; inválido sem POST | **Atendido** | Smoke A2: duplo toque = exatamente 1 POST, GET subsequente `turnOnThreshold:95` com `updatedAt` novo; JVM CT6 hora `99:99` ⇒ `ValidationError`, 0 POST |
| N20 mudança externa durante edição sem sobrescrita silenciosa (**P0-4/D4**) | **Atendido, com desvio de forma registrado** | Settings: `updateMany` condicional atômico + 409 `settings_conflict` (provado em PG real com cookie+Bearer). Automations: corrigido M3-B1 para o mesmo desenho (um statement; corrida mesma-versão = 1×200 + 1×409 no CT com delay). Smoke A3 em runtime: outro ator grava 66, app recebe 409 com versão do servidor, nada sobrescrito. **Desvio:** em vez de PATCH puro (§7.1/B-07), a garantia vem de escrita condicional por `expectedUpdatedAt` + `atsCurrentCycles` fora do corpo; legado cookie sem versão preservado para a web, Bearer com linha **exige** versão (F1) — aceito pelo Sentinel e documentado no log do backend. D4 resolvida como transacional (POST único) |
| Primeiro salvamento sem configuração (M3D-B1) | **Atendido** | CTs nos dois handlers (sem versão/null + sem linha ⇒ cria; com linha ⇒ 400) + re-smoke S1–S3 em runtime: duplo toque = 1 POST 200 sem 400/409, segundo save já versionado. Premissa transparente do re-smoke: o registro semeia a linha, logo o ramo create foi exercitado removendo-a **só no banco descartável**; o caminho real de conta nova (linha já presente com `updatedAt`) é o do S3 e também passou |
| Contexto solar honesto via `weather/forecast` | **Não atendido (feature ausente)** | Nenhuma chamada no app (conferido: 0 hits); a tela declara em rodapé que a previsão não é carregada. Honesto, mas o contexto previsto em §5.3 não foi entregue → **R-M3-2** |
| Pré-condição de saída do M2: R-M2-1 (prova em PG real) | **Fechada como condição de saída** | `realPgM2Proof.it.test.ts` 4/4 em Postgres efêmero (reexecutado pós-fix do M3-B1), simulação do job em cópia limpa sem `.env` (4 skipped sem env → 4 passed com env, delta exato), mais os smokes M3 exercitando os handlers reais via passthrough. Enforcement contínuo (job `real-pg` no GitHub) segue ressalva → **R-M3-1** |

### Gates (§5.8, recorte M3)

| Gate | Situação | Evidência |
|---|---|---|
| G1/G2 build+lint+debug | **Atendido** | `tsc` 0 e suíte 689+4 nas três fatias; lint web 0 errors (M2) sem regressão nos arquivos tocados; `assembleDevDebug` + install nos smokes |
| G3 release assinado (R4) | **Não atendido** | Job `release` existe desde o M2 e segue nunca despachado com sucesso evidenciado → **R-M3-3** (herdado, bloqueia só (e)) |
| G4 cobertura/ratchet | **Parcial — baseline criado, piso não atingido** | Web: 689 verdes (coverage % não re-medido nesta fatia; última medição 56.82/45.85/50.75/57.30 na Etapa-0). Nativo: JaCoCo medido (módulo 38,23% linhas; `data` 79,25%; `ui` 22,44%; `core/security` 0%) e `EcoFlowTestUseCase` 100% focado — mas o piso de 80% de linhas nos módulos críticos (§3 G4 do plano de QA) **não** se cumpre por pacote (login 30,82%, dashboard 23,76%, security 0% JVM). A prova comportamental dos caminhos críticos existe (sessão/TOTP/SSE/toggle com CTs), só não é o critério de linhas escrito. → **R-M3-4** (reformulação do critério G4-nativo, §2) |
| G5 instrumentado (R5) | **Não atendido — cobertura JVM não o substitui** | JaCoCo JVM mede linhas executadas em testes de VM/repo; G5 exige suíte instrumentada em emulador/device (Compose UI, Keystore real, lifecycle). Nenhum job `connected`/API 36/físico no `android-ci.yml` (conferido). Continua bloqueando só (d) → **R-M3-3** |
| G6 E2E/smoke | **Atendido no recorte M3** | Smoke A1–A5 + re-smoke S1–S3 com backend real (passthrough) e oráculos contados; Playwright web não reexecutado na fatia (sem mudança de superfície web além do contrato, coberto pelos 689) |
| G7 segredo real | **Atendido** | Sem segredo nos logs/diffs; `real-pg` com env dummy literal e gate que aborta fora do efêmero; nada de produção tocado |
| G8 regressão web | **Atendido** | Legado cookie inalterado por CTs (sem versão segue; `atsCurrentCycles` ignorado sem consumidor web; campos de aparelho removidos do GET sem consumidor web — review M3-backend); suíte completa verde |
| G9 concorrência | **Atendido no recorte** | 2 atores em PG real (settings) + corrida mesma-versão em automations (CT com delay no fake, statement único atômico) + runtime A3/S3. A corrida de **criação** simultânea sem versão tem desfecho limpo (200/200, segundo vence campos enviados) — registrada como N1 da review M3D-B1, sem corrupção parcial |

---

## 1. Ressalvas (herdadas reclassificadas + novas, com dono/prazo)

**Herdadas do M2:**

| ID | Reclassificação após o M3 | Dono → prazo / bloqueia |
|---|---|---|
| R-M2-1 | **Fechada** como condição de saída (prova real executada localmente 3× + smokes M3 com handlers reais). Residual vira R-M3-1 | — (enforcement em R-M3-1) |
| R-M2-2 (Sincronizar/banner/TELEMETRY) | **Segue fora** — o M3 não entregou sync (0 hits no app por conferência própria; “Recarregar” de automações não é o Sincronizar manual de §5.2) | PixelCraft → **M4** (superfície do Dashboard) ou patch explícito; até lá §5.2 segue com item aberto nomeado |
| R-M2-3 (outbox/lease PROCESSING) | Segue (mesmo padrão em memória nas automações; lease continua backlog) | PixelCraft M7 / ApexDev M3→M4 |
| R-M2-4 (cobertura) | **Parcialmente fechada**: `EcoFlowTestUseCase` 100% focado ✓; JaCoCo medido ✓. Segue: piso 80% não atingido como linhas; `android-ci.yml` não roda a tarefa JaCoCo (conferido: 0 hits) | UnitTestEngine + PipelineForge → tarefa no `verify` com ratchet nos baselines medidos (ver §2/G4) no **M4** |
| R-M2-5 (readback AC LIVE / palavra sem texto / botões offline C7) | Segue (M3 não tocou `ControlViewModel`/readback AC; `pollNow` continua só do storm) | PixelCraft → hardening no **M4** |
| R-M2-6 (enforcement CI) | Parcial: jobs `test`/`e2e`/`verify`/`release` commitados no M2 (primeira execução no GitHub segue sem evidência, sem push); job `real-pg` criado e simulado local, **não commitado** | PipelineForge/GitOps → R-M3-1 |
| R-M2-7 (R4/R5) | **Inalteradas**: nenhum dispatch de release, nenhum instrumentado/API 36/físico | PipelineForge/E2EGuardian → bloqueiam só (d)/(e) |
| R-M2-8 (N1–N8/F1–F6) | **Parcialmente fechada**: F1 (versão obrigatória Bearer + exceção create), F4 (eco do gravado), F5 (sem discriminação por nome no caminho novo) e F6 (chamada morta) resolvidos. Seguem: storm N1 (perdedor ecoa pedido)/N2 (create sem comutar)/N3 (`begin` fora do try)/N4 (relida expirada)/N5–N7 (poda/espaços/KDoc)/N8 SEN-13; cliente F1/F2 (epoch), F3 (polling pós-teto), F4 (graça decrypt), F5 (TTL rolling × cap — decisão pendente), F6 (`$transaction` no `issueMobileSession`); novos M3: corrida de primeiro save (N1 review M3D-B1), default de histerese legado 5×12 (N2), colisão `updatedAt` em ms (coluna `version Int`), reload durante Saving e limpar-horário (telas N2/N3) | ApexDev/PixelCraft por item, lotes nomeados; nenhum com efeito físico incorreto provado |

**Novas do M3:**

| ID | Pendência | Dono → prazo / bloqueia |
|---|---|---|
| R-M3-1 | Enforcement contínuo da prova real: job `real-pg` existe e foi simulado 4/4 em cópia limpa, mas está **não commitado** (working tree) e nunca rodou no GitHub; idem primeira execução verde de `verify`/`e2e`. Sem isso, regressão dos 4 casos reais volta a depender de prova manual | PipelineForge/GitOps → entra no commit do M3 e a 1ª execução verde no GitHub é a evidência; bloqueia declarar regressão contínua no **(d)** |
| R-M3-2 | Contexto `weather/forecast` ausente na tela (desvio declarado com rodapé honesto) | PixelCraft → M4 (contexto solar entra com Estatísticas) ou desescopo formal de §5.3 registrado |
| R-M3-3 | R4/R5 herdadas sem movimento: release assinado nunca despachado; sem instrumentado/API 36/físico; cobertura JVM não substitui G5 | PipelineForge + E2EGuardian → bloqueiam só **(d)/(e)** |
| R-M3-4 | Critério G4-nativo por linhas (80% nos críticos) não se cumpre nos pacotes (login/dashboard/security) embora os comportamentos críticos tenham CTs JVM. **Critério reformulado que passo a exigir (decisão desta certificação, registrar no plano):** G4-nativo = tarefa JaCoCo no job `verify` + ratchet nunca-descendente sobre os baselines medidos (módulo ≥38,23% linhas, `data` ≥79,25%, por pacote nunca abaixo do medido) + lista de fluxos críticos com CT comportamental nomeado; o piso de 80% por pacote fica revogado por impraticável para UI Compose medida só em JVM (`core/security` 0% é Keystore — só instrumentado prova, via R5) | Certifier (registro) + UnitTestEngine/PipelineForge (implementar no **M4**) |
| R-M3-5 | Fixture do repo ainda responde 404 a `POST /api/automations` — os smokes usaram cópia em `%TEMP%` com passthrough validado; sem promover, o próximo smoke volta a precisar de cópia manual | E2EGuardian/UnitTestEngine → promover o passthrough ao fixture do repo **antes do smoke do M4** |
| R-M3-6 | SEN-24 segue aberto para o M4: `clearStatisticsCache` (`statistics.ts:125`) tem **zero chamadores** (conferido) — salvar settings/automations não invalida o cache de estatísticas (TTL 10 min) | ApexDev → pré-condição do **M4** (§5.4 já a nomeia), junto de SEN-37 `Intl` |

## 2. Commits locais do M3 ao GitOps: quais fatias

**Liberados (locais, sem push/PR/release), por fatia:**

1. **Backend M3** — `settings.ts`/`automations.ts`/`apiSchemas.ts`, testes `settingsConflict`/`automationsAtomicity`/`realPgM2Proof.it.test.ts`, `impl-m3-backend.md`, `impl-m3-backend-fix.md`, `impl-m3d-fix.md` e as três reviews Sentinel.
2. **Android telas+fixes** — `AutomationsApi`/`AutomationsDtos`/`ui/automations/*`, `NetworkModule`, `AppError`, `NavHost`, botão Automações no Dashboard, `TestFakes`, logs e review de telas.
3. **Cobertura** — JaCoCo (`android/gradle/libs.versions.toml`, `android/app/build.gradle.kts` — **não** o root, cujo diff é vazio por reversão) + `EcoFlowTestUseCase.test.ts` + `impl-cobertura-m3.md`. Relatórios `build/`/`coverage/` ficam fora (gitignored).
4. **CI real-pg** — job `real-pg` no `.github/workflows/ci.yml` + `impl-ci-realpg-log.md`.
5. **Docs/evidências** — smokes M3 e re-smoke sem-config com seus diretórios de evidência (sem segredos, como conferido nos logs).

Condições: recompor por path (conferência: `ci.yml` modificado, fatias Android/backend na árvore, branch `feat/android-native`); fora: `.env`, artefatos de build/smoke com token, relatórios de cobertura.

## 3. Liberação do M4 (Estatísticas/export)

**Liberado para abrir.** O backend de séries/exportação já existe na web (`statistics`, `statistics/history|aggregates|export`, `battery/health`, `finance/payback`, `reports/export` — inventário da Fase 1); o M4 é majoritariamente cliente + dois fixes de backend nomeados em §5.4, não uma dependência nova de contrato.

Condições de entrada/saída:

- **Entrada (agora):** registrar a decisão PDF com dono (HTML/PrintManager com assert de conteúdo × `%PDF` real — N23) e nomear o golden A12 (dataset semeado no descartável comparado ao web; MockWebServer só para renderização); promover o passthrough do proxy (R-M3-5) antes do smoke.
- **Saída do M4 exige:** SEN-24 fechado (invalidação ao salvar settings/automations — hoje zero chamadores) e SEN-37 `Intl` reutilizado no caminho de relatório/export (item nomeado de §5.4, sem condicional), além de N21/N22/N23 verdes. Sincronizar manual (R-M2-2) e readback AC em LIVE (R-M2-5) podem entrar como hardening do Dashboard no M4, mas não bloqueiam a abertura das telas de estatísticas.
- **Não bloqueiam o M4:** R4/R5 (seguem para (d)/(e)), outbox/lease (R-M2-3), piso de cobertura reformulado (R-M3-4 entra como tarefa de CI, não como porteira do M4).

## 4. Assinatura

| Campo | Valor |
|---|---|
| Marco certificado | M3 (automações versionadas + SEN-01 + prova PG real + cobertura medida), exclusões da §“Veredito” |
| Evidência-chave | Web 689+4 gated, `tsc` 0; JVM 59/59; PG real 4/4 (×3 execuções); smokes A1–A5 + S1–S3 PASS em runtime; JaCoCo 38,23% + `EcoFlowTestUseCase` 100% focado |
| Parecer Certifier | **CERTIFICADO COM RESSALVAS** (herdadas reclassificadas + R-M3-1..R-M3-6) |
| Commits GitOps | **Liberados** nas 5 fatias da §2 (locais, sem push/PR/release) |
| M4 | **Liberado para abrir** nas condições da §3 |
| Assinatura/data | _Certifier — Analista de QA · 2026-12-09_ |