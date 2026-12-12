# Review Sentinel (delta) — Correções M3-B1 (backend) + M3T-B1 (Android) + job real-pg

Revisão somente-leitura contra `review-m3backend-sentinel.md`,
`review-m3telas-sentinel.md`, os logs `impl-m3-backend-fix.md`,
`impl-m3-fixes-pixelcraft.md`, `impl-ci-realpg-log.md` e o código atual
nas três frentes. Nenhum código alterado.

## VEREDITO ÚNICO: APROVADO COM AJUSTES

M3-B1 (backend), M3T-B1 (Android) e o job `real-pg` estão corretos e
provados, com **um bloqueio novo de contrato** encontrado na interação
F1 × sem-config: **M3D-B1 [P1, backend]** — a primeira configuração via
app nativo é impossível hoje (Bearer sem `expectedUpdatedAt` ⇒ 400
`version_required`, e usuário sem config não tem versão para enviar).
As demais frentes aprovam sem bloqueio. Reexecução própria na árvore
real: backend focado **21/21**, suíte completa **685 passed + 4 skipped**
(os 5 failures da cópia limpa do PipelineForge eram snapshot pré-fix e
**não reproduzem aqui**, como a missão previa); JVM
`AutomationsViewModelTest` **9/9**.

## Backend — M3-B1 resolvido; F1 cria o M3D-B1

### M3-B1: RESOLVIDO

- `automations.ts:249-275`: um único `updateMany` condicional
  (`where: { id, updatedAt: expectedDate }`, `mergedData` =
  thresholds + histerese-se-presente + `advanced` definido, um só
  statement) — comparação e escrita são a mesma operação, sem janela
  READ COMMITTED. `count !== 1` ⇒ relê e responde o mesmo 409 tipado
  sem persistir nada. O `$transaction` interativo e a discriminação por
  nome de erro saíram do caminho (F5 resolvido por desenho).
- Criação separada e completa: sem linha + com versão ⇒ 409
  (`updatedAt: null`, nada criado); sem linha e sem versão ⇒ `create`
  omitindo a histerese ausente (default do schema, **12**); corrida de
  criação (`P2002`) ⇒ relê e cai uma única vez na escrita condicional/
  update único pela linha vencedora, sem duplicar. Sem versão mas com
  `advanced` e linha existente ⇒ um `update` só, mesclado — sem partial.
- Histerese: ausente = não toca no update (omitida do `data`) nos dois
  ramos novos; a resposta ecoa o valor **gravado**
  (`saved.hysteresisWindowMinutes`, `:284`) — F4 feito. CT de corrida
  mesma-versão semântico (delay antes do match do fake): um 200, um 409,
  estado final = vencedor.
- F6 feito: `getLatestTelemetry` e o import mortos removidos do GET.

### M3D-B1 — [P1] F1 × sem-config: a primeira escrita via Bearer é impossível

- Evidência: o gate F1 é incondicional ao transporte —
  `automations.ts:133` e `settings.ts:356` respondem
  `400 version_required` a **qualquer** POST Bearer sem
  `expectedUpdatedAt`, inclusive quando a linha ainda não existe.
  O cliente nativo de uma conta sem configuração recebe `updatedAt:
  null` no GET e envia `expectedUpdatedAt: null`, que o
  `explicitNulls=false` do Retrofit **omite** do JSON — o servidor vê
  "sem versão" e barra. E com versão inventada também não vai: versão
  presente + sem linha ⇒ 409 (`automations_conflict`, settings idem).
  Resultado: usuário novo (ou conta cuja config foi apagada) **nunca
  consegue criar a primeira configuração pelo app** — só pela web
  (cookie legado). O caminho mobile de criação está morto por construção
  e nenhum CT cobre o caso (os CTs de F1 asseveram o 400 com linha
  existente; os de sem-config salvam via cookie).
- Correção: o gate F1 deve distinguir criação de atualização — Bearer
  sem versão é aceito **somente quando não existe linha** (automations:
  entra no ramo `create` já existente, com o `P2002` caindo uma vez na
  escrita única; settings: ramo de criação do legado), e continua 400
  quando a linha existe. Semântica final: omitido = "não conheço versão"
  ⇒ só cria; conheço ⇒ versiona. (A alternativa "null explícito como
  sentinela de ausência" exigiria o cliente codificar `null` de fato —
  `explicitNulls` por campo — e o zod aceitar `nullable`; a leitura por
  existência dispensa mudança de wire.) CT novo obrigatório nos dois
  handlers: Bearer sem versão + sem linha ⇒ 200 criando; Bearer sem
  versão + com linha ⇒ 400 (já existe); segundo save do mesmo aparelho
  já sai versionado pelo `updatedAt` da resposta.
- Sem regressão no resto do F1: o legado cookie sem versão segue intacto
  nos dois handlers (nenhum caminho novo de sobrescrita silenciosa se
  abre — a criação só ocorre na ausência da linha, e o Bearer inválido
  continua sem downgrade para cookie, contrato A1). Os 409 com versão
  velha seguem sem persistir nada além da migração lazy já documentada.

## Android — M3T-B1 resolvido

