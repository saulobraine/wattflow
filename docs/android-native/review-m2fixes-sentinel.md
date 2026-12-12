# Review Sentinel (delta) — Correções M2-B1/M2-B2 (PixelCraft)

Revisão somente-leitura contra `review-m2telas-sentinel.md`, o log
`impl-m2-fixes-pixelcraft.md` e o código atual dos arquivos alterados.
Nenhum código alterado. Verificação do revisor:
`:app:testDevDebugUnitTest` reexecutado — **50 testes, 0 falhas**
(AppError 3, Idempotency 3, TokenAuthenticator 6, Transient 5,
SessionRepository 12, TelemetryRepository 8, ControlViewModel 8,
LoginViewModel 5) — e `assembleDevDebug` OK, batendo com o log.

## VEREDITO: APROVADO COM AJUSTES

**Zero bloqueios restantes.** B1 e B2 estão resolvidos no código com
testes determinísticos que provam exatamente os cenários dos achados;
N2 e N3 incorporados; o anti-clobber está íntegro (D1/F3G presente no
destino e a contagem monotônica 29→41→47→50 mostra que nenhuma prova
anterior foi revertida). Restam ajustes recorrentes já mapeados
(F1–F6), nenhum introduzido por esta fatia.

## M2-B1 — Chave pendente carrega o `desired`: RESOLVIDO

- `ControlViewModel.kt:361-368`: `launchStorm` só reusa
  `pendingStormKey` quando `pendingStormDesired == desired`; divergência
  (ON ambíguo → Desligar, ou o inverso) gera chave **nova** no ato e
  atualiza o dono. Mesma intenção (retry após ambíguo/429/em-andamento)
  continua reusando — os CTs de retry e de 429 seguem verdes.
- Guarda simétrica no AC (`:174-181` + `pendingAcTarget`): reuso só com
  target igual; o clear de `openAcConfirmation` já existia. O retry
  ambíguo legítimo do AC (`retry_da_mesma_intencao...`, mesmo target)
  não quebrou — suíte verde confirma.
- Prova: `storm_off_apos_on_ambiguo_usa_chave_nova_sem_reused`
  (`ControlViewModelTest:325`) reproduz o cenário exato do achado —
  ON com timeout ambíguo retendo `key-1`, poll mostrando ativo,
  `stormOff()` emite `[key-1, key-2]`/`[true,false]` e confirma no poll,
  sem 409. Invariante dos campos: `pending*Key != null ⇒ pending*Desired/
  Target` preenchido (os limpezas zeram a chave; o generation preenche o
  par junto) — sem caminho de reuso com dono desconhecido.

## M2-B2 — `pollNow()` pós-200 alimenta o readback em LIVE: RESOLVIDO

- `TelemetryRepository.pollNow()` (`:167-172`): no-op se o repositório
  estiver parado; epoch nova invalida o voo anterior; libera a guarda e
  dispara `pollOnce()` imediato pelo scope do repositório — a janela de
  429 continua valendo **dentro** do `pollOnce` (retorna sem request), e
  o `finally` do voo invalidado não derruba a guarda do voo novo
  (comparação de epoch, `:424-426`).
- O `ControlViewModel` chama `pollNow()` após o 200 e **antes** do
  `first{}` do readback (`:390-398`), dentro da mesma janela de 15s; o
  baseline é o `dashboardPollCount` capturado no lançamento, então um
  poll concorrente pré-comando não confirma (exige contador maior **e**
  estado desejado do poll posterior).
- Corrida com o tick de 5s: um único voo efetivo por vez (CAS da guarda;
  o voo perdedor é invalidado por epoch e descartado) — no máximo um
  request desperdiçado por colisão, sem double-poll aplicado. Sair da
  tela: o `pollNow` está dentro da coroutine do `viewModelScope` — VM
  cancelada não chega lá; e se o poll já disparou, `stop()` invalida
  tudo por geração/`started`.
- Prova: `storm_readback_confirma_em_live_sem_tick_periodico` (`:377`)
  coloca o harness em LIVE (SSE emitido, loop parado), liga o storm e
  assevera exatamente **1 poll extra** (dashboardCalls 1→2), `Confirmed`
  e status LIVE preservado — sem avanço de tick.

## N3 — 409 tipado pelo campo `error`: RESOLVIDO

- `AppError.httpExceptionToAppError` (`AppError.kt:62-76`) lê o
  `errorBody` **uma única vez** na string `body` e dela extrai mensagem e
  `errorCode` (`Conflict409.errorCode`). `mapFailure`
  (`ControlViewModel.kt:523-540`) casa primeiro pelo código
  (`idempotency_in_progress` ⇒ `InProgress` retryable;
  `idempotency_key_reused` ⇒ `Terminal`); a substring localizada
  ("em andamento") só roda no `else` (código ausente/desconhecido) como
  fallback legado — um código presente e divergente nunca é mascarado
  pela mensagem, nos dois sentidos.
