# Inventário de Produto e UX para o App Android Nativo — WattFlow

> **Papel:** PulseDesign (Produto/UX/UI/CPO/Growth) · **Fase:** auditoria/inventário/plano, somente leitura de código e docs.
> **Não corrige código de produção, não implementa o Android e não cria commits/PRs.** Este documento é a base de produto/UX para o plano do app nativo (Flutter ou Kotlin/Jetpack Compose, stack a decidir pelo Maestro/backend).
> **Segurança observada:** a nota "Credenciais EcoFlow (PROD)" não foi lida, o `.env` real não foi usado e nenhuma API real da EcoFlow ou serviço de produção foi chamada. Toda evidência é `arquivo:linha` de código/specs ou seção de spec.
> **Auditorias companheiras desta fase (não duplicadas aqui):** `docs/android-native/auditoria-frontend-pixelcraft.md` (concorrência/estado no frontend, ex.: double-submit C01) e `docs/android-native/auditoria-sentinel.md` (backend/concorrência/segurança). Este inventário consome esses achados só onde afetam decisão de UX.

## 0. Como ler este documento

- **§1** resume o produto e a arquitetura de navegação atual.
- **§2** descreve a jornada do usuário hoje, etapa a etapa, com o objetivo de negócio de cada uma.
- **§3** é o núcleo: tela a tela — essencial no mobile-first nativo, o que simplificar ou adiar, e os estados obrigatórios.
- **§4** define o sistema transversal de estados (loading, vazio, erro, offline, sem sessão, 429).
- **§5** lista as oportunidades nativas de alto valor.
- **§6** trata riscos de UX da migração e diretrizes anti-fricção e anti-"falsa sensação de controle".
- **§7** propõe o backlog de telas do nativo em ordem must/should/could.
- **§8** fecha com métricas de sucesso/growth e decisões que o CPO precisa arbitrar antes da implementação.

Convenção de evidência: caminhos relativos à raiz do repo (`G:\projetos\wattflow`), ex.: `src/pages/login.tsx:39-84`.

---

## 1. O produto em uma página

### 1.1 Proposta de valor

O WattFlow orquestra uma estação de energia EcoFlow (River 2 / Delta 2 / Delta Pro) com uma chave de transferência automática (ATS) física na residência: quando a bateria sobe ao limite configurado, a saída AC da estação é ligada e a ATS transfere as cargas para solar/bateria; quando desce ao limite inferior, a saída AC desliga e a ATS volta para a rede da concessionária (`README.md:3-5`). O valor percebido em três camadas:

1. **Continuidade** — a casa fica em modo ilha (bateria) quando compensa e volta à rede sem intervenção manual.
2. **Economia comprovável** — kWh solar, R$ economizados, tarifa branca/horário de ponta e payback do CAPEX transformam "a bateria funcionou" em "quanto economizei" (specs `Especificacao-Economia-Real.md`, `Especificacao-Payback-Amortizacao-Solar.md`, `Especificacao-Tarifacao-Horaria-TarifaBranca.md`).
3. **Proteção preditiva** — Auto-Storm/modo tempestade preservam reserva para blackout; saúde de BMS/ATS evita degradar bateria e contatores (specs `Especificacao-Automacoes-Meteorologicas-AutoStorm.md`, `Especificacao-Saude-Bateria-BMS-Termica.md`, `Especificacao-ATS-Saude.md`).

### 1.2 Superfície atual (web/PWA)

| Rota | Arquivo | Papel em uma frase |
| :--- | :--- | :--- |
| `/login` | `src/pages/login.tsx` | Autenticação e-mail/senha + TOTP 2FA |
| `/register` | `src/pages/register.tsx` | Criação de conta (flag de servidor, fora do Stitch) |
| `/` | `src/pages/index.tsx` | Painel: telemetria ao vivo, fonte ATS, storm, sync, widgets |
| `/statistics` | `src/pages/statistics.tsx` | Balanço energético, economia, curvas, payback, export |
| `/automations` | `src/pages/automations.tsx` | Regras: limiares ATS, Auto-Storm, Smart Charging, Tarifa Branca, histerese adaptativa |
| `/devices` | `src/pages/devices.tsx` | Hardware: BMS, ATS, parâmetros, teste de comutação, cargas/simulador |
| `/settings` | `src/pages/settings.tsx` | BYOK EcoFlow, canais de notificação, relatório noturno, parâmetros econômicos/CAPEX |
| `/profile` | `src/pages/profile.tsx` | Dados, senha, 2FA, passkeys, sessões |
| `/kiosk` | `src/pages/kiosk.tsx` | Wall panel OLED fullscreen, sem Layout |

Mapeamento tela→rota já consolidado em `docs/specs/Redesign-Stitch.md:181-194` (que registra explicitamente `/register` como fora do redesign Stitch).

### 1.3 Shell e navegação hoje

- **Desktop:** header fixo com 5 destinos (Painel, Estatísticas, Automações, Dispositivos, Configurações), indicador de conexão ao vivo, ícone de Kiosk, avatar→Perfil e sair (`src/components/Layout.tsx:89-103`, `:180-226`, `:228-306`). Decisão registrada no Stitch: "Nav sem Perfil/Kiosk… Perfil vive no avatar e Kiosk no botão fullscreen" (`docs/specs/Redesign-Stitch.md:264`, D6) e "sem sidebar" (D7, `:265`).
- **Mobile:** bottom nav fixa de 5 abas com safe-area e alvos ≥44px (`src/components/Layout.tsx:11-68`, `:97-103`, `:340`), exibida abaixo de `md`. **Divergência com a spec PWA:** `Especificacao-PWA-Mobile-UX.md:81-89` prescrevia a 5ª aba como Perfil e rotulava `/settings` como "Credenciais"; o código real usa Dispositivos + Configurações e deixa Perfil só no header (`src/components/Layout.tsx:97-103` vs `:255-289`). O nativo deve arbitrar essa IA (§8), não herdar a divergência por acidente.
- **Sessão:** provedor global em `src/pages/_app.tsx:25-41` envolve tudo (inclusive Kiosk, que não usa Layout). Rotas públicas são só `/login` e `/register` (`src/context/AuthContext.tsx:36`). Sem sessão válida (401), o provedor limpa o cache local e redireciona para `/login` (`src/context/AuthContext.tsx:124-131`, `:160-167`).
- **Tempo real:** SSE para `/api/telemetry/stream` com fallback de polling para `/api/dashboard-status` a cada 5s (`src/hooks/useLiveTelemetry.ts:85-87`), backoff de reconexão 2s→15s com jitter (`:319-338`). O indicador global mostra 5 estados — Ao Vivo, Ao Vivo (Polling), Conectando, Reconectando, Offline — com tooltip em português e clique para reconectar fora de LIVE (`src/components/ConnectionStatusIndicator.tsx:28-92`).
- **PWA:** service worker registrado em `src/pages/_app.tsx:9-23`; token visual do shell é dark `#0B0F12`/obsidian (`src/pages/_document.tsx:10-16`). No nativo, SW/manifest/`PwaInstallPrompt` (`src/components/Layout.tsx:337-339`) desaparecem e viram instalação de loja/sideload, push nativo e widgets (§5).

### 1.4 Design system (fonte Stitch)

Tokens extraídos em `docs/specs/Redesign-Stitch.md`: cores Material 3 semânticas para telas 02–07 (`primary #4edea3`, `secondary #ffb95f` solar, `tertiary #4cd7f6` ATS, `error #ffb4ab`, superfícies `#0e1419`–`#2f353b`, `:33-63`); paleta legada obsidian/emerald mantida só para login e kiosk (`:65-82`, decisão D5 `:263`); tipografia Inter + JetBrains Mono com métricas tabulares obrigatórias (`:84-101`); radius real de tela 8px em cards (D4, `:262`); componentes compartilhados — pill "Ao Vivo", bento telemetry card, status tag, rail de SOC, botões primary/secondary/emergency (`:139-153`). Inventário visual por tela em `:155-179`.

**Implicação para o nativo:** existe um design system documentado e auditado tela a tela (relatórios em `docs/stitch/evidencias/*-RELATORIO.md` e laudos `*-LAUDO-QA.md`). O app nativo deve portar tokens e componentes, não redesenhar do zero — e deve resolver intencionalmente as duas famílias de cor (D5) e o hero `telemetry-xl` de 44px no Painel (D2, `:260`) como tokens nomeados do DS nativo.

---

## 2. Jornada do usuário hoje, etapa a etapa

A jornada abaixo é a implementada no código atual (não a desejada). O objetivo de negócio de cada etapa indica o que o nativo **não pode perder** na migração; a coluna de fricção de hoje indica onde o nativo ganha sem inventar escopo.

