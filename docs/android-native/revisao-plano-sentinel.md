# Revisão Sentinel — Segurança/concorrência do plano do app nativo

Revisão somente-leitura de `plano-app-nativo.md` contra
`auditoria-sentinel.md` (44 achados: P0=0, P1=4, P2=22, P3=18).
Nenhum plano ou código foi alterado nesta revisão. Nenhum serviço de
produção foi chamado; a nota de credenciais de produção não foi lida.

## VEREDITO: APROVADO COM AJUSTES

O desenho é estruturalmente são: Bearer dual aditivo sobre o token service
HMAC existente, CSRF assimétrico por transporte, refresh rotativo com reuse
detection, defesa de cliente por trava de voo/idempotência por intenção/
reconciliação por leitura e gates de servidor antes de escrita física estão
na direção certa e mapeados achado a achado (§4/§7). **Não está aprovado para
implementar como está**: 11 bloqueios de especificação (B-01…B-11) precisam
ser emendados no plano antes de implementar o contrato da §2, o controle
físico do M2 e a Fase 0/FCM — quatro deles são contradições internas do
plano ou alegações falsas sobre o código atual (§2.1×H4, §2.2×`sync.ts`,
§2.3×§7.2 SEN-25, §5.2/§5.3×§7.1). Corrigidos esses pontos no texto,
revisão dos trechos alterados basta; não é preciso refazer o plano.

## Método e verificações factuais

- `plano-app-nativo.md` lido integralmente (720 linhas), foco §2, §4, §6,
  §7, com §1.4/§3.5/§5/§9 como contexto. Citações do plano à auditoria foram
  conferidas (SEN-01 `:101`, SEN-02 `:122`, SEN-03 `:142`, SEN-18 `:420`,
  SEN-25 `:548` — todas exatas).
- Cruzamento com `relatorio-consolidado-auditoria.md` (AUD-35/36/42
  reproduzem SEN-18/19/25 sem divergência).
- Checagens no código atual para alegações do plano: gate de cookie em
  `src/pages/api/sync.ts:44,48,74`; ordem CSRF×extração em todas as rotas
  mutantes; respostas 200 sem sessão em `auth/me.ts` e `dashboard-status.ts`;
  validação de segredo/EcoFlow completo em `settings.ts:489-495`; campos
  server-owned aceitos no POST de settings (`settings.ts:366,542-545,813`).

## Avaliação por pergunta

### O Bearer dual fecha SEN-18/19/25 e os legados sem `jti`?

Parcialmente — e, como escrito, não de forma implementável:

- **SEN-18 (token sem `jti` irrevogável)**: a direção está certa para a
  fronteira nova — emissão mobile fail-closed, nunca sem `jti` (§2.4). Mas o
  login web por cookie continua fail-open (o §2.8 promete cookie intacto e o
  P0-9 só fecha a emissão mobile), e o legado sem `jti` segue válido por
  `tokenVersion`. O resíduo legado está explícito no §9.2; a continuação do
  fail-open web não está nomeada como resíduo. → A-01.
- **SEN-19 (logout engole falha / derruba todas)**: `logout-device` separado
  do logout global e falha propagando 5xx fecham o desenho no canal novo
  (§2.3). O `POST /logout` atual permanece intacto no canal web (catch vazio
  + bump global), então para PWA/TWA coexistente o achado continua aberto
  durante a coexistência. → A-02.
- **SEN-25 (revogar outras perde para login concorrente)**: **não fecha como
  escrito**. O §7.2 promete "SEN-25 epoch de revogação" no M1, mas o §2 não
  define epoch nenhum e o §2.3 preserva explicitamente "sem bump de
  `tokenVersion` nesses endpoints (semântica atual preservada)". Sem
  horizonte/época verificado no registro e na validação, a corrida
  durante-o-sweep continua exatamente como no código atual. → B-06.
- **Legado sem `jti`**: aceitação explícita ("nunca invalidar em massa",
  §2.4/§9.2) é proporcional **se** a emissão nova for fail-closed nos dois
  transportes (A-01); do contrário a população legada só cresce.

### CSRF só para Bearer?

