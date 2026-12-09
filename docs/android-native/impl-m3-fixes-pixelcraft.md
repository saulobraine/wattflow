# Impl M3 Fixes — bloqueio M3T-B1 (PixelCraft)

- **Branch confirmada antes de codar:** `feat/android-native`.
- **Base:** revisão `docs/android-native/review-m3telas-sentinel.md` (APROVADO COM AJUSTES; bloqueio M3T-B1 P2) + meu `impl-m3-telas-pixelcraft.md`.
- **Escopo:** somente `android/` + este relatório. Sem commits, sem backend web.
- **Anti-clobber:** staging (`stageM1`) conferido linha a linha contra o `android/` real antes de editar (3 arquivos idênticos: VM 584 linhas, Screen 957, teste 314 — diff zero); cópia final **arquivo a arquivo** (3 arquivos). D1/F3G reconferido no destino após a cópia (`SessionRepository.kt:266`, bloco proativo do logout presente); contagem monotônica 56 → 59 sem regressão.

## 1. Correção do M3T-B1 (obrigatória)

O mecanismo, conforme a revisão: `save()` (botão Salvar) reutilizava `pendingSaveKey` sem comparar o payload — quem comparava era só o `retrySave()`. Sequência: salvar ⇒ timeout ⇒ `OfflineAmbiguous` (chave retida) ⇒ editar ⇒ Salvar ⇒ POST payload-novo + chave-velha ⇒ servidor `409 idempotency_key_reused` (sem `data.updatedAt`) ⇒ `Conflict(serverVersion=null)` ⇒ "Manter minhas alterações" lançava com `expectedUpdatedAt = null` ⇒ caminho legado **sem versão** sobrescrevia silenciosamente — exatamente a perda que o 409 existe para impedir. Duas omissões somadas, três arquivos:

### 1.1 Ponto único de decisão da chave no `launchSave`

- `launchSave(form, expectedVersion, forceNewKey = false)`: a chave pendente só é reutilizada se `pendingSaveForm == form`; payload divergente (qualquer campo editado após a ambiguidade) gera chave **nova antes do POST** e registra o par novo. Cobre `save`, `retrySave` e `saveOverServerVersion` de uma vez — o par misto (payload novo + chave velha) não é mais construível pelo cliente.
- O bloco de comparação que vivia no `retrySave()` foi removido (a checagem duplicada sai; resta um ponto só). Semântica do retry preservada: mesmo formulário = mesma chave.
- `saveOverServerVersion` passa `forceNewKey = true`: salvar sobre a versão do 409 é intenção **nova** por definição (o `expectedUpdatedAt` mudou; reusar a chave do POST que sofreu o 409 recriaria par divergente no servidor).

### 1.2 Nunca sobrescrever sem versão do servidor

- `saveOverServerVersion()`: `conflict.serverVersion ?: return` — 409 sem versão (ex.: `idempotency_key_reused`) não é conflito de versão; o VM recusa por construção (0 POST, estado `Conflict` preservado), defesa além da UI.
- Tela: o botão "Manter minhas alterações e salvar" só é composto quando `state.serverVersion != null`; sem versão, o texto declara "O servidor não informou a versão atual" e a única saída oferecida é **Recarregar do servidor** (começar do estado atual, com o dirty guard de sempre).

## 2. Ajustes N aplicados

- **N1 — descarte durante load em voo:** `confirmReloadDiscard()` agora retorna sem limpar `confirmingDiscard` quando `loadInFlight` está ativo — o diálogo fica aberto em vez de o gesto sumir em silêncio (o CAS ignoraria o load e a flag já teria sido limpa). Quando o voo termina, o novo `Loaded` (flag `false` por construção) fecha o diálogo já com os dados novos.
- **N4 — espelho da histerese:** verificado contra o backend atual (`src/pages/api/automations.ts`): o GET da config existente usa `?? 5` (:96, :175, :185) e o caminho sem-config usa `?? 12` (:284) — os dois **sempre enviam valor**, então o espelho `?: 5` do VM (que espelha o primeiro) só dispara fora de contrato. Comentário no ponto do espelho registra a regra "se o fallback do backend mudar, alinhar aqui na mesma fatia". Nenhum valor antigo a corrigir (o espelho já era 5); os demais espelhos (90/30/85/20.0/17:30…) seguem conferidos no M3.

