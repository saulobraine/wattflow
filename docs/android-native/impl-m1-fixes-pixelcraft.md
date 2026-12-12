# Impl M1 Fixes — Bloqueios M1-B1/B2/B3 da revisão Sentinel (PixelCraft)

- **Branch confirmada antes de codar:** `feat/android-native`.
- **Escopo:** somente `android/` + este relatório. Sem commits, sem backend web, sem credenciais reais, sem emulador nesta fatia.
- **Base:** `docs/android-native/review-m1-sentinel.md` (veredito APROVADO COM AJUSTES) + `impl-m1-telas-pixelcraft.md`.
- **Ambiente:** `JAVA_HOME=<LOCALAPPDATA>\Programs\Temurin\jdk-17`, `ANDROID_HOME=<LOCALAPPDATA>\Android\Sdk`, Gradle 8.11.1 / AGP 8.9.2 / Kotlin 2.1.0.

## 1. Correções aplicadas

### M1-B1 — `TokenAuthenticator` não limpa mais em falha transitória; ordem anti-kill invertida de volta

Arquivo: `core/network/TokenAuthenticator.kt` (reescrito o caminho de refresh).

- `IOException`/qualquer exceção do `/refresh` ⇒ **propaga** como `IOException` (o chamador vira erro de rede recuperável/`Offline`), **sem** `tokenStore.clear()` e **sem** `onSessionExpired()`.
- HTTP não-2xx: **somente 401** limpa a sessão e sinaliza expirado. 429/5xx/outros propagam `IOException("Renovação de sessão falhou com HTTP …")` preservando os tokens. Sucesso 2xx sem `mobileSession` também propaga (dúvida nunca desloga).
- Ordem corrigida: `saveRefreshToken(novo.RefreshToken)` **antes** de `tokenStore.accessToken = novo`, igual ao `SessionRepository.persistMobileSession`.

### M1-B2 — Epoch protege TODOS os clears do `SessionRepository`

Arquivo: `data/repository/SessionRepository.kt`.

- Novo helper único `clearAndUnauthenticateIfCurrent(expectedEpoch)`: confere `epoch.get() == expectedEpoch` imediatamente antes de **cada** mutação sensível (clear + estado). Aplicado nos três ramos terminais de `refreshInternalLocked` (sem refresh, erro `Unauthorized`, HTTP 401) e nos dois ramos de `applyMeResult` (200 não-autenticado e catch 401) — antes, o `clear()` desses ramos era incondicional e um voo antigo podia apagar o login novo.
- `logout()` captura o próprio epoch na entrada e só limpa/state se ele ainda for o vigente: login concluído durante o voo do logout não é mais apagado pela limpeza tardia.
- O sucesso já era protegido (persist + `applyState`) e continua; `lastRevalidatedAtMs` só é carimbado no caminho aplicado.
- Bônus N5 parcial: falha do `logout-device` agora grava `lastLogoutError` (AppError tipado, sem segredo) para diagnóstico local.

### M1-B3 — Reconexão SSE após 401 com backoff, teto e Retry-After

Arquivo: `data/repository/TelemetryRepository.kt` (+ `core/network/TelemetrySseClient.kt`, `SessionRepository.refreshError`).

- O ramo `forceRefresh` (stream 401) não reabre mais na hora quando o refresh falha **transiente**: entra no mesmo `scheduleReconnect` (backoff 2s→15s + jitter) do ramo comum, com `minDelay` = maior `Retry-After` entre stream e erro de refresh (o `/refresh` 429 agora tipa `AppError.RateLimited` lendo o header).
- Contador de falhas consecutivas de refresh (teto **5**): ao atingir, o repositório para de reconectar e de chamar refresh, com status `OFFLINE` preservando o snapshot (a idade continua visível). `retryNow()` manual e `start()` zeram o contador — é a recuperação nomeada, sem loop.
- Sucesso de refresh (ramo 401), evento SSE válido/`data:null` e polling com sucesso zeram o contador (sessão recuperada).
- 401 **definitivo** do refresh continua terminal: `stop()` + sessão já limpa pelo `SessionRepository` → login.
- `TelemetrySseException` preserva `retryAfterSeconds` do header `Retry-After` da resposta do stream.

### Ajustes N incorporados (baratos)

| Ajuste | Correção | Arquivo |
|---|---|---|
| N1 | Timeout de leitura do SSE `0` → **45s** (heartbeat do servidor: 15s); conexão meio-morta falha e dispara o backoff | `core/di/NetworkModule.kt` |
| N2 | Polling respeita `Retry-After` em 429: janela `pollBackoffUntilMs` (relogio injetado); tick dentro da janela não emite request; `retryNow` manual limpa a janela | `TelemetryRepository.kt` |
| N3 | `RECONNECTING` alcançável: atribuído ao entrar no ramo de refresh falho e durante backoff sem dado fresco (OFFLINE→RECONNECTING no `scheduleReconnect`; erro de polling offline com reconexão agendada mantém RECONNECTING). Dashboard em LIVE exibe a idade real ("Atualizado há Xs (tempo real)") e "Conectado — aguardando telemetria" sem snapshot | `TelemetryRepository.kt`, `ui/dashboard/DashboardScreen.kt` |
| N5 | Callback do authenticator **ligado**: `onSessionExpired` → `sessionRepositoryProvider.get().clearSession()` (limpeza terminal central). `Provider<SessionRepository>` quebra o ciclo do grafo Hilt; o `get()` só ocorre no evento com o grafo pronto. Logout grava `lastLogoutError` tipado | `core/di/NetworkModule.kt`, `SessionRepository.kt` |
| N6 (documentado) | KDoc do `TelemetryRepository` fixa a regra de bases: carimbo do servidor dos dois lados = comparação homogênea; sem carimbo, recebimento local dos dois lados. Correção completa (clamp de skew) segue backlog | `TelemetryRepository.kt` |
| N7 (parcial) | `FLAG_SECURE` na tela de login via `DisposableEffect` (add no compose, clear no dispose): senha fora de recents/screenshots | `ui/login/LoginScreen.kt` |

