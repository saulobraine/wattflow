# Evidência visual 1:1 — Tela 05 (Dispositivos / Hardware) — **pós-fix**

Redesign Stitch · implementação `src/pages/devices.tsx` (PixelCraft)
Referência: `docs/stitch/05-devices.png` (2560×3518 @2x → **1280×1759** lógico) + `05-devices.html`
Método: Playwright (Chromium), cookie de sessão injetado, diff por pixel **thr 24/canal em 2560×3518** (9.006.080 px).

---

## 0. Trilha de revisão (hash verificado antes **e** depois da captura)

| Arquivo | sha256 (12) | mtime | Estado |
| :-- | :-- | :-- | :-- |
| `src/pages/devices.tsx` | `3569899c500f` | 07:59:39Z | **pós-fix** (capturado aqui) |
| `src/pages/devices.tsx` | `cc64dc436bc8` | 07:34:22Z | pré-fix (captura anterior) |
| `src/components/Layout.tsx` | `8963916b3f14` | 05:38:11Z | inalterado |

Hash idêntico no início e no fim desta execução → capturas correspondem à revisão **`3569899c500f`**, sem churn.

## 1. Resultado do diff

| Métrica | Pós-fix | Pré-fix |
| :-- | :-- | :-- |
| **TOTAL** | **6,37 %** (573.588 px) | 8,31 % (748.799 px) |

Por região do mock (faixas lógicas ×2):

| Seção | Faixa | Pós-fix | Pré-fix |
| :-- | :-- | :-- | :-- |
| header | y0–64 | 12,71 % | 12,72 % |
| h1 + cabeçalho | y64–232 | 6,46 % | 6,46 % |
| BMS — Saúde da Bateria | y232–1032 | **5,51 %** | 8,10 % |
| ATS + Simulador de Autonomia | y1032–1398 | **7,53 %** | 12,20 % |
| grade inferior + rodapé | y1398–1759 | 5,93 % | 4,93 % |

Ganho concentrado onde o desalinhamento vertical existia: **ATS + Simulador −4,67 pp** e **BMS −2,59 pp** (o bloco voltou a alinhar com o mock).

## 2. Medidas pós-fix no DOM (1280)

| Item | Antes | **Pós-fix** | Mock |
| :-- | :-- | :-- | :-- |
| `border-radius` dos cards KPI | 12 px | **8 px** ×4 | — |
| Altura da linha de KPIs (BMS) | 166 px | **156 px** | 156 px |
| Box `>80% após 3.500 ciclos (LFP Gen-3)` | 38 px / 2 linhas | **24 px / 1 linha** | 25 px / 1 linha |
| `role="progressbar"` (fadiga ATS) | ausente | **presente** (`aria-valuenow=0`) | — |
| Ícones com `aria-hidden` | — | **51** | — |
| Opção de preset 4.096 Wh | ausente | **`DELTA Pro 3 (4.096 Wh)`** | presente |

## 3. Overflow horizontal — ZERO em 360–1440

| Largura | 360 | 390 | 430 | 768 | 1024 | 1280 | 1440 |
| :-- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| `scrollW` = viewport | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **`canScrollX`** | **false** | **false** | **false** | **false** | **false** | **false** | **false** |

- Único elemento além da viewport: blob **decorativo** (`absolute -top-24 -right-24 w-80 h-80`), contido por `overflow-hidden` → não gera scroll.

## 4. Grids responsivos (inalterados)

| Grid | 360 / 390 / 430 | 768 | 1024 / 1280 / 1440 |
| :-- | :-- | :-- | :-- |
| **BMS KPIs** (`sm:2 lg:4`) | 1 col | 2 col (339) | **4 col** (224/288/328) |
| **preset-config** (`md:3`) | 1 col | **3 col** (207) | **3 col** (289/375/428) |
| **grade inferior** (`lg:2`) | 1 col | 1 col (736) | **2 col** (484/612/692) |

## 5. Fontes vs mock

| Token | Mock | Impl |
| :-- | :-- | :-- |
| **h1** | `Inter 22px/28px 700` ls −0,55 px | **idêntico** |
| **telemetry-xl** | `JetBrains Mono 30px/36px 700` ls −0,9 px | **idêntico** |
| **label-caps** | `JetBrains Mono 11px/14px 600` | **idêntico** em tamanho/família/peso |

- O tracking do `label-caps` no bloco BMS agora usa `0,05em` local (igual ao mock) → o box `>80%…` cabe em 1 linha. Substituições de família: `Material Symbols → lucide`.

## 6. INTENCIONAIS vs DEFEITOS

**Intencionais (data-driven / por design):** capacidade 2.048 Wh (DELTA 2 Max) vs 768 Wh; autonomia 25h16min vs 9h28min; fadiga ATS 0/10.000 vs 149; SOH 100 %; reserva útil 1.228,8 vs 468,8 Wh; ícones lucide; seções WIP fora do mock (Calibração & Teste ATS, Gerenciador de Cargas; `bodyH` 2972 vs 1759); badge de dev "N".

**Defeitos de layout:** **nenhum.** As 4 correções foram verificadas (radius 8 px, KPI row 156 px, box em 1 linha, a11y restaurada, preset 4.096 Wh) e o diff recaiu de 8,31 % → 6,37 %.

## 7. Artefatos (revisão `3569899c500f` — `docs/stitch/evidencias/`)

- `05-devices-desktop.png` (2560×3518), `-tablet.png`, `-mobile-360.png`, `-mobile-390.png`, `-mobile-430.png`
- `05-devices-montage-responsive.png`
- `05-devices-desktop-diff.png`, `05-devices-desktop-side-by-side.png`
- `05-devices-cmp-h1-cabecalho.png`, `-cmp-BMS-KPIs.png`, `-cmp-BMS-limites.png`, `-cmp-ATS-simulador.png`, `-cmp-grade-rodape.png`
