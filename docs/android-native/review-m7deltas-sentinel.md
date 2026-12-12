# Revisão Sentinel — deltas M7 (F9C fan-out/hardening backend + F9D cliente push/registro) — F9E

- **Base:** `feat/android-native` (confirmada); contrato congelado F9A/F9B não reaberto — só os deltas e interações novas.
- **Método:** leitura dos diffs e do código final (dispatcher, handler, serviço, build, push, registro) + grep cruzado + reexecução própria completa: backend focados **49/49** (30 F9C + 19 vizinhos), gated de corridas **2/2** em container descartável próprio (`wattflow-f9e-pg`/55448; `migrate diff`→`psql`, sem `db push`; teardown container+volume+SQL), suíte web **775 passed + 14 skipped**, `tsc` exit 0; JVM **167/167 em 41s** (sem hang), `assembleDevDebug` OK **sem** `google-services.json` na árvore, `lintDevDebug` **0 errors / 44 warnings**.

## Veredito: [APROVADO COM AJUSTES] — zero bloqueios

**Liberação: smoke M7 LIBERADO; commits do lote M7 LIBERADOS.**

---

## F9C — backend

### 1. Gate compartilhado pré-fan-out: CONFIRMADO

- Claim `dispatch:{userId ?? chat ?? phone ?? "broadcast"}:{actionState}:{title}` (`NotificationDispatcher.ts:119-126`) **antes** de qualquer canal; duplicado **concorrente** é suprimido inteiro com retorno honesto (`fcmResult.suppressed=true` + sucessos legados `true`, sem reenviar nada — `:127-141`).
- **Nenhum caminho deixa o gate preso:** o `finally` libera o gate em qualquer desfecho do voo (`:264-267`), inclusive throw escapando de um canal; e o retorno suprimido acontece **antes** do `try` (`:153`), portanto nunca deleta o slot do voo dono. Claims por canal seguem governando o **retry sequencial** (liberados em falha de cada canal, semântica antiga preservada).
- Consumidor conferido: `dispatchSafeAlert` (`OrchestratorSyncUseCase.ts:1514-1528`) é fire-and-forget com `catch` de log — o campo aditivo `fcmResult?` não quebra nenhum chamador e a supressão não é tratada como falha nova.

### 2. Isolamento do ramo FCM: CONFIRMADO

- Só com `config.userId` (trim, `:224-225`); `try/catch` próprio converte throw do sender em `{configured, sentCount:0, failedCount:1}` **sem** derrubar Telegram/WhatsApp/WebPush do mesmo evento (CTs nos dois sentidos: sender explodindo não derruba os demais; Telegram explodindo não impede o FCM).
- Não-configurado honesto (`configured:false`) sem tocar o banco; `eventType = actionState.toLowerCase()`, `detailMessage = payload.message`.
- Opt-out `skipDeduplication: !shouldDeduplicate` repassado ao `sendFcmToUser` (`:233`) com default `false` preservando os chamadores diretos do F9A.

### 3. P3a — teto na transferência/revival: CONFIRMADO

- No ramo `existing`, `consumesSlot = existing.userId !== userId || existing.revokedAt !== null` dispara a contagem de ativos do **destino** sob a mesma transação e o mesmo `SELECT … FOR UPDATE` do dono (`push-token.ts:173,180-188`); ≥10 ⇒ `409 device_limit` **sem** atribuir/reativar (throw antes do update, transação aborta, registro intacto com o dono original). Re-registro do próprio token ativo segue sem consumir vaga.
- **Gated meu 1×: 2/2 verde** (transferência e teto concorrentes em PG real). Observação: o cenário específico “transferir para usuário cheio” tem prova unitária (CTs P3a), não gated — a lógica roda dentro da mesma transação/lock que o gated prova para teto e transferência; aceito como cobertura suficiente, registrado como nota.

### 4. P3b — chaves de contrato vencem: CONFIRMADO

- `sendToUser` espalha `(input.data ?? {})` **antes** de `eventType`/`detail`/`deepLink` (`FcmPushService.ts:258-265`): extras do chamador com essas chaves são ignorados, extras legítimos preservados (CT dedicado).

## F9D — cliente

### 5. Build condicional: CONFIRMADO

- BoM 33.5.0 + `firebase-messaging` + DataStore no classpath **sempre**; plugin `google-services` com alias `apply false` nos dois build files e `apply` condicional **só** com `app/google-services.json` presente (`android/app/build.gradle.kts`). O json está **ausente** da árvore e coberto por entrada real em `android/.gitignore:8` (`google-services.json`, `check-ignore` efetivo confirmado); heap dump fora da árvore (busca zerada).
- **Assemble sem o json reproduzido por mim** (BUILD SUCCESSFUL com o arquivo ausente — o trio desta revisão rodou exatamente nesse estado).
- `gradle.properties` (`-Xmx2g -XX:MaxMetaspaceSize=512m`): julgado **aceitável e necessário** (OOM real do `checkDevDebugDuplicateClasses` registrado no log ao engordar o classpath). O CI (`android-ci.yml`) roda em `ubuntu-latest` (memória folgada para 2g+512m) e o job `verify` não injeta json — plugin desligado lá também, build verde esperado; o release manual igualmente sem json ⇒ push `Indisponível` honesto até um secret de CI ser provisionado (residual nomeado, não bloqueante).

