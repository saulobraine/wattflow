# Auditoria Sentinel — Backend, bugs e concorrência (inventário exaustivo)

Relatório de auditoria somente-leitura. Nenhum código de produção foi corrigido
nesta fase. Nenhuma API real da EcoFlow foi chamada e o `.env` real não foi
usado. A nota "Credenciais EcoFlow (PROD)" não foi lida.

## Escopo e método

- Escopo lido: `src/pages/api/**`, `src/infrastructure/**`,
  `src/application/**`, `src/domain/**`, `src/lib/**` (93 arquivos de produção,
  22.433 linhas) e `prisma/schema.prisma` (284 linhas).
- Método: leitura integral dos arquivos de API, infraestrutura e aplicação;
  nos serviços de domínio puros (`AggregationEngine`,
  `AnalyticalReportService`, `BatteryHealthService`, `PaybackCalculatorService`,
  `TariffScheduleService`, `SolarSmartChargingService`, `TelemetryRollup`),
  leitura dos caminhos quentes (loops, avaliação por log) e dos parsers.
  Greps de padrões (transações, `Map`, timers, locks, writes Prisma) serviram
  apenas para localizar candidatos; toda evidência abaixo vem de leitura do
  corpo do código.
- Toolchain verificada: `package.json:11` define `test` como `vitest run`;
  `vitest.config.mts:18-23` roda em ambiente `node` sem carregar `.env`.
  Subconjunto relevante executado com mocks (`NODE_ENV=test`): 6 arquivos,
  37 testes, todos passando (`rateLimiterAndTestControl`,
  `telemetryStream`, `sessionRevocation`, `automationConcurrencyAndLock`,
  `telemetryRollupCron`, `statisticsCache`). Passar nesses testes não invalida
  os achados: eles cobrem o comportamento sequencial/em-processo pretendido.
- Implantação atual de referência: `docker-compose.yml:45-49` sobe uma única
  instância `app`; `docker-compose.yml:129-133` dispara
  `GET /api/mqtt-stream` a cada `WATCHDOG_INTERVAL_SECONDS` (default 300s,
  linha 116). O daemon local `scripts/local-sync-daemon.js:313-330` faz poll de
  `GET /api/sync` a cada 2s sem guarda em voo (fora do escopo `src/`, citado
  apenas como contexto de implantação).

## Severidade e confiança

- P0: perda de dados/corrupção com exploração trivial ou falha de segurança
  crítica em produção. P1: impacto alto confirmado (comando físico errado,
  perda silenciosa de configuração, escrita cross-tenant). P2: impacto real
  sob concorrência, retry, sobreposição de cron ou multi-instância. P3:
  impacto limitado, defesa em profundidade, performance ou higiene.
- `confirmado`: o mecanismo está provado no código. `provável`: mecanismo no
  código + condição de implantação/corrida estreita. `hipótese`: depende de
  comportamento externo (broker/dispositivo) não observável só pelo código.

## Resumo

| Severidade | Achados |
| --- | --- |
| P0 | 0 |
| P1 | 4 |
| P2 | 22 |
| P3 | 18 |
| Total | 44 |

Achados estruturais transversais: existe exatamente **um** uso de
`prisma.$transaction` em todo o escopo produtivo
(`src/pages/api/auth/register.ts:139`); não há nenhuma chave de idempotência
em POSTs críticos (a palavra só aparece em comentários); não há nenhum guard
de optimistic locking por `updatedAt`/versão em `UserConfiguration` (o campo
existe em `prisma/schema.prisma:174` e nunca é usado como condição de escrita).

## Controles positivos verificados (não são achados)

- Claim atômico de comutação ATS no banco:
  `src/infrastructure/repositories/ConfigurationRepository.ts:361-383`
  (`updateMany` condicional por `atsLastSwitchedAt`), usado no caminho diurno
  (`src/application/OrchestratorSyncUseCase.ts:1339-1355`) e no noturno
  (`src/application/OrchestratorSyncUseCase.ts:1036-1046`), com checagem do
  prefixo de falha da EcoFlow e rollback nesses dois caminhos
  (`src/application/OrchestratorSyncUseCase.ts:1066-1073`, `:1369-1376`).
- Consumo atômico de contador TOTP no login 2FA:
  `src/pages/api/auth/login-2fa.ts:190-207` (`updateMany` condicional).
- Single-flight em processo por usuário:
  `src/application/OrchestratorSyncUseCase.ts:104-122` e
  `src/infrastructure/services/LiveTelemetryService.ts:88-126` (a sequência
  get→set é síncrona, sem `await` intermediário).
- Rollup horário idempotente contra a constraint única:
  `src/infrastructure/services/TelemetryRetentionService.ts:216-219`
  (`skipDuplicates: true`) com `@@unique` em `prisma/schema.prisma:239` e
  `:267`; guarda monotônica diária em
  `src/infrastructure/services/TelemetryRetentionService.ts:262-266`.
- Sessão: `jti` único (`prisma/schema.prisma:35`), registro ausente/revogado é
  fail-closed quando há `jti` (`src/infrastructure/auth/sessionHelper.ts:247-253`),
  `tokenVersion` incrementado atomicamente com `{ increment: 1 }`.
- Timeouts com `AbortSignal.timeout` nas chamadas externas
  (`EcoFlowHttpClient.ts:160,264,454,704`; `OpenMeteoSolarForecastService.ts:612,806`;
  `NotificationDispatcher.ts:287,339`).
- Cron com comparação em tempo constante via digest
  (`src/infrastructure/security/cronAuthHelper.ts:10-14,38-58`); CSRF por
  Origin/Host nos POSTs autenticados (`sessionHelper.ts:43-96`), com as
  exceções apontadas nos achados.
- Domínio puro e stateless: busca por `this.<campo> =` em `src/domain/**` só
  encontra atribuições de construtor em value objects; os singletons de
  serviço não guardam estado mutável de instância.
- Cadastro com transação única User+UserConfiguration
  (`src/pages/api/auth/register.ts:139-158`), protegida pela constraint
  `email @unique` (`prisma/schema.prisma:14`).

## Achados P1

### SEN-01 — Settings faz read-modify-write da configuração inteira e perde escritas concorrentes [P1][confirmado]

- Evidência: leitura do snapshot em `src/pages/api/settings.ts:458-460`,
  migração de segredos em `:462-465`, resolução de ~80 campos a partir do
  snapshot (ex.: `atsCurrentCycles` absoluto em `:542-545`, `isStormModeActive`
  em `:558-561`) e `upsert` gravando todos os campos em `:795-877`. Escritores
  concorrentes reais: `src/pages/api/automations.ts:136-151`,
  `src/pages/api/test-control.ts:214-220` (incremento atômico de ciclos),
  `src/pages/api/storm-mode.ts:92-96`, `src/pages/api/finance/payback.ts:105-122`.
- Cenário: (1) POST /api/settings lê o snapshot; (2) durante a decifração/
  migração e a resolução, um sync/test-control incrementa `atsCurrentCycles`
  e grava `atsLastSwitchedAt`; (3) o POST conclui o `upsert` com os valores
  velhos do snapshot, apagando o incremento e qualquer campo alterado nesse
  intervalo. Variante por credencial: aba A rotaciona o secret EcoFlow; aba B
  (snapshot antigo) salva depois e restaura o secret anterior.
- Impacto: perda silenciosa de contadores de ciclo ATS, flags (storm mode,
  thresholds) e possivelmente restauração de credencial revogada.
