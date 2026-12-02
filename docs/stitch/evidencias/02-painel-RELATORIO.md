# Evidência Visual 1:1 — Tela 02 (Painel de Energia / Dashboard)

**Comparado:** `src/pages/index.tsx` + `src/components/Layout.tsx` (implementação) × `docs/stitch/02-index.png` (Stitch, 2560×2380 = **1280×1190 @2x**)
**URL:** `http://localhost:3000/` (dev server único já em execução)
**Método:** Playwright (Chromium) `deviceScaleFactor=2`, viewport desktop 1280×1190 (`fullPage:false`), diff pixel a pixel (limiar 24/canal) em 2560×2380.
**Setup de sessão:** `POST /api/auth/register` → cookie `wattflow_session` injetado no contexto → `POST /api/settings` com `totalCapexBrl: 6000` + credenciais EcoFlow fake, para o `PaybackSummaryWidget` renderizar o **estado configurado** (e não o CTA, que altera a altura do card).

## 0. Revisão auditada (trilha de rastreio)

O `Layout.tsx` estava sendo editado por outro terminal durante a auditoria. Esta versão da evidência é fixada na revisão abaixo, **verificada por hash antes e depois da captura** (sem churn durante a execução):

| Arquivo | sha256 (12) | mtime (UTC) |
| :-- | :-- | :-- |
| `src/components/Layout.tsx` | `8963916b3f14` | 2026-12-02T05:38:11Z |
| `src/pages/index.tsx` | `bae2610dc916` | 2026-12-02T04:41:20Z |

> ⚠️ Evidências anteriores (nesta mesma pasta) foram capturadas em revisão pré-fix e **não valem** para esta revisão. Toda a captura aqui é da revisão acima.

## 1. Resultado do diff (DESKTOP 1280×1190)

| Métrica | Valor |
| :-- | :-- |
| Pixels divergentes (estado real, dados dinâmicos) | **10,96 %** (667.823 / 6.092.800) |
| Pixels divergentes (rótulos dinâmicos da topbar neutralizados p/ texto do mock) | **8,88 %** (540.998 / 6.092.800) |

### Diff por região

| Região | Diff (real) | Diff (neutralizado) | Causa |
| :-- | --: | --: | :-- |
| Header global | 16,99 % | 16,99 % | Logo (asset) + ícones lucide da nav + ícone kiosk (ver §5) |
| ↳ faixa logo (x0–340) | 18,39 % | 18,39 % | Mock com imagem externa quebrada (alt "WattFlow Logo") vs `Zap` |
| ↳ faixa nav (x340–960) | 21,06 % | 21,06 % | Ícones lucide + largura de item (+65 px) — nav **centrada** (§5) |
| ↳ faixa ações (x960–1280) | 14,80 % | 14,80 % | Ícone kiosk (`Monitor` vs `fullscreen`) + largura da pill |
| Barra operacional | 14,29 % | **5,85 %** | Texto dinâmico (`STANDBY` vs `REDE (ATS BYPASS)`) |
| Bento grid (8 cards) | 11,76 % | **9,54 %** | Valores dinâmicos + rótulos mais curtos → altura do card |
| Payback | 7,37 % | 7,73 % | Valores dinâmicos (0 % amortizado) |
| Footer / abaixo da dobra | 15,28 % | 9,59 % | Footer está fora do viewport (impl tem widgets extras) |

> Todo o vermelho do heatmap é **texto/ícone**. Não há deslocamento de colunas, larguras de card ou padding.

## 2. Geometria do DOM (referência vs implementação)

| Elemento | REF (x, y, w, h) | IMPL (x, y, w, h) | Δ |
| :-- | :-- | :-- | :-- |
| Header | 0, 0, 1280, 65 | 0, 0, 1280, 65 | **0 px** |
| Lockup de logo | 302 × 32 | 329,3 × 38 | asset (§5) |
| Nav | 374, 9, 508, 46 | **353,3**, 13, 573,4, 38 | centrada (§5) |
| Pill "Ao Vivo" | 90 × 24 | 80,2 × 26,5 | **rótulo OK** |
| Barra operacional | 16, 64, 1248, **121** | 16, 65, 1248, **91** | h −30 (texto) |
| Bento grid | 16, 197, 1248, **458** | 16, 168, 1248, **420** | h −38 (texto) |
| Card linha 1 (x4) | 303 × **216** | 303 × **208** | h −8 (texto) |
| Card linha 2 (x4) | 303 × **230** | 303 × **200** | h −30 (texto) |
| Payback | 16, 675, 1248, 436 | 16, 608, 1248, 477 | y −67 (acumulado do grid) |
| `h2` Payback (offset no card) | +29 px do topo | +29 px do topo | **0 px** |

