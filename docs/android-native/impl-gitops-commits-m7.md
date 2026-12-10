# Commits locais do M7 — GitOps (F9J, 2026-12-09)

**Branch:** `feat/android-native`, base desta missão `b319244` (topo do M6,
26 commits à frente de `origin/main` na reconferência).
**Liberação:** `certificacao-m7-certifier.md` §2 (CERTIFICADO COM
RESSALVAS) + inventário F9H (`prep-commits-m7-inventario.md`).
Pré-condições reconferidas antes de qualquer stage: staged vazio,
`git status -- e2e` **vazio** (fatia e2e vazia, sem commit por presunção),
`android/app/google-services.json` **ausente** e ignorado
(`android/.gitignore:8`, `check-ignore -v`). Nenhum fetch/push/PR/merge/
rebase/tag executado. Stage somente por paths explícitos, com
`git diff --cached --stat` conferido antes de cada commit; hooks
(`.githooks/pre-commit`: `tsc --noEmit` + `vitest run`) rodaram nos 3
commits, fora do sandbox pelas permissões do dono (mesma limitação `EPERM`
dos ciclos anteriores), todos exit 0, sem `--no-verify`.

## Commits criados (3; fatia e2e vazia)

### 1. `8062f7f` — feat(api): implementar backend push Fase 0 com posse B-10 e dispatcher FCM

11 arquivos: `prisma/schema.prisma`,
`migrations/20261209130000_add_mobile_devices/migration.sql`,
`apiSchemas.ts`, `mobile/devices/push-token.ts`,
`NotificationDispatcher.ts`, `FcmPushService.ts`, `fanoutFcm.test.ts`,
`fcmDispatcher.test.ts`, `pushTokenContract.test.ts`,
`pushTokenRace.it.test.ts`, `registrationAndPasskey.test.ts`.
Corpo registra posse B-10/cap 10 sob lock, transferência pelo hash,
dispatcher FCM HTTP v1 + fan-out com dedupe 30s, `mobileSession`
fail-closed, migration como tabela nova **sem D-1 nesta fatia** (dedupe
SEN-44 é condição de deploy, R-M7-5) e nenhuma credencial FCM no repo
(R-M7-1).

### 2. `bc28144` — feat(android): implementar cliente push, registro e notificações do M7

32 arquivos só de `android/` (paths completos do inventário F9H §2):
plugin Firebase condicional, `core/push/*`, `PushApi`/`PushDtos`,
registro de token pós-login e exclusão antes do logout, telas de
Notificações e Registro, memória Gradle do F9D, testes JVM.
`google-services.json` ausente reconferido; `.kotlin/`/`build/` fora.

### 3. `6aef7d8` — docs(android): registrar ciclo M7, certificação e evidências textuais

10 arquivos: `impl-m7-backend.md`, `impl-m7-telas-pixelcraft.md`,
`review-m7backend-sentinel.md`, `review-m7deltas-sentinel.md`,
`smoke-m7-result.md`, `smoke-m7-evidence/counts.txt`,
`certificacao-m7-certifier.md`, `prep-certificacao-m7.md`,
`prep-commits-m7-inventario.md` (inventário F9H **versionado nesta fatia**,
por decisão registrada aqui), `impl-gitops-commits-m6.md` (pendente do M6).
PNGs do smoke fora, pelo precedente M4/M5.

## Varredura final de segredos (somente contagens, 53 candidatos)

JWT `eyJ…` = **0**; Firebase `AIza…` = **0**;
`BEGIN … PRIVATE KEY` = 1, só a frase de fixture sintética em
`fcmDispatcher.test.ts` (já classificada no F9H §4);
Bearer [REDACTED] = 10, classificados como prosa de log, tokens sintéticos de
teste e interpolação de header em código (`SessionRepository`,
`TokenAuthenticatorTest`, `pushTokenContract`, `schema.prisma`,
`impl-m7-backend`); atribuições `totp/secret/password` = 7, somente em
testes sintéticos (`pushTokenRace` 1, `registrationAndPasskey` 5,
`TestFakes` 1). Nenhum segredo real; nenhum arquivo excluído pela varredura.

## O que ficou fora dos commits

- **Fatia `test(e2e)` vazia por conferência:** `e2e/` sem nenhum diff no
  início e no fim — nenhum commit e2e criado por presunção (certificação
  §2.3). Por isso o ahead final é **29**, não 30: 26 de partida + 3 commits
  efetivos desta missão (a missão projetava 30 contando a fatia e2e).
- **PNGs do smoke M7** (3 em `smoke-m7-evidence/`) e evidências brutas de
  ciclos anteriores (pastas `*evidence/` restantes no status).
- **`android/.kotlin/`**, `build/`, `.env*`, `local.properties`, materiais
  de distribuição (ignorados; `google-services.json` ausente, acima).
- **Untracked alheios pré-existentes:** `.claude`, `.gemini`, `.mcp.json`,
  `codeql_ssrf_fix_summary.md`, `diagnostico_automacao_2026-12-08.md`,
  `fix_summary.md`, `fix_summary_v2.md`, `pr_body.md`, `pr_production_body.md`.
- **Este arquivo** (`impl-gitops-commits-m7.md`): escrito após as hashes,
  não rastreado nesta missão — candidato ao commit docs do próximo ciclo.
- `feat/android-native` segue local e sem upstream, staged vazio, 29 commits
  à frente de `origin/main` (até `6aef7d8`); nenhuma tarefa de push/PR/merge
  foi executada. Push/PR seguem aguardando confirmação explícita do usuário.
