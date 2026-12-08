# LAUDO DE QA — RE-SELO **AMENDADO** "estático → dinâmico" (telas 02/04/05/06/07/08)

**Auditor:** Certifier (Analista de QA) · **Data:** 2026-12-02
**Contexto:** a série 01–08 já foi certificada pixel-perfect. Esta rodada trocou a **ORIGEM dos dados** (estático → dinâmico) para eliminar fachada. Por decisão do Maestro, a certificação é **AMENDADA**: **estrutura/geometria/tokens permanecem intactos**; o **conteúdo agora é dinâmico/honesto e PODE divergir do mock** (sem número inventado).
**Método:** re-execução independente (Playwright/Chromium dSF=2, sessão autenticada, `POST /api/settings` com `totalCapexBrl:6000` + creds EcoFlow *dummy*) + diff NumPy/Pillow (thr 24/canal) + `getComputedStyle`/`getBoundingClientRect` + varredura anti-fachada no DOM. Mocks: `docs/stitch/0N-*.png` (decodificados: 02 `1280×1190` · 04 `1280×1390` · 05 `1280×1759` · 06 `1280×1770` · 07 `1280×1652` · 08 `1280×1024`).
**Fora do escopo desta rodada:** 01 Login e 03 Estatísticas (não tocadas) — mantêm o selo anterior.

## 0. Trilha de revisão (hash + mtime)

| Arquivo | sha256 (12) | mtime (UTC) | len | E2EGuardian §1.1 |
| :-- | :-- | :-- | --: | :-- |
| `src/pages/index.tsx` | **`9d2ca1e28abb`** | 2026-12-02T13:03:18Z | 99032 | = idêntico |
| `src/pages/automations.tsx` | **`af2eed6025e7`** | 2026-12-02T13:25:25Z | 51739 | ⚠️ E2E tinha `a60cdc33d1ca` (pós-fix) |
| `src/pages/devices.tsx` | **`950895eed7a2`** | 2026-12-02T13:04:58Z | 92284 | = idêntico |
| `src/pages/settings.tsx` | **`3d8da92b508c`** | 2026-12-02T12:45:00Z | 80678 | = idêntico |
| `src/pages/profile.tsx` | **`4e89c67d6159`** | 2026-12-02T12:45:54Z | 81047 | = idêntico |
| `src/pages/kiosk.tsx` | **`517432bda162`** | 2026-12-02T13:25:18Z | 40580 | ⚠️ E2E tinha `b6e54e23c668` (pós-fix) |
| `src/components/Layout.tsx` | `8963916b3f14` | 2026-12-02T05:38:11Z | 14994 | = idêntico |

> **04 e 08 foram corrigidas APÓS a captura do E2EGuardian** (obs. de baixa severidade). Meu laudo incide sobre as revisões **`af2eed6025e7`** e **`517432bda162`**. As demais conferem com o relatório do E2E.

## 1. Placar — RE-SELO AMENDADO

| Tela | Arquivo | Diff **medido** | E2E | Δ | Overflow 360→1920 | `pageerror` | Estrutura | **SELO AMENDADO** |
| :-- | :-- | --: | --: | :-: | :-- | :-: | :-- | :-: |
| **02 Painel** | index.tsx | **10,96 %** | 10,94 | +0,02 | **0** (8/8) | 0 | header 65 / main 3674 / footer 53 · grids 4/3 col · 5×44 px | ✅ **RE-EMITIDO** |
| **04 Automações** | automations.tsx | **6,50 %** | 6,48* | +0,02 | **0** (8/8) | 0 | header 65 / main 1655 / footer 53 · grids 2 col | ✅ **RE-EMITIDO** |
| **05 Dispositivos** | devices.tsx | **6,38 %** | 6,37 | +0,01 | **0** (8/8) | 0 | header 65 / main 2818 / footer 53 · grids 4/3 col | ✅ **RE-EMITIDO** |
| **06 Configurações** | settings.tsx | **8,52 %** | 8,80 | −0,28 | **0** (8/8) | 0 | header 65 / main 1994 / footer 53 · 12/4/3 col · cards 8 px · tiles 4 px | ✅ **RE-EMITIDO** |
| **07 Perfil** | profile.tsx | **7,24 %** | 7,10 | +0,14 | **0** (8/8) | 0 | header 65 / main 1587 / footer 53 · grids 2/4/2/2 | ✅ **RE-EMITIDO** |
| **08 Kiosk** | kiosk.tsx | **8,62 %** | 8,79* | −0,17 | **0** (8/8, **inclui 1920**) | 0 | header **177** / main **523** / footer **245** · grid **3 col 395/395/395** · gauge r=82 | ✅ **RE-EMITIDO** |

