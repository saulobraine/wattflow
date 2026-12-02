# Redesign Stitch — Especificação de Design System e Telas (FASE 1)

> Documento de extração. **Não contém implementação de UI.** Fonte: Google Stitch MCP.
> Gerado em: 2026-12-02 · Papel: StitchCraft (Especialista Stitch & Implementação Pixel-Perfect)

## 1. Fonte e rastreabilidade

| Campo | Valor |
| :--- | :--- |
| Projeto Stitch | `projects/286254073578708391` |
| Título | WattFlow - Orquestrador de Energia Inteligente |
| Device | `DESKTOP` · Tipo: `PROJECT_DESIGN` · Origem: `MCP` |
| Design System | `Obsidian Precision Grid` (`assets/8e48451c9eb2463f92e14dae95b75cca`) |
| Tema | `colorMode: DARK` · `roundness: ROUND_FOUR` · `spacingScale: 2` · `colorVariant: FIDELITY` |
| Fontes (tema) | Headline/Body: **Inter** · Label/Telemetry: **JetBrains Mono** |
| Seed color | `#10b981` (override primary) · secondary `#f59e0b` · tertiary `#06b6d4` · neutral `#11171c` |

### 1.1 Artefatos baixados (`docs/stitch/`)

Cada tela tem `NN-<slug>.png` (screenshot) e `NN-<slug>.html` (htmlCode do Stitch, já decodificado de `dataString`).

| # | Arquivo base | Rota real | Screen ID Stitch | W×H (px) |
| :--- | :--- | :--- | :--- | :--- |
| 01 | `01-login` | `/login` | `92f2602da7a74659b034c497abf255d5` | 2560×2048 |
| 02 | `02-index` | `/` | `8c980f2cb8224a008ad28fb57e554ceb` | 2560×2380 |
| 03 | `03-statistics` | `/statistics` | `1fa3cb8e27014af1bed45d20efc5f46d` | 2560×3826 |
| 04 | `04-automations` | `/automations` | `999c7c912e904dfb8b918171a77b7190` | 2560×2780 |
| 05 | `05-devices` | `/devices` | `e233003e459b4b92b85f29f97d98b2b7` | 2560×3518 |
| 06 | `06-settings` | `/settings` | `caf68e4de01d42788997917a78b6ff80` | 2560×3540 |
| 07 | `07-profile` | `/profile` | `ed0a9b3cd01e4c06b2e7d6fce49ff3fd` | 2560×3304 |
| 08 | `08-kiosk` | `/kiosk` | `39152df498ce443583e4396f40ff63d8` | 2560×2048 |

## 2. Tokens do Design System

### 2.1 Cores (Material 3 semântico — telas 02–07)

| Token | Hex | Uso |
| :--- | :--- | :--- |
| `primary` | `#4edea3` | verde energia: SOC, fluxo limpo, foco, estado ativo |
| `on-primary` | `#003824` | texto sobre primary |
| `primary-container` | `#10b981` | preenchimento sólido (botões, nav ativo) |
| `on-primary-container` | `#00422b` | texto sobre primary-container |
| `primary-fixed` / `-dim` | `#6ffbbe` / `#4edea3` | hover de botão primário |
| `secondary` | `#ffb95f` | solar/PV, alertas de carga |
| `secondary-container` | `#ee9800` | preenchimento secundário |
| `on-secondary` | `#472a00` | texto sobre secondary |
| `tertiary` | `#4cd7f6` | ATS, grade, sincronismo, fases |
| `tertiary-container` | `#00b2d0` | preenchimento terciário |
| `error` | `#ffb4ab` | falha crítica, desconexão |
| `error-container` | `#93000a` | fundo de erro |
| `background` / `surface` | `#0e1419` | canvas base |
| `surface-dim` | `#0e1419` | superfície rebaixada |
| `surface-bright` | `#343a3f` | superfície elevada |
| `surface-container-lowest` | `#090f14` | header sticky / poços |
| `surface-container-low` | `#161c21` | **card padrão (repouso)** |
| `surface-container` | `#1a2025` | containers internos |
| `surface-container-high` | `#252b30` | hover / sub-painéis |
| `surface-container-highest` | `#2f353b` | trilhas recessadas |
| `on-surface` | `#dde3ea` | texto principal |
| `on-surface-variant` | `#bbcabf` | texto secundário |
| `outline` | `#86948a` | rótulos `label-caps` esmaecidos |
| `outline-variant` | `#3c4a42` | **bordas 1px (usar `/30`–`/40` de opacidade)** |
| `inverse-surface` | `#dde3ea` | superfícies claras |

