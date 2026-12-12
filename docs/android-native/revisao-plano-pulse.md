# Revisão PulseDesign — Plano do App Android Nativo (UX e decisões de produto)

> **Papel:** PulseDesign (Produto/UX/UI/CPO/Growth) · **Tipo:** revisão somente-leitura do plano. Nenhuma alteração foi feita no plano nem em código nesta revisão.
> **Fontes cruzadas:** `docs/android-native/plano-app-nativo.md` (decisões §1, navegação §3.7, telas por marco §5, questões abertas §9) × `docs/android-native/inventario-produto-ux.md` (backlog M1–M10/S1–S8/C1–C6 na §7 e as 8 decisões de arbitragem na §8.2).
> **Segurança:** a nota "Credenciais EcoFlow (PROD)" não foi lida e nenhum serviço de produção ou `.env` real foi usado.

## VEREDITO: APROVADO COM AJUSTES

O plano adota corretamente a substância das minhas recomendações de produto/UX e as transforma em decisões fechadas rastreáveis (D-04, D-09, D-11, D-12, D-13 em `plano-app-nativo.md:41-51`), com contratos de backend (§2), defesa contra concorrência (§4) e mapa de telas por marco com aceite mensurável (§5). Das 8 decisões do inventário (§8.2, `inventario-produto-ux.md:463-470`), **6 estão fechadas e ratificadas por esta revisão** (D1 IA, D3 auth, D5 push Fase 2, D6 passkey oculta, D7 telefone-primeiro, D8 storm nível 2) e **2 seguem abertas com dono e prazo nomeados** (D2 registro/distribuição e D4 transacionalidade) — **nenhuma decisão ficou sem dono**. Os três endereçamentos pedidos foram feitos: passkey oculta, storm com confirmação proporcional no M2 e fim da auto-seleção de serial na descoberta BYOK.

O veredito não é "APROVADO" puro por três bloqueios de texto/aceite no próprio plano (B1–B3 abaixo) — todos baratos de corrigir no documento antes do marco afetado abrir, nenhum estrutural, nenhum exigindo redesenho. A ordem de telas por marco respeita a jornada para a conta já configurada no servidor; para a conta nova ainda não configurada, a ativação BYOK chega tarde (M5) e o CTA correspondente no M1 está sem destino decidido (B1).

Contagem desta revisão: **3 bloqueios** (B1–B3) + **8 ajustes não-bloqueantes** (A1–A8) + pré-condições de marco já declaradas pelo próprio plano (gateadas, não são defeitos do plano).

---

## 1. As 8 decisões de arbitragem: fechadas, abertas com dono, ou órfãs?

Fonte das decisões: `inventario-produto-ux.md:463-470` (§8.2, itens 1–8). Fonte do fecho: `plano-app-nativo.md:594-607` (§9.1), decisões D-01..D-14 na §1.2 (`:34-51`).

