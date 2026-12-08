# LAUDO DE QA / SELO — TELA 07 (PERFIL & SEGURANÇA) — PÓS-FIX

**Auditor:** Certifier (Analista de QA) · **Data:** 2026-12-02
**Referência:** `docs/stitch/07-profile.png` (JSON+base64 → 2560×3304 @2x = **1280×1652**) + `07-profile.html`
**Método:** re-execução independente (Playwright/Chromium dSF=2, sessão autenticada) + diff NumPy/Pillow (thr 24/canal em 8.458.240 px) + `getComputedStyle`/`getBoundingClientRect` no DOM.

## 0. Trilha de revisão (hash + mtime)

| Arquivo | sha256 (12) | mtime (UTC) | len |
| :-- | :-- | :-- | --: |
| `src/pages/profile.tsx` | **`3f677f7fa0d5`** | 2026-12-02T09:12:39Z | 74695 |
| `src/components/Layout.tsx` | `8963916b3f14` | 2026-12-02T05:38:11Z | 14994 |
| `src/pages/index.tsx` | `bae2610dc916` | 2026-12-02T04:41:20Z | 98230 |

O `07-profile-RELATORIO.md` §0 registra `profile.tsx 235730020312` (08:58:31Z) — é a revisão **pré-fix**. Este laudo refere-se à **`3f677f7fa0d5`**.

## 1. Os 3 nits do Sentinel — CONFIRMADOS ✅

| # | Correção | Medição independente |
| :-: | :-- | :-- |
| 1 | Botões de sessão no-op → `disabled` | "Encerrar Todas as Outras Sessões": `disabled=true`, `aria-disabled="true"`, `title="Não disponível nesta versão"`; "Revogar sessão do Kiosk": idem + `aria-label="Revogar sessão do Kiosk Local (não disponível nesta versão)"`. **Visual do mock preservado** (classe de erro mantida, sem opacidade rebaixada) |
| 2 | Medidor de força com `role="progressbar"` | `role="progressbar"` `aria-valuenow=0` `aria-valuemin=0` `aria-valuemax=4` (L938–942) |
| 3 | 14 `text-[Npx]` → 0 | **0** ocorrências de `text-[Npx]` em `profile.tsx` e **0** no DOM renderizado |

## 2. Diff na revisão `3f677f7fa0d5` (2560×3304, thr 24/canal)

| Região | Faixa | **Medido** | E2EGuardian (pré-fix) |
| :-- | :-- | --: | --: |
| TOTAL | — | **7,26 %** | 7,30 % |
| header (chrome) | y0–64 | 11,92 % | 11,49 % |
| h1 hero | y64–143 | 9,97 % | 9,49 % |
| card identidade | y143–283 | 7,32 % | 6,44 % |
| Dados/Senha \| 2FA/Passkeys | y283–1323 | 7,05 % | 7,31 % |
| Sessões Ativas | y1323–1537 | 8,98 % | 8,91 % |
| rodapé | y1537–1652 | **1,43 %** | 1,43 % |

O fix é cosmético/estrutural-fino (o total se mantém em ~7,3 %): as três mudanças não alteram o enquadramento. Resíduo dirigido por **dados** (e-mail, hash, dispositivos, estado do campo de senha) e pelo chrome global.

## 3. Overflow horizontal — ZERO ✅

`canScrollX = false`, `scrollWidth == innerWidth` em **360 / 390 / 430 / 768 / 1024 / 1280 / 1440**. Únicos elementos além da viewport: blob decorativo (`absolute -top-16 -right-16 … blur-3xl`, clipado) e, **apenas em 360**, a linha de e-mail longo data-driven, cortada pelo `overflow-hidden` da seção → SEM scroll.

## 4. Grids ✅

| Grid | <768 | 768 | ≥1024 |
| :-- | :-: | :-: | :-: |
| principal `grid-cols-1 lg:grid-cols-2` (Dados/Senha \| 2FA/Passkeys) | 1 col | 1 col | **2 col** |
| medidor de força `grid-cols-4` | 4 | 4 | 4 |
| checklist `grid-cols-2` | 2 | 2 | 2 |
| Sessões `md:grid-cols-2` | 1 col | **2 col** | 2 col |

Idêntico ao mock (breakpoints `lg` e `md` corretos).

## 5. Fontes (DOM @1280) — batem com o mock ✅

