# F5A — Pre-requisitos de backend do M3 (R-M2-1 real-PG, SEN-01/P0-4, automacoes)

- Branch confirmada: `feat/android-native`. Sem commits, sem producao/EcoFlow real,
  sem `.env` real. `android/**` nao foi editado nesta fatia (as 3 alteracoes pendentes
  em `git status -- android/` sao de outras frentes).
- Coordenacao GitOps: leitura + testes primeiro; nenhuma edicao de producao no destino
  antes de `docs/android-native/impl-gitops-commits-m2.md` existir (Test-Path = True
  antes da primeira copia de producao; preparacao feita em staging no workspace).

## 1) R-M2-1 — prova em Postgres real descartavel (condicao de saida, executada primeiro)

Arquivo repetivel: `src/pages/api/__tests__/realPgM2Proof.it.test.ts`
(`describe.skipIf(!WF_REAL_PG_URL)` — pulado na suite padrao, 4 skipped).

Comandos exatos rodados (PowerShell, loopback porta alta, volume nomeado proprio):

```
docker rm -f wattflow-f5a-pg
docker run -d --name wattflow-f5a-pg -e POSTGRES_PASSWORD=f5a-synthetic-pw `
  -e POSTGRES_DB=wattflow_f5a_test -v wattflow_f5a_pgdata:/var/lib/postgresql/data `
  -p 127.0.0.1:55439:5432 postgres:16-alpine
# aguardar pg_isready (docker exec wattflow-f5a-pg pg_isready -U postgres -d wattflow_f5a_test)
$env:DATABASE_URL = 'postgresql://postgres:f5a-synthetic-pw@127.0.0.1:55439/wattflow_f5a_test'
$env:DIRECT_URL = $env:DATABASE_URL
npx prisma db push --skip-generate        # SOMENTE neste container
$env:WF_REAL_PG_URL = $env:DATABASE_URL
npx vitest run src/pages/api/__tests__/realPgM2Proof.it.test.ts
docker rm -f wattflow-f5a-pg; docker volume rm wattflow_f5a_pgdata   # teardown
```

Resultados sobre o codigo pos-M2 (antes das correcoes SEN-01 desta fatia): 3 passed,
1 failed (so o caso SEN-01, o vermelho esperado). Apos as correcoes: **4/4 passed**.

- Claim atomico do storm sob concorrencia real: 2 POSTs simultaneos -> exatamente
  1 chamada fisica ao mock EcoFlow, `atsCurrentCycles=1`, `isStormModeActive=true`.
- SEN-12 real: stream Bearer aberto contra o backend real; `revokedAt` gravado na
  familia via SQL -> `response.end()` + unsubscribe em 15.08s (1o heartbeat).
- SEN-01 2 atores: cookie salva `energyCostPerKwh=1.11` na versao V0 (200 + `data.updatedAt`
  V1); Bearer com V0 -> **409 `settings_conflict`** com V1 no corpo e campo alheio
  intacto no banco; Bearer reaplica com V1 -> 200, ambos os campos persistidos.
- Idempotencia apos restart: POST test-control com chave -> efeito 1; client antigo
  desconectado, `vi.resetModules()` + `PrismaClient` NOVO (estado em memoria morto) ->
  mesma chave devolve replay (`x-idempotency-replayed: true`, corpo identico) com
  **zero** novo efeito fisico e ciclo total = 1. A tabela `idempotency_keys` (F4A,
  criada pelo db push) e a unica fonte do replay.

## 2) SEN-01/P0-4 — settings/automacoes com optimistic locking (updatedAt)

Contrato final (para PixelCraft/M3 e qualquer cliente novo):

- `GET /api/settings` e `GET /api/automations` expoem `data.updatedAt` (ISO 8601;
  em automations `null` = nunca configurado, defaults 90/30 declarados).
- `POST /api/settings` e `POST /api/automations` aceitam `expectedUpdatedAt`
  (ISO do GET). Presente: escrita CONDICIONAL (`updateMany` por `userId+updatedAt`
  no settings; leitura+escritas na transacao no automations). Versao velha =>
  `409 {success:false, error:"settings_conflict"|"automations_conflict",
  data:{updatedAt:<versao atual>}, message}` e NADA e persistido.
  Fluxo do cliente: rele o estado (ou use o updatedAt do 409), reaplique seu patch
  (merge seguro por retry em campos disjuntos), salve de novo.