- Correção: gravar somente os campos presentes no corpo (update parcial por
  campo) e/ou optimistic locking com `updatedAt` na condição do `upsert`;
  nunca resolver campos ausentes a partir de snapshot lido fora da transação.

### SEN-02 — Caminhos não-histerese ignoram a falha silenciosa da EcoFlow e contam ciclo ATS que não aconteceu [P1][confirmado]

- Evidência: contrato do cliente devolve string de falha sem lançar
  (`src/infrastructure/http/EcoFlowHttpClient.ts:354`). Os caminhos corretos
  checam o prefixo (`OrchestratorSyncUseCase.ts:1066-1073` noturno,
  `:1369-1376` diurno). Os demais chamam `setAcOutputState` e incrementam sem
  checar o retorno: corte térmico `OrchestratorSyncUseCase.ts:395-398`,
  storm `:565-568`, ponta liga `:612-615`, ponta desliga `:637-640`,
  auto-storm `:667-670` (todos via `incrementAtsCycle` incondicional,
  `ConfigurationRepository.ts:345-355`).
- Cenário: (1) temperatura atinge o corte; (2) EcoFlow recusa o comando
  (HTTP 503/timeout → string de falha, sem exceção); (3) o código incrementa
  o ciclo, grava estado de corte térmico e dispara alerta "cargas transferidas
  para a concessionária" como se a saída AC tivesse desligado.
- Impacto: contador de ciclos inflado, alerta falso de proteção térmica/storm
  e possível permanência da saída AC ligada sob corte térmico.
- Correção: reutilizar `isAcCommandFailure`/`buildAcSwitchFailureResult` e o
  claim atômico nesses cinco caminhos; só incrementar ciclo e alertar após
  sucesso confirmado.

### SEN-03 — Qualquer usuário autenticado dispara poda global de agregados de todos os tenants [P1][confirmado]

- Evidência: o endpoint restringe o rollup à própria configuração quando
  autenticado por sessão (`src/pages/api/cron/telemetry-rollup.ts:86-97`), mas
  chama `pruneHourlyAggregates(prisma, new Date(), { from })` sem escopo
  (`:110-112`); a poda apaga linhas de **todas** as configurações apenas por
  `bucketStart < cutoff` (`src/infrastructure/services/TelemetryRetentionService.ts:418-420`).
- Cenário: (1) usuário comum autenticado faz POST no endpoint do cron;
  (2) `runTelemetryRollup` roda só na config dele; (3) a poda seguinte apaga
  agregados horários vencidos de todos os tenants.
- Impacto: escrita destrutiva cross-tenant por usuário sem privilégio de cron;
  a mitigação atual é apenas a janela de retenção (default 180 dias,
  `TelemetryRetentionService.ts:20`).
- Correção: passar `configIds` também para `pruneHourlyAggregates` (ou exigir
  cron autorizado para a poda global) e filtrar o `deleteMany` por
  `userConfigurationId`.

### SEN-04 — `setAcChargingSpeed(0)` é clampado para 100W no cliente, mas o banco registra 0W [P1][confirmado]

- Evidência: clamp mínimo de 100W em
  `src/infrastructure/http/EcoFlowHttpClient.ts:370` aplicado também a
  `watts=0`. Chamadores de corte térmico e bloqueio de ponta pedem 0 e gravam
  0 no banco após o "sucesso": `OrchestratorSyncUseCase.ts:402-405` e
  `:597-599`.
- Cenário: (1) corte térmico de emergência pede recarga 0W; (2) o dispositivo
  recebe 100W e o cliente retorna sucesso; (3) `currentAcChargingWatts` é
  gravado como 0. A bateria continua recebendo carga durante a emergência,
  divergindo do estado registrado/exibido.
- Impacto: proteção térmica/ponta aplicada parcialmente, com registro falso.
- Correção: permitir 0W no clamp (mínimo 0) ou rejeitar explicitamente valores
  abaixo do mínimo do dispositivo com falha sinalizada e sem gravar 0 no banco.

## Achados P2

### SEN-05 — Storm mode usa check-then-act sobre snapshot e pode comutar/incrementar duas vezes [P2][confirmado]

- Evidência: `findUnique` em `src/pages/api/storm-mode.ts:86-88`, decisão por
  `isAlreadyInDesiredState` em `:90`, `upsert` em `:92-96`, comandos físicos e
  incremento desprotegidos em `:101-126`. O comentário em `:99-100` afirma
  atomicidade que o código não tem (a guarda usa o snapshot anterior ao
  `upsert`). O endpoint também não tem rate limit (arquivo inteiro sem
  `checkRateLimit`) e engole o erro do dispositivo retornando sucesso (`:130-146`).
- Cenário: dois POSTs paralelos `{"isStormModeActive":true}` (duplo clique,
  retry de proxy) leem `false` antes de qualquer `upsert` completar; ambos
  executam `fetchDeviceTelemetry` + `setAcOutputState(false)` e incrementam
  `atsCurrentCycles`. Vertente ON×OFF concorrente: o estado final no banco é
  o do último `upsert`, mas o estado físico segue a ordem dos comandos.
- Impacto: ciclos ATS contados em dobro, comandos físicos duplicados e
  possível divergência banco×dispositivo.
- Correção: reivindicar a transição com `updateMany` condicional
  (`isStormModeActive:false → true`) antes dos comandos físicos, à semelhança
  de `tryClaimAtsSwitch`, e adicionar rate limit.

### SEN-06 — Nenhum POST crítico aceita chave de idempotência; retries repetem efeitos físicos e cadastros [P2][confirmado]

- Evidência: busca por `idempot` no escopo produtivo retorna apenas
  comentários, nenhum header/campo processado. `test-control` executa o
  comando a cada POST e incrementa ciclo a cada sucesso
  (`src/pages/api/test-control.ts:203-222`), apoiado em
  `EcoFlowTestUseCase.ts:30`, que aplica o estado cegamente sem ler o atual;
  `src/pages/api/appliances.ts:227-236` cria aparelho novo a cada retry;
  `src/pages/api/sync.ts:141` e os crons repetem lotes inteiros a cada retry.
  O schema não tem chave de deduplicação em `SyncExecutionLog`
  (`prisma/schema.prisma:197-214`) nem unicidade em aparelhos
  (`prisma/schema.prisma:182-195`).
- Cenário: timeout de rede após a EcoFlow executar o toggle; o cliente/
  automação repete o POST (o cooldown de 10s em memória só cobre a mesma
  instância e expira). Cada repetição comuta de novo e soma um ciclo ATS.
  Em appliances, cada retry duplica uma linha de aparelho.
- Impacto: wear de relé/ciclos fictícios, comandos físicos repetidos e linhas
  duplicadas.
- Correção: aceitar `Idempotency-Key` com tabela de deduplicação por usuário+
  rota+chave (retenção curta) nos POSTs físicos/cadastrais; no test-control,
  ler o estado atual e só contar ciclo em transição real.

### SEN-07 — Cooldown de comutação e override manual vivem só em memória do processo [P2][provável]

- Evidência: `checkCooldown` consome e guarda em `Map` de módulo
  (`src/infrastructure/security/rateLimiter.ts:159-182`, store em `:16`);
  `test-control` o aplica antes da execução (`src/pages/api/test-control.ts:179-191`, consumo mesmo se o comando falhar depois) e registra o override
  manual em memória (`:211-212` → `rateLimiter.ts:207-217`). O consumo do
  override pela automação MQTT é no mesmo processo
  (`src/infrastructure/services/EcoFlowMqttStreamService.ts:663-670`).
