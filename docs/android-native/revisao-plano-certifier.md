# Revisão do Plano do App Nativo contra o DoD — Certifier

**Papel:** Analista de QA (Certifier) · **Data:** 2026-12-09 · **Objeto:** `docs/android-native/plano-app-nativo.md` (731 linhas), confrontado com `docs/android-native/plano-qa-certifier.md` (DoD (a)–(e), gates G1–G9, §4 riscos, §5 checklist) e `docs/android-native/relatorio-consolidado-auditoria.md` (AUD-01..AUD-98). Apoio: `plano-build-ci-nativo.md` (jobs M0/CI) e `plano-gitops.md` (fluxo de PRs/proteções). Nenhum plano ou código foi alterado nesta revisão; nenhum `.env` real, credencial de produção ou serviço real foi usado.

## VEREDITO: APROVADO COM AJUSTES (condicional por marco)

**Liberado para seguir:** Etapa-0 (toolchain/harness) + M1 somente-leitura, com os bloqueios B3/B4 fechados no texto do contrato.

**Não liberado:** abertura de escrita física (M2) enquanto B1 estiver aberto; declaração de release (e) enquanto B2 estiver aberto. B3/B4 fecham-se com edição de texto do plano (sem redesenho) antes da saída dos marcos indicados.

Os fundamentos estão sólidos — contrato antes de escrita (§2), stubs honestos (passkey/PDF/push fora do MVP), marcos com IDs de teste mensuráveis na maioria, remediação §7 sem promessa de “70+ no ato”. O que falta é fechar quatro furos de critério que, do jeito escrito, deixariam um marco **declarar pronto sem a evidência correspondente**.

### Bloqueios (resumo de uma linha cada; detalhe na §3)

- **B1 (§5.2):** waiver permite M2 com SEN-02/04/05/06 (P1 físicos) “compensados no cliente” — compensação não substitui ciclo/clamp/idempotência do servidor; remover o waiver e exigir P0-5..P0-8 verdes.
- **B2 (§5.0 × §5.7):** M7 mapeado a (d)+(e) inclui widget sem critério de saída, enquanto §5.7 diz “não bloqueia” — ou widget sai do caminho do release (e), ou ganha casos de aceite com IDs.
- **B3 (§2.3):** endpoint de logout do dispositivo segue indeciso (“novo, ou parâmetro explícito”) — a saída da §2.9 (CT) não é escrevível nem assinável sem nome/payload/códigos fechados.
- **B4 (§5.1 × §7.2):** SEN-12 (revogar derruba SSE) entra “junto no M1” sem nenhum caso de aceite em §5.1 — adicionar o caso revogar→stream cai→401 ao reconectar como critério de saída do M1.

---

## 1. Método e critério de julgamento

Cada marco foi julgado contra três perguntas do DoD: (i) o aceite é **mensurável e testável** por um terceiro só com o ambiente do Apêndice A do plano de QA (backend descartável + fixture)? (ii) a **ordem** é executável (caracterizar → contrato → telas; gates nomeados existem na máquina/CI descritos)? (iii) a promessa de paridade tem **oráculo possível** (contador de POST, payload golden, device real) ou depende de stub/terceiro não testável? Severidades e IDs AUD referem-se ao relatório consolidado.

## 2. O que está conforme (não reabrir)

- **Contrato antes de escrita (DoD (b)):** regra explícita em §2 (“nenhum marco que escreve começa antes”, linha 88), critério de saída em §2.9 (linha 199) e ordem M1 em §10.1 (caracterização no passo 2 antes do Bearer no passo 3). Compatibilidade aditiva com PWA/TWA em §2.8/G8 fecha a exigência “nada quebra”.
- **Stubs honestos:** passkey oculta até sair do 501 (D-11/§2.3/V3), PDF não prometido no MVP (D-10/§6.6, rótulo “imprimir”), push fora do MVP (§2.7 Fase 2/M7). Nenhum marco promete paridade sobre stub impossível nesses três pontos.
- **Aceites com número:** M1 (N01–N09, 1 conexão contada, valores da fixture), M2 (N10–N18 com contador ==1/==0), M4 (N21/N22), M5 (N24/N25) são mensuráveis e herdados do Guardian com oráculo, não “visual confere”.
- **Defesas de concorrência (§4):** separação cliente × pré-requisito de servidor por achado, vocabulário fechado (trava de voo, epoch, outbox) e regra “setup falhou = teste falhou” combatem diretamente AUD-01..16 e os falsos-verdes AUD-19.
- **Remediação §7:** pré-requisitos nomeados por marco (P0-0..P0-12), “entra junto” por marco e backlog triado com critério de entrada — nenhum P2 “some” sem dono, como exige o DoD (d).
- **M7 fora do caminho de construção:** §5.7/§2.7 corretos para M1–M6 (telefone primeiro, MVP sem push). A ressalva é só o acoplamento com o release em B2.

