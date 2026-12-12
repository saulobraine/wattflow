# Review Sentinel (delta) — Correções M1-B1/B2/B3 do PixelCraft

Revisão somente-leitura das correções contra `review-m1-sentinel.md` e o
log `impl-m1-fixes-pixelcraft.md`, conferidas no código atual e em testes.
Nenhum código alterado.

## VEREDITO: APROVADO COM AJUSTES

**Zero bloqueios restantes.** B1, B2 e B3 estão resolvidos no código com
testes determinísticos que provam o comportamento (não só o caminho
feliz), e os ajustes N1/N2/N3/N5/N7 foram incorporados de fato; N4 segue
aberto por desenho (pipeline G3) e N6 foi documentado. Restam 7 ajustes
não-bloqueantes (F1–F7), todos P3/recorrentes, nenhum introduzido como
regressão funcional nova além dos já conhecidos do contrato A1.

Verificação executada pelo revisor: `:app:cleanTestDevDebugUnitTest` +
`:app:testDevDebugUnitTest` reexecutados — **41 testes, 0 falhas**
(AppError 2, Idempotency 3, TokenAuthenticator 6,
TokenAuthenticatorTransient 5, SessionRepository 12, TelemetryRepository
8, LoginViewModel 5) — e `:app:assembleDevDebug` OK. O log fala em 39
testes; o real é 41 (teste de ordem no TokenAuthenticator e o CT do
logout D1-H2 entraram sem atualizar a contagem — só a documentação está
defasada, o código está à frente dela).

## B1 — falha transitória preserva, só 401 definitivo limpa: RESOLVIDO

- `core/network/TokenAuthenticator.kt:71-102`: `IOException` do refresh e
  qualquer exceção não-IO (virando `IOException` com causa) **propagam sem
  limpar**; HTTP não-2xx ≠ 401 (5xx/429/…) propaga `IOException` com o
  código preservando store e sem sinalizar expirado; 2xx sem par idem.
  Só `401` (refresh recusado) limpa e sinaliza. A cascata antiga foi
  cortada na raiz: o `/me` de restauração nunca mais roda sem credencial
  por falha transitória — o erro sobe como `Offline` e
  `applyMeResult` preserva/`RestoreFailed` (`SessionRepository.kt:321-331`).
- Prova: `TokenAuthenticatorTransientTest` (5 CTs novos) assevera por
  estado da store + contador de callbacks os quatro caminhos
  (IOException/500/429 preservam e propagam; 401 limpa e sinaliza 1×) e a
  **ordem** `refresh=` antes de `access=` no evento da FakeTokenStore.
- Ordem anti-kill: `saveRefreshToken` (tmp+rename no Keystore) antes de
  `accessToken` em memória (`:94-95`), idêntica à do `SessionRepository`
  (`:405-409`). Kill entre as linhas deixa o sucessor em disco e nada em
  RAM — o restore seguinte o usa; kill durante o save deixa o arquivo
  antigo (rename é a via normal), coberto pela graça server-side de 60s.
  Atômica na prática para o modelo de ameaça do aparelho.

## B2 — epoch em todos os clears de erro: RESOLVIDO

- Novo funil `clearAndUnauthenticateIfCurrent` (`SessionRepository.kt:
  425-430`) cobre **todos** os clears de erro: `applyMeResult` (200-anônimo
  e 401, `:317,:324`) e `refreshInternalLocked` (sem refresh guardado,
  exceção 401, HTTP 401 — `:339,:350,:359`). Persistência de sucesso já era
  epoch-checked (`:373-374`) e segue.
- `logout()` ganhou epoch próprio (`:266`) capturado antes de qualquer
  await; o `finally` só limpa se a geração ainda for a dele (`:291-295`) —
  login concluído no meio do voo nunca é apagado (CT determinístico com
  gate no `logoutHandler`, `SessionRepositoryTest:340`).
- Provas determinísticas com `CompletableDeferred`: refresh antigo 401
  após login novo (`:201`), `/me` tardio 401 após login novo (`:242`) —
  tokens e estado do login novo intactos nos dois. O CT
  `logout_com_access_vencido_renova_antes_de_revogar` (`:283`, fatia
  D1-H2) também confere: 1 refresh proativo antes do `logout-device`,
  com o access novo já na store.
