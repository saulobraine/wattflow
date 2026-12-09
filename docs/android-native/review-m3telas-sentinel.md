# Review Sentinel — Telas de Automações M3 (Android)

Revisão somente-leitura contra `impl-m3-telas-pixelcraft.md`, o contrato
de `impl-m3-backend.md` (lado Android apenas — o M3-B1 do backend está em
correção paralela e não foi julgado aqui), plano §5.3 e C07/C08/C09/B2.
Nenhum código alterado. Verificação do revisor:
`:app:testDevDebugUnitTest` reexecutado — **56 testes, 0 falhas**
(50 anteriores + 6 novos de `AutomationsViewModelTest`) — e
`assembleDevDebug` OK, batendo com o log.

## VEREDITO: APROVADO COM AJUSTES

O desenho está correto no essencial: load tipado sob epoch com Salvar
bloqueado nas duas camadas, um único POST transacional por intenção com
trava atômica, 409 com escolhas explícitas e dirty derivado do baseline.
Há **1 bloqueio** (M3T-B1): o caminho `save()` reaproveita a chave de uma
intenção ambígua mesmo com o payload alterado, o que desemboca num
caminho de sobrescrita **sem versão** — exatamente o que o 409 existe
para impedir. Correção localizada no `launchSave`, antes do commit.

## Bloqueio (must-fix)

### M3T-B1 — [P2] `save()` após edição pós-ambiguidade reusa a chave velha; o desfecho é uma escrita sem versão

- Evidência: `AutomationsViewModel.launchSave` (`:393-398`) reutiliza
  `pendingSaveKey` sem comparar o payload — quem compara é o
  `retrySave()` (`:345-348`), mas o botão **Salvar** chama `save()`
  (`:317-330`), que não passa pela checagem. Sequência alcançável pela
  UI: salvar ⇒ timeout ⇒ `OfflineAmbiguous` (chave retida) ⇒ usuário
  **edita** o formulário ⇒ toca Salvar (habilitado: `dirty` e fora de
  voo/429) ⇒ POST com payload novo + chave velha ⇒ servidor responde
  `409 idempotency_key_reused` (sem `data.updatedAt` no corpo) ⇒ estado
  `Conflict(serverVersion=null)` ⇒ **"Manter minhas alterações e
  salvar"** (`saveOverServerVersion`, `:362-377`) lança com
  `expectedUpdatedAt = null` ⇒ o backend cai no caminho legado **sem
  versão** e sobrescreve silenciosamente o que mudou no servidor desde
  o load — a perda de edição alheia que o contrato inteiro foi desenhado
  para evitar, reaberta por duas omissões que se somam.
- Correção: selecionar a chave num ponto único em `launchSave`
  (reusar **só** se `pendingSaveForm == form`; divergiu ⇒ gerar e
  registrar o par novo — cobre `save`, `retrySave` e
  `saveOverServerVersion` de uma vez) **e** não oferecer
  salvar-por-cima quando `conflict.serverVersion == null` (409 de
  `reused` não é conflito de versão: a única saída honesta é recarregar
  ou tentar de novo como intenção nova sobre a versão relida). CT novo:
  ambíguo → editar → Salvar ⇒ POST com chave **nova** e payload novo
  (nunca o par misto), e `Conflict(null)` não expõe a escolha de
  sobrescrever.

## O que está correto (verificado linha a linha)

- **Load sob epoch + bloqueio real (B2)**: `load()` com CAS de voo único
  e `loadEpoch` conferido antes de aplicar sucesso **e** erro
  (`:191-201,237`) — resposta velha não sobrescreve estado novo.
  Qualquer falha dos dois GETs (500 tipado `automations_unavailable`,
  rede, 5xx, corpo `success:false`) vira `LoadError`, e o bloqueio é
  defesa em profundidade de verdade: o botão exige `Loaded`+`dirty`
  (`AutomationsScreen.kt:85-87`) **e** o VM recusa por construção —
  `save()`/`retrySave()` começam com cast-ou-retorno para `Loaded`
  (`:318,335`), 0 POST garantido fora da UI (CT 1 prova os dois).
