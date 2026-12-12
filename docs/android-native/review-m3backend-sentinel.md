# Review Sentinel — Backend M3 (SEN-01 + prova PG real + automações transacional)

Revisão somente-leitura contra `impl-m3-backend.md`, SEN-01 da auditoria
e C07/C08/C09 do plano. Nenhum código alterado. Verificação do revisor:
focados **16/16** (`settingsConflict` 3 + `automationsAtomicity` 6 +
`settingsMasking` 4 + `settingsAdvancedPersistence` 3); suíte completa
**680 passed + 4 skipped** (gate real-PG), 73 arquivos; `tsc` exit 0 —
tudo batendo com o log.

## VEREDITO: APROVADO COM AJUSTES

O settings está correto (escrita condicional atômica de verdade, 409 sem
persistir, server-owned fora do corpo) e a prova em Postgres real foi
executada e é repetível. Mas as **automações** — metade do contrato —
implementam a versão otimista como read-check-write dentro de transação
READ COMMITTED, com a janela de corrida que o SEN-01 existe para fechar:
**M3-B1 bloqueia o commit**. O restante são ajustes (F1–F6).

## Bloqueio (must-fix)

### M3-B1 — [P1] Automations: comparação de versão e escrita não são atômicas (janela de corrida dentro da transação)

- Evidência: `src/pages/api/automations.ts` (ramo transacional) faz
  `findUnique` → compara `updatedAt` em JS (`current.updatedAt.getTime()
  !== expectedDate.getTime()`) → `update` por `id` → segundo `update`
  para o `advanced`, tudo no `$transaction` interativo **sem**
  `isolationLevel` (default do Prisma/Postgres: READ COMMITTED) e sem
  leitura bloqueante (`SELECT … FOR UPDATE`). Dois POSTs versionados
  concorrentes com a mesma versão esperada leem ambos `V0`, ambos passam
  na comparação, e o segundo `UPDATE` (após a linha liberada pelo commit
  do primeiro) sobrescreve o primeiro — **ambos respondem 200** e um
  patch se perde: exatamente o defeito do SEN-01, agora com selo de
  "409" no caminho não-concorrente. O settings faz certo
  (`updateMany` com `WHERE userId+updatedAt`, uma instrução); as
  automações, não.
- Correção: um único `updateMany` condicional
  (`where: { id, updatedAt: expectedDate }`, `data` com thresholds +
  `advanced` já mesclados — a linha existe nesse ramo), `count !== 1` ⇒
  relê e responde o mesmo 409 atual; criação segue separada
  (sem linha + com `expectedUpdatedAt` ⇒ 409; sem linha e sem versão ⇒
  `create`, com `P2002` de corrida caindo no condicional uma vez). Na
  mesma passada, preservar a semântica de ausência da histerese
  (omitir `hysteresisWindowMinutes` quando `undefined`, como já faz o
  ramo legado — hoje o ramo versionado grava `?? 5` absoluto, apagando
  um 12 configurado quando o cliente omite o campo; e o `create` deve
  usar o default do schema, 12, não 5). CT novo: dois POSTs concorrentes
  com a mesma versão ⇒ exatamente um 200 e um 409, campos disjuntos
  preservados após retry — o mesmo desenho do CT de corrida do storm.

## O que está correto

### SEN-01 no settings — atômico de verdade

- `settings.ts` (ramo versionado): **uma** instrução
  `updateMany({ where: { userId, updatedAt: expectedDate } })` — a
  comparação e a escrita são a mesma operação no banco, sem janela
  (o read-check-write clássico não existe aqui). `count !== 1` ⇒
  `409 {success:false, error:"settings_conflict", data:{updatedAt:
  <versão atual>}}` relida na hora, e **nada é persistido** pelo POST
  (a única escrita prévia possível é a migração lazy de segredos,
  documentada no log: vira no máximo um 409 espúrio único e seguro).
- Retry com a versão nova aplica patches disjuntos com segurança: os
  campos ausentes são resolvidos do snapshot **fresco** lido no retry
  (não do corpo), e a escrita condicional garante que, entre a leitura
  e a gravação, ninguém mais mexeu na linha. Prova em Postgres real:
  cookie grava campo A (V0→V1), Bearer com V0 toma 409 com V1 no corpo
  e campo A intacto, Bearer reaplica com V1 ⇒ 200 com os dois campos.
- `atsCurrentCycles` saiu do corpo de verdade: removido de `update` e de
  `create` (o resolver que lia o corpo foi apagado) — o caminho legado
  não o sobrescreve mais, e o default do schema (0) cobre a criação.
  Escala de risco zero para a web: nenhum formulário web edita esse
  campo; cliente legado que o envie apenas o tem ignorado.
- `data.updatedAt` exposto no GET e devolvido no 200 dos dois POSTs;
  `null` quando nunca configurado não vira conflito falso no settings
  (versão presente + sem linha ⇒ 409 com `updatedAt: null`, contrato
  claro).

### Automations — o que está certo apesar do M3-B1

- Atomicidade do `advanced`: thresholds + os 23 campos do `pick()` na
  **mesma** transação — falha na segunda escrita faz rollback da
  primeira no Postgres real (e no fake com snapshot/rollback); nada de
  partial save entre os dois POSTs do fluxo antigo. `advanced` sem
  thresholds válidos já é barrado pelo schema do corpo único (`:85-86`
  do log; confirmado no handler).