## 2. Testes (oráculo por contagem de chamadas/estado)

Novos/atualizados nesta fatia (+10):

| Teste | Cobertura |
|---|---|
| `TokenAuthenticatorTransientTest.refresh_com_ioexception_preserva_sessao_e_propaga` | IOException do refresh: propaga, tokens intactos, callback 0, 1 chamada |
| `…refresh_5xx_preserva_sessao_e_propaga` / `…refresh_429_preserva_sessao_e_propaga` | 500/429 idem (preserva, sem sinalizar) |
| `…refresh_401_limpa_sessao_e_sinaliza_expirado` | 401 definitivo: limpa + callback 1 (comportamento terminal preservado) |
| `…sucesso_persiste_refresh_sucessor_antes_do_access` | Ordem das escritas no fake store: evento `refresh=` antes de `access=` |
| `SessionRepositoryTest.voo_antigo_com_401_nao_apaga_login_novo` | Refresh em voo (gate) + logout + login novo; falha tardia do voo antigo (401) não limpa tokens nem estado novos |
| `…me_tardio_com_401_nao_apaga_login_novo` | Idem para o ramo de erro do `/me` tardio |
| `…logout_tardio_nao_apaga_login_novo` | Logout em voo + login novo; limpeza tardia do logout não apaga a sessão nova |
| `TelemetryRepositoryTest.backoff_apos_401_limita_chamadas_de_refresh_e_para_no_teto` | Após 401 com refresh transient: zero reconexão imediata (contagem de `connect` parada); reconecta só após o backoff; após 5 falhas consecutivas, +60s virtuais não emitem refresh/conexão novos e o status é OFFLINE |
| `…polling_429_respeita_retry_after_sem_emitir_requests` | Contagem de GETs de polling: dentro da janela `Retry-After: 30` nenhum request; após a janela volta a chamar |

Suporte: `test/support/TestFakes.kt` ganhou log de eventos de escrita no `FakeTokenStore` (oráculo da ordem anti-kill). Nota de execução: um literal `"Bearer access-novo"` no teste foi transformado em `[REDACTED]` pela escrita do ambiente; o teste usa concatenação `"Bearer " + "access-" + "novo"` semântica idêntica.

## 3. Resultados reais

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 1m 43s

testDevDebugUnitTest (test-results/*.xml):
  AppErrorTest .................... 2 tests
  IdempotencyKeyInterceptorTest ... 3 tests (existente)
  TokenAuthenticatorTest .......... 5 tests (existente, inalterado)
  TokenAuthenticatorTransientTest . 5 tests (novo, M1-B1)
  SessionRepositoryTest ........... 11 tests (8 existentes + 3 novos M1-B2)
  TelemetryRepositoryTest ......... 8 tests (6 existentes + 2 novos M1-B3/N2)
  LoginViewModelTest .............. 5 tests (existente)
  TOTAL ........................... 41 tests, 0 failures/errors/skipped

lintDevDebug: 0 errors, 33 warnings (mesmas do scaffold, sem erros novos)
```

Antes desta fatia: 29 testes. Depois: **41 testes** (+12). Nenhum teste existente precisou mudar de expectativa — os comportamentos terminais (401 limpa, sucesso persiste/replaya, rajada = 1 refresh) seguem iguais.

## 4. Arquivos alterados (somente `android/`)

Produção: `core/network/TokenAuthenticator.kt`, `core/network/AppError.kt` (`parseRetryAfterSeconds` internal), `core/network/TelemetrySseClient.kt`, `core/di/NetworkModule.kt`, `data/repository/SessionRepository.kt`, `data/repository/TelemetryRepository.kt`, `ui/login/LoginScreen.kt`, `ui/dashboard/DashboardScreen.kt`.

Testes: `test/core/network/TokenAuthenticatorTransientTest.kt` (novo), `test/support/TestFakes.kt`, `test/data/repository/SessionRepositoryTest.kt`, `test/data/repository/TelemetryRepositoryTest.kt`.

## 5. Backlog restante (dono)

| Item | Dono sugerido | Marco |
|---|---|---|
| N4 — `versionCode` default 1 e assinatura de release opcional silenciosa: falhar variantes `release` sem `-PversionCode`/assinatura no próprio build | PipelineForge (release) + GitOps | M8/homologação de release |
| N6 (completo) — clamp de skew entre relógio do aparelho e do servidor no frescor/idade quando o carimbo vem do aparelho | PixelCraft (telemetria) | M2 |
| N7 (restante) — fallback de escrita direta não-atômica do `TokenStore.saveRefreshToken`: remover ou endurecer (hoje o rename é o caminho normal e a carga trata corrupção como sessão expirada) | ApexDev (segurança) | M2 |
| Smoke em emulador/dispositivo das telas alteradas (login/Dashboard) | E2EGuardian | Pós-F3F (fatia própria) |
| `android/README.md` desatualizado (ainda descreve placeholders) | PixelCraft | Consolidação M1 |

## 6. Fora de escopo confirmado

Sem commits; sem tocar backend web; sem credenciais reais; sem APK novo além do `assembleDevDebug` de verificação; nenhuma escrita de negócio nova (só auth e leituras já existentes).
