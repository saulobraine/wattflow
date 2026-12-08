# Evidência Visual 1:1 — Tela 01 (Login)

**Comparado:** `src/pages/login.tsx` (implementação) × `docs/stitch/01-login.png` (Stitch, 2560×2048 = 1280×1024 @2x)
**Método:** Playwright (Chromium) em `http://127.0.0.1:3000/login`, `deviceScaleFactor=2`, viewport desktop 1280×1024. Diff pixel a pixel (limiar 24/canal) em 2560×2048.

## Resultado do diff (DESKTOP 1280×1024)

| Métrica | Valor |
| :-- | :-- |
| Pixels divergentes | **1,41 %** (74.127 / 5.242.880) |
| Diferença média/canal | 1,54 |
| Drift estrutural (posição/tamanho) | **0 px — geometria idêntica** |

### Diff por região

| Região | Diff | Causa |
| :-- | --: | :-- |
| Header (topbar) | 2,57 % | Intencional (`WATTFLOW GATEWAY` vs IP mock) + antialias de fonte |
| Logo + títulos | 1,70 % | Ícone lucide `Zap` (intencional) + antialias |
| Card de autenticação | 4,86 % | Placeholders (intencional) + ícones lucide + antialias de glifo |
| Status periféricos | **0,00 %** | Pixel-perfect |
| Footer global | 6,24 % | Texto direito "Braine" (intencional) |

> Todo o vermelho do heatmap é **texto/ícone**; contornos de card, inputs, botões, divisores e grid estão alinhados sem offset.

## Geometria do DOM (referência vs implementação) — idêntica ao pixel

| Elemento | x | y | w | h |
| :-- | --: | --: | --: | --: |
| Input e-mail | 449 | 451,3 | 382 | 42 |
| Input senha | 449 | 531,8 | 382 | 42 |
| Checkbox "Manter conectado" | 449 | 593,8 | 16 | 16 |
| Botão primário | 449 | 633,8 | 382 | 44 |
| Card (max-w 440, padding 28) | 420 | 346,3 | 440 | 476 |

## Breakpoints responsivos (sem referência Stitch — validação de integridade)

| Arquivo | Viewport | Card | Status |
| :-- | :-- | :-- | :-- |
| `01-login-tablet.png` | 768×1024 | 440×476, centralizado | OK |
| `01-login-mobile-360.png` | 360×640 | 328×524,5 (margem 16px) | OK, sem overflow |
| `01-login-mobile-390.png` | 390×844 | 358×501,5 | OK, sem overflow |
| `01-login-mobile-430.png` | 430×932 | 398×501,5 | OK, sem overflow |

## Divergências intencionais (não contabilizadas como defeito)

1. Header `WATTFLOW GATEWAY` vs `GATEWAY: 192.168.1.150` (mock).
2. Inputs com **placeholder** em vez de valor pré-preenchido (`saulobraine@outlook.com` / senha).
3. Ícone lucide `Zap` (e `Mail`/`Lock`/`Eye`/`Fingerprint`) em vez dos SVGs inline.
4. Footer direito `wattflow - desenvolvido com ♥ por Braine` vs `© 2024 WattFlow Inc. …`.

## Veredito

**Sem drift de layout.** 1,41 % de diferença de pixels, integralmente atribuível a texto/ícones intencionais e ao antialias de glifos. Estrutura 1:1 com o redesign Stitch.