| # | Decisão (inventário §8.2) | Estado no plano | Juízo PulseDesign |
| :--- | :--- | :--- | :--- |
| D1 | IA da bottom nav: manter Dispositivos+Configurações ou trocar por Perfil (`:463`) | **Fechada — manter as 5 atuais** (D-12, `:49`; §9.1 `:600`), Perfil no avatar + Configurações | **Ratifico.** Era minha recomendação. Reabertura exige evidência de uso, com dono CPO nomeado (`:600`). Correto. |
| D2 | Registro: distribuição privada (ocultar) vs pública (flag manda) (`:464`) | **Aberta** (`:601`): plano implementa as duas vias; copy de 1ª abertura depende da via | **Aberta com dono e prazo** — CPO/distribuição, decidir antes do copy final do M1 (`:601`). Aceitável: não bloqueia scaffold nem o comportamento (flag off ⇒ entrada some, §10.1 `:666`). Sem dono seria bloqueio; com dono+prazo, é gestão correta. Monitorar no spike (A7). |
| D3 | Contrato de auth nativa (Bearer vs cookie+Origin) (`:465`) | **Fechada por adoção — Bearer dual** (D-04/D-05, `:41-42`; §2; §9.1 `:602`), incluindo propagação de `rememberMe` e verdade 30d vs 1d (§2.3 `:124-125`) | **Ratifico.** Fecha exatamente o risco do inventário §6.1 (`inventario-produto-ux.md:347`): contrato nasce antes das telas de escrita (§2.9 `:199`). Único resíduo é redacional: o "`marco (b)`" indefinido no "Bloqueado-por" (`:602`) — ver A7. |
| D4 | Salvamento transacional Automações/Settings (`:466`) | **Aberta** (`:603`): piso = parcial honesto (§4 C07); preferência registrada = transacional único p/ Automações, por-seção p/ Settings; sem backend transacional, M3/M5 abrem com waiver cross-device datado | **Aberta com dono e prazo** — CPO/backend, antes do contrato de escrita do M3 (`:603`). A preferência registrada é a que recomendei no inventário (§3.4). O piso honesto (nunca "salvo" silencioso, §5.3 `:370`) torna a espera segura. Correta como decisão de marco, não como fecho fingido. |
| D5 | Push FCM no MVP ou Fase 2 (`:467`) | **Fechada como Fase 2 (M7)** (D-09 `:46`; §2.7 `:175-176`; §9.1 `:604`); MVP não promete push do sistema | **Ratifico.** Era minha classificação S1 SHOULD bloqueada por backend FCM (`inventario-produto-ux.md:418`). A Fase 0 de servidor (§2.7 `:174`, P0-12 §7.1 `:483`) pode andar em paralelo sem prometer nada ao usuário. Conciliação das três fontes está explicitada em `:604` — exemplar. |
| D6 | Passkey: investir em WebAuthn ou aposentar a promessa (`:468`) | **Fechada como ocultar** (D-11 `:48`; §5.6 `:394`; §6.3 V3 `:440`) até o backend sair do 501 | **Ratifico.** Ocultar sem botão e sem seção "em breve" (§5.6) é exatamente a correção pedida no inventário §3.8/C1. "Investir" vira projeto de servidor separado com gatilho nomeado (`:605`). |
| D7 | Kiosk: MVP tablet ou telefone primeiro (`:469`) | **Fechada como telefone primeiro** (§9.1 `:606`; M7 §5.7 `:402`), wall-panel completo com device real ≥1h | **Ratifico.** Minha recomendação (§3.9 do inventário). O glance fullscreen de telefone reutiliza o Painel — sem bloquear o MVP. |
| D8 | Confirmação do Modo Tempestade: nível 2 ou um toque (`:470`) | **Fechada como nível 2** (D-13 `:50`; §5.2 `:352`; §9.1 `:607`), distinta da palavra tipada do test-control | **Ratifico.** Era minha recomendação explícita (inventário §6.2/§8.2.8) e a única fricção nova proposta. O plano ainda separa corretamente os três níveis (política N1, storm N2, teste N3). |

**Síntese:** 6 fechadas (todas por adoção da recomendação do inventário, com racional e gatilho de reabertura) + 2 abertas **com dono nomeado e prazo ancorado em marco** (D2 antes do copy do M1; D4 antes do contrato de escrita do M3). Não há decisão órfã. O padrão do §9.1 de **não fingir fecho sem arbitragem** (`:596`) é o comportamento que pedi — aprovo a forma e o conteúdo.

---

## 2. A ordem de telas por marco respeita a jornada?

Tradução de marcos publicada e honesta (o plano declara que M1–M7 são invenção dele, §5.0 `:323-335`). Mapeamento contra meu backlog (`inventario-produto-ux.md:399-442`):