| # | Etapa | O que o usuário faz hoje | Objetivo de negócio | Fricção/risco atual |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Login (e-mail/senha)** | Informa e-mail e senha mestre, opcionalmente desmarca "Manter conectado por 30 dias" (`src/pages/login.tsx:27`, `:362-379`), envia para `POST /api/auth/login` (`:39-42`) | Autenticar o operador antes de qualquer controle físico remoto; sessão longa reduz login diário em um app de consulta frequente | Botão "Esqueceu a chave?" existe mas só mostra toast de indisponibilidade (`:141-149`); botão Passkey idem (`:151-158`, ver §3.1) |
| 2 | **TOTP 2FA (se habilitado)** | Recebe `challengeToken` e digita o código de 6 dígitos do autenticador (`:60-69`, `:87-102`), campo com `autoComplete="one-time-code"` (`:255-267`) | Segundo fator para uma superfície que comuta energia da casa; desafio de curta duração protege a sessão mesmo com senha vazada | O submit do TOTP **não envia `rememberMe`** (`:98-101`); o backend assume `true` (`src/pages/api/auth/login-2fa.ts:99`), ou seja, quem desmarcou "30 dias" ainda recebe sessão de 30 dias quando passa por 2FA — divergência silenciosa de expectativa (detalhe em §6.1) |
| 3 | **Registro (condicional)** | Só funciona se o servidor ligar `ALLOW_PUBLIC_REGISTRATION` (`src/pages/register.tsx:15-21`); com a flag desligada, formulário inteiro desabilitado + banner (`:108-213`); senha 12–128 caracteres (`:36-41`) | Provisionar conta BYOK sem abrir cadastro público por padrão | Link "Criar Conta (BYOK)" no login (`src/pages/login.tsx:413-422`) leva a uma tela que, na configuração padrão, não deixa criar nada — expectativa quebrada já no primeiro contato |
| 4 | **Primeiro acesso / ativação** | Cai no Painel; se as credenciais EcoFlow não existirem, vê banner "Configuração da EcoFlow Pendente" com CTA para Configurações (BYOK) (`src/pages/index.tsx:576-592`) e o botão Sincronizar desabilitado (`:542`) | Converter visitante autenticado em usuário ativado: sem BYOK não há telemetria nem orquestração | Ativação depende de o usuário entender, sozinho, Access Key/Secret/Serial (§3.8); não há checklist guiado nem progresso de onboarding |
| 5 | **Painel (consulta contínua)** | Lê SOC, solar, saída, fonte atual (Rede/Solar-Bateria/Standby), autonomia, economia, clima, saúde BMS/ATS, payback; pode Sincronizar manualmente ou alternar Modo Tempestade (`src/pages/index.tsx:467-554`, bento `:594` em diante) | Resposta em <5s para "está tudo bem?"; reforço diário do valor (economia/autonomia) | Tela concentra 8+ widgets além do bento (payback `:1037-1038`, clima `:1238`, BMS `:1393`, ATS `:1397`, simulador `:1401-1610`, logs `:1747-1756`) — carga cognitiva alta no mobile (§3.3) |
| 6 | **Controle/storm (exceção manual)** | Dashboard: alterna Modo Tempestade com um toque, sem confirmação (`:259-292`, `:519-538`); banner persistente enquanto ativo (`:415-454`). Auto-Storm (automático) aparece como banner com CTA "Gerenciar" (`src/components/StormAlertBanner.tsx:91-97`) | Override humano excepcional sobre a política: preservar 100% da bateria em risco de blackout, ou liberar a orquestração normal | Fricção invertida: a ação mais consequente do uso diário tem a menor fricção; já o teste físico em Dispositivos exige digitar a palavra de confirmação (§3.6, §6.2) |
| 7 | **Automações (política)** | Ajusta limiares SOC de liga/desliga, Auto-Storm, Solar Smart Charging, Arbitragem Tarifa Branca, operação diurna/histerese adaptativa e salva tudo de uma vez (`src/pages/automations.tsx:325-415`) | Traduzir intenção ("quero reserva em tempestade", "descarrega na ponta") em regras que o backend executa sozinho | 5 grupos avançados em uma página só; salvar grava em dois endpoints em sequência (`:339-403`) — falha no segundo deixa o primeiro já persistido sem aviso claro de estado parcial |
| 8 | **Estatísticas (prova de valor)** | Consulta balanço instantâneo/acumulado, economia financeira, curva multitemporal (Hoje vs Ontem, 24h, 7d, 30d), payback, saúde ATS/BMS e exporta CSV/PDF (`src/pages/statistics.tsx:405-433`, `:1029-1032`, `:1631-1632`) | Provar economia e diagnosticar tendência; relatório exportável é o artefato compartilhável (família, contador, condomínio) | Título diz "(Últimos 30 Minutos)" (`:405-410`) enquanto o seletor oferece 24h/7d/30d — o rótulo mente sobre o período; polling de 2s (`:200-203`) é o mais agressivo do app |
| 9 | **Dispositivos (hardware)** | Inspeciona BMS (SOH, ciclos, temperatura, capacidade), limites nativos, desgaste ATS, parâmetros térmicos; roda teste de comutação LIGAR/DESLIGAR/TELEMETRIA com palavra de confirmação; cadastra cargas do simulador (`src/pages/devices.tsx:409-510`, `:703-728`, `:1381-1523`) | Verdade do hardware e manutenção preventiva; teste físico controlado para validar relés/ATS | **Exclui aparelho sem confirmação** (`:295-330`); contador local de ciclos incrementa no cliente após sucesso presumido (`:485-489`) — risco de falsa sensação (§6.3) |
| 10 | **Settings BYOK (conexão)** | Cadastra região, Access Key, Access Secret (mascarado), Serial; descobre dispositivos e seleciona o primeiro automaticamente; testa Telegram/WhatsApp/Web Push; ajusta relatório noturno, alertas críticos e parâmetros econômicos/CAPEX; salva tudo em um POST gigante (`src/pages/settings.tsx:275-388`, `:843-1050`) | Ligar a conta EcoFlow do usuário ao orquestrador (BYOK) e configurar como ele quer ser avisado e remunerado na conta | Um formulário salva credenciais + notificações + economia juntos (`:281-319`): editar a tarifa exige reenviar o bloco inteiro; descoberta auto-seleciona o 1º serial sem confirmação (`:358-367`) |
| 11 | **Perfil (conta/segurança)** | Edita nome/e-mail (exige senha atual se o e-mail mudar, `:273-281`), troca senha, configura/desativa 2FA TOTP com QR (`:365-469`), tenta passkeys (`:471-609`), revoga sessões com `window.confirm` (`:184-266`) | Governança da identidade que pode comandar a casa remotamente | Passkey existe na UI mas o servidor responde **501 para qualquer ação que não seja DELETE** (`src/pages/api/auth/passkey.ts:155-159`) e exige sessão para tudo (`:51-57`): criar passkey sempre falha e login por passkey é impossível — promessa de UX não cumprida pelo backend |
| 12 | **Kiosk (ambiente)** | Abre o wall panel fullscreen OLED: relógio, solar, gauge SOC, cargas, diagrama ATS, clima/tarifa/saúde compactos; controles somem após 5s; Wake Lock mantém a tela acesa (`src/pages/kiosk.tsx:88-157`, `:292-404`, `:802-804`) | Glance a 3–5 metros (spec `Especificacao-Estatisticas-Avancadas-Kiosk.md:114-140`): a casa vira o display | Qualquer pessoa com acesso ao aparelho vê a telemetria sem nova autenticação; a fonte ATS exibida usa heurística de fallback (`:245-251`, §6.3) |

### 2.1 Leitura de produto da jornada

- **O funil de ativação real termina em Settings, não no Dashboard.** O Dashboard já nasce prevendo o estado "não configurado" com CTA (`src/pages/index.tsx:577-592`), mas a ativação (descobrir serial, colar secret, testar) está espalhada em uma tela de configurações densa (§3.8). Para growth, o momento "aha" é a primeira telemetria real no Painel — tudo antes disso é custo. O nativo deve tratar BYOK como fluxo de onboarding guiado, não como formulário de settings (§5.5, §7).
- **Retenção mora no glance + push.** Hoje o usuário precisa abrir a PWA para saber de tempestade, bateria baixa ou troca de fonte. O backend já tem conceitos de alerta (toggles em `src/pages/settings.tsx:120-126`, cooldown `:126`) e Web Push existe (`:450-585`), mas o canal nativo é a oportunidade óbvia de retenção (§5.1).
- **A prova de valor (Estatísticas) é o argumento de renovação.** Economia em R$ e payback são as telas que justificam manter/atribuir valor ao sistema; no nativo merecem widget e relatório compartilhável, não só uma aba (§5.2, §7).

---

## 3. Tela a tela: essencial no nativo, simplificação e estados

Leitura dos estados em cada tela usa a matriz comum do §4. Onde digo "hoje não trata", é ausência verificada no código da tela (ex.: 429 só é tratado em login/registro).

### 3.1 Login, TOTP e Registro — `src/pages/login.tsx`, `src/pages/register.tsx`

**Essencial no mobile-first nativo**

- E-mail + senha com mostrar/ocultar senha, `min-h-[44px]` e fonte ≥16px no mobile (padrão já aplicado em `src/pages/login.tsx:314`, `:349`; spec `Especificacao-PWA-Mobile-UX.md:113-121`). No Android, manter altura de toque e teclado correto (`email`/`password` + autofill do sistema).
- Checkbox "Manter conectado por 30 dias" marcado por padrão (`src/pages/login.tsx:27`, `:362-379`), com a semântica real do backend: `rememberMe` presente/true = cookie de 30 dias (`Max-Age=2592000`, `src/infrastructure/auth/sessionHelper.ts:306-317`); `rememberMe=false` = cookie de **1 dia** (`86400` — provado em `src/infrastructure/auth/__tests__/persistentSessionFlow.test.ts:279-353`), não "sessão" como a spec antiga sugeria (`Especificacao-PWA-Mobile-UX.md:165-167`). A copy nativa deve dizer "30 dias" vs "1 dia" com verdade, ou o backend deve alinhar o contrato antes (§8).
- Etapa TOTP separada, com campo numérico de 6 dígitos, `one-time-code` (no Android: SMS/OTP autofill quando aplicável pelo backend; para TOTP de autenticador, colar + teclado numérico), botão desabilitado até completar 6 dígitos (`src/pages/login.tsx:255-278`) e "Voltar ao login" que limpa o desafio (`:135-139`, `:280-288`).
- Tratamento 429 nas duas etapas com mensagem do servidor + toast (`:47-53`, `:106-112`) — é o único lugar do app onde 429 já é tratado corretamente; o nativo deve generalizar esse padrão (§4).

**Simplificar ou sair no MVP**

