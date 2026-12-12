# Impl M3 — Tela de Automações (PixelCraft)

- **Branch confirmada antes de codar:** `feat/android-native`.
- **Contrato consumido:** `docs/android-native/impl-m3-backend.md` (GET com `data.updatedAt`, POST único transacional com `advanced` + `expectedUpdatedAt`, 409 tipado `automations_conflict` com a versão atual, load falho = 500 `automations_unavailable`, sem configuração = defaults do servidor com `updatedAt: null`) + plano SS5.3 + inventário UX SS3.4 + auditoria C07/C08/C09 + Pulse B2.
- **Escopo:** somente `android/` + este relatório. Sem commits, sem backend web, sem EcoFlow real.
- **Anti-clobber (lição F4B/F4F):** antes de editar, staging e `android/` real foram conferidos arquivo a arquivo (timestamps/comprimentos idênticos nos compartilhados; marcador D1/F3G presente nas duas cópias; nenhuma edição paralela posterior nas últimas 3h além das já fundidas). A cópia final foi **arquivo a arquivo** (10 arquivos), nunca a árvore inteira. Ao final, a correção D1 foi reconferida no destino.

## 1. Implementado

### 1.1 Acesso (`AutomationsApi` + DTOs + DI)

- `data/remote/api/AutomationsApi.kt` (novo): `GET /api/automations`, `GET /api/settings` (grupo avançado) e **um** `POST /api/automations` com header `Idempotency-Key` explícito por intenção. Nunca dois POSTs (fecha o partial save C07).
- `data/remote/dto/AutomationsDtos.kt` (novo): respostas/limiares com `updatedAt` (versão otimista; `null` = nunca configurado), os 23 campos `advanced` tipados com faixas do schema do servidor, e o request com `expectedUpdatedAt` + `advanced`.
- `AppError.Conflict409` ganhou `serverVersion` (o `data.updatedAt` do corpo 409, extraído na mesma leitura única do body).
- O `Json` do Retrofit passou a `explicitNulls = false`: `expectedUpdatedAt: null` omitido (o zod aceita ausência, rejeitaria null), intermediários nulos omitidos.
- Provider Hilt `provideAutomationsApi`; navegação: rota `automations` no NavHost, entrada pelo botão **Automações** no Dashboard (sem abas mortas), voltar pela AppBar, 401 da sessão volta ao login limpando a pilha.

### 1.2 `AutomationsViewModel` (novo)

- **Load tipado (B2):** nasce `Loading`; os dois GETs (automations + settings advanced) disparam em paralelo sob epoch. Qualquer falha (500 `automations_unavailable`, rede, 5xx) vira `LoadError` com a mensagem — **nenhum default é apresentado como valor atual e Salvar fica bloqueado** (`save()` exige estado `Loaded`; fora dele, 0 POST). `updatedAt: null` do servidor ⇒ estado Loaded **não-configurado**: defaults do servidor marcados como padrão, editáveis.
- **Edição:** limiares com clamp cruzado (desliga < liga), master, histerese 2–30 min e os 23 campos avançados (sliders/steppers com unidade e switches; horários HH:mm como texto validado no VM). `dirty` é derivado do baseline do servidor (não de flag manual).
- **Dirty guard (C09):** `reload()` com edição em andamento abre confirmação de descarte e **não** toca o formulário; cancelar preserva a edição; confirmar recarrega. Loads tardios são descartados por epoch.
- **Salvar:** **um único POST transacional** (thresholds + advanced + `hysteresisWindowMinutes` + `expectedUpdatedAt` = versão lida no load), trava de voo atômica (`saveInFlight` + estado `Saving`), **uma chave de idempotência por intenção**: timeout ambíguo/429/409-em-andamento/5xx mantêm a chave para o retry manual; edição após a intenção ambígua ⇒ intenção nova (payload diferente nunca reusa a chave); erro de negócio/validação limpa a chave. Validação cruzada local (limiares, horários, min<max) retorna `ValidationError` com **0 POST**.
- **409 conflict:** estado explícito com a **versão atual do servidor** (do corpo do 409), formulário e `dirty` intactos, nada persistido. Escolhas nomeadas, nunca loop automático nem sobrescrita silenciosa: **Recarregar do servidor** (descarta via confirmação) ou **Manter minhas alterações e salvar** (intencão **nova**, chave nova, `expectedUpdatedAt` = versão do 409).
- **Outros estados:** erro de negócio (200 `success:false`), 429 com contagem por `Retry-After` bloqueando o retry até a janela, offline ambíguo **sem enfileirar** (retry manual com a mesma chave), 401 limpa a sessão, 5xx retryável com a mesma chave. Sucesso só após a resposta; a nova versão (`data.updatedAt`) vira o baseline e limpa o dirty.

### 1.3 Tela (`ui/automations/AutomationsScreen.kt`, novo)