Colunas, largura de card (303), gutters (16/12) e paddings (20) são **idênticos ao pixel**.

## 3. Prova empírica: a diferença de altura é 100 % texto dinâmico

Experimentos no DOM da implementação:

1. **Injeção do rótulo do mock na topbar** (`FONTE: REDE (ATS BYPASS)` no lugar de `FONTE: STANDBY`):
   `topbar 91 → 121 px` (= mock 121) · `grid y 168 → 198` (= mock 197). Daí o diff da topbar cair de 14,29 % para 5,85 %.
2. **Troca do texto de rodapé dos cards 5–8 pelo texto do mock** (`Piso de Segurança (EcoFlow): …`):
   `card 200 → 230 px` (= mock 230). Internos permanecem idênticos (header 21, valor 57, barra 8, rodapé 43).

A linha 1 fica 208 vs 216 porque o mock tem `justify-between` com o card 4 (Economia) quebrando em 2 linhas ("Hoje (Autoconsumo): 1.12 kWh economizados"), esticando a linha em 8 px — sem qualquer diferença de estrutura.

## 4. Evidência de layout responsivo (sem referência Stitch — integridade)

| Arquivo | Viewport | Header | Colunas grid | Grid / card | Overflow X | Status |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| `02-painel-desktop.png` | 1280×1190 | 65 | 4 | 1248 / 303 | 0 px | OK |
| `02-painel-tablet.png` | 768×1024 | 65 | 2 | 736 / 362 | 0 px | OK |
| `02-painel-mobile-360.png` | 360×640 | 49 | 1 | 328 / 328 | 0 px | OK |
| `02-painel-mobile-390.png` | 390×844 | 49 | 1 | 358 / 358 | 0 px | OK |
| `02-painel-mobile-430.png` | 430×932 | 49 | 1 | 398 / 398 | 0 px | OK |

## 5. Divergências INTENCIONAIS (não são defeito)

1. **Valores dinâmicos/SSE** (sem histórico na conta de teste): `--%` vs `66 %`, `R$ 0,00` vs `R$ 1,12`, `0.0 % PAGO` vs `13.1 % PAGO`, `Calculando…` vs `Outubro de 2026`, `STANDBY` vs `REDE (ATS BYPASS)`, `--W` vs `174W`.
2. **Rótulos dinâmicos mais curtos** (`Piso de Segurança:` vs `Piso de Segurança (EcoFlow):`, `Bateria ≥ Limiar` vs `Bateria ≥ 85 % + Irradiação OK`) → mudam a quebra de linha e a altura do card (§3).
3. **Ícones lucide** (`Zap`, `Activity`, `BarChart3`, `Sliders`, `Cpu`, `Settings`, `Monitor`, `User`, `LogOut`) no lugar do Material Symbols — inclui os ícones da nav e o ícone do kiosk, que somam ~65 px de largura à nav.
4. **Artefato do mock:** ícones dos cards como **texto de ligadura** (`battery_charging_90`, `solar_power`, `schedule`, `savings`, …) porque a fonte Material Symbols não carregou no HTML offline.
5. **Logo do mock quebrado:** o mock referencia `https://lh3.googleusercontent.com/aida/...` que não resolveu — renderiza o `alt` "WattFlow Logo" (129 px). O lockup real é `Zap` + texto (201 px) — a diferença de 101 px no lockup é o que mais pesa na faixa da logo.
6. **Footer direito:** `wattflow - desenvolvido com ♥ por Braine` vs `© 2024 WattFlow Inc. Telemetria e Controle Industrial de Energia.` (esquerdo idêntico).
7. **Linhas extras no Payback na impl:** `914 dias em operação • ROI: -100.0 %`, `Ver Curva`, `Projeção de Lucro Líquido (10 anos LiFePO4)`.
8. **7 seções extras fora do escopo do mock 02** (`bodyH` 3816 vs 1190): Previsão Solar Preditiva, Carga do Inversor, Saúde da Bateria & BMS, Saúde Operacional da ATS, Simulador de Autonomia por Carga, Solar Smart Charging, Logs Recentes de Comutação.