- Ausente: comportamento legado (upsert historico) — compatibilidade total da web.
  Clientes novos DEVEM enviar a versao (sem ela, duas escritas legadas simultaneas
  no mesmo campo ainda podem se sobrescrever; campos server-owned nao).
- Server-owned fora do corpo: `atsCurrentCycles` removido do update/create do
  settings — o snapshot nunca mais o sobrescreve (o sync/storm e o unico dono).
  Simetrico ao plano §7.1-B07 ("nunca do corpo"): o valor e ignorado, nao persistido.
- Resposta 200 de ambos os POSTs inclui `data: {updatedAt: <nova versao>}`.
- Observacao: a migracao de segredos legados dentro do POST pode gravar uma vez e
  mover o `updatedAt` antes da escrita condicional -> 409 espurio unico e seguro
  (retry resolve; apos migrado nao ha mais escrita).

## 3) Automacoes prontas para o M3 (C07/C08/C09 + B2)

- **Atomico (C07):** `POST /api/automations` aceita `advanced` opcional (23 campos:
  auto-storm x4, smart charging x5, tarifa horaria/ToU x14, daylight e histerese
  adaptativa — definidos por `.pick()` do schema do settings, fonte unica) aplicado
  na MESMA transacao dos thresholds. Falha em qualquer escrita => rollback total
  (provado com fake transacional + Postgres real no fluxo normal). O fluxo web de
  dois POSTs segue compativel; o nativo M3 usa um POST so.
- **Conflito (C08/C09):** `expectedUpdatedAt` no POST de automacoes -> 409 tipado
  `automations_conflict` com a versao atual, sem persistir nada (coberto acima).
- **Load tipado (B2):** `GET /api/automations` com banco falhando => `500 {success:false,
  error:"automations_unavailable"}` (nunca defaults). Defaults so quando NAO existe
  linha (nunca configurado), marcados por `data.updatedAt: null` — a tela bloqueia
  Salvar no estado de erro, nunca edita defaults de um load falho.
- Escopo do `advanced` valido apenas com thresholds no mesmo corpo (contrato unico);
  `advanced` sem thresholds validos => 400 sem persistir nada.

## Testes (vermelho -> verde, numeros reais)

- Unitarios novos vermelhos: 8 failed / 1 passed (`settingsConflict` 3 +
  `automationsAtomicity` 6): 409 ausente, `updatedAt` ausente no GET/resposta,
  `atsCurrentCycles=999` persistido do corpo, load-failure lancando excecao.
- Focados pos-correcao: `settingsConflict` (3) + `automationsAtomicity` (6) +
  `settingsMasking` (4) + `settingsAdvancedPersistence` (3) = 16/16.
- Prova real: 4/4 (acima). Suite padrao (sem `WF_REAL_PG_URL`): **680 passed,
  4 skipped** (arquivo real-PG gated), 73 arquivos passed + 1 skipped.
- `npx tsc --noEmit` => exit 0.

## Arquivos alterados

Producao:
- `src/pages/api/settings.ts` (SEN-01: versao no GET/resposta, escrita condicional
  409, `atsCurrentCycles` fora do corpo)
- `src/pages/api/automations.ts` (transacional com `advanced`, 409, load tipado, `updatedAt`)
- `src/infrastructure/security/apiSchemas.ts` (`expectedUpdatedAt` nos dois schemas;
  `advanced` via pick do settings)

Testes:
- Novos: `src/pages/api/__tests__/settingsConflict.test.ts`,
  `src/pages/api/__tests__/automationsAtomicity.test.ts`,
  `src/pages/api/__tests__/realPgM2Proof.it.test.ts` (gated, Postgres real)
- Este log: `docs/android-native/impl-m3-backend.md`

## Desvios e observacoes

- Nao houve refactor PATCH completo do settings (plano §7.1-B07): a garantia P0-4
  vem da escrita condicional por versao + strip do server-owned; o caminho legado
  sem versao mantem a resolucao por snapshot (documentado acima). Se o Sentinel
  exigir PATCH puro tambem no legado, e um passo seguinte sem mudanca de contrato
  para clientes versionados.
- A prova real de automacoes transacional roda no fake com snapshot/rollback; no
  Postgres real o fluxo combinado e exercido pelo mesmo handler via transacao do
  Prisma ( rollback real e garantido pelo banco; o caso de falha injetada no meio
  da transacao e coberto pelo fake).
