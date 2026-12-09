# Review Sentinel — Backend M2 (SEN-12, SEN-02, SEN-04, SEN-05, SEN-06)

Revisão somente-leitura do diff não commitado contra
`impl-m2-backend.md` e a auditoria SEN-02/04/05/06/12. Nenhum código
alterado. Verificação do revisor: focados M2 **27/27**
(`streamRevocation` 3 + `telemetryStream` 6 + `sen02AcFailurePaths` 7 +
`ecoflowChargingSpeed` 4 + `controlEndpointsM2` 7); suíte completa
**70 arquivos, 661 testes passando** (confirma o log);
`tsc --noEmit` exit 0.

## VEREDITO: APROVADO COM AJUSTES

**Zero bloqueios.** Os cinco mecanismos estão implementados como
especificado: revalidação completa a cada heartbeat com encerramento
limpo, confirmação antes de contar ciclo nos 5 caminhos + endpoint,
domínio [0,3600]W sem clamp residual de 100W, claim atômico de transição
no storm e idempotência persistida com replay/409 corretos. Restam 8
ajustes não-bloqueantes (N1–N8), nenhum com efeito físico incorreto.

## SEN-12 — Revalidação a cada heartbeat: CORRETO

- `src/pages/api/telemetry/stream.ts` (diff): a cada tick de 15s,
  `isSessionStillValid()` confere expiração do token emitido, roda
  **extração completa** (`extractSessionWithMetaFromRequest` — HMAC,
  `tokenVersion` vs DB e linha da sessão revogada/expirada) e, no
  transporte Bearer, a família mobile por `sessionJti`
  (`revokedAt` — cobre o logout-device, que revoga a família sem tocar a
  linha). Inválida ⇒ `cleanup()` (timer+unsubscribe, idempotente) +
  `response.end()`; o callback de telemetria também passou a respeitar
  `isCleanedUp`, e a revalidação em voo re-checa o flag após o `await`
  antes de escrever — sem escrita pós-cleanup e sem vazar listener/timer
  no caminho de revogação.
- Erro transitório de banco ⇒ adia um tick com warn (fail-open por tick,
  nunca derruba o caminho feliz); a escrita do heartbeat só ocorre após
  revalidar, com latência de 2 queries — custo desprezível na cadência de
  15s por conexão (o touch de `lastSeenAt` já é throttled na extração).
- Efeito colateral correto por desenho: access mobile de 20min encerra o
  stream na expiração do token (o cliente reabre com refresh na
  reconexão); família ausente (Bearer de escopo `session`) não invalida;
  delegate pré-migração é apenas ignorado. CTs novos provam família
  revogada e bump de `tokenVersion` derrubando o stream aberto, e sessão
  viva mantendo-o.

## SEN-02 — Sem confirmação, sem ciclo nem alerta de sucesso: CORRETO

- Orquestrador: os 5 caminhos conferem `isAcCommandFailure` sobre o
  retorno de `setAcOutputState` — térmico (`OrchestratorSyncUseCase.ts:
  399-408`), storm do orquestrador (`:594-614`), ponta liga (`:654-659`),
  ponta desliga e auto-storm (`:723-742`, mesmo padrão). Falha ⇒
  `console.warn` honesto, **sem** `incrementAtsCycle` e **sem** alerta de
  sucesso (nos caminhos com alerta, o `dispatchSafeAlert`/`actionName`
  estão dentro do `else` confirmado). O alerta térmico continua (correto
  para emergência) mas com texto explícito de NÃO confirmado no corpo,
  no `updateThermalState` e no `actionResult` (`:434-454`) — e o
  `thermalAcConfirmed` inicial cobre o caso "já desligado" sem contar
  ciclo.
- Endpoint storm: mesma checagem por prefixo `[EcoFlow] Falha`
  (`storm-mode.ts:219-235`) — o cliente só tem essa saída de falha
  (`EcoFlowHttpClient.ts:354`), então o prefixo é exato; ciclo e
  `acSwitchedToGrid: true` só com comando confirmado; exceção de
  telemetria/comando cai no `catch` sem contar nada. Rollback: nenhum
  desses caminhos reivindica claim (exceto o storm-endpoint, SEN-05), e
  os caminhos com claim (diurno/noturno) seguem com o rollback já
  existente e intocado.