O conceito (isenção somente quando a autenticação efetiva foi por Bearer,
§2.2 H2) está correto e é a única forma segura de isentar Origin. O plano,
porém, não define *quando* a isenção é decidida: dois handlers chamam
`enforceCsrfProtection` **antes** de extrair a sessão
(`src/pages/api/auth/logout.ts:32`, `src/pages/api/auth/sessions/[id].ts:30`),
e a assinatura atual do helper não recebe transporte nenhum. Se a isenção
for decidida pela mera presença do header `Authorization`, um POST
cross-site com cookie da vítima + header forjado passa no CSRF e só falha
depois, na extração (401 sem downgrade) — seguro por acidente de ordem de
outras rotas, frágil como contrato. → B-03 define a ordem.

### A defesa nativa por design cobre os P1?

No cliente, sim, com folga: trava de voo física (C01), fila serial por
recurso, dirty-fields, readback antes de sucesso visual, reconciliação por
leitura em timeout ambíguo e epoch/frescor por grupo (§3.5/§4) são as
defesas certas e testáveis contra fake server contado.

No servidor, o plano exige os pré-requisitos certos (P0-4…P0-8) — salvo uma
contradição de governança: §5.2 e §5.3 admitem abrir M2/M3 com os P0
"formalmente waived" + compensação de cliente, enquanto §7.1/§7 os lista
como pré-condição e §5.8 diz "qualquer [B] não ⇒ M2 não abre". Cliente
honesto **não** compensa, por construção, os SEN-01 (outro aparelho/web
perde escrita), SEN-05 (duas instâncias/abas comutam) nem SEN-06 (retry de
outro cliente repete efeito físico): são corridas entre atores, e a trava
de voo só serializa dentro de um aparelho. → B-08.

Item por item, sem o waiver:

- **SEN-01 (settings RMW, P1)**: pré-requisito P0-4 correto, mas
  subespecificado. "Update parcial **e/ou** lock otimista" deixa aberta a
  implementação que mantém o `upsert` monolítico atual — que exige
  EcoFlow completo a cada POST (`settings.ts:489-495`) e aceita campos
  server-owned do corpo (`atsCurrentCycles` em `:366`, resolvido do snapshot
  em `:542-545` e gravado em `:813`). Sem semântica "ausente = não toca" e
  sem excluir campos server-owned do payload aceito, nem o save-por-seção
  do M5 (`§5.5`) nem o "enviar só campos sujos" do §4 funcionam contra este
  handler. → B-07.
- **SEN-06 (idempotência)**: desenho de chave por intenção + outbox é o
  certo; falta fechar retry da própria escrita de settings/automações
  (hoje naturalmente não-idempotente pelos campos absolutos acima) e o
  comportamento quando o servidor dedupar um POST físico já aplicado mas
  cuja resposta se perdeu (devolver o resultado gravado, não reexecutar).
  Entra em B-07/B-08.
- **SEN-05 (storm double-switch)**: P0-7 (claim `updateMany` + rate limit)
  fecha; o teste N18 (2 clientes) é a prova certa. Sem waiver (§B-08).
- **SEN-02/04 (falha ignorada; 0W→100W)**: P0-5/P0-6 explícitos e corretos;
  a defesa de readback no cliente é complementar honesta, não substituta —
  o plano diz isso (§4) e está certo.

### Cron overlap: tratado no servidor ou aceito?

Aceito como backlog (§7.3: SEN-08/09/10 "antes de scale-out"), com o
agravante de estar **subclassificado**: a corrida do rollup (SEN-09) não
precisa de escala — dois POSTs concorrentes na mesma instância (cron agendado
+ retry do provedor, ou manual) já apagam bruto que a outra execução ainda
pagina, com perda permanente. O mesmo vale para o envio duplicado do
relatório (SEN-10), que é barato de reivindicar com `updateMany`. Adiar
para "scale-out" deixa uma janela de perda de dados aberta no caminho
crítico dos marcos de estatísticas (M4). → B-11 (SEN-10 pode ir junto).

### O risco residual aceito está explícito e proporcional?

Em geral sim — acima da média: §9.2 rotula resíduo por risco, §9.3 lista
premissas que invalidam o plano, §7.3 tria todo P2/P3 com dono e critério de
entrada, e o §5.8 proíbe waiver implícito. Três desproporções:

1. SEN-09 tratado como problema de escala (acima; → B-11).
2. SEN-18/19 no canal web enquadrados como "legado" quando a emissão atual
   continua produzindo o defeito (→ A-01/A-02).