- Resíduo (F1/F2 abaixo): `clearSession()` público segue incondicional e
  o par check-then-act não é atômico frente a preempção — janelas
  estreitas, sem CT falhando.

## B3 — backoff SSE pós-401: RESOLVIDO

- `TelemetryRepository.kt:275-313`: refresh `TransientFailure` **não**
  reabre de imediato — selo `RECONNECTING`, erro tipado do refresh
  exposto, `pollOnce()` imediato e retorno pelo `scheduleReconnect`
  compartilhado (2s→15s + jitter 0–500ms), com piso = `max(Retry-After do
  stream, Retry-After do erro de refresh)` (`:308-310`). Sucesso zera o
  contador e reconecta na hora (ramo legítimo de expiração); terminal
  para tudo (`stop()`).
- Teto: 5 falhas consecutivas de refresh ⇒ `OFFLINE` sem agendar nada
  (`:304-307`); `retryNow()` e `start()` zeram contador e_backoff
  (`:124-125,162-164`) — destrave manual provado no comportamento (o CT
  encerra em OFFLINE após o teto; o caminho de volta é o mesmo `retryNow`
  já exercitado nos testes de reconexão).
- Prova: `backoff_apos_401_limita_chamadas_de_refresh_e_para_no_teto`
  (`TelemetryRepositoryTest:289`) — sem reconexão imediata, exatamente
  uma reconexão por janela de backoff, e **zero** refresh/conexões novas
  após +60s virtuais no teto. Limite do fake (registrado como F3): no
  cliente real o polling pós-teto ainda dispara o authenticator a cada
  tick de 5s.

## Ajustes N incorporados

| Ajuste | Estado |
| --- | --- |
| N1 SSE readTimeout | **Feito.** 45s no client dedicado (`NetworkModule.kt:171`) — casa com o heartbeat de 15s do servidor e detecta conexão meio-morta. |
| N2 polling × Retry-After | **Feito.** Janela `pollBackoffUntilMs` confere antes de emitir (`TelemetryRepository.kt:360`), limpa no sucesso/`retryNow`/`start`; CT com relógio falso+virtual prova zero requests dentro da janela de 30s. |
| N3 RECONNECTING + idade em LIVE | **Feito.** Estado atribuído no ramo 401-transitório, no `scheduleReconnect` a partir de OFFLINE e no polling `Offline` com job ativo (`:298,338-342,411-415`); LIVE mostra "Atualizado há Xs" e, sem snapshot, "aguardando telemetria" (`DashboardScreen.kt:215-220`). |
| N5 callback ligado + log de logout | **Feito.** `Provider<SessionRepository>` quebra o ciclo sem eager init (`NetworkModule.kt:128-135`); `lastLogoutError` tipado e sem segredo (`SessionRepository.kt:290-292` — só diagnóstico, sem superfície de UI, aceitável). |
| N6 bases de relógio | **Documentado** no KDoc (`TelemetryRepository.kt:78-81`) com a regra homogênea quando há carimbo do servidor dos dois lados. |
| N7 FLAG_SECURE | **Feito** no login com add/dispose (`LoginScreen.kt:67-74`). |
| N4 versionCode/assinatura | **Aberto por desenho** — `build.gradle.kts` não entrou na fatia; continua pré-condição do pipeline de release (G3), não deste diff. |

## Regressões procuradas — nenhuma encontrada

- `logout()` proativo novo (D1-H2): `tryLock` impede disputa com
  restore/refresh (sem access, o authenticator é o backstop), terminal
  pula o POST já inútil, transiente segue ao revogar mesmo assim — CT
  verde nos três comportamentos (expirado renova 1×; o voo tardio não
  apaga login novo; o `finally` epoch-checked).
- Troca da exceção no authenticator: o `synchronized` libera o monitor no
  throw e o `refreshApi` roda no client limpo (sem authenticator) — sem
  recursão nem deadlock; os CTs antigos de 401/renovação seguem verdes.
- `parseRetryAfterSeconds` promovido a `internal` é usado com o mesmo
  parser nos três pontos (AppError, refresh 429 do repositório, header do
  SSE) — semântica única, sem regressão de formato.

