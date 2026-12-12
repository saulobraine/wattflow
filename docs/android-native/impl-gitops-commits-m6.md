# Commits locais do M6 — GitOps (F8P, 2026-12-09)

**Branch:** `feat/android-native`, base desta missão `98f63f9` (topo do M5).
**Liberação:** `certificacao-m6-certifier.md` §3 (4 fatias locais, sem
push/PR/release). Nenhum push, fetch, PR, merge, rebase ou tag executado.
Stage somente por paths explícitos, com `git diff --cached --stat`
conferido antes de cada commit; hooks (`.githooks/pre-commit`:
`tsc --noEmit` + `vitest run`) rodaram nos 4 commits, fora do sandbox pelas
permissões do dono (mesma limitação `EPERM` dos ciclos anteriores), todos
exit 0, sem `--no-verify`.

## Commits criados (4, sobre `98f63f9`)

### 1. `343c970` — feat(api): completar backend M6 com V9 501 e códigos F8K

9 arquivos: `sessions/[id].ts`, `sessions/index.ts`, `profile.ts`,
`2fa.ts`, `change-password.ts`, `sessionRevokeUnsupported.test.ts`,
`sessionsApi.test.ts`, `twoFactorFlow.test.ts`,
`sessionRevocation.test.ts`.

### 2. `fbcac53` — fix(web): corrigir rota e leitura do discover em configurações

2 arquivos: `src/pages/settings.tsx` (A3 + leitura W-1) e
`src/pages/api/__tests__/devicesDiscoverContract.test.ts` (caso
`W-1 (F8A)`) no mesmo commit — gate1 satisfeito sem bypass, consolidando a
fatia 2 parada do lote M5 (F7S). Corpo registra auto-seleção legada
preservada e paridade runtime web não declarada (R-M6-2).

### 3. `8cfadc9` — feat(android): implementar telas de perfil e correções do M6

18 arquivos só de `android/` (perfil/sessões/2FA/senha/logout global/sync
F8E/F8G/F8J/F8L, `TokenAuthenticator` + teste ampliado, suporte em
NavHost/NetworkModule/Dashboard/Control, **AdvancedDto F8B** em
`AutomationsDtos.kt` + CTs, testes JVM até 147).
`android/.kotlin/` e `build/` excluídos por paths enumerados.

### 4. `b319244` — docs(android): registrar ciclo M6, certificação e evidências textuais

16 arquivos: 12 `.md` (`certificacao-m6-certifier.md`,
`impl-gitops-commits-m5.md` pendente do lote anterior, `impl-m6-backend.md`,
`impl-m6-telas-pixelcraft.md`, `impl-m5-telas-pixelcraft.md` modificado com
o apêndice F8B, `resmoke-m6-result.md`, `review-advanceddto-sentinel.md`,
`review-m6backend-sentinel.md`, `review-m6deltas-sentinel.md`,
`review-m6fixes-sentinel.md`, `review-m6telas-sentinel.md`,
`smoke-m6-result.md`) e 4 evidências textuais varridas
(`backend-relevant-lines.txt` + `counts.txt` de `smoke-m6-evidence/` e
`resmoke-m6-evidence/`). Conferência: `certificacao-m5-certifier.md` e
`review-fixturem5-sentinel.md` já estavam commitados (não pendentes).

## Varredura de segredos (somente contagens, sem imprimir valores)

Sobre os 45 arquivos candidatos das 4 fatias: JWT `eyJ…` = **0**;
`-----BEGIN` = 1, só na prosa do log do M5 que descreve o próprio padrão;
padrão Bearer [REDACTED]… = 15 em código/testes/docs (interpolações de header e
prosa sobre o mecanismo, nenhuma evidência textual incluída estava entre
os hits); atribuições `totp/secret/password` com valor = 36, somente em
testes sintéticos/fakes já atendidos pelo Certifier. Nenhum arquivo foi
excluído por segredo real.

## O que ficou fora dos commits

- **Todos os PNGs** de smoke/re-smoke (M5/M6 e ciclos anteriores).
- **Dirs de evidência não textuais/não listados:**
  `impl-fixture-m5-evidence/`, `impl-fixture-passthrough-evidence/` e as
  pastas brutas de M1–M3.
- **`android/.kotlin/`**, artefatos `build/`, `.env*`, `local.properties`,
  materiais de distribuição (ignorados; nenhum path enumerado os incluiu).
- **Untracked alheios pré-existentes:** `.claude`, `.gemini`, `.mcp.json`,
  `codeql_ssrf_fix_summary.md`, `diagnostico_automacao_2026-12-08.md`,
  `fix_summary.md`, `fix_summary_v2.md`, `pr_body.md`, `pr_production_body.md`.
- **Este arquivo** (`impl-gitops-commits-m6.md`): escrito após as hashes,
  não rastreado nesta missão — candidato ao commit docs do próximo ciclo.
- `feat/android-native` segue local e sem upstream, 4 commits à frente de
  `98f63f9` (26 no total sobre `origin/main`, até `b319244`); nenhuma tarefa
  de push/PR/merge foi executada. Push/PR seguem aguardando confirmação
  explícita do usuário.