### 2.2 Cores (paleta legada "obsidian"/"emerald" — telas 01 e 08)

| Token | Hex | Uso |
| :--- | :--- | :--- |
| `obsidian-950` | `#070A0D` | preto profundo |
| `obsidian-900` | `#0B0F12` | canvas login |
| `obsidian-850` | `#0E1419` | inputs / pills |
| `obsidian-800` | `#11171C` | card login |
| `obsidian-750` | `#161F26` | hover |
| `obsidian-700` | `#1E2933` | — |
| `obsidian-600` | `#222F3E` | bordas `border-obsidian-600/30–/80` |
| `emerald-400` | `#34d399` | hover/realce |
| `emerald-500` | `#10b981` | primário |
| `emerald-600` | `#059669` | active |
| `emerald-950` | `#022c22` | sombra/glow |
| `kiosk` | `bg-black` | fundo OLED da tela 08 |

> Narrativa do DESIGN.md cita também: base `#0B0F12`, surface L1 `#11171C`, L2 `#182026`, L3 `#1F2933`, borda estrutural `#222F3E`, sub-borda `#1B242C`, sinal secundário `#F59E0B`, terciário `#06B6D4`, falha `#EF4444`.

### 2.3 Tipografia

| Token | Família | Size | Line-height | Weight | Letter-spacing |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `headline-xl` | Inter | 32px | 40px | 600 | -0.02em |
| `headline-xl-mobile` | Inter | 26px | 32px | 600 | -0.015em |
| `headline-lg` | Inter | 22px | 28px | 600 | -0.015em |
| `headline-md` | Inter | 18px | 24px | 600 | -0.01em |
| `body-lg` | Inter | 15px | 22px | 400 | — |
| `body-md` | Inter | 13px | 18px | 400 | — |
| `body-sm` | Inter | 12px | 16px | 400 | — |
| `caption` | Inter | 11px | 14px | 400 | — |
| `telemetry-xl` | JetBrains Mono | 30px | 36px | 700 | -0.03em |
| `telemetry-lg` | JetBrains Mono | 20px | 26px | 600 | -0.02em |
| `telemetry-md` | JetBrains Mono | 14px | 20px | 500 | 0 |
| `label-caps` | JetBrains Mono | 11px | 14px | 600 | **0.08em** (uppercase) |

Regras: toda métrica dinâmica (W, A, Hz, V, %, kWh, R$) em `telemetry-*` com `font-variant-numeric: tabular-nums lining-nums`. Unidades em ~0.75em, `on-surface-variant`/`outline`. Títulos de módulo em `label-caps` uppercase.

### 2.4 Spacing

| Token | Valor |
| :--- | :--- |
| `space-xs` | 0.25rem (4px) |
| `space-sm` | 0.5rem (8px) |
| `space-md` | 0.75rem (12px) |
| `space-lg` | 1.25rem (20px) |
| `space-xl` | 1.75rem (28px) |
| `gutter` | 1rem (16px) |
| `gutter-desktop` | 1.25rem (20px) |
| `margin` | 1rem (16px) |
| `margin-tablet` | 1.5rem (24px) |
| `margin-desktop` | 2rem (32px) |

### 2.5 Radius

| Token | DESIGN.md | Tailwind inline (telas) |
| :--- | :--- | :--- |
| `sm` | 0.125rem (2px) | — |
| `DEFAULT` | 0.25rem (4px) | 0.125rem (2px) |
| `md` | 0.375rem (6px) | — |
| `lg` | 0.5rem (8px) | 0.25rem (4px) |
| `xl` | 0.75rem (12px) | 0.5rem (8px) |
| `full` | 9999px | 0.75rem (12px) |