\* E2E mediu antes das correções de 04/08. Reprodução independente dentro de ±0,02 pp (02/04/05); 06 (−0,28) e 07 (+0,14) variam só por conteúdo dinâmico (status EcoFlow, datas). **Nenhuma tela apresentou quebra.**

## 2. Por que o diff varia (intencional, não quebra)

| Tela | vs selo anterior | Explicação |
| :-- | :-- | :-- |
| 02 | 11,97 → **10,96 %** | conteúdo dinâmico honesto (`—` para telemetria desconhecida, `R$ 0,00` reais) |
| 04 | 6,50 → **6,50 %** | praticamente idêntico; histerese persistida |
| 05 | 6,39 → **6,38 %** | idêntico (fallbacks fabricados removidos) |
| 06 | 7,42 → **8,52 %** **(+1,10)** | diagnóstico EcoFlow ao vivo (`FALHA • accessKey is invalid` vs mock `CONECTADA • PING 64MS`), datas/timer/amortização dinâmicos |
| 07 | 7,26 → **7,24 %** | idêntico; sessões reais (`Nenhuma outra sessão ativa.`) |
| 08 | 7,90 → **8,62 %** **(+0,72)** | gauge/SOC `—` (sem leitura) e **tile "Eficiência MPPT" removido** (§5) |

Só 06 e 08 sobem, ambos por **estado honesto** — não por geometria. As demais ficam estáveis ou caem.

## 3. Verificações transversais

1. **Overflow X = 0** — `canScrollX=false`, `scrollWidth==innerWidth` nas **6 telas** em **360 / 390 / 430 / 768 / 1024 / 1280 / 1440 / 1920** (kiosk inclusive em 1920). Elementos além da viewport = **blobs decorativos `blur-3xl` clipados** (`beyond` 1, kiosk 2).
2. **`pageerror` = 0** em todas as telas. Console: um único `400 (Bad Request)` em **02 / 04 / 08** = `GET /api/weather/forecast` com `lat/long null` (**documentado**, conta sem localização); **05 / 06 / 07 = console limpo**.
3. **Tokens M3** resolvidos (`headline-*`, `body-*`, `label-caps`, `caption`, `telemetry-*`); **nenhuma classe de token inexistente**. `radius`: 06 → cards **8 px ×15** + tiles **4 px ×71**; 08 → 24px ×3 (cards) + 8px/4px pontuais; mantidos.
4. **Cromo global inviolado:** `Layout.tsx 8963916b3f14` → header **65 px** em todas as telas 02–07; kiosk `header 177` (standalone).

## 4. ANTI-FACHADA — nenhuma "fachada" ✅

- **Placeholder único `"—"`:** varredura do `innerText` em 6 telas → **`"--"` = 0** e **`"--:--"` = 0** em TODAS. Só `—` (em-dash) aparece (emDash: 02=19 · 04=2 · 05=13 · 06=3 · 07=1 · 08=18).
- **Os 2 apontamentos do E2E — corrigidos e reconfirmados em captura NOVA:**
  - **04:** `Nascer:` / `Pôr:` já **não** usam `--:--`; ambos renderizam `—` (hash `af2eed6025e7`). ✅
  - **08:** números gigantes = **`["—","—","—"]`** (não `"0 W"`) quando `totalReadingsCount===0`; **0 ocorrência de `0 W`** no kiosk (hash `517432bda162`). ✅
- **Os zeros remanescentes são REAIS** (não fabricados), verificados no contexto do DOM:
  - 02: `0 W` = faixa de escala (`0 W … 70% (1680W) … 90% (2160W)`) e **simulador vazio** (`Carga Total Simulada: 0 W` / `Cenário Simulado 0 W — Selecione cargas`); `0.0%` = `Desgaste Acumulado: 0.0%` (ATS sem ciclos). **Nenhum** em slot de telemetria.
  - 05: `0%` = gauge `— NOMINAL`; `0 / 10.000 comutações` (real); `92.5%` **rotulado** `Eficiência AC (premissa): 92.5%`. ✅
  - 06: `R$ 0,00` reais (conta nova), inputs `#energy-cost`/`#total-capex` com **`R$` prefixado** (2/2).
- Estados honestos observados: 05 `aguardando telemetria`/`premissa`; 06 `Handshake API V2: FALHA — accessKey is invalid`; 07 `Nenhuma outra sessão ativa.` (sem literais `MacBook Pro`/`Chrome 124`/`Kiosk Local`); 08 `Sem histórico`/`sem leitura`.

## 5. Kiosk — invariantes estruturais (foco do Maestro)