- Cenário: duas instâncias/replicas (ou função serverless) recebem toggles
  simultâneos: ambas passam no cooldown e comutam; pior, a automação da
  instância B não enxerga o override registrado na A e desfaz a ação manual
  segundos depois, dentro da janela de 5 minutos.
- Impacto: comutação dupla concorrente e luta automação×usuário. Hoje o
  compose sobe uma instância (`docker-compose.yml:45-49`), o que mascara o
  problema; ele aparece em qualquer scale-out.
- Correção: persistir cooldown/override no banco (timestamp por configuração)
  ou claim atômico via `updateMany`, como já feito para o debounce da ATS.

### SEN-08 — Crons de sync/rollup/relatório não têm trava de sobreposição [P2][provável]

- Evidência: `GET|POST /api/sync` executa o lote sem lock distribuído
  (`src/pages/api/sync.ts:38-146`, lote sequencial em
  `OrchestratorSyncUseCase.ts:125-136`); `telemetry-rollup` e `daily-report`
  idem. O daemon local dispara a cada 2s sem guarda em voo
  (`scripts/local-sync-daemon.js:313-330`), e o watchdog de MQTT também é
  `GET` com efeito colateral (`docker-compose.yml:129-133` →
  `src/pages/api/mqtt-stream.ts:57-63`). Em processo, o single-flight por
  usuário (`OrchestratorSyncUseCase.ts:104-122`) apenas junta chamadas
  simultâneas; não impede instâncias distintas nem os efeitos dos SEN-09/10.
- Cenário: lote de sync demora mais que o intervalo (sequencial por usuário,
  cada um com chamadas HTTP de até 8s); novo disparo do cron/daemon entra em
  paralelo na outra instância (ou em nova chamada após o dedup liberar),
  reexecutando comandos não protegidos por claim (SEN-02) e disputando os
  crons abaixo.
- Impacto: comandos físicos duplicados, logs duplicados e corridas nos crons
  destrutivos (SEN-09/10).
- Correção: advisory lock do Postgres (ou linha de lease com expiração) por
  job+configuração, com `skip` quando já em execução; transformar os GETs com
  efeito em POST.

### SEN-09 — Duas execuções sobrepostas do rollup podem apagar bruto ainda não agregado e sobrescrever o diário [P2][provável]

- Evidência: a varredura pagina o bruto por cursor (`TelemetryRetentionService.ts:157-166`)
  em blocos (`:367-381`); cada execução poda o bruto ao final
  (`:390-397` → delete em `:315-317` limitado pelo bucket mais novo `:310`).
  O diário é lido (`:241-244`), comparado ao snapshot e regravado com
  `upsert` (`:261-283`).
- Cenário: execução A agrega e poda até o cutoff; execução B (cron+manual ou
  retry) ainda está paginando o mesmo intervalo e perde linhas já apagadas
  pela A — buckets daquelas horas nunca serão criados e o bruto já se foi.
  No diário, B compara com o snapshot antigo (`sampleCount` menor) e o
  `upsert` regrava um agregado menor sobre o maior gravado por A, apesar da
  guarda monolítica em `:264` ser avaliada sobre leitura stale.
- Impacto: perda permanente de histórico horário e regressão silenciosa de
  agregados diários.
- Correção: lock por job (SEN-08) serializando execuções; para o diário,
  `updateMany` condicional `sampleCount >= atual` ou recalcular dentro da
  mesma transação da leitura.

### SEN-10 — Relatório diário: envio duplicado em sobreposição e "enviado" mesmo quando nenhum canal entrega [P2][confirmado]

- Evidência: checagem por snapshot em `src/pages/api/cron/daily-report.ts:131-139`,
  disparo em `:284-299` com o resultado ignorado, e marcação
  `lastDailyReportSentAt` incondicional em `:301-304`. Falha de decifração é
  engolida virando canais vazios (`:277-282`) e ainda marca como enviado.
  O loop é sequencial por configuração com duas consultas grandes por item
  (`:157-191`), ampliando a janela.
- Cenário: (a) dois disparos sobrepostos leem `lastDailyReportSentAt` de
  ontem e ambos enviam; (b) todos os canais falham/vazios (dispatcher devolve
  sucesso falso por canal) e o código marca o dia como enviado e conta
  `dispatchedCount++`, sem nova tentativa hoje.
- Impacto: notificações duplicadas ou relatório perdido silenciosamente.
- Correção: reivindicar o envio com `updateMany` condicional
  (`lastDailyReportSentAt < início do dia`) antes de disparar e só marcar
  após sucesso de ao menos um canal; reverter a reivindicação em falha total.

### SEN-11 — Rate limit em memória: orçamento multiplicado por instância e reset por despejo (eviction) [P2][confirmado]

- Evidência: stores `Map` em `src/infrastructure/security/rateLimiter.ts:15-16`;
  poda só ao atingir 10.000 entradas, despejando as chaves mais antigas por
  ordem de inserção (`:21-53`), inclusive buckets ainda não expirados.
  Chaves de conta/IP protegem login (`src/pages/api/auth/login.ts:63-128`),
  2FA (`login-2fa.ts:60,117`), registro e trocas de senha.
- Cenário: (1) N instâncias multiplicam o orçamento (5 tentativas de conta
  viram 5×N); (2) mesmo em uma instância, um atacante que gere >10 mil chaves
  distintas (IPs/e-mails variáveis) força o despejo das chaves da vítima e
  zera o contador de conta/IP dela. `checkRateLimit`/`checkCooldown` são
  síncronos (seguros em processo), mas nada disso cruza processos.
- Impacto: força bruta a login/TOTP/registro muito acima do projetado.
- Correção: rate limit compartilhado (Redis ou tabela no Postgres com
  `upsert` atômico) e despejo apenas de entradas expiradas, nunca das vigentes.

### SEN-12 — Conexões SSE nunca revalidam a sessão: revogação não encerra o stream [P2][provável]

- Evidência: autenticação uma única vez em
  `src/pages/api/telemetry/stream.ts:29-50`; depois disso o handler só escreve
  com heartbeat de 15s (`:122-128`) e assinatura de telemetria (`:98-118`),
  sem limite de conexões por usuário e sem rechecagem de `tokenVersion`/
  `revokedAt` (mecanismos de `sessionHelper.ts:188-197`).
- Cenário: usuário abre o stream; administrador revoga a sessão (ou o próprio
  usuário faz logout/troca a senha, que incrementa `tokenVersion`); a conexão
  continua recebendo telemetria ao vivo indefinidamente, inclusive após
  expurgos feitos pela tela de sessões.
- Impacto: revogação de sessão não surte efeito sobre streams abertos;
  vazamento de telemetria para token já revogado.
- Correção: revalidar periodicamente (ex.: a cada heartbeat, com cache curto)
  ou registrar a conexão no serviço de stream e encerrá-la na revogação;
  impor teto de conexões por usuário.

### SEN-13 — Teardown do SSE depende de eventos registrados depois de um `await`; vazamento e ausência de backpressure [P2][provável]

- Evidência: headers e snapshot inicial envolvem
  `await buildKioskTelemetryExtras` (`src/pages/api/telemetry/stream.ts:86-90`)
  antes de `subscribeTelemetry` (`:98-118`) e do registro de
  `close`/`finish` (`:141-144`). O cleanup (`:132-139`) é o único ponto que
  limpa o `setInterval` e cancela a assinatura. Escrita ignora o retorno
  booleano de `response.write` (`:95,111-113,124`), sem `drain`.