3. SEN-13 (teardown de SSE registrado depois de `await`) e SEN-14/15 (MQTT
   órfão/subscribe morto) em backlog de "polish", quando o cliente móvel
   multiplica exatamente os gatilhos (desconexões frequentes, save de
   settings a cada seção do BYOK) e os fixes são pequenos. → A-03/A-04.

A premissa de instância única (§9.3.1, §9.2) está explícita e é proporcional
ao compose atual de uma instância; falta apenas a trava de deploy que a
torna verdade (A-05 cobre o resíduo em-processo que independe dela).

### Algum endpoint novo amplia a superfície sem controle?

- **`POST /api/auth/refresh`**: controles desenhados (escopo próprio,
  rotação, reuse detection, rate limit por família, corpo em vez de header).
  Faltam a persistência da família/rotação e a tolerância a retry
  pós-perda (→ B-01/B-02) e o TTL rolling na rotação (→ A-07).
- **`POST /api/auth/logout-device`**: desenho certo; falta o comportamento
  para cookie legado sem `jti` (→ A-12) e a ordem com o desregistro FCM
  (incluído em B-10).
- **FCM `POST/DELETE /api/mobile/devices/push-token` (Fase 0)**: o ponto
  mais subespecificado do plano. "Autenticado por Bearer" não basta: sem
  semântica de posse, o endpoint reproduz o padrão do SEN-22 (upsert pela
  chave do token reatribuindo dono) e, se o dispatcher FCM aceitar
  `userId` ausente como "todos", reproduz o broadcast global do WebPush.
  Payload, teto de dispositivos e rate limit também não estão fechados.
  → B-10.
- **Exports**: nenhum endpoint novo; os existentes já são escopados ao dono
  e o download via Bearer+streaming (§6.6) não amplia superfície além do
  já exposto à web. O teto de span (SEN-36) está corretamente puxado para
  o M4 (§7.2). Aprovado sem ressalva neste ponto.
- **`GET /api/telemetry/stream` com Bearer**: abertura autenticada correta,
  mas o access de 20 min × conexão longa não está fechado (→ B-09).
- **`POST /api/devices/discover` com corpo BYOK ainda não salvo**: herda o
  rate limit existente e o §8.5 veda log do corpo; aceitável. Observar que
  o segredo digitado transita para um endpoint que o ecoa em erro em
  mocks antigos — o teste N24 (§5.5) cobre UI/payload/erro; manter.

## Bloqueios (must-fix no plano antes de implementar as partes afetadas)

### B-01 — (§2.1/§2.4, H4) Família mobile × linha `Session` é contraditória e a persistência de rotação não existe no desenho

- Evidência: §2.1 afirma que revogar a família mobile não derruba a web;
  H4/§2.4 ancoram o par "na mesma linha `Session`" com `jti` compartilhado —
  as duas coisas não podem valer ao mesmo tempo (revogar a linha derruba os
  dois transportes). Não há onde guardar hash do refresh corrente nem os
  `jti` consumidos para o reuse detection (§2.4) funcionar: `Session` hoje
  tem um único `jti @unique` (`prisma/schema.prisma:35`).
- Correção: uma linha `Session` por família/transporte (login que emite os
  dois cria duas linhas rotuladas web/mobile) + tabela de família com hash
  do refresh corrente, `revokedAt`/`expiresAt` e consumidos com expiração;
  rotação transacional "só se for o corrente", reuse revoga a família.

### B-02 — (§2.4/§3.5) Morte do app durante o `/refresh` vira falso reuse e revoga a família legítima

- Evidência: cada `/refresh` consome o `jti` apresentado (§2.4); se o
  processo morre depois que o servidor rotacionou mas antes de o cliente
  persistir o sucessor no Keystore, o próximo uso apresenta o refresh já
  consumido e o reuse detection derruba a família inteira. O plano aceita o
  custo do relogin só para o caso "token roubado", sem distinguir retry
  legítimo de replay.
- Correção: tolerância single-predecessor — aceitar uma vez o refresh
  imediatamente anterior numa janela curta devolvendo o sucessor corrente
  (sem rotacionar de novo) — ou aceitar explicitamente o falso-positivo com
  teste de kill-during-refresh nomeado; e ordenar no cliente "persiste o
  novo antes de descartar o velho".

