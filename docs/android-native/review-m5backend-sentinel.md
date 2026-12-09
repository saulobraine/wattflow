# Revisão Sentinel — backend M5 (F7C: freeze + A1 + SEN-44 + SEN-14/15) — F7F

- **Base:** `feat/android-native`; delta F6C→F7C não commitado (produção: `discover.ts`, `appliances.ts`, `EcoFlowMqttStreamService.ts`, `schema.prisma` + migration).
- **Método:** leitura linha a linha dos diffs + CTs novos/ajustados + reexecução própria: focados **50/50** (7 arquivos), gated `appliancesSeedRace.it.test.ts` **1/1 ×2** em container descartável próprio (`wattflow-f7f-pg`/55446; schema via `migrate diff`→`psql`, sem `db push`; índice único conferido via `pg_indexes`; teardown container+volume+SQL temporário), suíte completa **732 passed + 12 skipped**, `tsc --noEmit` exit 0. Árvore não alterada pelo Sentinel.

## Veredito: [APROVADO COM AJUSTES] — zero bloqueios de código

**(a) Abertura das telas M5 do PixelCraft sobre o contrato congelado: LIBERADA.** **(b) Commit local do GitOps (backend/testes/migration): LIBERADO**, com a observação de deploy D-1 registrada abaixo (vale para o ambiente que receber a migration/`db push`, não para o commit).

---

## 1. Fix A1 (discover 400 tipado): CONFIRMADO

- Try/catch próprio envolvendo **só** `resolveEcoFlowEndpointRegion(requestedEndpoint)` (`discover.ts:161-173`); o ramo de erro responde `400 {success:false, error:"invalid_endpoint_region", message:<estática>, devices:[], count:0}` — a mensagem é literal no código, sem eco de host/input/segredo do corpo.
- O cliente EcoFlow é construído **depois** do bloco (`:175-181`), portanto nunca é construído no ramo inválido. O CT A1 atualizado (`devicesDiscoverContract.test.ts:392-401`) assevera exatamente: 400 + código + mensagem + corpo **sem** `evil.example.com` + 0 construções + fetch nunca chamado.
- Catch externo de 500 (auth/config/upstream inesperado) intacto (`:201-208`); `error?: string` adicionado à interface (`:31`) é opcional — consumidores existentes não quebram (sucesso continua sem o campo).
- Precedência mantida e documentada no freeze: credenciais ausentes (400) são verificadas antes da resolução do endpoint (`:142-156`) — input sem credencial e com região inválida recebe o 400 de credenciais. Coerente, sem ambiguidade nova.

## 2. SEN-44 (appliances): CONFIRMADO, incluindo a janela de corrida

- **Schema × migration fiéis:** `@@unique([userConfigurationId, name])` em `ApplianceLoadProfile` (`schema.prisma`) e `CREATE UNIQUE INDEX "appliance_load_profiles_userConfigurationId_name_key" …` na migration — nome e colunas são exatamente os que o Prisma gera para o `@@unique` sobre o `@@map`. Migration aditiva (uma instrução), coerente com o caminho `db push` do entrypoint (mesma constraint derivada do schema).
- **Config lazy sem janela residual:** `upsert` no `userId` único com fallback P2002 → releitura da vencedora (`appliances.ts:99-122`); se a releitura vier nula, relança o `P2002` original (500 honesto). Sob PostgreSQL, o INSERT concorrente bloqueia no índice único até o vencedor commitar — quando o P2002 finalmente dispara, a linha já está visível para a releitura; se o vencedor abortar, o INSERT do perdedor prossegue sem erro. Não há janela “dois fallbacks lendo antes do commit” neste isolamento — o padrão é o mesmo do M3-B1 já aprovado, e o gated o prova em PG real.
- **Seed convergente:** `createMany({skipDuplicates:true})` + releitura (`:133-148`); GETs concorrentes no 1º uso convergem para 6 linhas/nomes únicos (gated 1/1 ×2 por mim, ambos 200).
- **Duplicado tipado:** `create` com nome existente captura P2002 → `409 {error:"duplicate_appliance_name"}` (`:260-272`); outros erros relançam ao 500 externo. CT unitário cobre 409 e o 201 de controle.
- **Ordem das três formas preservada:** lote (`:198`) → toggle (`:219`) → criação (`:240`), sem ambiguidade nova (a criação continua sendo o fallthrough após os dois parses falharem).
- **Escopo por sessão em todos os métodos:** batch/toggle/delete/seed filtram por `config.id` derivado do `sessionUserId` (conferido `:145,204,223,309`).
- **Fake legado sem afrouxamento:** o diff em `IntelligenceSuiteEtapa4.test.ts` é **puramente aditivo** (declaração/wiring do `mockUpsertConfig` + 3 setups `mockResolvedValue`); nenhuma linha de asserção original foi tocada.
- **D-1 (observação de deploy, P2):** `CREATE UNIQUE INDEX` (e o `db push` equivalente) **falha se o banco já tiver linhas duplicadas** `(userConfigurationId, name)`. Bancos reais que passaram pela corrida pré-SEN-44 podem tê-las (era exatamente o defeito). Antes de aplicar em qualquer banco não descartável: conferir duplicados e deduplicar (manter a linha mais antiga). Não bloqueia commit nem telas; é passo obrigatório de deploy/runbook.

## 3. SEN-14/15 (MQTT): CONFIRMADO

