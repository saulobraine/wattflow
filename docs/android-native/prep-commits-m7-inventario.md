# Inventário pré-commit do lote M7 — GitOps (F9H, 2026-12-09, somente leitura)

> **Natureza:** inventário **provisório/pré-smoke** (missão `fase9h`).
> Coletado com comandos git somente-leitura (`status`, `diff --name-status`,
> `diff --cached`, `log`, `ls-files`, `rev-list`, `check-ignore`).
> **Nenhum** `add`/commit/fetch/push/PR/merge/rebase/stash foi executado e
> nenhum código foi tocado — este arquivo é o único artefato novo da missão.
> Se o smoke F9F gerar fixes, o lote final deve ser reconferido antes de
> commitar (§5). Push/PR/release seguem aguardando confirmação do usuário.

## 1. Estado git (conferido nesta execução)

| Item | Valor real |
|---|---|
| Branch | `feat/android-native` (atual) |
| HEAD | `b319244` — "docs(android): registrar ciclo M6, certificação e evidências textuais" |
| `log --oneline -3` | `b319244` · `8cfadc9` feat(android) M6 · `fbcac53` fix(web) A3+W-1 |
| Upstream | **Ausente** (`branch -vv` sem tracking; branch remota inexistente) |
| À frente de `origin/main` | **26 commits** (conferido por `rev-list --count origin/main..HEAD`) |
| Staged | **Vazio** (`diff --cached --name-status` sem saída) |
| Modificados rastreados | 23 arquivos (912+/90−) — todos mapeados ao M7 na §2 |
| Untracked (não ignorados) | 169 arquivos: **25 candidatos M7** (§2) + 144 fora do lote (§3) |

Resumo por categoria do status: modificados rastreados = 19 `android/` +
4 backend (`prisma/schema.prisma`, `NotificationDispatcher.ts`,
`apiSchemas.ts`, `registrationAndPasskey.test.ts`); nenhum `e2e/`, nenhum
`docs/` rastreado modificado; staged = 0.

Pré-condições documentais presentes/ausentes no momento do inventário:
presentes `impl-m7-backend.md`, `impl-m7-telas-pixelcraft.md`,
`review-m7backend-sentinel.md`, `review-m7deltas-sentinel.md`; **ausentes**
resultado/evidência de smoke M7 (F9F) e certificação do Certifier do M7.

## 2. Tabela caminho → fatia proposta (48 arquivos candidatos M7)

Legenda: `M` = modificado rastreado · `U` = untracked novo. Motivo em 1 frase
(provisório — reconferir contra o diff final pós-F9F).

### Fatia proposta 1 — `feat(api)` — backend push Fase 0 (11 arquivos)

| Caminho | St | Motivo |
|---|---|---|
| `prisma/schema.prisma` | M | Modelo `MobileDevice` da Fase 0 de push. |
| `prisma/migrations/20261209130000_add_mobile_devices/migration.sql` | U | DDL do modelo `MobileDevice`. |
| `src/infrastructure/security/apiSchemas.ts` | M | Schema do corpo de registro de push token. |
| `src/pages/api/mobile/devices/push-token.ts` | U | Endpoint de registro/desregistro com posse B-10 e cap 10. |
| `src/infrastructure/notifications/NotificationDispatcher.ts` | M | Fan-out F9C: ramo FCM no dispatcher existente. |
| `src/infrastructure/notifications/FcmPushService.ts` | U | Cliente FCM HTTP v1 do dispatcher. |
| `src/infrastructure/notifications/__tests__/fanoutFcm.test.ts` | U | Teste do fan-out F9C. |
| `src/infrastructure/notifications/__tests__/fcmDispatcher.test.ts` | U | Teste do dispatcher FCM (fixture com frase fake de chave, §4). |
| `src/pages/api/mobile/__tests__/pushTokenContract.test.ts` | U | Contrato de posse B-10/cap do registro de token. |
| `src/pages/api/mobile/__tests__/pushTokenRace.it.test.ts` | U | Corrida de registro gated (`realPgM2Proof` pattern). |
| `src/pages/api/auth/__tests__/registrationAndPasskey.test.ts` | M | Teste web existente tocado pelo lote backend (gate1 desta fatia). |