- `main` continua **`grid grid-cols-1 lg:grid-cols-3`** → **395 / 395 / 395** (mock 394,66). ✅
- **Gauge:** `r=82` (C = 2πr = **515,2**); ticks `stroke-dasharray="2 300"` com offsets **−257 (50 %)** e **−437 (85 %)**; arco `"0.0 515.2"` (SOC desconhecido → `—`). ✅
- Números gigantes: **112 px / 88 px / 112 px** JBM 900 → **`—`** (honesto).
- **Tile "Eficiência MPPT" REMOVIDO** e **`W/m²` retirado** (campos `mpptEfficiencyPct`/`powerPerSquareMeter` sempre `null` na API EcoFlow) — INTENCIONAL. Os sub-grids agora usam os rótulos do mock: `Acumulado Hoje` / `Balanço Líquido` / `Consumo Diário` / `Autonomia Estimada` (corrige a divergência que apontei no selo anterior da tela 08).
- Faixa de extras WIP **após** o canvas do mock (`bodyH` 1162 vs 1024) — fora da área comparada.

## 6. Divergências INTENCIONAIS (não são defeito)

Telemetria data-driven vazia (`—` / `Sem histórico` / `sem leitura` / `aguardando telemetria`) · relógio e data reais · ícones **lucide** × Material Symbols · faixa de **extras WIP** após o mock · badge de dev **"N"** do Next · **kiosk sem o tile "Eficiência MPPT"** · zeros e percentuais **reais** (§4).

## 7. Ressalvas e pendências (NÃO bloqueantes)

- **R1 — Kiosk `totalReadingsCount` (24 h):** se houver apenas *snapshot* ao vivo, o kiosk mostra `—`. *Upgrade:* a API poderia expor `hasLiveSnapshot` para exibir a leitura pontual em vez de `—`.
- **R2 — `index.tsx` com paleta/hex legados PRE-EXISTENTES:** `index.tsx` tem **312** usos de classes de paleta legada (`slate/emerald/…`) + 32 hex; o **DOM do Painel** tem **214** (`Layout.tsx` tem 10 + 54 hex; os demais arquivos têm **0**). **Decisão:** o RE-SELO **NÃO** carrega a claim "0 hex legado" — a palette legada do Painel/cromo é **pré-existente a esta rodada** e fica como **ressalva de escopo** (não impede o selo, que é sobre origem-dos-dados + integridade estrutural).
- **R3 — `font-caption`/família sem tamanho no Painel:** 02 → **44** elementos (via regex amplo; E2E contou 18) aplicam token de família **sem** token de tamanho (resolvendo tamanho herdado/explícito) — é o **próprio padrão do Stitch** (mock ~17); 04–08 = **0**. Cosmético.
- **R4 — Contrato de telemetria ainda `null`** para eficiência/consumo/autonomia até haver amostras (mesma natureza da R1 da tela 08 anterior). *Upgrade:* expor os campos no contrato de telemetria.
- **R5 — Micropaleta legada em componentes compartilhados** (`BatteryHealthWidget.tsx` → `bg-emerald-950`/`text-emerald-300`) aparece nos **extras WIP** do Kiosk (fora da região comparada); os arquivos de página 04–08 têm 0 legado. Pré-existente.
- **N6** — badge de dev do Next ("N") soma pixels; recapturar em `next build && next start`.

## 8. SELO AMENDADO

| Escopo | Veredito |
| :-- | :-- |
| Overflow X = 0 (360→1920, 6 telas) | ✅ |
| Estrutura/geometria preservada (header/main/footer, grids, kiosk 3 col) | ✅ |
| Gauge r=82 · ticks −257/−437 · números 112/88/112 (kiosk) | ✅ |
| Tokens M3/radius (06 cards 8 px / tiles 4 px) | ✅ |
| Anti-fachada: `"--"`/`"--:--"` = 0 · placeholder único `—` | ✅ |
| 2 apontamentos E2E (04 `—`; kiosk sem `0 W`) | ✅ corrigidos e reconfirmados |
| `pageerror` = 0 | ✅ |
| **RE-SELO AMENDADO — TELAS 02/04/05/06/07/08** | ✅ **EMITIDO** |

**Ressalva de escopo (mantida):** Stitch é **desktop-only**. Desktop certificado contra o mock com conteúdo **dinâmico/honesto** declarado; **Tablet e Mobile** certificados por **integridade responsiva** (zero overflow em 360–1440, grids colapsando, gauge/números preservados). Ressalvas R1–R5 e N6 **não bloqueiam**. **01 Login e 03 Estatísticas permanecem com o selo anterior (não tocadas).**

## 9. Evidências desta auditoria
- `dyn-{02-painel,04-automations,05-devices,06-settings,07-profile,08-kiosk}-desktop-qa.png` — capturas 1280×mockH @2x nas revisões do §0.
- Comparação contra: `dyn-RELATORIO.md` (E2EGuardian) e os selos anteriores `0N-*-LAUDO-QA.md`.
