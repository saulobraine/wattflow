# Review Sentinel — Telas/ações de controle M2 (Android, PixelCraft)

Revisão somente-leitura do diff em `android/` contra
`impl-m2-telas-pixelcraft.md`, o contrato SEN-06 de `impl-m2-backend.md`
e o plano §4/§5.2. Nenhum código alterado. Verificação do revisor:
`:app:testDevDebugUnitTest` reexecutado — **47 testes, 0 falhas**
(inclui os 6 novos de `ControlViewModelTest`) — `assembleDevDebug` OK e
`lintDevDebug` 0 errors/33 warnings, batendo com o log.

## VEREDITO: APROVADO COM AJUSTES

A disciplina está certa no essencial: trava de voo atômica única, palavra
tipada validada também no ViewModel (sem bypass por Enter), chave de
idempotência por intenção com retry manual, nenhum erro virando sucesso
visual e nenhuma contagem local. Há **2 bloqueios** (M2-B1: chave reusada
entre intenções opostas do storm; M2-B2: readback do storm nunca confirma
com SSE ao vivo), ambos localizados no `ControlViewModel`, a corrigir
antes do commit. O restante são ajustes (N1–N6).

## Bloqueios (must-fix)

### M2-B1 — [P2] `stormOff()` reutiliza a chave da intenção ON pendente e toma 409 `reused` de cara

- Evidência: `ControlViewModel.kt:307-309` — `stormOff()` chama
  `launchStorm(false)` sem limpar/conferir `pendingStormKey`; o
  `launchStorm` (`:333`) reutiliza qualquer chave pendente. Cenário real
  e alcançável pela UI: ligar o storm ⇒ servidor aplica, resposta se
  perde ⇒ `OfflineAmbiguous(true)` com a chave retida ⇒ o poll seguinte
  mostra o storm ativo e o botão **Desativar** aparece
  (`DashboardScreen.kt:314-316`) ⇒ o toque de desligar envia a **mesma
  chave com payload oposto** ⇒ o servidor responde
  `409 idempotency_key_reused` (hash diverge) ⇒ a intenção de desligar
  morre em `Terminal` na primeira tentativa e só funciona no segundo
  toque (que já gerou chave nova). Nenhum efeito físico errado — o
  servidor protege — mas viola "chave nova por intenção nova" e entrega
  um erro terminal falso justamente no caminho de desfazer.
- Correção: guardar o `desired` junto da chave pendente e gerar chave
  nova sempre que o `desired` do lançamento divergir do pendente (o
  retry da mesma intenção — mesmo `desired` — continua reusando). O
  lado AC já está seguro (`openAcConfirmation` limpa a chave em
  `:123`). CT novo: ON ambíguo → `stormOff()` emite POST com chave nova
  e `desired=false`.

### M2-B2 — [P2] Readback do storm nunca confirma enquanto o SSE está LIVE

- Evidência: a confirmação do storm exige `dashboardPollCount`
  incrementado com o estado desejado (`ControlViewModel.kt:355-360`), mas
  o repositório só faz polling fora de LIVE (`TelemetryRepository.kt`
  loop: `if (status != LIVE) pollOnce()` a cada 5s) — com o stream
  saudável, nenhum poll novo acontece, o contador não anda e **toda**
  ativação/desativação de storm termina em `NotConfirmed` após 15s,
  mesmo com o servidor tendo aplicado. O espelho `stormActive` do botão
  tem o mesmo problema (só atualiza em poll). Os CTs passam porque o
  harness nunca entra em LIVE (SSE mudo ⇒ polling ativo).
- Correção: após o 200 do storm, forçar um poll imediato (expor um
  `pollNow()`/refresh de dashboard no `TelemetryRepository` e chamá-lo
  antes de aguardar o readback), mantendo o `first{}` sobre
  `pollCount > baseline`. CT novo: SSE em LIVE ⇒ toggle confirma sem
  esperar o tick de 5s (que nunca virá).

## O que está correto (verificado linha a linha)

- **Trava de voo (C01 não repete)**: um único `AtomicBoolean` serializa
  AC+storm; `confirmAcWord`/`confirmStormOn`/`stormOff`/`retry*` todos
  convergem para `launch*` com CAS **antes** de qualquer mutação de
  estado, e a transição para `Sending` é síncrona no mesmo instante —
  duplo toque/Enter durante o voo lê `Sending` (ou perde o CAS) e emite
  **um** POST (CT com gate: 1 POST, chave `[key-1]`, `Sending` travado).
  Não há janela entre fechar o diálogo e concluir: o diálogo só sai do
  ar quando o estado deixa de ser `AwaitingWord`, já sob a trava.
- **Palavra tipada sem bypass**: o botão Confirmar desabilita com palavra
  errada **e** o ViewModel revalida (`trim().uppercase()`, `:133`) —
  IME Done (`DashboardScreen.kt:458`), botão e qualquer submit implícito
  passam pelo mesmo `confirmAcWord`; inválida ⇒ `WordRejected` com
  diálogo aberto e **0 POST**; cancelar/back/fora ⇒ `cancelAcConfirmation`
  com 0 POST (CT cobre os três).
- **Idempotência (exceto M2-B1)**: chave explícita por intenção no
  `ControlApi` (o interceptor genérico não sobrescreve); gerada uma vez
  por confirmação (UUID no DI); reusada em retry após ambíguo/429/409
  em andamento (CTs do retry com 1 efeito físico no fake e do 429 com a
  mesma chave após a janela); descartada em sucesso confirmado, erro de
  negócio, terminal e dismiss. Replay do authenticator reusa o header
  original — uma execução só no servidor.