- **Passkey no login: remover do MVP até o backend funcionar.** Hoje o botão só exibe toast "indisponível" (`src/pages/login.tsx:151-158`, `:399-409`); criar passkey em Perfil chama CHALLENGE/REGISTER (`src/pages/profile.tsx:488-557`) e o servidor responde 501 para tudo exceto DELETE (`src/pages/api/auth/passkey.ts:118`, `:155-159`), exigindo sessão autenticada mesmo para login (`:51-57`). Exibir o botão no nativo sem backend é promessa quebrada. Biometria nativa de reabertura é outra coisa (§5.4) e não depende de WebAuthn.
- **"Esqueceu a chave?"**: ou ganha backend de recuperação, ou sai do MVP. Manter um controle que só nega ajuda treina o usuário a desconfiar do app (`src/pages/login.tsx:143-149`).
- **Registro**: manter a tela, mas guiada pela flag do servidor (`src/pages/register.tsx:15-21`). Se a distribuição nativa for privada/sideload com conta provisionada, o MVP pode ocultar "Criar Conta" e mostrar só o estado correto. Nunca mostrar formulário desabilitado como primeira impressão (`:108-213`).
- Chavões decorativos do topo ("TELEMETRIA EMS: ONLINE", "ENCLAVE TLS 1.3/FIDO2", `src/pages/login.tsx:171-188`) não devem afirmar capacidades não verificadas na tela de login (FIDO2 hoje é falso, ver acima). No nativo, badge de conexão real ou nenhum badge.

**Estados obrigatórios desta tela:** loading no submit (texto "Entrando..."/"Verificando...", `src/pages/login.tsx:276`, `:389`); erro inline `role="alert"` + toast (`:223-232`); erro de rede distinto de credencial inválida (`:78-82`, `:126-130`); 429 com espera sugerida; TOTP expirado/inválido com retorno ao campo (`:113-117`); sem sessão é o estado-base (tela pública, `src/context/AuthContext.tsx:36`).

### 3.2 Shell, sessão e navegação — `src/components/Layout.tsx`, `src/context/AuthContext.tsx`

**Essencial no mobile-first nativo**

- Bottom nav de 5 abas estáveis com rótulo visível (não só ícone), alvo ≥44px, safe-area inferior e aba ativa inequívoca (`src/components/Layout.tsx:19-68`). Manter os 5 destinos atuais (Painel, Estatísticas, Automações, Dispositivos, Configurações, `:97-103`) é a opção conservadora; a alternativa da spec PWA (Perfil no lugar de Dispositivos) exige decisão explícita (§8).
- Indicador de conexão global persistente com os 5 estados nomeados em PT e última atualização (`src/components/ConnectionStatusIndicator.tsx:28-78`). No nativo, o selo deve ficar sempre visível na AppBar (hoje o rótulo fica escondido no mobile por padrão, `showLabelOnMobile=false` em `:101-109`) — telemetria sem carimbo de frescor é o risco central do produto (§6.3).
- Sessão restaurada silenciosamente na abertura, com revalidação ao voltar ao app e ao reconectar: hoje `GET /api/auth/me` com cache do usuário (só id/e-mail/nome) em `localStorage` (`src/context/AuthContext.tsx:12`, `:45-90`), throttle de visibilidade de 30s (`:37`, `:193-201`) e preservação da sessão em erro transitório/offline (`:134-141`, `:168-173`). O nativo replica o comportamento, trocando storage por Keystore/EncryptedSharedPreferences (§5.4).
- Logout no header com confirmação implícita pela ação (hoje clique direto, `src/components/Layout.tsx:291-304` → `src/context/AuthContext.tsx:212-224`): manter em um toque só em Perfil/Config, nunca na bottom nav.

**Simplificar ou sair no MVP**

- `PwaInstallPrompt` e service worker (`src/components/Layout.tsx:337-339`; `src/pages/_app.tsx:9-23`) não têm equivalente nativo — saem por natureza.
- O header desktop denso (nav + Kiosk + avatar + sair) vira AppBar enxuta: logo, status de conexão, ação de Kiosk apenas quando fizer sentido (tablet), avatar→Perfil. Não portar tooltips de hover (`src/components/Layout.tsx:189-223`) para touch.
- O loading global de autenticação ("Carregando WattFlow...", `src/components/Layout.tsx:109-129`) vira splash nativo curto com timeout honesto: se a revalidação demorar, mostrar o shell com estado-perfil-pendente em vez de tela presa.

**Estados obrigatórios desta tela:** sem sessão → login (401 limpa cache e redireciona, `src/context/AuthContext.tsx:124-131`); erro 5xx/rede → mantém usuário e cache, não desloga (`:134-141`, `:168-173`); offline → selo Offline e dados com idade visível; voltar ao app → revalidar no máximo a cada 30s.

### 3.3 Painel/Dashboard — `src/pages/index.tsx`

É a tela mais densa do produto (1.880 linhas): bento de 8 cards (`:594` em diante), payback (`:1037-1038`), clima (`:1238`), BMS (`:1393`), ATS (`:1397`), simulador de autonomia por carga (`:1401-1610`) e logs recentes (`:1747-1756`). Carrega telemetria essencial primeiro e estatísticas pesadas em background (`:173-243`), com polling de 30s em SSE ou 8s em fallback e 120s para estatísticas (`:245-257`).

**Essencial no mobile-first nativo (acima da dobra, em ordem)**

1. **Fonte atual inequívoca** — "FONTE: SOLAR/BATERIA", "FONTE: REDE (ATS BYPASS)" ou "STANDBY" com cor por domínio (`:487-515`) e badge da última ação traduzida (`:337-368`). É a resposta nº 1 do glance.
2. **SOC + balanço instantâneo** — SOC hero com "—" honesto quando não há leitura (`:610-621`), potência solar, saída e líquido (solar − saída, `:315-318`).
3. **Autonomia e economia resumidas** — estimativa de autonomia (`:709-746`) e economia financeira (`:777` em diante) em um card cada, valores "—" quando ausentes (padrão de `src/pages/statistics.tsx:260-271`).
4. **Estado de tempestade** — banner Auto-Storm quando ativo (`src/components/StormAlertBanner.tsx:40-108`, com reserva %, pré-recarga, hora do disparo e CTA Gerenciar) e banner Modo Tempestade manual com ação de desativar (`src/pages/index.tsx:415-454`).
5. **Ações primárias** — Sincronizar (desabilitado sem configuração, `:540-551`) e Modo Tempestade (`:519-538`), ambos com feedback inline persistente (`syncFeedback`, `:557-574`) além do estado do botão.
6. **Tarifa atual** compacta (`TariffStatusBadge`, `:484`).
7. **"Atualizado há Xs"** sempre visível junto aos números — hoje o ciclo é sinalizado como "SSE" ou "8s" (`:470-475`), mas o nativo deve mostrar idade do dado, não só o modo de transporte.

**Simplificar ou sair no MVP**

- **Logs Recentes como lista secundária/colapsável**, não como bloco de abertura: são diagnóstico, não glance. Manter versão mobile em cards (spec `Especificacao-PWA-Mobile-UX.md:93-99` já previa cards `md:hidden` vs tabela) com vazio honesto ("registrados automaticamente pelos ciclos…", `src/pages/index.tsx:1865-1867`).
- **Simulador de Autonomia por Carga**: valioso, mas é ferramenta de planejamento — no MVP vira primeira seção de Dispositivos ou um card recolhido com CTA "Gerenciar Aparelhos". **Corrigir o destino do CTA atual**, que aponta para `/settings` (`:1609`) quando o gerenciador de aparelhos vive em Dispositivos (`src/pages/devices.tsx:1523-1684`).
- **Widgets BMS/ATS/Clima/Payback completos saem da home do MVP**: entram como atalhos/resumos de 1 linha ("Saúde da bateria: OK · 38°C", "ATS: 87% de vida útil") com drill-down. Manter os componentes completos em Estatísticas/Dispositivos.
- Toggles otimistas de aparelho no simulador têm rollback correto (`:143-171`) — manter esse padrão no nativo, nunca otimismo sem reversão.

**Estados obrigatórios desta tela:** loading em camadas (essencial imediato, analítico depois, `:237-257`) sem skeleton que mascare "—"; vazio = banner não-configurado com CTA BYOK (`:577-592`); erro de sync/storm inline com retry (`:278-292`, `:306-312`); offline = valores congelados com idade + selo Offline, nunca zeros novos; 429 hoje não tratado aqui (sync/storm genéricos) — o nativo deve mapear 429 para "tente em instantes" sem perder o feedback inline.

### 3.4 Automações — `src/pages/automations.tsx`

Cinco grupos de regras em um formulário único com Salvar explícito e Restaurar Padrões: (1) Limiares ATS por SOC (`:533`), (2) Auto-Storm (`:645`), (3) Solar Smart Charging (`:726`), (4) Tarifa Branca/Time-of-Use (`:802`), (5) Operação Diurna e Histerese Adaptativa (`:881`). Estado inicial vem de `/api/automations` + `/api/settings` em paralelo, com guarda `isMounted` (`:173-264`); previsão solar alimenta o grupo 5 com fallback silencioso quando falha (`:236-256`).

**Essencial no mobile-first nativo**

