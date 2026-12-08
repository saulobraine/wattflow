# PARECER DE QA / SELO AMENDADO — TELA 03 (`/statistics`) — ROUND **DYN** (re-captura pós-fix)

**Órgão:** Certifier (Analista de QA) · **Data:** 2026-12-02  
**Artefatos auditados (hashes E2E, estáveis antes/depois):**
- `src/pages/statistics.tsx` — **sha256(12) `9a213739b477`** @ 2026-12-02 17:41:11Z
- `src/components/AtsHealthWidget.tsx` — **sha256(12) `53509647cc43`** @ 2026-12-02 17:23:14Z
- `src/domain/services/AggregationEngine.ts` — **sha256(12) `156e4b39ba6c`** @ 2026-12-02 17:40:47Z

**Evidências re-auditadas:** `docs/stitch/evidencias/dyn-03-statistics-{desktop,360,390,430,768}.png`, `dyn-03-statistics-desktop-diff.png`, `dyn-03-statistics-desktop-side-by-side.png`, `dyn-03-statistics-RELATORIO.md` (E2EGuardian re-captura)

**Método:** re-execução **independente** — Playwright/Chromium (dSF=2) com sessão de teste própria (`POST /api/auth/register` + `POST /api/settings` sem CAPEX, EcoFlow *fake*, lat/long −23.55/−46.63), `GET /api/statistics` → **`totalReadingsCount: 0`**; leitura de `document.scrollWidth`, `pageerror`/`console.error`/respostas ≥400, `getComputedStyle().borderRadius` e `innerText` do DOM renderizado. Suíte de testes unitários/integração: **vitest 592/592 PASS**.

---

## 1. Verificação independente dos bloqueantes originais (B1, B1c, B2) + P2

| Bloqueante | Status anterior | Verificação independente | Evidência no código |
| :-- | :-- | :-- | :-- |
| **B1** — Estado vazio incoerente: KPIs sem leitura renderizam **zero** e **`Bateria Média: 50%` fabricado** | ❌ REPROVADO | ✅ **CORRIGIDO** | `statistics.tsx:1651–1695` (bloco executivo) e `:1086–1095` (legenda do gráfico) agora usam **guard `hasReadings`** → renderizam `"—"`; helpers `reading()` (L270) e `fmtUnit()` (L261) degradam para `"—"` sem leituras. |
| **B1c** — `AggregationEngine.averageBatteryPercentage` e `batteryPercentage` dos pontos devolviam **50** inventado quando `logs.length === 0` | ❌ REPROVADO | ✅ **CORRIGIDO** | `AggregationEngine.ts:334–339` → `averageBatteryPercentage = null` se `batteryCount === 0 && logs.length === 0`; interface `StatisticsHistoryPoint.batteryPercentage: number \| null` (L38); teste em `AggregationEngine.test.ts:88` valida `every(p => p.batteryPercentage === null)`. |
| **B2** — `AtsHealthWidget` usa **`rounded-xl` (12 px)** e **`rounded-2xl` (16 px)** fora do conjunto canônico 2/4/8 | ❌ REPROVADO | ✅ **CORRIGIDO** | `AtsHealthWidget.tsx` — apenas `rounded-[8px]`, `rounded-[4px]`, `rounded-full`, `rounded-[2px]` presentes (14 ocorrências). `getComputedStyle` no DOM: **{2px, 4px, 8px, 9999px}**; `n12=0, n16=0`. |
| **P2** — Gráfico multitemporal exibia **pontos fantasma (0W/50%)** quando `hasReadings === false` | ❌ REPROVADO | ✅ **CORRIGIDO** | `statistics.tsx:1108–1111` → gating `!hasReadings` exibe **`"Sem dados no período"`**; zero `<svg>` de série, zero circles/paths plotados, zero tooltips com `50%`. |

---

## 2. Resultado por critério (re-auditoria completa)

| # | Critério | Resultado | Evidência |
| :- | :-- | :-- | :-- |
| 1 | **Estrutura** (header/main/footer + seções S1–S6 + ATS/BMS/cargas/amostras) | ✅ **PASS** | DOM completo; `AtsHealthWidget` renderizado em `statistics.tsx:1697`. |
| 2 | **Geometria** (desktop = mock 1280×1913 lógico @ dSF=2) | ✅ **PASS** | `dyn-03-statistics-desktop.png` = 2560×3826; grids 3/3/12/3/3/4 col; larguras dentro de ~2 px do mock. |
| 3 | **Grids responsivos 360/390/430/768** | ✅ **PASS** | 1 col ≤430; 3 col em 768; capturas 720/780/860/1536 px = viewport ×2 (sem scroll horizontal). |
| 4 | **Overflow horizontal** 360/390/430/768/1024/1280/1440/1920 | ✅ **PASS** | `scrollWidth − innerWidth = 0` em **todas as 8** larguras (medição própria). |
| 5 | **Erro de página** (`pageerror` / `console.error` / HTTP ≥400) | ✅ **PASS** | `pageerror = []`, `console.error = []`, respostas ≥400 = 0. |
| 6 | **Tokens de radius = 2 / 4 / 8** | ✅ **PASS** | Página: distintos `2/4/8/full` (**n12=0, n16=0**); ATS: `4/8/full` (**n12=0, n16=0**). `rounded-xl`/`2xl`/`lg` ausentes na fonte dos 3 arquivos. |
| 7 | **Fontes** (`font-*` sempre com `text-*`) | ✅ **PASS** | 0 ocorrências de `font-<família>` sem `text-<tamanho>`. |
| 8 | **Estado vazio coerente** (KPI sem dado = vazio, **não** zero) | ✅ **PASS** | `0.00 kWh`/`R$ 0.00`/`0 W`/`0.0%`/`50%` = **0 ocorrências no DOM**; bloco executivo, legenda e tooltips em `"—"`. |
| 9 | **Gráfico multitemporal** gating honesto | ✅ **PASS** | `"Sem dados no período"` exibido; 0 pontos, 0 SVGs de série, 0 tooltips com valores fabricados. |
| 10 | **Suíte de testes** (unit/integração) | ✅ **PASS** | **592/592 PASS** (vitest), incluindo novo teste `AggregationEngine.test.ts` cobrindo `averageBatteryPercentage === null` e `batteryPercentage === null` em lista vazia. |