### Fatia proposta 2 — `feat(android)` — cliente push, registro e Notificações (32 arquivos)

| Caminho | St | Motivo |
|---|---|---|
| `android/app/build.gradle.kts` | M | Dependências/plugin Firebase do cliente push. |
| `android/build.gradle.kts` | M | Plugin Google Services condicional na configuração do módulo. |
| `android/gradle/libs.versions.toml` | M | Catálogo de versões Firebase incluído no lote. |
| `android/gradle.properties` | M | Ajuste de memória Gradle do F9D, se confirmado no diff final. |
| `android/app/src/main/AndroidManifest.xml` | M | Serviço FCM e permissões de notificação declarados. |
| `android/app/src/main/java/app/wattflow/android/app/MainActivity.kt` | M | Wiring de push na abertura do app. |
| `android/app/src/main/java/app/wattflow/android/app/WattFlowNavHost.kt` | M | Rotas novas de Notificações e Registro. |
| `android/app/src/main/java/app/wattflow/android/core/di/NetworkModule.kt` | M | DI das APIs/serviços de push. |
| `android/app/src/main/java/app/wattflow/android/core/push/PushInstallStore.kt` | U | Persistência local do estado de instalação push. |
| `android/app/src/main/java/app/wattflow/android/core/push/PushNotifications.kt` | U | Utilitários/canais de notificação. |
| `android/app/src/main/java/app/wattflow/android/core/push/PushRepository.kt` | U | Registro/desregistro de token no backend. |
| `android/app/src/main/java/app/wattflow/android/core/push/PushTokenProvider.kt` | U | Provedor do token FCM do dispositivo. |
| `android/app/src/main/java/app/wattflow/android/core/push/WattflowMessagingService.kt` | U | `FirebaseMessagingService` foreground/background/killed. |
| `android/app/src/main/java/app/wattflow/android/data/remote/api/AuthApi.kt` | M | Hooks de sessão tocados pelo registro de push. |
| `android/app/src/main/java/app/wattflow/android/data/remote/api/PushApi.kt` | U | Cliente dos endpoints `push-token`. |
| `android/app/src/main/java/app/wattflow/android/data/remote/dto/AuthDtos.kt` | M | DTOs de sessão tocados pelo lote. |
| `android/app/src/main/java/app/wattflow/android/data/remote/dto/PushDtos.kt` | U | DTOs de registro de dispositivo push. |
| `android/app/src/main/java/app/wattflow/android/data/repository/SessionRepository.kt` | M | Registro no login e desregistro no logout. |
| `android/app/src/main/java/app/wattflow/android/ui/dashboard/DashboardScreen.kt` | M | Superfície/entrada de avisos no painel. |
| `android/app/src/main/java/app/wattflow/android/ui/login/LoginScreen.kt` | M | Fluxo pós-login tocado pelo registro de push. |
| `android/app/src/main/java/app/wattflow/android/ui/login/LoginViewModel.kt` | M | Disparo do registro de push após autenticação. |
| `android/app/src/main/java/app/wattflow/android/ui/profile/ProfileScreen.kt` | M | Seção de notificações no perfil. |
| `android/app/src/main/java/app/wattflow/android/ui/profile/ProfileViewModel.kt` | M | Estado de push no perfil. |
| `android/app/src/main/java/app/wattflow/android/ui/settings/SettingsScreen.kt` | M | Seção/controle de notificações em configurações. |
| `android/app/src/main/java/app/wattflow/android/ui/push/AlertDetailCard.kt` | U | Card de detalhe do alerta na tela Notificações. |
| `android/app/src/main/java/app/wattflow/android/ui/push/PushViewModel.kt` | U | ViewModel da tela Notificações. |
| `android/app/src/main/java/app/wattflow/android/ui/register/RegisterScreen.kt` | U | Tela de registro de conta do M7. |
| `android/app/src/main/java/app/wattflow/android/ui/register/RegisterViewModel.kt` | U | ViewModel da tela de registro. |
| `android/app/src/test/java/app/wattflow/android/core/network/TokenAuthenticatorTest.kt` | M | Regressão de refresh no lote. |
| `android/app/src/test/java/app/wattflow/android/core/push/PushRepositoryTest.kt` | U | Teste JVM do repositório de push. |
| `android/app/src/test/java/app/wattflow/android/support/TestFakes.kt` | M | Fakes atualizados para push/registro. |
| `android/app/src/test/java/app/wattflow/android/ui/register/RegisterViewModelTest.kt` | U | Teste JVM da tela de registro. |

