# Impl M1 — Telas somente-leitura (PixelCraft)

- **Branch confirmada antes de codar:** `feat/android-native` (`git branch --show-current`).
- **Escopo executado:** somente `android/` + este relatório. Nenhum arquivo do backend web foi tocado, nenhum commit criado, nenhuma credencial real usada, nenhuma chamada à API real. A nota "Credenciais EcoFlow (PROD)" não foi lida.
- **Base:** scaffold A2 (`impl-a2-scaffold.md`) + contrato A1 (`impl-a1-backend-contrato.md`) + plano SS5.1/SS3.5/SS3.7/SS8.2 + inventário UX SS3.1–3.3/SS4 + auditoria frontend SS6.
- **Regra Pulse aplicada:** sem biometria no M1 (restauração só via Keystore); banner BYOK não-navegável e sem botão; storm/sync/test-control **ausentes** (não desabilitados fingindo).

## 1. O que foi implementado

### 1.1 Sessão (`data/repository/SessionRepository.kt`, novo)

Dono único da sessão mobile, com `StateFlow<SessionState>` (`Unknown/Restoring/Authenticated/Unauthenticated/RestoreFailed`):

- `restore()` na abertura: sem access em memória, troca o refresh guardado por par novo e valida com `GET /api/auth/me`. O sucessor é persistido cifrado **antes** de o access novo ir para a memória (ordem anti-kill do A1 SS3.3).
- Refresh **single-flight** (`Mutex` + retorno antecipado para quem espera) e **epoch incremental**: resposta de geração antiga (ex.: restore tardio após logout) não persiste token nem sobrescreve estado.
- Login/TOTP emitem sessão **somente** com o par completo `(user, mobileSession)`; resposta de sucesso sem `mobileSession` (servidor pré-D1) vira erro honesto em pt-BR e **não grava nada**.
- Etapa 2FA repete o mesmo `rememberMe` da etapa 1; o `challengeToken` nunca é persistido nem logado.
- `logout()` revoga **só este aparelho** (`POST /api/auth/logout-device`), single-flight, e limpa o armazenamento local em qualquer caso.
- Erros: 401 terminal pós-refresh limpa e volta ao login; rede/5xx **nunca desloga** (`RestoreFailed` com retry preservando tokens). Revalidação ao reabrir ≤ 1×/30s.
- Refresh proativo com margem de 2 min sobre `accessExpiresAt` (`refreshAccess`), reutilizado antes de abrir o stream SSE.

### 1.2 Login + TOTP (`ui/login/LoginScreen.kt`, `LoginViewModel.kt`, reescritos)

- Campos e-mail (teclado e-mail, IME Next) e senha (teclado senha, IME Done envia) com alternância Mostrar/Ocultar nomeada em texto (scaffold sem `material-icons-extended`; alvo ≥48dp, legível pelo TalkBack). Sem "esqueci a senha"/passkey mortos (fora do MVP).
- "Manter conectado" com duração real exibida antes do envio: **30 dias** marcado, **1 dia** desmarcado (180s no servidor é `consumed` silencioso — contrato A1).
- **Trava de voo real:** guarda atômica (`AtomicBoolean`) no ViewModel — o segundo toque/Enter durante o voo retorna sem emitir POST; `disabled`/spinner são consequência visual.
- 2FA: passo aparece quando `requiresTwoFactor`, senha é limpa, código é filtrado para 6 dígitos, botão só habilita com 6 dígitos, "Voltar ao login" limpa desafio/código/erro.
- **429:** cooldown visível com contagem regressiva derivada de `Retry-After` (fallback 30s), submit bloqueado no ViewModel durante a janela, **sem retry automático**. Ticker do cooldown é finito (morre ao expirar).
- Erros inline com a mensagem do servidor quando existe (401 de login inválido não diz "sessão expirada" — ver SS2.3).

### 1.3 Dashboard glance somente-leitura (`ui/dashboard/DashboardScreen.kt`, `DashboardViewModel.kt`, reescritos)

- Consome `GET /api/dashboard-status` tipado (`data/remote/api/TelemetryApi.kt` + `data/remote/dto/TelemetryDtos.kt`, novos) como carga inicial/fallback e o SSE `GET /api/telemetry/stream`.
- Card principal: fonte atual (SOLAR/BATERIA × REDE × **FONTE NÃO CONFIRMADA** — nunca inferida), bateria %, solar W, saída W, líquido W (solar−saída **do mesmo snapshot**), temperatura quando presente, e linha de idade honesta ("Atualizado agora (tempo real)" / "há Xs (polling)" / "Sem conexão — último dado há Xs").
- Banner BYOK quando `isConfigured == false`: texto informativo **sem botão** — "Sua estação ainda não foi configurada. A configuração guiada chega na etapa de ajustes."
- Logout nomeado ("Sair", ≥48dp) no AppBar; `401` derruba a sessão no repositório e o NavHost volta ao login limpando o back stack.
- Rodapé nomeado: "Painel somente-leitura no M1..." — nenhuma ação de controle existe nesta tela.