Uso real: `rounded` (4px) em módulos/badges/toggles; `rounded-xl` (8px) em shells de bento (o `xl` do HTML cai em 8px); `rounded-lg` (8px do doc) em shells externos.

### 2.6 Elevação e bordas

- Sem drop-shadow difuso. Profundidade = estratificação tonal + borda 1px espectral.
- Card em repouso: `bg-surface-container-low` + `border border-outline-variant/30`.
- Card hover/ativo: `bg-surface-container` / `surface-container-high`, borda colorida pelo domínio (`primary/40`, `secondary/40`, `tertiary/40`).
- Glow de alerta/relé: `box-shadow: 0 0 12px -2px rgba(16,185,129,0.25)`.
- Overlay/drawer: `#182026` + `backdrop-filter: blur(8px)` + top highlight `1px solid rgba(255,255,255,0.08)`.

## 3. Componentes compartilhados

- **Header fixo (telas 02–07):** `fixed top-0 h-16` (`4rem`), `bg-surface-container-lowest/90 backdrop-blur-md`, `border-b border-outline-variant/30`, conteúdo `max-w-[1600px] mx-auto px-gutter`.
- **Nav superior (desktop `lg:flex`):** pílula `rounded-lg bg-surface-container-low border border-outline-variant/30 p-1`, itens `px-3.5 py-1.5 rounded`. Item ativo: `bg-primary-container text-on-primary-container font-semibold`. Itens: **Painel, Estatísticas, Automações, Dispositivos, Configurações** (Profile = avatar; Kiosk = botão fullscreen).
- **Pill "Ao Vivo":** `rounded-full bg-surface-container-low border border-outline-variant/30` + dot `animate-ping bg-primary` + `label-caps text-primary uppercase`.
- **Badge de versão:** `label-caps`, `bg-surface-container-high text-primary border border-outline-variant/40 uppercase`.
- **Bento telemetry card:** `rounded-xl bg-surface-container-low border border-outline-variant/30 p-space-lg`; header com ícone `material-symbols-outlined` + título `label-caps uppercase text-outline`; métrica `telemetry-xl`; rodapé em item-list `border-t border-outline-variant/20`.
- **Status tag:** altura compacta, `label-caps 11px`, bg accent `/10`, borda `/30`, texto = accent.
- **Pulsing node:** `6px` circular (`w-1.5 h-1.5`), `animate-ping` ring 2s, opacidade ~35%.
- **Progress/SoC rail:** canal `bg-surface-container-lowest` + `p-0.5 gap-0.5`, fill colorido com `shadow-[0_0_8px_rgba(...)]`, ticks segmentados.
- **Botão primário:** `bg-primary text-on-primary font-semibold rounded` + `hover:bg-primary-fixed shadow-sm shadow-primary/25 active:scale-[0.98]`.
- **Botão secundário:** `bg-surface-container-low border border-outline-variant/30 text-on-surface hover:bg-surface-container-high`.
- **Botão emergência:** `bg-error/15 border border-error text-error` (narrativa `#EF4444`).
- **Input:** `bg-surface-container-lowest border border-outline-variant rounded`, valor `font-mono`; foco `border-primary ring-1 ring-primary/50`.
- **Iconografia:** main app = **Material Symbols Outlined**; login = **SVG inline 1.8–2px stroke**. (Ver Divergência D3.)

## 4. Inventário de componentes por tela

### 01 · Login (`/login`)
Telemetry header (pill "TELEMETRIA EMS: ONLINE", "GATEWAY", "ENCLAVE TLS 1.3/FIDO2") · grid de fundo 32×32 + radial glow · logo (borda 1px + glow emerald) · badge `V2.4 PRO` · card de autenticação (`max-w-[440px]`, `rounded-[8px]`, `p-7`) · strip decorativo interno · input E-mail (ícone envelope, valor mono) · input Senha (ícone cadeado + toggle olho) · checkbox "Manter conectado 30 dias" · botão primário "Entrar no WattFlow →" · botão "Passkey / Hardware FIDO2" · footer "Criar Conta (BYOK)" · nota periférica (ECOFLOW API v2 / MODBUS RTU ATS / PEUKERT v1.8) · footer global.

