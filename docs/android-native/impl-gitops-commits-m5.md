# Commits locais do M5 — GitOps (F7S, 2026-12-09)

**Branch:** `feat/android-native`, base desta missão `3bd97a3` (topo do M4,
18 commits à frente de `origin/main` na conferência inicial).
**Liberação:** `certificacao-m5-certifier.md` §2 (fatias locais, sem
push/PR/release; D-1 bloqueia deploy, não o commit). Nenhum push, fetch,
PR, merge, rebase ou tag executado. Stage somente por paths explícitos,
com `git diff --cached --stat` conferido antes de cada tentativa; hooks
(`.githooks/pre-commit`) rodaram em todas, fora do sandbox pelas permissões
do dono, sem `--no-verify` em nenhum momento.

## Commits criados (4 de 5 fatias; a fatia 2 parou no hook — ver seção própria)

### 1. `10687b5` — feat(api): implementar backend M5 de dispositivos e perfis com SEN-44

11 arquivos: `EcoFlowMqttStreamService.ts`,
`__tests__/IntelligenceSuiteEtapa4.test.ts`,
`__tests__/mqttStreamLifecycle.test.ts`, `appliances.ts`,
`devices/discover.ts`, `appliancesSeedContract.test.ts`,
`appliancesSeedRace.it.test.ts` (gated), `devicesDiscoverContract.test.ts`,
`testNotificationContract.test.ts`, `prisma/schema.prisma`,
`migrations/20261209120000_sen44_appliance_profile_unique_name/migration.sql`.
Corpo registra **D-1**: dedupe de `(userConfigurationId, name)` obrigatório
antes de aplicar a migration SEN-44 em banco populado (R-M5-3); o commit não
autoriza deploy.

### 2. Web A3 — **PARADA no hook, sem commit** (detalhe abaixo)

`só src/pages/settings.tsx (1 linha, rota do discover)` conferido por diff
`-U0` (única linha trocada: rota legada → `/api/devices/discover`; o resíduo
W-1 `json.data.devices` não faz parte do diff). Commit próprio
`fix(web): …` tentado e bloqueado pelo gate 1 do pre-commit.

### 3. `ad11e81` — feat(android): implementar telas de configurações e aparelhos do M5

18 arquivos só de `android/` (.DTOs/APIs/ViewModels/telas de Settings e
Appliances, `AppError`, `NetworkModule`, `WattFlowNavHost`, `Dashboard*` com
`DashboardViewModelTest` novo, `PtBrFormatters`, fakes e testes JVM).
`android/.kotlin/` e artefatos `build/` excluídos por paths enumerados.

### 4. `45dd34b` — test(e2e): promover passthrough F7D na fixture proxy

1 arquivo: `e2e/fixtures/android-proxy.mjs` (+3).

### 5. `98f63f9` — docs(android): registrar ciclo M5, certificação e evidências textuais

22 arquivos: 16 `.md` (`certificacao-m5-certifier.md`,
`impl-ct-testnotification-discover.md`, `impl-fixture-m5-log.md`,
`impl-gitops-commits-m4.md` pendente do lote anterior, `impl-m5-backend.md`,
`impl-m5-telas-pixelcraft.md`, `resmoke-m5-result.md`,
`resmoke2-m5-result.md`, `review-fixturem5-sentinel.md`,
`review-m5backend-sentinel.md`, `review-m5duplicada-sentinel.md`,
`review-m5fixes-sentinel.md`, `review-m5fixes2-sentinel.md`,
`review-m5telas-sentinel.md`, `runbook-smoke-descartável.md`,
`smoke-m5-result.md`) e 6 evidências textuais varridas
(`backend-relevant-lines.txt` + `counts.txt` de `smoke-m5-evidence/`,
`resmoke-m5-evidence/` e `resmoke2-m5-evidence/`).

## Fatia 2 parada no hook (saída exata, sem `--no-verify`)

```text
[pre-commit] Mudanca em src/ SEM teste no diff. Commit bloqueado. Adicione/atualize um *.test.ts(x) ou use --no-verify conscientemente.
[pre-commit] Arquivos src/ sem teste:
  - src/pages/settings.tsx
```

Conduta: fatia parada; stage do `settings.tsx` desfeito com
`restore --staged` (árvore intacta, diff de 1 linha preservado não staged)
para não contaminar as fatias seguintes, que prosseguiram e passaram nos
hooks. **Pendente de decisão do dono/Maestro:** adicionar/atualizar um teste
no mesmo commit da A3 (o gate 1 exige) ou registrar bypass consciente — o
GitOps não executou `--no-verify`. O resíduo W-1 segue fora, como mandado.

## Varredura de segredos (somente contagens, sem imprimir valores)

Sobre os 64 arquivos candidatos das 5 fatias (código + Android + docs/
evidências): JWT `eyJ…` = **0**; `-----BEGIN` = 1, só na prosa do log do M4
que descreve o próprio padrão (inócuo); atribuições `password/secret/api-key`
com valor = 18, **somente** nos 3 testes sintéticos
(`mqttStreamLifecycle` 1, `devicesDiscoverContract` 12,
`testNotificationContract` 5) — credenciais fictícias de CT, já atendidas
pelo Certifier. Nenhum arquivo foi excluído por segredo real.

## O que ficou fora dos commits

- **`src/pages/settings.tsx`** (fatia A3 parada no hook, acima) — único
  arquivo rastreado modificado restante no status final.
- **Todos os PNGs** de `smoke-m5-evidence/`, `resmoke-m5-evidence/` e
  `resmoke2-m5-evidence/` (binário não auditável por texto, precedente M4).
- **`impl-fixture-m5-evidence/counts.txt`** e
  `impl-fixture-passthrough-evidence/` (dirs não listados na missão).
- **`android/.kotlin/`**, artefatos `build/`, `.env*`, `local.properties`,
  materiais de distribuição (ignorados; nenhum path enumerado os incluiu).
- **Untracked alheios pré-existentes:** `.claude`, `.gemini`, `.mcp.json`,
  `codeql_ssrf_fix_summary.md`, `diagnostico_automacao_2026-12-08.md`,
  `fix_summary.md`, `fix_summary_v2.md`, `pr_body.md`, `pr_production_body.md`.
- **Este arquivo** (`impl-gitops-commits-m5.md`): escrito após as hashes,
  não rastreado nesta missão — candidato ao commit docs do próximo ciclo.
- `feat/android-native` segue local e sem upstream, 4 commits à frente de
  `3bd97a3` (22 no total sobre `origin/main`, até `98f63f9`); nenhuma tarefa
  de push/PR/merge foi executada.