- Cenário: cliente desconecta durante o `await` dos extras; o evento `close`
  já passou quando o listener é registrado, o cleanup nunca roda, e o
  heartbeat segue para sempre escrevendo num socket morto (erro engolido em
  `:125-127`), com a assinatura retida no serviço. Cliente lento acumula
  buffer em memória porque nada aplica backpressure/coalescência.
- Impacto: vazamento de timers/assinaturas por conexão abortada e crescimento
  de memória sob cliente lento ou morto.
- Correção: registrar o cleanup antes de qualquer `await` (e checar
  `request.destroyed` após cada await); respeitar `write() === false` com
  fila limitada/`drain` ou descarte do snapshot mais novo.

### SEN-14 — `stopStream` durante um start em voo deixa cliente MQTT órfão executando automação [P2][provável]

- Evidência: `startStream` tem awaits antes de atribuir o cliente
  (`EcoFlowMqttStreamService.ts:241-245,263-265,281`) e só no fim faz
  `disposeUserClient` + atribuição (`:304-306`). `stopStream` remove o estado
  do mapa e descarta o cliente atual (`:315-324`), mas não cancela starts em
  voo; o handler de mensagem usa o `streamConfig` capturado (com
  `databaseClient`) para avaliar automação e persistir (`:601-612`). O POST
  de settings para o stream a cada salvamento (`settings.ts:962`).
- Cenário: (1) SSE auto-inicia o stream (chamada flutuante em
  `telemetry/stream.ts:79-82`) e o start está buscando o certificado;
  (2) usuário salva as configurações e `stopStream` roda; (3) o start conclui,
  conecta e assina o tópico antigo num objeto de estado já fora do mapa —
  mensagens continuam avaliando automação e gravando logs com a configuração
  capturada, invisíveis a `getLatestTelemetry`/`isStreamConnected`.
- Impacto: cliente MQTT fantasma por usuário, automação com credencial/
  configuração velha após troca de credenciais.
- Correção: token de geração por usuário incrementado em `stopStream`; ao
  concluir o start, descartar o cliente se a geração mudou. Serializar
  start/stop por usuário com fila de operações.

### SEN-15 — Falha de subscribe no MQTT é só logada: stream "conectado" para sempre, sem dados e sem retry [P2][confirmado]

- Evidência: no `connect`, o erro de `subscribe` vai para
  `handleSubscriptionResult`, que apenas loga
  (`EcoFlowMqttStreamService.ts:551-557` e `:576-583`). `isStreamConnected`
  responde pelo socket (`:364-371`), não pela assinatura. Não há handlers de
  `offline`/`end` nem reagendamento; reconexão fixa de 5s só ocorre em queda
  de socket (`:294-302`).
- Cenário: broker aceita a conexão mas recusa o subscribe (permissão de
  tópico, throttling); o serviço reporta conectado, o watchdog
  (`/api/mqtt-stream`) não reinicia nada porque já "está conectado"
  (`mqtt-stream.ts:53-63`), e a automação ao vivo morre silenciosamente até
  cair o socket.
- Impacto: perda total da telemetria/automação em tempo real sem sinalização.
- Correção: em erro de subscribe, encerrar o cliente (`end(true)`) para forçar
  reconexão com backoff, ou reagendar subscribe com tentativas; expor estado
  de assinatura separado de "conectado".

### SEN-16 — Snapshot MQTT mescla pacotes parciais/fora de ordem e a automação age sobre campo stale [P2][provável]

- Evidência: `updateUserSnapshot` mistura cada campo novo com o anterior
  (`EcoFlowMqttStreamService.ts:768-829`, atribuição em `:814-829`), sem
  carimbo de frescor por campo. `evaluateAutomationThrottled` usa
  `userState.latestTelemetry` diretamente, sem checar idade
  (`:618-652`), disparado a cada mensagem (`:603-611`). `clean:true` e QoS
  default (0) em `:294-302` admitem perda/duplicação absoluta de pacotes.
- Cenário: após queda/reconexão, chega primeiro um pacote só de MPPT; o
  snapshot mantém SOC e estado AC de antes da queda. A avaliação usa o SOC
  velho para decidir comutação, e pacotes duplicados reavaliam o mesmo estado.
- Impacto: comutação/alerta com base em telemetria que não corresponde ao
  instante, e persistência de campo "para sempre" (`getLatestTelemetry` aceita
  até 5 min por padrão, `:346-362`, mas a avaliação interna não tem teto).
- Correção: carimbar frescor por grupo de campos (bms/mppt/inv) e só avaliar
  com SOC/AC frescos; deduplicar por conteúdo+timestamp quando o payload
  expuser sequência.

### SEN-17 — Rollback do claim ATS não é exato: decrementa o ciclo errado e reabre o debounce [P2][provável]

- Evidência: o próprio código admite a imprecisão
  (`ConfigurationRepository.ts:331`); o rollback decrementa se `>0` e regrava
  `atsLastSwitchedAt` incondicionalmente (`:336-342`). O caminho diurno
  restaura `null` (`OrchestratorSyncUseCase.ts:1434`); o noturno restaura o
  `executedAt` do último log de transição (`:1130-1133`), não o valor anterior
  ao claim.
- Cenário: (1) sync A reivindica (ciclo+1, agora) e a chamada EcoFlow falha
  devagar; (2) sync B (outra instância/processo após o dedup) reivindica uma
  comutação legítima; (3) A faz rollback: decrementa o ciclo de B e apaga ou
  retrocede `atsLastSwitchedAt`, liberando nova comutação imediata.
- Impacto: contagem de ciclos errada nos dois sentidos e janela de debounce
  furada logo após uma comutação real.
- Correção: rollback condicional ao valor exato reivindicado (comparar
  `atsLastSwitchedAt = claimedAt` no `updateMany`); guardar o `claimedAt` no
  retorno de `tryClaimAtsSwitch`.

### SEN-18 — Falha ao registrar a sessão emite token sem `jti`, irrevogável por dispositivo [P2][confirmado]

- Evidência: `registerSession` é best-effort e devolve `false` em falha
  (`src/infrastructure/auth/sessionRegistry.ts:57-88`); login, login-2FA e
  registro emitem o token sem `jti` nesse caso (`src/pages/api/auth/login.ts:179-193`;
  `login-2fa.ts:220-236`; `register.ts:161-179`). Tokens sem `jti` são sempre
  válidos no registro (`src/infrastructure/auth/sessionHelper.ts:231-233`).
  "Revogar outras sessões" só varre linhas `revokedAt:null`
  (`sessionRegistry.ts:186-194`) e não incrementa `tokenVersion`
  (`src/pages/api/auth/sessions/index.ts:61-65`).
- Cenário: banco instável no login → sessão sem `jti` criada; depois, o dono
  revoga todas as outras sessões e a token copiado continua válido até expirar
  (30 dias), invisível na lista de sessões.
- Impacto: revogação por dispositivo falha silenciosamente em degradação do
  banco — justamente quando a revogação mais importa.
- Correção: fail-closed no registro da sessão (não emitir token) ou marcar a
  sessão legada e incluí-la no próximo `tokenVersion` bump; nunca emitir
  token sem `jti` em produção.

### SEN-19 — Logout engole falha de revogação e, quando funciona, derruba todas as sessões [P2][confirmado]