### 02 · Painel (`/`)
Top operational bar (título "Painel de Energia EcoFlow & ATS" + pill "CICLO TELEMETRIA: 1.2s") · badges de telemetria (Tarifa `R$ 1,00/kWh`, Fonte atual "REDE (ATS BYPASS)") · triggers (Modo Tempestade, Sincronizar agora) · **bento 4×2** de 8 cards: (1) SOC Bateria — barra segmentada; (2) Solar PV — sparkline SVG; (3) Estimativa de autonomia; (4) Economia financeira; (5) Fonte ATS; (6) Status da automação; (7) Corte ATS; (8) Ativação ATS / modo ilha · seção Payback Solar (3 métricas CAPEX/Economia/Saldo + rail de milestones + strip de cadência e forecast).

### 03 · Estatísticas (`/statistics`)
Header + toolbar de ações (S1) Potência instantânea — 3 cards ao vivo (Solar PV, Consumo real, Balanço) com micro-sparklines e vetor de transferência · (S2) Gasto & balanço acumulado do dia — 3 cards métricos com barra de distribuição · (S3) Card panorâmico de economia financeira · (S4) Gráfico multitemporal interativo (tabs de período, legendas, KPI pills, canvas SVG: Y 0–600W, curvas solar/consumo/balanço, marcador de pico 12:44, dot ao vivo ~17:15, footer de insights) · (S5) Curva de amortização/payback (rail de progresso, 4 pills financeiras, vetor CAPEX vs payback com break-even em Oct/26) · footnote.

### 04 · Automações (`/automations`)
Cabeçalho + banner introdutório (mini SVGs de telemetria) · Card 1 — Limiares de comutação ATS por SOC (2 sub-cards: Ligar saída AC, Desligar saída AC) · Card 2 — Modo no-break preventivo & Auto-Storm (reserva de SOC em tempestade, gatilho de chuva prevista) · Card 3 — Solar smart charging & modulação de recarga AC · Card 4 — Arbitragem de tarifa branca (Time-of-Use ANEEL) · Card 5 — Operação solar diurna & histerese adaptativa · toast de feedback.

### 05 · Dispositivos (`/devices`)
Header industrial + ações de hardware · card principal **Saúde da Bateria & BMS (LiFePO4)** com glow: 4 KPIs (SOH, Ciclos, Temperatura + sparkline térmica, Capacidade nominal/útil) · sub-bloco limiares nativos EcoFlow (teto carga 90%, piso descarga 30%) · seção de configuração técnica (seletor de presets, 3 inputs industriais mono, botão salvar) · grade inferior 2 colunas: **ATS TOMZN** (status em tempo real, medidor de fadiga/ciclos, barra de desgaste, métricas rápidas, rodapé) · **Simulador de autonomia residencial** (perfis de carga crítica, painel de resultados, slider manual, callout preditivo solar, rodapé) · script de interação.

### 06 · Configurações (`/settings`)
Header cockpit + botões master + toast (oculto) · bento 12-col: (1) EcoFlow Developer Open API span-12 (Região+SN, credenciais, ribbon de status diagnóstico) · (2) Canais de notificação span-8 (toggle mestre, web push, sub-cards Telegram/WhatsApp) · (3) Relatório executivo noturno span-4 · (4) Alertas críticos em tempo real span-12 (5 itens: Blecaute, Retorno de rede, Sobrecarga AC, Risco térmico, Anomalia ATS) · (5) Parâmetros econômicos & CAPEX span-12 (4 colunas + payback com barra segmentada + footer de recálculo).