---

## 3. Bloqueios — critério concreto faltante e correção mínima

### B1 — §5.2 (M2): waiver de P1 físico de servidor é incompatível com o próprio §7 e com o DoD (d)

O texto de §5.2 (linha 352) admite abrir M2 com SEN-02/05/06/04 “resolvidos no servidor **ou formalmente waived com compensação de cliente + fixture-only**”. Os quatro são P1 confirmados no consolidado (AUD-03 ciclo fantasma, AUD-05 clamp 0→100W, AUD-06 storm 2×, AUD-24 sem idempotência). Compensação de cliente (readback visual, trava de voo) **não** corrige: ciclo contado no servidor sem transição real (AUD-03), aparelho recebendo 100W com DB em 0 (AUD-05) nem duplicação aceita pelo servidor (AUD-24) — esses efeitos são do servidor e invisíveis à contagem de POSTs do fake. O próprio plano já sabe disso: §4 marca esses itens como `[servidor pré-requisito] (não substituível pelo cliente)` e §7.1 os lista como P0-5..P0-8 “antes do nativo escrever”. O waiver de §5.2 contradiz §4/§7 e o DoD (d) (“zero P0/P1 abertos; P2 só com waiver”, `plano-qa-certifier.md:127`).

**Correção mínima (texto):** apagar “ou waived” de §5.2 para SEN-02/04/05/06; entrada do M2 = P0-5..P0-8 implementados **e** provados por CT/CONC contra o backend descartável real (dois atores entrelaçados), não só por contagem no MockWebServer — o fake prova emissão do cliente, não deduplicação/clamp/ciclo do servidor. Sem isso, N15/N18 podem ficar verdes com o defeito intacto.

### B2 — §5.0 × §5.7 (M7/release): widget sem critério dentro do caminho (e)

§5.0 (linha 333) mapeia M7 para “(d)+(e) release G1–G9”, mas §5.7 (linhas 400–406) declara M7 “Fase 2, não bloqueia M1–M6” e admite que o widget “não tem antecedente nos relatórios” com gates genéricos G5/G6. Resultado: ou o release (e) fica refém de um item sem casos de aceite definidos (cadência de atualização, frame stale/offline, toque→destino, consumo de bateria), ou alguém declara (e) ignorando o widget — paridade afirmada sem evidência possível, que é exatamente o vício que esta revisão deve impedir. Push e kiosk, ao contrário, têm oráculo definido (fg/bg/killed; device real ≥1h) e **devem** permanecer no caminho de (d)/(e), como já exige o plano de QA (`plano-qa-certifier.md:129,264`).

**Correção mínima (texto):** tirar o widget do caminho crítico do release em §5.0/§5.7 (pós-release opcional com G5/G6 próprios quando entrar), mantendo push-FCM e kiosk como gates de (d)/(e). Alternativa aceitável: manter widget no M7 **e** escrever seus casos de saída com IDs (refresh máximo, stale rotulado, offline âmbar, tap abre o app, zero comando), com dono e device/emulador nomeados.

### B3 — §2.3 (contrato): logout do dispositivo indeciso bloqueia a caracterização da §2.9

A saída da §2.9 (linha 199) exige “contrato caracterizado antes da mudança (b) verde” — mas §2.3 (linha 129) define o logout do dispositivo como “`POST /api/auth/logout-device` novo, **ou parâmetro explícito**”. Não se escreve CT, DTO Retrofit nem teste de revogação por família sobre uma disjunção: nome da rota, corpo, códigos de sucesso/erro e semântica de falha (5xx sem sucesso fingido) precisam ser um só contrato fechado, como todos os demais endpoints da tabela.