- Evidência: `src/pages/api/auth/logout.ts:44-55` envolve a extração e o
  `update { tokenVersion: { increment: 1 } }` num `try/catch` com comentário e
  responde 200 (`:57-58`) mesmo se o incremento falhar. A sessão (`jti`) não é
  revogada no `Session`; quem invalida é só o `tokenVersion` global
  (`sessionHelper.ts:188-191`).
- Cenário: (a) falha de banco no logout → cookie limpo, resposta de sucesso,
  mas o token copiado segue válido em qualquer lugar; (b) sucesso → todas as
  sessões em todos os dispositivos morrem, não só a atual (surpresa para quem
  usa celular+desktop) — comportamento oposto ao do endpoint de sessões, que
  preserva a atual.
- Impacto: falsa sensação de encerramento sob falha e logout global inesperado.
- Correção: revogar a linha `Session` do `jti` atual; propagar erro do
  incremento como 500 (mantendo limpeza do cookie) em vez de sucesso fingido.

### SEN-20 — Replay de TOTP na ativação do 2FA: verificação e gravação não são atômicas entre si [P2][provável]

- Evidência: o login 2FA consome o contador atomicamente
  (`src/pages/api/auth/login-2fa.ts:190-207`), mas a ativação lê o usuário
  (`src/pages/api/auth/2fa.ts:135`), verifica com o contador do snapshot
  (`:246-257`) e grava com `update` incondicional (`:259-268`). O token de
  desafio não tem nonce/`jti` reutilizável por 5 min
  (`AuthenticationTokenService.ts:75-92`, emitido em `login.ts:157-162`).
  O `SETUP` também sobrescreve o segredo pendente sem condição (`2fa.ts:159-164`).
- Cenário: duas requisições `VERIFY_AND_ENABLE` paralelas com o mesmo código
  (sessão+senha, ex.: retry agressivo do cliente) passam na verificação sobre
  o mesmo snapshot e ativam; dois `SETUP` paralelos se sobrescrevem e o QR
  anterior vira inválido no meio do fluxo.
- Impacto: janela de replay durante o enrollment e confusão de segredo
  pendente; no login o desenho está correto e serve de referência.
- Correção: aplicar o mesmo `updateMany` condicional
  (`lastTotpCounter < matched` e `twoFactorEnabled=false`) na ativação;
  tornar o challenge single-use com `jti` consumido no primeiro uso.

### SEN-21 — Migração lazy de segredos pode ressuscitar credencial já rotacionada [P2][provável]

- Evidência: `decryptAndMigrateConfigurationSecrets` grava o ciphertext
  migrado com `update` incondicional por id
  (`src/infrastructure/security/secretMigrationHelper.ts:109-115`), idem para
  TOTP (`:137-148`). É chamado em caminhos de leitura (settings GET
  `settings.ts:214`, batch do repositório em
  `ConfigurationRepository.ts:413-416`) e antes do `upsert` principal de
  settings (`settings.ts:462-465`).
- Cenário: registro legado em plaintext; leitura A resolve o plaintext e
  agenda a migração; requisição B rotaciona o secret (grava o novo); A
  persiste a migração do valor antigo por cima, ressuscitando a credencial
  revogada.
- Impacto: rotação de credencial/TOTP silenciosamente revertida em registros
  ainda não migrados.
- Correção: migração condicional ao valor lido (`WHERE secret = valorAntigo`
  via `updateMany`) ou dentro da mesma transação da escrita principal;
  tratar `count=0` como conflito resolvido (relê o valor atual).

### SEN-22 — Subscribe de push anônimo e sem CSRF permite sequestrar endpoint alheio [P2][provável]

- Evidência: `src/pages/api/push/subscribe.ts:41-51` aceita inscrição sem
  sessão e sem `enforceCsrfProtection`; `saveSubscription` faz `upsert` pela
  chave `endpoint` reatribuindo `userId` (`WebPushService.ts:100-113`, mapa em
  memória em `:93-96`); a remoção é só por endpoint, sem escopo de dono
  (`:120-133`).
- Cenário: quem conhecer/observar um `endpoint` de push (ex.: vazado em log,
  ou navegador compartilhado) inscreve o mesmo endpoint anonimamente e o
  `userId` vira `null`/outro — os alertas do dono deixam de chegar ou passam
  a ir ao destino errado. Um POST cross-site com o cookie da vítima inscreve
  endpoint do atacante na conta dela.
- Impacto: perda de canal de alerta e possível entrega de alertas a terceiro.
- Correção: exigir sessão+CSRF no subscribe; no `upsert`, recusar reatribuição
  quando o endpoint já pertence a outro usuário (ou exigir prova do endpoint).

### SEN-23 — Cooldown de alerta crítico é consumido mesmo quando o disparo falha [P2][confirmado]

- Evidência: timestamp gravado antes do disparo em
  `src/infrastructure/services/CriticalAlertService.ts:100`, disparo em
  `:111`, e o `catch` em `:113-116` devolve não-enviado sem liberar o
  cooldown. `wasSent:true` também é devolvido mesmo se todos os canais
  falharem (`:112`), porque o dispatcher sinaliza por canal, não por exceção.
  A trava é `Map` em memória da instância (`:36`).
- Cenário: Telegram/WhatsApp fora do ar no instante do alerta de
  sobrecarga/inversor; a tentativa falha, mas o cooldown de 10 min (default)
  suprime a nova tentativa — justamente o alerta crítico some da janela.
  Em multi-instância, cada réplica tem seu cooldown e o alerta sai duplicado.
- Impacto: alerta crítico perdido por até `alertCooldownMinutes` após falha
  transitória.
- Correção: gravar o timestamp somente após sucesso de ≥1 canal (ou liberar
  no `catch`/resultado vazio); persistir o cooldown no banco por usuário+tipo.

### SEN-24 — Caches de statistics/payback: stampede sem single-flight e sem invalidação por settings [P2][provável]

- Evidência: caches `Map` por `userId` em `src/pages/api/statistics.ts:122`
  (leitura `:717-759`, gravação `:1174-1177`) e
  `src/pages/api/finance/payback.ts:23` (`:140-150`, `:232-237`). As funções
  `clearStatisticsCache`/`clearPaybackCache` não têm chamadores em produção
  (só a definição, `statistics.ts:125-127`, `payback.ts:26-28`); o POST de
  settings, que altera tarifas/CAPEX usados nos cálculos, não invalida
  nenhum dos dois (o de payback só é apagado no POST do próprio payback,
  `payback.ts:123`). Os misses são pesados: até 10.000 logs do dia
  (`statistics.ts:787`) e 5.000 desde a instalação (`payback.ts:168-189`) com
  avaliação tarifária por log.
- Cenário: ao expirar o TTL de 10 min, N abas/pollers do mesmo usuário
  disparam N recomputações completas em paralelo (sem dedup de promise), e
  após salvar tarifas no settings a tela continua mostrando valores velhos
  por até 10 min (5 min no payback via settings).
- Impacto: rajada de CPU/DB periódica e dados financeiros inconsistentes logo
  após a configuração.
- Correção: single-flight por `userId` (promise no mapa) e invalidação dos
  dois caches ao fim do POST de settings (e após rotate de credencial, se
  afetar o cálculo).

### SEN-25 — "Revogar outras sessões" perde para um login concorrente [P2][provável]

- Evidência: `revokeOtherSessions` é um `updateMany` pontual
  (`src/infrastructure/auth/sessionRegistry.ts:186-194`), chamado pelo
  endpoint `DELETE /api/auth/sessions` sem bump de `tokenVersion`
  (`src/pages/api/auth/sessions/index.ts:61-65`). Logins registram sessão
  nova sem verificar revogações recentes (`src/pages/api/auth/login.ts:177-185`).