## SEN-04 — Domínio [0,3600]W: CORRETO, sem clamp de 100W residual

- `EcoFlowHttpClient.setAcChargingSpeed` (`:372-438`): não-finito ou
  negativo ⇒ rejeita **sem enviar** (`appliedWatts: null`); `0` é enviado
  como `0` (`Math.min(3600, round)` — o piso de 100W **sumiu**; grep por
  `Math.max(100` no cliente e no orquestrador volta vazio — os `min:100`
  restantes são bounds de *configuração* em `apiSchemas`, não do comando);
  acima de 3600 clampa no teto. Todos os retornos preenchem
  `appliedWatts` (enviado no sucesso, `null` na falha).
- Orquestrador persiste `appliedWatts` **somente** com sucesso
  (`isSuccess !== false`) nos cinco pontos (térmico 0W `:419`, throttle
  `:466`, bloqueio de ponta, pré-carga auto-storm e smart charging) — o
  fallback `?? <pedido>` só cobre mocks legados sem o campo. Enviado =
  persistido, inclusive o 0W do corte térmico.

## SEN-05 — Claim atômico no storm + rate limit: CORRETO

- `storm-mode.ts:162-194`: `updateMany` condicional (`userId` +
  `isStormModeActive = !desejado` → `desejado`); exatamente um vencedor
  comuta e conta ciclo; o perdedor lê o estado já desejado e não repete
  efeito. Criação inicial via `create` com recuperação de `P2002`
  (relê + re-tenta o claim uma vez) — sem janela entre a leitura e a
  escrita. Rate limit 10/min por usuário aplicado após a extração da
  identidade e **antes** de qualquer escrita (`:89-97`) — o endpoint não
  tinha nenhum.
- Prova de corrida real: `controlEndpointsM2.test.ts:288` com
  `updateMany` adiado 80ms (atraso **antes** do match+apply síncrono do
  fake, como no UPDATE condicional real) — dois POSTs concorrentes ⇒
  exatamente 1 chamada física e 1 ciclo.

## SEN-06 — Idempotência: CORRETO no contrato e na persistência

- Escopo `(userId, action, key)` único no banco (`@@unique` no schema):
  chave de um usuário nunca colide com a de outro (linhas distintas por
  `userId`); `action` é o endpoint (`test-control`/`storm-mode`) e o
  **hash do payload** separa intenções (storm: `isStormModeActive`;
  test-control: `actionTarget` + serial + região efetivos — nenhum
  segredo no hash; só o SHA-256 é gravado).
- Semântica conferida em `idempotencyStore.ts:73-143` + handlers:
  replay ⇒ mesmo status/corpo gravados + `x-idempotency-replayed: true`
  sem efeito físico; payload diferente ⇒ `409 idempotency_key_reused`;
  em andamento (inclusive o perdedor da corrida de `create`, que relê e
  classifica após o `P2002`) ⇒ `409 idempotency_in_progress`; janela de
  24h por `expiresAt` (expirada é apagada e substituída na reutilização).
- Ordem certa dos efeitos: rate limits/CSRF/parse/credenciais antes do
  `begin`; replay **antes** do cooldown físico (test-control `:210`
  precede `:237`) e immune a ele; 429 de cooldown libera a chave
  (`:242`), erro 500 libera (`:302`/storm `:270`) — retry com a mesma
  chave executa depois. Falha ao gravar o resultado **não** derruba a
  resposta já executada fisicamente (catch local com warn só de código
  nos dois handlers) — direção correta.
- Migration `20261209040000` fiel ao modelo `IdempotencyKey`
  (tipos `VarChar(64/128/16)`, `JSONB`, único + índice de expiração, FK
  cascade, defaults) e coerente com o deploy via `db push` no startup,
  no mesmo padrão das migrations anteriores.
