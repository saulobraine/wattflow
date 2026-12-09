# Review Sentinel (delta) — Correção M3D-B1 (Bearer sem versão só sem linha)

Revisão somente-leitura contra `review-m3deltas-sentinel.md` (M3D-B1),
`impl-m3d-fix.md` e o código atual dos dois handlers + schemas.
Nenhum código alterado. Verificação do revisor: focados
`settingsConflict` + `automationsAtomicity` + `settingsMasking` +
`settingsAdvancedPersistence` + `controlEndpointsM2` **32/32**; suíte
completa **689 passed + 4 skipped** (73 arquivos + gated), `tsc` exit 0 —
todos os números do log conferem.

## VEREDITO: APROVADO COM AJUSTES

**Zero bloqueios.** O gate F1 agora distingue criação de atualização pela
existência da linha nos dois handlers, o primeiro save via Bearer cria
(automations com o default do schema; settings com o segundo save já
versionado), o legado cookie está intacto e nenhuma corrida nova abre
500 cru. Restam 2 ajustes não-bloqueantes (N1/N2) além dos recorrentes
já mapeados.

## Verificação ponto a ponto

- **Bearer sem versão (ausente ou `null` explícito) + sem linha ⇒ cria.**
  Automations: gate após a leitura de `current`
  (`src/pages/api/automations.ts:147-161`) — sem linha, cai no ramo
  `create` (o legado é explicitamente só-cookie em `:163`), que omite a
  histerese ausente e usa o default do schema (**12**); a resposta traz
  o `updatedAt` novo e o app passa a versionar a partir dele. Settings:
  gate após `existingConfig` e **antes** da migração de segredos
  (`settings.ts:462-482`) — sem linha, segue ao ramo de criação do
  legado. Os dois schemas aceitam `.nullable()` em
  `expectedUpdatedAt`, então null explícito e ausência são o mesmo
  contrato ("não conheço versão" ⇒ só cria), e o wire atual do Android
  (null omitido) funciona sem nenhuma mudança.
- **Com linha ⇒ 400 `version_required` sem persistir.** Os gateados
  retornam antes de qualquer escrita — no settings nem a migração lazy
  roda (gate em `:469-480`, migração em `:482`), melhor que o estado
  anterior. Os CTs F1 antigos seguem verdes nos dois arquivos.
- **Versão presente + stale ⇒ 409 intacto.** O caminho condicional do
  settings (`updateMany` por `userId+updatedAt`) e o das automações
  (M3-B1, mesma forma) não foram tocados pela fatia; os CTs de corrida
  e de conflito seguem verdes, e versão presente + sem linha continua
  409 nos dois handlers.
- **Cookie legado intacto.** Sem versão por cookie, settings segue ao
  legado e automations ao `upsert` histórico (ramo agora guardado por
  `!isBearerTransport`) — comportamento web bit a bit o anterior.
- **Corrida de criação (check → create) sem 500 cru.** Automations: o
  `P2002` do perdedor é tratado (`:236-246`) e cai **uma vez** na
  escrita única pela linha vencedora — dois creates simultâneos sem
  versão terminam em dois 200 limpos, com os campos ausentes do segundo
  preservados (só vão os enviados + thresholds; ver N1). Settings: o
  ramo de criação é um `upsert` de uma instrução — também sem 500.
  Nenhuma janela read-check-write nova foi aberta no caminho
  **versionado** (gate só lê existência; a escrita segue condicional).
- **CTs cobrem os 4 casos da missão**: (1) sem versão + sem linha cria
  nos dois handlers (automations assevera hysteresis **12** do schema;
  settings assevera o segundo save versionado pelo `updatedAt` da
  resposta — o fluxo completo do Pixel); (2) sem versão + com linha ⇒
  400 nos dois (F1 mantido); (3) `null` explícito + sem linha cria nos
  dois, e null explícito + com linha ⇒ 400 em automations; (4) corrida
  mesma-versão e atomicidade seguem verdes na suíte dos arquivos.

## Ajustes não-bloqueantes

### N1 — Corrida de primeiro save: o segundo create sobrescreve o primeiro

- Automations: o perdedor do `P2002` aplica o `mergedData` completo
  (thresholds sempre vão) sem versão sobre a linha recém-criada —
  desfecho limpo (200), mas o segundo aparelho vence os campos enviados
  do primeiro sem 409. Settings: dois `upsert` simultâneos, o segundo
  sobrescreve também com defaults resolvidos de snapshot `null`.
  Janela: dois aparelhos criando a config inicial ao mesmo tempo —
  rara e sem corrupção parcial.
- Correção (opcional, se essa corrida importar): quando o `P2002`
  revelar linha que o gate leu como ausente, responder `409
  automations_conflict`/`settings_conflict` com a versão atual em vez
  de aplicar — o cliente recarrega e reaplica versionado.

### N2 — Default de histerese ainda diverge no ramo legado de automations

- `automations.ts:181`: o `create` do legado web grava
  `hysteresisWindowMinutes ?? 5` quando o campo é omitido, enquanto o
  ramo novo (Bearer/advanced) omite e herda o default **12** do schema;
  os `?? 5` de leitura/eco do legado são fallbacks hoje mortos (coluna
  não-nula). A web sempre envia o campo, então nada muda na prática —
  mas são dois defaults para a mesma coluna.
- Correção: no próximo toque neste endpoint, omitir no create do legado
  como o ramo novo faz (um default só, o do schema).

### Recorrentes herdados (inalterados, já mapeados nas revisões anteriores)

- Colisão de `updatedAt` no mesmo milissegundo (~1ms; dívida da coluna
  `version Int`), `clearSession()` incondicional e micro-janela do epoch
  no Android, poda de linhas expiradas de idempotência, decrypt-após-
  claim na graça single-predecessor do servidor, cap absoluto da
  `Session` vs. texto "rolling", marcador-por-mensagem no
  `issueMobileSession`. Nenhum é desta fatia; todos seguem com dono
  registrado nas revisões anteriores.

## Conclusão

**APROVADO COM AJUSTES** — M3D-B1 resolvido nos dois handlers com a
semântica de existência (ausente/null só cria, presente versiona, cookie
legado intacto), corrida de criação com desfecho limpo e sem 500, e os
quatro casos da missão cobertos por CTs verdes reexecutados
(32/32 focados, 689+4 completa, `tsc` 0). Commit liberado; N1/N2 entram
como follow-ups nomeados sem nova rodada de revisão.
