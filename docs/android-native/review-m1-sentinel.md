# Review Sentinel — Diff Android M1 (scaffold A2 + telas somente-leitura)

Revisão linha a linha do diff não commitado em `android/` contra o log
`impl-m1-telas-pixelcraft.md`, o plano §2/§3.5/§4/§5.1 e o contrato A1.
Nenhum código alterado. Verificação executada pelo revisor:
`:app:testDevDebugUnitTest` reexecutado do zero — **29 testes, 0 falhas**
(2+3+5+8+6+5) — e `:app:assembleDevDebug` BUILD SUCCESSFUL, com
`JAVA_HOME`/`ANDROID_HOME` do M0.

## VEREDITO: APROVADO COM AJUSTES

A fundação está certa: refresh cifrado no Keystore com access só em RAM,
single-flight com epoch no `SessionRepository`, trava de voo atômica no
login, telemetria com fonte única/epoch/frescor e estados honestos,
manifest mínimo e origens fail-fast. Há **3 bloqueios de código** (todos
em classificação de erro de refresh e disciplina de epoch/backoff —
correções localizadas) a fazer **antes do commit**. O restante são
ajustes não-bloqueantes.

## Bloqueios (must-fix)

### M1-B1 — [P2] `TokenAuthenticator` limpa a sessão em falha transitória de refresh e persiste na ordem invertida

- Evidência: `core/network/TokenAuthenticator.kt:63-84` — qualquer exceção
  do `refreshApi.refresh` (inclusive `IOException` de rede) vira `null` ⇒
  `tokenStore.clear()` + sinal de expirado; qualquer HTTP não-2xx idem.
  Isso derruba o refresh guardado numa queda transitória exatamente no
  caminho que o `SessionRepository` protege (o refresh **próprio** dele
  classifica certo em `SessionRepository.kt:317-343`, e o teste
  `SessionRepositoryTest:88-96` prova a preservação — mas o caminho do
  authenticator, usado por `/me` e pelo polling, faz o oposto e não tem
  teste para IOException/5xx). Em cascata, o `/me` seguinte sem header
  volta 200-anônimo e `applyMeResult` limpa de novo
  (`SessionRepository.kt:279-283`): rede instável = logout.
- Agravante na mesma função: `:82-83` grava o access em memória **antes**
  de persistir o refresh sucessor — inverso da ordem anti-kill do contrato
  A1 (regra 3: persistir cifrado e confirmar antes de confiar no access);
  kill entre as duas linhas deixa o predecessor consumido no disco
  (recuperável só dentro da graça de 60s do servidor).
- Correção: classificar como o `SessionRepository` já faz — 401 do refresh
  ⇒ limpa+sinaliza; `IOException`/5xx/429 ⇒ **não limpa** e lança
  `IOException` (o OkHttp propaga ao caller como erro de rede ⇒
  `Offline` transitório, sem virar 401 terminal nos repositórios); trocar
  a ordem para `saveRefreshToken` → `accessToken`. Teste novo: refresh com
  `IOException` preserva store e não sinaliza expirado.

### M1-B2 — [P2] Epoch do `SessionRepository` não protege as limpezas nos ramos de erro

