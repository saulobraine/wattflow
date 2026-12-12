# Certificação do Marco M4 (estatísticas/export) — Certifier

**Data:** 2026-12-09 · **Branch:** `feat/android-native` (confirmada em shell escalado; fatias M4 na working tree) · **Natureza:** somente leitura; nenhum código alterado ou commit feito. Nenhuma credencial de produção ou `.env` real usado; banco do incidente F6A (#1) não inspecionado, por regra e por escopo.

**Fontes lidas:** `plano-app-nativo.md` §5.4/§5.5; `certificacao-m3-certifier.md` (condições do M4, R-M3-4/5/6, herdadas R-M2-2/5); `impl-m4-backend.md` (incl. §10/F6E), `review-m4backend-sentinel.md` (F6C), `review-m4delta-sentinel.md` (F6G); `impl-m4-telas-pixelcraft.md` (incl. Apêndice F6H), `review-m4telas-sentinel.md` (F6F), `review-m4telasdelta-sentinel.md` (F6J); `impl-fixture-passthrough-log.md`, `review-passthrough-sentinel.md` (F6B); `smoke-m4-result.md`. Verificações próprias (somente leitura): clears SEN-24 presentes nos dois handlers (`settings.ts:1028-1029`, `automations.ts:187-188,288-289`); `upstreamWrites` no fixture do repo (`android-proxy.mjs:47`); zero `api/sync`/`weather/forecast` no app; `pollNow()` só no storm (`ControlViewModel.kt:392`); zero `jacoco` no `android-ci.yml`.

**Números conferidos nas fontes (não copiados):** web focados **47/47**, suíte **700 passed + 11 gated skipped**, `tsc` 0 erros (log §10, reexecutados pelo Sentinel F6G); golden **7/7 em duas execuções** pelo ApexDev e **7/7 ×2** em container próprio do Sentinel (F6C/F6G); JVM Android **78/78** (reexecução fresca do Sentinel F6J), `lintDevDebug` **0 errors**.

## VEREDITO: CERTIFICADO COM RESSALVAS

**Escopo certificado:** SEN-24 fechado (invalidação de statistics **e** payback após escrita confirmada em settings/automations, nunca em 400/409/500); SEN-37 com instância Intl única/cache por serviço sem mudança de formato; N21 com os 5 ranges travados por valores no golden A12; N22 com BOM/injeção travados por teste nos dois CSVs; N23 com decisão PDF registrada e cliente honesto (HTML do servidor → WebView/PrintManager local, nunca “PDF do servidor”); golden A12 determinístico reproduzido por executor independente; telas com estados honestos (loading rotulado, empty≠erro, stale rotulado, 429 com janela, 401→login), export CSV com exatamente 1 GET/toque e share via FileProvider mínimo, nulo nunca virando zero fabricado inclusive no Canvas; fixture do repo com passthrough promovido e modos sintéticos intactos.

**Fora do escopo certificado / com defeito aberto:** leitura intermitente do export no app (S5/S6 do smoke: backend 200 em todos os toques, cliente falhou 3/4 e 4/5 vezes antes de suceder no retry manual — **R-M4-1**, bloqueia declarar paridade (d), não o commit); regressão contínua do golden e dos workflows no GitHub (nunca rodados sem push); G3/R4 e G5/R5 inalterados; Sincronizar manual e readback AC em LIVE herdados seguem fora.

### Matriz critério → evidência (DoD M4 da missão)

| # | Critério | Situação | Evidência principal |
|---|---|---|---|
| 1 | SEN-24: invalidação após escrita, nunca em 400/409; payback incluso via settings+automations | **Atendido** | Clears só pós-escrita nos dois handlers (conferidos acima; tabela de caminhos do F6C: versionado, legado/create-lazy limpam; 400/409/500 não). CTs `statisticsInvalidation` 6/6: settings 200→MISS, 409→HIT mantido, automations 200→MISS, automations com tarifa→payback MISS e 409→payback HIT (N2/F6E). Direção segura: clears são `Map.clear()` globais (invalidam todos; custo de recompute, nunca dado velho) — resíduo N1 → R-M4-5 |
| 2a | SEN-37: Intl reutilizada, formato idêntico | **Atendido** | Constantes de módulo nos 3 serviços + cache por fuso/opções no OpenMeteo (opções inalteradas); CTs com spy ≤1 construção e valor determinístico (`09/12/2026 12:30:45`). Resíduo pré-existente: 3 `toLocaleTimeString("pt-BR")` **sem** `timeZone` em `statistics.ts:600,1017,1053` (rótulos dependem do TZ do processo) → R-M4-5 |
| 2b | N21: ranges = enums do backend, com valores | **Atendido** | Backend já expunha os 5 ranges; golden trava série+totais numéricos de cada um; cliente usa só os enums reais (chips = 5 ranges do history; CSV/PDF fora do enum = 0 chamadas por construção, CT provado) |
| 2c | N22: CSV BOM + formula-injection travados | **Atendido** | Backend já sanitizava (BOM + prefixo `'` em `=/+/-/@`); CTs novos com célula `=HYPERLINK(...)` nos dois exportadores + asserts `charCodeAt(0)===0xFEFF` e byte-a-byte no golden (3 CSVs) |
| 2d | N23: PDF honesto com assert concreto | **Atendido (HTML/PrintManager)** | Decisão registrada (servidor segue `text/html`, `reports/export.ts:125-127`); cliente declara “PDF gerado localmente” em texto, WebView sem JS/arquivo, `PrintManager`; CT JVM assevera título/período do HTML capturado (total RR$ travado no golden do backend — o CT do cliente não assevera o total: resíduo menor em R-M4-3). Smoke S6: preview real “Page 1 of 1” após retries (ver R-M4-1) |
| 3 | Golden A12 determinístico reproduzível por terceiro | **Atendido** | Seed PRNG 42 (1681 logs/370 diários/72 horários), relógio congelado exato, CSVs byte-exatos, timestamps **reais** pós-G2 (529 conferidos; único volatile restante: `lastForecastCheckAt`, legítimo). Reproduzido 7/7 ×2 pelo ApexDev e 7/7 ×2 em container independente do Sentinel (F6C e F6G). **Porém** o golden é gated e o job `real-pg` do CI roda só `realPgM2Proof.it.test.ts` — sem push/PR, nada disso roda no GitHub → R-M4-2 |
| 4a | Telas: estados honestos | **Atendido** | Loading rotulado sem spinner infinito; Empty≠Error (CT JVM; runtime S3 = N/A documentado no seed — o ramo vazio não foi exercitado no emulador); Stale offline rotulado com banner (smoke S4: contadores congelados, zero POST); 429 com janela nos dois lados (JVM; runtime S7 = N/A via fixture por desenho) |
| 4b | Export CSV: 1 GET c/ BOM + share | **Atendido com defeito** | 1 GET/toque sempre (backend +1 por toque), BOM `ef bb bf`, share `ACTION_SEND` via FileProvider `cacheDir/exports/` sem permissão ampla. **Defeito:** leitura `@Streaming` intermitente no cliente (`.bytes()`/`.string()` lançam com backend 200) — S5 3 falhas→sucesso no 4º toque; S6 4→sucesso no 5º. Erro é honesto e retry manual funciona, mas a taxa de falha observada reprova confiabilidade → **R-M4-1** |
| 4c | PDF local declarado | **Atendido** | Texto explícito nos três pontos da tela; nunca afirma PDF do servidor (review F6F §3 conferido) |
| 4d | Null nunca zero fabricado (incl. Canvas F6H) | **Atendido** | `runsOf` quebra a série entre nulos consecutivos + ponto isolado como círculo (M4T-3 fechado no F6J); cards/formatadores com `—`/“indisponível”. Resíduo D-P3b: `contentDescription` anuncia “pico solar 0 W” com série toda nula → R-M4-3 |
| 5 | Fixture passthrough no repo, modos sintéticos intactos (R-M3-5) | **Atendido** | Diff +10/−0 no fixture do repo (reads aggregates/export/reports; writes só `POST automations/settings` antes da gate sintética); probes ponta-a-ponta com proxy do repo (criação sem-config 200, save 200, stale 409, exports 200, sem-auth 401 do backend, negativos 404, modos success/failure/rate-limit intactos); review F6B por leitura integral + `node --check`. GET settings segue sintético (assimetria declarada, só POST é passthrough) |
| — | Regressão Dashboard/controles (S8) | **Atendido com observação** | LIVE→Polling 87%/910W/360W via fixture, AC = exatamente 1 POST `Controle sintético #1`, logout sem restore zumbi após force-stop. Observação: rótulo do storm não virou em 3s durante readback AC pendente (mesma família R-M2-5) |

**Gates (§5.8, recorte M4):** G1/G2 **atendidos** (build/lint/tsc web; assemble+install nos smokes). G3/R4 e G5/R5 **não atendidos** (inalterados; ver R-M4-2). G4 **parcial**: web 700 verdes sem re-medição de % na fatia; JaCoCo existe local (38,23%) sem tarefa no `verify` (R-M3-4 segue). G6 **atendido no recorte** (smoke S1–S8 com N/A documentados S3/S7 + ressalva S5/S6; Playwright web não reexecutado na fatia, sem mudança de superfície além do contrato coberto pelos 700). G7 **atendido** (gate redigido, env dummy, nenhum segredo nos artefatos). G8 **atendido** (mudanças aditivas; clears só somam; legado web intacto por CTs). G9 **atendido no recorte** (invalidação provada por CTs MISS/HIT nos dois transportes/caminhos; runtime de concorrência continua o do M3).

---

## 1. Ressalvas R-M4-* (dono e condição de saída)

| ID | Pendência | Dono → condição de saída / bloqueia |
|---|---|---|
| R-M4-1 | **Export intermitente no cliente**: `@Streaming` + `.bytes()`/`.string()` falham com backend 200 (S5: 3/4; S6: 4/5; sucesso só no retry manual). Hipóteses do Guardian: cadeia OkHttp/converter sobre `ResponseBody` (não investigada na fatia). JVM usa fake que devolve bytes direto — por isso não pegou | ApexDev (cadeia de rede/converter) + PixelCraft (leitura) → causa raiz + re-smoke S5/S6 com 1 toque = sucesso repetido; **bloqueia declarar paridade (d) do export**, não o commit do M4 (falha é honesta, sem duplicidade — GETs idempotentes, 1/toque) |
| R-M4-2 | **Enforcement contínuo pendente** (herda R-M3-1): job `real-pg` commitado no M3, mas **nenhum workflow já rodou no GitHub** (sem push); o job roda só `realPgM2Proof.it.test.ts` — o **golden M4 ficou fora do escopo** do job gated; `verify` não roda JaCoCo. R4 (dispatch de release com secrets) e R5 (instrumentado/API 36/físico) inalterados | PipelineForge/GitOps → push/PR quando autorizado: 1ª execução verde de `test`+`e2e`+`real-pg`(+golden no escopo)+`verify`; dispatch de release; job instrumentado. Bloqueia **(d)/(e)**, não o M4 |
| R-M4-3 | Telas M4 residuais: M4T-4 (429 de export não espelha `rateLimitedUntilMs` no `Loaded` — contagem só após novo load), M4T-5 (CSV inteiro em memória via `.bytes()`; `year` grande pede stream p/ arquivo), M4T-6 (moeda forçada R$ vs `currencySymbol` do servidor), D-P3a (pendente consumido ao bater na janela 429 — toque se perde na janela voo+toque+429), D-P3b (`contentDescription` “pico 0 W” em série toda nula) | PixelCraft → hardening **M5**; nenhum bloqueia o M4 (todos honestos/degradáveis) |
| R-M4-4 | Herdadas de telas/dashboard: **R-M2-2 Sincronizar manual segue fora** (0 hits no app; “Recarregar” não é sync) e **R-M2-5 readback AC em LIVE segue não-confirmando** (`pollNow()` só tem callsite no storm — conferido; S8: rótulo do storm não vira durante readback AC pendente). Entram como hardening do Dashboard | PixelCraft → fatia de hardening junto do **M5** (mesma superfície); até lá §5.2 segue com item aberto nomeado |
| R-M4-5 | Backend residuais do F6C/F6G: N1 clears globais `Map.clear()` (seguro; trocar por `delete(userId)` em escala), N3 `toLocaleTimeString` sem `timeZone` em `statistics.ts:600,1017,1053` (comportamento depende do TZ do servidor — o golden pina TZ só no teste), N4 CTs de legado/400/500 da invalidação, N5 `formatterCache` sem teto, N6 TZ pelo runner em vez de `process.env.TZ` no teste | ApexDev/UnitTestEngine → lotes no **M5**; N3 merece atenção antes de qualquer mudança de TZ de servidor |
| R-M4-6 | **Runbook do incidente F6A #1** (db push ignorando env de shell e sincronizando o banco do `.env` do repo): conduta julgada aceitável pelo Sentinel F6B (detecção+parada+transparência, sem evidência de escrita de dados além do sync; identidade não inspecionada por regra). A mitigação recomendada (proibir push com `.env` presente; caminho `migrate diff`→`psql`; pre-flight com host/banco redigidos vs allowlist) foi **adotada** nos smokes/golden seguintes (pre-flight registrado no smoke M4), mas ainda não está escrita como runbook permanente | E2EGuardian/PipelineForge → escrever no `android/README.md`/doc de E2E **antes do smoke do M5**; o caminho seguro já é o praticado (G1/F6G) |

Herdadas encerradas nesta certificação: **R-M3-5** (fixture promovido — critério 5), **R-M3-6/SEN-24** (critério 1, incluindo payback via automations do N2/F6E), **R-M2-7/R4** apenas como bloqueio de (d)/(e) (não fechada).

## 2. Commits locais do M4 ao GitOps: quais fatias

**Liberados (locais, sem push/PR/release), por fatia:**

1. **Backend M4** — 6 arquivos de produção (SEN-24 nos dois handlers, Intl nos 4 serviços), testes (`statisticsInvalidation`, `m4CsvIntl`, `m4Golden.it.test.ts` + 15 fixtures), `impl-m4-backend.md` (§§1–10, snippet G1 já seguro) e reviews F6C/F6G.
2. **Android telas+fixes** — `StatisticsApi`/`StatisticsDtos`/`StatisticsRepository`/`ui/statistics/*`/`file_paths.xml`, integração (manifest/NavHost/NetworkModule/Dashboard/TestFakes), testes (JVM 78), `impl-m4-telas-pixelcraft.md` (com Apêndice F6H) e reviews F6F/F6J.
3. **Fixture** — passthrough no `e2e/fixtures/android-proxy.mjs` (+log F6A, review F6B e evidência `counts.txt`).
4. **Docs/evidências** — `smoke-m4-result.md` + evidências do smoke (sem segredos).

Condições: recompor por path (conferência: fatias acima na árvore, branch `feat/android-native`); **fora** do commit: diretório untracked `android/.kotlin/` (cache — observado no status, excluir), artefatos `build/`/`coverage/`, `.env`/keystores/qualquer material de smoke com token. Nenhuma fatia de CI muda no M4 (o job `real-pg` é do M3) — estender seu escopo ao golden entra por R-M4-2, não como porteira deste commit.

## 3. Condições de entrada do M5 (settings BYOK mascarado + dispositivos)

**Liberado para abrir** a fatia de backend/caracterização do M5, com as porteiras que a evidência sustenta:

- **P0-4 já verde** (M3): escrita de settings segue por escrita condicional versionada — o contrato vigente para o M5 é esse (Bearer com linha exige `expectedUpdatedAt`; sem linha cria — M3D-B1), não PATCH puro; telas M5 devem sempre enviar a versão lida e tratar 409/`version_required` como estados nomeados. `clearStatisticsCache`/`clearPaybackCache` já são chamados nos saves (M4), então as telas econômicas do M5 nascem consistentes.
- **Antes de qualquer tela de escrita M5:** CTs de caracterização de `test-notification` (hoje sem cobertura comprovada) e do `POST /api/devices/discover` (rota real; decidir fixture: promover passthrough sintético×real no proxy — hoje só automations/settings têm escrita promovida, conferido no fixture) — mesma régua de caracterização prévia do M2/M3.
- **Runbook F6B (R-M4-6) escrito** antes do primeiro smoke do M5 (pre-flight + `migrate diff`→`psql`, nunca `db push` com `.env` presente).
- **Não bloqueiam a abertura do M5:** R-M4-1 (export — corrigir antes de (d)), R-M4-2/R4/R5 (só (d)/(e)), sync/readback (R-M4-4 entram como hardening paralelo da superfície do Dashboard, dono PixelCraft).

## 4. Assinatura

| Campo | Valor |
|---|---|
| Marco certificado | M4 (SEN-24/SEN-37/N21–N23 + golden A12 + telas/export + fixture), exclusões da §“Veredito” |
| Evidência-chave | Web 47/47 focados, 700+11 suíte, `tsc` 0; golden 7/7 ×2 independentes; JVM 78/78, lint 0 errors; smoke S1/S2/S4/S8 PASS, S5/S6 PASS c/ ressalva, S3/S7 N/A documentados |
| Parecer Certifier | **CERTIFICADO COM RESSALVAS** (R-M4-1..R-M4-6 e herdadas reclassificadas) |
| Commits GitOps | **Liberados** nas 4 fatias da §2 (locais, sem push/PR/release) |
| M5 | **Liberado para abrir** nas condições da §3 |
| Assinatura/data | _Certifier — Analista de QA · 2026-12-09_ |