### 07 · Perfil e Segurança (`/profile`)
Header/telemetry status · banner de identidade + postura de segurança (identidade do operador, metrics compactas: 2FA pill, Passkeys pill, nível de blindagem) · grid 2 colunas: **esquerda** — Card "Dados Pessoais" (Nome, E-mail, Fuso + rodapé) e Card "Senha & Segurança" (senha atual, nova, medidor de força segmentado, checklist de requisitos, confirmação); **direita** — Card "2FA TOTP" (alerta crítico ATS, box de provisionamento com QR SVG inline) e Card "Passkeys FIDO2" (empty state) · seção transversal "Sessões Ativas" (Sessão Atual, Kiosk Local).

### 08 · Kiosk — Wall Panel (`/kiosk`)
Faixa superior de telemetria (logo + Wall Panel + status; pílulas hardware/clima/Ao Vivo; relógio digital, data, fullscreen, retorno) · área central 3 colunas OLED de alto contraste: **Col 1** Solar PV (glow + métricas base), **Col 2** gauge circular SOC SVG (track, ticks 50%/85%, dasharray ~340/515, texto central, pill de status + balanço líquido), **Col 3** Carga residencial AC · rodapé sinóptico: banner de status ATS + diagrama de 4 nós (Painéis PV → EcoFlow BMS → Chave ATS → Residência) com setas direcionais.

## 5. Mapeamento tela → rota

| Tela Stitch | Rota Next.js | Arquivo alvo |
| :--- | :--- | :--- |
| Login | `/login` | `src/pages/login.tsx` |
| Painel | `/` | `src/pages/index.tsx` |
| Estatísticas | `/statistics` | `src/pages/statistics.tsx` |
| Automações | `/automations` | `src/pages/automations.tsx` |
| Dispositivos | `/devices` | `src/pages/devices.tsx` |
| Configurações | `/settings` | `src/pages/settings.tsx` |
| Perfil e Segurança | `/profile` | `src/pages/profile.tsx` |
| Kiosk | `/kiosk` | `src/pages/kiosk.tsx` |

Telas fora do escopo deste redesign (existentes no projeto): `/register`.

## 6. Critérios objetivos de "pixel perfect" por tela

Critérios globais aplicáveis a 02–07: container `max-w-[1600px] mx-auto px-gutter`, header fixo 64px, ritmo vertical `space-md`/`space-lg`, todos os cards `rounded-xl` (8px) + `border 1px outline-variant/30` + `p-space-lg`, métricas em JetBrains Mono tabular, `label-caps` uppercase em títulos de módulo. Telas 01/08 usam as paletas próprias da §2.2.

### 01 · Login
- **Grid/containers:** canvas full-screen; coluna central `max-w-[440px]`; card `rounded-[8px] p-7`; header/footer full-width com `px-6 py-4`.
- **Espaçamentos:** logo→título `mb-4`; bloco título `mb-8`; campos `space-y-4`; labels `mb-1.5`; footer do card `mt-6 pt-5`.
- **Cores:** fundo `obsidian-900` + grid 32px (`rgba(255,255,255,0.035)`) + radial glow emerald 8%; card `obsidian-800` borda `obsidian-600`; primário `emerald-500`.
- **Tipografia:** H1 `text-2xl font-bold` branco; labels `font-mono [11px] uppercase tracking-wider`; inputs `font-mono text-sm`.
- **Estados:** input foco `border-emerald-500 ring-1 ring-emerald-500/50`; botão `hover:bg-emerald-400 active:bg-emerald-600`; checkbox `accent-emerald-500`; toggle senha altera `type`; dot telemetria `animate-pulse`.

### 02 · Painel
- **Grid:** bento `grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-space-md`; seção payback full-width.
- **Espaçamentos:** topbar `py-space-lg mb-space-md border-b`; gap bento `space-md`; `mb-space-lg` entre bento e payback; interno do card `p-space-lg`.
- **Cores:** SOC `primary`; Solar `secondary`; ATS `tertiary`; rail `surface-container-lowest`; borda do card muda no hover conforme domínio.
- **Tipografia:** título `headline-lg`; rótulos `label-caps text-outline`; métrica herói `telemetry-xl` com **override real para 44px** (ver D2); unidade ~24–28px `on-surface-variant`.
- **Estados:** pill "Ao Vivo" com ping; "Geração Ativa" `animate-ping`; botão Modo Tempestade `hover:bg-secondary/20` + ícone `rotate-12`; Sincronizar `hover:bg-primary-fixed`; cards `hover:border-{domínio}/40`.

