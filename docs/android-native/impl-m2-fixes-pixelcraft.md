# Impl M2 Fixes — Bloqueios M2-B1/M2-B2 da revisão Sentinel (PixelCraft)

- **Branch confirmada antes de codar:** `feat/android-native`.
- **Base:** `docs/android-native/review-m2telas-sentinel.md` (APROVADO COM AJUSTES) + `impl-m2-telas-pixelcraft.md` + contrato SEN-06 (`impl-m2-backend.md` SS5).
- **Escopo:** somente `android/` + este relatório. Sem commits, sem backend web.
- **Proteção anti-clobber (lição F4B/D1):** antes de editar, staging e real conferidos arquivo a arquivo (timestamps/comprimentos idênticos; marcador D1/F3G presente nas duas cópias). A cópia final foi **arquivo a arquivo** (6 arquivos), nunca a árvore `src/` inteira. Ao final, a correção D1 e seu teste foram reconferidos no destino (linhas abaixo).

## 1. Correções aplicadas

### M2-B1 — Chave pendente do storm carrega o `desired`; divergir gera chave nova

Arquivo: `ui/dashboard/ControlViewModel.kt`.

- `pendingStormDesired` agora acompanha `pendingStormKey`: `launchStorm` só reusa a chave pendente quando o `desired` do lançamento é **igual** ao da intenção dona da chave; qualquer divergência (ON ambíguo → Desligar, ou o inverso) gera **chave nova** na hora — nunca o 409 `idempotency_key_reused` de cara no caminho de desfazer. Retry da mesma intenção (mesmo desired) continua reusando (429/ambíguo/em-andamento preservados).
- Mesma guarda simétrica no AC (`pendingAcTarget`), além do clear já existente em `openAcConfirmation`.

### M2-B2 — Readback do storm força poll imediato (funciona em LIVE)

Arquivos: `data/repository/TelemetryRepository.kt`, `ui/dashboard/ControlViewModel.kt`.

- Novo `TelemetryRepository.pollNow()`: epoch nova (invalida voo anterior), libera a guarda de voo e dispara `pollOnce()` imediato **independente** do modo LIVE/polling do loop periódico; a janela de 429 (`pollBackoffUntilMs`) continua valendo dentro do `pollOnce`.
- Após o HTTP 200 do `storm-mode`, o `ControlViewModel` chama `pollNow()` antes de aguardar o readback (`dashboardPollCount > baseline` + estado desejado) dentro da mesma janela de 15s — com SSE saudável, a confirmação não depende mais de um tick de 5s que nunca viraria.

### Ajustes incorporados

| Ajuste | Correção | Arquivo |
|---|---|---|
| N3 | 409 tipado pelo campo `error` machine-readable: `AppError.Conflict409` ganhou `errorCode` (lido do corpo junto da mensagem, numa única leitura do `errorBody`); o mapeamento casa `idempotency_in_progress`/`idempotency_key_reused` pelo código, com a substring localizada apenas como fallback legado | `core/network/AppError.kt`, `ControlViewModel.mapFailure` |
| N2 | Baseline ausente no readback AC ⇒ **não-confirmado explícito**: sem snapshot de referência no envio, o sucesso do POST vira `NotConfirmed` imediato ("sem leitura anterior para confirmar") em vez de confirmar por snapshot prévio | `ControlViewModel.kt` |
| N1 (texto) | Feedback `InProgress` dos dois controles passou a orientar: tentar de novo em alguns minutos; se persistir, dispensar e confirmar uma nova intenção | `ui/dashboard/DashboardScreen.kt` |

## 2. Backlog restante (dono)

