# Evidência visual 1:1 — Tela 06 (Configurações do Sistema) — **pós-fix**

Redesign Stitch · implementação `src/pages/settings.tsx` (PixelCraft)
Referência: `docs/stitch/06-settings.png` (2560×3540 @2x → **1280×1770** lógico) + `06-settings.html`
Método: Playwright (Chromium), cookie de sessão injetado, diff por pixel **thr 24/canal em 2560×3540** (9.062.400 px).

---

## 0. Trilha de revisão (hash verificado antes **e** depois da captura)

| Arquivo | sha256 (12) | mtime | Estado |
| :-- | :-- | :-- | :-- |
| `src/pages/settings.tsx` | `5cf59f99d7d5` | 08:34:37Z | **pós-fix** (capturado aqui) |
| `src/pages/settings.tsx` | `4c62be81bf49` | 08:22:31Z | pré-fix (captura anterior) |
| `src/components/Layout.tsx` | `8963916b3f14` | 05:38:11Z | inalterado |

Hash idêntico no início e no fim desta execução → capturas correspondem à revisão **`5cf59f99d7d5`**, sem churn. (Sessão autenticada reutilizada via cookie `wattflow_session`.)

## 1. Resultado do diff

| Métrica | Pós-fix | Pré-fix |
| :-- | :-- | :-- |
| **TOTAL** | **7,47 %** (677.396 px) | 7,48 % (677.548 px) |

Por região do mock (faixas lógicas ×2):

| Seção | Faixa | Pós-fix | Pré-fix |
| :-- | :-- | :-- | :-- |
| header (chrome global Layout) | y0–64 | 17,79 % | 17,79 % |
| h1 + cabeçalho do hero | y64–234 | 6,99 % | 6,99 % |
| S1 — EcoFlow Developer Open API | y234–526 | 5,82 % | 5,82 % |
| S2 + S3 — Notificação / Relatório | y526–951 | 7,01 % | 7,01 % |
| S4 — Alertas Críticos | y951–1401 | **7,66 %** | 7,69 % |
| S5 — Econômicos & CAPEX | y1401–1770 | **7,53 %** | 7,51 % |

O diff total ficou **praticamente estável (−0,01 pp)**, como esperado: as 4 correções são de **correção/a11y e micro-geometria** (prefixo monetário, cantos 8→4 px, aria na barra), não de realinhamento de layout. O resíduo continua concentrado nos valores **data-driven** e no chrome global.

## 2. Medidas pós-fix no DOM (1280)

| Item | Antes | **Pós-fix** | Mock |
| :-- | :-- | :-- | :-- |
| **Tarifa — prefixo `R$`** | ausente | **`R$` à esquerda do input** (`span x=60`, input x=48) + `/ kWh` à direita | `R$ 1,00 / kWh` |
| **CAPEX — prefixo `R$`** | sufixo `R$` à direita | **`R$` à esquerda do input** (`span x=365`, input x=353) | `R$ 6.000,00` |
| **Cards principais — radius** | 8 px | **8 px ×5** | `rounded-xl`=8 px |
| **Tiles internos do S5 — radius** | 8 px | **4 px ×4** | `rounded-lg`=4 px |
| **Barra de payback** | sem role | **`role="progressbar"` `aria-valuenow=83` `aria-valuemin=0` `aria-valuemax=100`** | — |
| **`<label for>` órfãos** | 1 (`target-payback`) | **0** | — |

- Inputs numéricos e estado preservados (`type="number"`, tarifa `1`, CAPEX `6000`).

## 3. Overflow horizontal — ZERO em 360–1440

| Largura | 360 | 390 | 430 | 768 | 1024 | 1280 | 1440 |
| :-- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| `scrollW` = viewport | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **`canScrollX`** | **false** | **false** | **false** | **false** | **false** | **false** | **false** |

- Único elemento além da viewport: blob decorativo `absolute -right-24 -top-24 w-80 h-80 bg-primary/5 blur-3xl`, clipado por `overflow-hidden` (`clipped=true`) → não gera scroll.

## 4. Bento 12-col e grids (inalterados)

| Largura | Bento | EcoFlow API (`md:12`) | 2-col (`md:2`) | S5 (`lg:4`) |
| :-- | :-- | :-- | :-- | :-- |
| 360 / 390 / 430 | 1 col | 1 col | 1 col | 1 col |
| 768 | 1 col | **12 col** | 2 col | 2 col |
| 1024 | 1 col | 12 col | 2 col | **4 col** |
| 1280 / 1440 | **12 col** | 12 col | 2 col | 4 col |

- Spans xl `12 / 8 / 4 / 12 / 12` com radius 8 px — 1:1 com o mock; colapso para 1 coluna abaixo de 1280 (igual ao mock `xl:grid-cols-12`).

## 5. Fontes vs mock

| Token | Mock | Impl |
| :-- | :-- | :-- |
| **h1** (`headline-xl`) | `Inter 32px/40px 600` ls −0,8 px | **idêntico** |
| **h2** (`headline-lg`) | `Inter 18px/24px 600` ls −0,45 px | **idêntico** |
| **label-caps** | `JetBrains Mono 11px/14px 600` ls 0,88 px | **idêntico** |
| **caption** | `Inter 11px/14px 400` | **idêntico** |

## 6. INTENCIONAIS vs DEFEITOS

**Intencionais (data-driven / por design):**
- Meta de Payback calculada: `36 meses` / Junho / 2027 / 83,33 % / R$ 5.000,00 vs mock 33 meses / Outubro 2026 / 13,08 % / R$ 784,50.
- Data de Instalação `06/01/2024` e formatação numérica dos campos (`1` vs `1,00`, `6000` vs `6.000,00`).
- Web Push "Bloqueado" (headless), "Detectado: —" (sem device).
- Ícones lucide; seção extra WIP *6. Tarifas Avançadas & Projeção* (`bodyH` 2096 vs 1770); badge de dev "N".
- Copy "Restaurar Padrões de Fábrica" mantido (o mock 06 fixa esse texto) — **ressalva de copy registrada**.

**Divergência de apresentação remanescente (não estrutural):**
- Data de Instalação em `<input type="date">` nativo (ícone de calendário) vs texto simples do mock; e separadores/decimais do mock (`1,00` / `6.000,00`) não replicados (input numérico).

**Defeitos de layout:** **nenhum.** As 4 correções foram verificadas no DOM (R$ prefixado nos 2 campos, tiles 4 px / cards 8 px, `role=progressbar` com aria-valuenow-min-max, 0 labels órfãos) e não houve regressão (overflow 0, bento e fontes intactos).

## 7. Artefatos (revisão `5cf59f99d7d5` — `docs/stitch/evidencias/`)

- `06-settings-desktop.png` (2560×3540), `-tablet.png`, `-mobile-360.png`, `-mobile-390.png`, `-mobile-430.png`
- `06-settings-montage-responsive.png`
- `06-settings-desktop-diff.png`, `06-settings-desktop-side-by-side.png`
- `06-settings-cmp-h1-cabecalho.png`, `-cmp-S1-EcoFlow.png`, `-cmp-S2-S3-notif.png`, `-cmp-S4-alertas.png`, `-cmp-S5-economicos.png`
