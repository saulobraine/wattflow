# Revisão Sentinel — delta F7J pós-smoke M5 (toggle em lote + health) — F7K

- **Base:** `feat/android-native`; reviews anteriores F7H (telas M5) e smoke F7I (`smoke-m5-result.md`: S7 FAIL toggle, S6 ressalva health).
- **Método:** leitura do delta nos arquivos reais (DTO, VMs, tela, CTs) + **sonda empírica de serialização** (teste JVM temporário com a config exata do `NetworkModule`, executado e removido — árvore limpa conferida) + reexecução fresca: `testDevDebugUnitTest` (**105/105, 0 falhas**), `assembleDevDebug` OK, `lintDevDebug` **0 errors** (33 warnings + 1 info) — números do apêndice F7J reproduzem.

## Veredito: [REPROVADO] — 2 bloqueios (B-1 é o próprio bloqueio do smoke, não resolvido no fio)

**Liberação: re-smoke S6/S7 NÃO liberado e commits do lote M5 (parte telas) NÃO liberados** até B-1 e B-2 — ambos correções pequenas no mesmo código. O Fix 2 (health) e o P3b estão corretos e não precisariam de retrabalho.

---

## B-1 (BLOQUEANTE) — Fix 1 não chega ao fio: `action` é omitido do JSON

- O campo existe no DTO com default (`AppliancesDtos.kt`: `val action: String = "toggleSimulation"`), e o CT do toggle assevera o literal **no objeto DTO** capturado pelo fake. Mas o `Json` do app é `Json { ignoreUnknownKeys = true; explicitNulls = false }` (`NetworkModule.kt:46-51`) — **`encodeDefaults` fica no default `false` do kotlinx (1.7.3)**, e com isso uma propriedade cujo valor é igual ao default **não é codificada**.
- **Prova empírica (sonda do Sentinel, removida após o uso):** codificando `ApplianceBatchToggleRequestDto(applianceIds=["x"], isActive=true)` com a config exata do app, o corpo real é:

  ```json
  {"applianceIds":["x"],"isActive":true}
  ```

  Sem `action`. O backend continuará rejeitando o lote no `applianceBatchToggleSchema` (`apiSchemas.ts:571`), caindo no ramo create com o mesmo 400 “Nome do aparelho é obrigatório.” — **o S7 falharia identicamente no re-smoke**. A suíte verde (105/105) dá falsa confiança porque nenhum CT serializa o DTO: todos inspecionam o objeto antes do conversor.
- **Correção mínima recomendada (PixelCraft):** remover o default do campo (`val action: String`) e passar `"toggleSimulation"` explicitamente no ponto de construção (`AppliancesViewModel.kt:158`) — sem default para comparar, o campo é sempre codificado. Alternativa com `@EncodeDefault(ALWAYS)` no campo também funciona. **Não** usar `encodeDefaults = true` global: mudaria o corpo de todas as rotas (defaults não-nulos de outros DTOs passariam a ser enviados em toda chamada) sem auditoria de impacto.
- **CT obrigatório da correção:** asserção em nível de fio — serializar o DTO com o `Json` do app (ou capturar o corpo no interceptor fake) e assertar `"toggleSimulation"` no texto. O CT atual de objeto pode ficar, mas não substitui a prova de fio.
- Nenhuma outra forma de POST foi alterada (individual/store/delete intocados — conferido no diff do DTO/VM).

## 2. Fix 2 (S6 health): desenho novo CORRETO

- **Causa-raiz confirmada no código anterior:** `setHealthState` só aplicava a cópia em `Loaded`; o 404 pré-config que terminava antes da montagem era descartado e o `Loaded` nascia com `health = Loading` para sempre.
- **Desenho novo conferido:** o resultado mora também em `lastHealthState` (`@Volatile`, `SettingsViewModel.kt:222-223`), escrito em **todo** `setHealthState` (`:1051`) e lido pelo `applyLoaded` (`:351`) — terminar antes do `Loaded` não perde mais nada. `loadHealth()` tem guarda de voo própria (`healthInFlight`, `:1014`) e sai do `Loading` em todo desfecho: 404 → `NotConfigured`, rede/5xx → `Failed`, corpo presente (inclusive com nulos) → `Ready`.
- **`onScreenEntered()`** (`:231-236`, chamado pelo `LaunchedEffect(Unit)` da tela, `SettingsScreen.kt:84-86`) recarrega **somente** em `Failed`/`NotConfigured` — nunca em `Ready` (sem martelar a cada entrada) e nunca durante `Loading` em voo.
- **Corrida nova procurada e não encontrada:** a cópia tardia da health só toca o campo `health` do `Loaded` (os demais campos — inclusive um save em voo — são preservados pelo `copy`); existe um único voo de health por vez (guarda CAS) e as escritas em `lastHealthState` são serializadas na thread Main do `viewModelScope`, de modo que uma conclusão antiga não pode sobrescrever uma mais nova nem ressuscitar `Loading` após o estado final.
- **CTs com gate determinístico:** settings travado por `CompletableDeferred` enquanto a health termina em 404 → `Loaded` nasce `NotConfigured`; ao reentrar, `onScreenEntered()` recarrega e vira `Ready` com a 2ª chamada contada (`SettingsViewModelTest.kt:415-456`). Erro de rede → `Failed`, nunca `Loading` eterno (`:459-469`). Ambos verdes na reexecução.

