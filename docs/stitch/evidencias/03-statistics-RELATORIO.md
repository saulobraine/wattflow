# Evidência visual 1:1 — Tela 03 (Estatísticas) — **pós-fix tipográfico**

Redesign Stitch · implementação `src/pages/statistics.tsx`
Referência: `docs/stitch/03-statistics.png` (2560×3826 @2x → **1280×1913** lógico) + `03-statistics.html`
Método: Playwright (Chromium), cookie de sessão injetado, `POST /api/settings` com `totalCapexBrl: 6000`, diff por pixel **thr 24/canal em 2560×3826** (9.794.560 px).

---

## 0. Trilha de revisão (hash verificado antes **e** depois da captura)

| Arquivo | sha256 (12) | mtime | Estado |
| :-- | :-- | :-- | :-- |
| `src/pages/statistics.tsx` | `78f6d938e86e` | 06:38:16Z | **pós-fix** (capturado aqui) |
| `src/pages/statistics.tsx` | `ad78355cc6a7` | 06:17:45Z | pré-fix (captura anterior) |
| `src/components/Layout.tsx` | `8963916b3f14` | 05:38:11Z | inalterado |

Hash idêntico no início e no fim desta execução → as capturas correspondem exatamente à revisão **`78f6d938e86e`**, sem churn concorrente.

## 1. Resultado do diff

| Métrica | Pós-fix | Pré-fix |
| :-- | :-- | :-- |
| **TOTAL** | **8,21 %** (804.059 px) | 8,32 % (814.729 px) |

Por região do mock (faixas lógicas ×2):

| Seção | Faixa | Pós-fix | Pré-fix |
| :-- | :-- | :-- | :-- |
| header | y0–64 | 15,34 % | 15,27 % |
| S1 Balanço Energético | y64–180 | 9,13 % | 9,13 % |
| S2 Potência Instantânea | y180–408 | 9,33 % | 9,33 % |
| S3 Gasto & Balanço Acumulado | y408–614 | 7,09 % | 7,09 % |
| S4 Economia Financeira Real | y614–860 | 8,29 % | 8,29 % |
| S5 Curva Multitemporal | y860–1386 | **8,18 %** | 8,30 % |
| S6 Amortização/Break-even | y1386–1913 | **7,09 %** | 7,37 % |

O ganho concentra-se em **S5 (−0,12 pp) e S6 (−0,28 pp)** — exatamente as seções com eixo/legenda do gráfico. O header é chrome global compartilhado (ver §4) e o corpo fica em 7–9,3 %, dominado por conteúdo data-driven (0 W / 0 kWh no ambiente sem telemetria vs valores de exemplo do mock).

## 2. Overflow horizontal — ZERO em 360–1440

`documentElement.scrollWidth > clientWidth` medido em 7 larguras (thumb/touch em ≤430):

| Largura | 360 | 390 | 430 | 768 | 1024 | 1280 | 1440 |
| :-- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| `scrollW` = viewport | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **`canScrollX`** | **false** | **false** | **false** | **false** | **false** | **false** | **false** |

- Os únicos elementos que ultrapassam a viewport são 1–3 `<div>` **decorativos** (`absolute -right-8 -bottom-8 w-32 h-32`, blobs `bg-primary/secondary/tertiary`), contidos por `overflow-hidden` do card → **não geram scroll**. Bug dos tooltips do gráfico: **sanado** (tooltips usam `left-0 / right-0 / left-1/2` com `overflow-x-clip` no container).

## 3. Grids responsivos

| Largura | S1 (balanço) | Legenda gráfico | Grid do gráfico |
| :-- | :-- | :-- | :-- |
| 360 / 390 / 430 | **1 col** (kidW 328/358/398) | 1 col | 1 col |
| 768 | **3 col** (kidW 237) | 2 col | 1 col |
| 1024 / 1280 / 1440 | **3 col** (kidW 323/408/461) | 4 col | **12 col** |

Geometria no desktop: grids 3/3/12/3/3/4 e colunas `408 / 408 / 262 / 397 / 294` vs mock `408 / 408 / 262 / 397 / 296` — dentro de 2 px.

## 4. Fontes vs mock — **defeito corrigido**

**Famílias** — REF: `Inter`, `JetBrains Mono`, `ui-monospace`, `Material Symbols Outlined` · IMPL: `Inter`, `JetBrains Mono`. As trocas `ui-monospace → JetBrains Mono` e `Material Symbols Outlined → lucide` são **intencionais**.

**Verificação do fix (DOM a 1280):**

| Alvo | Antes (pré-fix) | **Pós-fix** | Mock |
| :-- | :-- | :-- | :-- |
| `font-caption` sem `text-caption` no arquivo | 14 | **0** | — |
| Eixo Y (W) — `200 W` / `100 W` / `0 W` | 16 px/24 px | **11 px/14 px** | 10 px |
| Eixo horas — `00:00` / `23:45` / `Período consolidado` | 16 px | **11 px/14 px** | 11 px |
| Legenda — `Geração Solar` / `Consumo Residencial` / … | 16 px | **11 px/14 px** | 11 px |
| Tooltips `history-chart-tooltip` (96 no DOM) | 16 px | **11 px/14 px** (`text-caption` presente) | 11 px |

- ✅ **Corrigido**: `rg --pcre2 'font-caption(?![^\n]*text-caption)' src/pages/statistics.tsx` → **sem ocorrências**.
- ✅ Eixo/legenda/tooltip renderizam **11 px/14 px** (mock 10–11 px; o eixo Y fica em 11 px vs 10 px, resíduo de 1 px dentro da granularidade do token).
- Divergências cosméticas remanescentes (intencionais/sem impacto): letter-spacing 0,88→0,55 px em 4 rótulos, `v2.4 Pro` 11→10 px, `Ao Vivo` sem tracking, nav `Inter 12/400 → 11/500` (chrome global, já atestado na Tela 02).

## 5. INTENCIONAIS vs DEFEITOS

**Intencionais (fora de escopo / por design):**
- Valores data-driven zerados no ambiente sem telemetria (`0 W` / `0 kWh`) vs valores de exemplo do mock.
- Ícones lucide (inclusive os da nav e o `Monitor` do kiosk) em vez de Material Symbols.
- Chrome global (`Layout.tsx`): nav `Inter 11/500` e folga de largura.
- Seções **extras fora do mock**: `AtsHealthWidget`, previsão solar, BMS, cargas, amostras 30 min e resumo executivo (`bodyH` 4171 vs 1913 do mock).
- Artefatos do mock (asset de logo externo, ligaduras).

**Defeitos:** **nenhum.** O defeito tipográfico (§4) foi corrigido e revalidado; sem defeito estrutural de layout.

## 6. Artefatos (todos na revisão `78f6d938e86e` — `docs/stitch/evidencias/`)

- `03-statistics-desktop.png` (1280×1913 @2x = 2560×3826), `-tablet.png` (768), `-mobile-360.png`, `-mobile-390.png`, `-mobile-430.png`
- `03-statistics-montage-responsive.png` (desktop/tablet/360/390/430)
- `03-statistics-desktop-diff.png`, `03-statistics-desktop-side-by-side.png`
- `03-statistics-cmp-S1-S3.png`, `-cmp-S4-economia.png`, `-cmp-S5-curva.png`, `-cmp-S6-amortizacao.png` (mock em cima × impl embaixo)
