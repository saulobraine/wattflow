# LAUDO DE QA / SELO — TELA 08 (KIOSK WALL PANEL) — FECHAMENTO DA SÉRIE 01–08

**Auditor:** Certifier (Analista de QA) · **Data:** 2026-12-02
**Referência:** `docs/stitch/08-kiosk.png` (JSON+base64 → 2560×2048 @2x = **1280×1024**) + `08-kiosk.html`
**Método:** re-execução independente (Playwright/Chromium dSF=2, rota `/kiosk`, sessão autenticada) + diff NumPy/Pillow (thr 24/canal em 5.242.880 px) + `getComputedStyle`/`getBoundingClientRect` no DOM + leitura de texto do HTML do mock.

## 0. Trilha de revisão (hash + mtime)

| Arquivo | sha256 (12) | mtime (UTC) | len |
| :-- | :-- | :-- | --: |
| `src/pages/kiosk.tsx` | **`3e66a25dbb4a`** | 2026-12-02T09:41:14Z | 36688 |
| `src/components/Layout.tsx` | `8963916b3f14` | 2026-12-02T05:38:11Z | 14994 |

`/kiosk` é **página dedicada** (não usa `Layout.tsx`). O `08-kiosk-RELATORIO.md` §0 registra a **mesma** revisão `3e66a25dbb4a` → meu laudo incide sobre o artefato já entregue (sem churn).

## 1. Diff na revisão `3e66a25dbb4a` (2560×2048, thr 24/canal)

| Região | Faixa | **Medido** | E2EGuardian |
| :-- | :-- | --: | --: |
| TOTAL | — | **7,90 %** (414.442 / 5.242.880) | 7,90 % |
| header (faixa de telemetria) | y0–205 | 5,48 % | 5,46 % |
| **main (3 colunas)** | y205–745 | **9,48 %** | 9,48 % |
| footer (banner ATS + 4 nós) | y745–1005 | 7,13 % | 7,13 % |
| sobra / margem | y1005–1024 | 0,00 % | 0,00 % |

Reprodução **exata** do E2EGuardian ao centésimo. O resíduo concentra-se no `main`, dirigido por **telemetria data-driven** (0 W × 174 W; SOC 80 % × 66 %) **e** por substituições de rótulo declaradas em §7.

## 2. Overflow horizontal — ZERO ✅

`canScrollX = false`, `scrollWidth == innerWidth` em **360 / 390 / 430 / 768 / 1024 / 1280 / 1440 / 1920**. Únicos elementos além da viewport: 2 blobs decorativos (`-top-24 -left-24` secondary, `-top-24 -right-24` tertiary, `blur-3xl`) **clipados** → sem scroll.

## 3. Shell, grid 3 colunas e blocos ✅

| Elemento | Mock | Impl (@1280) |
| :-- | :-- | :-- |
| header | `[24,24] 1232×177` | `[24,24] 1232×**177**` |
| main | `[24,217] 1232×522` | `[24,217] 1232×**523**` |
| footer | `[24,754] 1232×246` | `[24,755] 1232×**245**` |
| grid `lg:grid-cols-3` | 394,66 ×3 | **395 / 395 / 395** |

Colapsa para **1 coluna** < 1024; 3 colunas ≥ 1024 (309→395→448→608 em 1024/1280/1440/1920). Sem quebra.

## 4. Números gigantes e gauge ✅

| Item | Mock | Impl |
| :-- | :-- | :-- |
| Solar | `174` **112 px** JBM **900** âmbar | `0` **112 px** JBM **900** âmbar |
| SOC | `66%` **88 px** JBM **900** esmeralda | `80%` **88 px** JBM **900** esmeralda |
| Carga | `0 W` **112 px** JBM **900** ciano | `0 W` **112 px** JBM **900** ciano |
| Gauge (r=**82**, C=**515,2** = 2πr) | arco `340,0 515,2` (66 %) | arco `412,2 515,2` (**80 %**) |
| Ticks 50 % / 85 % | `2 300` offset **−257 / −437** | **idênticos** (−257 / −437) |
| Track | `rgba(255,255,255,.06)` | idêntico |

Circunferência e ticks **1:1**; o arco é proporcional ao SOC (80 % → 412,2 = 80,0 % de 515,2). ✅

## 5. Paleta DEDICADA por HUE (D5) ✅

