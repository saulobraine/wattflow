# Plano GitOps — Versionamento do App Android Nativo (Kotlin + Jetpack Compose)

> **Papel:** GitOps (GitHub Manager). **Fase:** somente plano/relatório — nenhum
> comando mutável de git foi executado (sem branch, sem commit, sem push, sem PR),
> nenhuma toolchain foi instalada e nenhum código de produção foi alterado.
> **Stack (decisão já tomada, não reaberta aqui):** Kotlin + Jetpack Compose,
> app Android somente nativo. Flutter segue descartado salvo requisito futuro
> explícito de iOS/desktop; nenhuma evidência nova forte contra essa decisão
> foi encontrada nesta verificação, portanto ela não é reaberta neste documento.
> **Verificação:** 2026-12-09, somente leitura, em `G:\projetos\wattflow`.
> Relatórios da Fase 1 lidos antes de escrever: `avaliacao-devops-stacks.md`
> (PipelineForge), `plano-qa-certifier.md` (Certifier),
> `inventario-funcional-e-stacks.md` (ApexDev), `auditoria-sentinel.md`
> (Sentinel) e `auditoria-testes-unitarios.md` (UnitTestEngine). Os demais
> relatórios da Fase 1 (`auditoria-frontend-pixelcraft.md`,
> `auditoria-e2e-guardian.md`, `inventario-produto-ux.md`) foram usados como
> contexto de números e de riscos (P0 de double-submit de AC no PixelCraft;
> 616/616 testes verdes no UnitTestEngine).

---

## 1. Estado atual verificado (somente leitura)

### 1.1 Repositório, branch atual e árvore de trabalho

| Item | Valor verificado |
|---|---|
| Remoto `origin` | `https://github.com/saulobraine/wattflow.git` |
| Branch atual (HEAD local) | `main` em `0ed4df3` — "Merge pull request #115 from saulobraine/fix/docker-entrypoint-db-push" |
| `origin/main` / `origin/HEAD` | `0ed4df3` / `-> origin/main` (main é a branch padrão do remoto) |
| `origin/develop` | `444ea3a` — "Merge pull request #112 from saulobraine/fix/codeql-ssrf-android-proxy" |
| Branch local `develop` | **Não existe** localmente (só `main`); existe apenas `origin/develop` |
| Tags | **Nenhuma** (`git tag --list` vazio) |
| Arquivos rastreados | 507 arquivos; nenhum `.env` real, `.jks`, `.keystore`, `key.properties`, `google-services.json`, `.pem` ou `.p12` rastreado (só `.env.example`) |

Árvore de trabalho: `main` está sincronizada com `origin/main`, mas há
arquivos não rastreados, entre eles **toda a pasta `docs/android-native/`**
(os 8 relatórios da Fase 1 ainda não foram commitados) e artefatos locais
(`.claude/`, `.gemini/`, `.mcp.json`, resumos `fix_summary*.md`,
`pr_body.md`, `pr_production_body.md`, `diagnostico_automacao_2026-12-08.md`).
Este plano também nasce não rastreado: ele só entra no repositório em um
commit futuro, autorizado, junto ou separado dos relatórios da Fase 1.