- Cenário: vítima revoga todas as outras sessões; atacante com a senha
  (roubada) conclui um login no meio do sweep — a linha criada depois do
  `updateMany` não é varrida e sobrevive como "sessão ativa" legítima.
- Impacto: a ação de emergência do usuário não garante o expurgo que promete.
- Correção: `tokenVersion` bump + reemissão só da sessão atual (padrão já usado
  em change-password/profile), ou marca de época de revogação verificada no
  registro/validação de sessão.

### SEN-26 — Premissa de instância única em todas as travas, caches e no stream MQTT [P2][provável]

- Evidência: singletons/estados de módulo em
  `OrchestratorSyncUseCase.ts:84-88,893-896`, `LiveTelemetryService.ts:11`,
  `EcoFlowMqttStreamService.ts:81-84`, `rateLimiter.ts:15-16,204`,
  `NotificationDispatcher.ts:60`, `CriticalAlertService.ts:36`,
  caches de `statistics.ts:122`/`payback.ts:23`/`OpenMeteoSolarForecastService.ts:470-476`
  e o tracker global `EcoFlowStatusTracker.ts:15,46`. Hoje o compose sobe uma
  instância (`docker-compose.yml:45-49`), mas o *daemon* local mantém um
  segundo cliente MQTT próprio (`scripts/local-sync-daemon.js:296-307`) além
  do singleton do servidor.
- Cenário: segunda réplica/serverless: cada processo abre seu MQTT por
  usuário (broker recebe N assinaturas), cada um avalia automação, e só os
  caminhos com claim no banco (SEN critérios positivos) não duplicam a
  comutação — o resto (SEN-02/07/11/23) duplica comandos, alertas e libera
  orçamentos de rate limit em dobro.
- Impacto: comportamento correto por acidente apenas enquanto houver uma
  instância; qualquer scale-out vira fonte de duplicidade física.
- Correção: documentar e cobrar a premissa de instância única no deploy, ou
  migrar os estados críticos para o Postgres (claims já existentes) e os
  demais para store compartilhado; no mínimo, um único "dono" do stream por
  usuário via lease no banco.

## Achados P3

### SEN-27 — Hot path de autenticação: 2+ queries e touch descondicional por request [P3][confirmado]

- Evidência: cada extração busca o usuário (`sessionHelper.ts:175-182`) e a
  sessão (`:194-200`), e faz `update` de `lastSeenAt` sem condição de
  throttling no banco (`:280-283`); a decisão de tocar vem de leitura anterior
  (`:254-257`), logo requests paralelos do mesmo usuário todos atualizam.
  `auth/me.ts:63-70` refaz a query do usuário já buscada na extração; o
  refresh deslizante estende `expiresAt` sem guarda de revogação
  (`me.ts:93` → `sessionRegistry.ts:137`, `update` por `jti`).
- Impacto: amplificação de escrita/leitura em polling intenso e trabalho
  redundante por request.
- Correção: `updateMany` com `lastSeenAt < cutoff` para o touch; reaproveitar
  o usuário já carregado na sessão; condicionar a extensão a `revokedAt:null`.

### SEN-28 — Validação de sessão não amarra `jti` ao `userId` do token [P3][hipótese]

- Evidência: o registro é buscado só pelo `jti`
  (`src/infrastructure/auth/sessionHelper.ts:242-245`); a identidade vem do
  token (`:175-191`), sem comparar `session.userId`.
- Cenário: exigiria colisão/vazamento de `jti` entre usuários (UUID aleatório,
  improvável) — hoje é defesa em profundidade perdida, não exploração prática.
- Impacto: baixo; uma segunda barreira entre token e registro.
- Correção: incluir `userId` na consulta do registro e rejeitar divergência.

### SEN-29 — Revogação individual de sessão é find-then-update não atômico [P3][provável]

- Evidência: `src/infrastructure/auth/sessionRegistry.ts:157-171` lê a linha e
  depois atualiza só por `id`. Efeito prático pequeno: escritas concorrentes
  são idempotentes (ambas setam `revokedAt`), e a recusa de revogar a sessão
  atual depende da leitura.
- Impacto: baixo; janela teórica para revogar a sessão errada se o `jti` atual
  rotacionar entre leitura e escrita (o `jti` atual é estável por linha).
- Correção: `updateMany` com `{ id, userId, revokedAt: null }` e `count` como
  veredito, eliminando a leitura prévia.

### SEN-30 — Drenagem de `isConnecting` do MQTT e reconexão fixa sem backoff [P3][provável]

- Evidência: a guarda é verificada em `EcoFlowMqttStreamService.ts:267-271`
  depois de awaits (incl. `refreshSolarWindow` em `:263-265`); dois starts
  concorrentes podem passar antes de qualquer um marcar `isConnecting`, e o
  segundo descarta o cliente do primeiro em `:304`. A flag só volta a
  `false` em `connect`/`close` (`:552,571-573`): handshake travado prende a
  flag. Reconexão fixa a cada 5s por cliente, sem teto/backoff (`:294-302`).
- Impacto: starts duplicados desperdiçando certificações e, em queda longa do
  broker, martelada periódica de N clientes.
- Correção: marcar `isConnecting` antes de qualquer `await` (ou guardar a
  promise do start); usar backoff com jitter do mqtt.js em vez de período fixo.

### SEN-31 — Persistência de telemetria MQTT assume sucesso antes do `create` e grava log+BMS sem transação [P3][confirmado]

- Evidência: `lastPersistTimeMs`/`lastPersistedAcState` são marcados antes do
  `syncExecutionLog.create` (`EcoFlowMqttStreamService.ts:877-907`, erro só
  logado); o `userConfiguration.update` de BMS dispara em paralelo sem
  transação (`:920-929`).
- Cenário: falha transitória do `create` consome a janela de 5 min (lacuna no
  histórico); falha só do update de BMS deixa log e configuração divergentes.
- Impacto: buracos de telemetria e divergência leve log×estado atual.
- Correção: marcar o throttle após o sucesso (ou reverter no `catch`) e gravar
  log+BMS numa transação por amostra.

### SEN-32 — Throttle de log marca estado antes de gravar e storm mode loga a cada ciclo [P3][confirmado]

- Evidência: estado gravado no mapa antes do `await` de gravação
  (`OrchestratorSyncUseCase.ts:953-957`; se o `create` falhar, o estado já
  avançou). Com storm mode ativo, `actionName` é sempre
  `STORM_MODE_RESERVE` (`:583`) mesmo sem comutação, e essa ação está na lista
  de "ATS" que força gravação (`:915-919`).
- Cenário: syncs repetidos em storm mode geram uma linha por ciclo; após
  restart, o estado é ressemeado do último log (`:922-932`) sem distinguir
  comutação real de manutenção.
- Impacto: crescimento de `SyncExecutionLog` e ruído nos relatórios de
  transição (o fallback de estado usa esse log, `ConfigurationRepository.ts:307-324`).
- Correção: só tratar como transição quando houve comando real; avançar o
  estado do throttle após gravação bem-sucedida.

### SEN-33 — `maxRecordedBatteryTemp` é ler-modificar-gravar sem proteção [P3][confirmado]