**Correção mínima (texto):** escolher uma forma em §2.3 (recomendação desta revisão: `POST /api/auth/logout-device` dedicado, sem parâmetro ambíguo no `/logout` existente) com request/response/códigos nomeados, e referenciá-la em §2.9 como caso CT obrigatório nos dois transportes.

### B4 — §5.1 × §7.2 (M1): SEN-12 sem caso de aceite

§7.2 promete SEN-12 (revalidação de sessão no SSE) “entra junto no M1”, e §5.6/M6 depois pressupõe “revogação derruba SSE” como fato (`plano-qa-certifier.md:246` checklist B). Mas a tabela de aceite de §5.1 (linhas 343–348) não tem nenhum caso de revogação com stream aberto — só N06 (force-stop/Back). Sem caso nomeado, o M1 sai por G1–G6 com AUD-28 aberto e o M6 herda uma premissa falsa.

**Correção mínima (texto):** adicionar linha em §5.1 (e caso em §2.9): revogar outra sessão/família com SSE aberto ⇒ stream termina no máximo em 1 heartbeat (15s) ou na próxima escrita, reconexão com access revogado = 401, sessão web do mesmo usuário preservada se não for logout-global. É testável contra fake/backend descartável com relógio fake — não exige hardware.

---

## 4. Ajustes (não bloqueiam Etapa-0/M1; fechar antes da saída do marco indicado)