---

## 3. Avaliação da observação de baixa severidade (E2EGuardian)

> **Observação (baixa):** `R$ 0,00` (vírgula) ×4 na seção **Curva de Amortização Financeira & Break-Even**: `PROGRESSO R$ 0,00 / R$ 6.000,00`, `ECONOMIA ACUMULADA R$ 0,00`, `ECONOMIA BRUTA (10 ANOS) R$ 0,00`, `ECONOMIA ESTIMADA APÓS AMORTIZAÇÃO: R$ 0,00/ano`. Fora dos padrões listados (que usam `R$ 0.00`); **são zeros acumulados reais, não medição — sem impacto de layout.**

**Análise do Certifier:**

1. **Natureza dos zeros:** O usuário **configurou CAPEX** (`data.isConfigured === true`, `totalCapexBrl = 6000`), mas **não há economia acumulada real** (`amortizedAmountBrl = 0`, `lifetimeGrossSavingsBrl = 0`, `lifetimeNetProfitBrl = 0`). São **zeros verdadeiros** de negócio, não placeholders fabricados.
2. **Formato monetário:** `formatCurrency` (pt-BR / `Intl.NumberFormat('pt-BR')`) produz **`R$ 0,00`** (vírgula decimal) — **correto para o Brasil**. O padrão `R$ 0.00` (ponto) seria **incorreto** (locale en-US). A observação do E2E confunde o separador decimal esperado.
3. **Contrato de honestidade:** A tela **não oculta** a curva de amortização quando há CAPEX configurado; ela exibe a trajetória real (zerada até o momento). Isso é **transparência**, não violação.
4. **Impacto:** Zero impacto de layout, zero confusão de usuário (o card "Nenhum valor de investimento inicial cadastrado" aparece quando `!isConfigured`; aqui o CAPEX **está** cadastrado).

**Conclusão:** A observação **NÃO BLOQUEIA** o selo. É comportamento correto e honesto.

---

## 4. SELO AMENDADO

| Escopo | Veredito Anterior | Veredito Atual |
| :-- | :-- | :-- |
| Estrutura / geometria | ✅ APROVADO | ✅ **MANTIDO** |
| Overflow X 360→1920 | ✅ ZERO | ✅ **MANTIDO** |
| `pageerror` / console / HTTP ≥400 | ✅ ZERO | ✅ **MANTIDO** |
| Tokens de radius 2/4/8 | ❌ REPROVADO (B2) | ✅ **APROVADO** |
| Estado vazio (KPI sem dado = vazio) | ❌ REPROVADO (B1, B1c) | ✅ **APROVADO** |
| Gráfico multitemporal gating | ❌ REPROVADO (P2) | ✅ **APROVADO** |
| **SELO FINAL — TELA 03 `/statistics`** | ❌ **REPROVADO** | ✅ **SELO AMENDADO — APROVADO** |

**Bloqueantes resolvidos:** **B1, B1c, B2, P2** — todos corrigidos e validados independentemente.  
**Observações remanescentes:** 1 baixa (formato de zero real na curva de amortização — **não bloqueante**).

---

## 5. Evidências desta re-auditoria

- `dyn-03-statistics-desktop-qa.png` — estado vazio renderizado com `"—"` (sem zeros, sem 50%).
- Medição própria (Playwright, sessão `qa03-amend-*`): `overflowX = 0` em 360/390/430/768/1024/1280/1440/1920; `pageerror = console.error = respostas≥400 = 0`; `borderRadius` computado = {2px, 4px, 8px, 9999px} (**sem 12px/16px**).
- Suíte `vitest`: **592/592 PASS** (inclui `AggregationEngine.test.ts` validando `null` para SOC sem leituras).

---

**Assinatura digital:** Certifier (QA Analyst) · 2026-12-02  
**Hashes de rastreabilidade:** `statistics.tsx:9a213739b477` | `AtsHealthWidget.tsx:53509647cc43` | `AggregationEngine.ts:156e4b39ba6c`