### B-03 — (§2.2 H2) Isenção de CSRF não define validação prévia nem a ordem nos handlers CSRF-first

- Evidência: `enforceCsrfProtection` hoje não recebe transporte
  (`sessionHelper.ts:43-96`); `logout.ts:32` e `sessions/[id].ts:30` o chamam
  antes de extrair a sessão — com H2 ingênuo ("tem Authorization ⇒ isenta"),
  a decisão depende da ordem dos statements de cada handler.
- Correção: H2 só isenta quando a extração já validou um Bearer
  (`mobile_access`/`session` com HMAC+`tokenVersion`+`Session` ok), com o
  resultado da extração passado ao helper; reordenar os dois handlers
  CSRF-first; teste obrigatório: Bearer inválido + cookie válido sem Origin
  ⇒ 401/403, nunca passa.

### B-04 — (§2.2) "Sync ganha Bearer de graça" é falso contra o código atual

- Evidência: `src/pages/api/sync.ts:44` calcula `hasSessionCookie` e só
  extrai a sessão se o cookie estiver presente (`:48,74`); um POST Bearer
  sem cookie cai no 401 mesmo com token válido. O §2.2 lista o sync entre
  as rotas que herdariam Bearer "só [pela] extração, sem edição própria".
- Correção: trocar o gate para presença de credencial (header `Authorization`
  ou cookie) mantendo a precedência cron intacta; incluir no §2.9 o CT
  "POST /api/sync com Bearer sem cookie ⇒ 200 do ramo sessão".

### B-05 — (§2.3/§6.3/§6.5) Bearer inválido/expirado em `me`/`dashboard-status` não está definido — e quebra o fluxo de refresh

- Evidência: hoje os dois endpoints respondem 200 sem sessão (`me` com
  `{isAuthenticated:false}`, `dashboard-status` com defaults públicos). O §6.5
  mantém a exceção ("401 sem sessão, exceto me/dashboard-status") e o H1
  promete "Bearer inválido não cai para cookie (401 explícito)" — as duas
  regras se contradizem para uma requisição **com** `Authorization` inválido
  ou expirado: se retornar 200, o `Authenticator` nunca dispara, o polling
  de fallback (§2.6) renderiza defaults e nenhum `/refresh` acontece.
- Correção: regra única nos dois endpoints — header `Authorization` presente
  e inválido/expirado ⇒ 401; 200-anônimo só quando nenhuma credencial vem na
  requisição; tratar o corpo continua obrigatório no cliente (V1/V8).

### B-06 — (§2.4/§7.2, SEN-25) "Epoch de revogação" do M1 não está definido no §2

- Evidência: §7.2 M1 lista "SEN-25 epoch de revogação" como entrega junto,
  mas a §2 não define epoch, horizonte ou carimbo algum, e §2.3 preserva a
  semântica atual de `DELETE /sessions` (updateMany pontual, sem bump). Como
  está, o plano promete fechar no M1 um achado que o próprio desenho mantém
  aberto (login concluído durante o sweep sobrevive).
- Correção: definir o mecanismo na §2.4 — ex.: `revokedBeforeAt` por usuário
  gravado no sweep, carimbado na criação da sessão e rejeitado na validação
  quando anterior ao horizonte; ou bump de `tokenVersion` + reemissão da
  sessão atual, assumindo a mudança de semântica também no canal web.

### B-07 — (§4 SEN-01/§5.5/§6.2) Contrato parcial de settings/automações não está especificado contra o handler monolítico

- Evidência: o POST atual exige EcoFlow completo (`settings.ts:489-495`),
  resolve campo ausente do snapshot lido no início (ex. `:542-545`) e aceita
  campos server-owned do corpo (`atsCurrentCycles :366`, gravado em `:813`).
  O plano manda o cliente "enviar só campos sujos" (§4) e "salvar por seção"
  (§5.5), mas o P0-4 admite "update parcial **e/ou** lock" sem definir a
  semântica de ausência — a implementação mínima que o P0-4 permite mantém o
  handler atual e o SEN-01 inteiro (inclusive a restauração de secret por
  formulário velho e o apagamento de incrementos de ciclo por POST repetido).
- Correção: fechar no §7.1 P0-4 a semântica mínima obrigatória — ausente =
  não toca (PATCH verdadeiro), validação de EcoFlow completo só quando
  campos EcoFlow estão presentes, e lista writable×read-only por seção com
  server-owned ignorados/rejeitados no servidor; optimistic locking 409
  pode ficar como reforço, não como alternativa a isso.

