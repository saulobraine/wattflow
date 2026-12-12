# Impl M5 — Telas de Ajustes (BYOK mascarado/versionado) + Dispositivos/Cargas (PixelCraft)

- **Branch confirmada antes de codar:** `feat/android-native`.
- **Contrato consumido (congelado, aprovado F7F):** `docs/android-native/impl-m5-backend.md` §§1–6 + `impl-ct-testnotification-discover.md` (A2/A3/A5) + `plano-app-nativo.md` §5.5 + `certificacao-m4-certifier.md` §3 (R-M4-3/R-M4-4 fora desta fatia). Schema de escrita conferido em `src/infrastructure/security/apiSchemas.ts:88` (`settingsPostBodySchema`).
- **Escopo:** `android/` (telas M5 + testes JVM) + **somente** o fix web A3 em `src/pages/settings.tsx`. Sem backend `src/pages/api/**`, sem commits.
- **Anti-clobber:** staging (`stageM1`) conferido linha a linha contra o `android/` real antes de editar (Dashboard/NavHost/NetworkModule/TestFakes diff-zero); cópia final **arquivo a arquivo** (16 arquivos android + 1 web). Marcadores herdados reconferidos no destino: M3T-B1 (`AutomationsViewModel.kt:382,402`), M4T-1 (`pendingRange` em `StatisticsViewModel.kt:123`), confinamento IO do export (`StatisticsRepository.kt:124`), D1 pela suíte do `SessionRepositoryTest` (12/12).

## 1. Contrato aplicado por endpoint

| Endpoint | Aplicação na tela |
| :--- | :--- |
| `GET /api/settings` | Sem `data` ⇒ estado **Unconfigured** (wizard); com linha ⇒ só flags/máscaras + `data.updatedAt` como versão. DTO captura as seções exibidas + leitura BMS/ATS; resto absorvido por `ignoreUnknownKeys` |
| `POST /api/settings` | Sempre com `expectedUpdatedAt` lido do GET. Corpo montado **só com campos graváveis** do schema (server-owned e ecos de leitura fora — a lista exata do freeze §2 foi respeitada campo a campo). Ausência = não toca (partial). Secreto vazio = omitido (mantém o armazenado); digitado = substitui. 409 `settings_conflict` ⇒ estado com a versão do servidor e escolhas explícitas; 400 `version_required` ⇒ estado nomeado, sem retry automático. Linha sem versão no GET ⇒ salvar bloqueado com o mesmo estado nomeado, nunca caminho feliz |
| `POST /api/devices/discover` | Handler só lê; a tela lista e **nunca auto-seleciona**. Lista vazia = sucesso honesto (`count:0`). Endpoint inválido ⇒ erro tipado visível (`invalid_endpoint_region`). Escolher preenche o formulário (dirty); trocar serial já salva exige confirmação nomeada (“controlar {nome} · SN ••••{finais}”) **antes** do POST de settings |
| `POST /api/test-notification` | Sempre 200 no desfecho ⇒ tratado **pelo corpo** (`success`/`errorDetails`), nunca por status. Só TELEGRAM/WHATSAPP nesta tela (WEB_PUSH não prometido como push — A5). Falha de entrega em 200 mostra `errorDetails` na tela |
| `GET /api/battery/health` | Nulos = indisponível (`—`), nunca zero fabricado; 404 ⇒ estado nomeado **NotConfigured**. `ecoFlowStatus` null ⇒ “sem handshake registrado”. `batteryPercentage` é parâmetro do simulador — jamais SOC (ver appliances) |
| `GET/POST/DELETE /api/appliances` | GET com seed idempotente do servidor; totais do simulador **do servidor** (nunca recalculados). Criar duplicado ⇒ 409 `duplicate_appliance_name` visível. Toggle em lote via `applianceIds`. Excluir só com confirmação nomeada |