### 1.4 Telemetria (`data/repository/TelemetryRepository.kt`, novo)

- Um único stream/polling por tela: `start()` idempotente no `init` do ViewModel, `stop()` no `onCleared`; cancelamento ao sair cancela handle SSE, job de polling, job de reconexão e invalida callbacks tardios por geração.
- SSE: abre com Bearer em memória; **401 força refresh single-flight e reabre**; falha comum agenda reconexão com backoff 2s→15s + jitter e ativa polling de 5s.
- Polling: só roda enquanto não-LIVE, **guarda de voo** (tick com request pendente é pulado), **epoch por carga** (resposta antiga descartada mesmo com timestamp maior) e **frescor** (snapshot só substitui se `updatedAtMs` ≥ vigente — fecha o C06 da auditoria: fonte nunca mistura instantes).
- Snapshot substituído atomicamente (SSE inteiro ou polling inteiro mapeado de `dashboard-status`); `data: null` do primeiro evento marca LIVE sem inventar valor.
- 401 de polling pós-refresh limpa a sessão e para; `IOException` marca OFFLINE preservando o último snapshot com sua idade.
- Relógio injetável (`core/time/WattFlowClock.kt`, novo), escopo e `Random` injetados via Hilt (`core/di/NetworkModule.kt` estendido: `appScope`, `telemetryStreamUrl`, relógio, random).

### 1.5 Navegação, splash e tema (`app/WattFlowNavHost.kt`, `ui/splash/*`, `ui/theme/Theme.kt`, `ui/components/ConnectionStatusIndicator.kt`)

- Start destination `splash`: restaura a sessão e navega para dashboard ou login com `popUpTo` inclusivo; falha transiente mostra card "sessão preservada + Tentar de novo" (sem login forçado, sem spinner eterno).
- Login → dashboard dirigido pelo `SessionState.Authenticated`, não pelo clique.
- Selo de conexão **puramente apresentacional** (cinco rótulos nomeados: Ao Vivo / Ao Vivo (Polling) / Conectando / Reconectando / Offline) — fecha no nativo o C02 (duplicação de stream do web).
- Tema: tipografia com campos a 16sp e formas 8dp alinhadas às convenções SS8.2 (tokens completos ficam para o polimento posterior).
- `core/network/AppError.kt`: `Unauthorized`/`RateLimited` passam a carregar a mensagem do servidor (401 de login × sessão expirada separados).
- `core/network/TelemetrySseClient.kt`: falhas HTTP preservam o código em `TelemetrySseException` para o repositório decidir refresh×backoff.

### 1.6 Estados por tela

| Tela | Loading | Empty | Error+retry | Offline/stale | 401 | 429 |
|---|---|---|---|---|---|---|
| Splash | Spinner "Restaurando sessão…" | — | Card com mensagem + **Tentar de novo** (sessão preservada) | É o estado de falha (retry) | → Login | N/A |
| Login/TOTP | Spinner no botão, trava de voo | Campos vazios (botão desabilitado) | Mensagem inline do servidor | "Sem conexão com o servidor." | Credencial inválida (mensagem do servidor) | Cooldown visível, bloqueado, sem loop |
| Dashboard | "Carregando painel…" | "Sem leituras ainda…" + valores `—` | Card de erro + **Tentar de novo**; erro transitório com dado mostra aviso + retry | Selo honesto + idade do dado ("há Xs") | Limpa sessão → Login | Polling em 429 mantém último dado + erro visível (sem rajada: poll seguinte só no tick de 5s) |

## 2. Testes e build (saídas reais)

Ambiente da sessão: `JAVA_HOME=<LOCALAPPDATA>\Programs\Temurin\jdk-17`, `ANDROID_HOME=<LOCALAPPDATA>\Android\Sdk`, Gradle wrapper 8.11.1, AGP 8.9.2, Kotlin 2.1.0.