- **Grupo 1 (limiares SOC) completo no MVP**: dois sliders com clamp cruzado (liga ≥50, desliga ≤60, nunca se cruzam — `:266-282`), master toggle da automação (`:112`) e explicação em linguagem de intenção ("liga a bateria em X%, volta à rede em Y%"), não só "Limiar de ligar saída AC" (`:571`, `:610`).
- **Salvar explícito com estado sujo visível**: botão fixo inferior "Salvar Alterações" desabilitado sem edição, "Salvando..." durante o POST (`:454-462`). No nativo, barra de ação fixa + indicador "alterações não salvas" (hoje ausente: sair e voltar perde edição sem aviso).
- **Feedback de sucesso/falha por grupo**: o submit hoje grava ATS primeiro e settings depois (`:339-403`); se o segundo falhar, o primeiro já persistiu e a mensagem é genérica (`:395-403`). O nativo deve reportar "limiares salvos; regras avançadas falharam — tentar de novo" ou o backend deve oferecer salvamento transacional (§8). Nunca toast de sucesso total em salvamento parcial.
- **Restaurar Padrões com confirmação e aviso de não-persistência**: hoje restaura só o estado local e dispara toast de sucesso antes de salvar (`:284-323`) — falso positivo clássico. No nativo: confirmar, marcar formulário como sujo, e só afirmar sucesso após o Salvar responder.

**Simplificar ou sair no MVP**

- **Grupos 2–5 como seções recolhíveis "avançado"** em ordem decrescente de adoção provável: Auto-Storm (proteção, alto valor), Tarifa Branca (economia, depende de tarifa horária real), Smart Charging (recarga AC), Diurna/Adaptativa (refino). Cada um com toggle no cabeçalho da seção (`:649`, `:730`, reusar padrão), resumo de 1 linha quando fechado e **nunca** um único formulário rolável de 600+ linhas como hoje.
- Campos de tempo da Tarifa Branca (início/fim ponta e intermediário, `:811-846`) viram time pickers nativos; potência mínima/máxima do Smart Charging (`:122-127`) vira stepper com unidade fixa "W" para evitar erro de digitação.
- Previsão solar do grupo 5 é contexto, não controle: mostrar como rodapé informativo com estado "sem previsão" honesto quando a chamada falha (hoje fallback silencioso `:253-255` deixa lacuna sem explicação).

**Estados obrigatórios desta tela:** loading inicial sem sobrescrever edição do usuário (há guarda `hasUserEditedAtsRef` em `:163`, `:186-190` — manter equivalente); erro de carregamento com retry (hoje só `console.error`, `:229-233` — tela abre com defaults silenciosamente, risco de salvar por cima sem saber); erro de validação cruzada inline (`:329-336`); erro de rede no salvar preservando edição local; offline = salvar bloqueado com explicação (regra física não pode enfileirar silenciosamente); 429 não tratado hoje (`:353-411` genérico) — mapear para espera.

### 3.5 Estatísticas — `src/pages/statistics.tsx`

Cinco seções: potência instantânea com sparklines (`:615-709`), gasto e balanço acumulado (`:727-847`), economia financeira (`:873-1009`), curva multitemporal com abas Hoje vs Ontem/24h/7d/30d (`:1009-1032`, `:1100-1368`), payback (`:1631-1632`), saúde ATS (`:1696-1699`), BMS/térmica (`:1798-2028`) e projeção de cargas (`:2035-2098`), mais modal de exportação CSV/PDF (`:2368`; `src/components/ReportExportModal.tsx:131-207`). É a tela com o melhor padrão de honestidade de dados do app: sem leituras, tudo vira "—" (`:243-271`).

**Essencial no mobile-first nativo**

- **Resumo do dia legível em 10 segundos**: solar gerado (kWh), consumo (kWh), balanço e economia estimada (R$) com "—" quando `totalReadingsCount=0` (`:759`, `:797`, `:839`, `:1656-1689`).
- **Curva multitemporal tocável**: gráfico SVG com tooltip por toque e contenção de borda (requisito já especificado em `Especificacao-PWA-Mobile-UX.md:105-111`); no nativo, scrubbing com dedo, legenda fixa e leitura do ponto selecionado em texto (acessibilidade), nunca só hover.
- **Seletor de período com rótulo verdadeiro**: corrigir o título "(Últimos 30 Minutos)" (`src/pages/statistics.tsx:405-410`) que contradiz as abas 24h/7d/30d (`:1029-1032`). No nativo o título reflete o range selecionado.
- **Exportar/compartilhar**: botão de toolbar (`:427-433`) abre modal com período, delimitador `;`/`,` e formato CSV/PDF (`src/components/ReportExportModal.tsx:38-39`, `:131-161`). No Android, o destino natural é a share sheet do sistema (Downloads + compartilhar), não `<a download>` de blob (`:614-625` em Dispositivos usa o mesmo padrão web).
- **"Última sincronização há Xs"** (`:418-426`, `:390`) — manter no nativo como prova de frescor, com teto honesto (minutos/horas, não "aguardando" eterno).

**Simplificar ou sair no MVP**

- **Payback completo sai do MVP mobile**: manter um card-resumo ("economia acumulada vs CAPEX", saldo) com drill-down; a curva de amortização longa (`:1631-1632`) é leitura de desktop/tablet. Pré-requisito: CAPEX configurado em Settings (§3.7); sem CAPEX, o card deve dizer "configure o investimento para ver o retorno", não projetar com zero escondido.
- **Painel BMS/térmica e projeção de cargas**: resumos de 1 linha no MVP (temperatura atual com faixa Normal/Moderado/Crítico `:303-334`; "sem telemetria BMS neste modelo" quando aplicável, padrão já presente em `:1891-1898`, `:2004`), detalhe completo em Dispositivos.
- **Polling de 2s sai**: trocar por SSE (já consumido via `useLiveTelemetry` em `:111`) + refresh ao trocar período/retomar visibilidade. Manter 2s drena bateria e dados móveis sem ganho de leitura (a curva é histórica).
- Tabela histórica em telas largas vira cards verticais no mobile (spec `Especificacao-PWA-Mobile-UX.md:99-101`) — no nativo, cards sempre.

**Estados obrigatórios desta tela:** loading do histórico com opacidade reduzida sobre o conteúdo anterior (`:1100-1113`) e texto "Carregando dados do histórico..." (`:1129-1135`); vazio = "Nenhuma leitura consolidada disponível para este período." (`:1368`) e "Nenhuma amostra salva" (`:2164`) com orientação (sincronizar/aguardar primeiro ciclo), nunca gráficos zerados; erro do histórico inline com retry (`historyError`, `:127`, `:1114-1116`) — corrigir o contraste: hoje o erro de `/api/statistics` é só `console.error` (`:170-175`) e o usuário vê "—" sem saber por quê; offline = última curva com idade visível; sem sessão → login global.

### 3.6 Dispositivos — `src/pages/devices.tsx`

Quatro blocos: Saúde da Bateria & BMS (`:703-1066`, com presets de modelo `:44-51`, `:953-974` e parâmetros térmicos/capacidade), ATS Tomzn + fadiga de contatores (`:1078-1232`), Simulador de Autonomia Residencial (`:1218-1371`), Calibração & Teste de Comutação (`:1381-1523`) e Gerenciador de Aparelhos (`:1523-1882`).

**Essencial no mobile-first nativo**

- **Saúde BMS como leitura, não como promessa**: SOH, ciclos, temperatura e capacidade com "—" quando o modelo não expõe (`:512-516` já deriva null correto); limites nativos da estação com origem declarada ("sincronizado via app EcoFlow", `:877`) e handshake — hoje o texto é literalmente "Último handshake BMS: —" (`:882`): no nativo, mostrar data real ou "sem handshake registrado", nunca travessão decorativo.
- **Estado ATS ao vivo**: fonte ativa derivada de telemetria (`:549-551`), ciclos atuais/vida útil e barra de desgaste (`:380-397`) — manter, sempre com idade do dado.
- **Teste de comutação só com confirmação forte e trava de reentrância**: hoje exige digitar LIGAR/DESLIGAR/TELEMETRIA (`:409-454`) — padrão correto de fricção proporcional — mas a auditoria companheira PixelCraft (C01) provou janela de double-submit de 180ms no fechamento do modal (`docs/android-native/auditoria-frontend-pixelcraft.md`, achado C01). No nativo: desabilitar confirmar + Enter por gesto durante voo, chave de idempotência por comando, feedback "executando… aguardando confirmação do equipamento" e **leitura de retorno** (novo estado via telemetria) antes de declarar sucesso. O incremento local de ciclos (`:485-489`) deve vir do retorno do servidor, nunca do cliente.
- **Aparelhos/cargas**: criar (nome, categoria, W, ícone — `:243-293`), excluir e simular autonomia; o cálculo local é útil no MVP (`:344-378`), mas ver alerta de falsa precisão abaixo.
- **Salvar parâmetros de hardware** (capacidade, ciclos ATS, limites térmicos — `:202-241`) como ação separada e nomeada, não misturada a credenciais.

**Simplificar ou sair no MVP**

- **Simulador "automático" por slider manual sai do MVP**: hoje coexistem dois simuladores (por aparelhos selecionados `:344-378` e por slider de carga `:529-539`) que podem divergir na mesma tela. MVP: um só modelo mental (aparelhos marcados → autonomia estimada). O slider fica para Fase 2 unificado.
- **Presets de modelo como atalho, não como verdade**: pills de Wh (`:953-974`) pré-preenchem a capacidade; manter o campo numérico editável e rotular a origem do valor ("preset DELTA 2 Max" vs "personalizado", `:521-524`).
- **Varredura de barramento e exportar diagnóstico** (`:553-640`): viram ações secundárias no rodapé ("Diagnóstico"), fora do fluxo principal; a varredura precisa de copy honesta sobre o que ela pode encontrar via backend atual.

**Estados obrigatórios desta tela:** loading de aparelhos com texto (`:1690`); vazio de aparelhos com CTA de cadastro (hoje a lista vazia não orienta); erro de teste com resumo + mensagem do EcoFlow separadas (`:471-506` — manter os dois campos); **excluir aparelho exige confirmação** (hoje direto, `:295-330`); alerta crítico de falsa precisão: a simulação assume SOC 100% quando a telemetria não chegou (`:349-352`) — no nativo, sem SOC real a autonomia deve sair como "—" com aviso, jamais como número calculado de um SOC inventado; 429 não tratado (teste/varredura usam mensagens genéricas `:577-594`) — mapear.

