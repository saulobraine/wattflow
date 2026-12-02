# Evidências "estático → dinâmico" — 6 telas (02/04/05/06/07/08)

**Autor:** E2EGuardian (Testes E2E & Regressão)
**Data:** 2026-12-02
**Servidor:** um único `next dev` em `http://localhost:3000` (HTTP 200). Nenhum outro processo foi iniciado.
**Git:** intocado (nenhum commit/staging). Somente arquivos de evidência criados em `docs/stitch/evidencias/`.

---

## 1. Metodologia

| Item | Definição |
| :--- | :--- |
| Desktop | screenshot **viewport** (não full-page) na **dimensão lógica do mock** × `deviceScaleFactor: 2` ⇒ pixels idênticos ao mock (ex.: 02 → 2560×2380) |
| Breakpoints | `768` / `360` / `390` / `430` (full-page, dsf 2) |
| Overflow | `document.documentElement.scrollWidth − window.innerWidth` em `360/390/430/768/1024/1280/1440/1920` |
| Diff | comparação 1:1 mock × impl, `max(|ΔR|,|ΔG|,|ΔB|) > 24` (limiar 24/255) |
| AUTH | cookie `wattflow_session` (conta de teste via `POST /api/auth/register`); `/api/settings` já **configurado** com credenciais EcoFlow dummy (regra exige Access Key/Secret/Serial) |
| Erros | `pageerror` + `console.error` + respostas HTTP ≥ 400 |

**Dimensões lógicas dos mocks** (IHDR/2): 02 `1280×1190`, 04 `1280×1390`, 05 `1280×1759`, 06 `1280×1770`, 07 `1280×1652`, 08 `1280×1024`.

**Chrome global:** todas as telas (exceto Kiosk) usam `src/components/Layout.tsx`; Kiosk é standalone.

### 1.1 Atestação de código (hash + mtime idênticos ANTES e DEPOIS da captura)

| Arquivo | `sha256` (12) | mtime UTC | bytes |
| :--- | :--- | :--- | ---: |
| `src/pages/index.tsx` | `9d2ca1e28abb` | 2026-12-02 13:03:18Z | 99032 |
| `src/pages/automations.tsx` | `a60cdc33d1ca` | 2026-12-02 12:44:16Z | 51682 |
| `src/pages/devices.tsx` | `950895eed7a2` | 2026-12-02 13:04:58Z | 92284 |
| `src/pages/settings.tsx` | `3d8da92b508c` | 2026-12-02 12:45:00Z | 80680 |
| `src/pages/profile.tsx` | `4e89c67d6159` | 2026-12-02 12:45:54Z | 81047 |
| `src/pages/kiosk.tsx` | `b6e54e23c668` | 2026-12-02 13:04:50Z | 39933 |
| `src/components/Layout.tsx` | `8963916b3f14` | 2026-12-02 05:38:11Z | 14994 |

> Hashes recalculados após a captura: **inalterados** ⇒ a evidência refere-se exatamente a este código.

---

## 2. Placar consolidado

| Tela | Diff vs mock | Overflow 360…1920 | Estrutura | Regressão vs evidência anterior | Veredito |
| :--- | ---: | :--- | :--- | ---: | :--- |
| **02 Painel** | **10,94 %** | **0** (8/8) | header/main/footer + grids + 5 números gigantes 44px | 0,16 % | ✅ PASS |
| **04 Automações** | **6,48 %** | **0** (8/8) | header/main/footer | 0,00 % | ✅ PASS + obs. `--:--` |
| **05 Dispositivos** | **6,37 %** | **0** (8/8) | header/main/footer + grids 4/3 col | 0,84 % | ✅ PASS |
| **06 Configurações** | **8,80 %** | **0** (8/8) | header/main/footer + grids 12/4/3 col | 5,74 % | ✅ PASS |
| **07 Perfil** | **7,10 %** | **0** (8/8) | header/main/footer | 0,57 % | ✅ PASS |
| **08 Kiosk** | **8,79 %** | **0** (8/8) | header/main/footer + grid 3 col + gauge r=82 + 112px | 4,26 % | ✅ PASS + obs. `0 W` |

- **`pageerror` = 0 em todas as telas.**
- **`console.error`**: apenas `Failed to load resource: 400 (Bad Request)` em **02 / 04 / 08**, correspondente a `GET /api/weather/forecast`. O endpoint responde 400 **por design e de forma documentada** quando `latitude/longitude` são `null` (conta sem localização cadastrada) — é estado honesto, não defeito. 05/06/07: **zero** erros de console.
- **Diff distribuído** (bandas verticais 10% sem região 100 % divergente) ⇒ diferença é de **dados/texto**, não de bloco quebrado.