- Evidência: `src/infrastructure/repositories/ConfigurationRepository.ts:208-216`
  lê o máximo, calcula `Math.max` e grava em `:231-234`; escritores
  concorrentes incluem o stream MQTT (`EcoFlowMqttStreamService.ts:920-929`
  escreve `lastBatteryTempCelsius` sem o máximo) e o sync
  (`OrchestratorSyncUseCase.ts:976-986`).
- Cenário: duas atualizações com temperaturas altas quase simultâneas; a de
  maior valor grava primeiro e a menor sobrescreve o máximo com um valor
  intermediário calculado sobre a leitura antiga.
- Impacto: pico térmico histórico subestimado (métrica de BMS em health/relatórios).
- Correção: atualizar o máximo com expressão atômica no banco
  (`GREATEST(maxRecordedBatteryTemp, $temp)` via query crua/`updateMany`
  com SQL) ou aceitar `null`/leitura atual sem pré-leitura.

### SEN-34 — Open-Meteo: falha vira "sem tempestade" silencioso; caches sem single-flight nem despejo [P3][provável]

- Evidência: fallback climático devolve `NORMAL`/céu limpo em qualquer erro
  (`OpenMeteoSolarForecastService.ts:926-956`) e o de radiação, valores fixos
  (`:724-760`) — o serviço nunca lança, então o `catch` do auto-storm
  (`OrchestratorSyncUseCase.ts:555-560`) nunca dispara. Caches por coordenada
  arredondada (`:575,789`) sem mapa de promises em voo e sem eviction;
  resultado cacheado é devolvido por spread raso compartilhando arrays
  (`:589-602,794-797`).
- Cenário: API de clima fora do ar ⇒ defesa auto-storm desliga sem sinalizar
  (fail-open); na expiração do TTL, rajada de usuários da mesma cidade
  dispara N fetches iguais.
- Impacto: degradação silenciosa de função de proteção e thundering herd
  periódico ao provedor.
- Correção: propagar indisponibilidade como estado distinto
  (`assessment: unavailable`) para a automação decidir; single-flight por
  chave e despejo de entradas expiradas.

### SEN-35 — Cliente EcoFlow: parse de JSON fora do `try` quebra o contrato de erro [P3][confirmado]

- Evidência: `await httpResponse.json()` fora dos blocos que convertem erro em
  resultado em `EcoFlowHttpClient.ts:171` (certificação), `:473` (telemetria) e
  `:715` (PUT de comando). Um corpo não-JSON (proxy/CDN) lança `SyntaxError`
  cru para chamadores que esperam `{isSuccessful:false}` ou a string de falha.
  A cadeia de comutação tenta até 4 comandos sequenciais com timeout de 8s
  cada (`:317-355`), alongando o ciclo em erro de rede.
- Impacto: caminhos que ignoram o retorno (SEN-02) também não tratam a exceção
  uniformemente; latência de pior caso de uma comutação ≈32s.
- Correção: envolver o parse nos mesmos `try/catch` com erro tipado; encurtar/
  paralelizar com cautela a cadeia de fallbacks (são comandos idempotentes de
  mesmo efeito, mas cada um custa um round-trip).

### SEN-36 — Consultas sem teto de linhas e `Math.min/max(...spread)` sobre arrays grandes [P3][confirmado]

- Evidência: agregados sem `take` e sem limite de span
  (`src/pages/api/statistics/aggregates.ts:114-123` +
  `src/infrastructure/security/apiSchemas.ts:558-571` só valida formato das
  datas); `loadTelemetryLogsForWindow` lê o bruto da janela sem `take`
  (`src/infrastructure/services/TelemetryRetentionService.ts:459-476`), usado
  por statistics do mês (`statistics.ts:1087-1091`), history/export de ano.
  Spreads: `SolarReadingCollection.ts:77-78`, `AnalyticalReportService.ts:426-427`.
- Cenário: usuário pede granularidade hora desde 2020 ⇒ centenas de milhares
  de buckets em memória/CSV; janela de ano com logs a cada poucos segundos
  aproxima o limite de argumentos do spread (≈65–125k) e pode lançar
  `RangeError` em vez de responder.
- Impacto: OOM/latência e erro 500 sob janela legítima grande.
- Correção: teto de span/linhas por endpoint (com erro 400 claro), paginação
  nas leituras longas e redução iterativa em vez de spread.

### SEN-37 — Construção de `Intl.DateTimeFormat` dentro de loops quentes e por mensagem [P3][confirmado]

- Evidência: formatadores criados por chamada em
  `src/domain/services/TariffScheduleService.ts:81`,
  `AggregationEngine.ts:108`, `AnalyticalReportService.ts:762` e
  `OpenMeteoSolarForecastService.ts:212,289,342,357`. Chamadores por item:
  avaliação tarifária por log (`AnalyticalReportService.ts:351`,
  `statistics.ts:223-224`), partes de Brasília por log
  (`payback.ts:206,215`), janela diurna por mensagem MQTT
  (`EcoFlowMqttStreamService.ts:398-408` → `isWithinDaylightWindow`).
- Impacto: CPU síncrona repetida no event loop em requests de relatório e no
  caminho de mensagens; com milhares de logs, vira o gargalo dominante.
- Correção: instanciar formatadores uma vez por módulo (são thread-safe para
  `formatToParts`) ou calcular offsets aritmeticamente com cache por fuso.

### SEN-38 — Dedup de notificações sem `userId` nos canais Telegram/WhatsApp e sucesso fingido [P3][confirmado]

- Evidência: chaves `telegram:<chatId>:…` e `whatsapp:<phone>:…`
  (`src/infrastructure/notifications/NotificationDispatcher.ts:111,135`;
  webpush usa `userId` em `:164`); quando suprimida por dedup, o canal é
  reportado como sucesso (`:124-126,148-150,174-176`). Os canais são
  aguardados em sequência (Telegram→WhatsApp→push, `:110-177`), o que em
  POSTs síncronos soma até ~24s de timeouts (8s cada, `:34`).
- Cenário: duas instalações com o mesmo chat/telefone (família) suprimem o
  alerta uma da outra por 30s; e o chamador vê "enviado" para mensagem que
  foi suprimida.
- Impacto: alerta perdido entre contas vizinhas e telemetria de entrega falsa.
- Correção: incluir `userId` nas três chaves; reportar `deduplicated`
  separadamente de sucesso; disparar canais em paralelo com `allSettled`.

### SEN-39 — WebPush: fallback em memória divergente e VAPID efêmero por processo [P3][provável]

- Evidência: sem env, as chaves VAPID são geradas e guardadas no `globalThis`
  (`src/infrastructure/notifications/WebPushService.ts:63-69`); falha de banco
  ao salvar é engolida mantendo só a memória (`:98-117`); a leitura funde
  memória+DB com o DB vencendo por endpoint (`:160-168`), mesmo se a memória
  for mais nova.
- Cenário: deploy sem `VAPID_*` ⇒ cada restart invalida todas as inscrições
  (403 no envio); falha transitória do DB ⇒ inscrição só existe naquela
  instância e some no restart, sem erro ao usuário.
- Impacto: perda silenciosa de canal push e comportamento distinto por réplica.
- Correção: exigir `VAPID_*` em produção (fail-fast como `ENCRYPTION_KEY`);
  propagar/logar erro de persistência e preferir o registro mais recente.

### SEN-40 — Refresh de extras do SSE pode sobrescrever valor novo com o antigo e engole erro [P3][provável]