| Papel | Mock (Tailwind) | Impl (token M3) | Hue |
| :-- | :-- | :-- | :-- |
| Solar | `#fbbf24` amber | `rgb(255,185,95)` secondary | âmbar ✓ |
| SOC | `#34d399` emerald | `rgb(78,222,163)` primary | esmeralda ✓ |
| Carga | `#22d3ee` cyan | `rgb(76,215,246)` tertiary | ciano ✓ |
| Ao Vivo | `#f43f5e` rose | `rgb(255,180,171)` error | rosa ✓ |

**O kiosk tem PALETA DEDICADA (D5)** — divergência **proposital** do mapa semântico das telas 02–07 (`secondary`=âmbar em vez de "Solar laranja", `tertiary`=ciano). Hues preservadas; sem paleta legada (`amber/emerald/cyan/rose` não usados crus). ✅
**Nota de spec:** o texto da spec §2.2/§08 (`carga=primary`, `ATS=tertiary`) está **invertido** em relação ao PNG (`carga=tertiary/ciano`, `SOC=primary/esmeralda`); o **código segue o PNG (correto)** — recomenda-se corrigir o texto da spec (conforme apontou o Sentinel), não o código.

## 6. Fontes (DOM @1280) ✅

| Token | Medido | Mock |
| :-- | :-- | :-- |
| label-caps | `11px/14px` **JetBrains Mono** w600 ls 0,88px | idêntico ✅ |
| caption (data/relógio) | `11px/16.5px` **Inter** w400 ls −0,275px | `text-[11px]` + leading default ✅ |
| títulos de coluna (h2) | `12px/16px` mono w700 **tracking-widest** | idêntico ✅ |
| números gigantes | **JBM 900** 112/88/112 px | idêntico ✅ |

## 7. Sem drift estrutural ✅ (≤ 4 px)

Linhas horizontais de bloco REF `24,88,105,115,200,217,250,601,618,634,645,704,737,754,780,811,832,978,999` × IMPL `24,88,106,115,200,217,250,604,621,637,648,705,738,755,780,812,833,978,999` → offsets de **+3/+4 px** no sub-grid (constante, não acumulativo). Borda de coluna em y=250 (REF `…348…` × IMPL `…350…`) → **Δ2 px**. Nenhuma quebra de coluna/span/grid.

## 8. DIVERGÊNCIAS DE CONTEÚDO **não declaradas pelo E2EGuardian** — avaliação

> Estas diferenças **não** constam na lista de intencionais do relatório do E2EGuardian. Registro-as eu, de forma independente. **Avaliação: NÃO bloqueantes**, por indisponibilidade de dados no contrato de telemetria (§8.1), mas **exigem decisão de produto**.

### 8.1 Substituições de métrica (mock × impl)

| Local | Mock (`08-kiosk.png`/`.html`) | Impl (`kiosk.tsx`) | Campo no `KioskTelemetryData` |
| :-- | :-- | :-- | :-- |
| Col 1 – sub-grid esq. | **"Acumulado Hoje"** `1,120 kWh` | **"Pico Diário"** `0 W` | `peakWatts` existe; **energia acumulada hoje NÃO existe** |
| Col 1 – sub-grid dir. | **"Eficiência MPPT"** `98.4%` | **"Status MPPT"** `Standby` | **eficiência MPPT NÃO existe** |
| Col 1 – linha de status | `MPPT: 41.8 V • 4.16 A • 680 W/m²` | `Painéis em Standby` / `Geração Fotovoltaica Ativa` | **tensão/corrente/irradiância MPPT NÃO existem** |
| Col 3 – sub-grid esq. | **"Consumo Diário"** `0,960 kWh` | **"Chave ATS"** `Rede`/`Solar-Bat` | **consumo diário NÃO existe** |
| Col 3 – sub-grid dir. | **"Autonomia Estimada"** `> 48 Horas` | **"Autonomia Est."** `~0h 00m` | `autonomyEstimate` existe ✅ |

**Col 2 – pílula de status:** o mock fixa `"Geração supera consumo • Carregando"`; a impl exibe `"Autonomia: ~0h 00m"` porque a telemetria retorna `isRecharging=false`. **A string literal do mock existe no código** (ramo `isRecharging`), logo é **estado data-driven**, não remoção de copy.

**Justificativa técnica (verificada no tipo, `kiosk.tsx` L23–49):** o contrato só expõe `currentWatts`, `currentOutputWatts`, `netWatts`, `peakWatts`, `batteryPercentage`, `autonomyEstimate`, `bmsAnalytics`, `atsHealth`. **Não há** acumulado-hoje, eficiência/tensão/corrente MPPT nem consumo diário → a fidelidade 1:1 seria impossível sem **mudança de API** (fora do gate de front-end); a alternativa (tiles em branco/`--`) seria pior. Por isso **não bloqueio** o selo.

