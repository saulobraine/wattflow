# F5C — Correcao M3-B1 (automacoes: versao atomica condicional) + hysteresis

- Branch confirmada: `feat/android-native`. Sem commits, sem `android/`, sem producao.
- Base: `review-m3backend-sentinel.md` (M3-B1 [P1] + ajustes F1–F6) sobre `impl-m3-backend.md`.

## Mecanismo — antes / depois

**Antes (F5A):** o ramo versionado do `POST /api/automations` fazia, dentro de
`$transaction` READ COMMITTED (sem isolationLevel, sem lock): `findUnique` ->
compara `updatedAt` em JS -> `update` por id -> segundo `update` do `advanced`.
Dois POSTs concorrentes com a mesma versao liam ambos V0, ambos passavam na
comparacao e o segundo UPDATE sobrescrevia o primeiro: **os dois respondiam 200**
e um patch se perdia (SEN-01 de volta, so no caminho concorrente). De quebra, o
ramo gravava `hysteresisWindowMinutes ?? 5` absoluto, apagando um 12 configurado
quando o cliente omitia o campo, e o `create` usava 5 em vez do default 12 do schema.

**Depois (F5C):** um unico `updateMany` condicional (`WHERE id + updatedAt =
expectedUpdatedAt`, thresholds + `advanced` ja mesclados no mesmo statement,
hysteresis omitida quando ausente) — comparacao e escrita sao a mesma operacao
no banco, mesmo desenho do SEN-01 no settings. `count !== 1` => rele e responde
o mesmo `409 automations_conflict` tipado com a versao atual, sem persistir nada.
Criacao separada: sem linha + com `expectedUpdatedAt` => 409 (`updatedAt: null`);
sem linha e sem versao => `create` omitindo hysteresis ausente (default do schema,
12), com `P2002` de corrida caindo uma vez para a escrita condicional pela linha
criada. Sem versao mas com `advanced`: um unico `update` por id com os dados
mesclados (statement unico, sem partial). O `$transaction` interativo e a
discriminacao por nome de erro (F5) desaparecem do caminho.

## Ajustes F1–F6 da review

- **F1 FEITO:** settings e automations extraem com meta
  (`extractSessionWithMetaFromRequest`) e respondem `400 {error:"version_required"}`
  a qualquer POST **Bearer** sem `expectedUpdatedAt`. O legado sem versao fica so
  no cookie/web; cliente nativo e obrigado a versionar (sem sinal silencioso).
- **F2 backlog — dono PipelineForge:** job de CI com service Postgres efemero para
  `WF_REAL_PG_URL` + `*.it.test.ts` (hoje a prova real roda manual com Docker local;
  a condicao de saida esta cumprida, a regressao continua nao). Nao inflado nesta fatia.
- **F3 backlog — dono ApexDev:** colisao de `updatedAt` no mesmo milissegundo
  (TIMESTAMP(3)) deixa janela de ~1ms; correcao de longo prazo e coluna `version Int`.
  Divida conhecida registrada; nao muda o contrato.
- **F4 FEITO:** ausente = nao toca (omitido do `data`); resposta ecoa o valor
  GRAVADO (`saved.hysteresisWindowMinutes`) nos ramos versionado, advanced e legado.
- **F5 FEITO por desenho:** sem transacao interativa nem discriminacao por
  `error.name` no caminho versionado — conflito e `count !== 1`, deterministico.
- **F6 FEITO:** chamada morta `getLatestTelemetry` (e o import) removidos do GET
  de automacoes.

## Testes (vermelho -> verde, numeros reais)

Novos/ajustados em `automationsAtomicity.test.ts` (+4) e `settingsConflict.test.ts` (+1):

- **Corrida mesma versao (M3-B1):** fake com `updateMany` adiado 60ms; dois POSTs
  simultaneos com V0 -> exatamente um 200 e um 409 `automations_conflict`, estado
  final = o do vencedor, sem lost update. Antes: `[200, 200]`.
- **Hysteresis:** ausente preserva 12 gravado e a resposta ecoa 12 (antes: gravava 5);
  create sem hysteresis usa o default do schema 12 (antes: 5).
- **F1:** Bearer sem versao -> 400 `version_required` nos dois handlers, nada persiste.
- **Atomico novo desenho:** o antigo teste de rollback por segunda escrita virou
  "falha no statement combinado nao persiste nada" (500 `automations_unavailable`,
  linha intacta) — com statement unico nao existe segunda escrita.

Execucao:
- Vermelho inicial (antes da correcao): 5 failed / 9 passed nos dois arquivos.
- Focados pos-correcao (`settingsConflict` + `automationsAtomicity` +
  `settingsMasking` + `settingsAdvancedPersistence`): **21/21 passed**.
- Suite completa: `npm test` => 73 arquivos passed + 1 skipped (gated real-PG),
  **685 passed + 4 skipped** (base 680 + 5 novos), 0 falhas.
- `npx tsc --noEmit` => exit 0.
- Prova real reexecutada apos a correcao (container efemero, push so nele,
  teardown completo): **4/4 passed** — inclui os dois atores cookie+Bearer do
  settings ja sob a extracao por meta + F1.

## Arquivos alterados

- `src/pages/api/automations.ts` (M3-B1: updateMany condicional unico, create/P2002,
  hysteresis preserve-when-absent + eco do gravado, F1, F6)
- `src/pages/api/settings.ts` (F1: extracao por meta + `version_required` no Bearer)
- `src/pages/api/__tests__/automationsAtomicity.test.ts` (+4 testes, fake com delay/default 12)
- `src/pages/api/__tests__/settingsConflict.test.ts` (+1 teste F1, mock por meta)
- Este log: `docs/android-native/impl-m3-backend-fix.md`

## Desvios e observacoes

- Nenhum desvio no M3-B1: a correcao segue exatamente o mecanismo pedido pela review.
- F2/F3 ficam backlog nomeado acima (nao sao "baratos sem inflar" nesta fatia:
  CI e schema, donos proprios).
