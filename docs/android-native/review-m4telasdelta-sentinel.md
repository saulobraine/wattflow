# Revisão Sentinel — delta F6H (M4T-1/M4T-2/M4T-3 das telas M4) — F6J

- **Base:** `feat/android-native`; review anterior F6F (`review-m4telas-sentinel.md`, APROVADO COM AJUSTES). Delta: 3 arquivos (`StatisticsViewModel.kt`, `StatisticsScreen.kt`, `StatisticsViewModelTest.kt`).
- **Método:** leitura do código novo no destino + reexecução própria: `testDevDebugUnitTest` com resultados apagados antes (**78/78, 0 failures/errors/skipped**), `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` **0 errors** (33 warnings + 1 information, como declarado). Nenhum arquivo editado pelo Sentinel.

## Veredito: [APROVADO] — M4T-1, M4T-2 e M4T-3 fechados de fato; zero bloqueios no delta

---

## 1. M4T-1 (toque durante voo): FECHADO — fila de um pendente, último toque vence

- **Mecânica** (`StatisticsViewModel.kt:119-120,152-155,210-217`): a guarda CAS continua serializando os voos; quando um toque chega durante o voo, o range pedido vai para `pendingRange` (slot único `@Volatile` — toque posterior sobrescreve, último vence) em vez de ser descartado. No `finally` do voo, o pendente é consumido e disparado se divergir do range que acabou de voar. Sem `Job`/cancelamento novo — a decisão de não cancelar+relançar está justificada no comentário (`:112-118`) e preserva a semântica do `coroutineScope` de três pernas do repositório.
- **Sem race com epoch/CAS:** o epoch segue incrementando só em voo real lançado, e o load do pendente passa pelas mesmas guardas (429 primeiro, CAS depois). Toque no mesmo range do voo em curso é absorvido pelo `next != range` do `finally` (sem fetch duplicado); `CancellationException` relançada segue propagando e o `finally` roda em escopo cancelado sem efeito colateral (launch em `viewModelScope` cancelado é no-op).
- **CT com gate é de verdade** (`StatisticsViewModelTest.kt:236-261`): o fake trava o voo do `24h` num `CompletableDeferred`; o toque em `30d` durante o voo é assertado **no meio** (1 chamada, estado `Loading`) e o estado final é `Loaded(30d)` com ranges `[24h, 30d]`. Prova o caminho em-voo — não é a troca sequencial do CT antigo (que segue existindo e continua válido para o caso sequencial).

## 2. M4T-2 (Recarregar na janela 429): FECHADO

- O botão da AppBar agora é `enabled = reloadEnabled` (`StatisticsScreen.kt:88-94,138`), derivado do `rateLimitedUntilMs` do estado + ticker de 1s já existente: trava na janela, **reabilita ao expirar sem chamada automática**. A guarda do VM (`load()` retorna na janela) segue como segunda camada — defesa em profundidade sem no-op silencioso ao toque. Sem loop: nada dispara ao expirar a janela além de reabilitar o botão.

## 3. M4T-3 (nulo quebra a linha): FECHADO

- `runsOf` (`StatisticsScreen.kt:585-601`) fatia cada série em trechos de pontos **não-nulos consecutivos**; trecho com ≥2 pontos vira linha (+preenchimento por trecho, fechando nas bordas do próprio trecho em `:617-622`); ponto isolado entre nulos vira `drawCircle` (`:612-614`, `:629-631`) em vez de reta até zero. Nenhum `?: 0.0` resta no desenho — os peaks de escala (`:559-561`) tratam nulo como ausência no máximo (efeito nulo no cálculo; série toda nula → nada desenhado além do eixo). A regra “nulo = indisponível, nunca zero fabricado” agora vale também para o gráfico, como nos cards.

## 4. Backlog M4T-4/M4T-5/M4T-6: nomeado, sem implementação pela metade

Conferido por grep nos pontos citados — todos **inalterados** e declarados no apêndice com dono (hardening M5):

| ID | Ponto | Estado |
| :--- | :--- | :--- |
| M4T-4 | `StatisticsViewModel.kt:260,292` | `copy` do erro de export segue sem espelhar `rateLimitedUntilMs` no `Loaded` |
| M4T-5 | `StatisticsRepository.kt:92` | `fetchCsv` segue com `.bytes()` em memória |
| M4T-6 | `PtBrFormatters.kt:24` | `getCurrencyInstance(ptBr)` segue forçando R$ pelo locale |

## 5. Anti-clobber e contagem: CONFIRMADO

- **M3T-B1 intacto:** ponto único `forceNewKey` em `AutomationsViewModel.kt:402-409` conferido no destino (arquivo fora do delta).
- **D1 intacto:** `SessionRepositoryTest` 12/12 na reexecução.
- **JVM monotônica:** 77 → **78** (+1 CT do M4T-1; tabela por suíte idêntica à do apêndice, `StatisticsViewModelTest` 12→13).
- **Lint:** 0 errors (33 warnings/1 info do scaffold, inalterados).
- Árvore `android/` contém somente a fatia M4 + este delta; nada fora dos 3 arquivos declarados foi tocado nesta rodada (staging→destino do PixelCraft conferido contra o log).

---

## Residuais menores nomeados (não-bloqueantes, não reabrem o delta)

| ID | Sev. | Onde | Nota |
| :--- | :--- | :--- | :--- |
| D-P3a | P3 | `StatisticsViewModel.kt:151,210-217` | Se o voo termina em 429, o load do pendente no `finally` bate na guarda de janela e o toque volta a se perder (o pendente já foi consumido). Janela estreita (voo+toque+429) e recuperável pelo retry — `retryLoad()` usa `currentRange`, já atualizado pelo toque. Se um dia incomodar, reaplicar o pendente só após a janela ou não consumi-lo quando barrado. |
| D-P3b | P3 | `StatisticsScreen.kt:559-571` | Série toda nula: gráfico corretamente vazio, mas a `contentDescription` anuncia “pico solar 0 W”. Degenerado; tratar pico de série sem não-nulos como indisponível na descrição. |

(O load disparado pelo pendente também não herda `keepVisible` do `refresh()` — flash de `Loading` ao trocar de range em voo. Cosmético, mesma família do D-P3a; não registro como achado separado.)

## Síntese

| Item F6F | Estado no delta F6H |
| :--- | :--- |
| M4T-1 — toque em voo descartado | **Fechado** — fila de um pendente, último vence; CT com gate prova voo→toque→estado final |
| M4T-2 — Recarregar habilitado no 429 | **Fechado** — `enabled` derivado da janela + ticker; VM como segunda camada; sem loop |
| M4T-3 — nulo plotado como zero | **Fechado** — trechos entre não-nulos + ponto isolado como círculo; zero desenho |
| M4T-4/5/6 | Backlog nomeado com dono; nada implementado pela metade |
| Anti-clobber/contagens | M3T-B1 e D1 intactos; 77→78; lint 0 errors — tudo reexecutado |

**[APROVADO]** — liberar o delta F6H como está; D-P3a/D-P3b entram como micro-ajustes do hardening M5 junto de M4T-4/5/6.