| Marco do plano | Meu backlog absorvido | Leitura de jornada |
| :--- | :--- | :--- |
| M1 Acesso somente-leitura (§5.1) | M10 (DS/estados, dobrado no marco), M1/M2/M3/M4-leitura | Correto: sessão→login/TOTP→glance. Storm/sync **ausentes ou desabilitados nomeados** (`:339`) — nunca fingindo agir. Ressalva B1 (CTA BYOK). |
| M2 Controle+storm fixture (§5.2) | M4-ações + S4 (antecipado, com trava) | Correto **porque é fixture**: nenhuma escrita física real antes das pré-condições P0-5..P0-8 (§7.1). A jornada de controle só abre com readback (§4). |
| M3 Automações (§5.3) | M5 + S3 (recolhíveis) | Correto: núcleo primeiro, avançado recolhível com feedback por grupo. Ressalva B2 (load-failure). |
| M4 Estatísticas/export (§5.4) | M6 + S8-resumo | Correto: prova de valor lê do servidor; polling 2s sai explicitamente (`:378`). |
| M5 BYOK + Dispositivos (§5.5) | M8 + M7 | Conteúdo correto e fiel (§3.7/§3.6 do inventário); **posição tardia para conta nova** — ver abaixo. |
| M6 Perfil/sessões/segurança (§5.6) | M9 + S7 (2FA) | Correto: perfil completo com biometria e passkey oculta. Logout de dispositivo já nasce no M1 (§2.3 `:129`). |
| M7 Kiosk/push/widget (§5.7) | S1 + S2 + S5 | Correto como Fase 2; critérios de entrada por item precisam de uma frase (A6). |

**Ressalva de jornada (conta nova vs já configurada).** Para quem já tem EcoFlow configurado no servidor (caso real dominante hoje), a ordem M1→M6 é a jornada certa: tudo lê/enxerga antes de escrever. Para a conta recém-criada **sem BYOK**, o momento de ativação (primeira telemetria real) só chega no M5, depois de Estatísticas vazias no M4 — e o banner "não-configurado" do M1 aponta para um destino que ainda não existe. O plano percebe o problema (§10.1 passo 9, `:664`) e o deixa como "decisão de copy do spike", sem dono. É o bloqueio B1: barato, mas precisa sair do limbo antes do M1 fechar o aceite.

Fora isso, a ordem **não inverte** a jornada em nenhum ponto material: escrita nunca precede contrato (§2.9 `:199`), controle físico nunca precede idempotência/readback (§5.2 pré-condição `:352`), e nada de Fase 2 bloqueia M1–M6 (`:335`).

---

## 3. Estados obrigatórios por tela (loading/vazio/erro/offline/401/429)

Juízo geral: **o plano tem sistema único de estados** — loading em camadas, vazio "—"+orientação, erro inline com retry preservando edição, offline com idade+bloqueio de escrita, 401→login preservando sessão em 5xx, 429 com espera (`plano-app-nativo.md:561`, §8.2) — implementado sobre erros tipados (§3.8 `:267`) e regras de transporte (§3.5 `:249-255`: refresh single-flight, `RateLimited(retryAfter)`, outbox que **nunca** dispara comando físico ao reconectar). Isso é exatamente a matriz do meu inventário §4 (`inventario-produto-ux.md:278-292`). A cobertura abaixo lê o aceite **por tela** na §5: onde o aceite nomeia o estado, marco ●; onde só o transversal cobre, marco ◐; onde nem o aceite nem o transversal do marco nomeiam, marco ○.