| Token | Medido | Mock |
| :-- | :-- | :-- |
| h1 | `22px/28px` **Inter** w700 ls −0,55px | idêntico ✅ |
| h2 | `18px/24px` **Inter** w600 ls −0,18px (5×; 1 variante w700) | idêntico ✅ |
| label-caps | `11px/14px` **JetBrains Mono** w600 ls 0,88px | idêntico ✅ |
| caption | `11px/14px` **Inter** w400 (10×; variantes `leading-normal/relaxed` e `font-mono` pontuais) | idêntico ✅ |

**Radius:** 6 cards `rounded-[8px]` (r 8 px) + 5 tiles `rounded-[4px]` (r 4 px) — igual ao mock.

## 6. Drift estrutural

- Seções superiores (hero, identidade, Dados\|2FA): bordas-esquerda REF `171-279 / 311-732 / 764-1295` × IMPL `172-280 / 312-732 / 764-1294` → **Δ ≤ 1 px**.
- **Sessões Ativas + rodapé:** deslocados **~13–14 px para cima** no impl (linhas longas REF 1336/1434/1523 × IMPL 1322/1420/1510). Efeito **documentado** do trade-off: a troca de `text-[Npx]` pelos tokens `label-caps`/`caption` alterou line-heights e encurtou os cards acima (mesma natureza do trade-off certificado na Tela 05). **É deslocamento vertical puro** — colunas, larguras, spans e grids permanecem idênticos; nenhuma quebra de layout.

## 7. GATE — Seção "Sessões Ativas" puramente visual (julgamento)

**Veredito: ACEITÁVEL para o gate pixel-perfect (NÃO bloqueante), com ressalva funcional registrada.**
Fundamentos: (a) a seção é **cosmética/demonstrativa** — os valores de device/IP/TLS vêm do mock e **não há** `/api/auth/sessions`; (b) **não há falsa affordance**: os controles de revogar estão `disabled` + `aria-disabled` + `title` explicativo, então nenhum usuário dispara ação morta; (c) **sem impacto de segurança** (Sentinel: sem segredos hardcoded); (d) **sem impacto de layout** (grids e larguras 1:1). **Recomendação de produto (fora do escopo pixel):** ou ligar a um endpoint real de sessões (dados + revogar funcionais), ou marcar a seção como *"Demonstração"*. Isso **não bloqueia o selo**.

## 8. Divergências INTENCIONAIS (não são defeito)

2FA **DESATIVADO**, **0 PASSKEYS**, QR placeholder, medidor/checklist cinza (campo de senha vazio) — conta nova; identidade/hash/e-mail (data-driven); "Membro desde Dez/2026"; dispositivo "Windows PC • Chrome 159" vs mock "MacBook Pro • Chrome 124"; **sessões estáticas do mock**; ícones lucide; badge "N" do Next.

## 9. Nits não-bloqueantes

- **N6:** badge de dev do Next ("N") entra nas capturas e soma pixels; recapturar em `next build && next start` (`devIndicators:false`).
- **N7:** deslocamento vertical de ~14 px em Sessões/rodapé pelo trade-off de line-height (§6) — cosmético, sem quebra.

## 10. SELO

| Escopo | Veredito |
| :-- | :-- |
| Botões de sessão `disabled` + `aria-disabled` | ✅ |
| `role="progressbar"` do medidor (0–4) | ✅ |
| 0 `text-[Npx]` arbitrários | ✅ |
| Fontes (h1 / h2 / label-caps / caption) | ✅ batem com o mock |
| Radius 8 px (cards) / 4 px (tiles) | ✅ 6 / 5 |
| Grids (lg:2 · 4 · 2 · md:2) | ✅ |
| Drift estrutural | ✅ ≤1 px nas seções; +14 px verticais documentados |
| Overflow X 360→1440 | ✅ zero |
| **SELO PIXEL-PERFECT — TELA 07** | ✅ **EMITIDO** |

**Ressalva de escopo:** o projeto Stitch é **desktop-only**. Desktop certificado contra o mock com as divergências intencionais declaradas; **Tablet e Mobile** certificados por integridade responsiva (zero overflow, grid principal e Sessões 2→1 col, medidor 4 e checklist 2 preservados), pois não existe referência 1:1. Nits N6/N7 e a ressalva funcional (§7) não bloqueiam.

## Evidências desta auditoria
- `07-profile-desktop-qa.png` — captura 1280×1652 @2x na revisão `3f677f7fa0d5`.
- `07-profile-cmpQA-{hero,dados,sessoes}.png` — mock (topo) × impl (base).
