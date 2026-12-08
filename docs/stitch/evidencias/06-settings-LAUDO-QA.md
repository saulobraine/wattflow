# LAUDO DE QA / SELO — TELA 06 (CONFIGURAÇÕES) — PÓS-FIX

**Auditor:** Certifier (Analista de QA) · **Data:** 2026-12-02
**Referência:** `docs/stitch/06-settings.png` (JSON+base64 → 2560×3540 @2x = **1280×1770**) + `06-settings.html`
**Método:** re-execução independente (Playwright/Chromium dSF=2, sessão autenticada, `POST /api/settings` com `totalCapexBrl: 6000` + credenciais EcoFlow *fake*) + diff NumPy/Pillow (thr 24/canal em 9.062.400 px) + `getComputedStyle`/`getBoundingClientRect` no DOM.

## 0. Trilha de revisão (hash + mtime)

| Arquivo | sha256 (12) | mtime (UTC) | len |
| :-- | :-- | :-- | --: |
| `src/pages/settings.tsx` | **`5cf59f99d7d5`** | 2026-12-02T08:34:37Z | 77060 |
| `src/components/Layout.tsx` | `8963916b3f14` | 2026-12-02T05:38:11Z | 14994 |
| `src/pages/index.tsx` | `bae2610dc916` | 2026-12-02T04:41:20Z | 98230 |

O `06-settings-RELATORIO.md` §0 registra `settings.tsx 4c62be81bf49` (08:22:31Z) — é a revisão **pré-fix**. Este laudo refere-se à **`5cf59f99d7d5`**.

## 1. Os 4 pontos do fix — CONFIRMADOS ✅

| # | Correção | Medição independente |
| :-: | :-- | :-- |
| 1 | `R$` como **prefixo** | `#energy-cost` → irmão anterior = **`"R$"`**; `#total-capex` → irmão anterior = **`"R$"`**. (Antes o símbolo ficava só como sufixo no CAPEX e ausente na tarifa.) |
| 2 | Tiles internos **4 px** / cards **8 px** | DOM a 1280: **7 cards `rounded-[8px]`** (r 8 px) e **5 tiles `rounded-[4px]`** (r 4 px) — igual ao mock (`xl:8 / lg:4`) |
| 3 | a11y | `role="progressbar"` com `aria-label="Progresso de amortização do payback"`; `htmlFor` presente nos inputs (`ecoflow-*`, `telegram-*`, `whatsapp-*`, `daily-report-time`, `energy-cost`, `total-capex`) |
| 4 | copy "Restaurar Padrões de Fábrica" | mantido — **o mock fixa o texto** (`06-settings.html`); ressalva de copy registrada (§7) |

## 2. Diff na revisão `5cf59f99d7d5` (2560×3540, thr 24/canal)

| Região | Faixa | **Medido** | E2EGuardian (pré-fix) |
| :-- | :-- | --: | --: |
| TOTAL | — | **7,42 %** | 7,48 % |
| header (chrome) | y0–64 | 18,38 % | 17,79 % |
| h1 + hero | y64–234 | 6,99 % | 6,99 % |
| S1 — EcoFlow Open API | y234–526 | **5,71 %** | 5,82 % |
| S2 + S3 — Notificações / Relatório | y526–951 | 7,01 % | 7,01 % |
| S4 — Alertas Críticos | y951–1401 | 7,69 % | 7,69 % |
| S5 — Econômicos & CAPEX | y1401–1770 | **7,22 %** | 7,51 % |

O fix atuou exatamente onde devia: **S5 −0,29 pp** e **S1 −0,11 pp** (formatação de moeda / semântica de input). A faixa mais alta é o **chrome global do header** (18,38 %) — logo externa quebrada do mock + lucide + badge "N" + dados do usuário, declarado nas Telas 01–05.

## 3. Overflow horizontal — ZERO ✅

`canScrollX = false`, `scrollWidth == innerWidth` em **360 / 390 / 430 / 768 / 1024 / 1280 / 1440**. Único elemento além da viewport = blob decorativo `absolute -top-24 -right-24 … blur-3xl` **clipado** por ancestral `overflow-hidden` → não gera scroll.

## 4. Bento 12-col e grids internos ✅