- Scaffold com AppBar (Voltar + Recarregar), **barra inferior fixa** com "Alterações não salvas" quando sujo e botão Salvar (habilitado só com edição pendente fora de voo/429; **desabilitado também em Loading/LoadError**, tornando o bloqueio visível).
- Grupo 1 completo: master, explicação em linguagem de intenção ("Liga a bateria em X% · volta à rede em Y%"), sliders de limiares e histerese.
- Grupos avançados **recolhíveis** com switch-mestre no cabeçalho, resumo de uma linha quando fechados e feedback de salvamento por estado (sucesso/erro/429/offline/em-andamento/conflito com as duas escolhas). Diálogo de descarte no reload com edição. Rodapé honesto no grupo Diurna/Adaptativa: a previsão solar não é carregada nesta tela (sem chamada inventada).

## 2. Testes (oráculo = contador de POST/chaves no fake)

`ui/automations/AutomationsViewModelTest.kt` (novo, 6 testes) + `FakeAutomationsApi` em `test/support/TestFakes.kt`:

1. `load_failure_bloqueia_salvar_zero_post_e_retry_carrega` — GET 500 tipado ⇒ `LoadError`; `save()` nesse estado emite **0 POST**; corrigir o servidor + retry carrega os valores reais (88/33, versão V0).
2. `salvar_valido_um_post_com_expected_e_chave` — edição + salvar = **1 POST** com `expectedUpdatedAt = V0`, chave `[key-1]`, `advanced` do settings (reserva 85); sucesso limpa o dirty e adota a versão nova da resposta.
3. `conflito_409_nao_sobrescreve_e_expoe_estado_com_versao` — 409 `automations_conflict` ⇒ estado `Conflict` com a versão do servidor, formulário (80) e dirty intactos, versão conhecida segue a antiga, 1 POST; escolha explícita de salvar por cima emite o 2º POST como **intenção nova** (`key-2`) com `expectedUpdatedAt` = versão do 409.
4. `retry_ambiguo_reusa_a_mesma_chave` — timeout após salvar ⇒ `OfflineAmbiguous` sem enfileirar; retry manual reusa `key-1` (chaves `[key-1, key-1]`) e conclui `Saved`.
5. `dirty_guard_reload_nao_perde_edicao_sem_confirmacao` — mudança externa durante a edição: `reload()` só abre a confirmação (formulário intacto em 80), cancelar preserva, confirmar descarte carrega a versão externa (70, V1).
6. `hora_invalida_valida_sem_post` — horário `99:99` ⇒ `ValidationError` com **0 POST**.

## 3. Resultados reais

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 2m 32s

testDevDebugUnitTest (test-results/*.xml):
  AppErrorTest .................... 3 tests
  IdempotencyKeyInterceptorTest ... 3 tests
  TokenAuthenticatorTest .......... 6 tests (inclui replay D1)
  TokenAuthenticatorTransientTest . 5 tests
  SessionRepositoryTest ........... 12 tests (inclui logout proativo D1)
  TelemetryRepositoryTest ......... 8 tests
  AutomationsViewModelTest ........ 6 tests (novo, M3)
  ControlViewModelTest ............ 8 tests
  LoginViewModelTest .............. 5 tests
  TOTAL ........................... 56 tests, 0 failures/errors/skipped

lintDevDebug: 0 errors, 33 warnings (os mesmos do scaffold)
APK dev debug: 11.173.993 bytes
```

Antes: 50 testes. Depois: **56 testes** (+6). Correção paralela reconferida no destino após a cópia: bloco D1/F3G no `logout()` do `SessionRepository` (linha 260).

Ambiente: `JAVA_HOME=<LOCALAPPDATA>\Programs\Temurin\jdk-17`, `ANDROID_HOME=<LOCALAPPDATA>\Android\Sdk`. Sem emulador nesta fatia.

## 4. Arquivos (somente `android/`, cópia arquivo a arquivo)

Novos: `data/remote/api/AutomationsApi.kt`, `data/remote/dto/AutomationsDtos.kt`, `ui/automations/AutomationsViewModel.kt`, `ui/automations/AutomationsScreen.kt`, `test/ui/automations/AutomationsViewModelTest.kt`.

Alterados: `core/di/NetworkModule.kt` (API + `explicitNulls=false`), `core/network/AppError.kt` (`Conflict409.serverVersion`), `app/WattFlowNavHost.kt` (rota), `ui/dashboard/DashboardScreen.kt` (botão Automações), `test/support/TestFakes.kt` (`FakeAutomationsApi`).

## 5. Desvios e pendências declaradas

1. **Previsão solar fora da tela:** o grupo Diurna/Adaptativa não chama `/api/weather/forecast` nesta fatia (a missão não lista o endpoint); o rodapé declara isso em vez de silenciar.
2. **Limpar horário intermediário não persiste como nulo:** campos ausentes no `advanced` são ignorados pelo servidor (contrato atual); esvaziar o campo localmente equivale a não tocar — limitação do contrato, igual à web.
3. **Dois GETs sequenciais por epoch no load** (paralelos entre si, um retry manual): sem polling/recarga automática — mudança externa só aparece via Recarregar (com dirty guard) ou no 409 tipado ao salvar, que é o desenho do contrato.
4. **Sem shell de abas ainda:** a entrada para Automações é um botão nomeado no Dashboard (e Voltar na AppBar); a bottom-nav de 5 abas entra quando os destinos existirem.