- **A1 — Etapa-0 como critério de entrada em §5.1/§5.8.** §5.8 admite que G1-lint é hoje inexequível (sem ESLint) e G6-E2E é desconhecido (nunca executado), mas a tabela de M1 cobra G1–G6 sem listar P0-0 como entrada. Promover a linha “Etapa-0 verde (ESLint + ambiente E2E descartável executado uma vez)” a pré-condição nominal do M1 em §5.1 — a ordem já existe em §7.1/§10.1, só falta virar aceite.
- **A2 — G4 fatiado por marco (§5.8 × §8.4).** O piso de 80% inclui “toggle”, que só existe a partir do M2; cobrá-lo no M1 é impraticável ou vazio. Fatiar: M1 = sessão/TOTP/SSE; M2 acrescenta toggle/outbox; M3+ acrescenta saves. E fechar no §8.4 o procedimento do ratchet global nativo (medir no M1, fixar ~1pp abaixo, nunca descer — mesma regra web de `plano-qa-certifier.md:66-76`), hoje só nomeado como “ratchet MVP”.
- **A3 — Matriz física × API 36 (§1.4 × §5.8 × build-CI §3.3).** §1.4 exige suíte G5 em imagem API 36 já no M1, mas o plano de build/CI mantém o job `instrumented` em **API 35**, noturno/dispatch (não-gate de PR), com API 36 “só depois do spike” (`plano-build-ci-nativo.md:317`). Alinhar: nomear a imagem API 36 do job de milestone (dispatch manual vale como evidência de saída, não como gate de PR) e fixar o nível de API do **device físico** da matriz (hoje só “1 físico” genérico em §8.5).
- **A4 — build-tools divergente entre planos.** §1.4 fecha `buildToolsVersion 36.0.0`; o build/CI instala/verifica `build-tools;35.0.0` (`plano-build-ci-nativo.md:92-104,294,341`). Escolher um valor e alinhar os dois planos antes do spike — divergência de toolchain é a classe de defeito que o M0 existe para eliminar.
- **A5 — G3 no M1: evidência nomeada.** G3 (release assinado) no M1 esbarra no `release` manual do build/CI (só `workflow_dispatch` + Environment `production`). Declarar em §5.8 que a evidência de M1 é **um dispatch manual** com keystore de homologação fora do repo (upload key definitiva só no release (e)), e que o job de PR (`assembleStagingRelease`/`bundleProdRelease` sem assinatura) não conta como G3.
- **A6 — Fase 0 do FCM com dois calendários (§2.7 × §10).** A tabela de §2.7 diz “Fase 0 (pré-M1, só servidor)”; §10 diz “em paralelo ao M5/M6”. Unificar (recomendo paralelo M5/M6: servidor não bloqueia M1, cliente só consome no M7) para não virar pré-requisito fantasma do MVP.
- **A7 — Rate-limit do `/refresh` sem número (§2.3, ordem de middleware).** “Limite próprio por família” sem valor não é testável em CT. Fechar o número (ou remeter aos limites atuais de login com justificativa) e adicionar o caso 429 ao §2.9.
- **A8 — V9 (AL-05) sem dono na §7.** A correção do 200-sem-revogar para 501 aparece em §2.3/§6.3-V9, mas não está em §7.1/§7.2 com marco/dono, nem a caracterização do comportamento atual (200) antes da mudança. Nomear marco (sugestão: junto do M6, com CT web do comportamento atual antes) ou declarar explicitamente que o cliente trata por corpo e o servidor não muda nesta fase.
- **A9 — §2.9 cobre auth; escrita precisa da mesma caracterização prévia.** Defaults de settings (RMW integral), storm (check-then-act) e test-control (cooldown 429/`Retry-After`) devem ser caracterizados **antes** de P0-4/P0-7/P0-8 — hoje §2.9 só enumera o contrato de sessão/SSE. Adicionar três linhas CT “antes” espelhando §2.9 (é o DoD (b) aplicado item a item, `plano-qa-certifier.md:110`).
- **A10 — Clima no glance do M1 depende de provedor real (§5.1).** A API `weather/forecast` entra no Painel do M1, mas o único E2E de sucesso dessa rota depende de rede externa real (`auditoria-e2e-guardian.md:65,210`) e AUD-80 registra falha silenciosa virando “sem tempestade”. Ou o M1 ganha stub + caso “provedor fora ⇒ estado indisponível rotulado”, ou o resumo de clima sai do glance do M1 e fica no contexto Auto-Storm do M3 (onde §5.3 já exige honestidade).
- **A11 — Biometria/step-up do M6 sem casos (§5.6 × §1.4).** “Biometria opcional + step-up (BYOK, teste físico, desativar 2FA, revogar todas)” não tem nenhum caso N*/instrumentado (enrol, cancelar, fallback PIN/senha, gating API 26–27 × 28+, processo morto no meio do prompt). Adicionar 4–5 casos ou rebaixar biometria para pós-M6 — do jeito escrito, M6 sai sem provar a fricção que promete.
- **A12 — Oráculos ambíguos em M4/M5 (§5.4/§5.5).** (i) M4: dizer qual é o golden — dataset semeado no backend descartável comparado ao web, ou séries inventadas do MockWebServer (só provam renderização, não paridade numérica); N23 precisa de assert concreto para HTML/PrintManager (conteúdo capturado via intent/adapter, não “abriu o diálogo”). (ii) M5: o passo “testar” do onboarding BYOK — se for `test-control` físico, depende do M2/P0-8; declarar que é descoberta+salvar (não físico) ou nomear a dependência.
- **A13 — Transição TWA→scaffold preserva o G8 (§10.1 passo 1 × §1.3).** Remover browserhelper/`WattFlowActivity` no passo 1 destrói o alvo do smoke TWA que o próprio G8 cobra na mesma rodada. Nomear o procedimento: tag/branch do último TWA executável (ou worktree) de onde sai a evidência G8 de baseline durante o M1, até o nativo substituí-la.
- **A14 — Quem assina waiver (§5.8/§7).** “Waiver só escrito com prazo (§7 owners)” cita papéis B/W/N, não aprovadores. O plano de QA exige Certifier+Sentinel (`plano-qa-certifier.md:146`). Nomear os dois aprovadores e onde o waiver fica registrado (prazo, marco afetado, teste que reabre).
- **A15 — Ponteiros de gate (§5.8).** “G6 nativo Apêndice A” aponta para anexo de ambiente, não para o roteiro: citar os subconjuntos N01–N31 por marco (§5.1–§5.7) como oráculo do G6. E alinhar G9: §5.8 põe G9 só em M2–M6, mas §7.2/§10.1 já cobram “teste G9 2 clientes” no M1 — declarar o subconjunto G9-M1 (sessão/SSE) explicitamente para não parecer gate furado.