### 6. Registro/desregistro: CONFIRMADO

- Payload **sem `userId`** (`PushTokenRegisterRequestDto`: token/deviceId/platform/appVersion); `deviceId` de instalação gerado 1× e persistido em DataStore (`PushInstallStore.kt:38-44`, serializado pelo `registerMutex`).
- Idempotência local por `sha256(token)+userId` **só em memória** (`PushRepository.kt:100-102,191-194`): morte de processo re-registra via upsert idempotente do servidor — julgado **aceitável** frente ao teto 10/h: o pior caso é 1 POST por cold-start logado, e o 429 vira estado nomeado sem derrubar sessão (persistir só o hash no DataStore eliminaria o re-POST; micro-otimização de hardening, não requisito).
- **Ordem delete-antes-do-logout asseverada nos dois fluxos**, com log compartilhado nos CTs: `unregisterBeforeLogout()` antes de `logoutDevice()` em `SessionRepository.logout` (`:295-296`) e o mesmo gancho nos caminhos de sessão estabelecida (restore/login/registro). DELETE falho **não bloqueia** o logout (catch amplo + limpeza local no `finally`, `:255-287`); 404 é sucesso silencioso (`:265`).
- 409 `device_limit`/429 nomeados sem derrubar sessão (`PushRegisterError`, `:230-248`); token nunca em log (busca nos arquivos de push: nenhum log com token/corpo).

### 7. Permissão (priming): CONFIRMADO

- Priming **1×/instalação** (flag DataStore), só com sessão válida **e** FCM configurado (`DashboardScreen.kt:108-121`); rationale nomeado antes do pedido do sistema; negação marca o priming e vira estado desativado sem repetir sozinho — re-pedido só pelo botão explícito de Perfil, com detecção de negação permanente → Ajustes do sistema (`ACTION_APPLICATION_DETAILS_SETTINGS`, `ProfileScreen.kt:574-590`).
- API <33 nunca mostra `Desativadas` (`SDK_INT < 33` cai em concedido no priming e no `displayStatus`, `PushRepository.kt:51`).

### 8. Recebimento/deep link: CONFIRMADO

- Sombra genérica: título “WattFlow” + texto genérico fixo — o `detail` **nunca** está no texto da notificação (CT dedicado); detalhe guardado no repositório e exibido no card ao abrir; tap via `PendingIntent` **explícito** à `MainActivity` (extras internos sem token/comando), consumo da rota pendente **só na área autenticada** (`WattFlowNavHost.kt:57-72` — splash/login seguram o pendente).
- `routeFor`: tipo contendo `health` → Ajustes; resto → Dashboard. **Conferência contra os `eventType` reais pós-F9C:** o fan-out deriva o tipo de `actionState` (`SOLAR_BATTERY`/`GRID` → `solar_battery`/`grid`), que **nunca** contém “health” — hoje o ramo Ajustes só dispara para chamadores diretos com `eventType` de saúde (ex.: `battery_health`); alertas de saúde via fan-out caem no Dashboard, onde o detalhe é exibido pelo card. Degradação cosmética de roteamento, sem perda de informação — registrado como observação, não bloqueante.
- Canal criado em runtime a cada postagem (`ensureChannel` idempotente); foreground posta igual ao background (o service não distingue).

### 9. Tela de registro: CONFIRMADO

- 403/409/400/429 nomeados a partir do corpo (`RegisterViewModel.kt:123-137`); sucesso **sem par** ⇒ `OpenLogin(prefillEmail)` com aviso e **sem** sessão presumida; **com par** ⇒ sessão estabelecida como no login (`OpenDashboard`).
- Duplo toque = 1 POST (trava CAS própria + `canSubmit`); senha limpa em **todo** desfecho (sucesso, falha mapeada e exceção genérica — `:90-111`); senha nunca em log.

### 10. Startup sem Firebase: CONFIRMADO por leitura (a confirmar no smoke)

- Sem `google-services.json`, `FirebaseApp.getApps()` é vazio → `isFirebaseConfigured=false` → registro vira `Unavailable` honesto, `fetchToken()` devolve `null` sem lançar e o app sobe sem crash (`PushTokenProvider.kt:30-50`). O comportamento em runtime (sem FirebaseApp) é exatamente o estado que este ambiente de CI/dev exercita — o smoke M7 deve confirmá-lo em device/emulador (residual nomeado).

## Reexecução própria: CONFIRMADA integralmente

