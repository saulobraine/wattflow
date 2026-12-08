# LAUDO DE QA / SELO — TELA 05 (DISPOSITIVOS / HARDWARE) — PÓS-FIX

**Auditor:** Certifier (Analista de QA) · **Data:** 2026-12-02
**Referência:** `docs/stitch/05-devices.png` (JSON+base64 → 2560×3518 @2x = **1280×1759**) + `05-devices.html`
**Método:** re-execução independente (Playwright/Chromium dSF=2, sessão autenticada, `POST /api/settings` com `totalCapexBrl: 6000` + credenciais EcoFlow *fake*) + diff NumPy/Pillow (thr 24/canal em 9.006.080 px) + `getComputedStyle`/`getBoundingClientRect` no DOM.

## 0. Trilha de revisão (hash + mtime)

| Arquivo | sha256 (12) | mtime (UTC) | len |
| :-- | :-- | :-- | --: |
| `src/pages/devices.tsx` | **`3569899c500f`** | 2026-12-02T07:59:39Z | 88903 |
| `src/components/Layout.tsx` | `8963916b3f14` | 2026-12-02T05:38:11Z | 14994 |
| `src/pages/index.tsx` | `bae2610dc916` | 2026-12-02T04:41:20Z | 98230 |

O `05-devices-RELATORIO.md` §0 registra `devices.tsx cc64dc436bc8` (07:34:22Z) — é a revisão **pré-fix** (residual de letter-spacing/KPI 166 px). Este laudo refere-se à **`3569899c500f`**.

## 1. Os 4 pontos do fix — todos CONFIRMADOS ✅

| # | Correção | Medição independente |
| :-: | :-- | :-- |
| 1 | 5 cards principais `rounded-[8px]` | `borderTopLeftRadius = **8px**` em todas as 5 `<section aria-label>` (BMS · ATS · Simulador · Calibração · Gerenciador) |
| 2 | Letter-spacing local no bloco BMS | `label-caps` agora `11px/14px JetBrains Mono w600 **ls 0,55px**` (= mock). **KPI row = 156 px** (era 166) e `>80% após 3.500 ciclos (LFP Gen-3)` = **1 linha** (h 14 px, w 236) |
| 3 | a11y restaurada | `role="progressbar"` com `aria-label="Desgaste mecânico dos relés da ATS"` `aria-valuenow=0 min=0 max=100`; ícones com `aria-hidden="true"` (L633/1000/1140/1303/1442/1716) |
| 4 | Preset 4096 Wh | seletor fechado com **5 opções** idênticas ao mock: `RIVER 2 Pro (768) · DELTA 2 (1.024) · DELTA 2 Max (2.048) • Ativo · DELTA Pro (3.600) · DELTA Pro 3 (4.096)`; a opção extra "DELTA 2 Max + 1x Extra" só renderiza quando ativa |

## 2. Diff na revisão `3569899c500f` (2560×3518, thr 24/canal)

| Região | Faixa | **Medido** | E2EGuardian (pré-fix) |
| :-- | :-- | --: | --: |
| TOTAL | — | **6,39 %** | 8,31 % |
| header | y0–64 | 13,28 % | 12,72 % |
| h1 + cabeçalho | y64–232 | 6,46 % | 6,46 % |
| **BMS** | y232–1032 | **5,51 %** | 8,10 % |
| **ATS + Simulador** | y1032–1398 | **7,53 %** | 12,20 % |
| grade + rodapé | y1398–1759 | 5,93 % | 4,93 % |

O fix derrubou **BMS −2,59 pp** e **ATS+Simulador −4,67 pp** (as duas faixas afetadas pelo tracking) e o total −1,92 pp. A faixa mais alta é o **chrome global do header** (13,28 %) — logo externa quebrada do mock + ícones lucide + pill/usuário, já declarado nas Telas 01–04.

## 3. Overflow horizontal — ZERO ✅

`canScrollX = false`, `scrollWidth == innerWidth` em **360 / 390 / 430 / 768 / 1024 / 1280 / 1440**. O único elemento fora da viewport é o blob decorativo (`absolute -top-24 -right-24 …, overflow-hidden`) → não gera scroll.

## 4. Grids responsivos ✅