### B-08 — (§5.2/§5.3 × §7.1) Waivers de cliente para P0 físicos contradizem os gates do próprio plano

- Evidência: §5.2 permite M2 com SEN-05/06/02/04 "formalmente waived com
  compensação de cliente + fixture-only"; §5.3 permite M3 sem lock de
  SEN-01 com waiver datado. §7.1 lista os mesmos itens como pré-requisitos
  e §5.8 fecha que qualquer [B] negativo impede o M2. Trava de voo e
  readback no cliente não cobrem corrida entre aparelhos/web (SEN-01,
  SEN-05) nem retry de outro cliente (SEN-06) — o waiver promete cobertura
  que a compensação não entrega.
- Correção: remover os caminhos de waiver para SEN-01/02/04/05/06 (prevalece
  o §7.1): sem servidor corrigido, o marco não abre a escrita correspondente
  nem em fixture de contagem; waiver só com mitigação **no servidor**,
  prazo e aceite registrados, nunca só com defesa de cliente.

### B-09 — (§2.6/§3.5/§7.2, SEN-12) Access de 20 min × SSE longo e revalidação contínua estão indefinidos

- Evidência: o stream abre com o access corrente (§2.6) e vive por tempo
  indeterminado; nada diz se o cliente fecha/reabre antes de
  `accessExpiresAt`, nem como o servidor "revalida" (SEN-12 no §7.2 M1):
  intervalo, o que é checado (`tokenVersion`/`revokedAt`/exp do token) e
  como encerra uma resposta já em voo. Sem isso, na prática ou o stream
  morre aos 20 min sem reconexão, ou sobrevive a revogações para sempre —
  os dois defeitos que §2.4/§5.6 prometem não ter.
- Correção: fechar os dois lados — cliente agenda close+reopen com refresh
  single-flight antes da expiração do access usado na abertura; servidor
  revalida a cada heartbeat (com leitura cacheada curta) e encerra o stream
  ao perder validade/revogar; prova no §5.6: revogar com stream aberto ⇒
  queda em ≤ intervalo declarado + 401 na reabertura.

### B-10 — (§2.7) Posse, escopo e payload do registro FCM não estão fechados (repete o padrão SEN-22)

- Evidência: a Fase 0 descreve modelo com `fcmToken` único e endpoints
  "autenticados por Bearer", mas não define: vínculo nasce só do token
  autenticado (nunca de campo do corpo); transferência de um token já
  vinculado a outro usuário; `DELETE` restrito ao próprio registro; teto
  de dispositivos por usuário e rate limit de registro; dispatcher **sem**
  caminho broadcast (exigir `userId`); conteúdo visível na tela de bloqueio.
  É o mesmo desenho que, no WebPush, virou o SEN-22 (upsert por endpoint
  reatribuindo dono, remoção sem escopo).
- Correção: especificar na §2.7 — `userId` sempre derivado do Bearer;
  token de outro usuário só é transferido com Bearer válido do novo dono
  (login em aparelho compartilhado) e nunca por chamada anônima; DELETE só
  do próprio; dispatcher FCM com `userId` obrigatório (sem fallback
  "todos"); rate limit + teto por usuário; payload com título genérico e
  detalhe em `data` (nada sensível na notificação); desregistro antes do
  logout-device concluir.

### B-11 — (§7.3, SEN-09) Lock/claim do rollup adiado como "scale-out", mas a perda ocorre em instância única

- Evidência: SEN-09 é corrida entre duas execuções HTTP concorrentes do
  mesmo processo (cron + retry/manual): uma poda o bruto enquanto a outra
  ainda pagina (`TelemetryRetentionService.ts:157-166,315-317,390-397`).
  Classificar em §7.3 com critério "antes de scale-out" deixa a janela de
  perda permanente aberta durante M1–M4, inclusive nos testes de cron da
  Etapa-0. SEN-10 (relatório duplicado/perdido) tem o mesmo gatilho e o
  fix simétrico barato.
- Correção: mover SEN-09 e SEN-10 de §7.3 para §7.1/§7.2 (claim condicional
  por job/configuração antes de qualquer teste de cron e da paridade de
  estatísticas do M4); o restante do SEN-08 (sync) pode seguir a regra de
  instância única já declarada.