- **Generation-token:** capturado na entrada do `startStream` antes de qualquer `await` (`EcoFlowMqttStreamService.ts:234-236`) e conferido após os três awaits — daylight (`:264`), janela solar (`:279`) e certificado (`:299`). O terceiro check reseta `isConnecting` antes de retornar (o flag só é armado em `:287`, depois dos dois primeiros checks — resets corretos em cada ponto). Entre o último check e o `mqtt.connect` (`:320`) **não há nenhum `await`** — segmento síncrono, sem janela residual onde um `stopStream` possa se interpor.
- **`stopStream` incrementa a geração** no individual (`:345`) e no em massa para todos os usuários conhecidos (streams ∪ gerações, `:356-362`), antes de descartar clientes. O caminho do save está coberto: `settings.ts:1031` chama `stopStream(userId)` a cada save com sucesso.
- **Mapa nunca limpo — resíduo aceitável e nomeado:** `streamGenerationsByUser` cresce um entry por usuário distinto já visto (dezenas de bytes cada; universo = base de usuários). Limpar resetaria a geração e ressuscitaria starts obsoletos — o comentário no código (`:85-87`) registra a razão corretamente.
- **SEN-15:** `handleSubscriptionResult` recebe o cliente do fechamento (`:592`) e chama `client.end(true)` no cliente certo em erro de subscribe (`:613-620`) — sem stream fantasma “conectado” sem assinatura.
- **CTs genuínos:** controle (conecta/assina/não encerra), SEN-15 (`end(true)` exatamente uma vez) e SEN-14 com certificado em `Promise` diferida + `stopStream` no meio → `mqtt.connect` **nunca** chamado e 0 streams conectados (`mqttStreamLifecycle.test.ts:110-131`). Nenhum handler fora do serviço foi alterado.

## 4. Freeze de contrato (amostragem contra o código): CONFIRMADO

- **GET settings mascarado:** sem linha → `200` **sem campo `data`** (`settings.ts:211-216`); com linha → só `has*` + `*Masked` via `maskSecretIrreversible`, `updatedAt` ISO como versão (`:227-230`). Amostra dos campos do §1 do log confere com `SettingsResponseData` (`:35-145`).
- **POST versionado:** sem tocar no código nesta fatia (settings.ts fora do diff) — a semântica congelada (400 `version_required` / 409 `settings_conflict` tipados, sem-linha cria, cookie legado preservado, server-owned fora do zod, clears SEN-24 só após sucesso em `:1028-1029`, `stopStream` em `:1031`) é a mesma revisada nos marcos M2–M4; os focados `settingsConflict`/`statisticsInvalidation` seguem verdes.
- **test-notification sem nenhuma linha de produção alterada:** confirmado — `git diff` não lista o handler (só o CT do F7A, não commitado, entra no lote de testes).
- **battery/health:** cadeia de fontes conforme o freeze; o alerta sobre o fallback está correto e conferido — `batteryPercentage` do GET de appliances é `latestTelemetry?.batteryPercentage ?? 80` (`appliances.ts:153`), parâmetro do simulador de autonomia exposto no payload, **não** SOC medido. (Quirk pré-existente adjacente, fora do delta: a resposta 201 da criação devolve `batteryPercentage: 100` fixo em `:294` — o cliente M5 deve ignorar esse campo nas respostas de POST.)

## 5. Higiene/anti-clobber: CONFIRMADO

- `git status`: somente a fatia F7C (4 produção + migration + 5 testes) e o fixture F7D (fatia separada, já revisada no F7E). **`android/` limpo, `settings.tsx` intocado** — nenhum resíduo do F7C fora do escopo declarado.
- Migration aditiva (só o índice único) e idempotente em bancos limpos; em bancos com duplicados, ver D-1.

## 6. Números reexecutados (todos conferem com o log)

| Verificação | Declarado | Observado |
| :--- | :--- | :--- |
| Focados F7C (7 arquivos) | 50/50 | **50/50** |
| Gated SEN-44 (container próprio) | 1/1 ×2 | **1/1 ×2** (índice único conferido em `pg_indexes`) |
| Suíte completa | 732 passed + 12 skipped | **732 passed + 12 skipped** (82 arquivos) |
| `tsc --noEmit` | 0 erros | **exit 0** |

## Ajustes/residuais nomeados (nenhum bloqueia código, telas ou commit local)

| ID | Sev. | Item |
| :--- | :--- | :--- |
| D-1 | P2 (deploy) | Deduplicar `(userConfigurationId, name)` antes de aplicar a migration/`db push` em qualquer banco com dados — senão o `CREATE UNIQUE INDEX` falha. Passo de runbook do GitOps/deploy. |
| — | P3 | Mapa `streamGenerationsByUser` sem limpeza: crescimento por usuário distinto, aceito e justificado no código. |
| — | P3 | `batteryPercentage` do POST de criação (100 fixo, pré-existente) e o fallback 80 do GET: cliente M5 não deve exibir nenhum dos dois como SOC. |
| — | backlog | A6 (parse ad-hoc do discover sem zod por campo) e N1/N3/N4/N5/N6 do F6C seguem nomeados, fora desta fatia — sem regressão introduzida. |

**[APROVADO COM AJUSTES]** — (a) telas M5 do PixelCraft liberadas sobre o contrato congelado; (b) commit local do GitOps liberado nas fatias backend/testes/migration, registrando D-1 como passo pré-deploy obrigatório no destino.