### Fatia proposta 3 — `test(e2e)` — **vazia neste inventário** (0 arquivos)

Nenhum path `e2e/` modificado ou untracked no momento da conferência
(`status -- e2e` vazio). Se o F9F tocar `e2e/fixtures/android-proxy.mjs` ou
specs, a fatia nasce na reconferência final.

### Fatia proposta 4 — `docs(android)` — provisória (5 arquivos hoje)

| Caminho | St | Motivo |
|---|---|---|
| `docs/android-native/impl-m7-backend.md` | U | Log de implementação do backend M7. |
| `docs/android-native/impl-m7-telas-pixelcraft.md` | U | Log de implementação das telas M7. |
| `docs/android-native/review-m7backend-sentinel.md` | U | Review do Sentinel do backend M7. |
| `docs/android-native/review-m7deltas-sentinel.md` | U | Review de deltas do ciclo M7. |
| `docs/android-native/impl-gitops-commits-m6.md` | U | Log do lote anterior, pendente de commit (cauda do M6). |

Futuros candidatos desta fatia (ainda inexistentes): resultado do smoke F9F
e suas evidências **textuais varridas** (counts/linhas relevantes; PNGs fora),
certificação do Certifier do M7, eventuais logs/reviews de fixes pós-smoke.
Este inventário (`prep-commits-m7-inventario.md`) é artefato de trabalho —
o GitOps decide na hora do commit docs se ele entra versionado ou é
substituído pelo log de commits do ciclo (precedente dos lotes anteriores:
logs `impl-gitops-commits-m*.md` entram no ciclo seguinte).

## 3. Fora do lote / exclusões obrigatórias nomeadas

Nenhum arquivo abaixo tem inclusão proposta:

- **Resíduo alheio pré-existente (9 untracked na raiz):** `.claude`,
  `.gemini`, `.mcp.json`, `codeql_ssrf_fix_summary.md`,
  `diagnostico_automacao_2026-12-08.md`, `fix_summary.md`,
  `fix_summary_v2.md`, `pr_body.md`, `pr_production_body.md`.
- **Evidências brutas de ciclos anteriores (135 arquivos untracked em pastas
  `*evidence/`, incluindo 69 PNG e 50 XML):** `smoke-m1…m6-evidence/`,
  `resmoke-*evidence/`, `impl-fixture-*-evidence/` — fora por política dos
  lotes (só evidência textual varrida entra, e só a do ciclo corrente).
- **`google-services.json`:** **ausente** do working tree
  (`android/app/google-services.json` não existe) e coberto pelo ignore
  (`android/.gitignore:8`, conferido com `check-ignore -v` sem abrir o
  arquivo). Plugin Firebase condicional não deve exigir o arquivo no build
  de CI — reconferir antes do commit Android.
- **`android/.kotlin/`:** existe na máquina, não consta como untracked
  (vazio/ignorado para o git) e segue **excluído por nome** de qualquer
  stage, pela ressalva registrada desde o M4.