- **Sem-config honesto**: `updatedAt == null` do servidor ⇒ `Loaded`
  com `isUnconfigured` e card explícito na tela ("são os padrões do
  servidor", `AutomationsScreen.kt:269-273`); os valores iniciais vêm
  dos defaults **do servidor** nos dois GETs — nenhum default local é
  apresentado como configuração atual em caminho de sucesso (os `?:`
  de espelhamento no VM só disparam fora do contrato).
- **Salvar = 1 POST atômico**: trava única (`saveInFlight` CAS +
  estado `Saving` síncrono antes do `launch`) serializa duplo-toque/
  Enter (CT: 1 POST com `expectedUpdatedAt` V0, chave `[key-1]`,
  advanced completo); validação cruzada local (limiares, HH:mm,
  min<max) retorna `ValidationError` com 0 POST (CT 6). O header de
  idempotência é explícito por intenção no `ControlApi` irmão
  (`AutomationsApi`) — o interceptor genérico não gera chave por clique.
- **409 sem sobrescrita silenciosa nem loop**: `Conflict` preserva
  formulário e `dirty` intactos, expõe a versão do servidor do corpo
  tipado do 409 (`AppError.Conflict409.serverVersion`, mesma leitura
  única do body do N3), e as duas saídas são explícitas —
  **Recarregar** (via confirmação de descarte) ou **intenção nova**
  (chave nova sobre a versão do 409, CT 3). Nenhum retry automático em
  nenhum estado; perder edição exige confirmação nomeada.
- **Dirty guard (C09)**: `dirty` é derivado (`form != baselineForm`,
  `:311`), não flag manual; `reload()` sujo só abre o diálogo
  (CT 5: cancelar preserva a edição em 80, confirmar carrega a versão
  externa); `dismissSaveResult` não toca form/baseline.
- **Offline/429/401 comportados**: offline/timeout ⇒
  `OfflineAmbiguous` sem enfileirar (retry manual com a mesma chave,
  CT 4: `[key-1, key-1]`, 1 efeito no fake); 429 ⇒ contagem por
  `Retry-After` tipado bloqueando Salvar **e** retry até a janela
  (VM + UI `remaining <= 0`); 5xx ⇒ `Failed` retryable com a mesma
  chave; 401 ⇒ `clearSession()` e a navegação volta ao login limpando
  a pilha. Sucesso só após resposta 200 `success:true`, adotando a
  `data.updatedAt` nova como baseline.
- **DTO/serialização**: `explicitNulls=false` restrito ao `Json` do
  Retrofit (comentado no ponto certo) — `expectedUpdatedAt: null` é
  omitido (o zod aceita ausência, rejeitaria `null`) e nulos de
  intermediários somem em vez de virarem `null` explícito; nenhum DTO
  pré-existente dependia de `null` explícito no envio (login/refresh/
  controles só têm campos não-nulos ou opcionais-ausentes).
- **Segredos**: nenhum log nos arquivos novos; chaves de idempotência e
  o `challengeToken` seguem só em memória de VM.

## Anti-clobber — íntegro

- A contagem monotônica é a prova: 29 (M1) → 41 (F3F/D1) → 47 (M2 telas)
  → 50 (M2 fixes) → **56** (esta fatia), com os 12 CTs do
  `SessionRepositoryTest` (incl. o logout proativo D1) e os 8 do
  `ControlViewModelTest` verdes na reexecução — nenhuma prova anterior
  revertida.
- Marcadores conferidos no destino: bloco D1/F3G do logout proativo
  (`SessionRepository.kt:260-277`), funil epoch-checked, teto B3 do
  `TelemetryRepository`, callback do authenticator ligado, e o plugin/
  tarefa Jacoco do UnitTestEngine intactos em `build.gradle.kts:12,183`.
  O `git status` de `android/` mostra só os arquivos das frentes
  conhecidas (6 alterados + 2 novos desta fatia). A cópia arquivo a
  arquivo declarada no log é consistente com esse estado.

## Ajustes não-bloqueantes

### N1 — `confirmReloadDiscard` durante um load em voo é descartado pelo CAS em silêncio

- `AutomationsViewModel.kt:191,177-182`: se um load já está em voo, o
  `load()` do descarte confirmado retorna sem fazer nada (e o
  `confirmingDiscard` já foi limpo) — o usuário confirmou e nada
  recarrega; é conservador (não perde edição), mas o gesto some.
- Correção: se o CAS falhar no `confirmReloadDiscard`, deixar o diálogo
  aberto (ou enfileirar o reload para quando o voo terminar).

### N2 — Load concorrente com save aplica `Idle` por cima do voo

- Um `load()` que completa durante o save publica `Loaded` com
  `saveState=Idle` e zera `pendingSaveKey` (`:226-233`); o voo de save
  (chave capturada em variável local) completa depois e o desfecho é
  consistente (formulário=self do envio, versão da resposta) — sem
  perda além do descarte já confirmado pelo usuário. Só registrar:
  durante `Saving`, o Recarregar deveria esperar o voo em vez de
  disputar com ele.

### N3 — Limpar horário intermediário não persiste (contrato, já declarado)

- Esvaziar o campo vira ausência no `advanced` (null omitido), o
  servidor ignora ausentes e mantém o horário anterior — na próxima
  abertura o valor "limpo" ressurge. É o desvio 2 do log, igual à web;
  a correção é de contrato (campo null explícito aceito no backend),
  fora desta fatia. Registrar para a tela de settings do M3 herdar a
  mesma decisão conscientemente.

### N4 — Espelhos `?:` de defaults no VM alinhados ao backend atual, vigiar o 12

- Os fallbacks locais (90/30/**5**/85/20.0/17:30…) espelham o backend
  **como ele está hoje** (incl. o `?? 5` da histerese). Quando o M3-B1 do
  backend restaurar o default 12 do schema na criação, estes espelhos
  só disparam fora de contrato — alinhar os dois lados na mesma fatia
  para não divergirem em silêncio.

## Conclusão

**APROVADO COM AJUSTES** — o lado Android do contrato M3 está correto e
provado (load tipado sob epoch, bloqueio em duas camadas, POST único
transacional com trava atômica, 409 com escolhas explícitas, dirty
guard real), com **M3T-B1 a corrigir antes do commit**: chave por
intenção decidida num ponto único no `launchSave` (nunca reusar chave
com payload divergente) e nenhuma oferta de sobrescrita sem versão do
servidor. N1–N4 entram como follow-ups nomeados.