---

## 3. Verificações transversais

### 3.1 Overflow horizontal = 0
`scrollWidth == innerWidth` nas 6 telas em **360 / 390 / 430 / 768 / 1024 / 1280 / 1440 / 1920** (Kiosk inclusive em 1920, obrigatório).
Os únicos elementos que ultrapassam o viewport são **círculos decorativos de blur** (`absolute … blur-3xl … pointer-events-none`) **clipados por `overflow-hidden`** do container ⇒ não geram barra de rolagem (delta = 0).

### 3.2 Estrutura externa preservada
- **header / main / footer presentes** em todas as telas.
- **Kiosk** (`08`): header `177`, main `523`, footer `245`, **grid externa de 3 colunas** (`lg:grid-cols-3`) — igual ao mock.
- **Números gigantes**: 02 → 5× `44px` JetBrains Mono (`—%`, `—W`, `R$ 0,00`, `≤ 30%`, `≥ 90%`); 08 → `112px` (geração/carga) + SOC `88px`.
- **Gauge (08)**: `r=82` (C≈515,2), ticks `stroke-dasharray="2 300"` com offsets `-257` (50%) e `-437` (85%), arco `"0.0 515.2"`; hues amber/emerald/cyan/rose mantidos.
- **Tokens**: 04/05/06/07/08 → **0** elementos com token de família sem classe de tamanho. 02 → 18 elementos (família sem tamanho explícito, resolvendo 11–16px herdados) **contra 17 no próprio mock** ⇒ paridade com o Stitch, não regressão.
- **0 `font-X` sem `text-X` (classe inexistente)**: nenhum token usado fora do `tailwind.config.js`.

### 3.3 Estados honestos confirmados (dados dinâmicos, não defeito)
- **05**: `aguardando telemetria`, `premissa` (fallbacks fabricados removidos).
- **07**: `Nenhuma outra sessão ativa.` (1 sessão).
- **08**: `Sem histórico hoje`, `sem leitura`, `aguardando telemetria`; **sem tile "Eficiência MPPT"** (o mock tinha) e **sem `W/m²`**.
- **06**: EcoFlow **`API EM FALHA • ACCESSKEY IS INVALID`** (creds dummy rejeitadas pelo upstream) vs mock `API CONECTADA • PING 64MS` — caso emblemático de "diff sobe por estado honesto".
- **02**: `—` ×19 para telemetria desconhecida; `R$ 0,00`/`0.0% PAGO` são zeros **reais** (sem economia/ciclos); **nenhum `--` literal**.
- `--:--` (04) é o resultado do contrato `formatSolarTime(null) === "--:--"` (coberto por teste unitário) — ver Observações.

---

## 4. Por tela — detalhe

### 02 Painel (`/`)
- Diff **10,94 %** — bandas: `15,7 / 13,0 / 14,3 / 11,3 / 11,3 / 7,4 / 10,1 / 7,2 / 7,3 / 11,7` (distribuído).
- Estrutura: header 65 / main 3674 / footer 53; grade KPI 4 col + grades 3 col; pill "Ao Vivo"; 5 números gigantes 44px.
- Overflow 0 (360…1920). Regressão vs captura anterior aceita: **0,16 %** ⇒ tela inalterada; o delta vs mock é baseline intencional (valores do Stitch são estáticos).
- Evidências: `dyn-02-painel-desktop.png` · `-desktop-diff.png` · `-desktop-side-by-side.png` · `dyn-02-painel-{768,360,390,430}.png`.

### 04 Automações (`/automations`)
- Diff **6,48 %** (idêntico ao round anterior). Regressão vs anterior: **0,00 %**.
- Estrutura: header 65 / main 1655 / footer 53. Overflow 0 (8/8).
- Honesto: histerese persistida; sem `MPPT` de tile (a ocorrência é "Modulação MPPT & AC", rótulo de módulo).
- Evidências: `dyn-04-automations-desktop.png` · `-desktop-diff.png` · `-desktop-side-by-side.png` · `dyn-04-automations-{768,360,390,430}.png`.

