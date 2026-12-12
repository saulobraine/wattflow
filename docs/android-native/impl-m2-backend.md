# F4A — Pre-requisitos de backend do M2 (SEN-12, SEN-02, SEN-04, SEN-05, SEN-06)

- Branch confirmada: `feat/android-native`. Sem commits, sem producao/EcoFlow real,
  testes so com mocks/fakes. Nada em `android/` foi tocado nesta fatia.
- Coordenacao Etapa-0: testes vermelhos primeiro; nenhuma edicao de producao no destino
  antes de `docs/android-native/etapa0-evidencia-web.md` existir (verificado com
  Test-Path; o arquivo apareceu durante a preparacao em staging e so entao os arquivos
  foram copiados ao projeto).

## 1) SEN-12/R3 — SSE revalida a sessao (stream.ts)

O handler passou a extrair com meta (`extractSessionWithMetaFromRequest`) e, a cada
heartbeat (15s), revalida: expiracao do token emitido (`expiresAt`, epoch ms), extracao
completa (tokenVersion atual + linha da sessao revogada/expirada) e, no transporte
Bearer, a familia mobile (`revokedAt` — o logout-device revoga a familia sem tocar a
linha da sessao). Invalida => `cleanup()` (intervalo + unsubscribe, idempotente) e
`response.end()`. Erro transiente de banco apenas adia para o proximo tick (log warn).
Callback de telemetria nao escreve apos cleanup. Teste novo
(`streamRevocation.test.ts`, 3 casos): familia revogada e bump de tokenVersion derrubam
o stream aberto no proximo heartbeat; sessao viva mantem aberto. Existente
`telemetryStream.test.ts` adaptado ao novo ponto de extracao (mock de meta) e ao
heartbeat assincrono (`advanceTimersByTimeAsync`).

## 2) SEN-02/P0-5 — ciclo ATS so com comando confirmado (OrchestratorSyncUseCase)

Os 5 caminhos nao-histerese agora conferem o retorno de `setAcOutputState` com o
mesmo `isAcCommandFailure` dos caminhos diurno/noturno e, em caso de falha silenciosa
(prefixo `[EcoFlow] Falha`), NAO incrementam ciclo nem disparam alerta de sucesso
(apenas `console.warn` honesto):

1. corte termico (`hasThermalShutdown`) — alerta, `updateThermalState` e `actionResult`
   ganham texto honesto "desligamento AC NÃO confirmado" quando falha;
2. storm-mode do orquestrador;
3. ponta liga (`ENABLE_ECOFLOW_AC`);
4. ponta desliga (`DISABLE_ECOFLOW_AC`);
5. auto-storm.

`storm-mode.ts` (endpoint) recebeu a mesma checagem: so conta ciclo e reporta
`acSwitchedToGrid: true` com comando confirmado. Testes novos em
`sen02AcFailurePaths.test.ts` (1 por caminho + controle de sucesso no storm).

## 3) SEN-04/P0-6 — regra final do 0W (borda de entrada)

REGRA: a velocidade de recarga aceita e inteiro em **[0, 3600]W**. **0W e permitido
explicitamente** e significa "recarga AC suspensa" (corte termico, bloqueio de ponta):
e enviado como 0W ao dispositivo. Negativo ou nao-finito (NaN/Infinity) e REJEITADO
no cliente EcoFlow sem enviar comando (`isSuccess: false`, `appliedWatts: null`).
Acima de 3600W vale clamp explicito no teto. O resultadoexpoe `appliedWatts`
(opcional no tipo para compatibilidade com mocks/spies existentes; o cliente real
sempre o preenche) e os chamadores do orquestrador (termico 0W, throttle termico,
ponta 0W, pre-carga auto-storm, smart charging) persistem `appliedWatts` SOMENTE
quando o comando nao falhou — enviado = persistido. Os bounds de CONFIGURACAO em
`apiSchemas` (min 100/max 1000, max 200-3600, throttle 100-1000) nao mudaram: sao
limites de configuracao do usuario, nao o dominio do comando de suspensao.
Testes novos: `ecoflowChargingSpeed.test.ts` (0W enviado/aplicado, teto 3600,
NaN e negativo rejeitados sem enviar) + caso SEN-04 em `sen02AcFailurePaths.test.ts`
(falha ao zerar nao persiste 0).

## 4) SEN-05/P0-7 — storm-mode com claim atomico + rate limit

`src/pages/api/storm-mode.ts` reescrito no nucleo: a transicao e reivindicada com
`updateMany` condicional (`userId` + `isStormModeActive = !desejado` -> `desejado`);
so o vencedor (`count === 1`) pode comutar fisicamente e contar ciclo. Criacao inicial
da linha usa `create` com recuperacao de `P2002` (rele + claim unico). Rate limit novo:
10/min por usuario (`stormmode:user:<id>`, apos a extracao da identidade). Teste de
corrida em `controlEndpointsM2.test.ts`: dois POSTs concorrentes com `updateMany`
adiado no fake => exatamente 1 chamada fisica e 1 ciclo (antes: 2 e 2).

## 5) SEN-06/P0-8 — contrato Idempotency-Key (test-control e storm-mode)

### Para o cliente M2 (PixelCraft): consumir assim

- Header `Idempotency-Key: <uuid-da-intencao>` em todo POST fisico de
  `POST /api/test-control` e `POST /api/storm-mode`. Chave: 1..128 caracteres apos
  trim; acima disso o servidor responde `400 {error:"invalid_idempotency_key"}`.
  Sem o header, comportamento legado (executa sempre, sem dedupe).