| Grid | <768 | 768 | ≥1024 |
| :-- | :-: | :-: | :-: |
| BMS KPIs (`sm:2 lg:4`) | 1 col (h 658) | 2 col (h 326) | **4 col (h 156)** |
| preset (`md:3`) | 1 col | **3 col** | 3 col |
| grade inferior (`lg:2`) | 1 col | 1 col | **2 col** (ATS/Sim 612+612) |

Gaps 16 / 24 / 12 / 10 / 8 px. Estrutura do mock preservada em desktop.

## 5. Sem drift estrutural ✅

- **Secção BMS:** run da borda-esquerda = REF **y171–1004** × IMPL **y172–1005** → Δ **1 px**. O deslocamento de ~11 px do pré-fix **desapareceu**.
- **Secção ATS/Sim:** topo REF y1036 × IMPL y1037 (Δ 1 px).
- **Colunas do KPI grid** (linha CSS y350): sequência de bordas **idêntica** nos dois — `16, 41, 328, 345, 631, 648, 935, 952, 1238, 1263`.
- Linhas horizontais longas (bordas de bloco) na região de referência (y≤1238) alinham dentro de **0–2 px** em REF×IMPL.

## 6. Fontes (DOM @1280) — batem com o mock ✅

| Token | Medido | Mock |
| :-- | :-- | :-- |
| h1 | `22px/28px` **Inter** w700 ls −0,55px | idêntico ✅ |
| telemetry-xl | `30px/36px` **JetBrains Mono** w700 ls −0,9px | idêntico ✅ |
| label-caps | `11px/14px` **JetBrains Mono** w600 **ls 0,55px** | idêntico ✅ (era 0,88 no pré-fix) |

## 7. Divergências INTENCIONAIS (não são defeito)

Valores data-driven: capacidade **2.048 Wh (DELTA 2 Max)** vs 768 Wh (RIVER 2 Pro); autonomia **25h16min** vs 9h28min; fadiga ATS **0 / 10.000 (0 %)** vs 149 / 1,49 %; reserva útil 1.228,8 vs 460,8 Wh; preset ativo DELTA 2 Max; alerta/corte térmico 42/48 vs 45/50 · ícones lucide × Material Symbols · microcopy caps (`EXCELENTE INTEGRIDADE MECÂNICA` × Title Case) · seções **WIP fora do mock** (Calibração & Teste ATS, Gerenciador de Aparelhos — `bodyH` 2962 vs 1759) · badge circular **"N"** do dev do Next · chrome/rodapé.

## 8. Nits não-bloqueantes

- **N6:** badge de dev do Next ("N") entra nas capturas e soma pixels; recapturar em `next build && next start` (`devIndicators:false`).
- **N7:** 1 de 38 `<svg>` do conteúdo sem `aria-hidden`/`<title>` (a11y — melhoria residual).
- **N8:** microcopy em caps × Title Case (mesma observação das Telas 03/04).

## 9. SELO

| Escopo | Veredito |
| :-- | :-- |
| radius dos 5 cards = 8 px | ✅ |
| KPI row 156 px + `>80%…` em 1 linha | ✅ |
| a11y (progressbar + aria-hidden) | ✅ |
| preset 4096 Wh no seletor fechado | ✅ |
| Fontes (h1 / telemetry-xl / label-caps) | ✅ batem com o mock |
| Drift estrutural | ✅ nenhum (bordas em 1 px) |
| Overflow X 360→1440 | ✅ zero |
| **SELO PIXEL-PERFECT — TELA 05** | ✅ **EMITIDO** |

**Ressalva de escopo:** o projeto Stitch é **desktop-only**. Desktop certificado contra o mock com as divergências intencionais declaradas; **Tablet e Mobile** certificados por integridade responsiva (zero overflow, colapso 4→2→1 col do KPI grid e 3→1 do preset, gutters 8–24 px), pois não existe referência 1:1. Nits N6/N7/N8 não bloqueiam.

## Evidências desta auditoria
- `05-devices-desktop-qa.png` — captura 1280×1759 @2x na revisão `3569899c500f`.
- `05-devices-cmpQA-{BMS,ATS-sim,cabecalho}.png` — mock (topo) × impl (base).