- Ponto único confirmado: `launchSave` (`AutomationsViewModel.kt:
  399-416`) decide a chave comparando `pendingSaveForm == form` (reusa)
  ou gerando par novo **antes** do POST; `forceNewKey` só no
  `saveOverServerVersion`. O par misto (payload novo + chave velha) não
  é mais construível por nenhum dos três chamadores — prova:
  `ambiguo_editar_salvar_gera_chave_nova_sem_conflito` (POSTs
  `[key-1, key-2]`, payload novo no 2º, `Saved` sem `Conflict`) e
  `ambiguo_salvar_sem_editar_reusa_chave_via_botao`
  (`[key-1, key-1]`). O retry ambíguo legítimo do AC não foi tocado
  (guarda simétrica do M2 intacta, suíte do ControlViewModel verde na
  contagem da fatia anterior).
- 409 sem versão recusado por construção nas duas camadas:
  `saveOverServerVersion` retorna sem POST quando
  `conflict.serverVersion == null` (`:371`), e a tela só compõe o botão
  de sobrescrita com `serverVersion != null`, declarando "O servidor não
  informou a versão atual" sem versão (`AutomationsScreen.kt:692-706`).
  CT `conflito_409_sem_versao_nao_oferece_sobrescrita`: 0 POSTs novos,
  formulário/dirty intactos.
- N1 feito como descrito: `confirmReloadDiscard` retorna mantendo o
  diálogo quando `loadInFlight` (`:177-186`); o `Loaded` seguinte fecha
  o diálogo já com dados novos. N4 feito como descrito: comentário-
  regra no espelho da histerese (`:226-229`) registrando o alinhamento
  com os fallbacks do backend na mesma fatia.
- Anti-clobber reconfirmado nesta revisão: contagem e marcadores
  idênticos ao estado pós-M3 (D1, epoch, B3, callback) — nenhum arquivo
  alheio revertido pela cópia.

## CI — job `real-pg` correto e aditivo

- `ci.yml:146-202`: job separado `real-pg` (timeout 15m) com service
  `postgres:16-alpine` efêmero (`wattflow_realpg_test`, healthcheck
  `pg_isready`), env dummy no padrão dos jobs irmãos (nenhum segredo
  real), gate duplo por substring de `DATABASE_URL` **e**
  `WF_REAL_PG_URL` **antes** do `prisma db push` (falha ⇒ `::error::` +
  exit 1, sem cair em skipped silencioso), push só no efêmero e um único
  comando de prova escopado ao arquivo gated
  (`realPgM2Proof.it.test.ts`). Diff contra o HEAD atual: **+58/−0** —
  `test` e `e2e` intactos, conforme o log.
- F2 da revisão M3-backend está fechado: a prova real agora roda em todo
  push/PR do workflow, com sensibilidades nomeadas (o caso SEN-12 de
  ~15s isolado tem rerun barato). Resta só o nit já registrado do gate
  por substring (env hardcoded pelo próprio workflow; defesa contra
  override acidental, não contra atacante) — herdado do padrão e2e.

## Ajustes não-bloqueantes

### D1 — Default de histerese diverge entre os ramos de criação

- O ramo novo omite e usa o default do schema (**12**), mas o legado
  web (`automations.ts:175`) grava `?? 5` explícito no `create`, e os
  fallbacks de leitura/`?? 5` de eco persistem em pontos mortos
  (coluna não-nula torna o de leitura inalcançável). Hoje a web sempre
  envia o campo, então o ramo legado não dispara — mas dois defaults
  para a mesma coluna é dívida de coerência: alinhar o legado ao
  omitir-e-deixar-o-schema em qualquer toque futuro neste endpoint.

### D2 — Recorrentes herdados (inalterados nesta fatia, donos conhecidos)

- Colisão de `updatedAt` no mesmo milissegundo (~1ms; correção de longo
  prazo é coluna `version Int`) — vale para settings **e** automations.
- `clearSession()` público incondicional e a micro-janela
  check-then-act do epoch no Android (F1/F2 das revisões M1-fixes/D1).
- Poda de linhas expiradas de idempotência (sem varredura; limpeza
  preguiçosa na reutilização).
- Cap absoluto da `Session` vs. texto "rolling" do refresh (decisão de
  contrato pendente desde a A1).
- Decrypt-após-claim na graça single-predecessor do servidor e o padrão
  marcador-por-mensagem que restou no `issueMobileSession`.

## Conclusão

**APROVADO COM AJUSTES** — veredito único: M3-B1, M3T-B1 e o job
`real-pg` estão resolvidos e provados nas três frentes (com reexecução
própria: backend 685+4 skipped sem reproduzir as 5 falhas da cópia
limpa, JVM 9/9 no `AutomationsViewModelTest`). **M3D-B1 bloqueia o
commit da fatia backend**: o gate F1 precisa da exceção de criação
(sem linha ⇒ permite criar; com linha ⇒ exige versão) nos dois handlers,
com CT do primeiro save via Bearer sem versão. O lado Android já está
pronto para essa semântica (envia ausência quando `serverVersion` é
`null`, nunca teve caminho de sobrescrita sem versão).