### 3.7 Configurações/BYOK — `src/pages/settings.tsx`

Seções: (1) EcoFlow Developer Open API (`:843-1050`), (2) Canais de Notificação incl. Web Push/Telegram/WhatsApp (`:1061-1297`), (3) Relatório Noturno (`:1297-1372`), (4) Alertas Críticos (`:1372-1442`), (5) Parâmetros Econômicos & CAPEX (`:1442-1628`), (6) Tarifas Avançadas (`:1629` em diante). Um único submit envia tudo (`:275-339`).

**Essencial no mobile-first nativo**

- **BYOK como fluxo guiado de 3 passos, não como seção de formulário**: (a) onde pegar Access Key/Secret no portal EcoFlow (link + instrução curta); (b) colar/confirmar credenciais; (c) descobrir dispositivos, **escolher** o serial na lista e testar conexão. Hoje a descoberta seleciona automaticamente o primeiro dispositivo (`:358-367`) — em contas com mais de uma estação, o app pode orquestrar o equipamento errado em silêncio. No nativo: lista com nome/serial/online, seleção explícita, confirmação "controlar DELTA 2 Max · SN …?" antes de salvar.
- **Segredos tratados como segredos**: o backend já modela bem — nunca devolve o secret, só `has…Secret` + máscara, e limpa os inputs após carregar (`:160-166`, `:182-195`); o input usa máscara com olho para o valor digitado (`:995-1019`). Manter e somar no Android: Keystore para rascunho local apenas se necessário, aviso de colar ("valor colado fica visível; veriifique"), botão copiar da Access Key com aviso de área de transferência (`:981` hoje copia sem fricção), e nunca exibir secret salvo — campos salvos aparecem como "salvo ·••••• (toque para substituir)".
- **Status de conexão nomeado por seção**: o ribbon atual mostra "API Conectada · Latência Xms" / "API em Falha · mensagem" / quota (`:643-671`, `:1048-1050`). No nativo, cada seção salva/testa sozinha: "Testar conexão EcoFlow", "Testar Telegram", "Testar WhatsApp", "Testar push" já existem como ações (`:390-448`, `:545-585`) — viram o feedback primário, e o Salvar destas seções não mistura credenciais com tarifa.
- **Alertas críticos como matriz legível**: os 5 gatilhos (blackout, retorno de rede, sobrecarga, risco térmico, falha ATS — toggles em `:120-126`, linhas `:711-750`) com canal por item e cooldown (`alertCooldownMinutes`, `:126`) explicado em linguagem simples ("no máximo 1 alerta igual a cada 10 min").

**Simplificar ou sair no MVP**

- **Um POST gigante sai**: credenciais, notificações, relatório, alertas e economia/CAPEX em 6 blocos salvam separadas, cada um com seu botão e feedback (`:281-319` é o anti-padrão). Se o backend mantiver endpoint único, a UX nativa ainda pode salvar por seção enviando o agregado, mas deve reportar sucesso por seção.
- **WhatsApp (CallMeBot) e Telegram viram Fase 2 do nativo** se o push nativo for o canal prioritário (§5.1): manter as superfícies, mas não bloquear o MVP por três canais. O MVP de notificações é push do sistema + toggles de alerta.
- **Parâmetros econômicos/CAPEX em segundo nível**: tarifa referência, CAPEX, inflação, meta de payback (`:128-140`, `:1452` em diante) são configuração anual — devem morar atrás de "Economia e tarifas" com os defaults atuais explícitos (R$ 0,92/kWh etc.), não disputar a primeira dobra com o BYOK.

**Estados obrigatórios desta tela:** erro de carregamento com retry (hoje feedback de erro existe, `:250-258` — manter); descoberta vazia com orientação ("nenhum dispositivo vinculado a esta conta", `:368-373`); descoberta com erro de credencial distinguindo "chave inválida" de "rede" (`:374-384`); push sem suporte/permissão negada com caminho para ajustes (hoje suporta via `Notification.permission`, `:261-273`, `:634`); salvar mostrando seção afetada; offline bloqueando salvar/testes com explicação; 429 hoje genérico em tudo (`:326-338`) — mapear por ação, principalmente "Testar" repetido.

### 3.8 Perfil e Segurança — `src/pages/profile.tsx`

Seções: identidade/postura (`:698-843`), Dados Pessoais (`:844`), Segurança & Senha (`:974`), 2FA TOTP (`:1129`), Passkeys (`:1341`) e Sessões Ativas (`:1447`).

**Essencial no mobile-first nativo**

- **Dados pessoais com elevação proporcional**: trocar e-mail exige a senha atual (`:273-281`) — manter; nome/e-mail com feedback inline por campo além do toast.
- **Troca de senha completa**: regras 12–128 no cliente (`:322-334`), medidor de força com checklist (`:646-666`), mostrar/ocultar nos três campos (`:88-89`). No nativo, o medidor é feedback, não bloqueio além do mínimo do servidor.
- **2FA TOTP com QR escaneável**: setup gera secret + QR (`:369-391`) e verificar exige código + senha atual (`:394-432`); desativar exige senha em modal (`:434-469`). No Android, escanear o QR com a câmera do autenticador deixa de ser "copiar secret manualmente" (hoje há copiar com timeout de 2s, `:611-615`) — o QR exibido deve ter alternativa "mostrar código" para quem usa outro aparelho.
- **Sessões ativas legíveis e revogáveis**: lista com dispositivo/IP/criada/último uso/expira e selo "sessão atual" (modelo em `:57-65`), revogar uma com confirmação nomeada (`:222-266`) e "encerrar todas as outras" (`:184-220`). Substituir `window.confirm` (`:186`, `:224`) por bottom sheet nativo com consequência explícita. Estados 400 (sessão atual) e 404 (já revogada) já são tratados (`:231-242`) — manter a distinção.
- **Logout** aqui (e no header): uma ação, volta ao login, limpa cache local (`src/context/AuthContext.tsx:212-224`).

**Simplificar ou sair no MVP**

- **Passkeys: ocultar por completo até o backend sair do 501** (`src/pages/api/auth/passkey.ts:155-159`). A seção atual (`src/pages/profile.tsx:1341` em diante) e o cadastro (`:471-578`) são uma promessa quebrada demonstrável; no nativo, exibir "em breve" é pior que não exibir. Registrar como bloqueado por backend no backlog (§7).
- **"Nível de blindagem" gamificado sai ou vira texto factual**: hoje a postura é uma fórmula inventada no cliente — 42 base, 84 com 2FA, +8 por passkey até 16 (`:668-671`), com rótulos "Blindado/Reforçado/Básico". Isso cria falsa sensação de segurança mensurada. No nativo: checklist factual ("2FA ativo · 1 passkey · sessão atual expira em X dias"), sem score.
- Hash decorativo "SHA-256 [0x7F4A...B91E]" e ID forjado quando sem dados (`:622`, `:712`) saem: identidade real ou ausência honesta.

**Estados obrigatórios desta tela:** loading de perfil e de sessões separados (`:71`, `:114`, `:1465-1481`); erro de sessões com retry (`sessionsError`, `:115`, `:1481` em diante — hoje há toast, manter estado inline); vazio de sessões além da atual; erro de rede em cada formulário preservando o digitado; 2FA = código errado vs senha errada distinguíveis (`:420-428`, `:457-465`); sem sessão → login global.

### 3.9 Kiosk/Wall Panel — `src/pages/kiosk.tsx`

Tela sem Layout, fundo OLED preto (`:284`), Wake Lock (`:88-118`), fullscreen (`:120-135`), controles com auto-hide de 5s (`:137-157`), relógio de 1s (`:69-86`), polling de estatísticas a 2s (`:191-194`) + SSE (`:54-58`), 3 colunas (Solar `:425`, gauge SOC `:503`, Cargas `:634`) e rodapé com diagrama ATS de 4 nós (`:694-790`) e widgets compactos (`:802-804`).

**Essencial no mobile-first nativo**

- **Glance macro**: SOC gauge central com cor por faixa (≤25% erro, ≤50% âmbar, demais primary — `:253-265`), solar e carga em números grandes tabulares, fonte ATS no rodapé. Tipografia gigante é requisito de parede (spec `Especificacao-Estatisticas-Avancadas-Kiosk.md:121` — visível a 3–5m), não estilo.
- **Manter a tela acordada e imersiva**: WakeLock nativo (`FLAG_KEEP_SCREEN_ON`/WakeLock permission) + immersive sticky; reaquisição ao voltar do background (espelhar `:104-118`). **Aviso de bateria do próprio aparelho** deve existir no kiosk nativo (hoje inexistente): tablet em tomada deve mostrar "carregando" ou esconder o ícone, nunca confundir com a bateria da casa.
- **Controles que somem** (5s, hoje `mousemove/touchstart/keydown` `:137-157`) e voltam com um toque; sair do kiosk exige gesto deliberado (hoje botão Painel `:393-401`) — no nativo, saída atrás do auto-hide + confirmação leve para não sair por toque acidental na parede.
- **Valores ou "—"**: o contrato atual é correto — sem leituras recentes, solar/carga/SOC/temperatura viram null e texto "sem leitura"/"Sem histórico hoje" (`:196-243`, `:355`, `:473`, `:673`). Portar exatamente esse contrato.

**Simplificar ou sair no MVP**

