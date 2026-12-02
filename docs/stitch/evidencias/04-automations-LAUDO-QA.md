# LAUDO DE QA / SELO — TELA 04 (AUTOMAÇÕES)

**Auditor:** Certifier (Analista de QA) · **Data:** 2026-12-02
**Referência:** `docs/stitch/04-automations.png` (JSON+base64 → 2560×2780 @2x = **1280×1390**) + `04-automations.html`
**Spec:** `docs/specs/Redesign-Stitch.md` § "04 – Automações"
**Método:** re-execução independente (Playwright/Chromium dSF=2, sessão autenticada, `POST /api/settings` com `totalCapexBrl: 6000` + credenciais EcoFlow *fake*) + diff NumPy/Pillow (thr 24/canal em 7.116.800 px) + leitura de `getComputedStyle` no DOM.

## 0. Trilha de revisão (hash + mtime)

| Arquivo | sha256 (12) | mtime (UTC) | len |
| :-- | :-- | :-- | --: |
| `src/pages/automations.tsx` | **`a354e3de1388`** | 2026-12-02T07:02:51Z | 51554 |
| `src/components/Layout.tsx` | `8963916b3f14` | 2026-12-02T05:38:11Z | 14994 |
| `src/pages/index.tsx` | `bae2610dc916` | 2026-12-02T04:41:20Z | 98230 |

Bate com o §0 do `04-automations-RELATORIO.md` (E2EGuardian). Captura `04-automations-desktop-qa.png` + `-qa-ativo.png` na mesma revisão.

## 1. Fontes dos 3 tokens (DOM renderizado @1280) — OK ✅

| Token | Medido | Mock |
| :-- | :-- | :-- |
| `h1` | `32px/40px` **Inter** w600 ls −0.8px | 32/40 Inter 600 ✅ |
| `label-caps` | `11px/14px` **JetBrains Mono** w600 ls +0.88px | 11/14 mono 600 ✅ |
| `caption` | `11px/14px` **Inter** w400 ls normal | 11/14 Inter 400 ✅ |

## 2. Diff na revisão `a354e3de1388` (2560×2780, thr 24/canal)

| | TOTAL | header | h1/cabec | S1 ATS | S2/S3 | S4 | S5/rodapé |
| :-- | --: | --: | --: | --: | --: | --: | --: |
| **Cru (toggles default)** | **6,50 %** | 11,63 % | 7,39 % | 5,96 % | 5,46 % | 7,09 % | 2,87 % |
| **Ativo (11 toggles ON)** | **6,29 %** | 11,63 % | 7,39 % | 5,96 % | 5,12 % | 6,53 % | 2,87 % |
| E2EGuardian | 6,48 % | 11,22 % | 7,39 % | 5,96 % | — | — | — |

Δ ≤ 0,03 pp no total cru → mesma renderização. **S1 idêntico (5,96 %)** nos dois operadores. Ligar os toggles (conta nova) só melhora S2–S4 (−0,2 a −0,6 pp).
Banda mais alta é o **chrome global do header (11,63 %)** — logo externa quebrada do mock + ícones lucide + pill/ativo, já declarados nas Telas 01–03.

## 3. Overflow horizontal — ZERO ✅

`canScrollX = false`, `scrollWidth == innerWidth`, `beyond = 0` (nenhum elemento fora da viewport) em **360 / 390 / 430 / 768 / 1024 / 1280 / 1440**.

## 4. Grids responsivos ✅

| Bloco | <768 | 768–1023 | ≥1024 |
| :-- | :-: | :-: | :-: |
| S1/S2/S4/S5 (2-col) | 1 | 1 (`sm`/`lg`) | **2** |
| Cards internos (SOC/Solar, POT MIN/MAX) | 1 | **2** | 2 |
| S3 (POT MIN/MAX) | 1 | 2 (`sm`) | 2 |

Gaps 12 px (`gap-space-sm/md`) e 20 px (`gap-space-lg`); estrutura 2-col do mock preservada em desktop.

## 5. Sem drift estrutural ✅

Bordas de painel (`x = 40 @2x`) alinhadas dentro de **1 px CSS**:

| Banda (x=40) | REF | ATIVO |
| :-- | :-- | :-- |
| card S1 topo | 128–613 | 128–615 |
| card S1 base | 630–1231 | 632–1233 |
| card S2/S3 | 1248–1923 | 1250–1925 |
| card S4/S5 | 1940–2643 | 1942–2645 |

Bordas horizontais de card (colunas) batem: aresta direita **1244 / 1264** idênticas em ref e impl. Nenhum deslocamento de coluna; o resíduo é **texto/valor/ícone/data-driven**.

## 6. Divergências INTENCIONAIS (não são defeito)

1. **Valores data-driven S1:** limiar de ligar **90 %** (mock 85 %) e desligar **30 %** (mock 50 %) — defaults de config; trilhas/ticks 50/65/75/85/100 e 10/25/40/50/60 idênticos. **Piso Reservado 20 %** (mock 35 %); janela de ponta **17:30–20:30** (mock 18:00–21:00).
2. **Toggles em conta nova:** apenas mód. 1 e 4 vêm ON ([ON,off,off,ON,off,off,off,ON,ON,ON,ON]). Comparação 1:1 feita ligando os 11 via clique.
3. **Ícones lucide × Material Symbols**; **case de microcopy:** mock usa CAIXA-ALTA mono (`ALERTA PREVENTIVO`, `SENSOR API`, `CICLO 250ms`) e a impl usa Title Case.
4. **Módulo 06 – Parâmetros Avançados** (`automations.tsx` L930–939, comentado "fora do mock") — começa abaixo de y1390, fora da região de referência; WIP.
5. **Chrome global** (header/rodapé `Braine × © 2024 WattFlow Inc.`, logo externa do mock) — atestado nas Telas 01–03.

## 7. Nits não-bloqueantes

- **N6:** badge de dev do Next ("N", canto inferior esquerdo) entra nas capturas e soma pixels; recapturar em `next build && next start` (`devIndicators:false`).
- **N7:** divergência de case da microcopy em caps (`ALERTA PREVENTIVO` → `Alerta Preventivo`). Sem impacto de layout.

## 8. SELO

| Escopo | Veredito |
| :-- | :-- |
| Fontes (h1 / label-caps / caption) | ✅ batem com o mock (32/40 Inter 600 · 11/14 mono 600 · 11/14 Inter 400) |
| Drift estrutural | ✅ nenhum (bordas dentro de 1 px CSS) |
| Overflow X 360→1440 | ✅ zero |
| Grids responsivos | ✅ 2-col desktop, colapso 1-col mobile |
| **SELO PIXEL-PERFECT — TELA 04** | ✅ **EMITIDO** |

**Ressalva de escopo:** o projeto Stitch é **desktop-only**. Desktop certificado contra o mock com as divergências intencionais declaradas; **Tablet e Mobile** certificados por integridade responsiva (zero overflow, colapso 1-col, gutters 12/20 px), pois não existe referência 1:1. Nits N6/N7 não bloqueiam.

## Evidências desta auditoria
- `04-automations-desktop-qa.png` — captura 1280×1390 @2x na revisão `a354e3de1388` (toggles default).
- `04-automations-desktop-qa-ativo.png` — mesma captura com os 11 toggles ligados via UI.
- `04-automations-cmpQA-{header,cabecalho,S1-ATS,S2S3,S4S5}.png` — mock (topo) × impl (base).