### 03 · Estatísticas
- **Grid:** 3-col ao vivo (`md:grid-cols-3`), 3 cards acumulado, gráfico `lg:grid-cols-12`, S5 full-width; container `max-w-[1600px]`.
- **Espaçamentos:** seções separadas por `space-lg`/bordas; header de gráfico com tabs + KPI pills.
- **Cores:** área solar = gradiente `secondary`; consumo = `primary`/neutro; balanço = linha tracejada; eixo `outline-variant`.
- **Tipografia:** eixos `telemetry-md`/`caption`; KPI pills `telemetry-*`; títulos `headline-md`.
- **Estados:** tabs de período (ativos), dot "current telemetry" pulsante, marcador de pico com floating label.
- **Cena do canvas SVG:** Y-grid em 600/450/300/150/0 W; pico em 12:44; ponto ao vivo ~17:15; break-even payback em Oct/26.

### 04 · Automações
- **Grid:** cards em `grid-cols-1 lg:grid-cols-2` / `xl:grid-cols-2`; Card 1 com 2 sub-cards lado a lado.
- **Espaçamentos:** banner introdutório → cards `space-md`; interno `p-space-lg`.
- **Cores:** severidade por domínio (SOC/ATS=tertiary, solar=secondary, tarifa=primary); toggles com trilha recessada.
- **Tipografia:** títulos `headline-md`; thresholds em `telemetry-md` mono.
- **Estados:** toggles on/off com borda colorida + micro-LED pip; toast de feedback ao salvar; histerese/valores responsivos aos controles.

### 05 · Dispositivos
- **Grid:** card BMS full-width com 4 KPIs (`md:grid-cols-4`); preset/config em `grid-cols-1 md:grid-cols-3`; grade inferior `lg:grid-cols-2`.
- **Espaçamentos:** `p-space-lg` nos cards; KPIs com separadores; inputs mono com gap `space-md`.
- **Cores:** BMS glow emerald; ATS `tertiary`; temperatura `secondary`; barra de desgaste degradê (verde→âmbar→vermelho).
- **Tipografia:** números de KPI `telemetry-xl`/`telemetry-lg`; labels `label-caps`; preset values mono.
- **Estados:** slider do simulador interativo recalcula autonomia; callout preditivo; status ATS ao vivo; botão salvar com feedback.

### 06 · Configurações
- **Grid:** bento 12-col (`md:grid-cols-12 xl:grid-cols-12`); spans 12/8/4/12/12 conforme §4.
- **Espaçamentos:** header → bento `space-lg`; rows de formulário `space-md`; ribbon diagnóstico separado por borda.
- **Cores:** ribbon de status (ok=primary, atenção=secondary, erro=error); toggles mestre; item de alerta com ícone colorido por severidade.
- **Tipografia:** labels de campo `label-caps`; valores/credenciais `font-mono`; CAPEX `telemetry-*`.
- **Estados:** toast oculto por padrão (JS), toggle mestre de notificações, web-push banner, barra de payback segmentada, footer de recálculo.

### 07 · Perfil e Segurança
- **Grid:** banner full-width; grid principal `lg:grid-cols-2` (colunas Dados/Senha vs 2FA/Passkeys); sessões full-width; pills em `grid-cols-4`/`grid-cols-2`.
- **Espaçamentos:** cards `p-space-lg`; campos `space-y-*`; checklist com gaps pequenos.
- **Cores:** blindagem/2FA/Passkeys em tons de `primary` (ativo) vs `outline` (inativo); alerta crítico ATS em `error`; QR em frames `outline-variant`.
- **Tipografia:** título `headline-*`; e-mail/telefone `font-mono`; níveis em `label-caps`.
- **Estados:** medidor de força de senha segmentado; checklist de requisitos (marca/desmarca); empty-state de passkeys; lista de sessões com sessão atual destacada.