- **Artefatos ignorados:** `build/`, `.gradle/`, `local.properties`,
  `.env*` (raiz ignora `.env*` exceto `.env.example`).
- **Staging de role:** nada staged (conferido); nenhum arquivo de
  `.maestri/` é candidato (a pasta é ignorada no repo).

## 4. Varredura de segredos — somente contagens (48 candidatos)

Padrões estritos sobre os 48 arquivos das fatias 1/2/4 (sem imprimir valores):

| Padrão | Total | Arquivos (arquivo → classificação) |
|---|---|---|
| JWT `eyJ…` (20+) | 0 | — |
| Firebase `AIza…` | 0 | — |
| `BEGIN … PRIVATE KEY` | 1 | `fcmDispatcher.test.ts` (1) — frase de 17 caracteres em fixture de teste (18 ocorrências da palavra fake no arquivo); classificado como **fixture sintética**, não bloco PEM real |
| Bearer [REDACTED] | 10 | `TokenAuthenticatorTest.kt` (5, tokens sintéticos de teste), `impl-m7-backend.md` (2, **prosa** de log descrevendo o cabeçalho), `SessionRepository.kt` (1, interpolação de header em código), `pushTokenContract.test.ts` (1, header sintético de teste), `prisma/schema.prisma` (1, menção em comentário/campo) |

Nenhum hit em segredo real nos padrões estritos; nenhuma evidência textual
do M7 existe ainda para varrer (F9F pendente). A varredura deve ser
**repetida sobre o lote final** (pós-F9F) antes de qualquer stage, incluindo
os padrões amplos Bearer [REDACTED] de senha já usados nos lotes anteriores.

## 5. Plano de commit proposto (para depois de F9F + certificação)

Ordem e assuntos sugeridos (padrão Conventional Commits dos lotes M1–M6,
corpos em pt-BR com D-1/ressalvas quando aplicável):

1. `feat(api): implementar backend push Fase 0 com posse B-10 e dispatcher FCM`
   — 11 arquivos da §2. Risco de hook: **gate1** exige os testes web no mesmo
   commit (presentes: contrato/corrida/fan-out/dispatcher + teste tocado).
   Corpo deve registrar cap 10 e qualquer condição de deploy aplicável.
2. `feat(android): implementar cliente push, registro e notificações do M7`
   — 32 arquivos da §2. Risco de hook: gates web (`tsc`+suíte) rodam mesmo
   sem `src/` no diff; confirmar build sem `google-services.json`
   (ausente/ignorado) e memória Gradle do F9D no diff final.
3. `test(e2e): …` — **só se** o F9F tocar fixture/specs (hoje vazia).
4. `docs(android): registrar ciclo M7, certificação e evidências textuais`
   — docs da §2 + resultado/evidências textuais do F9F varridas +
   certificação M7 + `impl-gitops-commits-m6.md` (e este inventário, se o
   GitOps decidir versioná-lo). PNGs fora.

**Pré-condições (todas pendentes neste inventário):** smoke F9F executado e
aprovado (com fixes, se houver, re-inventariados); certificação do
Certifier do M7 **CERTIFICADO** liberando os commits locais; confirmação de
que o review do Sentinel aplicável ao lote final está aprovado
(`review-m7backend`/`review-m7deltas` presentes; vínculo com o F9E a
confirmar pelo Maestro na certificação). **Nenhum push/PR/release** —
aguarda confirmação explícita do usuário, como nos lotes anteriores.

**Bloqueios para o commit hoje:** (a) F9F não executado (sem
`smoke-m7-result.md`/evidências); (b) certificação M7 ausente; (c) lote
provisório — fixes pós-smoke podem alterar paths/contagens; (d) confirmar
no diff final o ajuste de memória Gradle (F9D) e o comportamento do plugin
Firebase sem `google-services.json`.


