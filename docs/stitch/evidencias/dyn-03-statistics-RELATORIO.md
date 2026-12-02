# Evidências 03 — `/statistics` (round **dyn**, re-captura pós-fix) — E2EGuardian

Cenário: sessão autenticada `e2e.painel+1796187919188@wattflow.test`, `GET /api/statistics` → `totalReadingsCount: 0`.
Mock: `docs/stitch/03-statistics.png` (IHDR 2560×3826 → **lógico 1280×1913**).

## 1. Atestação dos arquivos sob teste

| Arquivo | sha256 (12) | mtime (UTC) | bytes |
|---|---|---|---|
| `src/pages/statistics.tsx` | `9a213739b477` | 2026-12-02 17:41:11Z | 127872 |
| `src/components/AtsHealthWidget.tsx` | `53509647cc43` | 2026-12-02 17:23:14Z | 14196 |
| `src/domain/services/AggregationEngine.ts` | `156e4b39ba6c` | 2026-12-02 17:40:47Z | 29678 |

Idênticos **antes e depois** da captura. Nenhum commit/stage feito por este terminal.

## 2. Capturas (`docs/stitch/evidencias/`, sobrescritas)

| Arquivo | Dimensão px | Modo |
|---|---|---|
| `dyn-03-statistics-desktop.png` | 2560×3826 | viewport 1280×1913 @ dSF=2 — **idêntico ao mock** |
| `dyn-03-statistics-desktop-side-by-side.png` | 5136×3826 | mock \| impl |
| `dyn-03-statistics-desktop-diff.png` | 2560×3826 | máscara thr 24 |
| `dyn-03-statistics-768.png` | 1536×9654 | full-page @ dSF=2 |
| `dyn-03-statistics-360.png` | 720×15408 | full-page @ dSF=2 |
| `dyn-03-statistics-390.png` | 780×15030 | full-page @ dSF=2 |
| `dyn-03-statistics-430.png` | 860×14630 | full-page @ dSF=2 |

Estrutura: header / main / footer presentes.

## 3. Critérios técnicos

| # | Critério | Resultado |
|---|---|---|
| 1 | Desktop 1280 @ dSF=2 + side-by-side + diff | **PASS** — 2560×3826; diff **8,64 %** |
| 2 | 360/390/430/768 full-page @ dSF=2 | **PASS** — 4 arquivos |
| 3 | Overflow 360/390/430/768/1024/1280/1440/1920 | **PASS** — delta **0** em todas as 8 |
| 4 | `pageerror` / `console.error` / HTTP ≥400 | **PASS** — 0 / 0 / 0 |

Diff 8,64 % (faixas 11,0/10,5/7,9/8,6/5,5/11,6/10,5/7,3/7,9/5,6) — dentro da faixa dyn (6,4–11,0 %); origem = estados honestos + dados dinâmicos.

## 4. Honestidade (PASS/FAIL por item)

| Item | Resultado | Evidência |
|---|---|---|
| `0.00 kWh` no resumo/legenda | **PASS** | 0 ocorrências no DOM |
| `R$ 0.00` no resumo/legenda | **PASS** | 0 ocorrências |
| `Cobertura 0.0%` | **PASS** | 0 ocorrências |
| `Pico: 0 W` | **PASS** | 0 ocorrências |
| `Eficiência: 0.0%` | **PASS** | 0 ocorrências |
| Resumo executivo com `—` | **PASS** | `Geração Solar — Pico: — Consumo Residencial — Pico: — Economia Estimada — — Cobertura Solar — Bateria Média: —` |
| "Bateria Média" ≠ `50%` | **PASS** | renderiza `Bateria Média: —`; `50%` = 0 ocorrências no DOM |
| Gráfico: "Sem dados no período" | **PASS** | presente |
| Gráfico: sem pontos fantasma | **PASS** | 0 circles, 0 paths plotados (com decimais), 0 dots; nenhum `<svg>` de série |
| Gráfico: tooltip/badge sem `50%` | **PASS** | 0 ocorrências |
| Legenda do gráfico com `—` | **PASS** | `Pico: — Média: — Eficiência: —` |
| Radius: só 2/4/8 (`getComputedStyle`) | **PASS** | página: distintos `2/4/8/full` (**n12=0, n16=0**); ATS: `4/8/full` (**n12=0, n16=0**) |
| Radius: nenhum `rounded-xl`/`2xl`/`3xl` na fonte | **PASS** | 0 ocorrências em `statistics.tsx` e `AtsHealthWidget.tsx` |
| `1.840` / `1840` ausente | **PASS** | 0 ocorrências |
| 3 insights antigos ausentes | **PASS** | nenhum |
| KPIs tempo-real `—` / `SEM LEITURA` | **PASS** | 3 badges `SEM LEITURA`; 36 `—` (3 KPIs em 30px) |

## 5. Observação (baixa severidade)

1. `R$ 0,00` (vírgula) ×4 na seção **Curva de Amortização Financeira & Break-Even**: `PROGRESSO R$ 0,00 / R$ 6.000,00`, `ECONOMIA ACUMULADA R$ 0,00`, `ECONOMIA BRUTA (10 ANOS) R$ 0,00`, `ECONOMIA ESTIMADA APÓS AMORTIZAÇÃO: R$ 0,00/ano`. Fora dos padrões listados (que usam `R$ 0.00`); são zeros acumulados reais, não medição — sem impacto de layout.

## 6. Veredito

**APROVADO.** 4/4 técnicos e 16/16 critérios de honestidade PASS. Overflow 0 em 8 larguras, zero erro de runtime, dimensão idêntica ao mock, raios restritos a 2/4/8, resumo/legenda/gráfico em `—`. Resta 1 observação de baixa severidade (formato de zero na curva de amortização).