- **Kiosk no telefone é tela secundária**: o valor está em tablet/parede. No MVP de telefone, o kiosk pode ser Fase 2 ou um modo de tela cheia simples reutilizando o glance do Dashboard; o wall panel completo (3 colunas + diagrama) é should para tablet (§7). Não bloquear o lançamento do telefone por ele.
- **Pílulas superiores ricas** (células/SOH/ciclos/EMS/clima, `:321-364`) colapsam no telefone: relógio + fonte ATS + SOC bastam; o resto vai para o rodapé compacto.
- **Heurística de fonte ATS simplificada sai**: hoje, sem `isAcOutputEnabled`, o kiosk infere bateria quando `lastAction !== "BATTERY_LOW_RECHARGE"` (`:246-251`) — ou seja, quase sempre "bateria". No nativo, fonte desconhecida deve ler "fonte não confirmada" (§6.3).

**Estados obrigatórios desta tela:** loading inicial breve sem números falsos (`isLoading`, `:60`, `:182-184`); vazio/sem leitura com "sem leitura" persistente (não piscar zeros); offline = moldura "sem conexão" + última leitura com idade, pois um wall panel congelado parecendo ao vivo é o pior modo de falha; reconexão automática com backoff (já no hook, `src/hooks/useLiveTelemetry.ts:319-338`); sem sessão → login (o provedor global cobre, `src/pages/_app.tsx:25-41`).

---

## 4. Sistema transversal de estados (vale para todas as telas)

O app atual já tem bons fragmentos (honestidade "—", selo de conexão em 5 estados, banners inline), mas cada tela inventa o seu. O nativo precisa de **um** sistema único de estados, implementado uma vez no design system e reutilizado em todas as telas:

| Estado | Contrato visual/comportamental no nativo | Evidência atual a generalizar |
| :--- | :--- | :--- |
| **Loading** | Esqueleto por conteúdo (não spinner de tela cheia), textos "Carregando…" herdados, conteúdo anterior mantido com opacidade/calendário de frescor visível quando é refresh | "Carregando WattFlow..." global (`src/components/Layout.tsx:109-129`); histórico com fade (`src/pages/statistics.tsx:1100-1135`); camadas essencial/analítico (`src/pages/index.tsx:237-257`) |
| **Vazio (sem dados)** | "—" para métricas + frase de orientação com próximo passo (sincronizar, configurar BYOK, aguardar ciclo); nunca zeros fabricados nem gráfico zerado | `hasReadings` + `fmtUnit`/`reading` (`src/pages/statistics.tsx:243-271`); "Nenhuma leitura consolidada…" (`:1368`); banner não-configurado (`src/pages/index.tsx:577-592`) |
| **Erro** | Erro inline na seção (não só toast), mensagem do servidor quando existir, botão "Tentar de novo", edição local preservada em formulários | Padrão bom: `historyError` (`src/pages/statistics.tsx:127`, `:1114-1116`), `syncFeedback` (`src/pages/index.tsx:557-574`). Padrão ruim a eliminar: erro só no console (`src/pages/statistics.tsx:170-175`; `src/pages/automations.tsx:229-233`) |
| **Offline** | Selo Offline persistente + idade do último dado em cada bloco; polling/SSE pausados com retomada imediata ao reconectar; salvar/testar bloqueados com explicação (nada de fila silenciosa para comando físico) | `useVisibilityPolling` pausa e dispara ao voltar (`src/hooks/useVisibilityPolling.ts:74-96`, `:111-122`); estados OFFLINE/RECONNECTING (`src/hooks/useLiveTelemetry.ts:165-185`, `:310-317`) |
| **Sem sessão (401)** | Limpa cache de identidade, volta ao login preservando destino pós-login quando seguro; **não** deslogar em 5xx/rede (preservar sessão local e avisar) | `src/context/AuthContext.tsx:124-141`, `:160-173`; rotas públicas `:36` |
| **429 (rate limit)** | Mensagem "Muitas tentativas — aguarde alguns instantes", herdando `data.message` do servidor, botão desabilitado com contagem quando houver `Retry-After`; nunca repetir o submit automaticamente | Hoje só login/TOTP/registro tratam (`src/pages/login.tsx:47-53`, `:106-112`; `src/pages/register.tsx:60-65`). Backend limita também teste de comutação, descoberta, push e notificações — telas que hoje caem em erro genérico (`src/pages/api/test-control.ts:52-54`; `src/pages/api/devices/discover.ts:52-54`) |

**Regras transversais de leitura honesta** (extraídas dos melhores trechos atuais e obrigatórias no nativo):

1. Valor ausente é "—" ou texto ("sem leitura"), nunca 0 — regra já codificada em `src/pages/statistics.tsx:260-271` e `src/pages/kiosk.tsx:196-243`.
2. Toda métrica de telemetria carrega idade ("há 12s" / "há 3 min") ou o selo global de conexão está visível no mesmo bloco.
3. Sucesso de escrita só é afirmado após resposta + **leitura de retorno** quando o efeito é físico (comutação, storm, limiares).
4. Toast é reforço; o estado primário é inline e persistente até ser dispensado ou substituído.

---

## 5. Oportunidades nativas de alto valor

### 5.1 Push inteligente (o ganho nº 1 do nativo)

Hoje o "push" é Web Push de navegador (`src/pages/settings.tsx:450-585`, endpoints `/api/push/public-key|subscribe|test`) ou mensageiros (Telegram/WhatsApp). O backend já pensa em eventos: toggles de alerta para blackout, retorno de rede, sobrecarga, risco térmico e falha ATS, com cooldown anti-spam (`src/pages/settings.tsx:120-126`). O nativo transforma isso em canal do sistema:

- **Tempestade**: Auto-Storm acionado e encerrado, e Modo Tempestade manual alterado (aproveitar a semântica de `src/components/StormAlertBanner.tsx:66-74`: reserva, pré-recarga, ATS retida); deep link para o Painel com o banner em foco.
- **Bateria**: cruzamento do limiar inferior (prestes a voltar à rede), SOC crítico configurável, retomada de rede após blackout.
- **Automação executada**: troca de fonte pela ATS (solar/bateria ↔ rede) — só quando houver mudança de estado confirmada pelo backend, agrupada pelo cooldown existente para não vibrar a cada ciclo.
- **Saúde**: risco térmico e falha de comutação (os mesmos gatilhos de `src/pages/settings.tsx:725-750`).
- **Permissão com priming**: pedir `POST_NOTIFICATIONS` (Android 13+) **no momento de valor** ("quer ser avisado quando a bateria estiver acabando?"), nunca na primeira tela. Título/corpo sempre com o fato + consequência + ação de abrir o app; **nenhum botão de ação que comute equipamento na notificação no MVP** (§6.2).
- Pré-requisito de backend (fora do escopo UX, mas bloqueante): transporte FCM/APNs substitui o VAPID atual; o cadastro de dispositivo nativo precisa coexistir com o Web Push de navegador durante a transição. Sem isso, o push nativo não sai do papel — registrar como dependência no plano (§8).

### 5.2 Widget de tela inicial e atalhos

O glance que hoje exige abrir a PWA vira widget Android:

- **Widget médio (essencial)**: SOC %, solar W, saída W, fonte atual (Rede/Solar-Bateria), autonomia resumida e "há Xs". Estados: sem dados → "—" + "toque para sincronizar"; offline → moldura âmbar com idade. Atualização por trabalho periódico enxuto + refresh ao abrir o app; **nunca** prometer tempo real no widget.
- **Widget pequeno/1×1 (desejável)**: SOC + fonte apenas.
- **Atalhos de launcher**: Painel, Estatísticas, Kiosk (tablet), Automações. **Não** criar atalho "Ligar saída AC" ou "Modo Tempestade" de um toque — atalho físico sem contexto é o anti-padrão do §6.2. Atalho leva à tela; a ação mora na tela, com confirmação proporcional.

### 5.3 Leitura de telemetria em tempo real sem drenar bateria

O contrato atual é bom e deve ser portado 1:1: SSE `/api/telemetry/stream` primário, polling `/api/dashboard-status` a 5s como fallback (`src/hooks/useLiveTelemetry.ts:85-87`, `:236-308`), backoff 2s→15s com jitter (`:319-338`), pausa total em background/offline e refresh imediato ao voltar (`src/hooks/useVisibilityPolling.ts:74-96`). No nativo:

- Ciclo de vida atrelado à visibilidade da tela (começar/parar com STARTED do lifecycle), uma única conexão compartilhada por todo o app — corrigir por design o defeito atual de conexões duplicadas (indicador + página abrem SSE próprios; ver achado C02 em `docs/android-native/auditoria-frontend-pixelcraft.md`).
- Números tabulares com transição curta (o rail de SOC já anima 500ms em `src/pages/index.tsx:623-632`); proibido piscar layout a cada snapshot.
- Feedback de troca de fonte enquanto o app está aberto: flash discreto no selo de fonte (e vibração curta opcional desligada por padrão) — nunca som/vibração que simule alarme sem o usuário ter pedido push.
- Modo economia OS respeitado: em `RESTRICTED`/`battery saver`, cair para o polling espaçado e dizer isso no selo ("atualização econômica").

### 5.4 Biometria para reabrir (sem confundir com passkey)

- **O que é**: `BiometricPrompt` (impressão digital/rosto do Android) que desbloqueia a sessão local guardada no Keystore após timeout de background configurável (sugestão: imediato ao reabrir se >5 min em background; configurável em Perfil: "exigir biometria ao abrir").
- **O que não é**: não substitui senha+TOTP server-side, não é login por passkey/WebAuthn (backend em 501, `src/pages/api/auth/passkey.ts:155-159`) e não autoriza comando físico sozinho. A copy deve ser literal: "Desbloquear com biometria" → cai no app já autenticado; fallback por PIN do aparelho e depois senha WattFlow.
- **Step-up proporcional**: exigir biometria (ou senha) de novo antes de: editar credenciais BYOK, executar teste de comutação, desativar 2FA, revogar todas as sessões. É fricção barata porque acontece pouco e protege o irreversível (§6.2).
- Sem biometria disponível: degradação silenciosa para o fluxo atual (sessão restaurada), nunca tela de erro.