| Item | Dono sugerido | Marco |
|---|---|---|
| N1 (fundo) — lease de expiração para linhas `PROCESSING` de idempotência presas por 24h no servidor (executor morto entre begin/complete) | Backend (SEN-06) | M3 |
| N4 — Chave de intenção não sobrevive à morte do processo (sem outbox): nova confirmação reexecuta com chave nova (custo aceitável no M2; AC redundante é no-op físico, storm é claim único no servidor) | PixelCraft (outbox Room) | M7 ou antes de qualquer fila offline |
| N5 — `dismiss*` durante voo ignorado em silêncio: verificado não reproduzível na UI atual (o botão Dispensar só renderiza em estados terminais, fora de voo); endurecer condicionando a `!isBusy` explícito fica como polish | PixelCraft | M3 |
| N6 (restante) — `stormActive`/`isConfigured` do espelho ainda dependem do último poll fora do readback do storm; em LIVE prolongado o rótulo pode envelhecer até o próximo poll (o servidor sempre prevalece no comando) | PixelCraft (canal dedicado) | M3 |

## 3. Testes (oráculo = contagem de POST/chaves)

Novos nesta fatia (+3):

1. `ControlViewModelTest.storm_off_apos_on_ambiguo_usa_chave_nova_sem_reused` — ON com timeout ambíguo (chave `key-1` retida, `OfflineAmbiguous`) → poll mostra storm ativo → `stormOff()` emite exatamente 1 POST com **chave nova** `key-2` e `desired=false` (sequências registradas `[key-1, key-2]` / `[true, false]`), confirma no poll seguinte. Sem 409.
2. `ControlViewModelTest.storm_readback_confirma_em_live_sem_tick_periodico` — harness em **LIVE** (SSE saudável emitido, polling periódico parado): ligar o storm confirma com exatamente **1 poll extra** (o `pollNow` pós-200; `dashboardCalls` 1→2) e o status segue `LIVE` — sem advance de tick de 5s.
3. `AppErrorTest.mapeia_409_com_codigo_machine_readable_e_mensagem` — MockWebServer 409 com `error:"idempotency_in_progress"` + mensagem: ambos os campos extraídos (prova a leitura única do corpo).

## 4. Resultados reais

```
.\gradlew.bat :app:testDevDebugUnitTest :app:assembleDevDebug :app:lintDevDebug
BUILD SUCCESSFUL in 46s

testDevDebugUnitTest (test-results/*.xml):
  AppErrorTest .................... 3 tests (2 + 1 novo N3)
  IdempotencyKeyInterceptorTest ... 3 tests
  TokenAuthenticatorTest .......... 6 tests (inclui replay D1)
  TokenAuthenticatorTransientTest . 5 tests
  SessionRepositoryTest ........... 12 tests (inclui logout proativo D1)
  TelemetryRepositoryTest ......... 8 tests
  ControlViewModelTest ............ 8 tests (6 + 2 novos B1/B2)
  LoginViewModelTest .............. 5 tests
  TOTAL ........................... 50 tests, 0 failures/errors/skipped

lintDevDebug: 0 errors, 33 warnings (os mesmos do scaffold)
```

Antes: 47 testes. Depois: **50 testes** (+3). Correções paralelas reconferidas no destino após a cópia: bloco D1/F3G no `logout()` do `SessionRepository` (linha 260) e teste `logout_com_access_vencido_renova_antes_de_revogar` presente (linha 284 do teste).

Ambiente: `JAVA_HOME=<LOCALAPPDATA>\Programs\Temurin\jdk-17`, `ANDROID_HOME=<LOCALAPPDATA>\Android\Sdk`. Sem emulador nesta fatia.

## 5. Arquivos alterados (somente `android/`, cópia arquivo a arquivo)

Produção: `ui/dashboard/ControlViewModel.kt` (B1+B2+N2+N3), `data/repository/TelemetryRepository.kt` (`pollNow`), `core/network/AppError.kt` (409 tipado), `ui/dashboard/DashboardScreen.kt` (texto N1).

Testes: `test/ui/dashboard/ControlViewModelTest.kt` (+2), `test/core/network/AppErrorTest.kt` (+1).