- Prova: `AppErrorTest.mapeia_409_com_codigo_machine_readable_e_mensagem`
  via MockWebServer assevera os dois campos da mesma leitura.

## N2 — Baseline ausente = não-confirmado explícito: RESOLVIDO

- `launchAc`: sem snapshot de referência no envio (`baselineUpdatedAt ==
  null`), o 200 vira `NotConfirmed` imediato com texto próprio ("sem
  leitura anterior para confirmar", `:208-217`) em vez de confirmar por
  um snapshot que já vigorava. Direção segura (nunca falso-confirmado);
  a chave é retida mas `NotConfirmed` não é retryable por estado — a
  próxima ação é sempre intenção nova via diálogo (que limpa a chave).

## Anti-clobber — D1/F3G íntegro, nada revertido

- O bloco D1/F3G está no destino: renovação proativa única sob
  `tryLock` no `logout()` (`SessionRepository.kt:260-277`, marcador
  explícito no comentário) e o teste
  `logout_com_access_vencido_renova_antes_de_revogar` presente
  (`SessionRepositoryTest.kt:284`, dentro dos 12 CTs da suíte).
- Marcadores das fatias anteriores conferidos presentes em conjunto:
  funil epoch-checked (`clearAndUnauthenticateIfCurrent`), teto de
  refresh do B3 (`MAX_CONSECUTIVE_REFRESH_FAILURES`), callback do
  authenticator ligado, comportamento transiente do
  `TokenAuthenticatorTransientTest` (5 CTs). E a prova forte é
  aritmética: 29 (M1) → 41 (F3F/D1) → 47 (M2 telas) → 50 (esta fatia),
  com zero testes removidos — nenhuma prova anterior foi perdida pela
  cópia arquivo a arquivo. O `git status` de `android/` mostra só os
  arquivos esperados das frentes conhecidas.

## Ajustes não-bloqueantes restantes (recorrentes, com dono no backlog)

### F1 — `clearSession()` público continua incondicional

- `SessionRepository.kt:301-306` segue sendo a única limpeza terminal
  fora do funil epoch-checked (callback do authenticator + polling 401);
  hoje coberto pelas gerações dos chamadores. Correção: aceitar
  `expectedEpoch` opcional. (Mesmo F1 das revisões M1-fixes/D1.)

### F2 — Check-then-act do epoch não é atômico vs. preempção

- `clearAndUnauthenticateIfCurrent` e o `finally` do logout conferem e
  mutam em statements sequenciais sem lock comum com o `finishLogin`;
  janela de instruções, já aceita nas revisões anteriores. Correção:
  bloco sincronizado único para checagem+mutação.

### F3 — Pós-teto de refresh, o polling ainda tenta a cada 5s (via authenticator)

- O teto de 5 falhas para o caminho SSE; em produção, cada tick de
  polling pós-teto ainda dispara uma tentativa de refresh no
  authenticator (cadência limitada de 1/5s, sem limpar sessão — B1
  correto). O CT do teto usa fake direto e não enxerga esse tráfego.
  Correção: pausar também o polling após o teto (só `retryNow` destrava)
  ou documentar a cadência como aceita.

### F4 — Graça server-side: decrypt depois do claim (backend, recorrente)

- `consumePredecessorGrace` reivindica antes de decifrar; falha de
  decrypt queima a tolerância e o retry cai em reuse. Já registrado nas
  revisões A1-fixes/D1; segue para a fatia de backend oportuna.

### F5 — Cap absoluto da `Session` vs. texto "rolling" (contrato, recorrente)

- Inalterado: a sessão utilizável morre em login+30d/1d mesmo com
  atividade (a rotação não estende a linha `Session`). Decidir entre
  estender na rotação ou corrigir o texto do contrato antes de o cliente
  depender do rolling.

### F6 — Marcador por mensagem no `$transaction` (backend, recorrente)

- Discriminação de corrida por igualdade de texto de exceção no helper
  de famílias; se o Prisma embrulhar, o perdedor degrada para erro
  (fail-closed). Devolve o veredito como valor da transação.

## Conclusão

**APROVADO COM AJUSTES** — M2-B1 e M2-B2 resolvidos com prova
determinística dos cenários exatos, N2/N3 incorporados, anti-clobber
íntegro. Commit liberado; F1–F6 seguem como follow-ups nomeados já
mapeados nas revisões anteriores, sem nova rodada de revisão.