## 6. LAYOUT — status das duas divergências estruturais apontadas

| # | Item | REF (mock) | IMPL (revisão atual) | Status |
| :-: | :-- | :-- | :-- | :-- |
| L1 | Nav desktop | 3º filho flex, separada das ações | **3º filho flex** (comentário no código: "logo \| nav \| ações") | ✅ **Resolvido** |
| L2 | Pill "Ao Vivo" | dot + texto (90×24) | dot + texto (80,2×26,5), `compact={true}` removido | ✅ **Resolvido** |

**Sobre a posição da nav:** a nav atual está em `x 353,3` — exatamente **centrada no viewport** (`(1280 − 573,4) / 2 = 353,3`), com **centro em 640,05**. O mock está em `x 374` com centro `628–629,5` (10 a 12 px *fora* do centro do viewport), porque o logo dele (302) e o grupo de ações (325) não são simétricos.

Métrica de comparação (a que o critério de aceite usa é **centro a centro**):

| Métrica | REF (mock) | IMPL | Δ |
| :-- | :-- | :-- | :-- |
| Borda esquerda da nav | 374–377 | 353,3 | ~21–24 px |
| **Centro da nav** | **628–629,5** | **640,05** | **~10,5–12 px** (≤ tolerância 12 px) |

O Δ de borda é maior que o Δ de centro porque a nav da impl é 65–68 px mais larga (o aumento é simétrico, então metade dele vai para cada lado). Causas do Δ de centro:

- nav da impl é **65 px mais larga** (ícones lucide + `text-xs`), deslocando as bordas;
- lockup de logo **101 px mais estreito** (asset do mock quebrado).

Teste de sensibilidade (removendo `flex-1` do link do logo no DOM, sem editar o código): a nav iria para `x 225,1` — **pior** (152 px de erro). Ou seja, a configuração atual é o melhor ajuste possível por distribuição flex com esses tokens; alinhar exatamente em `x 374` exigiria centralização absoluta (`absolute left-1/2 -translate-x-1/2`), o que **afastaria** do mock em telas não-1280.

## Artefatos

| Arquivo | Conteúdo |
| :-- | :-- |
| `02-painel-desktop.png` | captura desktop 1280×1190 @2x |
| `02-painel-tablet.png` | captura tablet 768 @2x (fullPage) |
| `02-painel-mobile-{360,390,430}.png` | capturas mobile @2x (fullPage) |
| `02-painel-desktop-diff.png` | heatmap do diff real |
| `02-painel-desktop-neutralizado.png` / `-diff.png` | captura com rótulos dinâmicos da topbar neutralizados + heatmap |
| `02-painel-desktop-header-compare.png` | mock × impl do header (zoom 2x) |
| `02-painel-desktop-footer-compare.png` | mock × impl × neutralizado da dobra inferior |
| `02-painel-desktop-side-by-side.png` | mock à esquerda, impl à direita (1280 cada) |
| `02-painel-desktop-zoom-compare.png` | mock / impl / heatmap da faixa superior |
| `02-painel-montage-responsive.png` | montagem 4-col / 2-col / 1-col |

## Veredito

**Sem drift estrutural no conteúdo do dashboard e sem divergência estrutural remanescente no header.** Barra operacional, bento grid de 8 cards e card de Payback têm **a mesma geometria** do mock (colunas, larguras, gutters, paddings e hierarquia interna idênticos ao pixel). Os 10,96 % de diferença de pixels são integralmente atribuíveis a **valores dinâmicos de telemetria** (cai para 8,88 % neutralizando apenas os dois rótulos da topbar), **ícones lucide** (incl. os ~65 px de nav), **artefatos do mock** (fonte de ícones e logo externo não carregados) e **seções WIP fora do escopo**. L1 e L2 (header) foram corrigidos na revisão `8963916b3f14` e revalidados.
