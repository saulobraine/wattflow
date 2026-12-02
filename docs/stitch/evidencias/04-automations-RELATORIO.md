# Evidência visual 1:1 — Tela 04 (Automações)

Redesign Stitch · implementação `src/pages/automations.tsx` (PixelCraft)
Referência: `docs/stitch/04-automations.png` (2560×2780 @2x → **1280×1390** lógico) + `04-automations.html`
Método: Playwright (Chromium), cookie de sessão injetado, diff por pixel **thr 24/canal em 2560×2780** (7.116.800 px).

---

## 0. Trilha de revisão (hash verificado antes **e** depois da captura)

| Arquivo | sha256 (12) | mtime |
| :-- | :-- | :-- |
| `src/pages/automations.tsx` | `a354e3de1388` | 07:02:51Z |
| `src/components/Layout.tsx` | `8963916b3f14` | 05:38:11Z |

Hash idêntico no início e no fim da execução → as capturas correspondem exatamente a essas revisões, sem churn concorrente.

## 1. Resultado do diff

| Métrica | Valor |
| :-- | :-- |
| **TOTAL** | **6,48 %** (460.831 / 7.116.800 px) |

Por região do mock (faixas lógicas ×2):

| Seção | Faixa | Diff |
| :-- | :-- | :-- |
| header | y0–92 | 11,22 % |
| h1 / cabeçalho | y92–336 | 7,39 % |
| S1 — Limiares ATS (SOC) | y336–645 | 5,96 % |
| cards 2–3 | y645–991 | 5,60 % |
| cards 4–5 | y991–1323 | 6,41 % |
| rodapé | y1323–1390 | 3,85 % |

O header (chrome global) concentra o resíduo; as seções de conteúdo ficam entre **3,9 % e 7,4 %**, dominado por conteúdo data-driven e toggles OFF (ver §5).

## 2. Overflow horizontal — ZERO em 360–1440

`documentElement.scrollWidth > clientWidth` medido em 7 larguras:

| Largura | 360 | 390 | 430 | 768 | 1024 | 1280 | 1440 |
| :-- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| `scrollW` = viewport | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **`canScrollX`** | **false** | **false** | **false** | **false** | **false** | **false** | **false** |
| elementos além da viewport | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

## 3. Grids responsivos

| Largura | Sub-cards do Card 1 (`sm:grid-cols-2`) | Cards 2–5 (`xl:grid-cols-2`) |
| :-- | :-- | :-- |
| 360 / 390 / 430 | **1 col** (kidW 288/318/358) | 1 col |
| 768 / 1024 | **2 col** (kidW 342/470) | 1 col |
| 1280 / 1440 | **2 col** (kidW 281/321) | **2 col** (kidW 614/694) |

- Card 1: sub-cards lado a lado a partir de **768** ✓; colapsam para 1 coluna no mobile ✓.
- Cards 2–5: pareados só no breakpoint `xl` (**≥1280**) ✓, empilhados abaixo disso ✓.
- Geometria no desktop bate com o mock: grids `lg:grid-cols-2` y419/646, `sm:grid-cols-2` y756, `grid-cols-2` y1136 vs mock y418/645/755/1135 (offset ≤1 px); kidW 594/614/281/269 = mock.

## 4. Fontes vs mock

| Token | Mock | Impl |
| :-- | :-- | :-- |
| **h1** | `Inter 32px/40px 600` ls −0,8 px | **idêntico** |
| **label-caps** (eyebrows `MÓDULO 0x`) | `JetBrains Mono 11px/14px 600` ls 0,88 px | **idêntico** |
| **caption** | `Inter 11px/14px 400` | **idêntico** |
| h2 / h3 | `Inter 18px/24px 600` · `Inter 22px/28px 600` | **idênticos** |

- Substituições intencionais de família: `Material Symbols Outlined → lucide` (o mock estático usa Material Symbols).
- Divergências menores, sem impacto (seção extra + badges): `Inter 11px/13.75px 500`, `JetBrains Mono 10px/15px 600 ls 0.5` (`v2.4 PRO`), `JetBrains Mono 11px/16px 400 ls 0.55`.

## 5. INTENCIONAIS vs DEFEITOS

**Intencionais (data-driven / por design):**
- Valores ATS data-driven: `Ligar Saída AC 90 %` / `Desligar Saída AC 30 %` (mock 85 % / 50 %); janelas de ponta `05:30–08:30 PM` (mock 06:00–09:00 PM); `Piso Reservado 20 %` (mock 35 %).
- **Toggles dos cards 2–5 vêm OFF** em conta nova (o mock estático mostra ON). Captura adicional `04-automations-desktop-ativo.png` com todos ligados via UI para comparação 1:1 com o mock.
- Ícones lucide (inclusive os da nav).
- **Módulo 06 — Parâmetros Avançados & Integrações** (seção extra fora do mock; `bodyH` 1797 vs 1390).
- Badge circular "N" (indicador de dev do Next.js).

**Defeitos de layout:** **nenhum.** Geometria, grids, breakpoints, zero-overflow e os 3 tokens de fonte conferidos batem 1:1 com o mock.

## 6. Artefatos (revisão `a354e3de1388` — `docs/stitch/evidencias/`)

- `04-automations-desktop.png` (1280×1390 @2x = 2560×2780), `-tablet.png` (768), `-mobile-360.png`, `-mobile-390.png`, `-mobile-430.png`
- `04-automations-desktop-ativo.png` (todos os toggles ON — comparação 1:1 com o mock)
- `04-automations-montage-responsive.png` (desktop/tablet/360/390/430)
- `04-automations-desktop-diff.png`, `04-automations-desktop-side-by-side.png`
- `04-automations-cmp-cabecalho.png`, `-cmp-S1-ATS.png`, `-cmp-cards-2-3.png`, `-cmp-cards-4-5.png`, `-cmp-rodape.png` (mock em cima × impl embaixo)