| Tela/marco | Loading | Vazio | Erro | Offline | 401 sem sessão | 429 | Fonte no plano |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| Splash/sessão (M1) | ◐ | n/a | ● 5xx não desloga | ● não desloga | ● kill/force-stop N06 | ◐ transversal | §5.1 `:343`; §3.5 `:251` |
| Login/TOTP (M1) | ◐ | n/a | ● inválidas/campo/reuso | ◐ transversal | ● sem sessão antes do TOTP N03 | ● TOTP/replay §5.1 `:345` | §5.1 `:344-345`; §2.3 `:124-125` |
| Registro (M1) | ◐ | n/a | ● senha<12 por campo N05 | ◐ | ● flag off some/bloqueia | ◐ transversal | §5.1 `:346` |
| Painel glance (M1) | ○ | ● não-configurado+"—" | ◐ resumos sem fabricar (C10) | ● "—"/idade, 1 conexão N07–N09 | ● gate de sessão §6.3 V8 `:445` | ◐ transversal | §5.1 `:347`; §3.5 `:249` |
| Storm/sync/teste (M2) | ● 3 tempos | n/a | ● failure-200 N15, desconhecido reconcilia | ● bloqueia+explica `:255` | ● refresh/replay §2.3 `:138` | ● N16 sem rajada | §5.2 `:352-358` |
| Automações (M3) | ○ **load-failure** | ◐ "sem previsão" | ◐ parcial por grupo; **load ○** | ● escrita bloqueada `:255` | ● transversal | ◐ transversal | §5.3 `:364-370` → **B2** |
| Estatísticas (M4) | ◐ epoch | ● "—" sem leituras | ◐ por corpo §6.5 | ◐ idade/SAF | ● transversal | ◐ transversal | §5.4 `:374-380` |
| BYOK/Settings (M5) | ◐ | ● desc. vazia orienta N25 | ● N24 segredos, canal por corpo V7 | ● testar/salvar bloqueia | ● transversal | ◐ "Testar" rápido §3.5 | §5.5 `:384-390` |
| Dispositivos (M5) | ◐ | ● sem SOC real = "—" | ● readback §4 | ● transversal | ● transversal | ◐ transversal | §5.5 `:384`; §6.2 `:429` |
| Perfil/sessões (M6) | ○ sessões | ◐ "este aparelho" | ○ erro sessões sem linha de aceite | ◐ transversal | ● revoga→SSE cai §2.4 `:149` | ◐ transversal | §5.6 `:394-398` → **A3** |
| Kiosk/push/widget (M7) | ◐ | ● "sem leitura" | ◐ "fonte não confirmada" | ● offline/cold N26/N27 | ● transversal | n/a leve | §5.7 `:402-406` |

Leitura: **401 e 429 estão fechados no transporte** (§3.5) e chegam a todas as telas por construção — melhor que o web atual (429 só no login). **Offline** está fechado como contrato (§3.5 `:255`: bloquear escrita, nunca enfileirar comando). Os furos restantes não são de arquitetura, são de **aceite por tela**: o teste da §5 pode passar sem exercitar (a) loading em camadas do Painel, (b) load-failure em Automações e (c) loading/erro de sessões em Perfil. (a) e (c) são ajustes A2/A3; (b) é bloqueio B2 porque o modo de falha concreto (defaults editáveis 90/30 herdados do `useState` web, `src/pages/automations.tsx:110-111`) **sobrescreve configuração real** se o Salvar abrir.

---

## 4. Fricção proporcional: confirmações físicas e BYOK

### 4.1 Controle físico — endereçado, em três níveis sem mistura

O plano fecha exatamente a matriz do inventário §6.2: **N1 política reversível** (salvar explícito + feedback por grupo, §5.3 `:364`), **N2 storm manual** (sheet de consequência ao ligar, um toque ao desligar — D-13 `:50`, §5.2 `:352`), **N3 teste físico** (palavra tipada sob trava de voo, §5.2 `:352`, com aceite N10–N18 incluindo cancelar=0/enviar e kill-reconcilia-nunca-reenvia, `:357`). Toda ação em 3 tempos com readback (`:352`), idempotência por chave (§2/§4, P0-8 `:479`) e outbox que reconcilia por leitura em vez de reenviar (§3.5 `:255`) — a janela de double-submit C01 do web morre por construção e por teste (`:357-358`). Bônus corretos: banner de storm reaparece por `triggeredAt` a cada novo disparo (fecha o dismiss-local do web) e widget/atalhos/deep links **nunca** executam comando (§5.7 `:406`; §3.7 `:263`; §8.3 `:565`).