## B-2 (BLOQUEANTE) — M5-P3a: o `return` precoce vaza a guarda `discoverInFlight`

- A guarda é adquirida com CAS **antes** da leitura do estado (`SettingsViewModel.kt:838`), mas o ramo `else -> return` (`:842`, estado nem `Loaded` nem `Unconfigured` — ex.: `Loading`/`LoadError` no instante do toque) retorna **sem resetar** `discoverInFlight`. O `finally` que reseta (`:884-885`) só cobre a corrotina já lançada. Resultado: um único toque nesse estado deixa a guarda armada para sempre — todo discover seguinte é silenciosamente ignorado pela vida da VM, sem estado de erro visível. É exatamente o “prender estado em erro” que a missão mandou caçar; o CT de duplo toque prova o caminho feliz (1 chamada) mas não este ramo.
- **Correção mínima:** resetar a guarda antes do `return` (ou mover o CAS para depois da leitura do estado). Janela de disparo hoje é estreita (toque concorrendo com transição para `Loading`), mas o defeito é estrutural e a correção é de uma linha.
- Fora esse ramo, o P3a está certo: duplo toque durante o voo = 1 chamada (CT com gate, `SettingsViewModelTest.kt:472+`), estado terminal sempre publicado (`Listed`/`Failed`) e o `finally` libera a guarda.

## 3. M5-P3b (`busy` de appliances): CONFIRMADO sem caminho preso

Percorridos todos os desfechos em `AppliancesViewModel.kt`:
- Sucesso de mutação → `load()` → `busy=false` no `applyData` (`:136`) e no `finally` do load (`:117-119`).
- Erro de mutação → `setMutationError` zera o `busy` (`:278`).
- `load()` barrado pelo 429 → `setBusy(false)` antes do return (`:84`) — o caso que o P3b original escondia.
- `load()` com CAS falso (outro load em voo) → quem está voando zera o `busy` no seu `finally` (sempre executado, inclusive em cancelamento).
- Cancelamento da VM no meio da mutação deixa `busy=true` apenas no estado da VM morta (descartado com ela; a próxima entrada nasce de VM nova) — sem efeito visível.

## 4. Anti-clobber e higiene: CONFIRMADO

- Os 6 arquivos declarados são os únicos do delta F7J (DTO + 2 VMs + tela + 2 testes); nenhum toque em backend/web nesta fatia (o diff de `api/**`/`prisma` no status é o F7C, já revisado no F7F).
- Marcadores verdes na reexecução: M3T-B1 (`AutomationsViewModelTest` 9/9), M4T-1 + confinamento IO (`StatisticsViewModelTest` 20/20), D1 (`SessionRepositoryTest` 12/12).
- **Reexecução própria:** JVM **105/105** fresco (com a sonda removida antes da contagem — status conferido limpo), `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` 0 errors/33 warnings. Ressalva honesta: a suíte verde **não** valida o B-1 — ela nunca serializa o DTO em lote (ver §B-1).

## Correções exigidas para liberar (para o PixelCraft)

| ID | Correção | Prova esperada |
| :--- | :--- | :--- |
| B-1 | `action` sempre no fio: remover o default do DTO + literal explícito na construção (`AppliancesViewModel.kt:158`) — ou `@EncodeDefault(ALWAYS)` no campo. Não usar `encodeDefaults=true` global. | CT em nível de fio (JSON serializado contém `"toggleSimulation"`) + suíte verde |
| B-2 | Não vazar `discoverInFlight` no `return` de `:842` (resetar antes ou CAS depois da leitura do estado) | CT do toque em estado não-carregável → discover subsequente funciona |

## Síntese

| Item | Resultado |
| :--- | :--- |
| Fix 1 (literal `action` no lote) | **BLOQUEADO (B-1)** — campo existe no DTO, mas `encodeDefaults=false` o omite do JSON; provado com sonda executada (`{"applianceIds":["x"],"isActive":true}`) |
| Fix 2 (health fora do `Loading` + reload ao reentrar) | **Correto** — `lastHealthState` + guarda própria + recarga só em `Failed`/`NotConfigured`; sem corrida nova; CTs com gate verdes |
| M5-P3a (guarda do discover) | **BLOQUEADO (B-2)** — duplo toque ok, mas o `return` de `:842` vaza a guarda para sempre |
| M5-P3b (`busy` pós-mutação) | **Correto** — nenhum caminho com `busy` preso em VM viva |
| Reexecução / anti-clobber | 105/105 fresco, assemble OK, lint 0 errors; M3T-B1/M4T-1/IO/D1 verdes; sonda removida e árvore limpa |

**[REPROVADO]** — não liberar o re-smoke S6/S7 nem os commits do lote M5 (parte telas) até B-1 e B-2 serem corrigidos pelo PixelCraft; a correção é pequena (1 campo + 1 ponto de construção + 1 reset de guarda, com CT de fio para B-1) e o restante do delta (Fix 2, P3b) está aprovado por esta revisão. Após B-1/B-2, basta re-smoke S6+S7 do E2EGuardian (o S7 é a prova de fio definitiva) ou re-review rápida do delta corrigido.
