# Evidência visual 1:1 — Tela 07 (Perfil & Segurança) — **pós-fix**

Redesign Stitch · implementação `src/pages/profile.tsx` (PixelCraft)
Referência: `docs/stitch/07-profile.png` (2560×3304 @2x → **1280×1652** lógico) + `07-profile.html` (variante ed0a9b3c)
Método: Playwright (Chromium), cookie de sessão injetado, diff por pixel **thr 24/canal em 2560×3304** (8.458.240 px).

---

## 0. Trilha de revisão (hash verificado antes **e** depois da captura)

| Arquivo | sha256 (12) | mtime | Estado |
| :-- | :-- | :-- | :-- |
| `src/pages/profile.tsx` | `3f677f7fa0d5` | 09:12:39Z | **pós-fix** (capturado aqui) |
| `src/pages/profile.tsx` | `235730020312` | 08:58:31Z | pré-fix (captura anterior) |
| `src/components/Layout.tsx` | `8963916b3f14` | 05:38:11Z | inalterado |

Hash idêntico no início e no fim desta execução → capturas correspondem à revisão **`3f677f7fa0d5`**, sem churn. (Sessão autenticada reutilizada via cookie `wattflow_session`.)

## 1. Resultado do diff

| Métrica | Pós-fix | Pré-fix |
| :-- | :-- | :-- |
| **TOTAL** | **7,24 %** (612.358 px) | 7,30 % (617.586 px) |

Por região do mock (faixas lógicas ×2):

| Seção | Faixa | Pós-fix | Pré-fix |
| :-- | :-- | :-- | :-- |
| header (chrome global) | y0–64 | 11,49 % | 11,49 % |
| h1 hero | y64–143 | 9,96 % | 9,49 % |
| card identidade | y143–283 | 7,15 % | 6,44 % |
| Dados+Segurança \| 2FA+Passkeys | y283–1323 | **7,07 %** | 7,31 % |
| Sessões Ativas | y1323–1537 | 8,98 % | 8,91 % |
| rodapé | y1537–1652 | 1,43 % | 1,43 % |

O total recuou levemente (**−0,06 pp**). O bloco de conteúdo principal caiu 7,31 → 7,07 %; hero/card de identidade subiram ~0,5–0,7 pp por micro-deslocamento de baseline da normalização dos tokens de texto (14 `text-[Npx]` → `label-caps`/`caption` 11 px). `bodyH` impl 1709 vs mock 1652 (folga no rodapé, diff 1,43 %).

## 2. Medidas pós-fix no DOM (1280)

| Item | Antes | **Pós-fix** |
| :-- | :-- | :-- |
| **Btn "Encerrar Todas as Outras Sessões"** | habilitado | **`disabled` + `aria-disabled="true"` + `title="Não disponível nesta versão"`**, `opacity:1` (sem dimming) |
| **Btn "Revogar Kiosk"** (ícone) | habilitado | **`disabled` + `aria-disabled="true"` + `title` idem**, `opacity:1` |
| **Medidor de força** | sem role | **`role="progressbar"` `aria-valuenow=0` `aria-valuemin=0` `aria-valuemax=4`** (4 segmentos) |
| **`text-[Npx]` no conteúdo** | 14 | **0** (label-caps/caption em 11 px) |
| **Card Dados Pessoais** | 429 px | **428 px** (−1 px) |
| **Card Segurança & Senha** | 539 px | **538 px** (−1 px) |
| 2FA / Passkeys | 519,6 / 437 | **519,6 / 437** (inalterados) |

- O botão "Configurar Autenticação em 2 Etapas" segue **habilitado** (`aria-disabled=null`) — fora do escopo do fix.
- Efeito colateral do line-height do token documentado e confirmado: −1 px nos dois cards da coluna esquerda; sem quebra.

## 3. Overflow horizontal — ZERO em 360–1440

| Largura | 360 | 390 | 430 | 768 | 1024 | 1280 | 1440 |
| :-- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| `scrollW` = viewport | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **`canScrollX`** | **false** | **false** | **false** | **false** | **false** | **false** | **false** |

- Elementos além da viewport, todos **clipados** (`overflow-hidden`): o blob decorativo e — só em 360 — a linha de e-mail longo (data-driven, 11 px). Sem scroll.

## 4. Grids e colapso (inalterados, 1:1)

| Grid | 360 / 390 / 430 | 768 | 1024 / 1280 / 1440 |
| :-- | :-- | :-- | :-- |
| principal `lg:grid-cols-2` | 1 col | 1 col | **2 col** (612 px) |
| medidor `grid-cols-4` | 4 col | 4 col | 4 col |
| checklist `grid-cols-2` | 2 col | 2 col | 2 col |
| Sessões `md:grid-cols-2` | 1 col | **2 col** (592 px) | 2 col |

## 5. Fontes vs mock

| Token | Mock | Impl |
| :-- | :-- | :-- |
| **h1** | `Inter 22px/28px 700` ls −0,55 px | **idêntico** |
| **h2** | `Inter 18px/24px 600` ls −0,18 px | **idêntico** |
| **label-caps** | `JetBrains Mono 11px/14px 600` ls 0,88 px | **idêntico** |
| **caption** | `Inter 11px/14px 400` | **idêntico** |
| **`text-[Npx]`** | — | **0 no conteúdo** (normalizado) |

## 6. Radius

| Elemento | Mock | Impl | Veredito |
| :-- | :-- | :-- | :-- |
| **Cards** (`rounded-xl`) | 8 px ×6 | **8 px** | ✓ 1:1 |
| **Tiles** (`rounded-lg`) | 4 px | **4 px** | ✓ |
| Pills (`rounded-full`) | 12 px | pill | ✓ |

## 7. INTENCIONAIS vs DEFEITOS

**Intencionais (data-driven / por design):**
- **2FA DESATIVADO**, **0 PASSKEYS**, QR placeholder (conta nova; mock usa valores estáticos).
- E-mail/identidade, hash da sessão, dispositivos (Windows PC–Chrome 150 vs MacBook Pro–Chrome 124), estado da senha em cinza.
- Ícones **lucide** e badge de dev "N".
- E-mail longo sem truncate em 360 (contido por `overflow-hidden`).

**Defeitos de layout:** **nenhum.** As 3 correções foram verificadas no DOM (botões disabled+aria+title sem dimming, progressbar 0–4, 0 `text-[Npx]`) e o efeito colateral de −1 px nos cards Dados/Segurança está dentro do esperado, sem quebra.

## 8. Artefatos (revisão `3f677f7fa0d5` — `docs/stitch/evidencias/`)

- `07-profile-desktop.png` (2560×3304), `-tablet.png`, `-mobile-360.png`, `-mobile-390.png`, `-mobile-430.png`
- `07-profile-montage-responsive.png`
- `07-profile-desktop-diff.png`, `07-profile-desktop-side-by-side.png`
- `07-profile-cmp-h1-hero.png`, `-cmp-Dados-Seguranca.png`, `-cmp-2FA-Passkeys.png`, `-cmp-Sessoes-rodape.png`