Único cuidado: a pré-condição do M2 admite **waiver formal** no lugar de SEN-05/SEN-06 resolvidos (`:352`). Aceito **somente** porque o marco é fixture-only com equipamento real proibido em qualquer marco (§1.1 `:32`). Recomendação registrada como ajuste A8: o waiver do M2 não pode ser citado como precedente para escrita real em M3+.

### 4.2 BYOK — endereçado, com a fricção no lugar certo

O §5.5 (`:384`) implementa meu §3.7/§6.4 quase literalmente: onboarding guiado em 3 passos, **escolher** serial explicitamente, seções salvando separadas com teste próprio, segredos só `has*`/máscara com campo salvo "salvo •••• (para substituir)", exclusão de aparelho confirmada, simulador único sem SOC fabricado. Camada de segurança coerente: secret nunca persistido no aparelho (§2.5 `:159`), nunca em log/rota (§8.2 `:558`), `FLAG_SECURE` opcional (§8.3 `:565`), chave tratada como sensível com cópia avisada (§6.3 V10 `:447`) e aceite N24 em três camadas (`:388`). A rota real de descoberta é fixada (`/api/devices/discover`, §6.3 V2 `:439`) — o plano ainda descobre e nomeia o bug da rota fantasma do web, o que aumenta minha confiança no restante.

Falta um degrau operacional, registrado como A4: a **troca** de estação já configurada (re-descobrir com outra conta/equipamento) não tem passo de confirmação nomeado no aceite — o passo 3 cobre o onboarding inicial. Correção de uma linha no §5.5.

### 4.3 Os três endereçamentos pedidos, um a um

1. **Passkey oculta (501):** endereçado em três camadas — decisão D-11 (`:48`), tela M6 sem botão e sem "em breve" (`:394`), contrato que trava o 501 e mantém o endpoint inalterado (§2.3 `:133`, §6.3 V3 `:440`). Biometria local é tratada como outra coisa (§2.5 `:162`), sem confundir. ✔
2. **Storm manual sem confirmação hoje:** endereçado — D-13 nível 2 (§1.2 `:50`), M2 com sheet ao ligar (`:352`) e pré-condições de servidor P0-5/P0-7 (`§7.1 :476-478`). A fricção nova é única, proporcional e reversível no desligar. ✔
3. **Auto-seleção do primeiro serial:** endereçado — "nunca auto-seleção silenciosa do 1º serial" (§5.5 `:384`), com descoberta explícita no passo 3 do onboarding e aceite N25 para indisponibilidade (`:388`). ✔

---

## 5. Bloqueios (corrigir no texto do plano antes do marco afetado abrir)

São três, todos de redação/aceite — nenhum exige mudar arquitetura, ordem de marcos ou decisão já fechada.

- **B1 — CTA BYOK do M1 sem destino decidido.** §5.1 promete "banner não-configurado com CTA BYOK" (`plano-app-nativo.md:339`), mas a tela BYOK só existe no M5 (§5.5 `:384`), e o §10.1 passo 9 confessa o limbo: "CTA leva à tela com estado 'ativação no próximo marco' ou à web? **Decisão de copy do spike**" (`:664`), sem dono nomeado. Um CTA clicável para lugar inexistente reprova o próprio princípio do plano ("nunca botão que finge agir", `:339`).
  **Correção concreta:** fechar já no plano (dono: PulseDesign/CPO no spike do M1, antes da UI do Painel): no M1 o banner é **status informativo não-navegável** ("Sua estação ainda não foi conectada. A configuração guiada chega na etapa de ajustes.") e o CTA navegável só nasce no M5; reescrever a frase ambígua do §5.0 ("M1 pode inverter M4/M5 se o backend atrasar", `:335`) para dizer exatamente isso. Alternativa aceitável: antecipar para o M1 uma tela de estado BYOK somente-leitura — mas decidido e escrito, não deixado ao spike.