```
.\gradlew.bat :app:assembleDebug :app:testDevDebugUnitTest
BUILD SUCCESSFUL in 45s        (assembleDebug: dev+staging+prod debug)

.\gradlew.bat :app:lintDevDebug
BUILD SUCCESSFUL in 1m 37s     (0 errors, 33 warnings do scaffold)

testDevDebugUnitTest (test-results/*.xml):
  AppErrorTest .................. 2 tests, 0 falhas
  IdempotencyKeyInterceptorTest . 3 tests, 0 falhas (A2 existente)
  TokenAuthenticatorTest ........ 5 tests, 0 falhas (A2 existente)
  SessionRepositoryTest ......... 8 tests, 0 falhas (novo)
  TelemetryRepositoryTest ....... 6 tests, 0 falhas (novo)
  LoginViewModelTest ............ 5 tests, 0 falhas (novo)
  TOTAL ......................... 29 tests, 0 failures/errors/skipped
```

Cobertura nova por comportamento:

- **Sessão:** restore sem tokens; refresh→persiste sucessor→`/me`; refresh 401 limpa; offline preserva; restore concorrente = 1 refresh; login sem `mobileSession` = erro honesto sem gravar; login persiste; logout invalida restore tardio (epoch).
- **LoginVM:** duplo submit = 1 POST; fluxo TOTP sem sessão intermediária e com mesmo `rememberMe`; 401 exibe mensagem do servidor; 429 bloqueia até `Retry-After` (servidor falso MockWebServer também cobre o parse em `AppErrorTest`); erro de rede vira Offline tipado.
- **Telemetria:** start idempotente = 1 SSE; stop cancela e ignora evento tardio; queda SSE→polling sem misturar fonte antiga (frescor); tick em voo pulado + epoch descarta resposta antiga mesmo com timestamp maior; 401 limpa sessão e para; offline mantém snapshot.

Limitação honesta: sem emulador/dispositivo nesta fase — nenhuma tela foi exercitada em runtime visual; a garantia é de compilação (3 flavours debug), lint e lógica JVM com fakes/MockWebServer.

## 3. Arquivos (somente `android/`)

Novos: `core/time/WattFlowClock.kt`, `data/remote/dto/TelemetryDtos.kt`, `data/remote/api/TelemetryApi.kt`, `data/repository/SessionRepository.kt`, `data/repository/TelemetryRepository.kt`, `ui/splash/SplashScreen.kt`, `ui/splash/SplashViewModel.kt`, `ui/components/ConnectionStatusIndicator.kt`, `test/.../support/TestFakes.kt`, `test/.../SessionRepositoryTest.kt`, `test/.../TelemetryRepositoryTest.kt`, `test/.../LoginViewModelTest.kt`, `test/.../AppErrorTest.kt`.

Reescritos/estendidos: `app/WattFlowNavHost.kt`, `core/di/NetworkModule.kt`, `core/network/AppError.kt`, `core/network/TelemetrySseClient.kt`, `ui/login/LoginScreen.kt`, `ui/login/LoginViewModel.kt`, `ui/dashboard/DashboardScreen.kt`, `ui/dashboard/DashboardViewModel.kt`, `ui/theme/Theme.kt`.

Intocados de propósito: backend web inteiro, `AuthApi`/`AuthDtos` do A2 (o `dashboardStatus(): JsonObject` legado permanece, sem uso novo), `TokenAuthenticator`/`TokenStore` do A2.

## 4. Desvios e pendências declaradas

1. **Shell de 5 abas não montado no M1:** só existem login e dashboard; abas sem destino seriam botões mortos (regra Pulse). A navegação login↔dashboard+splash cobre a fatia; o shell entra quando Estatísticas/Dispositivos existirem.
2. **Registro de conta fora da fatia:** a missão lista login/TOTP/dashboard; o registro condicional (plano SS5.1) fica para quando `/api/auth/register` for exercitado com flag real.
3. **Resumos tarifa/clima/bateria/payback do glance completo do plano não entraram:** esta fatia manda consumir `dashboard-status`+SSE; endpoints `/api/tariff/status`, `/api/weather`, `/api/battery/health` ficam para as telas próprias (nada fabricado no lugar).
4. **Ícones:** sem `material-icons-extended` no catálogo A2; olho de senha e sair são controles nomeados em texto (≥48dp). Adicionar a dependência é decisão de tamanho de APK para o M2.
5. **`android/README.md` desatualizado:** ainda descreve telas placeholder e diz "sem hiltViewModel em telas" — não foi reescrito nesta fatia para não inflar o diff; atualizar na consolidação do M1.
6. **Ticker de idade do Dashboard** (`DashboardViewModel`) é um `while(true)` de 1s cancelado pelo `viewModelScope` em `onCleared` — correto em produção, mas qualquer teste futuro de VM precisa tratar o relógio virtual com cuidado (o ticker do cooldown do login já é finito pelo mesmo motivo).
7. O callback `onSessionExpired` do `TokenAuthenticator` do A2 segue não ligado no grafo Hilt: a limpeza terminal observável acontece nos repositórios (401 de `/me`, refresh e polling), que é onde a UI reage.