Divergência `main` × `develop` medida com `rev-list --left-right --count
origin/main...origin/develop` = **57 à frente / 0 atrás**, e
`merge-base --is-ancestor origin/develop origin/main` confirma:
**`develop` está totalmente contida em `main`** (é ancestral dela). Depois do
último merge `develop → main` (#111), três PRs de infraestrutura/CI foram
diretamente para `main` (#113 `fix/docker-git-alpine-base`,
#114 `fix/npm-prepare-docker-build`, #115 `fix/docker-entrypoint-db-push`).

Nota operacional de verificação: o sandbox desta sessão roda como outro
usuário e o git reclamou de "dubious ownership". As leituras foram feitas com
`git -c safe.directory=G:/projetos/wattflow -C ...` comando a comando, **sem**
alterar a configuração global do git.

Nomes de branch existentes (locais e remotas) seguem em sua maioria
`<tipo>/<contexto-em-kebab-case>`: `feat/...`, `fix/...`, `chore/config-agent-skills`,
`security/purple-team-hardening`, e um legado fora do padrão,
`feature/fix-connection-status-indicator`. Não há branch de trabalho do
projeto nativo criada até aqui.

### 1.2 Branch principal de integração: `develop` (desenho) × `main` (produção)

Evidências cruzadas — workflows, skills versionadas e histórico:

| Fonte | O que diz |
|---|---|
| `.github/workflows/deploy.yml:3-7,56-58` | Deploy só dispara em push para `main`; na VPS faz `fetch origin main` + `reset --hard origin/main`. **`main` é a branch de produção.** |
| `.github/workflows/ci.yml:3-7` | CI (type-check + unitários + coverage) roda em push/PR para `[main, develop]`. Nenhuma das duas fica sem gate. |
| `.agents/skills/commit-wattflow/SKILL.md:15-17` | "A base de todo commit deve ser sempre `develop`"; proibido commitar direto em `develop` ou `main`. |
| `.agents/skills/pr-develop/SKILL.md:13-14` | Destino padrão de PR de feature/fix: `develop`. |
| `.agents/skills/pr-production/SKILL.md:13-14` | Release é PR `develop → main`, exclusivamente. |
| Histórico first-parent de `main` | Sequência longa de "Merge pull request #N from …/develop" (#74, #76, #79, #81, #83, #85, #87, #89, #93, #96, #98, #100, #102, #104, #106, #110, #111): o fluxo feature → `develop` → `main` foi o fluxo real dominante. |
| Histórico first-parent de `develop` | Merges de `feat/…`/`fix/…` direto nela (#94, #95, #97, #99, #101, #103, #108, #109, #112), com três squashes pontuais no formato `… (#88)`, `… (#90)`, `… (#92)`. |
| Estado em 2026-12-09 | `develop` parou no #112 (`444ea3a`); os 3 PRs seguintes de infra (#113–#115) foram direto para `main`, deixando `main` **57 commits à frente** e `develop` como ancestral contida. |

**Conclusão:** o desenho do projeto é um modelo de duas branches longas —
**`develop` = integração** (tudo entra nela via PR de branch curta) e
**`main` = produção** (só recebe via PR de release `develop → main`, que é o
gatilho do deploy). As skills `commit-wattflow`, `pr-develop` e
`pr-production` codificam exatamente esse desenho.

**Divergência atual a resolver antes da primeira PR do nativo (não executada
nesta fase):** com `develop` 57 commits atrás de `main`, qualquer branch nova
criada a partir de `develop` nasceria sem as correções #113–#115 já em
produção, e um release `develop → main` futuro tentaria reintroduzir esse
atraso como diff. Proposta GitOps, em ordem de preferência:

1. **(Recomendada) Sincronizar `develop` com `main`** antes do marco M1:
   fast-forward/atualização de `origin/develop` para o conteúdo de
   `origin/main` (hoje é fast-forward puro, pois `develop` é ancestral),
   feita em ato deliberado e registrado do dono do repo — nunca como
   subproduto silencioso de uma PR do nativo. A partir daí, volta a valer
   sem exceção: feature nunca vai direto para `main`.
2. (Não recomendada) Criar as branches do nativo a partir de `main` com PRs
   para `main`: quebra o modelo das skills, mistura integração com produção
   e faz deploy web disparar a cada marco do app.

Enquanto a sincronização não acontecer, **nenhuma branch do nativo deve ser
aberta**, porque a base `develop` descrita na skill foi justamente a que
ficou desatualizada. Registrar também que a `develop` local não existe hoje:
na fase de execução, ela será criada a partir de `origin/develop`
sincronizado (passo futuro, fora do escopo desta fase).

### 1.3 Convenções de commit existentes

Fonte normativa: `.agents/skills/commit-wattflow/SKILL.md` (existe e está
versionada). Regras que o plano do nativo deve preservar:

- Base sempre `develop`; nunca commitar direto em `develop`/`main`; nunca
  commitar em branch pré-existente sem consentimento; o plano de commits é
  apresentado e **aprovado explicitamente** antes de criar branch e commitar.
- Branch derivada do tipo/escopo/intenção: `<tipo>/<escopo>-<contexto>`
  (ex.: `feat/ecoflow-signature-v2`, `fix/tuya-relay-interlock`).
- Mensagens **em PT-BR com acentuação plena e obrigatória**; proibido omitir
  acentos; proibido `Co-Authored-By` e qualquer trailer de IA; proibido
  `git add .`/`-A` (stage só de arquivos nomeados); proibidos `--amend`,
  `--no-verify`, `--no-gpg-sign`, `reset --hard`, `checkout --`, `restore .`;
  proibido commit vazio; commits pequenos e coerentes por assunto.
- Tipos semânticos padronizados: `fix`, `feat`, `refactor`, `chore`, `docs`,
  `test`, `build`, `perf`, `revert` — sempre no formato `tipo(escopo): título`.
- Scopes de domínio já definidos: `core`/`orchestrator`, `safety`, `ecoflow`,
  `tuya`, `api`, `auth`, `ui`/`dashboard`, `db`/`prisma`, `docker`/`deploy`,
  `config`. Para o nativo, este plano propõe **um único scope novo**, `android`
  (módulo `android/`, Compose, Gradle, manifest), mantendo `auth`/`api`/`db`
  para o contrato de backend — sem inventar scopes paralelos.
- Corpo detalhado obrigatório quando há vários arquivos ou quando a mudança
  toca regras elétricas, rotas `src/pages/api/*`, `prisma/schema.prisma` ou
  Docker: citar arquivos, entidades e comportamentos nominalmente.
- Segurança: nunca commitar `.env`, `.env*.local`, chaves EcoFlow/Tuya ou
  tokens; se aparecerem no diff, parar e avisar (SKILL.md:28).

O histórico confirma a convenção na prática: os subjects recentes seguem
`tipo(escopo): descrição` em PT-BR na maioria (ex.:
`fix(docker): entrypoint usa prisma db push…`, `feat(safety): …`), com
minoria em inglês (`feat(automation): implement daylight only automation…`).
Ou seja: o padrão `tipo(escopo)` é respeitado; o idioma do título varia.
Para o nativo, vale a regra da skill (PT-BR acentuado), não a minoria legada.

### 1.4 Padrão de PR do projeto

Não há template de PR no GitHub (`.github/` contém só `workflows/ci.yml` e
`workflows/deploy.yml`): o padrão é **dirigido pelas skills versionadas**,
não imposto por template ou por branch protection verificável localmente.

- **PR de trabalho** (`.agents/skills/pr-develop/SKILL.md`): branch atual →
  `develop`, criada/atualizada via `gh pr create`/`gh pr edit` a partir do
  diff real de três pontos contra `origin/develop` (após `fetch --prune`).
  Descrição obrigatória em PT-BR acentuado, sem emojis e sem trailers, na
  estrutura: título limpo → `Contexto` → `Detalhamento das Alterações` por
  domínio → seção `> **Nota:**` (comandos, migrações, avisos de segurança
  elétrica) → `Impactos Esperados`. Título curto e descritivo, sem termos
  vagos. Se já houver PR aberta da mesma branch para `develop`, a skill
  atualiza título/descrição em vez de duplicar. A skill proíbe merge, rebase,
  pull e reset destrutivo: ela abre/atualiza a PR, não a mergeia.
- **PR de produção** (`.agents/skills/pr-production/SKILL.md`): exclusivamente
  `develop → main`, com a mesma disciplina, acrescida de `Nota de Implantação`
  com migração/valores de ambiente (nomes, nunca valores) e garantias de
  segurança do release.
- **Estratégia de merge observada:** predominam merge commits
  ("Merge pull request #N from saulobraine/…") nas duas branches; houve
  squashes pontuais em `develop` (#88, #90, #92). Este plano **mantém o merge
  commit como padrão** — é o que o histórico mostra e preserva os commits
  semânticos por assunto que a skill `commit-wattflow` exige. Squash só se o
  dono do repo decidir explicitamente trocar a convenção.
- **Não verificado nesta fase:** proteção de branches no GitHub (exigir PR,
  reviews e checks verdes em `develop`/`main`) não é legível a partir do
  clone local e não foi consultado (nenhuma chamada externa foi feita). Antes
  do marco M1, GitOps deve confirmar/ativar essa proteção nas configurações
  do repositório remoto (§5, passo futuro).

### 1.5 `android/` atual, workflows e gates existentes

O módulo `android/` atual é uma **TWA (Trusted Web Activity) sobre a PWA**, não
um app nativo — 12 arquivos rastreados (`.gitignore`, `gradle.properties`,
`gradlew[.bat]`, `README.md`, `settings.gradle`, `app/build.gradle`,
`AndroidManifest.xml`, `WattFlowActivity.java`, `wattflow_icon.png`,
wrapper). Fatos verificados em `android/app/build.gradle`:

- `namespace`/`applicationId` = `app.wattflow.android` (:27,32); debug com
  sufixo `.debug` (:40) — debug e release podem coexistir instalados.
- AGP `8.9.2` (:5), `compileSdk 36` (:28), build-tools `35.0.0` (:29),
  `minSdk 23` (:33), `targetSdk 35` (:34), `versionCode 1` **fixo** (:35),
  `versionName 1.0.0` (:36). Gradle Wrapper `8.11.1` com SHA-256 fixado
  (`gradle/wrapper/gradle-wrapper.properties`).
- Dependência única: `com.google.androidbrowserhelper:androidbrowserhelper:2.6.2`
  (:76) — é ela que faz da `WattFlowActivity` um invólucro TWA.
- Origem por variante com fail-fast: release **exige**
  `-PwattflowCanonicalOrigin` HTTPS válida ou o build falha (:45-49); debug
  aceita `-PwattflowDebugOrigin` e cai para `http://127.0.0.1:3000/` (:67).
  Esse padrão é diretamente reaproveitável como origem/base URL por flavor
  no app nativo.
- **Não há `signingConfig`, keystore nem `google-services.json`**; release sai
  sem assinatura por desenho (confirmado também em
  `avaliacao-devops-stacks.md` §2.4 e §6.3).
- `android/.gitignore` cobre só `.gradle/`, `**/build/` e `/local.properties`;
  o `.gitignore` raiz cobre `.env*` (exceto `.env.example`) em
  `.gitignore:12`. **Nenhum dos dois ignora `*.jks`, `*.keystore`,
  `key.properties` ou `google-services.json`** — lacuna a fechar antes de gerar
  qualquer chave (§3.1).

Workflows atuais (`.github/workflows/`):

- `ci.yml` — em push/PR para `main`/`develop`: Node 20, `npm ci`,
  `prisma generate`, `tsc --noEmit`, `vitest run --coverage`
  (só placeholders dummy de CI). Não roda lint, build Next, E2E nem job Android.
- `deploy.yml` — só em push para `main`: SSH na VPS, `fetch` + `reset --hard
  origin/main`, `docker compose build app` + `up -d --wait`, prune de imagens.
  Não roda testes (pressupõe o `ci.yml` verde no commit) e não tem rollback
  automático nem smoke HTTP além do `--wait`.

Linha de base de testes web (UnitTestEngine, Fase 1): **616/616 verdes** em
duas execuções, `tsc` limpo, ratchet de cobertura em
`vitest.config.mts:41-46` (55/44/48/56) — nenhum threshold pode ser rebaixado
durante a migração (QA, marco (a)).

---

## 2. Estratégia de versionamento para o nativo

### 2.1 Princípios

1. **Backend de contrato antes do app** (ordem F1→F2→F3→F4 do DevOps, §6.1):
   o app nativo nasce contra contrato estável e mudança **aditiva** — o cookie
   de sessão web/PWA/TWA não muda de comportamento para nascer o nativo
   (Certifier, marco (b); QA §4.8).
2. **Branches curtas e sequenciais para `develop`**, uma por marco/fatia de
   tela, mergeadas em ordem. Não usar uma mega-branch viva por meses: ela
   acumularia conflito com a sincronização `develop` (§1.2) e atrasaria a
   revisão do Sentinel. A proteção do usuário real durante a transição vem do
   modelo de duas branches: produção continua saindo de `main` enquanto o
   nativo amadurece em `develop` (§2.3).
3. **Um PR = uma entrega revisável** (marco ou grupo de telas + testes),
   seguindo o template da skill `pr-develop` acrescido de checklist de gates
   e evidências (§3.3). Nenhum PR mistura contrato de backend + tela nova,
   salvo mudança aditiva explicitamente listada com seu teste de contrato.
4. **Mapeamento de marcos:** M0/M1… abaixo equivalem às fases F0…F4 do DevOps
   e aos marcos (a)…(e) do QA — (a) auditoria (Fase 1, concluída:
   `develop` sincronizada entra como pré-condição) → (b) plano/contrato →
   (c) MVP instalável → (d) paridade → (e) release.

### 2.2 Sequência de PRs por marco e Conventional Commits sugeridos

Todas as branches abaixo nascem de `develop` **sincronizada** (§1.2) e têm
`develop` como destino, via skill `pr-develop` — exceto o trem de release do
M5, que é a própria PR `develop → main` da skill `pr-production`. Os nomes
seguem o padrão histórico `<tipo>/<contexto-em-kebab-case>`; os commits
seguem `commit-wattflow` (PT-BR acentuado, `tipo(escopo):`, corpo quando
múltiplos arquivos). O scope novo `android` é o único acréscimo proposto
aos scopes existentes (§1.3).

**Passo 0 — Documentos da Fase 1 + sincronização (pré-condição, fora dos marcos)**
- Branch: `chore/android-native-planning-docs` → `develop`.
- Entrega: os 8 relatórios da Fase 1 e este plano, hoje não rastreados
  (§1.1), passam a existir no histórico; sincronização de `develop` com
  `main` registrada antes ou junto, por ato deliberado do dono (§1.2).
- Commits sugeridos: `docs(android): registrar auditorias da fase 1 do app nativo`.
- Saída: `origin/develop` contém `origin/main` e `docs/android-native/`.

**M0 — Toolchain (não vai para o repo) + proteções**
- Branch: `chore/android-toolchain-prep` → `develop` (só proteções; binários
  de toolchain nunca são commitados).
- Entrega no repo: `.gitignore` do Android fechado para segredos (§3.1) e
  guard de nomes proibidos no pre-commit (§3.2). Fora do repo: JDK 17,
  Platform 36/build-tools 35 instalados e `JAVA_HOME`/`ANDROID_HOME` definidos
  na máquina de dev; `local.properties` gerado localmente (já ignorado);
  workflow Android de CI proposto pelo PipelineForge (§3.2) — configuração
  versionada entra por PR próprio do PipelineForge, não por esta branch.
- Commits sugeridos:
  `chore(android): ignorar keystore e segredos de distribuição no git`;
  `build(config): rejeitar arquivos de segredo no pre-commit`.
- Saída: `git check-ignore` responde pelos padrões novos; evidência local de
  `java -version`/`sdkmanager --list` registrada na descrição da PR (sem
  artefato de toolchain commitado).

**M1 — Contrato backend mobile (DevOps F1; QA marco (b))**
- Branch: `feat/android-mobile-auth-contract` → `develop`.
- Entrega: sessão nativa Bearer dual com access/refresh e rotação, isenção
  CSRF **somente** para Bearer, revogação valendo nos dois modos
  (`tokenVersion`/`revokedAt`), idempotência (SEN-06) e revalidação no SSE
  (SEN-12) decididas e contratadas — tudo aditivo, cookie web intacto, cada
  item com teste de caracterização web antes da mudança.
- Commits sugeridos:
  `feat(auth): aceitar sessão Bearer com refresh rotativo no backend`;
  `feat(auth): isentar somente requisições Bearer da checagem de origem`;
  `test(auth): caracterizar sessão por cookie antes do contrato Bearer`.
- Branch (sequencial, pode abrir em paralelo à anterior só após o contrato
  de auth estar verde): `feat/android-fcm-device-registry` → `develop`.
- Entrega: registro de dispositivo FCM (tabela/endpoints novos) e ramo no
  dispatcher de notificações, testados com mock — nenhum cliente ainda.
- Commits sugeridos:
  `feat(db): persistir tokens de dispositivo para notificações push`;
  `feat(api): registrar e remover dispositivo push por sessão autenticada`.
- Saída: Bearer sem `Origin` passa e cookie sem `Origin` segue 403; refresh
  rotaciona; revogação vale nos dois modos; regressão PWA/TWA verde (G8/G9).

**M2 — Scaffold do app + shell (DevOps F2; QA marco (c), primeira metade)**
- Branch: `feat/android-native-scaffold` → `develop`.
- Entrega: projeto Kotlin/Compose evoluindo o `android/` atual (§2.3), mesmo
  `applicationId`, flavors dev/staging/prod espelhando o padrão de origem por
  variante, shell de navegação, `allowBackup=false` mantido, `versionCode`
  monotônico gerado pelo pipeline (nunca o `1` fixo da TWA). Este é o PR da
  **substituição do launcher TWA** no código de `develop`: sai
  `androidbrowserhelper`/`WattFlowActivity`, entra a UI Compose; `main`
  permanece intocada (§2.3). Nenhum controle físico neste marco.
- Commits sugeridos:
  `feat(android): criar scaffold Compose sobre o módulo Android atual`;
  `refactor(android): substituir launcher TWA pelo shell Compose inicial`;
  `build(android): gerar versionCode monotônico a partir do pipeline`.
- Saída: job `android-unit` verde em PR (lint + testes JVM + `assembleDebug`
  sem assinatura com origem de teste); AAB de teste publicado só como
  artefato de CI, nunca commitado.

**M3 — Autenticação nativa completa o MVP (QA marco (c))**
- Branch: `feat/android-native-auth` → `develop`.
- Entrega: login/register/logout + `login-2fa` contra backend descartável,
  token só em armazenamento seguro da plataforma, sessão que sobrevive a
  fechar/reabrir/Recentes/morte de processo, logout revogando **aquele**
  dispositivo sem derrubar os demais; dashboard somente-leitura com
  telemetria de fixture fecha o MVP instalável. PWA/TWA regredidos na mesma
  rodada (G8).
- Commits sugeridos:
  `feat(android): implementar autenticação nativa com TOTP em duas etapas`;
  `feat(android): persistir sessão nativa em armazenamento seguro`;
  `test(android): provar revogação por dispositivo ao sair da sessão`.
- Saída: gates G1–G6 do QA verdes; smoke roteirizado em emulador + 1 device,
  com evidência anexada à PR.

**M4 — Telas por marco de paridade (QA marco (d)) — um PR por grupo de telas**
Ordem sugerida (o plano do ApexDev pode reordenar grupos somente-leitura;
os controles físicos ficam por último, pelo risco):

1. `feat/android-native-dashboard` → telemetria ao vivo (SSE em primeiro
   plano com fallback de polling) e indicadores de conexão honestos.
   Ex.: `feat(android): exibir telemetria ao vivo com fallback para polling`.
2. `feat/android-native-statistics` → histórico, saúde de bateria, payback/ROI
   e exportações conferidas por conteúdo (`24h`, `7d`, Hoje vs Ontem idênticos
   aos da web para a mesma fixture).
   Ex.: `feat(android): importar histórico e exportações para o app nativo`.
3. `feat/android-native-automations` → gatilhos/perfis de carga; se o
   salvamento precisar ficar atômico/idempotente, a mudança de backend entra
   **antes**, em PR aditiva separada de `feat(api):…`, nunca escondida neste PR.
   Ex.: `feat(android): editar perfis de automação com salvamento íntegro`.
4. `feat/android-native-settings` → configurações BYOK (segredo só no
   servidor, mascarado na leitura) e descoberta de dispositivos, com
   `/devices` reconciliado no inventário (QA §2(a)).
   Ex.: `feat(android): configurar segredos EcoFlow pelo fluxo de ajustes`.
5. `feat/android-native-profile` → perfil, senha, TOTP, sessões e logout;
   passkey só entra se implementada de verdade (hoje a web retorna 501 ao
   criar) — nunca simular suporte.
   Ex.: `feat(android): gerenciar perfil, TOTP e sessões no app nativo`.
6. `feat/android-native-controls` → controles AC/ATS (`test-control`, modo
   tempestade) provados **só com fixture dupla** (web + nativo simultâneos):
   double-tap (o P0 de double-submit do PixelCraft fecha aqui, com caso de
   teste), retry pós-timeout reconciliando por leitura, `429` com
   `Retry-After`, falha de negócio HTTP 200. Ex.:
   `feat(android): comandar saídas AC e ATS com confirmação única idempotente`.
7. `feat/android-native-push` → registro FCM no login/logout, permissão
   `POST_NOTIFICATIONS` e alertas ATS deduplicados web+app (foreground,
   background e killed).
   Ex.: `feat(android): registrar dispositivo para alertas push no login`.
8. `feat/android-native-kiosk` → painel contínuo (WakeLock, rotação) — último
   e opcional dentro do marco; sem waiver escrito, não fecha o M4.
   Ex.: `feat(android): exibir painel contínuo no modo kiosk`.

- Saída do M4: 100% das linhas críticas da matriz do QA verdes
  (UT+CT+IT/E2E), **zero P0/P1 abertos**, P2 só com waiver escrito com prazo
  (Sentinel+Certifier), G8 verde na mesma rodada.

**M5 — Release (DevOps F4; QA marco (e))**
- Branch de preparação: `chore/android-release-prep` → `develop` (somente
  configuração de assinatura por propriedades externas/ambiente, geração de
  `versionCode` e workflow de release do PipelineForge; **nenhuma chave no
  repo**, §3.1).
  Ex.: `chore(android): preparar assinatura de distribuição fora do repositório`.
- Promoção: PR `develop → main` pela skill `pr-production`, com G1–G9
  re-rodados sobre o artefato **final assinado** e certificação do Certifier
  antes de qualquer merge. O merge em `main` dispara também o deploy web
  atual (`deploy.yml`) — o backend do contrato mobile sobe junto, como deve
  ser, porque as mudanças são aditivas.
- Distribuição mobile: job manual protegido `android-release` (§3.2) publica
  o AAB na track interna primeiro; rollout gradual só após o rollback
  ensaiado (§4). Proposta de tag anotada pós-merge, a ratificar com o
  PipelineForge (hoje não há nenhuma tag): `android/<versionName>` apontando
  para o merge commit em `main`, com o SHA-256 do artefato registrado na
  descrição da PR de produção — nunca o contrário (tag não substitui a PR).

### 2.3 TWA/PWA durante a transição: substituir no repo, coexistir em produção

**Estado da decisão do ApexDev:** até esta verificação **não existe arquivo
de plano do ApexDev** em `docs/android-native/` (a pasta contém somente os 8
relatórios da Fase 1). A proposta abaixo se apoia nas duas recomendações já
escritas e consistentes entre si — `inventario-funcional-e-stacks.md` §8
("Kotlin + Jetpack Compose em **módulo único sobre `android/` atual,
substituindo `WattFlowActivity` TWA por UI Compose**") e
`avaliacao-devops-stacks.md` §6.1/F2 ("projeto nativo **evoluindo o
`android/` atual, mesmo `applicationId`**") — e está **condicionada** à
ratificação no plano do ApexDev quando ele for publicado (regra de parada no
fim desta seção).

**Proposta GitOps — dois níveis distintos, não confundir:**

1. **No repositório (`develop`): substituir, não duplicar.** O módulo
   `android/` é evoluído in-place para o app Compose, mantendo
   `applicationId` `app.wattflow.android`, Wrapper/AGP e o padrão de origem
   por variante. Não criar um segundo módulo (`mobile/`, `android-twa/`)
   coexistindo em `develop`: implicaria dois mantenedores para o mesmo
   `applicationId`, risco de publicar o artefato errado na mesma track e
   confusão de Digital Asset Links. A troca do launcher TWA pela UI Compose
   acontece em **um único PR** (M2/`feat/android-native-scaffold`), com commit
   próprio e `android/README.md` atualizado no mesmo PR deixando explícito:
   "`develop` agora constrói o app nativo; `main` continua construindo a TWA
   até o release do M5".
2. **Em produção (`main` + usuários): coexistir até o release.** Como o
   deploy web só sai de `main` (`deploy.yml`) e a TWA de distribuição é
   construída a partir de `main`, **a PWA e a TWA atuais continuam funcionando
   intocadas durante toda a transição**, mesmo com o `android/` de `develop`
   já substituído. O backend evolui de forma aditiva (M1) para não quebrar
   cookie/sessão/SW da web (QA §4.8, gate G8 a cada PR de backend). Usuário
   real nunca é migrado no meio do caminho: a troca de app só acontece no
   M5, com o mesmo `applicationId` tratando nativo como substituto da TWA na
   mesma track.
3. **Em teste interno: coexistir por sufixo.** O sufixo `.debug` já existente
   (`build.gradle:40`) permite instalar TWA-debug e nativo-debug lado a lado
   no mesmo device/emulador contra o backend descartável — é assim que o QA
   compara comportamento (inclusive o roteiro SSE→polling→recuperação de
   `android/README.md:47`) sem tocar em produção. Isso é ferramenta de
   homologação, não estratégia de distribuição: nunca publicar os dois na
   mesma track de produção.
4. **Pós-paridade (M5 em diante):** com o nativo publicado na mesma track, a
   TWA deixa de ser distribuída; a PWA web **não** é removida (segue acessível
   pelo navegador e é a referência de regressão G8). O destino formal da TWA
   (aposentar de vez, manter só para kiosk ou redirect) é pergunta aberta do
   QA (`plano-qa-certifier.md`, decisões pendentes) e deve constar da PR de
   produção do M5 como decisão registrada — proposta padrão deste plano:
   aposentar o invólucro TWA após rollout estável do nativo, mantendo a PWA.

**Regra de parada (condicionante):** se o plano do ApexDev, quando publicado,
decidir por módulo separado ou coexistência permanente no repositório, esta
seção e o M2 devem ser revistos **antes** de abrir
`feat/android-native-scaffold`. GitOps não abre a branch de scaffold sem essa
ratificação registrada.

### 2.4 M0 detalhado: toolchain fora do repositório

Nada de JDK, SDK, emulador ou `local.properties` em commit. O que é executado
localmente fica fora do histórico; o que entra no repo é apenas configuração
pinada (wrapper com SHA-256, AGP, `gradle.properties`) a partir do M2.

- Máquina de dev (PipelineForge/ApexDev, em ato próprio e posterior a esta
  fase): instalar JDK 17 (exigido por `android/README.md:22`), Platform 36
  (o `compileSdk 36` atual, `build.gradle:28`, contra só `android-35`
  instalado hoje), build-tools 35.0.0; definir `JAVA_HOME`/`ANDROID_HOME` no
  ambiente do usuário; gerar `android/local.properties` (já ignorado).
  Verificação somente leitura do estado atual consta do DevOps §1/Apêndice A
  e do inventário §7 — nada disso foi instalado nesta fase.
- CI (PipelineForge): job Android roda em runner efêmero com JDK Temurin 17
  + SDK configurados pelo pipeline (setup actions), cache de Gradle, e
  **nenhum segredo** nos jobs de PR (§3.2). A versão do JDK no CI deve casar
  com a do build local para não nascer "funciona na minha máquina".
- Evidência de saída do M0 fica na descrição da PR
  `chore/android-toolchain-prep` (saídas de `java -version`, lista de SDKs,
  `git check-ignore`), nunca como artefato versionado.

---

## 3. Proteções

### 3.1 Segredos fora do git: `.gitignore` do Android (fechar no M0, antes de qualquer chave)

Estado verificado: `.gitignore` raiz ignora `.env*` (exceto `.env.example`,
`.gitignore:12`) e o `.env` real do working tree **não** está rastreado
(só `.env.example` entre os 507 arquivos). `android/.gitignore` cobre apenas
`.gradle/`, `**/build/`, `/local.properties`. **Não há hoje** keystore nem
`signingConfig` — esta é exatamente a janela barata para fechar a porta antes
de existir algo para vazar (DevOps §2.4, §6.3).

Proposta para o PR do M0 — acrescentar a `android/.gitignore`, **antes** de
gerar qualquer arquivo de distribuição:

```gitignore
# Segredos e materiais de distribuição — nunca no repositório
*.jks
*.keystore
key.properties
google-services.json
*.apk
*.aab
```

(`*.apk`/`*.aab` são defesa extra: o build normal já cai em `**/build/`, mas
artefato solto na raiz do módulo também não entra.) Complementos obrigatórios:

- **Gerar a upload key fora do checkout** e referenciá-la só por propriedades
  externas/ambiente ou arquivo fora da árvore; nenhum caminho de keystore
  dentro do repo, nenhum `storePassword` em `build.gradle`.
- **Keystore só no job de release:** secret (base64) do GitHub Environment
  `production`, decodificado apenas no runner efêmero do `android-release`,
  senhas em secrets separados; builds de PR/staging sem assinatura ou com
  assinatura debug, como hoje (`android/README.md:59`). AAB assinado sai do
  job para a Play (track interna primeiro); se ficar como artefato de CI,
  retenção curta e acesso restrito — ele é a chave de distribuição embalada.
- **Play App Signing ligado:** permite redefinir a upload key se vazar ou
  perder; sem isso, perder a chave é perder o `applicationId` e a base
  instalada. Cópia offline criptografada + senhas em cofre do responsável,
  com acesso registrado; **testar a restauração do backup no M5**, antes da
  primeira publicação externa.
- **`.env` e credenciais reais:** continuam só fora do repo (VPS `chmod 600`,
  `deploy.yml:60`; ambientes GitHub `staging`/`production` separados). No
  repo, somente **nomes** de variáveis em `.env.example` e placeholders dummy
  de CI no padrão de `ci.yml:21-25`. Segredo EcoFlow BYOK fica cifrado no
  servidor — o app nativo o envia por TLS para o backend e nunca chama
  EcoFlow/MQTT direto (inventário §6, gaps 8 e 12). Esta fase e todas as
  seguintes de QA usam conta sintética e backend descartável.
- **Guard mecânico, não só revisão:** o pre-commit (§3.2) deve rejeitar por
  nome `*.jks`, `*.keystore`, `key.properties`, `google-services.json`, `.env*`
  (exceto `.env.example`) em qualquer commit — vale mais que olho humano.

### 3.2 Hooks existentes e gates automáticos

Hook existente (único): `.githooks/pre-commit`, ativado por
`core.hooksPath=.githooks` (config local verificada) via script `prepare` do
`package.json:12` (instala em todo `npm ci` dentro de repo git; tolera build
Docker sem git). Ele roda dois gates:

1. **Gate de diff de teste:** mudança em `src/**/*.ts(x)` (fora testes)
   exige `*.test.*`/`*.spec.*`/`__tests__/` no mesmo commit staged;
2. **Gate de tipos+testes:** `tsc --noEmit` e `vitest run` completos.

**Limite para o nativo (a tratar no M0/M2, pelo PipelineForge com
UnitTestEngine):** o hook atual só reconhece o mundo TypeScript — commit só
com `android/**` não dispara o gate 1 e ainda roda a suíte web inteira no
gate 2. Evolução proposta, sem enfraquecer o gate web:

- Acrescentar o guard de nomes de segredo (§3.1) como gate 0, antes de tudo.
- Detectar staged em `android/**` (Kotlin/Gradle) e exigir teste correspondente
  (`src/test/**`, `androidTest/**`) e, quando a toolchain M0 estiver presente,
  rodar lint + testes JVM do módulo; sem toolchain, o gate Android fica para
  o CI (`android-unit`) e a ausência deve ser explicitada no commit/PR —
  nunca um passe silencioso.
- Manter a proibição de bypass: a skill `commit-wattflow` já proíbe
  `--no-verify`; o cabeçalho do hook documenta bypass só como emergência
  consciente. PR que use bypass precisa dizê-lo na descrição, com motivo.

CI hoje (`ci.yml`): push/PR para `main`/`develop` → `tsc` + `vitest --coverage`
com ratchet (55/44/48/56; **616/616 verdes** na baseline da Fase 1). Proposta
de jobs Android (DevOps §5.1, PipelineForge dono do workflow):

| Job proposto | Dispara em | Roda | Segredos |
|---|---|---|---|
| `android-unit` (gate de todo PR) | PR/push com `android/**`, `mobile/**` ou o workflow | JDK 17 + SDK, cache Gradle: lint, testes JVM, `assembleDebug` + `bundleRelease` **sem assinatura** com origem de teste (`*.example`) | Nenhum (só placeholders) |
| `android-contract` | PR que muda `src/pages/api/**` ou o app | API com banco descartável + `DISABLE_LOCAL_CRON=true`; contrato Bearer, `Retry-After`, SSE→polling→recuperação | Dummy de CI |
| `android-emulator` | Noturno/manual/label em PR de telas | Emulador API 35/36, APK debug, backend fixture (`e2e/fixtures/android-proxy.mjs`) | Nenhum de produção |
| `android-release` (manual, protegido) | `workflow_dispatch` em `main`/tag, Environment `production` com aprovação | Decodifica keystore de secret, assina AAB, `apksigner verify --print-certs`, publica SHA-256, sobe track interna | **Só aqui**: keystore/senhas + Play |

O `ci.yml` web continua como está e não é substituído; o workflow Android
roda em paralelo e só bloqueia o deploy web nos testes de contrato.

### 3.3 Revisão obrigatória e gates antes de qualquer merge

Handoff em malha do projeto (ApexDev implementa → Sentinel revisa →
UnitTestEngine/E2EGuardian provam → Certifier certifica o marco → GitOps abre
e acompanha a PR → TaskMaster só atualiza o ClickUp **depois** da
certificação, QA marco (e)). Nenhum marco pula etapa; evidência é artefato
reproduzível (log de CI, relatório, fixture, print/vídeo em device de teste),
nunca afirmação verbal.

Regras de merge para as branches do nativo:

1. **Nada entra em `develop`/`main` sem PR** — sem commit direto, sem push
   direto, sem merge pela branch errada (destino `develop` para trabalho,
   `main` só pelo trem de release `develop → main`).
2. **Revisão do Sentinel obrigatória e distinta do autor**, com zero achado
   P0/P1 aberto no diff; P2 só com waiver escrito (Sentinel+Certifier), prazo
   e workaround visível ao usuário. Achados de contrato/sessão (SEN-06,
   SEN-12, SEN-18/19/20) são bloqueantes nos marcos que os tocam.
3. **Gates do QA por marco sobre a PR** (§3 do `plano-qa-certifier.md`):
   M1/M2/M3 exigem no mínimo G1 (build web), G2 (build nativo debug), G4
   (unitários + ratchet, web nunca abaixo de 55/44/48/56 e nativo com piso
   próprio nos módulos críticos), G6 (smoke/E2E com fixture) e **G8
   (regressão PWA/TWA na mesma rodada para qualquer mudança de backend** —
   PWA/TWA regredindo bloqueia o nativo mesmo com o nativo verde, porque o
   usuário real está nos dois). M4 exige G1–G9, com G9
   (contrato/concorrência: dois clientes, retry, `429`, revogação com stream
   aberto) obrigatório a partir de `feat/android-native-controls`. M5
   re-roda G1–G9 sobre o artefato final assinado. Gate vermelho = marco
   parado; flaky conta como vermelho até conserto ou quarentena com bug aberto.
4. **Descrição da PR completa:** template da skill `pr-develop` +
   checklist dos gates com links de evidência (execuções de CI, artefatos),
   declaração explícita de impacto em PWA/TWA e, quando aplicável, `--no-verify`
   consciente (§3.2) ou waiver com prazo. Sem emoji, sem trailer de IA,
   PT-BR acentuado.
5. **Proteção de branches no GitHub** (a confirmar/ativar antes do M1, §1.4):
   exigir PR + review aprovada + checks verdes em `develop` e `main`, proibir
   force-push e deleção. Esta é a única peça desta seção que vive fora do
   repo e não pôde ser verificada localmente nesta fase.
6. **Pós-merge:** branch de trabalho apagada no remoto após o merge (higiene
   que o histórico atual não mantém — há dezenas de branches `fix/…`/`feat/…`
   remotas abertas), nunca reutilizar branch mergeada para outro marco.

---

## 4. Plano de rollback e comunicação se um marco regredir

Princípio estrutural: graças ao modelo de duas branches, **o rollback mais
barato é não promover**. Enquanto o nativo vive só em `develop`, produção
(`main` + PWA/TWA distribuídas) nem sabe que ele existe. Os cenários abaixo
estão em ordem de gravidade crescente.

### 4.1 Regressão detectada antes do merge (PR aberta)

- Conduta: PR não mergeia. Correção entra como novos commits na mesma branch
  (revisão do Sentinel sobre o delta) ou a branch é abandonada sem merge —
  `develop` permanece limpa por construção.
- Gatilhos típicos: gate G8 vermelho (cookie/SW web mudaram de comportamento),
  `android-unit` vermelho, smoke SSE→polling→recuperação falhando, Sentinel
  com P0/P1 no diff.

### 4.2 Regressão detectada depois do merge em `develop`, antes do release

- Conduta: **PR de reversão** — branch curta `revert/<motivo>` (ou
  `fix/android-<motivo>`) a partir de `develop` sincronizada, aplicando `git revert`
  do merge/commit defeituoso (nunca reescrever histórico compartilhado:
  nada de amend/reset/force-push em `develop` já publicada), com o template
  `pr-develop`, revisão do Sentinel em regime expedito (ainda obrigatória) e
  gates do marco re-rodados, incluindo G8.
- Efeito: nenhum usuário é afetado; o custo é só o retrabalho da fatia.

### 4.3 Regressão no contrato de backend já promovido a `main`

- Conduta: revert em `develop` + novo trem `develop → main` (skill
  `pr-production`), que o `deploy.yml` publica na VPS com `reset --hard
  origin/main` — voltar `main` ao estado anterior restaura o código web.
  Como o M1 é aditivo por desenho (cookie web intacto, Bearer é caminho
  paralelo), clientes PWA/TWA e nativo antigo devem seguir operando contra o
  backend revertido durante a janela de compatibilidade — requisito do QA
  marco (e): "backend compatível nos dois sentidos durante a janela".
- **Banco de dados:** mudanças de schema do M1/M4 entram como migração
  aditiva e **reversível por forward-fix**: nada de `down migration` presumida
  nem de poda destrutiva na mesma release; se um revert de código não bastar
  porque dado novo foi gravado, o conserto é um `fix` que reconcilia o dado,
  revisado como PR normal. Rollback **nunca** envolve apagar dado de usuário
  nem chamar serviço de produção fora do fluxo de deploy existente.

### 4.4 Regressão do app nativo já publicado (track interna/produção)

- **Primeira resposta é parar o rollout** (track interna → fechada → aberta
  gradual, nesta ordem): build defeituoso identificado por `versionName`/
  `versionCode` + SHA-256 do artefato registrados na PR de produção.
- **Limite honesto do downgrade:** com o mesmo `applicationId`, voltar da
  TWA para o nativo (ou do nativo defeituoso para a TWA) por APK de
  `versionCode` menor é bloqueado pelo Android. Portanto o rollback de app
  publicado é: (a) corrigir e publicar **forward** com `versionCode` maior;
  (b) enquanto isso, o usuário tem a **PWA pelo navegador** como caminho
  funcional independente do app — ela nunca foi removida (§2.3). Não prometer
  "rollback de APK" que a plataforma não entrega.
- **Alavanca de sessão (a provar no M3/G9, não improvisar):** revogação por
  `tokenVersion`/`revokedAt` já prevista no contrato invalida tokens/sessões
  comprometidos nos dois modos sem derrubar o serviço web.

### 4.5 Quem faz o quê, e quando (comunicação)

| Momento | Ação | Responsável |
|---|---|---|
| Detecção (gate vermelho, smoke falho, tester interno) | Abrir registro com evidência reproduzível (versão do app, commit, fixture, log) e **parar a promoção do marco** | E2EGuardian/Certifier (quem detecta); GitOps marca a PR como bloqueada |
| Decisão de reverter × corrigir para frente | Revert se houver risco ao usuário/produção ou P0/P1; forward-fix se for defeito localizado sem risco físico | Maestro (orquestrador) com o dono do repo; Sentinel opina no risco |
| Execução da reversão | PR de revert segundo §4.2/§4.3, com revisão Sentinel e gates re-rodados | ApexDev implementa; GitOps abre/acompanha/mergeia a PR |
| Usuário afetado só na track interna | Avisar testadores internos no mesmo canal do bug, com build defeituoso identificado e caminho PWA navegador | GitOps registra no card/PR; TaskMaster atualiza o ClickUp |
| Certificação da correção | Só o Certifier re-certifica o marco (artefato final) — tarefa no ClickUp **só** depois disso | Certifier → TaskMaster |
| Pós-incidente | Nota curta na PR de reversão (causa, gate que falhou, caso de teste novo que impede recorrência) | ApexDev + Sentinel |

Critério de parada de um marco (qualquer um basta): P0/P1 aberto, G8 vermelho,
ratchet de cobertura web rebaixado, double-submit ou comando físico duplicado
em fixture, ou smoke SSE/polling fora do roteiro de `android/README.md:47`.
O **rollback deve ser ensaiado** antes do M5 (QA marco (e)): um exercício de
revert em `develop` + halt de rollout em track interna, registrado como
evidência — rollback não ensaiado é hipótese, não plano.

---

## 5. Checklist de execução futura (GitOps — somente quando autorizado)

Nenhum item abaixo foi executado nesta fase. Ordem sugerida para a fase de
execução, quando o dono autorizar branch/commit/PR:

1. Sincronizar `origin/develop` com `origin/main` (§1.2) e criar a `develop`
   local a partir dela; registrar o ato (quem decidiu, hash resultante).
2. Confirmar/ativar a proteção de branches no GitHub e os checks obrigatórios
   em `develop`/`main` (§3.3, item 5) — PipelineForge/GitOps, fora do repo.
3. Abrir a PR documental do Passo 0 (`chore/android-native-planning-docs`)
   com os relatórios da Fase 1 e este plano, via skill `pr-develop`.
4. Ratificar a §2.3 no plano do ApexDev quando publicado (regra de parada do
   M2) e registrar a decisão de destino da TWA para o M5.
5. M0: PR `chore/android-toolchain-prep` (`.gitignore` Android + guard no
   pre-commit); toolchain local instalada em ato separado do PipelineForge.
6. M1 em diante: uma branch/PR por vez na sequência do §2.2, cada uma com
   revisão Sentinel, gates do marco e regressão G8 quando tocar backend;
   branch apagada após cada merge.
7. M5: ensaio de rollback (§4.5), certificação do Certifier sobre o artefato
   assinado, PR `develop → main` (`pr-production`), job `android-release`
   para a track interna e rollout gradual.

**Decisões pendentes registradas (não são deste plano):** plano formal do
ApexDev (módulo único × coexistência, §2.3); escopo definitivo de `/devices`
(QA §2(a)); destino da TWA pós-nativo (QA, decisões pendentes); formato final
da tag de release e geração de `versionCode` (PipelineForge, §2.2/M5);
confirmação das proteções de branch no GitHub (§1.4).

---

## Apêndice — Verificação somente leitura executada nesta fase

Comandos de leitura executados no terminal (um por chamada de shell), todos
contra `G:\projetos\wattflow` com `git -c safe.directory=…` quando aplicável:

- `maestri recall list` e `maestri recall` (contexto da sessão: thread ativa
  `blue`, vazia, sem histórico);
- `git status --short --branch`, `git branch -a -vv`,
  `git log --oneline/--merges/--first-parent`, `git remote -v`, `git tag --list`;
- `git rev-list --left-right --count origin/main...origin/develop`,
  `git merge-base --is-ancestor origin/develop origin/main`, `git rev-parse`;
- `git ls-files` (contagem 507; busca por `.env`/`.jks`/`.keystore`/
  `key.properties`/`google-services.json`/`.pem`/`.p12` rastreados);
- `git config --local --list` (confirmou `core.hooksPath=.githooks`);
- listagens de `docs/android-native/`, `.github/workflows/`, `.agents/skills/`,
  `.githooks/` e `android/`.

Arquivos lidos na íntegra ou em janelas relevantes: `.github/workflows/ci.yml`,
`.github/workflows/deploy.yml`, `.gitignore`, `android/.gitignore`,
`.githooks/pre-commit`, `android/README.md`, `android/settings.gradle`,
`android/app/build.gradle`, `package.json`, `AGENTS.md`,
`.agents/skills/commit-wattflow/SKILL.md`,
`.agents/skills/pr-develop/SKILL.md`, `.agents/skills/pr-production/SKILL.md`,
e os relatórios da Fase 1 citados no cabeçalho.

**Não executado, deliberadamente:** nenhum comando mutável de git (sem
branch, sem commit, sem push, sem PR, sem alteração de config), nenhuma
instalação de toolchain, nenhuma alteração em código de produção, nenhuma
leitura do `.env` real, nenhuma leitura da nota "Credenciais EcoFlow (PROD)"
e nenhuma chamada a serviço de produção.

---

## 6. Execução — criação da branch de trabalho (2026-12-09)

Primeiro passo mutável executado, conforme autorização desta fase: **somente**
a criação local da branch, sem commit, sem push e sem PR.

- **Branch:** `feat/android-native` (local, sem upstream — o tracking para
  `origin/main` criado pelo `switch -c` foi removido com `--unset-upstream`
  para nenhum push acidental atingir `main`; branch remota inexistente).
- **Base:** `origin/main` @ `0ed4df3` ("Merge pull request #115…"), ou seja, o
  conteúdo sincronizado da integração — não o ponteiro cru de
  `origin/develop` @ `444ea3a`. Justificativa (§1.2): `develop` é a integração
  por desenho (skills `pr-develop`/`pr-production`, histórico de merges
  feature → `develop` → `main`), mas está **57 commits atrás de `main` e
  totalmente contida nela** (ancestral, verificado com
  `rev-list --left-right --count` = 57/0), portanto o conteúdo correto de
  integração hoje é o de `origin/main`. A sincronização remota de
  `origin/develop` para esse conteúdo segue pendente e é pré-condição para
  qualquer push/PR (requer ato autorizado, fora desta etapa).
- **Ratificação do ApexDev registrada:** o plano publicado
  (`docs/android-native/plano-app-nativo.md`, decisão D-02) confirma a §2.3 —
  evoluir `android/` substituindo a TWA, mesmo `applicationId` —, removendo a
  condicionante que travava o M2 de scaffold.
- **Saída real de confirmação:** branch atual `feat/android-native` em
  `0ed4df3`; `git status --short --branch` = `## feat/android-native` seguido
  somente de não rastreados (`docs/android-native/` com os relatórios e planos
  novos, `.claude/`, `.gemini/`, `.mcp.json`, resumos locais). **Nada foi
  commitado.**
- **Próximo passo previsto neste plano (§5):** sincronizar `origin/develop`
  no remoto (passo 1, quando push for autorizado) e, a partir daí, o Passo 0
  documental (`chore/android-native-planning-docs`) e o M0
  (`chore/android-toolchain-prep`); o trabalho do M1 do ApexDev sobre esta
  branch (§2.2/M1–M3 do GitOps) só avança com essa sincronização feita.

---

## 7. Execução 2 — Sincronização `develop`/`main` antes do primeiro push/PR (2026-12-09, somente investigação)

Escopo cumprido: `fetch origin --prune` (no sandbox falhou por falta de
credenciais `SEC_E_NO_CREDENTIALS`; repetido fora do sandbox, exit 0 — o
prune removeu 4 branches remotas de fixes já mergeados e **não** moveu
`main`/`develop`), leitura das skills/workflows e comparação de refs.
Nenhum merge/rebase/reset/commit/push/PR foi feito e nenhum código foi tocado.

### 7.1 Evidência atual de refs e divergência

| Ref | Hash | Posição relativa |
|---|---|---|
| `origin/main` | `0ed4df3` (Merge PR #115) | — |
| `origin/develop` | `444ea3a` (Merge PR #112) | 57 atrás / 0 à frente de `main`; ancestral de `main` (confirmado) |
| `feat/android-native` (local atual) | `0ed4df3` | 0/0 contra `origin/main`; 57/0 contra `origin/develop`; sem upstream |

A contagem "57 commits" **não** é divergência de conteúdo: são os merge
commits históricos `develop → main` (#2, #4, …, #111), cujo conteúdo já está
em `develop`. A divergência de árvore `origin/develop..origin/main` é de
**apenas 3 arquivos** — `package.json`, `Dockerfile`, `docker-entrypoint.sh`
(4 inserções / 9 deleções), exatamente os fixes de infra #113–#115. Como
`feat/android-native` está no mesmo commit de `origin/main`, a divergência
dela contra `origin/develop` é a mesma, e sincronizar `develop` é um
fast-forward puro, sem conflito e sem reescrita de histórico.

Skills e workflows (relidos nesta execução): `commit-wattflow:15-17` exige
base `develop`, proíbe commit direto em `develop`/`main` e em branch
pré-existente sem consentimento (a criação de `feat/android-native` na §6 foi
por ordem do Maestro/dono — consentimento registrado; o plano de commits
segue exigindo confirmação explícita em `commit-wattflow:47`);
`pr-develop:13-14` fixa destino `develop` e origem na branch atual,
`:27` manda `push -u` antes da PR, `:33-34` exige diff de três pontos contra
`origin/develop` pós-fetch e `:28` proíbe merge/rebase/pull/reset na skill;
`ci.yml:5-7` roda em push/PR para `[main, develop]`, enquanto
`deploy.yml:3-6` faz deploy **só** em push para `main` — mergear o primeiro
PR do nativo em `main` publicaria o backend embutido junto, fora da ordem
das skills.

### 7.2 Sequência segura recomendada até o primeiro PR (atos futuros autorizados)

1. **Preservar o trabalho atual (§7.3) sem mover a árvore.** Nenhum
   switch/reset/checkout/restore/clean/stash nesta etapa de preparação.
2. **Sincronizar `develop` — sim, antes dos commits/push/PR.** Ato único e
   deliberado do dono do repo, quando push for autorizado: fetch + conferir
   que `444ea3a` continua ancestral de `0ed4df3`, então
   `git push origin origin/main:develop` (fast-forward puro, **sem force**).
   Resultado: `origin/develop == feat/android-native` em conteúdo e hash.
   Rejeitadas: (a) PR contra `develop` defasada — o diff de três pontos
   misturaria os 3 arquivos de infra/57 merges históricos ao escopo do
   nativo e inverteria a ordem `develop → main`; (b) PR direto para `main` —
   viola `pr-develop`/`pr-production` e dispara o deploy web no primeiro merge.
3. **Base/rebase da feature: nenhum rebase necessário.** Com a sincronização
   do passo 2, a base da feature já é o hash de `develop`; os commits A1+A2
   serão os únicos à frente. Se `develop` avançar depois disso e antes da PR:
   fetch e integrar com **merge** de `origin/develop` na feature (preserva
   histórico; `pr-develop:28` veda rebase no fluxo da skill) — e, se
   `origin/develop` deixar de ser ancestral (divergência real), **parar e
   escalar**, nunca forçar.
4. **Commits do GitOps pela skill `commit-wattflow`:** apresentar o
   agrupamento e só commitar após confirmação (`:47`); stage somente de
   arquivos nomeados (`:25`), sem `--amend`/`--no-verify` (`:26`), com corpo
   detalhado citando endpoints/`prisma/schema.prisma` (`:43-44`). Agrupamento
   sugerido a partir do inventário (§7.3): docs de `docs/android-native/`
   primeiro; depois contrato mobile (`feat(auth)`/`feat(db)`/`test(auth)`,
   incluindo migration e testes novos); depois scaffold
   (`feat(android)`/`refactor(android)`/`build(android)`). Artefatos locais
   (`.claude/`, `.gemini/`, `.mcp.json`, `*_summary.md`, `pr_body*.md`) ficam
   **fora** de qualquer stage.
5. **Push e primeiro PR:** `git push -u origin feat/android-native` (só
   neste ato autorizado), revisão do Sentinel sobre o diff, e PR
   `feat/android-native → develop` pela skill `pr-develop` (template +
   gates do marco, incluindo G8). O merge em `develop` encerra esta
   estratégia; a promoção `develop → main` é ato posterior e separado
   (`pr-production`, com certificação), nunca o primeiro PR.

### 7.3 Preservação do trabalho não commitado A1+A2 (inventário, nada tocado)

- **Branch atual:** `feat/android-native` @ `0ed4df3`, zero commits à frente
  de `origin/main`, **nada staged**.
- **Modificados não staged (20 arquivos, 476+/157−):** backend mobile em
  `prisma/schema.prisma`, `AuthenticationTokenService.ts`, `sessionHelper.ts`,
  `sessionRegistry.ts`, `dashboard-status.ts`, `sync.ts` e 8 rotas
  `auth/*`; no Android, `android/.gitignore`, `AndroidManifest.xml`,
  `gradle.properties` modificados e a TWA removida (`app/build.gradle`,
  `settings.gradle`, `WattFlowActivity.java` deletados).
- **Não rastreados não ignorados (63 arquivos):** `android/` 26 (scaffold
  Kotlin `.kts`, catálogo de versões, fontes `app/ core/ data/ ui/`, `res/`,
  testes e `src/dev/`), `docs/` 22 (relatórios/planos novos), `src/` 5
  (`mobileSessionHelper.ts`, endpoints `refresh`/`logout-device`, 2 testes de
  contrato), `prisma/` 1 (migration de sessões mobile) e 9 artefatos locais
  da máquina/sessão.
- **Regra de preservação:** permanecer nesta branch (a troca de branch não é
  necessária — a base já é o conteúdo sincronizado do passo 2 da §7.2, e um
  `switch develop` nos termos de `commit-wattflow:16` só arriscaria o
  working tree); janela de escritor único durante os commits do GitOps
  (A1/A2 não editam os mesmos arquivos em paralelo); antes de qualquer
  troca futura de branch, salvar `git diff` + lista de não rastreados fora
  do repo como snapshot reversível.

### 7.4 Critério para declarar a branch pronta para os commits do GitOps

Pronta somente quando **todos** valem, conferidos com saída real na hora:
(1) fetch feito e hashes reconferidos (`feat` == `0ed4df3`, sem commit local
surpresa à frente de `main`); (2) sincronização do passo 2 executada
(`origin/develop == 0ed4df3`) **ou** waiver explícito do dono registrado —
não recomendado; (3) inventário §7.3 reconferido sem arquivos novos fora do
esperado e sem nomes de segredo (`.env*`, `*.jks`, `*.keystore`,
`key.properties`, `google-services.json`) em qualquer lista de stage;
(4) agrupamento de commits apresentado e confirmado pelo dono
(`commit-wattflow:47`); (5) baseline de testes declarada por A1+A2/UnitTest
(incluindo os testes de contrato novos) e revisão do Sentinel agendada para
o diff. Qualquer item falso = **não pronta**; em especial, `origin/develop`
não-ancestral ou divergência real nova interrompe o passo em vez de forçar
qualquer operação.