- **Storm N2 sem atalho perigoso**: ligar exige sheet com a consequência
  em texto + Confirmar (cancelar/arrastar = 0 POST, CT); desligar em 1
  toque é o desenho aprovado (desfazer é o caminho seguro). Sheet e
  diálogo de palavra têm `onDismissRequest` = cancelar, nunca confirmar.
- **Estados honestos**: HTTP 200 `success:false` ⇒ `BusinessError` com a
  mensagem do servidor e trava liberada (CT); 429 ⇒ contagem regressiva
  por `Retry-After` tipado bloqueando retry até a janela (CT com relógio
  falso); offline/timeout ⇒ `OfflineAmbiguous` **sem enfileirar** —
  nenhuma outbox, retry só manual com a mesma chave; 5xx ⇒ `Failed`
  retryable; 409 em andamento ⇒ `InProgress` retryable manual (sem loop
  automático); 401 ⇒ `clearSession()` (NavHost volta ao login). Sucesso
  só vira `Confirmed` com readback real (AC: snapshot novo com o estado
  desejado; storm: poll posterior — com a ressalva do M2-B2); sem
  readback em 15s ⇒ `NotConfirmed` nomeado, e contagem de ciclos jamais
  é local (não há contador na UI).
- **Cancelamento ao sair**: os voos vivem no `viewModelScope`; sair da
  tela cancela VM e voo, o `CancellationException` é relançado e o
  `finally` só toca o `StateFlow` morto — nenhuma escrita em UI
  desmontada, nenhum estado comutado por resposta tardia (guardas de
  estado `AwaitingReadback` `:200,361` + geração/frescor do repositório
  de telemetria). O POST cancelado no meio é ambíguo por natureza e a
  UI seguinte lê o estado real da telemetria.
- **Segredos**: nenhum log novo (sem `Log`/`Timber`/logging interceptor);
  chaves de idempotência vivem só em campos do ViewModel; DTOs fiéis ao
  contrato backend conferido na revisão M2-backend. A fusão do D1 no
  logout está íntegra (suíte 47 com o CT do logout proativo incluído).

## Ajustes não-bloqueantes

### N1 — `InProgress` pode ficar preso até a janela de 24h do servidor

- Se o executor do servidor morrer entre o `begin` e o `complete`, a
  linha fica `PROCESSING` por 24h e todo retry com a mesma chave toma
  409 `in_progress` (manual, sem loop — seguro, mas a intenção fica
  inutilizável o dia inteiro; o escape é dispensar e abrir intenção
  nova). Correção: documentar no texto do estado ("tente de novo em
  alguns minutos; se persistir, dispense e confirme de novo") — o fix de
  fundo é o lease de `PROCESSING` no servidor (backlog do SEN-06).

### N2 — Readback de AC com baseline ausente confirma por snapshot prévio

- `ControlViewModel.kt:171,196`: com baseline `null` (nenhum snapshot
  ainda), o primeiro snapshot com o estado desejado confirma mesmo tendo
  sido recebido antes de o equipamento aplicar — só é falso-confirmado
  quando o estado **já era** o desejado (comando redundante), então o
  dano é nulo; com baseline presente, timestamps iguais em ms entre
  fontes podem empurrar para `NotConfirmed` honesto. Correção: tratar
  baseline ausente como "exigir snapshot com `updatedAt` posterior ao
  envio" quando o relógio do servidor estiver disponível.

### N3 — Detecção do 409 pela substring localizada da mensagem

- `ControlViewModel.kt:486-487`: `in_progress` vs `reused` decididos por
  `message.contains("em andamento")` — o servidor já devolve o campo
  `error` machine-readable (`idempotency_in_progress`), mas o
  `AppError.Conflict409` só carrega a mensagem. Correção: propagar o
  `error` do corpo no `AppError` e casar pelo código.

### N4 — Chave de intenção não sobrevive à morte do processo

- `pendingAcKey`/`pendingStormKey` são campos do ViewModel: processo
  morto entre o POST aplicado e a leitura do resultado perde a chave, e
  a nova confirmação do usuário-executa de novo com chave nova (para AC,
  repetir LIGAR com o estado já ligado é no-op físico; o custo é um
  ciclo contado a mais no servidor). Aceitável no M2 (exige nova
  confirmação digitada); registrar como resíduo se um dia houver outbox
  persistida de intenções.

### N5 — `dismiss*` durante o voo é ignorado em silêncio

- `dismissAcResult`/`dismissStormResult` retornam sem efeito com
  `inFlight` (`:162-166,325-329`) — correto para não perder a chave, mas
  o botão Dispensar visível nesse estado parece quebrado. Correção:
  desabilitar o Dispensar enquanto `isBusy` (a tela já condiciona vários
  botões a `!isBusy`; alinhar este também).

### N6 — `stormActive`/`isConfigured` do espelho podem estar velhos em LIVE

- Mesmo fundo do M2-B2: fora do readback, o rótulo Ativar/Desativar
  depende do último poll; em LIVE prolongado ele pode mostrar o estado
  oposto ao real até o próximo poll (que só vem na perda do stream).
  Correção junto do M2-B2 (poll forçado pós-comando) ou lendo o flag de
  um canal dedicado futuramente; até lá, o botão errado só muda o rótulo
  — o servidor sempre prevalece no comando.

## Conclusão

**APROVADO COM AJUSTES** — trava de voo, palavra tipada, taxonomia de
erros honesta e cancelamento estruturado estão corretos e provados;
M2-B1 (chave entre intenções opostas do storm) e M2-B2 (readback preso
ao polling que não roda em LIVE) devem ser corrigidos antes do commit,
com os CTs indicados. N1–N6 entram como follow-ups nomeados.
