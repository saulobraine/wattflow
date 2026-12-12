# Revisão Sentinel — delta F7O (erro de mutação visível em Cargas + refresh do card BYOK) — F7P

- **Base:** `feat/android-native` (confirmada); causa no re-smoke F7N (409 da duplicada invisível — erro só no card do topo da coluna rolável, fora da viewport no toque).
- **Método:** leitura do delta nos arquivos reais (VM, tela, CTs) + reexecução própria fresca cronometrada: `testDevDebugUnitTest` (**109/109, 0 falhas, 14 suítes, 17s** — sem travamento), `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` **0 errors** (33 warnings + 1 info).

## Veredito: [APROVADO COM AJUSTES] — canal único de erro correto; zero bloqueios

**Liberação: micro re-smoke da duplicada LIBERADO; commits do lote M5 LIBERADOS.**

---

## 1. Canal único de erro de mutação visível: CONFIRMADO

- **Snackbar overlay independente de scroll:** `SnackbarHost` no `Scaffold` + `LaunchedEffect(mutationError)` exibindo todo `errorMessage` (`AppliancesScreen.kt:76-87`) — visível em qualquer posição da rolagem, resolvendo a causa-raiz do F7N (erro renderizado só no topo, fora da viewport no instante do toque).
- **Inline persistente no formulário:** o mesmo texto aparece dentro do card “Adicionar carga”, junto ao botão, com “Dispensar” (`:346-362`). O card do topo foi **removido** — busca no arquivo mostra apenas estes dois pontos de renderização do `errorMessage`: não sobrou nenhum caminho “só visível no topo”.
- **Coexistência sem duplicação confusa:** snackbar (aviso imediato, some sozinho) + inline (rastro persistente) exibem o **mesmo** `errorMessage` publicado pelo VM — é um canal só com duas superfícies, não dois erros. O inline cobre a leitura após o snackbar expirar.
- **Formulário retido no erro:** os campos são estado `remember` da tela e nenhum caminho de erro os limpa; `busy` é liberado no erro (`setMutationError`, `AppliancesViewModel.kt:280-287`); a lista permanece a do servidor sem o duplicado (CT `duplicado_409_visivel` fortalecido: `busy=false` + `appliances.size == 2` intacta, `AppliancesViewModelTest.kt:105-107`).
- Todos os caminhos de mutação passam pelo mesmo `setMutationError`/`onMutationError` (create 409/validação, toggle, delete, rede) — inclusive os erros locais de validação (`:189,193`), que agora também aparecem no canal novo.

## 2. `applyData` limpa `errorMessage`: CONFIRMADO, sem apagar erro não exibido nos caminhos normais

- `errorMessage = null` só no ramo `Loaded` do `applyData` (`AppliancesViewModel.kt:137-138`); o ramo de criação de estado já nasce sem erro. O reload só é disparado **após mutação bem-sucedida** (`load()` em `:172,211,256`) — mutação falha retorna antes (`return@launch`/`onMutationError`) e **não** chama `load()`, portanto o erro recém-publicado não é limpo por esse caminho.
- Erro stale não sobrevive a sucesso: CT `erro_some_ao_salvar_com_sucesso` prova a sequência completa (409 nomeado → novo nome com sucesso → `errorMessage == null` e `busy=false`, `:113-139`).
- **Residual P3 (R-1):** um `load()` prévio ainda em voo (guarda independente da mutação) que complete **depois** de um erro de mutação recém-publicado passará pelo `applyData` e limpará esse erro. Janela estreita (load concorrente com o toque) e impacto limitado — a lista não muda e o snackbar pode ter piscado; fica registrado como micro-race aceitável, não bloqueia.

## 3. Dashboard `onScreenEntered()` → `pollNow()`: CONFIRMADO sem polling paralelo nem loop