- Evidência: o sucesso respeita epoch (`SessionRepository.kt:346-349,
  384-388`), mas os ramos terminais executam `tokenStore.clear()`
  incondicionalmente — `refreshInternalLocked` em `:306,321-322,334-335` e
  `applyMeResult` em `:280,289`. Um voo antigo que falha (401) depois que
  logout+login completaram apaga os tokens da sessão **nova** (o estado
  fica `Authenticated` com store vazio; a próxima chamada 401 limpa de vez).
  O invariante documentado no KDoc (`:59-61`, "resposta tardia nunca
  sobrescreve o estado vigente") vale para o estado, não para os tokens.
- Correção: conferir `epoch.get() == expectedEpoch` imediatamente antes de
  **cada** mutação de efeito (`clear`, persist, troca de estado) nos ramos
  de sucesso **e** de erro; idealmente rotear tudo por helpers
  epoch-checked. Teste: refresh em voo (deferred) + logout + login ⇒ falha
  tardia do voo antigo não limpa o store novo.

### M1-B3 — [P2] Reconexão SSE após 401 entra em loop sem backoff contra `/refresh`

- Evidência: `TelemetryRepository.kt:247-258` — em falha 401 do stream,
  `refreshAccess(force=true)`; se o resultado for transitório (rede/5xx),
  o código chama `connectSse()` imediatamente, que reabre o stream com o
  access vencido ⇒ novo 401 ⇒ novo refresh forçado, sem delay, sem teto de
  tentativas. Cada volta consome o orçamento server-side de 30
  refresh/15min da família (A1) e martela login/sync do servidor durante
  uma indisponibilidade parcial; o caminho não-401 tem backoff 2s→15s
  (`:273-287`), o de 401 não passa por ele.
- Correção: reconectar o ramo `forceRefresh` pelo mesmo `scheduleReconnect`
  (backoff+jitter) ou atrasar no chamador; considerar contar falhas
  consecutivas de refresh e parar com `OFFLINE` após N tentativas.

## O que está correto (verificado linha a linha)

- **Keystore (`TokenStore.kt`)**: AES-256/GCM, chave não-exportável no
  `AndroidKeyStore`, arquivo `IV||ciphertext` com escrita via tmp+rename;
  access só em RAM (`@Volatile`); chave invalidada ⇒ arquivo apagado e
  retorno `null` (novo login) sem crash; `allowBackup=false`.
- **Single-flight/epoch no caminho feliz**: `Mutex` + retorno antecipado no
  `restore()`/`refreshAccess()` (`SessionRepository.kt:93-98,215-232`),
  persistência do sucessor **antes** do access (`:378-382`), restore
  concorrente = 1 refresh (teste), logout incrementa epoch e invalida voo
  tardio no sucesso, `logout()` chama `logout-device` **antes** de limpar
  (ordem do contrato A1) e limpa em qualquer caso.
- **401 terminal volta ao login**: polling 401 ⇒ `clearSession()`+`stop()`
  (`TelemetryRepository.kt:323-327`); NavHost navega por `SessionState`
  com `popUpTo` inclusivo nos dois sentidos (sem voltar ao dashboard por
  Back); splash com `RestoreFailed` preserva sessão e oferece retry.
- **Login/TOTP**: CAS `AtomicBoolean` antes de lançar (segundo toque/Enter
  não emite POST — provado em teste), cooldown 429 por `Retry-After`
  (segundos ou data HTTP em `AppError.kt:91-102`) com ticker **finito**,
  `rememberMe` repetido na etapa 2 (asserção em `LoginViewModelTest:133`),
  senha limpa ao entrar no TOTP, challenge só no ViewModel (nunca
  persistido/logado/rota), checkbox de rememberMe só na etapa de
  credenciais (não dá para divergir na etapa 2).
- **Telemetria**: um único stream por `start()` idempotente + `stop()` no
  `onCleared`; geração SSE invalida callbacks tardios; polling com guarda
  de voo + epoch (o `finally` só libera a guarda do próprio epoch,
  `:340-344`); snapshot atômico por fonte com frescor (`:347-353`);
  `data:null` vira LIVE sem inventar valor; fonte desconhecida nunca é
  inferida (`acOutputEnabled==null` ⇒ "FONTE NÃO CONFIRMADA", e qualquer
  ação fora do mapa explícito cai em `null`); valores ausentes renderizam
  "—"; selo é apresentacional (fecha o C02 no nativo).
- **Segredos/permissões/origens**: nenhum `Log`/logging interceptor no
  app (busca vazia em `src/main`); DTOs fiéis ao servidor (campos do SSE e
  do dashboard conferidos contra `LiveTelemetrySnapshot`/
  `dashboard-status.ts`); manifest só com `INTERNET`, `exported` apenas no
  launcher, sem deep links; cleartext negado na base e só loopback no
  flavor dev; flavor prod/staging release exige origem HTTPS validada
  (sem credencial/caminho/query) com fail-fast preguiçoso no BuildConfig
  (`build.gradle.kts:14-146`); SDKs 26/36 conforme o plano; `.gitignore`
  cobre `*.jks`, `key.properties`, `google-services.json`; proguard mínimo
  e sem keep amplo.

## Ajustes não-bloqueantes

### N1 — SSE sem timeout de leitura não detecta conexão meio-morta

- `NetworkModule.kt:160-164` usa `readTimeout(0)`; queda silenciosa de
  rede/NAT sem RST deixa o stream "LIVE" pendurado até o TCP desistir.
  Correção: `readTimeout` ~45s (heartbeat do servidor é 15s) para o
  `onFailure` disparar a reconexão com backoff.

### N2 — Polling ignora a duração de `Retry-After` em 429

- `TelemetryRepository.kt:328-339` mantém o tick de 5s mesmo sob 429.
  Correção: guardar `retryAfterSeconds` do erro e pular ticks até a janela
  (o login já faz isso; o polling deveria idem).

### N3 — Selo "Reconectando" é inalcançável e LIVE esconde a idade

- O enum existe (`ConnectionStatusIndicator.kt:38`) mas o repositório nunca
  o atribui (usa CONNECTING/POLLING); e `DashboardScreen.kt:215-216` mostra
  "Atualizado agora" em LIVE mesmo com snapshot velho (stream vivo,
  dispositivo mudo). Correção: atribuir RECONNECTING durante o backoff (ou
  remover o estado) e exibir a idade também em LIVE quando houver snapshot.

### N4 — Release: `versionCode` default 1 e assinatura opcional silenciosa

- `build.gradle.kts:47-49` cai para `1` sem `-PversionCode`, e o bloco de
  assinatura só se aplica com a propriedade presente (`:89-91`) — um
  release local sai versionCode 1/unsigned sem erro, contra o fecho do
  plano §1.4 (monotônico do pipeline) e o gate G3. Correção: falhar
  variantes `release` sem `versionCode`/assinatura no próprio build
  (o job de release do CI pode continuar dono dos valores).

### N5 — `onSessionExpired` do authenticator não ligado; logout sem diagnóstico

- Desvio 7 do log é honesto e hoje os chamadores cobrem os 401
  (repositories), mas qualquer API nova do M2+ que não passe por eles
  herda o "limpa a store calado" do B1 sem navegação garantida. Idem: a
  falha do `logout-device` é engolida sem nenhum log (`SessionRepository.kt:
  252-255`) — com B1 corrigido, registrar ao menos o `AppError` tipado em
  log local sem segredo. Correção: ligar o callback ao `SessionRepository`
  (limpeza terminal central) já neste ajuste ou como pré-condição do M2.

### N6 — Frescor mistura bases de relógio quando o servidor não manda `updatedAt`

- SSE usa `updatedAt` do servidor quando presente
  (`TelemetryRepository.kt:236`) e cai para o relógio do aparelho; polling
  usa `lastSyncTime` do servidor. Aparelho com relógio adiantado faz o
  snapshot SSE vencer sempre (e a idade exibida zera). Correção: documentar
  a regra atual e, na ausência do carimbo do servidor, usar o instante de
  recebimento também no polling para a comparação ser homogênea.

### N7 — Hardening menor de tela/armazenamento

- Login sem `FLAG_SECURE` (senha visível em recents/screenshot — o plano
  §8.3 o marcava opcional para a tela de BYOK; estender ao login é barato).
  `TokenStore.saveRefreshToken` com fallback de escrita direta não-atômica
  (`TokenStore.kt:70-73`) — aceitável (load trata corrupção como sessão
  expirada), mas o rename é o caminho normal no mesmo filesystem.

## Conclusão

**APROVADO COM AJUSTES**: corrigir M1-B1, M1-B2 e M1-B3 antes do commit
(os três são localizados: classificação de erro no authenticator + ordem
de persistência, guardas de epoch nas limpezas, backoff no ramo 401 do
SSE). N1–N7 entram como tarefas nomeadas dos marcos seguintes.