## Ajustes não-bloqueantes (fazer junto, não impedem M1 somente-leitura)

### A-01 — (§2.4/§2.8, SEN-18) Fechar o fail-open também no login por cookie

- Hoje o §9.2 trata sem-`jti` como legado, mas logins web novos ainda
  emitem sem `jti` quando `registerSession` falha (`login.ts:179-193`).
- Correção: aplicar o mesmo fail-closed (500 sem sessão) ao ramo cookie na
  mesma mudança; custo de uma linha de decisão onde `registerSession`
  retorna `false`.

### A-02 — (§2.3, SEN-19) Alinhar o logout web ao desenho novo antes de aposentar a TWA

- O `POST /logout` atual continua engolindo falha e derrubando todas as
  sessões; com PWA/TWA coexistindo, o comportamento que o usuário vê fora
  do app novo segue o defeituoso.
- Correção: no handler atual, revogar a linha `Session` do `jti` corrente
  além de limpar o cookie; manter o bump global apenas no caminho nomeado
  "sair de todos" e propagar 5xx quando a revogação falhar.

### A-03 — (§7.3→§7.2, SEN-13) Puxar o teardown do SSE para o M1

- Registrar cleanup depois do `await buildKioskTelemetryExtras`
  (`telemetry/stream.ts:86-98` × `:141-144`) vaza timer/assinatura a cada
  desconexão em meio à abertura — exatamente o padrão de rede móvel que o
  M1 vai gerar em escala.
- Correção: mover o registro para antes do primeiro `await` (fix de poucas
  linhas no servidor) e cobrir com o teste de desconexão-durante-abertura
  do fake §2.6.

### A-04 — (§7.3, SEN-14/SEN-15) Puxar generation-token do MQTT e subscribe-fail para M1/M5

- Órfão pós-`stopStream` (disparado a cada save de settings, `settings.ts:962`)
  e stream "conectado" sem assinatura (`EcoFlowMqttStreamService.ts:551-583`)
  são single-instance e atingem BYOK (M5) e o glance (M1) diretamente.
- Correção: token de geração por usuário invalidado no `stopStream` e
  `client.end(true)` em erro de subscribe, junto aos marcos que salvam
  settings e abrem SSE, em vez de backlog genérico.

### A-05 — (§9.2, SEN-11) Registrar o resíduo de eviction do rate limiter mesmo single-instance

- O §7.3 adia rate-limit compartilhado (correto sob a premissa §9.3.1), mas
  o despejo FIFO de buckets vigentes aos 10.000 (`rateLimiter.ts:21-53`)
  zera limites da vítima dentro da instância única — resíduo não nomeado.
- Correção: despejar só entradas expiradas (nunca vigentes) já nesta fase e
  citar a premissa de réplica única como trava de deploy no plano de
  build/CI, não só como premissa de texto.

### A-06 — (§7.2 M7, SEN-22) Autenticar o subscribe Web Push já, não só no M7

- O endpoint web anônimo/sem-CSRF (`push/subscribe.ts:41-51`) é a superfície
  do SEN-22 e segue exposta durante toda a coexistência com a PWA.
- Correção: exigir sessão+CSRF no subscribe web na primeira rodada de
  servidor do §2 (o navegador sempre tem sessão quando inscreve), sem
  esperar o marco do FCM.

### A-07 — (§2.1/§2.4) Declarar o TTL do refresh rotativo

- Não está dito se cada rotação renova 30d/1d a partir da rotação ou se a
  família morre 30d após o login (comportamento visivelmente distinto do
  sliding web atual).
- Correção: uma linha — expiração rolling por rotação (cada refresh novo
  vale TTL cheio a partir da emissão), coerente com a atividade contínua.

### A-08 — (§2.3, 2FA) Reemissão pós-`tokenVersion++` deve consumir o refresh da família atual

- VERIFY/DISABLE reemitem par mobile "mantendo o mesmo jti de família"
  (§2.3) sem dizer o destino do refresh anterior daquela família: se o
  antigo não for consumido, coexistem dois refresh válidos e o reuse
  detection perde o sentido.
- Correção: toda reemissão por rotação de credencial consome o refresh
  corrente da família reemitida (e só dela) antes de emitir o sucessor.