## 3. Backlog registrado (com dono)

- **N2 — Recarregar durante `Saving`:** um `load()` que completa durante o save publica `Loaded(idle)` e zera a pendente; o voo termina consistente (sem perda além do descarte já confirmado), mas o Recarregar deveria esperar o voo. Dono: PixelCraft, junto da tela de settings do M3 (mesma superfície).
- **N3 — limpar horário intermediário não persiste:** contrato atual ignora ausentes (igual à web); correção é de backend (aceitar null explícito). Dono: Backend (contrato M3); a tela de settings herda a decisão conscientemente.

## 4. Testes novos (3, oráculo = POSTs/chaves registrados)

Mesma convenção da suíte (contador no `FakeAutomationsApi` — o papel do contador MockWebServer pedido na missão, como nos CTs 1–6 já revisados): `AutomationsViewModelTest.kt` 6 → 9.

1. `ambiguo_editar_salvar_gera_chave_nova_sem_conflito` — salvar ⇒ `IOException` (ambíguo, `key-1`) ⇒ editar 80→75 ⇒ **Salvar pelo botão** ⇒ 2 POSTs, chaves `[key-1, key-2]`, payload novo (75) no 2º, estado `Saved` — nunca `Conflict(null)`.
2. `ambiguo_salvar_sem_editar_reusa_chave_via_botao` — ambíguo ⇒ Salvar sem editar ⇒ chaves `[key-1, key-1]` (1 efeito no servidor), `Saved`.
3. `conflito_409_sem_versao_nao_oferece_sobrescrita` — 409 `idempotency_key_reused` (sem `data.updatedAt`) ⇒ `Conflict(serverVersion=null)` observável ⇒ `saveOverServerVersion()` é no-op: **0 POSTs novos**, formulário (80) e dirty intactos.

## 5. Resultados reais

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 1m 0s

testDevDebugUnitTest (test-results/*.xml):
  AppErrorTest .................... 3 tests
  IdempotencyKeyInterceptorTest ... 3 tests
  TokenAuthenticatorTest .......... 6 tests
  TokenAuthenticatorTransientTest . 5 tests
  SessionRepositoryTest ........... 12 tests (D1 intacto)
  TelemetryRepositoryTest ......... 8 tests
  AutomationsViewModelTest ........ 9 tests (6 + 3 novos M3T-B1)
  ControlViewModelTest ............ 8 tests
  LoginViewModelTest .............. 5 tests
  TOTAL ........................... 59 tests, 0 failures/errors/skipped

lintDevDebug: 0 errors, 33 warnings (os mesmos do scaffold)
APK dev debug: 11.277.720 bytes
```

Antes: 56 testes. Depois: **59 testes** (+3). Regressão zero: os 6 CTs do M3 seguem verdes (o de conflito com versão continua provando a intenção nova `key-2` sobre a versão do 409).

## 6. Arquivos (somente `android/`, cópia arquivo a arquivo)

- `ui/automations/AutomationsViewModel.kt` — decisão de chave no `launchSave` (ponto único), guarda sem-versão no `saveOverServerVersion`, N1 no `confirmReloadDiscard`, comentário N4 no espelho.
- `ui/automations/AutomationsScreen.kt` — botão de sobrescrita só com `serverVersion != null` + texto honesto sem versão.
- `test/ui/automations/AutomationsViewModelTest.kt` — helper `reused409()` + `successEcho()` e os 3 testes do M3T-B1.

Ambiente: `JAVA_HOME=<LOCALAPPDATA>\Programs\Temurin\jdk-17`, `ANDROID_HOME=<LOCALAPPDATA>\Android\Sdk`. Sem emulador nesta fatia.