### 08 · Kiosk
- **Grid:** faixa superior única; centro `lg:grid-cols-3` (simétrico); rodapé sinótico full-width.
- **Espaçamentos:** `p-4 lg:p-6` no shell; colunas com padding próprio; glow superior em colunas.
- **Cores:** fundo `black` (OLED); paleta **dedicada por D5** (hues do PNG preservados): solar=`secondary` (âmbar), SOC/BMS=`primary` (esmeralda), carga AC + nó Residência=`tertiary` (ciano), ATS=`secondary` (âmbar), pill "Ao Vivo"=`error` (rosa); alto contraste.
- **Tipografia:** números gigantes `telemetry-xl`+ ; gauge SOC central; relógio digital mono; rótulos `label-caps`.
- **Estados:** relógio/atualização ao vivo; fullscreen toggle; gauge circular (`dasharray 340 515` ≈ 66%); diagrama de fluxo com setas direcionais energizadas.

## 7. Divergências e decisões

- **D1 — Duas telas de Perfil.** `45c4875f…` (h 3112) e `ed0a9b3c…` (h 3304). Pela ordem do canvas (y=10582 vs y=13674, gerada depois do Login em y=12394), `ed0a9b3c…` é a **mais recente** → usada como `07-profile`. A `45c4875f…` fica registrada como **variante ignorada** (não implementar).
- **D2 — Escala de tipografia vs uso real.** Tokens definem `telemetry-xl = 30px`, mas os cards do Painel usam override inline `text-[44px]`. **Decisão:** implementar o valor observado como `--telemetry-xl-hero` utilitário local, mantendo 30px para métricas padrão.
- **D3 — Iconografia mista.** Telas 02–07 usam **Material Symbols Outlined**; Login usa **SVG inline**. **Decisão:** unificar em ícones existentes do app (verificar o que já é importado) para não adicionar dependência; onde o Stitch usa Material Symbols, mapear para o set atual do projeto.
- **D4 — Radius divergente.** DESIGN.md (`DEFAULT 4 / lg 8 / xl 12`) ≠ config inline do HTML (`DEFAULT 2 / lg 4 / xl 8`). **Decisão:** adotar o resultado renderizado do HTML (cards a 8px) por ser o que aparece nos screenshots.
- **D5 — Duas famílias de cor.** Login e Kiosk usam paletas dedicadas (`obsidian`/`emerald`, `black`), não os tokens Material. **Decisão:** manter as duas camadas, expostas como aliases; não forçar convergência para não alterar o visual aprovado.
- **D6 — Nav sem Perfil/Kiosk.** A navegação superior cobre 5 rotas; Perfil vive no avatar e Kiosk no botão fullscreen. Preservar essa estrutura, mantendo o item ativo por rota.
- **D7 — Sem sidebar.** O layout é top-nav fixo (`h-16`), não lateral. Não introduzir sidebar.

## 8. Referência de implementação (candidatos de tokens)

Estes tokens devem ser adicionados a `tailwind.config.js` / CSS vars na FASE 2, sem remover tokens existentes:

```js
// nomes sugeridos — valores exatos em §2
colors: {
  // Material semântico (02–07)
  primary: '#4edea3', 'on-primary': '#003824', 'primary-container': '#10b981',
  secondary: '#ffb95f', 'tertiary': '#4cd7f6', error: '#ffb4ab',
  background: '#0e1419', surface: '#0e1419',
  'surface-container-lowest': '#090f14', 'surface-container-low': '#161c21',
  'surface-container': '#1a2025', 'surface-container-high': '#252b30',
  'on-surface': '#dde3ea', 'on-surface-variant': '#bbcabf',
  outline: '#86948a', 'outline-variant': '#3c4a42',
  // legado (01/08)
  obsidian: { 950:'#070A0D',900:'#0B0F12',850:'#0E1419',800:'#11171C',750:'#161F26',700:'#1E2933',600:'#222F3E' },
}
```

> **FASE 1 concluída.** Nenhuma alteração de UI aplicada. Próximo passo (a definir pelo Maestro): implementação tela-a-tela preservando 100% da lógica, hooks, contratos de props, acessibilidade e testes.