- O VM só delega: `onScreenEntered()` chama o `pollNow()` **existente** do `TelemetryRepository` (`DashboardViewModel.kt:104-106`), que incrementa o epoch, libera a guarda do voo anterior e relança o `pollOnce` — o mesmo caminho do readback M2. Dentro do `pollOnce` seguem valendo a janela de 429/backoff (`TelemetryRepository.kt:378`), o CAS de voo (`:379`) e o epoch (`:380`). Nenhum ticker/intervalo novo foi criado.
- O disparo é `LaunchedEffect(Unit)` na `DashboardScreen.kt:81-83` — uma vez por entrada na tela, **não** a cada recomposição: sem loop.
- **CT avaliado por mérito — honesto, não mascara asserção:** `reentrar_dispara_poll_e_atualiza_is_configured` usa `runBlocking` + `TestCoroutineScheduler` manual com `runCurrent()` apenas, porque o ticker de 1s em loop do `DashboardViewModel` impediria o scheduler de ficar idle sob `runTest` (travaria o encerramento). O teste assevera comportamento real com contadores: `isConfigured=false` inicial → `onScreenEntered()` → **+1 chamada** ao dashboard-status e `isConfigured=true` publicado (`DashboardViewModelTest.kt:79-95`). O dreno parcial não enfraquece nenhuma asserção — e a suíte completa termina em 17s na minha reexecução, sem travamento (o risco que a missão mandava caçar não se materializou).

## 4. Anti-clobber e reexecução: CONFIRMADO

- Somente os 6 arquivos declarados (2 VMs, 2 telas, 2 testes); o toggle no fio aprovado no F7M/`action` intocado (o CT de fio segue na suíte verde).
- Marcadores verdes na reexecução fresca: M3T-B1 (`AutomationsViewModelTest` 9/9), M4T-1 + confinamento IO (`StatisticsViewModelTest` 20/20), D1 (`SessionRepositoryTest` 12/12).
- **Reexecução própria:** JVM **109/109** fresco em **17s** (14 suítes; Appliances 7, Dashboard 1 novo), `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` 0 errors/33 warnings — sintomas idênticos ao apêndice F7O, sem hang.

## Ajustes/residuais menores (não-bloqueantes)

| ID | Sev. | Onde | Nota |
| :--- | :--- | :--- | :--- |
| R-1 | P3 | `AppliancesViewModel.kt:138` c/ `:82-87` | `load()` concorrente (pré-mutação) completando após um erro novo limpa o erro via `applyData` — janela estreita, impacto cosmético (lista correta, mensagem pode piscar). Se incomodar no hardening: epoch de geração de erro ou não limpar quando o erro é mais novo que o voo do load. |
| R-2 | P3 | `AppliancesScreen.kt:80` | `LaunchedEffect(mutationError)` não dispara de novo para o **mesmo texto** consecutivo (igualdade de chave) — segundo 409 idêntico seguido não mostra snackbar novo; o inline persistente cobre a leitura. |

## Síntese

| Item | Resultado |
| :--- | :--- |
| Canal único snackbar + inline; card do topo removido; form/busy/lista no erro | Confirmado por leitura + CTs fortalecidos |
| `applyData` zera erro só com dado fresco; stale não sobrevive a sucesso | Confirmado (CT `erro_some_ao_salvar_com_sucesso`); residual R-1 nomeado |
| Dashboard reentrada → `pollNow()` existente (epoch/CAS/429), sem loop; CT `runBlocking` honesto | Confirmado — suíte termina em 17s sem travar |
| Reexecução / anti-clobber | 109/109 fresco cronometrado, assemble OK, lint 0 errors; M3T-B1/M4T-1/IO/D1 verdes; fio do toggle intocado |

**[APROVADO COM AJUSTES]** — liberar o micro re-smoke da duplicada (esperado: snackbar visível no toque + inline persistente com o formulário retido) e os commits do lote M5 como estão; R-1/R-2 entram como micro-higiene do hardening seguinte.