- Evidência: `src/pages/api/telemetry/stream.ts:102-110` marca
  `extrasRefreshedAt` antes da promise resolver e atribui o resultado no
  `then` sem ordem garantida; o `catch` é `() => undefined` (`:109`). Cada
  conexão dispara sua própria consulta de extras a cada 60s
  (`src/lib/kioskTelemetry.ts:132-148`, sem `take` no histórico do dia).
- Cenário: dois refreshes em voo terminam fora de ordem e o mais antigo vence
  até o próximo ciclo; erro persistente congela os extras sem sinal.
- Impacto: valores de kiosk stale por até um ciclo e carga de DB multiplicada
  por número de conexões.
- Correção: guardar sequência do refresh e aplicar só o resultado mais novo;
  compartilhar um refresh por usuário fora da conexão.

### SEN-41 — Tracker global de handshake EcoFlow vaza estado entre usuários (e para não autenticados) [P3][confirmado]

- Evidência: estado único em `src/infrastructure/services/EcoFlowStatusTracker.ts:15,46`,
  escrito por qualquer chamada de telemetria de qualquer usuário
  (`src/infrastructure/http/EcoFlowHttpClient.ts:458,463-466,475-478,486-489`),
  lido por qualquer usuário autenticado em settings (`settings.ts:323`) e sem
  autenticação em `src/pages/api/health.ts:8-13`. A mensagem de erro guarda
  até 300 chars do detalhe (`EcoFlowStatusTracker.ts:27-34`).
- Cenário: usuário A sofre falha de rede e B lê no settings/health o erro,
  a latência e a quota da conta de A; escritas concorrentes fazem o status
  "piscar" entre contas.
- Impacto: vazamento de baixa sensibilidade entre tenants e diagnóstico errado.
- Correção: chavear o tracker por usuário (ou serial da conta) e exigir
  autenticação no health; não ecoar detalhe bruto do provedor.

### SEN-42 — Batch de sincronização é sequencial e N+1, com migração de segredo dentro do mapa [P3][confirmado]

- Evidência: `findAllActiveConfigurations` mapeia um por um com `await` em loop
  (`src/infrastructure/repositories/ConfigurationRepository.ts:163-167`), cada
  mapeamento faz um `findFirst` extra do último log (`:437-441`) e pode gravar
  migração de segredo (`:413-416` → `secretMigrationHelper.ts:111-114`).
  `executeSyncAll` executa os usuários em sequência
  (`OrchestratorSyncUseCase.ts:129-133`).
- Cenário: com dezenas de instalações, o ciclo de cron leva minutos (soma de
  HTTPs de 8s), aumentando a chance de sobreposição (SEN-08) e segurando a
  resposta do endpoint até o fim do lote.
- Impacto: latência de cron O(N) e janela maior para todas as corridas acima.
- Correção: buscar o último log em lote (`DISTINCT ON`/window) para todas as
  configurações; paralelizar com limite de concorrência por usuário (o dedup
  em processo já protege cada usuário) com teto configurável.

### SEN-43 — Auth: check-then-act em troca de senha/e-mail/registro degrada para 500 e aceita snapshot velho [P3][confirmado]

- Evidência: troca de senha lê (`src/pages/api/auth/change-password.ts:119-132`),
  espera scrypt e grava incondicional (`:159-165`) — dois POSTs paralelos com
  senhas atuais distintas (antes/depois de uma troca) podem ambos passar e o
  último vence. Perfil confere e-mail livre em `profile.ts:226-236` e grava em
  `:244-252`; registro confere em `register.ts:121-131` e cria em transação
  (`:139-158`) sem tratar `P2002` — a constraint única protege a integridade, mas
  a corrida vira 500 genérico em vez de 409. Rotações de token nos três fluxos
  reusam o mesmo `jti` sem revogar as demais linhas `Session`
  (`change-password.ts:169-176`, `profile.ts:257-264`, `2fa.ts:272-279`), que
  seguem listadas como ativas embora mortas por `tokenVersion`.
- Impacto: UX/session-list incoerente e janelas curtas de sobrescrita mútua
  dentro da própria conta autenticada.
- Correção: capturar `P2002` → 409; condicionar a troca de senha ao hash lido
  (`WHERE passwordHash = hashAntigo`); revogar as demais sessões nas rotações.

### SEN-44 — GETs com efeitos físicos e auto-seed com corrida de duplicação [P3][confirmado]

- Evidência: `GET /api/sync` cron-autorizado executa o lote físico
  (`src/pages/api/sync.ts:28,141-146`); dashboard e statistics disparam sync
  em background num GET (`src/pages/api/dashboard-status.ts:124-132`,
  `statistics.ts:763-769`); `GET /api/mqtt-stream` inicia streams
  (`mqtt-stream.ts:57-63`); `GET /api/appliances` cria configuração e semeia
  padrões (`src/pages/api/appliances.ts:98-127`) — dois GETs simultâneos numa
  conta nova veem lista vazia e ambos executam `createMany` (sem unicidade em
  `prisma/schema.prisma:182-195`), duplicando os 6 aparelhos padrão; a criação
  de configuração em corrida quebra com `P2002` → 500 (`appliances.ts:103-108`).
- Impacto: retries de GET (proxy, browser, healthcheck) viram comandos de
  dispositivo; primeira abertura concorrente duplica o seed de simulação.
- Correção: mover efeitos para POST; seed com transação/`createMany` +
  constraint única `(userConfigurationId, name)` e tratamento de conflito;
  criação de configuração via `upsert`.

## Observações de schema relacionadas (sem achado próprio)

- `UserConfiguration` não tem coluna de versão; `updatedAt`
  (`prisma/schema.prisma:174`) é atualizado pelo Prisma mas nunca usado como
  guarda — base para SEN-01 e para os lost-updates menores de
  `automations.ts:136-151` e `payback.ts:105-122`.
- `Session` não tem índice por `expiresAt` (só `[userId, revokedAt]` em
  `prisma/schema.prisma:44`); limpeza de sessões expiradas não foi encontrada
  no escopo — linhas acumulam por login (ver também SEN-06).
- `UserPasskey.counter` (`prisma/schema.prisma:54`) nunca é lido/incrementado
  no escopo: registro e assertion WebAuthn estão desabilitados
  (`src/pages/api/auth/passkey.ts:155-161`); só listagem/remoção existem. Sem
  endpoint de assertion, não há clone-detection a auditar nesta fase.
- `WebPushSubscription.endpoint @unique` (`prisma/schema.prisma:275`) é a única
  proteção contra duplicidade de push; o `userId` é sobrescrito a cada
  `upsert` (SEN-22).

## Limites desta auditoria

- Serviços de domínio puros foram lidos nos caminhos quentes; helpers de
  formatação/CSV/HTML (`AnalyticalReportService.ts:505-803`,
  `AggregationEngine.ts:373-924`) foram amostrados, não linha a linha — nenhum
  estado compartilhado foi encontrado neles (ver controles positivos).
- `scripts/local-sync-daemon.js` está fora do escopo `src/` pedido; foi citado
  somente onde a implantação depende dele (SEN-08, SEN-26).
- Nenhum teste de carga ou fuzz foi executado; reproduções são cenários sobre
  o código, com a confiança declarada por achado. Os 37 testes existentes
  executados cobrem o comportamento sequencial e continuam verdes.
- Não foram exercitados caminhos que dependem de broker/dispositivo reais
  (reconnect MQTT, respostas fora de ordem, quota da EcoFlow): os achados
  SEN-15/16/30 estão classificados como prováveis/hipóteses exatamente por isso.