### 5.5 Momentos nativos extras (valor sem inventar escopo)

- **Onboarding BYOK com câmera**: escanear o QR do setup 2FA (Perfil) e, quando aplicável, o serial na etiqueta da estação — reduz o erro de digitação do passo mais frágil (§3.7).
- **Share sheet para relatórios**: CSV/PDF de Estatísticas e diagnóstico de Dispositivos pelo compartilhamento do Android, com prévia do período.
- **Kiosk como modo de aparelho**: `KEEP_SCREEN_ON` + immersive + condução para não deixar o tablet dormir; opcionalmente, modo "tela de parede" com acesso direto na primeira execução em tablet.
- **Relatório noturno como resumo no app**: o toggle/horário já existem (`src/pages/settings.tsx:116-118`); no nativo, a última edição aparece como card no Painel ("Resumo da noite") — leitura, não novo canal.

---

## 6. Riscos de UX na migração e diretrizes

### 6.1 Perda de sessão na troca PWA → nativo (risco certo, fricção evitável)

- A sessão web vive num cookie `HttpOnly` (`wattflow_session`, `src/infrastructure/auth/sessionHelper.ts:9`, `:317`) preso à origem do navegador/TWA. **Ela não migra para o app nativo** — não há como transferir esse cookie com segurança, e o cache local atual guarda só id/e-mail/nome, nenhum token (`src/context/AuthContext.tsx:75-90`). Todo usuário PWA fará login de novo no app instalado. Isso é esperado e aceitável **se** for comunicado, não se for descoberto.
- Diretrizes: (a) tela de primeira abertura nativa com uma frase honesta — "Entre com a mesma conta da web. Suas configurações e automações continuam no servidor."; (b) pós-login, aterrissar direto no Painel (nunca em tour que atrase o glance); (c) durante a transição, PWA e nativo coexistem — sessões são independentes e a lista de Sessões Ativas em Perfil (`src/pages/profile.tsx:1447`) passará a mostrar os dois aparelhos, o que deve ser explicado na própria lista ("este aparelho" para a sessão nativa).
- **Bug de expectativa a corrigir na migração**: quem desmarca "30 dias" e passa pelo TOTP recebe 30 dias mesmo assim, porque o submit do 2FA não envia `rememberMe` (`src/pages/login.tsx:98-101`) e o backend assume `true` (`src/pages/api/auth/login-2fa.ts:99`, validade em `:215-237`). No nativo, propagar a escolha pelas duas etapas é requisito, não detalhe. E a copy deve refletir o contrato real (30 dias vs 1 dia, §3.1).
- Dependência fora da UX, mas com sintoma de UX: os POSTs autenticados por cookie passam por proteção CSRF de Origin/Host (`src/infrastructure/auth/sessionHelper.ts:39-96`). Um cliente nativo sem Origin correspondente tende a receber bloqueio genérico em salvar/testar. O plano precisa decidir o contrato de auth nativa (token bearer ou cookie+Origin) **antes** de prometer telas de escrita; ver §8 e `docs/android-native/auditoria-sentinel.md`.

### 6.2 Confirmações de controle físico: fricção proporcional, nunca invertida

Hoje a fricção está invertida: o Modo Tempestade (ação diária, consequência real sobre a reserva) liga com um toque sem confirmação (`src/pages/index.tsx:259-292`, `:519-538`), enquanto o teste de comutação em Dispositivos exige digitar a palavra (`src/pages/devices.tsx:409-454`) — e mesmo assim tem janela de double-submit comprovada (PixelCraft C01). Diretrizes para o nativo:

1. **Classificar por reversibilidade e consequência**, não por tela. Nível 1 (política reversível: limiares, toggles de regra) = salvar explícito + resumo do que mudou. Nível 2 (estado físico imediato: storm manual) = bottom sheet com consequência em 1 frase ("A bateria ficará reservada e a casa usará a rede até você desativar") + confirmar; **desativar** pode ser um toque, porque desfazer é seguro. Nível 3 (comutação forçada de teste) = palavra digitada ou biometria + trava de reentrância + idempotência.
2. **Toda ação física tem 3 tempos visíveis**: "enviando…" → "aguardando confirmação do equipamento" → estado lido de volta da telemetria. Sucesso só no 3º tempo (§4, regra 3). Em falha/timeout, copy honesta: "não confirmamos a troca — verifique o Painel" (nunca "falhou" quando na verdade é "desconhecido").
3. **Nunca** comando físico direto por widget, atalho de launcher, botão de notificação ou gesto acidental (swipe). Nativo entra pela tela, com contexto, sempre.
4. Botões destrutivos/irreversíveis (excluir aparelho, revogar sessões, desativar 2FA, substituir secret) exigem confirmação nomeada com o objeto ("Excluir Geladeira (320W)?") — hoje excluir aparelho não confirma (`src/pages/devices.tsx:295-330`) e sessões usam `window.confirm` genérico (`src/pages/profile.tsx:186`, `:224`).

### 6.3 Falsa sensação de controle (o risco silencioso)

Trechos atuais que afirmam mais do que sabem — o nativo deve tratar como anti-padrões nomeados, não como detalhes:

| Anti-padrão | Onde | Correção de UX no nativo |
| :--- | :--- | :--- |
| Autonomia calculada com SOC 100% inventado quando a telemetria não chegou | `src/pages/devices.tsx:349-352` | Sem SOC real → "—" + "aguardando telemetria" |
| Fonte ATS inferida ("bateria") por exceção, quase sempre | `src/pages/kiosk.tsx:246-251` | Sem sinal confiável → "fonte não confirmada" |
| `isAcOutputEnabled` inferido de `output > 0` no fallback de polling | `src/hooks/useLiveTelemetry.ts:281-284` | Marcar origem inferida no selo quando for o caso; preferir o campo do stream |
| Contador de ciclos incrementado no cliente após POST presumido | `src/pages/devices.tsx:485-489` | Ciclos vêm do servidor/telemetria, nunca de incremento local |
| Toast de sucesso ao "Restaurar Padrões" antes de persistir | `src/pages/automations.tsx:284-323` | Restaurar = editar formulário; sucesso só após Salvar |
| Score de segurança inventado ("blindagem 84%") | `src/pages/profile.tsx:668-671` | Checklist factual sem percentual |
| Salvamento parcial (1º endpoint ok, 2º falha) reportado como erro/sucesso único | `src/pages/automations.tsx:339-403` | Feedback por grupo ou transação única no backend (§8) |
| Telemetria sem idade visível quando o SSE cai para polling de 8s | `src/pages/index.tsx:470-475` | Idade do dado sempre visível (§4) |

Regra-mãe: **mostrar o que se sabe, de onde se sabe e há quanto tempo se sabe.** O padrão "—" de Estatísticas/Kiosk (`src/pages/statistics.tsx:260-271`) é o comportamento desejado em todo o app.

### 6.4 BYOK com credenciais sensíveis (fricção certa no lugar certo)

- O momento BYOK é o mais sensível e o mais propenso a erro: colar Access Secret longo, escolher o serial errado, trocar de estação depois. A fricção certa ali é: seleção explícita de dispositivo (nunca auto-select do primeiro, `src/pages/settings.tsx:358-367`), teste de conexão antes de declarar sucesso, confirmação com nome+serial ao trocar a estação controladora, e caminho de "substituir secret" separado de "editar o resto".
- A fricção errada é espalhar essa fricção pelo uso diário: nada de pedir senha/biometria a cada consulta; step-up só nas ações do §5.4.
- Privacidade prática no Android: secret nunca em log, nunca em parâmetro de intent/deep-link, campo com `FLAG_SECURE` opcional na tela BYOK, e aviso ao copiar a Access Key (`src/pages/settings.tsx:981`) sobre a área de transferência compartilhada.
- Mensagens de erro de credencial devem distinguir "chave inválida", "dispositivo não encontrado nesta conta" e "sem rede" — hoje a descoberta já separa parte disso (`src/pages/settings.tsx:368-384`); portar e nomear por campo.

### 6.5 Diretrizes gerais (fricção baixa, confiança alta)

- **Glance antes de tudo**: Painel responde em <5s; nenhuma tela nativa abre com modal, tutorial ou pedido de permissão.
- **Uma fricção por ação, proporcional ao dano**: a matriz do §6.2 é o teto — não empilhar confirmação + biometria + palavra digitada na mesma ação.
- **Toda tela responde "o que mudou, quando e como eu sei"**: idade do dado, origem (SSE/polling/Kiosk) e estado pós-ação lidos de volta.
- **Desfazer quando existir, confirmar quando não**: storm desliga num toque; excluir aparelho e trocar serial confirmam.
- **Offline é estado normal**, não erro: selo + idade + comandos bloqueados com explicação curta, sem perder edições locais em formulários (rascunho local com validade declarada).
- **Texto em português claro de operação**: "casa na bateria", "casa na rede", "reserva de tempestade em 85%" — vocabulário concreto já presente nos banners (`src/components/StormAlertBanner.tsx:66-74`) vale mais que jargão de barramento na camada primária; jargão fica no drill-down (Dispositivos).

---

## 7. Backlog de telas do app nativo (prioridade must/should/could)

Ordem pensada para um MVP de telefone que já entrega glance + controle seguro + ativação BYOK, sem bloquear em backend de push/passkey. "Bloqueado por" indica dependência fora da UI.

### MUST — sem isso o app não substitui a PWA