### A-09 — (§7.2 M7, SEN-38) `userId` nas chaves de dedupe de todos os canais

- O plano puxa o dedupe FCM/WebPush, mas as chaves de Telegram/WhatsApp
  seguem por chat/telefone (`NotificationDispatcher.ts:111,135`),
  suprimindo alerta de um usuário pelo do outro a cada 30s.
- Correção: incluir `userId` nas três chaves de dedupe na mesma mudança do
  M7 e reportar suprimido como suprimido, não como sucesso.

### A-10 — (§7.2 M4, SEN-37) Trocar o gatilho condicional da otimização de `Intl`

- "SEN-37 se tocar relatório" (§7.2 M4) não é critério verificável: ninguém
  sabe ao fechar o M4 se entrou ou não.
- Correção: ou a otimização entra como item nomeado do M4, ou vai para o
  §7.3 com dono — sem o condicional "se tocar".

### A-11 — (§7.3, SEN-16) Waiver datado explícito para automação sobre campo stale no servidor

- O cliente rotula frescor por grupo (§3.5), mas a avaliação continua no
  servidor sobre snapshot mesclado sem idade por campo; o §7.3 excetua
  SEN-16 do backlog sem registrar o aceite temporário com prazo.
- Correção: uma linha no §9.2 — automação ao vivo pode agir sobre campo
  stale até o fix de frescor por campo, com dono e data de revisão.

### A-12 — (§2.3) Comportamento do logout-device para sessão legada sem `jti`

- Cliente cookie (PWA durante a coexistência) não tem `jti` para revogar;
  o plano não diz se o endpoint novo responde 501, cai para o bump global
  ou vira no-op silencioso.
- Correção: definir 501 explícito para sessão sem `jti` (com a UI web
  mantendo o fluxo atual), nunca 200 sem revogar.

### A-13 — (§2.9) Completar a matriz de testes do contrato com os casos dos bloqueios

- A tabela do §2.9 cobre escopo trocado, rotação/reuse e legado, mas não os
  casos que decidem a segurança do desenho.
- Correção: acrescentar — Bearer inválido + cookie válido (401, sem
  downgrade); Bearer válido + cookie de outro usuário (Bearer vence);
  dois `/refresh` concorrentes com o mesmo token (um vencedor, sem revogar
  a família fora da regra do B-02); access expirando com SSE aberto;
  `me`/`dashboard` com Bearer expirado (401 pelo B-05).

## O que está aprovado sem ressalva

- Separação de escopos (`session`/`2fa_challenge` intocados,
  `mobile_access`/`mobile_refresh` novos) e rejeição de troca de escopo nos
  testes (§2.9); challenge 2FA sem par antes do TOTP.
- Direção "Bearer inválido não cai para cookie" (H1) — falta só o
  fechamento dos endpoints 200 (B-05).
- Armazenamento no aparelho (§2.5): access só em memória, refresh cifrado
  por chave Keystore não-exportável, nada em backup/log/deep link; BYOK
  nunca persistido localmente.
- Cron fora do app: segredo nunca desce, Bearer de usuário nunca vira cron,
  precedências preservadas (§2.2/§2.7) — com a correção do gate do sync
  (B-04), que é erro de leitura do código, não de desenho.
- Defesa de cliente do §4 (trava de voo, epoch, fila serial, readback,
  parcial honesto) mapeada achado a achado com provas contáveis (§4.2);
  exports sem endpoint novo e escopados ao dono (§6.6).
- Governança de resíduo (§7.3/§9.2/§9.3): dono, critério de entrada e
  premissas que invalidam o plano — rara e correta; as exceções são os
  itens B-11/A-03/A-04/A-11, de classificação, não de omissão total.

## Conclusão

Seguir **depois** de emendar o plano nos pontos B-01…B-11 (todos de
especificação, nenhum de arquitetura): família/rotação persistidas,
tolerância a retry de refresh, ordem/validação do CSRF, gate Bearer no
sync, regra dos endpoints 200, epoch do SEN-25, semântica parcial de
settings, fim dos waivers de cliente para P0 físicos, ciclo de vida do SSE
com access curto, posse/scopo do FCM e claim dos crons destrutivos.
Os ajustes A-01…A-13 devem entrar nos marcos indicados sem virar nova
rodada de revisão. Re-revisão necessária apenas dos trechos alterados.

