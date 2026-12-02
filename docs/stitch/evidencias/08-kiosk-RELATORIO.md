# Evidência visual 1:1 — Tela 08 (Kiosk Wall Panel — OLED)

Redesign Stitch · implementação `src/pages/kiosk.tsx` (PixelCraft) — página dedicada, **sem `Layout.tsx`**
Referência: `docs/stitch/08-kiosk.png` — **dimensões reais do PNG conferidas: 2560×2048** (= **1280×1024** lógico @2x) + `08-kiosk.html`
Método: Playwright (Chromium), cookie de sessão injetado, diff por pixel **thr 24/canal em 2560×2048** (5.242.880 px).

---

## 0. Trilha de revisão (hash verificado antes **e** depois da captura)

| Arquivo | sha256 (12) | mtime |
| :-- | :-- | :-- |
| `src/pages/kiosk.tsx` | `3e66a25dbb4a` | 09:41:14Z |

Hash idêntico no início e no fim da execução → capturas correspondem a essa revisão. (Não usa `Layout.tsx`. Sessão autenticada reutilizada via cookie `wattflow_session`.)

## 1. Resultado do diff

| Métrica | Valor |
| :-- | :-- |
| **TOTAL** | **7,90 %** (414.230 / 5.242.880 px) |

Por região do mock (faixas lógicas ×2):

| Seção | Faixa | Diff |
| :-- | :-- | :-- |
| header | y0–205 | 5,46 % |
| **main (3 colunas)** | y205–745 | **9,48 %** |
| footer (barra ATS + 4 sub-cards) | y745–1005 | 7,13 % |
| sobra / margem | y1005–1024 | 0,00 % |

O resíduo maior está no **main** — exatamente onde os números gigantes e o arco do gauge divergem por **telemetria data-driven** (0 W vs 174 W; 80 % vs 66 %).

## 2. Overflow horizontal — ZERO em 360–1920

| Largura | 360 | 390 | 430 | 768 | 1024 | 1280 | 1440 | **1920** |
| :-- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| `scrollW` = viewport | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **`canScrollX`** | **false** | **false** | **false** | **false** | **false** | **false** | **false** | **false** |

- Elementos além da viewport: 2 blobs **decorativos** (`absolute -top-24 -left-24 … bg-secondary` e `-top-24 -right-24 … bg-tertiary`, `blur-3xl`), ambos **clipados** (`clipped=true`) → sem scroll, inclusive em 1920.

## 3. Layout e grid 3 colunas (1:1)

| Elemento | Mock | Impl |
| :-- | :-- | :-- |
| **header** | `[24,24] 1232×177` | `[24,24] 1232×**177**` |
| **main** | `[24,217] 1232×522` | `[24,217] 1232×**523**` |
| **footer** | `[24,754] 1232×246` | `[24,755] 1232×**245**` |
| **grid 3 col** (`grid-cols-1 lg:grid-cols-3 gap-6`) | 394,66 / 394,66 / 394,66 | **395 / 395 / 395** |

- Grid colapsa para **1 coluna** abaixo de `lg` (360/390/430/768 = 1 col; kidW 328/358/398/736) e vira **3 col** ≥1024 (309→395→448→608 px em 1024/1280/1440/1920). Sem quebra de layout.

## 4. Números gigantes e gauge

| Item | Mock | Impl |
| :-- | :-- | :-- |
| **Número solar** | `174` **112 px** JetBrains Mono **900** amber | `0` **112 px** JetBrains Mono **900** amber |
| **SOC** | `66%` **88 px** JetBrains Mono 900 emerald | `80%` **88 px** JetBrains Mono 900 emerald |
| **Carga** | `0 W` **112 px** JetBrains Mono 900 cyan | `0 W` **112 px** JetBrains Mono 900 cyan |
| **Gauge (r=82, C=515,2)** | arco `340,0 515,2` (≈66 %) | arco `412,2 515,2` (≈80 %) |
| **Ticks** | `50 %` (dasharray `2 300`, offset −257) e `85 %` (−437) | **idênticos** (−257 / −437) |

- Circunferência (2πr = 515,2) e os dois ticks estão **1:1**; o arco é data-driven (proporcional ao SOC).

## 5. Paleta por HUE (mock × impl)

| Papel | Mock (Tailwind) | Impl (M3 token) | Hue |
| :-- | :-- | :-- | :-- |
| **Solar** | `#fbbf24` amberBright | `#ffb95f` (secondary) | âmbar ✓ |
| **SOC** | `#34d399` emeraldBright | `#4edea3` (primary) | esmeralda ✓ |
| **Carga** | `#22d3ee` cyanBright | `#4cd7f6` (tertiary) | ciano ✓ |
| **Ao Vivo** | `#f43f5e` rose | `#ffb4ab` (error) | rosa ✓ |

- As 4 hue famílias **batem visualmente** (confirmado no side-by-side); a impl usa os tokens M3 do app (levemente mais suaves que os hex Tailwind do mock). Ticks do gauge mantêm rose (50 %) e emerald (85 %).

## 6. INTENCIONAIS vs DEFEITOS

**Intencionais (data-driven / por design):**
- Telemetria sem ambiente → **0 W / 0 kWh**, "Painéis em Standby", chips `Células: —`, `ATS 0 / 10.000`, `SOH 100 %`, autonomia `~0h 00m`, gauge em 80 % (SOC da bateria) vs 66 % do mock.
- **Relógio e data reais** (`06:46:46`, "Quarta-feira, 02 de Dezembro de 2026").
- Ícones **lucide** (substituindo Material Symbols) e badge de dev "N".
- **Faixa de extras WIP após o canvas do mock** (Hardware EMS / Localização Geográfica / Weather / Connection) → `bodyH` **1162** vs 1024 (+138 px), fora da área comparada.

**Defeitos de layout:** **nenhum** estrutural — header/main/footer e o grid 3×395 batem, overflow 0 inclusive 1920, fontes 112/88 px corretas, hues e gauge/ticks conferidos.

## 7. Artefatos (revisão `3e66a25dbb4a` — `docs/stitch/evidencias/`)

- `08-kiosk-desktop.png` (2560×2048), `-tablet.png`, `-mobile-360.png`, `-mobile-390.png`, `-mobile-430.png`
- `08-kiosk-montage-responsive.png`
- `08-kiosk-desktop-diff.png`, `08-kiosk-desktop-side-by-side.png`
- `08-kiosk-cmp-header.png`, `-cmp-solar-SOC-carga.png`, `-cmp-footer.png`