| # | Tela/fluxo | Escopo mínimo | Evidência-base |
| :--- | :--- | :--- | :--- |
| M1 | Splash + restauração de sessão + gate de biometria opcional | Restaura sessão Keystore, revalida `GET /api/auth/me`, preserva sessão em 5xx/rede; biometria ao reabrir (§5.4) | `src/context/AuthContext.tsx:116-210` |
| M2 | Login + TOTP + registro condicional | §3.1 inteiro; `rememberMe` propagado nas duas etapas; 429 tratado | `src/pages/login.tsx:33-133`; `src/pages/register.tsx:15-86` |
| M3 | Shell: bottom nav 5 abas + selo de conexão + AppBar | §3.2; uma conexão SSE compartilhada app-wide | `src/components/Layout.tsx:97-103`, `:230`; `src/hooks/useLiveTelemetry.ts:415-449` |
| M4 | Painel glance | Fonte, SOC/balanço, autonomia/economia-resumo, banners storm, Sincronizar, Modo Tempestade (confirmação nível 2), tarifa, idade do dado, banner não-configurado | `src/pages/index.tsx:405-621` |
| M5 | Automações — núcleo | Grupo 1 (limiares SOC + master) completo; grupos avançados recolhíveis com salvar por feedback de grupo | `src/pages/automations.tsx:266-282`, `:325-415` |
| M6 | Estatísticas — leitura | Resumo do dia, curva tocável com ranges, economia; export CSV/PDF via share sheet | `src/pages/statistics.tsx:1009-1368`; `src/components/ReportExportModal.tsx:131-207` |
| M7 | Dispositivos — leitura + cargas | BMS/ATS em leitura honesta, parâmetros de hardware, gerenciador de aparelhos com exclusão confirmada, simulador único | `src/pages/devices.tsx:202-378`, `:1523-1882` |
| M8 | Settings BYOK | Fluxo guiado 3 passos com seleção explícita de serial e teste de conexão; segredos mascarados | `src/pages/settings.tsx:341-388`, `:843-1050` |
| M9 | Perfil mínimo | Dados, troca de senha, logout; sessões ativas com revogação confirmada | `src/pages/profile.tsx:268-363`, `:1447` em diante |
| M10 | Sistema de estados transversal | §4 inteiro (loading/vazio/erro/offline/401/429) como componentes do DS | §4 |

### SHOULD — alto valor logo após o MVP (ou em paralelo se o backend destravar)

| # | Tela/fluxo | Escopo | Evidência-base / dependência |
| :--- | :--- | :--- | :--- |
| S1 | Push nativo inteligente | Storm, bateria, troca de fonte, térmica/falha ATS, com priming e deep links (§5.1) | **Bloqueado por**: transporte FCM/APNs no backend (hoje Web Push VAPID, `src/pages/settings.tsx:450-541`) |
| S2 | Widget de tela inicial | Médio (SOC/fonte/autonomia/idade) + pequeno; atalhos de launcher sem comando físico (§5.2) | Novo no nativo |
| S3 | Automações avançadas completas | Auto-Storm, Tarifa Branca com time pickers, Smart Charging, Diurna/Adaptativa (§3.4) | `src/pages/automations.tsx:633-1030` |
| S4 | Teste de comutação físico | Palavra/biometria + idempotência + leitura de retorno (§3.6) | `src/pages/devices.tsx:409-510`; corrigir C01 do PixelCraft |
| S5 | Kiosk wall panel (tablet) | 3 colunas OLED, WakeLock, auto-hide, bateria do aparelho (§3.9) | `src/pages/kiosk.tsx:88-804` |
| S6 | Settings completo | Alertas críticos + cooldown, relatório noturno, econômicos/CAPEX por seção (§3.7) | `src/pages/settings.tsx:1061-1712` |
| S7 | 2FA no Perfil | Setup com QR escaneável + verificar/desativar com senha (§3.8) | `src/pages/profile.tsx:365-469` |
| S8 | Payback em Estatísticas | Card-resumo no MVP vira curva completa quando houver CAPEX | `src/pages/statistics.tsx:1631-1632` |

### COULD — depois, sem bloquear valor

| # | Tela/fluxo | Nota |
| :--- | :--- | :--- |
| C1 | Login/criação por passkey | **Bloqueado por backend (501)** — `src/pages/api/auth/passkey.ts:155-159`. Não exibir a opção até existir verificação WebAuthn completa; biometria local (M1) cobre a reabertura |
| C2 | Simulador avançado (slider + perfis) | Unificar os dois simuladores atuais (`src/pages/devices.tsx:344-378` e `:529-539`) num modelo só |
| C3 | Canais Telegram/WhatsApp no nativo | Superfícies de teste já existem (`src/pages/settings.tsx:390-448`); priorizar depois do push nativo (S1) |
| C4 | Varredura de barramento e diagnóstico avançado em Dispositivos | Ações secundárias (`src/pages/devices.tsx:553-640`) |
| C5 | Widget de lockscreen / Glance | Avaliar após S2 medir uso |
| C6 | Recuperação de senha | Hoje só toast (`src/pages/login.tsx:143-149`); entra quando houver backend de reset |

### Ordem sugerida de construção

M10 (DS/estados) → M1+M2 (acesso) → M3+M4 (glance) → M8 (ativação BYOK, pode inverter com M4 se o backend nativo atrasar) → M5 → M6/M7 → M9 → S3/S4/S6 → S1/S2/S5/S7/S8 → C1–C6 conforme destravamentos.

---

## 8. Métricas de sucesso, growth e decisões em aberto

### 8.1 KPIs que provam (ou refutam) a migração

Sem instrumentação nova não há como saber se o nativo rendeu. Mínimo viável de eventos (privacidade: nunca conteúdo de segredo, só nomes de tela/ação):

| Momento | KPI | Pergunta que responde |
| :--- | :--- | :--- |
| Ativação | % de logins novos que concluem BYOK (serial selecionado + teste ok) em D0 | O fluxo guiado (§3.7) destravou o funil que hoje termina em settings? |
| Tempo até o valor | Mediana login → primeiro Painel com telemetria real | O glance é imediato ou o restore/biometria atrapalha? |
| Hábito | Aberturas/semana do Painel e do widget; % de sessões que duram <30s (glance) | O widget substitui aberturas vazias e retém o glance? |
| Confiança | % de ações físicas com leitura de retorno confirmada vs "desconhecido" | A matriz do §6.2 está honesta na prática? |
| Push | Opt-in rate no priming; abertura por tipo (storm, bateria, troca de fonte); opt-out | Quais eventos importam e quais viram spam (ajustar cooldown, `src/pages/settings.tsx:126`)? |
| Economia percebida | Visitas a Estatísticas/exportações por usuário ativo/mês | A prova de valor está sendo usada (renovação) ou só decorando? |
| Segurança | Logins com 2FA, revogações de sessão, step-ups concluídos/abandonados | Biometria/step-up protegem sem expulsar uso? |
| Retenção | D7/D30 do app nativo vs baseline PWA/TWA | O nativo reteve melhor que o invólucro atual? |

### 8.2 Decisões que o CPO/Maestro precisa arbitrar antes da implementação

1. **IA da bottom nav**: manter Dispositivos+Configurações (código atual) ou trocar Dispositivos por Conta/Perfil (spec PWA antiga)? Recomendação PulseDesign: manter as 5 atuais no MVP (usuários já aprendidas no web) e dar ao Perfil entrada permanente no avatar da AppBar + item em Configurações. Decidir antes de desenhar o shell (M3).
2. **Registro no nativo**: distribuição privada (conta provisionada → ocultar cadastro) ou pública (flag do servidor manda)? Afeta M2 e a copy de primeira abertura.
3. **Contrato de auth nativa** (com backend/Sentinel): token bearer novo vs cookie com Origin aceito pelo CSRF (`src/infrastructure/auth/sessionHelper.ts:39-96`)? Sem isso, M5/M8/S4 são telas que falham. Incluir `rememberMe` nas duas etapas do login e alinhar "1 dia vs sessão" (§3.1/§6.1).
4. **Salvamento transacional de Automações/Settings**: backend oferece salvamento por grupo ou tudo-ou-nada? Define se o feedback é por seção (UX) ou a correção é de contrato (§3.4/§3.7).
5. **Push nativo**: FCM entra no MVP (puxa S1 para must) ou Fase 2? Se Fase 2, o MVP não promete canal push do sistema — só Web Push enquanto a PWA coexistir.
6. **Passkey**: investir no backend WebAuthn completo ou aposentar a promessa (remover botões/seção)? Enquanto 501 (`src/pages/api/auth/passkey.ts:155-159`), a recomendação é ocultar (C1).
7. **Kiosk**: MVP inclui tablet/wall panel ou telefone primeiro? Recomendação: telefone primeiro (S5 para tablet), com o glance do Painel reutilizável em tela cheia simples.
8. **Confirmação do Modo Tempestade**: aceitar o nível 2 do §6.2 (sheet com consequência ao ligar, um toque ao desligar) ou manter um toque nas duas direções por hábito atual? Recomendação PulseDesign: nível 2 — é a única fricção nova proposta em todo o documento, e protege a reserva que é o coração do valor do storm.

### 8.3 Fechamento

A PWA atual já contém as decisões de produto certas nos lugares certos — honestidade de dados em Estatísticas/Kiosk, confirmação digitada no teste físico, banners explicativos de tempestade, sessão longa com revalidação tolerante a falhas. O trabalho do nativo não é redesenhar o produto: é **portar essas decisões trocando o invólucro** (cookie/sessão, Web Push, SW/instalação), **corrigir as fricções invertidas e as falsas certezas nomeadas no §6.3**, e **ativar os dois canais que só o nativo tem** — push do sistema e widget de glance. Se M1–M10 forem entregues com o sistema de estados do §4 e a matriz de fricção do §6.2, o app nativo substitui a PWA sem perda de função e com ganho líquido de retenção. Tudo além disso (S1–S8, C1–C6) é sequenciamento, não pré-requisito.