- Sem vazamento: respostas gravadas não contêm segredos nem headers
  (corpo público do endpoint, escopado por usuário, 24h); logs novos
  usam só `code`. Chave >128 ⇒ `400 invalid_idempotency_key` nos dois
  handlers antes de qualquer efeito.

## Ajustes não-bloqueantes

### N1 — Resposta do perdedor da corrida ecoa o pedido, não o estado

- `storm-mode.ts:247-254`: o perdedor (claim `count=0` numa corrida
  ON×OFF) responde `data.isStormModeActive` com o valor **pedido**, não o
  gravado no banco. Correção: ecoar `updated.isStormModeActive` (e a
  mensagem correspondente) quando não houve transição reivindicada.

### N2 — Primeira criação da linha não é transição reivindicada

- `storm-mode.ts:174-193`: o ramo `create` bem-sucedido deixa
  `claimedTransition=false` — ligar o storm sem linha prévia grava `true`
  mas não comuta na hora (a automação reconcilia depois). Correção:
  tratar o `create` com o estado desejado como transição reivindicada
  (contar/comutar como no claim), ou documentar a divergência.

### N3 — `begin` fora do `try` nos dois handlers

- `storm-mode.ts:124-155` e `test-control.ts:198-232`: erro de DB no
  `begin` (ex.: tabela ausente pré-db-push) escapa ao framework como 500
  cru, sem o JSON padrão dos endpoints. Correção: envolver o `begin` no
  mesmo try/catch que libera a chave e responde 500 JSON.

### N4 — Linha expirada relida na corrida pós-`P2002` não re-checa expiração

- `idempotencyStore.ts:107-141`: se o `delete` da expirada falhar
  (engolido no `:108`), o `create` bate `P2002` e a relida classifica a
  linha **expirada** como replay/in_progress inesperado — replay eterno
  daquela chave até alguém apagar a linha. Correção: na relida pós-P2002,
  tratar `expiresAt` vencido como executável (retentar delete+create uma
  vez) antes de classificar.

### N5 — Linhas expiradas sem varredura

- A limpeza é só preguiçosa (mesma chave reutilizada); o índice de
  `expiresAt` existe mas nenhum job apaga. Crescimento limitado ao
  volume de POSTs com chave — registrar a poda no cron de retenção
  existente quando ele for tocado.

### N6 — Chave só com espaços vira "sem chave" em vez de inválida

- `normalizeIdempotencyKey` (`idempotencyStore.ts:62-67`) devolve `null`
  para vazio/espaços ⇒ handler executa sem dedupe silenciosamente,
  fugindo ao contrato "1..128 após trim". Correção: header presente mas
  vazio ⇒ `400 invalid_idempotency_key`; ausente continua legado.

### N7 — KDoc do store descreve o escopo antigo do storm

- `idempotencyStore.ts:8` diz `storm-mode:<true|false>`, mas o handler
  usa ação `storm-mode` e separa pelo hash (`storm-mode.ts:129`) — que é
  o desenho certo para o 409 de payload divergente. Correção: ajustar o
  comentário para não induzir o próximo leitor a "consertar" o escopo.

### N8 — Teardown do stream segue registrado após os awaits (SEN-13, fora de escopo)

- Os listeners de `close` continuam em `stream.ts:209-212`, depois do
  `await buildKioskTelemetryExtras` (`:92`) — a janela de vazamento do
  SEN-13 persiste, agora mitigada: o timer vazado se auto-encerra quando
  a sessão expirar/revogar na revalidação do heartbeat. Registrar como
  resíduo do backlog SEN-13, não desta fatia.

## Conclusão

**APROVADO COM AJUSTES** — SEN-12, SEN-02, SEN-04, SEN-05 e SEN-06
resolvidos com prova (testes determinísticos + suíte completa 661/661
reexecutada). Commit liberado; N1–N8 entram como follow-ups nomeados,
sem nova rodada de revisão.