### 05 Dispositivos (`/devices`)
- Diff **6,37 %** (idêntico ao anterior). Regressão: **0,84 %**.
- Estrutura: header 65 / main 2818 / footer 53; grades 4 col (KPI) + 3 col ×3. Overflow 0 (8/8).
- Evidências: `dyn-05-devices-desktop.png` · `-desktop-diff.png` · `-desktop-side-by-side.png` · `dyn-05-devices-{768,360,390,430}.png`.

### 06 Configurações (`/settings`)
- Diff **8,80 %** (bandas 4,4–12,3; distribuído). Regressão: 5,74 % (valores dinâmicos: status EcoFlow, datas, timer, amortização).
- Estrutura: header 65 / main 1994 / footer 53; grades 12 col + 4 col + 3 col; cards 8px / tiles 4px; `R$` prefixado. Overflow 0 (8/8).
- Nota: conteúdo impl (≈2136) é mais alto que o mock (1770) por seções dinâmicas ⇒ o desktop alinha a região superior; paridade estrutural verificada.
- Evidências: `dyn-06-settings-desktop.png` · `-desktop-diff.png` · `-desktop-side-by-side.png` · `dyn-06-settings-{768,360,390,430}.png`.

### 07 Perfil (`/profile`)
- Diff **7,10 %**. Regressão: **0,57 %**.
- Estrutura: header 65 / main 1530 / footer 53; botões `disabled`+`aria`+`title` sem dimming; progressbar 0–4.
- Honesto: `Nenhuma outra sessão ativa.` Overflow 0 (8/8).
- Evidências: `dyn-07-profile-desktop.png` · `-desktop-diff.png` · `-desktop-side-by-side.png` · `dyn-07-profile-{768,360,390,430}.png`.

### 08 Kiosk (`/kiosk`)
- Diff **8,79 %** — banda 4 (30–40 % vertical) = **19,6 %** (região do gauge SOC), restante 5–13 %; localizado e explicado por dado (mock "66 %" vs impl "—").
- Estrutura: header 177 / main 523 / footer 245; **grid externa 3 col**; gauge r=82 + ticks −257/−437; `0 W` 112px e SOC 88px.
- Sem tile **"Eficiência MPPT"** e sem **`W/m²`** (mock tinha ambos). Overflow 0 inclusive **1920**. Regressão: 4,26 %.
- Evidências: `dyn-08-kiosk-desktop.png` · `-desktop-diff.png` · `-desktop-side-by-side.png` · `dyn-08-kiosk-{768,360,390,430}.png`.

---

## 5. Observações (baixa severidade — **não** são quebra de layout)

1. **04 Automações — placeholder `--:--`**: `Nascer: --:--` / `Pôr: --:--` vêm de `formatSolarTime(null)` (contrato com teste unitário em `daylightOnlyAutomation.test.ts`). Diverge da diretriz "placeholder único `—`". O mock não possui esse bloco (é adição dinâmica). **Recomendação:** alinhar a `—` ou `Sem dados` quando `null`.
2. **08 Kiosk — `0 W` de proveniência**: os números gigantes de PV em `0 W` vêm de `GET /api/statistics`, que devolve `currentWatts: 0` com `totalReadingsCount: 0` (nenhuma leitura). O próprio `kiosk.tsx` documenta o contrato *"valores reais ou null (nunca inventados)"* e `GET /api/dashboard-status` devolve `null` ⇒ `—` para a mesma ausência. **Recomendação (1 linha):** quando `totalReadingsCount === 0`, a API/estatística deve devolver `null` para watts (o Kiosk já renderiza `—`). Não afeta layout nem overflow.

> Ambas as observações são de **fidelidade de dados/texto**, relevantes para o Certifier/ApexDev — **nenhum impacto** no veredito estrutural.

---

## 6. Veredito

**APROVADO.** Nas 6 telas, os diffs vs os mocks do Stitch sobem **exclusivamente** por **estados honestos e dados dinâmicos** (telemetria ausente → `—`, creds dummy recusadas pelo upstream, sessão única, sem histórico, etc.), com:
- **overflow horizontal = 0** em 360/390/430/768/1024/1280/1440/**1920**;
- **estrutura externa preservada** (header/main/footer, grids do mock, Kiosk 3 col, números gigantes, gauge, tokens);
- **`pageerror` = 0** e console limpo (exceto o 400 documentado de `/api/weather/forecast` por localização não configurada);
- **nenhuma quebra de layout**.

Restam **2 observações de baixa severidade** (item 5) para decisão do Certifier — `--:--` em 04 e proveniência de `0 W` em 08.
