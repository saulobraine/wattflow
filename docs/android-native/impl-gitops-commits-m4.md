# Commits locais do M4 — GitOps (fase6l, 2026-12-09)

**Branch:** `feat/android-native`, base desta missão `55beab5` (topo do M3).
**Liberação:** `certificacao-m4-certifier.md` (CERTIFICADO COM RESSALVAS,
fatias locais sem push/PR/release). Pela ordem da missão `fase6l`, as fatias
executadas foram backend, Android, fixture e docs dedicado (em vez dos docs
embutidos por fatia listados na certificação §2 — mesmos arquivos,
agrupamento distinto). Nenhum push, fetch, PR ou merge executado. Stage
somente por paths explícitos, com `git diff --cached --stat` conferido
antes de cada commit; hooks (`.githooks/pre-commit`: `tsc --noEmit` +
`vitest run`) rodaram nos 4 commits, fora do sandbox pelas permissões do
dono (mesma limitação `EPERM` dos ciclos anteriores), todos exit 0, sem
`--no-verify`.

## Commits criados (4, sobre `55beab5`)

### 1. `cc14bd5` — feat(api): implementar backend M4 com SEN-24, SEN-37, N21-N23 e golden A12

24 arquivos só de `src/`: `AggregationEngine.ts`, `AnalyticalReportService.ts`,
`TariffScheduleService.ts`, `OpenMeteoSolarForecastService.ts`,
`automations.ts`, `settings.ts`, `m4CsvIntl.test.ts`, `m4Golden.it.test.ts`,
`statisticsInvalidation.test.ts` e 15 fixtures em
`src/pages/api/__tests__/__fixtures__/m4-golden/`.

### 2. `833fd5e` — feat(android): implementar telas de estatísticas e exportação do M4

14 arquivos só de `android/`: `AndroidManifest.xml`, `WattFlowNavHost.kt`,
`NetworkModule.kt`, `StatisticsApi.kt`, `StatisticsDtos.kt`,
`StatisticsRepository.kt`, `DashboardScreen.kt`, `PtBrFormatters.kt`,
`StatisticsScreen.kt`, `StatisticsViewModel.kt`, `file_paths.xml`,
`TestFakes.kt`, `PtBrFormattersTest.kt`, `StatisticsViewModelTest.kt`
(caminhos completos sob `android/app/src/…`, conforme `--stat` do stage).
`android/.kotlin/` **excluído de qualquer commit** (ressalva da certificação
M4): existe na máquina, não consta como untracked (ignorado/vazio para o git)
e nenhum stage enumerado o incluiu — guarda por nome conferiu a lista.

### 3. `d805e45` — test(e2e): promover passthrough paralelo na fixture proxy

1 arquivo: `e2e/fixtures/android-proxy.mjs` (+10).

### 4. `3bd97a3` — docs(android): registrar ciclo M4, certificação e evidências textuais

29 arquivos sob `docs/android-native/`: 17 `.md` (`certificacao-m4-certifier.md`,
`impl-fixture-passthrough-log.md`, `impl-gitops-commits-m3.md`,
`impl-m4-backend.md`, `impl-m4-telas-pixelcraft.md`,
`resmoke-exports-result.md`, `resmoke2-exports-result.md`,
`resmoke3-exports-result.md`, `review-exportdelta-sentinel.md`,
`review-exportdelta2-sentinel.md`, `review-exportio-sentinel.md`,
`review-m4backend-sentinel.md`, `review-m4delta-sentinel.md`,
`review-m4telas-sentinel.md`, `review-m4telasdelta-sentinel.md`,
`review-passthrough-sentinel.md`, `smoke-m4-result.md`) e 12 evidências
textuais (4 `counts.txt` de smoke-m4/resmoke-exports/resmoke2/resmoke3 e
8 recortes de logcat `r5b-*/r6b-*` de resmoke2 e `r5c/r6c-tap1` de resmoke3).
Os `.log` estavam sob o `*.log` do `.gitignore` raiz e foram adicionados com
`-f` **somente nesses 8 paths explícitos**, por ordem expressa da missão de
incluir recortes de logcat sem segredo.

Correção à premissa da missão, conferida com `git ls-files` no início:
`impl-gitops-commits-m3.md` **não** estava commitado no M3 (seguia
untracked); foi incluído nesta fatia docs.

## O que ficou fora dos commits

- **PNGs de smoke** (9 em `smoke-m4-evidence/`) e demais pastas brutas de
  evidência de M1–M3: fora, pela dúvida de política binária já aplicada.
- **`impl-fixture-passthrough-evidence/counts.txt`:** excluído — único
  arquivo textual do ciclo com match (1) no padrão Bearer [REDACTED] varredura por
  contagem (sem imprimir conteúdo), e não listado na missão; os outros 12
  arquivos textuais tiveram 0 matches nos padrões estritos (Bearer [REDACTED],
  JWT `eyJ…`, campos `password/token/secret/authorization`, `-----BEGIN`).
  Os `.md` do ciclo tiveram 0 matches de JWT/chave na mesma varredura.
- **`android/.kotlin/`:** fora de todos os commits (acima).
- **Untracked alheios pré-existentes:** `.claude`, `.gemini`, `.mcp.json`,
  `codeql_ssrf_fix_summary.md`, `diagnostico_automacao_2026-12-08.md`,
  `fix_summary.md`, `fix_summary_v2.md`, `pr_body.md`, `pr_production_body.md`.
- **Ignorados pelo `.gitignore`** (exceto os 8 logs forçados acima):
  `.env*`, `local.properties`, builds e materiais de distribuição.
- **Este arquivo** (`impl-gitops-commits-m4.md`): escrito após as hashes,
  não rastreado nesta missão — candidato ao commit docs do próximo ciclo.
- `feat/android-native` segue local e sem upstream, 4 commits à frente de
  `55beab5` (18 no total sobre `origin/main`, até `3bd97a3`); nenhuma tarefa
  de push/PR/merge foi executada.