- Load tipado: falha de leitura ⇒ `500 {error:"automations_unavailable"}`
  sem defaults (a tela bloqueia Salvar); defaults 90/30 só existem
  quando **não há linha**, marcados por `data.updatedAt: null`.
- A troca da validação de domínio (`PercentageValue`/`AutomationThresholdPair`)
  pela checagem inline `turnOff >= turnOn` é equivalente: a regra do
  agregado é exatamente essa, e os bounds 0–100 + histerese 2–30 seguem
  no zod. Nenhuma regra de correção enfraquecida.
- Remoção de `deviceMaxChargeSoc`/`deviceMinDsgSoc` do GET: conferido —
  nenhum consumidor web lê esses campos **desta** resposta (a tela de
  automações consome só thresholds/flag; os limites do aparelho vêm de
  SSE/dashboard-status). Sem quebra de compatibilidade.

### Prova PG real — executada, repetível, honesta

- Gate correto por desenho: `describe.skipIf(!WF_REAL_PG_URL)`, Postgres
  efêmero em loopback com volume próprio, `db push` só nele e teardown
  documentado no log — nada toca produção nem o `.env` real (a suíte
  padrão mostra os 4 como *skipped*, não como verdes falsos).
- Determinismo: claim 1-simultâneo é atômico por construção no banco
  (uma instrução `updateMany` — o resultado não depende de timing além
  de ambas as requisições completarem); o ciclo total = 1 após restart
  com client novo prova que o replay vem da tabela, não de memória.
  O caso SEN-12 é o único dependente de relógio: timers reais, espera
  até `revokedAt + 20s` e assevera queda em ≤17s (heartbeat de 15s +
  folga de 2s para latência de DB) — margem adequada; só um CI muito
  carregado (>2s de stall entre o tick e a escrita) o tornaria flaky.
- **O skip padrão esconde regressão no CI**: `ci.yml` não tem service
  Postgres nem `WF_REAL_PG_URL` para este arquivo (o job e2e usa outro
  banco e não varre `*.it.test.ts`). A condição de saída (prova executada
  uma vez) está cumprida; a regressão contínua, não. → F2.

## Ajustes não-bloqueantes

### F1 — Caminho legado sem versão também aceita Bearer (risco explícito)

- Settings e automations aceitam POST **sem** `expectedUpdatedAt` de
  qualquer transporte (o handler tem o `sessionMeta.transport` em mãos e
  não o usa para isso). Um cliente mobile que esqueça a versão volta ao
  read-modify-write silencioso do SEN-01 sem nenhum sinal (409 é o sinal
  que foi desenhado para existir). Hoje não há cliente mobile em
  produção, então o risco é só de contrato futuro.
- Correção: quando o M3 nativo entrar, exigir `expectedUpdatedAt` no
  transporte Bearer (400 `version_required`), mantendo o legado só para
  cookie/web — ou registrar a decisão de aceitar em algum lugar além do
  log da fatia.

### F2 — Prova real fora do CI

- `realPgM2Proof.it.test.ts` só roda manualmente com Docker local.
- Correção: job/step no CI com service Postgres efêmero (mesmo padrão do
  job e2e), `prisma db push` nele, `WF_REAL_PG_URL` setada e o arquivo
  no escopo do `vitest run` desse job — fecha o "skip esconde regressão".

### F3 — Colisão de `updatedAt` no mesmo milissegundo

- A versão é `TIMESTAMP(3)`: duas escritas na mesma milissegundo podem
  gerar o mesmo `updatedAt` carimbado e um segundo escritor com a versão
  velha passar no `updateMany` (janela de ~1ms entre escritas do mesmo
  usuário — hoje mitigada pelo round-trip de rede entre GET e POST, mas
  atores automatizados em rajada a alcançam).
- Correção: a longo prazo, coluna `version Int` incrementada na escrita
  condicional; registrar como dívida conhecida do desenho por timestamp.

### F4 — Resposta 200 das automações ecoa fallback, não o gravado

- O ramo versionado responde `hysteresisWindowMinutes ?? 5` do **pedido**
  em vez do valor da linha salva (hoje amplificado pelo overwrite do
  `?? 5`); com o M3-B1 corrigido no sentido preserve-when-absent, ecoar
  `saved.hysteresisWindowMinutes`. Mesma observação para o `data` do
  legado (usa o pedido/`?? 5`).

### F5 — Discriminação do conflito por nome de erro na transação

- O ramo transacional atual (e o padrão vem de A1) identifica o 409 por
  `error.name === "AUTOMATIONS_CONFLICT"`; se o Prisma embrulhar erros do
  callback em alguma versão, o conflito vira 500 `automations_unavailable`
  (fail-closed — sem persistir parcial — mas status errado). Na correção
  do M3-B1 com `updateMany` fora de transação interativa, o problema
  desaparece junto.

### F6 — Resíduo cosmético do GET de automações

- `getLatestTelemetry` continua sendo chamado e descartado
  (`void latestTelemetry`) desde a remoção dos campos de aparelho — uma
  leitura por GET sem uso. Remover a chamada morta na próxima passada.

## Conclusão

**APROVADO COM AJUSTES** — o settings fecha o SEN-01 de forma atômica e
provada (inclusive contra Postgres real, com os dois atores), e a prova
real é sólida como condição de saída. As automações, porém, mantêm a
janela read-check-write dentro da transação: **M3-B1 bloqueia o commit**
até a escrita condicional única (com preserve-when-absent da histerese
e o CT de corrida com a mesma versão). F1–F6 entram como follow-ups
nomeados, sem nova rodada de revisão.