- Bento `grid-cols-1 xl:grid-cols-12`: spans **12 / 8 / 4 / 12 / 12** com larguras **1248 / 825 / 403 / 1248 / 1248 px** — **idêntico ao mock** (bento 1248 px).
- EcoFlow API `md:12`; S2/S3 `md:2`; S5 `lg:4` (`cols=4`); gaps 20 px (bento) e 12 px (internos). Colapso 1 col < 1280 (tablet/mobile), 12-col ≥ 1280.

## 5. Fontes (DOM @1280) — batem com o mock ✅

| Token | Medido | Mock |
| :-- | :-- | :-- |
| h1 (`headline-xl`) | `32px/40px` **Inter** w600 ls −0,8px | idêntico ✅ |
| h2 (`headline-md`) | `18px/24px` **Inter** w600 ls −0,45px | idêntico ✅ |
| label-caps | `11px/14px` **JetBrains Mono** w600 **ls 0,88px** (44/45 elementos; 1 override local 0,275px) | idêntico ✅ |
| caption | `11px/14px` **Inter** w400 (19 elementos) | idêntico ✅ |

## 6. Sem drift estrutural ✅

- Topos das seções: mock `64/234/526/526/951/1401` × IMPL `65/235/529/529/947/1397` → drift **−4 a +3 px**.
- Linhas horizontais de bloco alinhadas dentro de **0–2 px** na faixa de referência (330/370/401/441/454/486/604/664/736/772/798/834/866/898/1000/1510/1550/1606/1662 × IMPL).
- Todas as 7 seções com `borderTopLeftRadius = 8px`.

## 7. Divergências INTENCIONAIS (não são defeito)

- **Meta de Payback** calculada: `36 meses` / **Dezembro / 2029** / `0,00 % amortizado` / `R$ 0,00` (conta nova, CAPEX 6000) vs mock `33 meses` / Outubro/2026 / 13,08 % / `R$ 784,50`.
- **Tarifa 0,92** (mock 1,00) e **CAPEX 6.000** (mock 6.000,00) — dado; Data de Instalação `12/02/2026` (mock 15/01/2024).
- **Web Push "Bloqueado"** (headless) e **"Detectado: —"** (sem device).
- **Ícones lucide** × Material Symbols · badge circular **"N"** do dev do Next.
- Seção extra **WIP** *6. Tarifas Avançadas & Projeção* (`bodyH` 2096 vs 1770) e 6º grid `lg:3`.
- **Ressalva de copy:** o rótulo "Restaurar Padrões de Fábrica" foi **mantido porque o mock fixa esse texto**; se o produto quiser "Restaurar Padrões", é decisão de copy (fora do escopo pixel).

## 8. Nits não-bloqueantes

- **N6:** badge de dev do Next ("N") entra nas capturas e soma pixels; recapturar em `next build && next start` (`devIndicators:false`).
- **N7:** 1 elemento `label-caps` com tracking local 0,275px (o token oficial é 0,88px) — cosmético.

## 9. SELO

| Escopo | Veredito |
| :-- | :-- |
| `R$` prefixado (tarifa + CAPEX) | ✅ |
| radii 4 px (tiles) / 8 px (cards) | ✅ 5 / 7 |
| a11y (progressbar + htmlFor) | ✅ |
| Fontes (h1 / h2 / label-caps / caption) | ✅ batem com o mock |
| Bento 12/8/4/12/12 + colapso | ✅ 1248/825/403/1248/1248 |
| Drift estrutural | ✅ nenhum (≤4 px) |
| Overflow X 360→1440 | ✅ zero |
| **SELO PIXEL-PERFECT — TELA 06** | ✅ **EMITIDO** |

**Ressalva de escopo:** o projeto Stitch é **desktop-only**. Desktop certificado contra o mock com as divergências intencionais declaradas; **Tablet e Mobile** certificados por integridade responsiva (zero overflow, bento 12→1 col, grids internos 4→2→1, gutters 12–20 px), pois não existe referência 1:1. Nits N6/N7 não bloqueiam.

## Evidências desta auditoria
- `06-settings-desktop-qa.png` — captura 1280×1770 @2x na revisão `5cf59f99d7d5`.
- `06-settings-cmpQA-{cabecalho,S1,S5}.png` — mock (topo) × impl (base).
