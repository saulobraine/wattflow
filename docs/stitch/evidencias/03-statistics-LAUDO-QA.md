# LAUDO DE QA / SELO — TELA 03 (ESTATÍSTICAS) — PÓS-FIX TIPOGRÁFICO

**Auditor:** Certifier (Analista de QA) · **Data:** 2026-12-02
**Referência:** `docs/stitch/03-statistics.png` (JSON+base64 → 2560×3826 @2x = **1280×1913**) + `03-statistics.html`
**Método:** re-execução independente (Playwright/Chromium dSF=2, sessão autenticada, `POST /api/settings` com `totalCapexBrl: 6000` + credenciais EcoFlow *fake*) + diff NumPy/Pillow (thr 24/canal em 9.794.560 px) + leitura de `getComputedStyle` no DOM.

## 0. Trilha de revisão (hash + mtime)

| Arquivo | sha256 (12) | mtime (UTC) |
| :-- | :-- | :-- |
| `src/pages/statistics.tsx` | **`78f6d938e86e`** | 2026-12-02T06:38:16Z |
| `src/components/Layout.tsx` | `8963916b3f14` | 2026-12-02T05:38:11Z |
| `src/pages/index.tsx` | `bae2610dc916` | 2026-12-02T04:41:20Z |

A evidência `03-statistics-RELATORIO.md` §0 registra `statistics.tsx ad78355cc6a7` (06:17:45Z) — é a revisão **pré-fix** (defeito tipográfico aberto). Este laudo refere-se à `78f6d938e86e`.

## 1. Defeito tipográfico — SANADO ✅

- **Estático:** 35 ocorrências de `font-caption`; **0 sem o `text-caption` correspondente** (antes: 14).
- **DOM renderizado (1280):** eixo (`200 W` / `100 W` / `0 W`), legenda (`Geração Solar` / `Consumo Residencial` / `Economia Estimada` / `Cobertura Solar`), **tooltip** (`.history-chart-tooltip`), `Período consolidado` e rótulos de hora (`00:00`) → **todos `11px / 14px "JetBrains Mono" w400 ls normal`** (antes: 16px/24px).
- **Preservação do dado de autonomia:** L820–830 → `title="Autonomia estimada: …"` + `<span className="sr-only">` com `data.autonomyEstimate.formattedRuntime`, rótulo visível mantido binário. Visual do mock intacto. ✅

## 2. Diff na revisão `78f6d938e86e`

| | TOTAL | header | S1 | S2 | S3 | S4 | S5 | S6 |
| :-- | --: | --: | --: | --: | --: | --: | --: | --: |
| **Medido (Certifier)** | **8,23 %** | 15,85 % | 9,12 % | 9,33 % | 7,09 % | 8,29 % | 8,18 % | 7,09 % |
| E2EGuardian (pré-fix) | 8,32 % | 15,27 % | 9,13 % | 9,33 % | 7,09 % | 8,29 % | 8,30 % | 7,37 % |

**S1–S4 idênticos ao pré-fix (até 0,01 pp)** → prova de que a troca 16 px → 11 px **não deslocou nenhum layout** (os rótulos encolheram dentro de seus containers). S5/S6 variam 0,12/0,28 pp por conterem os rótulos do gráfico + estado de dados.
Banda mais alta do corpo (21,31 %) é o cabeçalho de **S4**: `TARIFA CONVENCIONAL R$ 1,00 × R$ 0,92`, `CARGA SOLAR ATIVA × DESCARGA ATIVA`, `R$ 145,20 × R$ 0,00` → **data-driven**.

**Nota de reprodutibilidade:** o `POST /api/settings` retorna **400** se o payload não incluir `ecoflowAccessKey` + `ecoflowAccessSecret` + `ecoflowSerialNumber` — sem eles o CAPEX não é gravado, o card S6 cai no *CTA/empty state* e o total medido sobe para 8,74 % (S6 8,96 %). Registrar no setup das próximas capturas.

## 3. Overflow horizontal — ZERO ✅

`canScrollX = false` e `scrollWidth == clientWidth` em **360 / 390 / 430 / 768 / 1024 / 1280 / 1440**.

## 4. Grids responsivos ✅

| Largura | S1 (balanço) | Gráfico | Legenda S4/S5 |
| :-- | :-- | :-- | :-- |
| 360 / 390 / 430 | 1 col | 1 col | 1 col |
| 768 | 3 col | 1 col | 2 col |
| 1024 / 1280 / 1440 | 3 col | 12 col | 4 col |

Gutters 12 px (`gap-space-md`) / 8 px nos blocos internos; `S1–S3` desktop 3/3/12 colunas — igual ao mock.

## 5. Sem drift estrutural ✅

Bordas de card iniciando em **x = 16 px** em referência e implementação; as larguras de coluna derivam do mesmo `grid-cols-3 / gap 12` sobre 1248 px de conteúdo (**408 px/coluna**, idêntico ao mock dentro de 2 px). O offset vertical acumulado do S6 (~90 px) é soma de alturas **data-driven** das seções acima, não de geometria.

## 6. Divergências intencionais (não são defeito)

Valores zerados no ambiente sem telemetria (`0 W` / `0 kWh` / `R$ 0,00`) · estado binário `CARGA SOLAR ATIVA × DESCARGA ATIVA` · tarifa `R$ 1,00 × R$ 0,92` · ícones lucide × Material Symbols · chrome global do header (atestado na Tela 02) · seções extras fora do mock (`bodyH` 4151 vs 1913) · artefatos do mock (logo externo, ligaduras) · rodapé `Braine × © 2024 WattFlow Inc.`.

## 7. Nits não-bloqueantes

- **N6 (novo achado):** o card de amortização (S6) da implementação traz uma **linha de legenda** (`Linha de Investimento (CAPEX)` / `Economia Real Acumulada` / `Projeção Futura (Inflação 6.5% a.a.)` / `Ponto de Break-Even`) e o hint `Passe o mouse ou toque para inspecionar os meses` — **0 ocorrências em `03-statistics.html`**. Elemento extra (não presente no mock), sem impacto em colunas/larguras. Remover ou manter é decisão de produto.
- **N7 (higiene de evidência):** o indicador de dev do Next (`N`, canto inferior esquerdo) aparece em todas as capturas e soma pixels no diff. Recapturar com `next build && next start` (ou `devIndicators: false`).

## 8. SELO

| Escopo | Veredito |
| :-- | :-- |
| Defeito tipográfico (14 rótulos a 16 px) | ✅ **SANADO** (11 px/14 px JetBrains Mono, 0 `font-caption` sem `text-caption`) |
| Drift estrutural | ✅ **nenhum** |
| Overflow X 360→1440 | ✅ **zero** |
| Grids S1/S4/S5 responsivos | ✅ **OK** |
| **SELO PIXEL-PERFECT — TELA 03** | ✅ **EMITIDO** |

**Ressalva de escopo:** o projeto Stitch é **desktop-only**. Desktop certificado contra o mock com as divergências intencionais declaradas; **Tablet e Mobile** certificados por integridade responsiva (zero overflow, grids 3→1 e 12→1 colunas, gutters 12/8 px), pois não existe referência 1:1. Nits N6/N7 não bloqueiam.

## Evidências desta auditoria
- `03-statistics-desktop-posfix.png` — captura 1280×1913 @2x na revisão `78f6d938e86e`.
- `03-statistics-cmpQA-chartfooter.png` — mock × impl (cabeçalho de S4; resíduo data-driven).
- `03-statistics-cmpQA-S6.png` — mock × impl da curva de amortização.