- UMA chave por INTENCAO fisica: retry apos timeout/queda DEVE reusar a mesma chave
  com o mesmo payload; intencao nova (novo toque confirmado) gera chave nova.
  Nunca reusar a mesma chave para comando diferente.
- Respostas:
  - 1a execucao: resposta normal (sem marcador).
  - Replay (mesma chave+payload apos conclusao): MESMO status e corpo gravados,
    header `x-idempotency-replayed: true`, nenhum efeito fisico novo. Janela: 24h.
  - Mesma chave com payload diferente: `409 {success:false, error:"idempotency_key_reused"}`.
  - Mesma chave com execucao em andamento: `409 {success:false, error:"idempotency_in_progress"}`
    (retryable; repetir com a mesma chave apos alguns instantes).
  - Apos 24h a chave expira: reusar a mesma chave executa como nova (trate como intencao nova).
  - 429 de rate-limit/cooldown antes da execucao NAO consome a chave: retry com a mesma
    chave executa normalmente depois. Erro 500 interno tambem libera a chave.
- Escopo servidor: linhas por usuario+acao+chave em `idempotency_keys`
  (acao = endpoint; hash cobre o payload — storm: `isStormModeActive`;
  test-control: `actionTarget` + serial efetivo + regiao efetiva, sem segredos no hash).
  Persistido em Postgres: funciona hoje (instancia unica) e nao bloqueia multi-instance.
  O helper e `src/infrastructure/security/idempotencyStore.ts`.
- Ordem no test-control: rate-limits existentes -> parse -> credenciais -> IDEMPOTENCY
  (replay responde aqui, imune ao cooldown de 10s) -> cooldown fisico -> execucao ->
  grava resultado. No storm: rate limit (10/min) -> parse -> IDEMPOTENCY -> claim -> fisica.
- CSRF continua pelo transporte validado na extracao (WeakMap do A1): Bearer validado
  nao precisa de Origin; cookie continua exigindo CSRF como hoje.

### Migration

`prisma/migrations/20261209040000_add_idempotency_keys/migration.sql` gerada OFFLINE
(`prisma migrate diff --script`, nunca aplicada) com o cabecalho db-push padrao:
o deploy atual cobre a tabela via `prisma db push` no startup
(`docker-entrypoint.sh:20-21`) a partir do schema
(`IdempotencyKey` + relacao em `User`). `npx prisma generate` foi rodado localmente
(so atualiza o client em node_modules).

## Testes (vermelho -> verde, numeros reais)

- Vermelho inicial (4 arquivos novos): 17 failed / 4 passed — cada falha e o mecanismo
  do achado (ciclo contado na falha, 0W->100W, [false,false] no storm, replay sem
  dedupe, stream nao cai).
- Focados apos correcoes: 21/21 passed (`streamRevocation` 3, `ecoflowChargingSpeed` 4,
  `sen02AcFailurePaths` 7, `controlEndpointsM2` 7).
- Suite completa: `npm test` => 70 arquivos, **661 passed**, 0 falhas (640 anteriores +
  21 novos; adaptacoes em `telemetryStream.test.ts` e `SecurityRegressionSuite.test.ts`
  para os novos pontos de integracao).
- `npx tsc --noEmit` => exit 0.

## Arquivos alterados

Producao:
- `src/pages/api/telemetry/stream.ts` (SEN-12)
- `src/application/OrchestratorSyncUseCase.ts` (SEN-02 nos 5 caminhos + SEN-04 persist-applied)
- `src/infrastructure/http/EcoFlowHttpClient.ts` (SEN-04 normalizacao + appliedWatts)
- `src/pages/api/storm-mode.ts` (SEN-05 claim + rate limit + SEN-06 + confirmacao SEN-02)
- `src/pages/api/test-control.ts` (SEN-06)
- `src/infrastructure/security/idempotencyStore.ts` (novo, SEN-06)
- `prisma/schema.prisma` (modelo IdempotencyKey) +
  `prisma/migrations/20261209040000_add_idempotency_keys/migration.sql` (offline)

Testes:
- Novos: `src/pages/api/telemetry/__tests__/streamRevocation.test.ts`,
  `src/infrastructure/http/__tests__/ecoflowChargingSpeed.test.ts`,
  `src/infrastructure/services/__tests__/sen02AcFailurePaths.test.ts`,
  `src/pages/api/__tests__/controlEndpointsM2.test.ts`
- Adaptados: `src/pages/api/__tests__/telemetryStream.test.ts`,
  `src/infrastructure/security/__tests__/SecurityRegressionSuite.test.ts`
- Este log: `docs/android-native/impl-m2-backend.md`

## Desvios e observacoes

- Nenhum desvio de escopo: appliances/sync ficaram fora (missao limita ao M2:
  test-control e storm-mode). Rate limit do storm-mode e novo (P0-7 o pedia junto).
- `appliedWatts` e opcional no tipo do retorno para nao quebrar spies/mocks legados;
  o cliente real sempre o retorna e o orquestrador so persiste apos sucesso.
- R3/SEN-12 exige o caso B4 verde contra backend descartavel real no re-smoke do M1/M2
  (E2EGuardian): aqui a prova e o CT com fake + timers; o smoke com proxy real e o
  proximo gate, nao esta fatia.