- **B2 — Automações: falha de carregamento pode abrir defaults editáveis (risco de sobrescrever regra real).** O aceite do M3 (§5.3 `:364-370`) cobre salvar/parcial/mudança externa, mas **não** nomeia o estado de load-failure. O web inicializa limiares em `useState(90/30)` (`src/pages/automations.tsx:110-111`) e hoje falha de carga cai em `console.error` com defaults na tela (inventário §3.4). Se o `UiState` nativo espelhar esse nascimento, um GET falho + Salvar destrutivo silencioso é o resultado.
  **Correção concreta:** adicionar ao aceite do §5.3: "GET inicial falhou ⇒ seção em erro inline com **Tentar de novo** e Salvar da seção **desabilitado** até leitura íntegra; nenhum default (90/30 ou outro) é apresentado como valor atual" + caso de teste irmão do N20. Não bloqueia M1/M2; bloqueia abrir o M3.

- **B3 — Biometria prometida no M1, entregue no M6 (contradição interna de aceite).** §5.1 lista "gate biométrico opcional em API 28+" entre as telas do M1 (`:339`), mas o §10.1 passo 9 coloca biometria explicitamente **fora** do M1 ("biometria (M6)", `:669`) e o §5.6 a entrega no M6 (`:394`). Um testador de M1 não tem como saber se o gate é critério de aceite ou não.
  **Correção concreta:** remover o gate biométrico do §5.1 (M1 = restauração de sessão Keystore pura, que já é o desenho do §2.5) e deixar uma frase no §5.1: "biometria de reabertura entra no M6; até lá, abrir o app usa a sessão restaurada". Se o CPO quiser biometria desde o M1, o contrário: movê-la para o M1 como aceite e tirá-la do "fora do M1" do §10.1. Uma das duas redações; as duas ao mesmo tempo, não.

---

## 6. Ajustes não-bloqueantes (melhoram o plano; nada impede seguir com eles anotados)

- **A1 — Storm/Sync no M1: fixar uma das alternativas.** §5.1 diz "desabilitados com explicação 'liberado no próximo marco' **ou ocultos**" (`:339`) e o §10.1 repete "ausentes/desabilitados nomeados" (`:664`). Aceite com "ou" vira teste ambíguo.
  **Correção (plano §5.1):** fixar **ausentes no glance do M1** (sem botão morto na primeira tela), voltando como ações reais no M2. Uma palavra troca ("ocultos") e o aceite fica binário.

- **A2 — Painel M1: aceitar o loading em camadas explicitamente.** O M1 empilha no glance, além do essencial, tarifa/clima/saúde/payback em 1-linha (§5.1 `:347`). O transversal manda "loading em camadas" (§8.2 `:561`), mas nenhum N testa que fonte/SOC cheguem **antes** dos resumos nem que resumo pendente leia "—"/carregando em vez de número velho.
  **Correção (§5.1):** adicionar linha de aceite: "essencial (fonte/SOC/idade) visível sem esperar summaries; summary pendente = '—'/loading, nunca valor anterior sem idade nova".

- **A3 — Perfil M6: dar linha de aceite aos estados de Sessões.** §5.6 (`:394-398`) fecha dados/senha/2FA/revogação, mas loading de sessões, erro com retry e vazio ("só esta sessão") não têm N próprio — no web eles existem fragmentados (`src/pages/profile.tsx:114-115`, `:1465-1481`).
  **Correção (§5.6):** adicionar N-linha: "sessões carregando = texto/esqueleto; erro = inline+retry sem derrubar o resto do Perfil; lista vazia além da atual = texto honesto; 400 atual e 404 já-revogada distinguíveis (espelhar `:231-242` do web)".

- **A4 — BYOK: confirmação ao trocar estação já configurada.** O passo 3 do onboarding (§5.5 `:384`) cobre a primeira escolha; re-descobrir para trocar o equipamento controlado não tem confirmação nomeada com nome+serial.
  **Correção (§5.5):** acrescentar ao texto do marco: "trocar a estação já configurada exige seleção explícita + confirmação 'controlar {nome} · SN {serial}' antes de salvar; cancelar preserva a estação atual".

