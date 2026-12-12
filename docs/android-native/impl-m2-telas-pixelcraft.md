# Impl M2 — Telas/ações de controle (PixelCraft)

- **Branch confirmada antes de codar:** `feat/android-native`.
- **Contrato consumido:** `docs/android-native/impl-m2-backend.md` SS5/SEN-06 (lido antes de codar, conforme a missão) + plano SS5.2/SS4 + inventário UX SS3.3/3.4 (nível 2 storm / nível 3 test-control) + auditoria C01/C07.
- **Escopo:** somente `android/` + este relatório. Sem commits, sem backend web, sem EcoFlow real (fixture só no smoke do E2EGuardian), nenhum outro marco (sync/automações/settings/perfil fora).

## 1. Implementado

### 1.1 Acesso e DTOs

- `data/remote/api/ControlApi.kt` (novo): `POST /api/test-control` e `POST /api/storm-mode`, ambos com `@Header("Idempotency-Key")` **explícito por intenção** (o interceptor genérico do A2 só adiciona chave quando o header está ausente).
- `data/remote/dto/ControlDtos.kt` (novo): payloads/respostas fiéis ao servidor — test-control responde HTTP 200 com `success:false` em erro de negócio; storm devolve `data.isStormModeActive` + `acSwitchedToGrid`.
- `TelemetryUiData` ganhou `isStormModeActive` (do último `dashboard-status`) e `dashboardPollCount` (sequência de polls p/ readback); `DashboardUiState` espelha o storm para o rótulo do botão.
- DI: `provideControlApi` + `provideIntentIdGenerator` (UUID por intenção; contador determinístico nos testes).

### 1.2 `ControlViewModel` (novo, `ui/dashboard/ControlViewModel.kt`)

Disciplina única para as duas ações físicas (plano SS4, fecha C01 no nativo):

- **Trava de voo atômica** (`AtomicBoolean`, uma para AC+storm serializados): segundo toque/Enter durante o voo retorna sem POST. O `disabled` dos botões é só consequência visual.
- **Idempotência por intenção:** chave gerada **uma vez** na confirmação; retry após timeout ambíguo/offline/429/409-em-andamento/5xx **reusa a mesma chave** com o mesmo payload; intenção nova (nova confirmação) gera chave nova. Chave é descartada em sucesso confirmado, erro de negócio e dismiss.
- **Test-control AC (N3):** diálogo com palavra tipada exata `LIGAR`/`DESLIGAR` (trim+uppercase no VM; inválida = 0 POST e diálogo segue aberto; cancelar = 0 POST; IME Done confirma pelo mesmo caminho com guarda).
- **Storm (N2/Pulse D8):** ligar abre bottom sheet com a consequência ("A bateria ficará reservada e a casa passará a usar a rede até você desativar…") + Confirmar/Cancelar; desligar é **1 toque** direto.
- **Resultado honesto em 3 tempos:** enviando → aguardando confirmação do equipamento → confirmado só com **readback real** (AC: snapshot novo com `acOutputEnabled` desejado; storm: poll posterior ao comando com o estado desejado). Sem readback em 15s ⇒ estado **Não confirmado** nomeado; contagem de ciclos nunca é local (vem do servidor via telemetria). Se o storm liga sem `acSwitchedToGrid`, a mensagem acrescenta que a comutação imediata da AC não foi confirmada.
- **Taxonomia de erro:** negócio 200 `success:false` ⇒ erro com a mensagem do servidor (UI destravada, sem retry cego); 429 ⇒ contagem regressiva por `Retry-After` (injetado pelo relógio) bloqueando retry até a janela; offline/timeout ⇒ **bloqueado sem enfileirar** (intenção parada, retry manual com a mesma chave); 409 em andamento ⇒ retryável com a mesma chave; 409 reutilizado/400 ⇒ terminal; 401 ⇒ limpa a sessão (NavHost volta ao login); 5xx ⇒ retryável com a mesma chave (o servidor libera a chave no 500).

### 1.3 UI no Dashboard (`ui/dashboard/DashboardScreen.kt`)

- Seção **Controles** (visível quando `isConfigured == true`; sem estação configurada segue o banner BYOK do M1): linha de estado do Modo Tempestade lido da telemetria, botão Ativar (abre sheet) ou Desativar (1 toque), botões Ligar/Desligar AC (teste) abrindo o diálogo de palavra.
- Feedback por ação com texto e `contentDescription` em pt-BR: enviando, aguardando confirmação, confirmado (mensagem do servidor), erro de negócio, aguarde Xs (429), sem conexão/nada enfileirado, requisição em andamento, não confirmado — sempre com Tentar novamente (quando retryável) ou Dispensar. Alvos ≥48dp; nenhum controle finge agir.

## 2. Incidente de cópia paralela (D1) e fusão