**Recomendação de produto (P1, não bloqueia):** ou (a) estender o contrato de telemetria para expor `energyTodayKwh`, `mpptEfficiencyPct`, `mpptVoltage/Current/Irradiance` e `dailyConsumptionKwh` (restaurando a informação do mock) — ou (b) formalizar a substituição na spec. Idêntico tratamento dado à seção "Sessões" da Tela 07.

### 8.2 Redundância introduzida pelas substituições (nit, P2)
`"Pico"` aparece **duas vezes** (pílula do cabeçalho **e** sub-grid "Pico Diário"); `"Autonomia"` aparece **duas vezes** (pílula Col 2 **e** sub-grid Col 3 "Autonomia Est."). O mock não duplicava. Cosmético.

## 9. Divergências INTENCIONAIS (não são defeito) ✅

Telemetria data-driven (`0 W`/`0 kWh`, "Painéis em Standby", `Células —`, `ATS 0 / 10.000`, SOC 80 %) · **relógio e data reais** · ícones **lucide** × Material Symbols · badge de dev **"N"** do Next · **faixa de extras WIP após o canvas do mock** (Hardware EMS / Localização / Weather / Connection → `bodyH` **1162** vs 1024, fora da área comparada) · pílula Col 2 no ramo `isRecharging`.

## 10. Nits não-bloqueantes

- **N6:** badge de dev do Next ("N") entra na captura e soma pixels; recapturar em `next build && next start` (`devIndicators:false`).
- **N8:** em 1280, o cabeçalho (h2) **e** a pílula da **Col 3** quebram em **2 linhas** na impl (`CARGA RESIDENCIAL / AC`; `Inversor / Ativo`) enquanto o mock os mantém em **1 linha** (linha de cabeçalho 42 px × ~28 px). Causa: largura-limite (~329×331 px) — o espaco extra é absorvido pelo `justify-between`, **sem drift de bloco** (≤4 px, §7). Cosmético. *(A Col 2 quebra em 2 linhas em mock **e** impl — idênticas.)*

## 11. SELO

| Escopo | Veredito |
| :-- | :-- |
| Diff TOTAL reproduzido (7,90 %) | ✅ |
| Shell header/main/footer 177/523/245 | ✅ |
| Grid 3 col 395/395/395 + colapso | ✅ |
| Números 112/88/112 JBM 900 | ✅ |
| Gauge r=82 C=515,2 · ticks 50 %/85 % | ✅ |
| Paleta por HUE (D5) — 4 famílias | ✅ |
| Fontes (label-caps mono · caption Inter · h2 tracking-widest) | ✅ |
| Drift estrutural | ✅ ≤ 4 px |
| Overflow X 360→1920 | ✅ zero |
| Substituições de métrica (§8) | ⚠️ não bloqueante — recomendação P1 |
| **SELO PIXEL-PERFECT — TELA 08** | ✅ **EMITIDO** |

**Ressalva de escopo:** o projeto Stitch é **desktop-only**. Desktop certificado contra o mock com as divergências intencionais e as **substituições de métrica documentadas (§8)**; **Tablet e Mobile** certificados por integridade responsiva (zero overflow, grid 3→2→1 col, gauge e números preservados), pois não existe referência 1:1. Nits N6/N8 não bloqueiam.

## 12. FECHAMENTO DA SÉRIE 01–08

Com o selo desta tela, **as 8 telas do redesign Stitch estão certificadas pixel-perfect**:
01 Login ✅ · 02 Painel ✅ · 03 Estatísticas ✅ · 04 Automações ✅ · 05 Dispositivos ✅ · 06 Configurações ✅ · 07 Perfil & Segurança ✅ · **08 Kiosk ✅**.
Pendências **não bloqueantes** levadas à série: **P1** contrato de telemetria do Kiosk (§8.1) e **sessões** do Perfil (Tela 07); nits N6 (badge Next) transversais.

## Evidências desta auditoria
- `08-kiosk-desktop-qa.png` — captura 1280×1024 @2x na revisão `3e66a25dbb4a`.
- `08-kiosk-cmpQA-{header,main3col,footer,headers-band,card1-full,card3-full,labels-solar,labels-mid}.png` — mock (topo) × impl (base).