Suporte local mínimo e necessário: `AppError.Validation` ganhou `errorCode` aditivo (default null) para tipar `version_required`/`invalid_endpoint_region` — os testes existentes do `AppErrorTest` seguem verdes.

## 2. Telas e estados

- **Entrada:** botão nomeado **Ajustes** no Dashboard; o banner BYOK do M1 vira card navegável para Ajustes (B1 fecha aqui — sem botão morto).
- **Wizard BYOK (não configurado):** 3 passos com Voltar/Cancelar — (1) onde pegar a chave (instrução), (2) colar credenciais, (3) descobrir e **escolher** o serial, com confirmação nomeada antes do save de criação. Cancelar em qualquer ponto não persiste nada (0 POST provado em CT).
- **Seções que salvam separadas** (credenciais ≠ notificações ≠ economia/CAPEX), cada uma com trava de voo única + epoch + chave de idempotência por intenção decidida num ponto único no `launchSave` (payload igual reusa, divergente gera nova — padrão M3T-B1). Secreto salvo exibe “salvo •••• (toque para substituir)”; tocar sem digitar mantém o armazenado (payload omite o campo).
- **Testar por canal** (Telegram/WhatsApp) com resultado pelo corpo e `errorDetails` visível.
- **Dispositivos (leitura):** BMS/health (null ⇒ `—`), handshake, ATS (ciclos/vida útil/última troca) com origem honesta. Parâmetros de hardware (limiares térmicos editáveis) ficam como ação nomeada separada — **backlog** (§5), aqui só exibição.
- **Cargas e simulador:** lista com toggles, adicionar (409 tratado), excluir com confirmação nomeada, simulador único a partir dos totais do servidor; sem dado ⇒ `—`.
- **Estados em tudo:** loading rotulado (skeleton), empty honesto, erro com retry, offline bloqueia salvar/testar/excluir **sem enfileirar** (intenção ambígua só tenta de novo manualmente, com a mesma chave se o payload não mudou), 429 por `Retry-After` da ação sem loop, 401 → login. Dirty guard com confirmação de descarte ao recarregar e ao sair (voltar do sistema incluso). Nenhum log com corpo/segredo.

## 3. Fix web A3

`src/pages/settings.tsx:345`: `/api/ecoflow/discover-devices` (inexistente) → `POST /api/devices/discover` (rota real). Diff de **1 linha** conferido (`git diff --numstat` 1/1). Grep em `src/` + `e2e/`: esse era o **único** chamador da rota velha. Resíduo nomeado para o dono web (fora do diff mínimo desta missão): a página lê `json.data.devices`, mas o handler real responde `devices`/`count` no nível raiz (freeze §3) — ajustar a leitura do corpo é da fatia web seguinte. Sem build web nesta fatia (mudança é literal de URL; `tsc` já cobre os tipos do backend).

## 4. Testes (oráculo = requests/chaves/contadores do fake)

`ui/settings/SettingsViewModelTest.kt` (12) + `ui/appliances/AppliancesViewModelTest.kt` (5) + `FakeSettingsApi`/`FakeAppliancesApi` em `TestFakes`:

1. `get_sem_data_vira_unconfigured_e_wizard_cria_sem_versao` — GET sem `data` ⇒ Unconfigured; save do wizard cria **sem** `expectedUpdatedAt` e carrega o secreto digitado.
2. `secret_vazio_mantem_armazenado_e_digitado_substitui` — payload omite `ecoflowAccessSecret` sem digitação; com digitação, carrega o novo valor; pós-save campo limpo e dirty zerado.
3. `conflito_409_oferece_versao_nova_sem_sobrescrever` — estado `Conflict` com a versão do servidor, edição intacta; escolha explícita = intenção nova (chave nova) sobre a versão do 409.
4. `version_required_vira_estado_nomeado_sem_retry_automatico` — 400 tipado ⇒ estado nomeado, exatamente 1 chamada mesmo após `advanceUntilIdle`.
5. `discover_escolher_nao_salva_e_serial_nova_exige_confirmacao` — escolher = 0 POST; salvar com serial divergente abre confirmação nomeada (0 POST); cancelar = 0; confirmar = 1 POST com o serial novo.
6. `discover_endpoint_invalido_e_erro_tipado` — `invalid_endpoint_region` visível como erro tipado.
7. `test_notification_falha_com_200_mostra_error_details` — `success:false` em 200 ⇒ detalhe do corpo na tela.
8. `offline_salvar_nao_enfileira` — `IOException` ⇒ `OfflineAmbiguous`, 1 chamada mesmo após o relógio andar (nada enfileirado).
9. `duplo_toque_salvar_uma_intencao_uma_chave` — trava de voo: 1 POST, 1 chave.
10. `retry_ambiguo_reusa_chave_e_payload_mudado_gera_nova` — ambíguo → editar → salvar = chave nova com payload novo (padrão M3T-B1); sem editar reusaria (coberto pelo desenho único do `launchSave`).
11. `health_404_vira_not_configured` + `health_nulos_preservados_sem_zero_fabricado`.
12. Appliances: `simulador_usa_totais_do_servidor` (1050 W, “3h 30min”, parâmetro 80 rotulado como parâmetro), `duplicado_409_visivel`, `excluir_exige_confirmacao_cancelar_nao_deleta` (cancelar = 0 DELETE; confirmar = 1), `toggle_lote_e_recarrrega_do_servidor`, `offline_criar_nao_enfileira`.

## 5. Resultados reais

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 45s

