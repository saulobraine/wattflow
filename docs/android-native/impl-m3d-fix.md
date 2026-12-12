# F5G — Correcao M3D-B1 (Bearer sem versao so quando nao existe linha)

- Branch confirmada: `feat/android-native`. Sem commits, sem `android/`, sem producao.
- Base: `review-m3deltas-sentinel.md` (M3D-B1 [P1]) sobre `impl-m3-backend-fix.md` (F1).

## Mecanismo — antes / depois

**Antes (F5C/F1):** o gate `version_required` era incondicional ao transporte
Bearer nos dois handlers (`settings.ts`, `automations.ts`). Conta sem config:
GET devolve `updatedAt: null`; o app envia null, que o `explicitNulls=false` do
Retrofit omite do JSON; o servidor via "sem versao" e barrava 400. Com versao
inventada, presente + sem linha => 409 "nao existe". Resultado: a primeira
configuracao via app era impossivel por construcao.

**Depois (F5G):** o gate distingue criacao de atualizacao pela EXISTENCIA da linha:

- Bearer + versao ausente **ou null explicito** + **sem linha** => cria
  (automations: ramo `create` omitindo hysteresis ausente -> default do schema 12,
  com `P2002` caindo uma vez no condicional; settings: ramo de criacao do legado).
- Bearer + sem versao (ausente/null) + **com linha** => `400 version_required`,
  nada persiste (F1 intacto).
- Bearer + versao presente + com linha => comportamento atual intacto
  (condicional atomico / 409 stale). Versao presente + sem linha => 409 como antes.
- Cookie legado: comportamento atual preservado nos dois handlers (sem versao
  segue sem gate; o ramo legado de automations continua restrito ao cookie).

Schemas: `expectedUpdatedAt` aceita `.nullable()` nos dois POSTs
(`settingsPostBodySchema`, `automationsPostBodySchema`) — null explicito e
tratado exatamente como ausente. Semantica final: omitido/null = "nao conheco
versao" => so cria; presente = versiona.

## CTs obrigatorios (novos)

Em `automationsAtomicity.test.ts` e `settingsConflict.test.ts`:

1. **Bearer sem versao + sem linha => create**: automations 200 com hysteresis
   default 12 (schema) e `data.updatedAt` novo na resposta; settings 200 criando
   a linha (EcoFlow completo no corpo) e o segundo save do mesmo aparelho sai
   versionado pelo `updatedAt` da resposta (200).
2. **Bearer sem versao + com linha => 400** `version_required` sem persistir
   (CTs F1 anteriores, mantidos verdes).
3. **Bearer `expectedUpdatedAt: null` explicito + sem linha => create** nos dois
   handlers; e em automations tambem cobre null explicito + com linha => 400.
4. **Corrida mesma-versao (M3-B1) continua verde** (suite dos dois arquivos).

Vermelho pre-correcao: CT1/CT3 dos dois handlers falharam com 400 (400 != 200).
Pos-correcao: focados `settingsConflict` + `automationsAtomicity` +
`settingsMasking` + `settingsAdvancedPersistence` + `controlEndpointsM2`
= **32/32 passed**.

## Demanda para o PixelCraft (android/)

**Nenhuma mudanca de wire necessaria.** Verificado no codigo atual:

- `NetworkModule.kt:47` usa `explicitNulls = false`: `expectedUpdatedAt: null`
  (conta sem config) e omitido do JSON — o servidor agora aceita a ausencia
  exatamente para o ramo create (existencia da linha, nao a forma do campo).
- `AutomationsViewModel.kt:428,452` envia `serverVersion` (null quando nao
  configurado) e adota `response.data.updatedAt` como versao do proximo save —
  o fluxo "primeiro save cria, segundo ja versiona" fecha sem edicao.
- Opcional futuro: se um dia o cliente codificar null de fato no JSON, o servidor
  aceita (`.nullable()`) e trata igual a ausencia. Nao ha acao pendente.

## Numeros reais

- Focados: 32/32 passed (5 arquivos acima).
- Suite completa: `npm test` => 73 arquivos passed + 1 skipped (gated real-PG),
  **689 passed + 4 skipped** (base 685 + 4 CTs novos), 0 falhas.
- `npx tsc --noEmit` => exit 0.

## Arquivos alterados

- `src/pages/api/automations.ts` (gate M3D-B1 pos-leitura da linha; ramo create
  alcancavel via Bearer sem versao somente sem linha)
- `src/pages/api/settings.ts` (gate movido para apos a leitura de `existingConfig`)
- `src/infrastructure/security/apiSchemas.ts` (`expectedUpdatedAt` nullable nos dois POSTs)
- `src/pages/api/__tests__/automationsAtomicity.test.ts` (+2 CTs; CT2/F1 mantido)
- `src/pages/api/__tests__/settingsConflict.test.ts` (+2 CTs; CT2/F1 mantido)
- Este log: `docs/android-native/impl-m3d-fix.md`

## Desvios e observacoes

- Nenhum desvio: a leitura por existencia (recomendada na review) dispensa a
  sentinela null no wire; o `.nullable()` e compatibilidade extra, nao requisito.
- O ramo legado de automations sem versao segue so-cookie: Bearer sem linha pula
  o legado e vai ao `create` (hysteresis pelo default do schema, nao pelo ??5
  historico do legado web).