## Ajustes não-bloqueantes restantes

### F1 — `clearSession()` público continua incondicional

- `SessionRepository.kt:301-306` incrementa epoch e limpa sem conferir
  geração — é o ponto usado pelo callback do authenticator e pelo polling
  401. Os chamadores atuais estão guardados pelas próprias gerações
  (pollEpoch/sseGeneration e o disparo síncrono dentro do
  `authenticate`), então a janela é estreita; mas é a única porta de
  limpeza fora do funil epoch-checked do B2.
- Correção: aceitar um `expectedEpoch` opcional (ou geração) em
  `clearSession` e conferir antes de limpar, para a garantia valer também
  para quem chama de fora.

### F2 — check-then-act do epoch não é atômico frente a preempção

- `clearAndUnauthenticateIfCurrent` (`:425-430`) e o `finally` do logout
  (`:291-295`) conferem e mutam em statements sequenciais sem lock comum
  com o `finishLogin` — um login que preempte entre a checagem e o
  `clear()` ainda pode perder os tokens. Os CTs atuais (interleavings
  grosseiros via deferred) passam; a janela é de instruções, não de rede.
- Correção: executar checagem+mutação dentro do mesmo `synchronized`
  usado por `finishLogin`/`persistMobileSession`, ou serializar as
  mutações terminais pelo `mutex` onde ele já não é o dono do voo.

### F3 — Pós-teto, o polling real continua tentando refresh a cada 5s

- No teto de 5 falhas o SSE para, mas o `pollingJob` segue com ticks de 5s;
  em produção cada tick 401 dispara o `TokenAuthenticator` (1 tentativa de
  refresh/tick, propagada como `Offline` sem limpar — B1 correto, mas
  cadência de 12/min contra o limite server-side de 30/15min da família).
  O CT do teto usa fake direto de `TelemetryApi` (sem authenticator) e por
  isso não enxerga esse tráfego.
- Correção: ao atingir o teto, também pausar o polling (ou aplicar a
  janela de backoff do contador a `pollOnce`), deixando o `retryNow`
  como único destrave — ou documentar a cadência como aceita.

### F4 — Graça single-predecessor: decrypt depois do claim (recorrente)

- `consumePredecessorGrace` (servidor, `mobileSessionHelper.ts:383-403`)
  reivindica a graça e só então decifra; falha de decrypt queima a
  tolerância e o retry cai em reuse ⇒ revoga a família. Já era o F2 da
  revisão A1-fixes e segue aberto (baixo impacto: exige chave
  trocada/corrompido).
- Correção: decifrar/validar antes do claim ou reverter `predecessorUsedAt`
  no erro.

### F5 — TTL "rolling" continua limitado pela `Session` (recorrente)

- A linha `Session` nasce com expiração fixa login+TTL e a rotação não a
  estende; com a barreira R1-01 do refresh, a sessão utilizável morre no
  cap original (30d/1d) mesmo com atividade — comportamento fail-closed e
  idêntico ao que o access já tinha, mas o texto do contrato ainda diz
  rolling. Decidir (estender na rotação ou corrigir o texto) antes do
  cliente depender do rolling.

### F6 — Marcador de corrida por mensagem no `$transaction` (recorrente)

- A discriminação perdedor/vencedor por igualdade de `message`
  (`ROTATION_LOST_MARKER` e o de registro) degrada para 500 no perdedor se
  o Prisma embrulhar erros do callback — fail-closed, sem vazamento.
- Correção: devolver o veredito como valor da transação em vez de texto
  de exceção; confirmar na primeira ativação real.

### F7 — Contagem de testes do log defasada (39 vs 41 reais)

- Só documentação: os dois testes além do previsto (`logout_com_access_
  vencido` e o 6º do authenticator) existem e passam. Atualizar a tabela
  do log na próxima fatia para a conferência futura não discutir número.

## Conclusão

**APROVADO COM AJUSTES** — M1-B1, M1-B2 e M1-B3 resolvidos com prova em
teste determinístico; commit liberado. F1–F7 entram como tarefas nomeadas
(sem nova rodada de revisão), sendo F3 o único com efeito observável em
produção (cadência de retries pós-teto) e F5 uma decisão de contrato
pendente sobre o TTL.