testDevDebugUnitTest (test-results/*.xml):
  ... 85 testes anteriores, todos verdes (incl. SessionRepositoryTest 12 — D1)
  SettingsViewModelTest ........... 12 tests (novo, M5)
  AppliancesViewModelTest ......... 5 tests (novo, M5)
  TOTAL ........................... 102 tests, 0 failures/errors/skipped

lintDevDebug: 0 errors, 33 warnings (os mesmos do scaffold; 1 warning novo de
estilo de parametro corrigido na fatia antes do fechamento)
```

Antes: 85 testes. Depois: **102 testes** (+17). Regressão zero.

Ambiente: `JAVA_HOME=<LOCALAPPDATA>\Programs\Temurin\jdk-17`, `ANDROID_HOME=<LOCALAPPDATA>\Android\Sdk`. Sem emulador nesta fatia.

## 6. Arquivos

Android novos (10): `data/remote/dto/SettingsDtos.kt`, `data/remote/dto/AppliancesDtos.kt`, `data/remote/api/SettingsApi.kt`, `data/remote/api/AppliancesApi.kt`, `ui/settings/SettingsViewModel.kt`, `ui/settings/SettingsScreen.kt`, `ui/appliances/AppliancesViewModel.kt`, `ui/appliances/AppliancesScreen.kt`, `test/.../ui/settings/SettingsViewModelTest.kt`, `test/.../ui/appliances/AppliancesViewModelTest.kt`.

Android alterados (6): `core/network/AppError.kt` (`Validation.errorCode` aditivo), `core/di/NetworkModule.kt` (2 providers), `app/WattFlowNavHost.kt` (rotas settings/appliances), `ui/dashboard/DashboardScreen.kt` (botão Ajustes + banner navegável), `ui/statistics/PtBrFormatters.kt` (`celsius`/`volts`/`amps`), `test/support/TestFakes.kt` (2 fakes).

Web (1): `src/pages/settings.tsx:345` (rota A3).

## 7. Desvios e backlog nomeado

1. **Campos graváveis fora das três seções** (alertas detalhados, smart charging, auto-storm, tarifação horária, histerese adaptativa, limiares térmicos) não são editados nesta tela — pertencem às superfícies Automations/alertas já desenhadas; aqui eles simplesmente não são enviados (ausência = não toca, correto no contrato). Dono: PixelCraft, quando essas telas ganharem seção própria.
2. **Parâmetros de hardware editáveis** (limiares térmicos da seção Dispositivos): exibição somente nesta fatia; edição como ação nomeada separada depois. Dono: PixelCraft.
3. **Bottom-nav de 5 abas** segue fora (entrada por botões nomeados, como nas fatias anteriores — nada de destino morto). Dono: PixelCraft, quando perfil/sessões (M6) existirem.
4. **Hardening R-M4-3/R-M4-4** (estatísticas/dashboard): fatia própria posterior, conforme a missão — não tocado aqui.
5. **Web: leitura `json.data.devices`** (resíduo do A3 no corpo da resposta): dono ApexDev/web, fora do diff mínimo desta missão (§3).
6. **Discover sem schema zod no servidor (A6 do F7A)**: erros por campo seguem genéricos no backend; o cliente mapeia por status/corpo tipado que existe (`invalid_endpoint_region`). Dono: ApexDev.

---

## Apêndice F7J — pós-smoke M5 (toggle no ar + health presa; M5-P3a/P3b)

Branch `feat/android-native` reconfirmada; staging diff-zero vs real antes de editar; cópia arquivo a arquivo (6 arquivos: `AppliancesDtos.kt`, `AppliancesViewModel.kt`, `SettingsViewModel.kt`, `SettingsScreen.kt`, 2 testes); M3T-B1/M4T-1/D1 reconferidos no destino (suíte verde, arquivos intocados).

**Fix 1 (o único bloqueio do smoke) — DTO em lote com `action`.** O toggle em lote a partir do Android respondia 400 porque o `applianceBatchToggleSchema` do backend (`apiSchemas.ts:571-575`) exige o discriminador literal `action: z.literal("toggleSimulation")`, ausente do meu corpo. Correção mínima: `ApplianceBatchToggleRequestDto.action = "toggleSimulation"` (default, primeiro campo) em `AppliancesDtos.kt`. O CT `toggle_lote_e_recarrrega_do_servidor` agora assevera o literal. Sobrevive a qualquer troca de margem do servidor, porque o literal vem do próprio schema.

**Fix 2 (S6) — loading de saúde preso.** Causa-raiz no código anterior: o `loadHealth()` do `init` pode terminar **antes** de o settings montar o `Loaded` (404 pré-config), e `setHealthState` só aplicava a cópia se o estado já fosse `Loaded` — o resultado era descartado e o `Loaded` nascia com `health = Loading` para sempre. Correção, sem tocar em renderização: o resultado passa a morar também em `lastHealthState` (campo do VM) lido pelo `applyLoaded`; `loadHealth()` ganhou guarda de voo própria e sai do `Loading` em **todo** desfecho (404 ⇒ `NotConfigured`, rede/5xx ⇒ `Failed`, nulos ⇒ `Ready` com nulos). Ao (re)entrar na tela, `onScreenEntered()` (chamado por `LaunchedEffect(Unit)` na tela) recarrega automaticamente quando a health está em `Failed`/`NotConfigured` — botão manual segue como está.

**Micro-higiene F7H no mesmo código tocado (sem risco adicional):** M5-P3a — guarda `discoverInFlight` no `discover()` (duplo toque = 1 busca). M5-P3b — em `AppliancesViewModel`, o `busy` só cai ao fim do `load()` pós-mutação (sucesso) ou no erro (`setMutationError`); os `finally` de mutação não zeram mais antes do reload, e o `load()` bloqueado por 429 também libera o busy.

**CTs novos/ajustados:**
- `toggle_lote_e_recarrrega_do_servidor` (existente): + asserção `action == "toggleSimulation"`.
- `health_404_pre_config_sai_de_loading_e_reentra_recarrrega` (novo, gate determinístico): settings travado por `CompletableDeferred` enquanto a health termina em 404 ⇒ `Loaded` nasce `NotConfigured` (não `Loading`); configurando o servidor, `onScreenEntered()` recarrega e vira `Ready` (2ª chamada contada).
- `health_erro_de_rede_sai_de_loading` (novo): `IOException` ⇒ `Failed`, nunca `Loading` eterno.
- `discover_duplo_toque_uma_chamada` (novo, P3a): 2 toques durante o voo ⇒ 1 chamada.

**Números reais da fatia F7J:**

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 55s

AppliancesViewModelTest ......... 5 tests (asserção do literal no CT existente)
SettingsViewModelTest ........... 15 tests (12 + 3 novos)
TOTAL ........................... 105 tests, 0 failures/errors/skipped (antes: 102)
lintDevDebug: 0 errors, 33 warnings
```

Sem commits, sem backend web, sem tocar timeouts.

---

## Apêndice F7L — correções B-1/B-2 da review F7K (fio do toggle + guarda do discover)

Branch `feat/android-native` reconfirmada; staging diff-zero vs real antes de editar; cópia arquivo a arquivo (5 arquivos); M3T-B1/M4T-1/D1 reconferidos no destino (suíte verde); Fix 2 (health) e P3b aprovados no F7K **não tocados**.

**B-1 — `action` omitido do JSON (`encodeDefaults=false`).** Causa confirmada pela sonda do Sentinel e pela config real (`NetworkModule.kt:46-51`: `ignoreUnknownKeys=true`, `explicitNulls=false`, `encodeDefaults` no default `false` do kotlinx): propriedade com valor igual ao default não é codificada — o corpo real era `{"applianceIds":["x"],"isActive":true}`, sem `action`, e o backend rejeitava idêntico ao S7. O CT do F7J asseverava o objeto DTO pré-conversor (falsa confiança — a suíte verde não validava o fio). Correção mínima (opção preferida da missão, sem `encodeDefaults=true` global): default removido do campo (`val action: String` em `AppliancesDtos.kt:56`) e literal explícito no único ponto de construção (`AppliancesViewModel.kt:159`). **CT em nível de fio** (`toggle_lote_serializa_action_no_fio`): serializa o DTO com a mesma config de `Json` do app (replicada com comentário de acoplamento, já que a instância do `NetworkModule` é `private`) e assevera `"toggleSimulation"` no texto do corpo.

**Auditoria de vizinhos (DTOs de request com default não-nulo semanticamente exigido):**
- `SettingsPostRequestDto` / `DiscoverRequestDto` / `ApplianceCreateRequestDto`: campos opcionais com default `null` — omissão é intencional (provedor de ausência = não toca/fallback), sem risco do tipo B-1. `TestNotificationRequestDto.channel` e campos de `ApplianceCreateRequestDto` são obrigatórios sem default — sempre codificados.
- **Irmão real encontrado (só listar, corpo intocado por falta de prova nesta fatia):** `AdvancedDto` (`AutomationsDtos.kt:71-95`), payload `advanced` do POST de automações construído em `AutomationsViewModel.kt:429` via `form.advanced.toDto()`. Seus 23 campos têm defaults não-nulos espelhando os defaults do servidor (85, `"17:30"`, `false`…): com `encodeDefaults=false`, submeter um campo **deliberadamente igual ao default do DTO** quando o servidor guarda outro valor omite o campo do fio, e o servidor (ausência = não toca) mantém o valor antigo — escrita silenciosamente perdida. Não corrigido aqui porque os mesmos defaults servem ao decode do GET (espelho dos defaults do servidor, desenho N4) e a correção pede prova/fatia própria. **Dono: PixelCraft (fatia Automations)** — candidatos: remover defaults do DTO de escrita com espelho na construção, ou `@EncodeDefault(ALWAYS)` seletivo nos campos do grupo.
- DTOs de resposta (`success=false` etc.) nunca são codificados — fora de escopo por construção.

**B-2 — `discoverInFlight` vazada no `return` precoce.** O CAS era adquirido antes da leitura do estado; o ramo `else -> return` (estado nem `Loaded` nem `Unconfigured`) retornava sem resetar e o `finally` só cobria a corrotina lançada — um toque em `Loading`/`LoadError` armava a guarda para sempre. Correção mínima: o CAS foi movido para **depois** da leitura do estado (`SettingsViewModel.kt`, `discover()`), de modo que todo `return` de estado acontece pré-CAS; o `finally` segue liberando a guarda da corrotina. **CT novo** `discover_em_loading_nao_vaza_guarda` (gate determinístico): toque em `Loading` ⇒ 0 chamadas; após o `Loaded`, novo toque ⇒ 1 chamada e estado `Listed` publicado. O CT de duplo toque do F7J segue verde.

**Números reais da fatia F7L:**

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 47s

AppliancesViewModelTest ......... 6 tests (5 + 1 de fio do B-1)
SettingsViewModelTest ........... 16 tests (15 + 1 do B-2)
TOTAL ........................... 107 tests, 0 failures/errors/skipped (antes: 105)
lintDevDebug: 0 errors, 33 warnings
```

Sem commits, sem backend/web, sem `encodeDefaults` global. Próximo passo fora desta fatia: re-review rápida do delta (Sentinel) e re-smoke S6+S7 (E2EGuardian) como prova de fio definitiva.

---

## Apêndice F7O — pós-re-smoke M5 (409 de duplicada invisível na UI de Cargas)

Branch `feat/android-native` reconfirmada; staging diff-zero vs real antes de editar; cópia arquivo a arquivo (6 arquivos); M3T-B1/M4T-1/D1 reconferidos no destino (suíte verde); toggle no fio provado pelo F7N — intocado.

**Causa-raiz (onde o erro morria).** O VM publicava o erro corretamente — o CT `duplicado_409_visivel` já asseverava `errorMessage` preenchido com a mensagem nomeada, e ele estava verde. A morte era **de superfície**: o único lugar que renderizava o `mutationError` era um card no **topo** da coluna rolável de Cargas; o formulário “Adicionar” fica no fim da lista (depois do simulador + 6 aparelhos), fora da viewport no instante do toque, e os dumps imediatos do Guardian (t0/t+2s) não continham o texto — fora da tela, para o usuário é como se não existisse. Segundo defeito, no VM: `applyData` (reload pós-mutação) **preservava** `errorMessage` via `copy`, então um erro antigo sobreviveria a um sucesso posterior.

**Correção (canal único, sem caminho paralelo para o 409).** Em `AppliancesViewModel.applyData`, dado fresco do servidor limpa `errorMessage` (o erro some ao salvar com sucesso). Na tela (`AppliancesScreen`): `SnackbarHost` no `Scaffold` com `LaunchedEffect(errorMessage)` exibindo todo erro de mutação como overlay sempre visível (independente da rolagem), **mais** o texto inline persistente dentro do card do formulário, junto ao botão Adicionar (com “Dispensar”); o card do topo foi removido. O formulário é retido com os valores digitados (estado `remember` da tela nunca é limpo no caminho de erro); `busy` liberado no erro (já era via `setMutationError`); a lista segue a do servidor sem o duplicado.

**Observação adjacente incluída (mesmo mecanismo “refresh ao reentrar”):** o card BYOK do Dashboard ficava stale após configuração criada externamente porque nada forçava um poll ao reentrar. Correção trivial no mesmo ponto: `DashboardViewModel.onScreenEntered()` chama `TelemetryRepository.pollNow()` (já existente do readback M2), disparado por `LaunchedEffect(Unit)` na `DashboardScreen`. CT novo prova a chamada extra ao dashboard-status e a virada de `isConfigured` sem tocar em polling/intervalos.

**CTs:** `duplicado_409_visivel` (existente) ganhou asserções de `busy=false` e lista intacta (2 itens); **novo** `erro_some_ao_salvar_com_sucesso` (409 ⇒ erro nomeado; novo nome + sucesso ⇒ `errorMessage == null`); toggle/delete seguem verdes como regressão do canal novo; **novo** `DashboardViewModelTest.reentrar_dispara_poll_e_atualiza_is_configured`. Nota de armadilha de teste registrada: sob `runTest`, o ticker de 1 s em loop do `DashboardViewModel` impede o scheduler de ficar idle e trava o encerramento — o CT usa `runBlocking` + `TestCoroutineScheduler` manual com `runCurrent()` apenas (sem avanço automático), drenando só o instante atual.

**Números reais da fatia F7O:**

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 15s (classe nova isolada: 16s, verde)

AppliancesViewModelTest ......... 7 tests (6 + 1 novo)
DashboardViewModelTest .......... 1 test (novo arquivo)
TOTAL ........................... 109 tests, 0 failures/errors/skipped (antes: 107)
lintDevDebug: 0 errors, 33 warnings
```

Sem commits, sem backend/web.

---

## Apêndice F8B — fatia `AdvancedDto` (R-M5-1): escrita advanced não some mais do fio

Branch `feat/android-native` reconfirmada (topo `98f63f9`); staging diff-zero vs real antes de editar; cópia arquivo a arquivo (2 arquivos); reconferidos no destino: M3T-B1, M4T-1, confinamento IO do export, D1 e o fio do toggle (F7L) — suíte verde, arquivos intocados além do delta.

**Desenho escolhido: Opção A.** `@EncodeDefault(EncodeDefault.Mode.ALWAYS)` seletivo nos **21** campos com default não-nulo de `AdvancedDto` (`AutomationsDtos.kt:71-118`, contagem conferida no destino: 21 anotações), com `@OptIn(ExperimentalSerializationApi::class)` na classe. Os 2 campos anuláveis (`intermediateStartTime`/`intermediateEndTime`, default null) ficaram intocados. Preserva intactos os defaults de **decode** do GET (espelho N4: campo ausente continua aplicando o default do servidor) e força a presença de qualquer valor submetido deliberadamente igual ao default no corpo do POST — sem `encodeDefaults=true` global (lição B-1). Justificativa de não usar a Opção B: A não esbarrou em limitação do kotlinx nesta versão e é o diff menor (anotações num arquivo só, construção do VM intocada).

**CTs:**
- `advanced_campo_igual_ao_default_presente_no_fio` (novo, nível de fio): serializa `AutomationsPostRequest(..., advanced = AdvancedDto())` com a mesma config de `Json` do app (replicada com comentário de acoplamento, mesmo padrão do CT de fio do toggle F7L) e assevera a presença de `"peakStartTime":"17:30"`, `"autoStormReserveThreshold":85`, `"isAutoStormActive":false`, `"minAcChargingWatts":200` e `"maxAdaptiveThreshold":60` — exatamente os valores que sumiam.
- `advanced_decode_ausente_aplica_default_espelhado` (novo): `{"peakStartTime":"18:00","autoStormReserveThreshold":70}` decodifica com os valores presentes e os defaults espelhados nos ausentes (N4 intacto).
- Semântica de save intacta: os 9 CTs anteriores do `AutomationsViewModelTest` (M3T-B1: chave por payload — determinística com `ALWAYS` porque mesmo form ⇒ mesmo corpo —, 409 sem sobrescrever, `forceNewKey` pós-409, dirty guard) seguem verdes **sem nenhuma expectativa alterada**.

**Números reais da fatia F8B:**

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 51s

AutomationsViewModelTest ........ 11 tests (9 + 2 novos)
TOTAL ........................... 111 tests, 0 failures/errors/skipped (antes: 109)
lintDevDebug: 0 errors, 33 warnings
```

Sem commits, sem backend/web. O commit entra no lote M6 (ou fatia própria, à certificação).