| Verificação | Declarado | Observado |
| :--- | :--- | :--- |
| Focados backend (30 F9C + 19 vizinhos) | 49/49 | **49/49** |
| Gated corridas (container próprio, P3a incluso no diff) | 2/2 | **2/2** (teardown completo) |
| Suíte web completa | 775 passed + 14 skipped | **775 passed + 14 skipped** (87 arquivos) |
| `tsc --noEmit` | 0 erros | **exit 0** |
| JVM fresca cronometrada | 167/167 sem hang | **167/167 em 41s** (18 suítes; Push 13, Register 7) |
| `assembleDevDebug` sem json | OK | **BUILD SUCCESSFUL** (json ausente conferido) |
| `lintDevDebug` | 0 errors / 44 warnings | **0 errors / 44 warnings** |

Warnings julgados: `GradleDependency` (36) e `AndroidGradlePluginVersion` (3) são informacionais de versões — aceitáveis. O `ImplicitSamInstance` sobre o `@Body` do DELETE (`PushRepository.kt:261`) é **falso positivo conferido por leitura**: Retrofit aceita `@Body` em `@DELETE` (o OkHttp envia o corpo) e o handler lê o corpo normalmente — o lint apenas não reconhece o padrão. Não suprimir agora; registrar.

## Anti-clobber: CONFIRMADO

- Deltas restritos às duas fatias declaradas; marcadores verdes na reexecução: M3T-B1 (`AutomationsViewModelTest` 11/11), M4T-1 + confinamento IO (`StatisticsViewModelTest` 20/20), D1 (`SessionRepositoryTest` 12/12), fio do toggle (`AppliancesViewModelTest` 7/7), `AdvancedDto` (dentro dos 11), B-1/SetupReady (dentro dos 27 de Profile), semântica do skip F8L (`TokenAuthenticatorAmplifyTest` 4/4 + Transient 5/5).

## Residuais nomeados (nenhum bloqueia smoke ou commits)

| ID | Sev. | Item | Dono |
| :--- | :--- | :--- | :--- |
| M7-R1 | P3 | F9-P3c herdado: catch de auth ecoa `authError.message` no 500 do push-token — mensagem estática como nos vizinhos | ApexDev (backend) |
| M7-R2 | P3 | Entrega FCM real sem credencial configurada: backend responde honesto não-configurado; push ponta a ponta exige `FCM_SERVICE_ACCOUNT_JSON` no ambiente + `google-services.json` no build (CI/release) | ApexDev + PixelCraft (provisionamento) |
| M7-R3 | P3 | Startup sem FirebaseApp confirmado por leitura; runtime sem json a confirmar no smoke M7 | E2EGuardian (smoke) |
| M7-R4 | P3 | Corrida register×unregister sem mutex comum: um POST de rotação tardio após o DELETE pode recriar o registro — limitado pela Bearer válida e pelo `logoutDevice` subsequente; o detalhe nunca é exibido deslogado (rota pendente só na área autenticada) | PixelCraft (hardening) |
| M7-R5 | P3 | Idempotência local só em memória: morte de processo re-POSTa (upsert idempotente; ≤ teto 10/h nomeado) — persistir só o hash eliminaria | PixelCraft (hardening) |
| M7-R6 | P3 | Rota `health`→Ajustes não dispara para os `actionState` reais do fan-out (`solar_battery`/`grid`); saúde via fan-out cai no Dashboard com o detalhe visível | PixelCraft/ApexDev (cosmético) |

## Síntese

| Item | Resultado |
| :--- | :--- |
| F9C-1 gate compartilhado (finally sempre libera; suprimido honesto; retry sequencial antigo) | Confirmado |
| F9C-2 isolamento FCM (só com userId, try próprio, não-configurado honesto, opt-out) | Confirmado |
| F9C-3 P3a teto sob FOR UPDATE (gated meu 2/2) | Confirmado |
| F9C-4 P3b spread antes das chaves de contrato | Confirmado |
| F9D-6 build condicional (plugin só com json; gitignore real; assemble sem json reproduzido; CI aguenta `gradle.properties`) | Confirmado |
| F9D-7 registro/desregistro (ordens nos dois fluxos, falha não bloqueia, 404 silencioso) | Confirmado |
| F9D-8 priming 1× (sessão+FCM, permanente→Ajustes, API<33 nunca Desativadas) | Confirmado |
| F9D-9 service genérico + deep link (mapa conferido vs eventTypes reais) | Confirmado (observação de roteamento M7-R6) |
| F9D-10 tela de registro (nomeados, sem-par→Login prefill, duplo toque=1, senha limpa) | Confirmado |
| F9D-11 reexecução cronometrada | 167/167 em 41s, assemble OK sem json, lint 0 errors (warnings julgados) |
| F9D-12 anti-clobber | Confirmado (marcadores verdes; json/heap fora da árvore) |

**[APROVADO COM AJUSTES]** — liberar o smoke M7 e os commits do lote M7 como estão; residuais M7-R1…R6 nomeados com dono para o hardening seguinte (R2/R3 se confirmam no próprio smoke).