Durante a cópia em massa do staging para `android/`, a correção **D1/F3G** paralela (`impl-d1-logout-fix.md`, mesma tarde) em `SessionRepository.kt`/`SessionRepositoryTest.kt` foi sobrescrita pela cópia desta fatia — detectado pela contagem da suíte (46 em vez de 47) antes de concluir. Correção aplicada nesta mesma fatia: a renovação proativa única no logout (tryLock sob o mutex do repositório, sem disputar com restore em voo, skip do logout-device em falha terminal) foi **fundida de volta** ao `logout()` com o seu teste (`logout_com_access_vencido_renova_antes_de_revogar`), e só esses dois arquivos foram recopiados. O teste D1 do `TokenAuthenticatorTest` (replay no logout-device) não estava no staging e permaneceu intacto. Suíte final confere: 39 (F3F) + 2 (D1) + 6 (ControlVM) = **47**.

## 3. Testes (oráculo = contador de POST/chaves no fake)

`ui/dashboard/ControlViewModelTest.kt` (novo, 6 testes) + `FakeControlApi` em `test/support/TestFakes.kt` (contadores e chaves registradas):

1. `duplo_toque_na_confirmacao_emite_um_post_e_confirma_no_readback` — confirmação dupla durante voo com gate = **1 POST**, chave `[key-1]`, `Sending` travado; sucesso + snapshot SSE novo com AC ligado ⇒ `Confirmed`.
2. `cancelar_e_palavra_invalida_emitem_zero_post` — cancelar = 0 POST; palavra inválida = 0 POST com `WordRejected`; corrigir = exatamente 1 POST.
3. `erro_de_negocio_200_success_false_exibe_erro_sem_travar` — 200 `success:false` ⇒ `BusinessError` com a mensagem do servidor, `isBusy=false`, dismiss volta a Idle.
4. `retry_da_mesma_intencao_reusa_chave_com_um_unico_efeito` — servidor fake executa e perde a resposta (timeout ambíguo): estado offline ambíguo; retry manual reusa `key-1` (chaves `[key-1, key-1]`, **1 efeito físico**) e o readback confirma.
5. `storm_sheet_cancela_zero_post_e_desligar_e_um_toque` — abrir/cancelar sheet = 0 POST; confirmar ligar = 1 POST `true` + confirma no poll; desligar em 1 toque = 1 POST `false` + confirma no poll.
6. `storm_429_bloqueia_retry_ate_a_janela_com_a_mesma_chave` — 429 `Retry-After: 30`: retry dentro da janela não emite POST; após 31s do relógio falso, retry emite com a **mesma** chave.

## 4. Resultados reais

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 1m 26s

testDevDebugUnitTest (test-results/*.xml):
  AppErrorTest .................... 2 tests
  IdempotencyKeyInterceptorTest ... 3 tests
  TokenAuthenticatorTest .......... 6 tests (5 F3F + 1 D1)
  TokenAuthenticatorTransientTest . 5 tests (F3F)
  SessionRepositoryTest ........... 12 tests (11 F3F + 1 D1 fundido)
  TelemetryRepositoryTest ......... 8 tests
  ControlViewModelTest ............ 6 tests (novo, M2)
  LoginViewModelTest .............. 5 tests
  TOTAL ........................... 47 tests, 0 failures/errors/skipped

lintDevDebug: 0 errors, 33 warnings (os mesmos do scaffold)
APK dev debug: 11.123.377 bytes
```

Ambiente: `JAVA_HOME=<LOCALAPPDATA>\Programs\Temurin\jdk-17`, `ANDROID_HOME=<LOCALAPPDATA>\Android\Sdk`. Sem emulador nesta fatia (smoke com fixture é do E2EGuardian).

## 5. Arquivos (somente `android/`)

Novos: `data/remote/api/ControlApi.kt`, `data/remote/dto/ControlDtos.kt`, `ui/dashboard/ControlViewModel.kt`, `test/ui/dashboard/ControlViewModelTest.kt`.

Alterados: `core/di/NetworkModule.kt` (ControlApi + gerador de chave), `data/repository/TelemetryRepository.kt` (storm + pollCount no estado), `data/repository/SessionRepository.kt` (**fusão D1**: renovação proativa no logout), `ui/dashboard/DashboardViewModel.kt` (espelho stormActive), `ui/dashboard/DashboardScreen.kt` (seção Controles + sheet + diálogo), `test/support/TestFakes.kt` (`FakeControlApi`), `test/data/repository/SessionRepositoryTest.kt` (teste D1 fundido).

## 6. Desvios e pendências declaradas

1. **Sincronizar manual do SS5.2 não entrou:** os bullets desta missão são test-control + storm; o sync fica para a fatia seguinte (nenhum botão morto no lugar).
2. **Alvo `ECOFLOW_TELEMETRY` omitido:** a missão pede LIGAR/DESLIGAR; o teste de telemetria da web não ganhou botão equivalente.
3. **Readback do storm depende do poll de 5s** do repositório (o SSE não carrega o flag): ligar/desligar confirma no próximo poll; sem poll em 15s vira Não confirmado honesto.
4. **Dois motores de refresh** (mutex do `SessionRepository` × lock do `TokenAuthenticator`) seguem separados — risco residual já registrado no log do D1, follow-up de unificação no próximo marco.
5. A seção Controles só aparece com `isConfigured == true`; com o estado ainda desconhecido ela fica oculta até o primeiro poll — comandos físicos sem BYOK não são oferecidos.