- **A5 — Entrada do Kiosk não definida na navegação.** §3.7 fecha bottom nav e splash (`:263`), mas nunca diz por onde o usuário entra no glance fullscreen (telefone) nem no wall-panel (tablet) do M7.
  **Correção (§3.7 ou §5.7):** uma frase — ex.: "Kiosk fora da bottom nav: ícone na AppBar em telas largas/tablet e item em Configurações no telefone; saída pelo auto-hide + confirmação leve". Fecha antes do M7; não afeta M1–M6.

- **A6 — "se aplicável" do M7 substituível por critérios de entrada.** O título §5.7 (`:400`) sugere que push/widget/kiosk são opcionais em bloco, mas o corpo já tem critérios por item (device ≥1h p/ kiosk `:402`; FCM Fase 0 P0-12 p/ push; G5/G6 próprios p/ widget `:406`).
  **Correção (§5.7):** trocar o título por "M7 — Fase 2 com entradas próprias" e listar os três critérios na cabeça da seção. Evita leitura de "M7 pode não acontecer" para itens que são should comprometidos do inventário.

- **A7 — Resíduos redacionais de ownership no §9.1.** (i) D3 cita "dono CPO confirma a adoção **no marco (b)**" (`:602`) — "(b)" não é definido nesta revisão do plano; (ii) D5/D7/D8 repetem "dono CPO confirma" sem dizer onde a confirmação se registra.
  **Correção (§9.1):** trocar "(b)" para a âncora real (critério de saída da §2 em `:199` / gate G8) e registrar nesta revisão a ratificação PulseDesign das seis decisões fechadas — as confirmações restantes passam a ser só ciência do Maestro, não arbitragem pendente. Manter D2/D4 abertos como estão (donos e prazos corretos).

- **A8 — Waiver do M2 e PDF: duas amarras de uma linha.** (i) O waiver de SEN-05/SEN-06 no M2 fixture-only (`:352`) deve declarar que **expira no fim do M2** e não serve de precedente para escrita real (§1.1 `:32` já proíbe equipamento real — é só não deixar o waiver virar hábito). (ii) PDF: o §1.1 põe "PDF binário" fora do MVP (`:32`) enquanto D-10/§6.6 falam em backlog decidir (`:47`, `:459`) — as duas leituras se reconciliam com a frase do §6.6 ("Relatório (imprimir)" até gerar `%PDF` real), mas o §1.1 deve apontar para ela para ninguém "implementar PDF" no M4 por conta própria.
  **Correção:** uma cláusula de expiração em §5.2 e um remissivo "ver D-10/§6.6" em §1.1.

---

## 7. Pré-condições já declaradas pelo plano (não são defeitos; são barreiras corretas)

Para não inflar a lista de bloqueios: M2 exige P0-5/P0-6/P0-7/P0-8 ou waiver fixture-only (§5.2 `:352`, §7.1 `:476-479`); M3 exige P0-4 e a decisão D4 (§5.3 `:370`, §7.2 `:491`); M5 exige P0-10 e contrato próprio (§5.5 `:390`); M1 exige P0-1/P0-2 (inclui propagar `rememberMe`, `:473`). Essas barreiras estão **no** plano, com donos B/W/N (§7 `:465`), e é justamente por existirem que o veredito pode ser favorável: o plano não promete tela de escrita antes do contrato que a sustenta existir (§2.9 `:199`).

## 8. Fechamento

**APROVADO COM AJUSTES para seguir.** Recomendo ao Maestro: (1) corrigir B1–B3 no texto (três edições pontuais), (2) anotar A1–A8 para os marcos respectivos, (3) manter D2 e D4 abertos com o dono e o prazo já escritos — sem transformá-los em bloqueio do M1. Cumprido isso, o plano pode ser seguido como derivado: a substância de produto (jornada, estados, fricções, ocultação de passkey, seleção explícita de serial BYOK e fechamento das decisões) está correta e rastreável ao inventário.