---

## 5. Avaliação por marco

| Marco | Aceite mensurável/testável? | Veredito Certifier |
|---|---|---|
| **M1** (§5.1) | Sim, no essencial (N01–N09 contados, kill/rede/relógio, G1–G6). Ressalvas: B3/B4, A1/A3/A10 | **Liberado após B3+B4** (texto) e A1; clima conforme A10 |
| **M2** (§5.2) | N10–N18 são exemplares, mas a cláusula de waiver (B1) esvazia a pré-condição | **Bloqueado por B1**; liberar só com P0-5..P0-8 verdes em CT/CONC no backend descartável |
| **M3** (§5.3) | N19/N20 mensuráveis; D4 (transacional × por-grupo) segue **aberta** (§9.1) e P0-4 é pré-requisito nomeado | Condicional: fechar D4 antes do contrato de escrita; sem lock, N20 cross-device não passa — waiver só via A14, nunca silencioso |
| **M4** (§5.4) | N21/N22 mensuráveis; N23 correto ao travar a decisão PDF, mas oráculo incompleto (A12) | Condicional: decisão PDF com dono/data + golden nomeado antes da saída |
| **M5** (§5.5) | N24/N25 mensuráveis; superfície BYOK é a mais sensível e está bem delimitada | Condicional: P0-4/P0-10 + clarear “testar” (A12); sem contrato de escrita caracterizado (A9) não abre a tela |
| **M6** (§5.6) | Núcleo (senha/2FA/sessões) mensurável e bem coberto no servidor; biometria sem casos (A11) | Condicional: casos de biometria/step-up ou desescopar; SEN-20 já está em §7.2-M6 ✓ |
| **M7** (§5.7) | Push: mensurável (fg/bg/killed, dedupe). Kiosk: mensurável (device real ≥1h). Widget: **não** mensurável do jeito escrito (B2) | Fora do caminho crítico de construção ✓; para (d)/(e), push+kiosk são gates, widget sai ou ganha critérios (B2) |

**Respostas diretas às quatro perguntas da missão:** (1) aceites são mensuráveis em M1/M2/M4/M5 no núcleo, com lacunas pontuais em M3 (D4), M6 (biometria) e M7 (widget); (2) a ordem de gates é executável **se** a Etapa-0 virar entrada nominal (A1) e o G5/API 36 for alinhado ao build/CI (A3/A5) — hoje §5.8 sozinha nasceria vermelha, como o próprio plano admite; (3) o contrato de **sessão** está caracterizado antes das telas de escrita (§2.9 + §10.1 passos 2–3), mas settings/storm/test-control ainda não têm sua caracterização “antes” enumerada (A9) e o logout do dispositivo não está fechado (B3); (4) **não** há promessa de paridade sobre stub impossível em passkey/PDF/push-MVP — as exceções são o widget dentro do (e) (B2), o waiver do M2 (B1) e o clima com provedor real no M1 (A10).

---

## 6. O que reapresentar para re-revisão

Diff de texto do `plano-app-nativo.md` (sem redesenho) corrigindo, no mínimo:

1. **B1:** §5.2 sem waiver para SEN-02/04/05/06; entrada do M2 = P0-5..P0-8 com CT/CONC no backend descartável nomeados.
2. **B2:** §5.0/§5.7 com widget fora do (e) **ou** casos de saída do widget com IDs e oráculo.
3. **B3:** §2.3 com rota/payload/códigos únicos do logout do dispositivo + caso CT correspondente em §2.9.
4. **B4:** §5.1 com o caso revogar→SSE cai→reconectar 401 (+ espelho em §2.9).
5. **Ajustes da saída de cada marco:** A1 (M1), A2/A3/A4/A5 (gates/toolchain M1), A7/A8/A9 (contrato), A10 (M1/M3), A11 (M6), A12 (M4/M5), A13/A14/A15 (processo/gates), A6 (calendário FCM).

Reapresentado o diff, a re-revisão é documental e curta: confiro B1–B4 linha a linha e os ajustes do marco seguinte. Nenhum bloqueio exige experimento novo — todos são critério que o próprio plano já sabe escrever, faltando apenas escrevê-lo no lugar onde o aceite é assinado.