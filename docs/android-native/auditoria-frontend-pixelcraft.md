# Auditoria Frontend PixelCraft — Concorrência/Estado + Inventário de UI

- **Repo:** `G:\projetos\wattflow` — Next.js 15 (pages router) + React 19 + TypeScript + Prisma/PostgreSQL
- **Fase:** auditoria/inventário somente-leitura. Nenhum código de produção foi corrigido e nenhum app Android foi implementado.
- **Segurança observada:** o `.env` real não foi lido, a nota "Credenciais EcoFlow (PROD)" não foi lida e nenhuma API real da EcoFlow ou serviço de produção foi chamado. A verificação executada usou apenas testes existentes com mocks/fixtures.
- **Escopo lido:** `src/pages/*.tsx` (telas), `src/components/**`, `src/hooks/**`, `src/context/**`, código cliente em `src/lib/**` e `src/utils/**`. Arquivos em `src/pages/api/**`, domínio e infraestrutura foram usados somente como referência de tipos/importações quando necessário.
- **Severidades:** P0 = controle físico crítico com duplicação possível; P1 = estado errado visível, perda de edição ou carga duplicada relevante; P2 = corrida/l vazamento/stale com impacto concreto mas delimitado; P3 = higiene/performance menor.
- Cada achado traz cenário, impacto na UX e correção curta. **Confirmados** têm caminho de código demonstrável; **Hipóteses** dependem de comportamento de servidor/navegador não observável só pelo cliente.

## 1. Toolchain e método

| Item | Valor verificado |
|---|---|
| Node | v24.22.3 |
| npm | 11.19.1 |
| TypeScript instalado | 5.9.3 (`npx tsc --version`; `package.json` declara `^5.8.2`) |
| Next / React declarados | `next ^15.5.29`, `react ^19.0.0`, `react-dom ^19.0.0` em `package.json:19-33` |
| Vitest declarado | `^5.1.0` em `package.json:43` (executado: v5.1.2) |
| Testes frontend focados executados | `src/hooks/__tests__/useLiveTelemetry.test.ts`, `src/hooks/__tests__/useVisibilityPolling.test.ts`, `src/components/__tests__/ConnectionStatusIndicator.test.tsx`, `src/lib/__tests__/kioskTelemetry.test.ts` — **4 arquivos, 24 testes, todos passaram** (rodada precisou de permissão fora do sandbox somente porque o Vitest escreve `node_modules/.vite-temp`; sem rede e sem segredos) |
| StrictMode | `reactStrictMode: true` em `next.config.js:35` |

Buscas estruturais no escopo (34 arquivos-fonte fora de testes): `AbortController` = **0 ocorrências**; `.abort(` = **0**; `BroadcastChannel` = **0**; listener `storage` = **0**; `WebSocket` = **0**. `EventSource` aparece somente em `src/hooks/useLiveTelemetry.ts:36,50,57,90,188-230,368-370`.

### Padrões corretos já existentes (não são achados)

- `LiveTelemetryController.destroy()` fecha EventSource, cancela polling e timer de reconexão e desanexa listeners de rede (`src/hooks/useLiveTelemetry.ts:154-163,397-409`); reconexão SSE tem backoff com teto e jitter (`src/hooks/useLiveTelemetry.ts:319-338`) e `cleanupSse()` antes de reconectar (`src/hooks/useLiveTelemetry.ts:196`).
- `AtsHealthWidget` usa guarda `isMounted` (`src/components/AtsHealthWidget.tsx:51-75`); Automações usa `isMounted` (`src/pages/automations.tsx:174,262-263`); o efeito de payback em Estatísticas usa `cancelled` (`src/pages/statistics.tsx:182-198`).
- Toggle otimista de aparelhos no Dashboard **tem rollback** em falha HTTP e em exceção (`src/pages/index.tsx:143-171`).
- Botões críticos principais têm `disabled` durante o request: storm-mode (`src/pages/index.tsx:443,522`), sync manual (`src/pages/index.tsx:542`), salvar automações (`src/pages/automations.tsx:454`), salvar configurações (`src/pages/settings.tsx:800`), test-control à abertura do modal (`src/pages/devices.tsx:1467,1476,1485`), exportar CSV (`src/components/ReportExportModal.tsx:516`).
- `AuthContext` tem throttle de revalidação por visibilidade de 30s (`src/context/AuthContext.tsx:37,193-201`) e preserva sessão em erros transitórios/offline (`src/context/AuthContext.tsx:134-141,168-173`).

## 2. Achados confirmados

### C01 — P0 — Double-submit da comutação AC de teste (LIGAR/DESLIGAR) na janela de fechamento do modal

- **Evidência:** `executeConfirmedAction()` chama `closeModal()` e em seguida `handleTestControl(target)` sem qualquer guarda (`src/pages/devices.tsx:447-454`); `handleTestControl` também não verifica `isTestingEcoFlow` na entrada (`src/pages/devices.tsx:456-457`); `closeModal()` só desmonta o modal após `setTimeout(..., 180)` (`src/pages/devices.tsx:400-407`); durante esses 180ms o botão Confirmar continua habilitado se o texto confere — o `disabled` só testa o texto (`src/pages/devices.tsx:1869`) — e o Enter no input continua chamando `executeConfirmedAction()` (`src/pages/devices.tsx:1842-1849`). Cada resposta de sucesso ainda incrementa o contador local de ciclos (`src/pages/devices.tsx:485-489`).
- **Cenário:** usuário digita `LIGAR` e pressiona Enter duas vezes rápido (ou Enter + clique) antes do modal sair da tela. Dois POSTs para `/api/test-control` com o mesmo alvo partem antes de `isTestingEcoFlow` fechar os botões de abertura.
- **Impacto na UX/operação:** comutação física duplicada da ATS, contagem local de ciclos incrementada em dobro e feedback contraditório (dois toasts).
- **Correção curta:** guardar reentrância com ref (`if (inFlightRef.current) return`) em `executeConfirmedAction/handleTestControl` e desabilitar Confirmar/Enter quando `isClosingModal || isTestingEcoFlow`.

### C02 — P1 — `ConnectionStatusIndicator` abre uma segunda conexão SSE sempre

- **Evidência:** o componente chama `useLiveTelemetry()` incondicionalmente na linha 20, mesmo quando recebe `status`/`onReconnect` por props (`src/components/ConnectionStatusIndicator.tsx:13-22`); o tooltip usa o `lastUpdated` dessa instância própria (`src/components/ConnectionStatusIndicator.tsx:24-26`). O `Layout` monta o indicador sem props em toda página autenticada (`src/components/Layout.tsx:230`), enquanto Dashboard (`src/pages/index.tsx:95`), Dispositivos (`src/pages/devices.tsx:61`) e Estatísticas (`src/pages/statistics.tsx:111`) chamam `useLiveTelemetry()` de novo. No Kiosk, o indicador recebe as props corretas da página (`src/pages/kiosk.tsx:805-810`) e **mesmo assim** mantém sua própria assinatura.
- **Cenário:** qualquer aba autenticada abre 2 `EventSource` para `/api/telemetry/stream`; se o SSE cair, 2 loops de polling de fallback de 5s (`src/hooks/useLiveTelemetry.ts:87,249-252`). No Kiosk, o status exibido é o da página, mas a hora do tooltip é a da instância oculta — podem divergir.
- **Impacto na UX/operação:** dobro de conexões/polling no servidor, clique em "reconectar" no Layout reconecta o controlador invisível, não o da página.
- **Correção curta:** tornar o indicador puramente apresentacional (exigir `status`/`onReconnect`) ou receber estado via contexto único de telemetria; nunca instanciar o hook quando as props vêm preenchidas.

### C03 — P1 — Polling sem guarda de voo: requests se sobrepõem e `finally` limpa o estado alheio

- **Evidência:** `useVisibilityPolling` dispara `onPoll` a cada tick sem verificar promise pendente (`src/hooks/useVisibilityPolling.ts:119-121`); o fallback SSE faz o mesmo (`src/hooks/useLiveTelemetry.ts:249-252,264-308`, sem checar término antes do próximo tick). Estatísticas chama o endpoint pesado `/api/statistics` a cada **2s** (`src/pages/statistics.tsx:200-203`) mais a chamada inicial (`src/pages/statistics.tsx:178-180`) e o refresh manual (`src/pages/statistics.tsx:205-208`); o Kiosk também polla `/api/statistics` a cada 2s (`src/pages/kiosk.tsx:191-194`) somado ao SSE. Em Estatísticas, **qualquer** conclusão de `fetchStatistics` zera `isLoading/isRefreshing` no `finally` (`src/pages/statistics.tsx:172-175`), inclusive uma chamada de polling que termina durante o refresh manual.
- **Cenário:** servidor lento (>2s) ⇒ N requests simultâneos ao endpoint mais pesado; o spinner de refresh some cedo e respostas fora de ordem se aplicam (ver C04).
- **Impacto na UX/operação:** jank de rede/CPU no cliente, carga desnecessária no servidor Next/Prisma, flicker de loading.
- **Correção curta:** guarda `inFlight` no controlador/hook (pula tick se pendente) ou `AbortController` por chamada + epoch; separar flags de loading inicial vs. manual.

### C04 — P1 — Fetch por intervalo/medição sem epoch nem abort: resposta antiga sobrescreve a nova

- **Evidência:** nenhum `AbortController`/`requestId` no escopo inteiro (busca na seção 1). `fetchHistory(range)` aplica `setHistoryData(json)` sem comparar o range pedido com o atual e limpa loading no `finally` de qualquer chamada (`src/pages/statistics.tsx:135-158`); as abas de intervalo não têm `disabled` durante o loading (`src/pages/statistics.tsx:1041-1045,1100-1126`). O mesmo padrão está no preview do `ReportExportModal`: `fetchPreview` em `useCallback` + efeito que dispara a cada mudança de período/delimitador/datas (`src/components/ReportExportModal.tsx:79-126`), sem ignorar resposta obsoleta.
- **Cenário:** usuário clica `7d` e logo `anual`; se a resposta `7d` chegar por último, o gráfico "anual" exibe dados de 7 dias com loading já encerrado.
- **Impacto na UX:** gráfico/KPI de relatório trocado silenciosamente — decisão sobre dado errado.
- **Correção curta:** `AbortController` cancelando a chamada anterior (ou contador `requestId`/`epoch` no estado) em `fetchHistory` e `fetchPreview`; ignorar resposta cuja chave (range/período) não é mais a selecionada.

### C05 — P1 — Sessão de autenticação: chamadas sobrepostas sem ordem podem derrubar o login

- **Evidência:** `fetchSession()` não tem abort/epoch e escreve `user`/`isLoading`/redireciona diretamente do corpo da resposta (`src/context/AuthContext.tsx:116-177`). Ela é disparada na montagem, em eventos `online`, em `visibilitychange` (com throttle) e via `refreshUser()` (`src/context/AuthContext.tsx:187-210,226-228`); o `finally` sempre faz `setIsLoading(false)` (`src/context/AuthContext.tsx:174-176`). Não há listener `storage` (ver C08).
- **Cenário:** após login, um `401` tardio de uma checagem iniciada **antes** do login chega depois do `200`, limpa o cache, zera `user` e redireciona para `/login` (`src/context/AuthContext.tsx:124-132`) — ou o inverso, um `200` tardio ressuscita sessão já encerrada.
- **Impacto na UX:** usuário recém-autenticado volta para o login sem ação dele; em tela única isso parece falha intermitente de login.
- **Correção curta:** serializar `fetchSession` (uma por vez) com epoch incremental; descartar resposta se um epoch mais novo já concluiu; dedupe de chamadas concorrentes.

### C06 — P1 — Snapshot SSE congelado vence dado de polling mais fresco (mistura sem timestamp)

- **Evidência:** o controlador nunca limpa `telemetry` ao ficar OFFLINE/POLLING (`src/hooks/useLiveTelemetry.ts:165-178,340-353`). As telas derivam valores como `liveTelemetry?.x ?? pollingData?.x` sem comparar horários: Dashboard (`src/pages/index.tsx:315-335`), Kiosk (`src/pages/kiosk.tsx:200-214`), Estatísticas (`src/pages/statistics.tsx:244-255`), Dispositivos (`src/pages/devices.tsx:349-352,512-515`). No Kiosk/Estatísticas o líquido mistura solar de uma fonte com carga de outra (`src/pages/kiosk.tsx:206-211`; `src/pages/statistics.tsx:250-255`).
- **Cenário:** SSE cai; o último snapshot congela. O polling de 8s/2s traz valores novos, mas a UI continua mostrando (e calculando autonomia/líquido com) o snapshot parado, rotulado como ao vivo.
- **Impacto na UX:** painel "vivo" exibindo estado velho — exatamente o modo de falha que telemetria precisa sinalizar.
- **Correção curta:** fonte única com `updatedAt` comparado: usar o snapshot SSE somente se mais novo que o dado de polling; ao perder o stream, marcar idade/stale e degradar para o polling explicitamente.

### C07 — P1 — Salvar Automações faz dois POSTs sequenciais não atômicos (salvamento parcial silencioso)

- **Evidência:** `handleSubmit` salva ATS em `/api/automations` e, só depois, regras em `/api/settings`; se o segundo falha, retorna erro genérico como se nada tivesse sido salvo (`src/pages/automations.tsx:340-408`), sem compensação, sem recarregar o estado salvo e sem indicar qual metade persistiu.
- **Cenário:** limiares ATS novos persistem, mas uma regra avançada é rejeitada. O toast diz erro; ao recarregar a página, metade das edições está lá e metade não — sem explicação.
- **Impacto na UX:** dessincronia entre o que o usuário vê (formulário) e o que o servidor executará na próxima automação.
- **Correção curta:** um único endpoint transacional para o formulário (ou compensação explícita + recarga do estado real com mensagem "parte salva"); ao menos distinguir sucesso parcial no feedback.

### C08 — P1 — Multi-aba/multi-tela sem sincronização: formulário velho sobrescreve o novo

- **Evidência:** não há `BroadcastChannel` nem listener `storage` no frontend (busca na seção 1). Onde há cache local, ele só é escrito pela própria aba: usuário de auth (`src/context/AuthContext.tsx:86,98`) e dismiss do prompt PWA (`src/components/PwaInstallPrompt.tsx:58`). Configurações e Automações enviam o snapshot inteiro do formulário (`src/pages/settings.tsx:281-319`; `src/pages/automations.tsx:362-393`) sem versão/ETag no cliente.
- **Cenário:** aba A salva configurações; aba B (formulário antigo aberto) salva depois e restaura valores velhos por cima, sem aviso. Logout numa aba não derruba a outra: ela mantém o usuário em memória/cache até sua própria revalidação (`src/context/AuthContext.tsx:193-201`).
- **Impacto na UX:** edições "somem" entre dispositivos/abas; sessão visualmente ativa após logout em outra aba.
- **Correção curta:** `storage`/`BroadcastChannel` para invalidar cache e avisar "dados mudaram em outra sessão — recarregar"; incluir versão otimista no POST e tratar conflito 409.

### C09 — P1 — Carga inicial sobrescreve edição em andamento (sem guarda de "sujo")

- **Evidência:** `loadSettings()` aplica ~40 setters incondicionalmente, inclusive zerar os campos de segredo digitáveis (`src/pages/settings.tsx:179-249`, com `setEcoflowAccessSecret("")` em `src/pages/settings.tsx:184`); é chamado na montagem sem cleanup (`src/pages/settings.tsx:261-273`) e também atrás do botão "Restaurar Padrões de Fábrica" (`src/pages/settings.tsx:674-681`). Em Automações, o bloco de settings também aplica tudo sem guarda (`src/pages/automations.tsx:196-226`). Em Perfil, `fetchProfile()` sobrescreve nome/e-mail (`src/pages/profile.tsx:119-141`). Nenhuma das telas bloqueia o formulário enquanto `isLoading` (não há gate de render por loading nessas páginas).
- **Cenário:** rede lenta; usuário digita a nova Access Secret/redige o nome; a resposta inicial chega e apaga a digitação.
- **Impacto na UX:** perda silenciosa de texto digitado, inclusive de segredo que o usuário acabou de colar.
- **Correção curta:** só aplicar a carga inicial se o campo ainda não foi tocado (ref de dirty por seção) ou desabilitar o formulário até a primeira resposta; nunca zerar campo de segredo sujo.

### C10 — P1 — Falha de API exibe saúde perfeita fabricada (ATS 100% "Excelente", bateria SOH 100)

- **Evidência:** se o fetch da ATS falha após o loading, `data` segue `null` e o componente usa fallback nominal com 100% de vida útil, status EXCELLENT e 13,7 anos (`src/components/AtsHealthWidget.tsx:78-88`). O widget de bateria faz o mesmo quando `data` é nulo: SOH 100, ~8,2 anos (`src/components/BatteryHealthWidget.tsx:158-162`). O padrão correto já existe em Estatísticas/Kiosk, que exibem `—` para ausente (`src/pages/statistics.tsx:260-271`; `src/pages/kiosk.tsx:223-243`).
- **Cenário:** API de estatísticas fora do ar ⇒ header/cartão exibe ATS "saudável" e bateria perfeita, indistinguível do estado real bom.
- **Impacto na UX:** manutenção preventiva/decisão térmica tomada sobre número inventado — o pior tipo de estado vazio.
- **Correção curta:** tratar falha como estado de erro/ausente ("—" + aviso), nunca como 100%/EXCELLENT; reservar fallback apenas para ausência de configuração comprovada.

### C11 — P2 — Guarda de edição do ATS é furada pelo toggle "automação ativa"

- **Evidência:** `hasUserEditedAtsRef` protege os limiares quando a carga tardia chega (`src/pages/automations.tsx:163,186-190`), e os handlers de slider o marcam (`src/pages/automations.tsx:266-282`), mas o toggle de automação ativa usa `onChange={setIsAutomationActive}` direto (`src/pages/automations.tsx:542`), sem marcar a ref.
- **Cenário:** usuário desliga a automação antes da resposta inicial; a carga restaura o toggle do servidor por cima.
- **Impacto na UX:** inversão de uma decisão de segurança/automação sem o usuário perceber.
- **Correção curta:** marcar `hasUserEditedAtsRef.current = true` no onChange desse toggle (ou guarda genérica de dirty para os três campos ATS).

### C12 — P2 — Fallback de polling continua após `destroy()` e notifica a UI desmontada

- **Evidência:** `pollFallback()` não recheca `isDestroyed` depois dos `await` (`src/hooks/useLiveTelemetry.ts:264-308`); ao concluir, chama `handleNewSnapshot/handlePollError`, que disparam callbacks e `notifyState` (`src/hooks/useLiveTelemetry.ts:310-317,340-365`), chegando aos setters do hook (`src/hooks/useLiveTelemetry.ts:422-427`). O handler SSE, por contraste, checa `isDestroyed` (`src/hooks/useLiveTelemetry.ts:200-216`).
- **Cenário:** troca de página com polling em voo ⇒ callbacks e setState sobre componente morto (ruído em dev/StrictMode, trabalho desperdiçado e possível estado ressuscitado em remontagem rápida).
- **Impacto na UX:** indireto (warnings, flicker em remontagens), mas quebra o contrato de ciclo de vida que o restante do controlador cumpre.
- **Correção curta:** `if (this.isDestroyed) return` após cada `await` em `pollFallback` e guarda equivalente em `handlePollError`.

### C13 — P2 — `VisibilityPollingController.stop()` chama `setState` durante o cleanup do hook

- **Evidência:** `stop()` chama `notifyState()` (`src/hooks/useVisibilityPolling.ts:65-72`), cujo callback é `setState` no hook (`src/hooks/useVisibilityPolling.ts:215-217`); o cleanup do efeito chama `controller.stop()` (`src/hooks/useVisibilityPolling.ts:220-223`). `start()` também notifica sincronamente (`src/hooks/useVisibilityPolling.ts:56-63`).
- **Cenário:** desmontagem/StrictMode ⇒ setState em componente saindo de cena; em remontagem rápida, o estado notificado pelo controlador parado pode pisar no estado do novo.
- **Impacto na UX:** renders extras e risco de estado de polling (`isPolling/isOnline`) dessincronizado na volta à página.
- **Correção curta:** `stop()` não notifica (ou o hook ignora notificações após cleanup via ref de montagem).

### C14 — P2 — Widgets de polling sem guarda de montagem fazem setState após unmount

- **Evidência:** sem flag/`AbortController` nem cleanup de montagem em `fetchBatteryHealth` (`src/components/BatteryHealthWidget.tsx:47-67`), `fetchTariffStatus` (`src/components/TariffStatusBadge.tsx:48-68`), `fetchWeather` (`src/components/WeatherWidget.tsx:69-99`), `fetchPayback` do resumo (`src/components/PaybackSummaryWidget.tsx:37-57`) e do gráfico (`src/components/PaybackAmortizationChart.tsx:63-81`) — todos escrevem estado no `finally`/sucesso. Exceção correta: `AtsHealthWidget` (`src/components/AtsHealthWidget.tsx:51-75`).
- **Cenário:** navegar para outra página com request em voo ⇒ setters em componente morto; em listas longas, callbacks de rede sem dono.
- **Impacto na UX:** baixo isolado, mas soma com C12/C13 num único padrão sistêmico de ciclo de vida frouxo no cliente.
- **Correção curta:** padrão único de fetch com recurso (`AbortController` no cleanup do efeito) para todos os widgets; guardar `finally` com a flag.

### C15 — P2 — `initialData` dessincroniza: bateria/tarifa ignoram prop nova e pollam por cima; ATS/payback param de pollar

- **Evidência:** Bateria inicializa estado da prop uma única vez, sem efeito de sincronização, e cria o `setInterval` **incondicionalmente** — mesmo com `initialData` (`src/components/BatteryHealthWidget.tsx:44-67`). Tarifa idêntica (`src/components/TariffStatusBadge.tsx:45-68`). No sentido oposto, ATS retorna cedo quando há `initialData` e nunca mais polla por conta própria (`src/components/AtsHealthWidget.tsx:48-49,76`), dependendo de o pai atualizar a prop — no Dashboard ela só muda a cada 120s (`src/pages/index.tsx:254-257,1397`), em Estatísticas a cada 2s (`src/pages/statistics.tsx:200-203,1697`); o Resumo de Payback segue o mesmo desenho (`src/components/PaybackSummaryWidget.tsx:30-35,51-57`).
- **Cenário:** pai passa dado novo ⇒ bateria/tarifa continuam mostrando o antigo até o próximo tick (120s/300s) e depois sobrescrevem a autoridade do pai com o próprio fetch; ATS com `initialData` congelado em pai que parou de buscar fica eternamente velho.
- **Impacto na UX:** mesma métrica com idade diferente conforme o componente — cards vizinhos discordam.
- **Correção curta:** um só modo por widget: ou controlado pela prop (sem fetch próprio) ou autônomo (ignora a prop após montar); documentar e cobrar no tipo (discriminação por `initialData` presente).

### C16 — P2 — Banner de tempestade dispensado nunca reaparece na mesma sessão de página

- **Evidência:** `isDismissed` é estado local sem reset por alerta (`src/components/StormAlertBanner.tsx:24-33`); o pai mantém o componente montado e só alterna a prop (`src/pages/index.tsx:405-412`).
- **Cenário:** usuário dispensa o "Modo No-Break" de manhã; à tarde um novo alerta dispara e o banner continua oculto até navegar/recarregar.
- **Impacto na UX:** alerta de segurança some sem registro visual do segundo disparo.
- **Correção curta:** resetar `isDismissed` quando `triggeredAt/isStormAlertActive` muda (efeito ou `key` por `triggeredAt` no pai).

### C17 — P2 — WakeLock do Kiosk vaza locks anteriores e pode escrever estado após unmount

- **Evidência:** `requestWakeLock()` sobrescreve `wakeLockRef.current` sem liberar o anterior e registra listener anônimo de `release` (`src/pages/kiosk.tsx:89-102`); é chamada na montagem e a cada `visibilitychange` para visível (`src/pages/kiosk.tsx:104-118`); o cleanup libera só o `ref` atual (`src/pages/kiosk.tsx:112-116`); o `await` pode resolver após o unmount e ainda chamar `setIsWakeLockActive` (`src/pages/kiosk.tsx:92-96`).
- **Cenário:** alternar de aba repetidamente ou StrictMode ⇒ múltiplos wake locks pedidos, só o último referenciado/libertado; o LED/estado exibido pode não corresponder a nenhum lock vivo.
- **Impacto na UX:** tela apaga apesar de "Wake Lock ativo" (ou o inverso) num painel de parede — falha silenciosa da função principal do Kiosk.
- **Correção curta:** liberar o lock anterior antes de pedir outro, guardar o handler de `release` para remover, e ignorar resolução se desmontado (flag/ref).

### C18 — P2 — `closeModal` (180ms) fecha modal reaberto e escreve estado após unmount

- **Evidência:** timer solto sem ref/limpeza que, ao disparar, zera modal, flag e input (`src/pages/devices.tsx:400-407`).
- **Cenário:** usuário confirma, o modal está saindo, e ele reabre outro teste em <180ms ⇒ o timer antigo fecha o modal novo e apaga o texto digitado. Navegar embora no meio ⇒ setters pós-unmount.
- **Impacto na UX:** modal "fantasma" que fecha sozinho durante a digitação da palavra de confirmação.
- **Correção curta:** guardar o timer em ref, limpar no unmount e cancelar ao reabrir; ou fechar de forma síncrona com classe de saída controlada por estado.

### C19 — P2 — Flag única de toggle de aparelhos é sobrescrita entre itens concorrentes

- **Evidência:** um único `isTogglingAppliance: string | null` para todos os itens (`src/pages/index.tsx:111`); cada execução faz `finally { setIsTogglingAppliance(null) }` incondicional (`src/pages/index.tsx:148,168-170`); o `disabled` é por item (`src/pages/index.tsx:1451-1458`). O rollback otimista por id está correto (`src/pages/index.tsx:159-167`).
- **Cenário:** alternar Geladeira e depois TV em sequência rápida: quando a Geladeira termina, o `finally` apaga o flag da TV — a TV volta a ser clicável ainda em voo e o indicador de loading some do item errado.
- **Impacto na UX:** duplo toggle do mesmo aparelho e spinner mentiroso, apesar do rollback existir.
- **Correção curta:** conjunto de ids em voo (ou decremento por id) em vez de slot único.

### C20 — P2 — Modal de relatório: `onClose` inline recria o efeito de scroll-lock a cada render do pai

- **Evidência:** o efeito de bloqueio de scroll/Escape depende de `[isOpen, onClose]` (`src/components/ReportExportModal.tsx:59-76`); Estatísticas passa `onClose={() => setIsReportModalOpen(false)}` inline (`src/pages/statistics.tsx:2369-2372`) e re-renderiza a cada polling de 2s (`src/pages/statistics.tsx:200-203`).
- **Cenário:** com o modal aberto, a cada 2s o efeito desmonta (restaura `body.overflow`, remove listener) e remonta — churn de listeners e janela em que Escape/scroll-lock piscam.
- **Impacto na UX:** Escape pode falhar num instante; scroll da página vaza em rajadas.
- **Correção curta:** `useCallback` no pai para `onClose` (ou ref estável no modal) e deps só em `isOpen`.

### C21 — P2 — `useLiveTelemetry` ignora mudanças de opções (stale closure de configuração)

- **Evidência:** o efeito constrói o controlador com o `options` do render, mas as deps são só `[options.enabled, options.streamUrl, options.fallbackUrl]` (`src/hooks/useLiveTelemetry.ts:422-436`); intervalo de fallback, `fetchFn`, classes injetáveis e callbacks (`src/hooks/useLiveTelemetry.ts:30-39,63-93`) ficam presos à primeira configuração.
- **Cenário:** qualquer consumidor futuro (ou teste) que troque `fallbackPollingIntervalMs`/`onTelemetry` em runtime continua com o comportamento antigo, sem erro visível.
- **Impacto na UX:** hoje baixo (os call sites usam defaults), mas é API pública do hook com contrato quebrado silenciosamente.
- **Correção curta:** incluir todas as opções primitivas nas deps ou estabilizar via refs atualizadas a cada render.

### C22 — P2 — Seleção da simulação em Dispositivos é resetada a cada recarga e diverge do Dashboard

- **Evidência:** `loadAppliances()` reconstrói `selectedApplianceIds` da heurística `isActiveInSimulation || ESSENTIAL` (`src/pages/devices.tsx:181-188`) e é chamado após criar aparelho (`src/pages/devices.tsx:276`), descartando toggles manuais (`src/pages/devices.tsx:332-342`). Essa seleção é só local — nunca persiste — enquanto o Dashboard persiste o toggle equivalente via POST (`src/pages/index.tsx:143-171`): dois "estados ativos" para os mesmos aparelhos.
- **Cenário:** usuário ajusta a simulação, cadastra um aparelho novo e perde toda a seleção; alterna entre Dashboard e Dispositivos e vê conjuntos ativos diferentes.
- **Impacto na UX:** simulador de autonomia (usado para decidir cargas) confunde e perde trabalho.
- **Correção curta:** preservar a seleção existente no reload (só adicionar/remover ids que sumiram), e usar a mesma fonte persistida do Dashboard.

### C23 — P2 — Ciclos da ATS exibidos são incrementados localmente sem reconciliação com o servidor

- **Evidência:** após sucesso do test-control, o cliente faz `setAtsCurrentCycles(prev => prev + 1)` e carimba "última comutação" com o relógio local (`src/pages/devices.tsx:485-489`), sem recarregar as configurações autoritativas em seguida (o reload existe em salvar hardware — `src/pages/devices.tsx:224` — mas não aqui). Ver também H01 sobre a contagem no servidor.
- **Cenário:** qualquer divergência dupla-contagem/falha parcial persiste até recarregar a página; o contador mostrado alimenta o tema de desgaste (`src/pages/devices.tsx:380-397`).
- **Impacto na UX:** saúde da ATS (manutenção) pode afastar-se do valor real sem sinal de erro.
- **Correção curta:** após a comutação, recarregar settings (fonte única) em vez de incrementar local; tratar o contador como dado derivado do servidor.

### C24 — P2 — "Restaurar Padrões de Fábrica" descarta edições sem confirmação

- **Evidência:** o botão do cabeçalho chama `loadSettings()` direto, sem confirmação nem `disabled` por loading/salvando (`src/pages/settings.tsx:674-681,790-797`), recarregando todos os campos do servidor (mesma escrita de C09).
- **Cenário:** um toque acidental (ao lado do Salvar) apaga tudo o que foi digitado e que ainda não foi salvo — sem desfazer.
- **Impacto na UX:** perda de trabalho em formulário longo de segredos/parâmetros.
- **Correção curta:** confirmação explícita ("descartar alterações não salvas?") e desabilitar durante load/save.

### C25 — P2 — Setup de 2FA sem trava de voo gera segredos concorrentes

- **Evidência:** `handleStart2FASetup` não tem flag de loading (só seta sucesso) nem retorno antecipado (`src/pages/profile.tsx:366-391`); o botão não tem `disabled` (`src/pages/profile.tsx:1324` — contraste com o botão de verificar, que tem, em `src/pages/profile.tsx:1304`). Cada clique dispara `POST /api/auth/2fa SETUP` e aplica `secret/qrCodeUrl` da resposta que chegar por último (`src/pages/profile.tsx:375-380`).
- **Cenário:** duplo clique ⇒ dois segredos gerados; o QR exibido é o da resposta vencedora, mas o usuário pode ter escaneado o perdedor entre os dois cliques.
- **Impacto na UX:** 2FA "ativado" com segredo que o autenticador não tem (ou vice-versa) — lockout operacional.
- **Correção curta:** flag `isStarting2FA` com `disabled` + guarda de reentrância no handler.

### C26 — P3 — Higiene de contexto/listeners: valor não memoizado, listener de SW sem remoção, timers sem cleanup

- **Evidência:** `logout`/`refreshUser` e o objeto `value` do contexto são recriados a cada render do provedor (`src/context/AuthContext.tsx:212-238`); o logout do `Layout` não tem `disabled`/dedupe (`src/components/Layout.tsx:293-302`); o listener `load` do service worker nunca é removido (`src/pages/_app.tsx:9-22`); o timeout de "copiado" em Perfil não é limpo no unmount (`src/pages/profile.tsx:611-615`); `useVisibilityPolling.evaluateTimer()` destrói e recria o intervalo a cada evento de visibilidade/rede, mesmo sem mudança de estado, resetando a fase do polling (`src/hooks/useVisibilityPolling.ts:74-96,111-122`).
- **Impacto na UX:** renders extras, POSTs de logout duplicados idempotentes, fase de polling errática. Todos de baixa severidade isolada.
- **Correção curta:** `useCallback`+`useMemo` no contexto, remoção do listener de `load` no cleanup, refs de timer com limpeza, e só rearmar o intervalo quando o estado efetivo muda.

### C27 — P3 — Listeners globais multiplicados por instância no Dashboard

- **Evidência:** cada controlador anexa seus próprios `online`/`offline`/`visibilitychange`: Auth (`src/context/AuthContext.tsx:203-204`), telemetria ×2 (C02; anexos em `src/hooks/useLiveTelemetry.ts:397-409`), visibility-polling ×2 no Dashboard (`src/pages/index.tsx:248-257`; anexos em `src/hooks/useVisibilityPolling.ts:151-169`). Total por aba no Dashboard: 5 listeners de visibilidade e 4 pares online/offline, todos corretamente removidos no unmount, mas todos disparando trabalho redundante (ex.: cada um pode disparar sua própria reconexão/poll).
- **Impacto na UX:** trabalho duplicado a cada troca de aba/rede; amplifica C02/C03.
- **Correção curta:** um único barramento de visibilidade/rede compartilhado (módulo/contexto) do qual os controladores assinam.

### C28 — P3 — Feedback desonesto em Configurações: "recalcular" não recalcula

- **Evidência:** `handleRecalculate` só exibe toast de sucesso, sem chamar API nem recalcular estado (`src/pages/settings.tsx:695-701`), e o botão não tem estado de progresso (`src/pages/settings.tsx:1608`).
- **Cenário:** usuário ajusta CAPEX/tarifas, clica recalcular, vê "reprocessados" e sai da tela sem salvar — a projeção exibida (`src/pages/settings.tsx:611-632`) é só do formulário não salvo, e nada foi persistido.
- **Impacto na UX:** falsa sensação de persistência/recálculo em tela de parâmetros financeiros.
- **Correção curta:** remover o botão ou fazê-lo recalcular de verdade/salvar; nunca toast de sucesso para no-op.

## 3. Mapa de polling/SSE por tela (evidência para C02/C03/C27)

| Tela | Fontes simultâneas de dados (cliente) |
|---|---|
| Dashboard (`src/pages/index.tsx` + `Layout`) | SSE do indicador no Layout + SSE da página; `useVisibilityPolling` status 8s/30s (`src/pages/index.tsx:248-251`) e estatísticas 120s (`src/pages/index.tsx:254-257`); intervalos próprios: bateria 120s (`src/components/BatteryHealthWidget.tsx:65`), tarifa 300s (`src/components/TariffStatusBadge.tsx:66`), payback resumo 300s (`src/components/PaybackSummaryWidget.tsx:55`), clima 30min (`src/components/WeatherWidget.tsx:95-97`). Carga inicial paralela em `src/pages/index.tsx:237-243`. |
| Estatísticas | SSE ×2 (Layout + página, `src/pages/statistics.tsx:111`); polling pesado de 2s (`src/pages/statistics.tsx:200-203`); histórico por range (`src/pages/statistics.tsx:156-158`); payback único com guarda (`src/pages/statistics.tsx:182-198`) **e** gráfico de payback com polling próprio de 300s para o mesmo endpoint (`src/components/PaybackAmortizationChart.tsx:77-81`); modal busca preview ao abrir/mudar (`src/components/ReportExportModal.tsx:122-126`). |
| Kiosk (sem Layout) | SSE da página (`src/pages/kiosk.tsx:54-58`) + SSE oculto do indicador (C02); polling de 2s (`src/pages/kiosk.tsx:191-194`); relógio 1s (`src/pages/kiosk.tsx:84`); bateria compacta 120s, tarifa compacta 300s, clima compacto 30min (`src/pages/kiosk.tsx:802-804`). |
| Dispositivos | SSE ×2 (Layout + página, `src/pages/devices.tsx:61`); cargas únicas de settings/aparelhos (`src/pages/devices.tsx:197-200`); sincronização de limites por telemetria (`src/pages/devices.tsx:131-138`). |
| Automações / Configurações / Perfil | SSE somente via indicador do Layout (nenhuma tela usa a telemetria — conexão aberta sem consumidor); cargas únicas de formulário. |
| Login / Registro | Sem Layout/telemetria; só submits de formulário. |

## 4. Hipóteses (não confirmadas só pelo cliente)

### H01 — Idempotência no servidor é desconhecida para POSTs duplicados

- **Evidência/limite:** o cliente pode emitir duplicatas (C01, C25, C26-logout) e salvamentos repetidos idempotentes por desenho (storm-mode envia o valor alvo, não um toggle — `src/pages/index.tsx:262-267`; settings/automações reenviam o snapshot — `src/pages/settings.tsx:284-318`). Não foi avaliado se `/api/test-control`, `/api/storm-mode` ou `/api/auth/2fa` deduplicam por chave de idempotência — APIs fora do escopo desta auditoria e vedadas a chamadas reais nesta fase.
- **Correção curta:** tratar duplicata no cliente como bug mesmo assim (C01/C25) e, na fase de API, exigir chave de idempotência nos controles físicos.

### H02 — Submissão implícita (Enter) pode contornar botão `disabled` em alguns navegadores

- **Evidência/limite:** login (`src/pages/login.tsx:33-35,385`), registro (`src/pages/register.tsx:32-43,198`), perfil (`src/pages/profile.tsx:269-283,318-336`), configurações (`src/pages/settings.tsx:275-278,800`) e automações (`src/pages/automations.tsx:325-327,454`) dependem só do `disabled` do botão; nenhum handler tem guarda `if (isSaving/isLoading) return`. O comportamento de implicit submission com botão desabilitado varia e não foi reproduzido em navegador nesta fase.
- **Correção curta:** guarda de reentrância no início de cada handler crítico (ref), independente do botão.

### H03 — Cache HTTP padrão pode servir respostas velhas em fetches sem `no-store`/`?t=`

- **Evidência/limite:** vários fetches não passam `cache: "no-store"` nem cache-buster (ex.: `src/pages/index.tsx:130,150,176,192,211`; widgets em `src/components/BatteryHealthWidget.tsx:49`, `src/components/TariffStatusBadge.tsx:50`). Outros usam `no-store` (ex.: `src/pages/automations.tsx:179-180`) ou `?t=${Date.now()}` (`src/pages/statistics.tsx:139,162`). Os headers reais de resposta são definidos no servidor (fora do escopo) e não foram chamados.
- **Correção curta:** padronizar telemetria/status com `no-store` no cliente independentemente do header do servidor.

### H04 — StrictMode (dev) amplifica churn de efeitos; produção depende dos cleanups de C12–C14/C17

- **Evidência/limite:** `reactStrictMode: true` (`next.config.js:35`) monta/desmonta efeitos duas vezes em desenvolvimento. Os controladores principais limpam bem (seção 1), mas wake lock (C17), polling pós-destroy (C12) e setState no `stop` (C13) vazam justamente nesse ciclo — em produção o efeito é menor, não zero.
- **Correção curta:** corrigir C12/C13/C17 e validar o Kiosk em dev com StrictMode antes de homologar.

### H05 — `Tooltip` ignora props controladas e `asChild`

- **Evidência/limite:** `open`/`onOpenChange` são declarados mas nunca desestruturados/usados (`src/components/ui/tooltip.tsx:20-27`); `TooltipTrigger` ignora `asChild` e sempre envolve num `div` (`src/components/ui/tooltip.tsx:57-59`). Nenhum consumidor atual passa essas props (usos são `enabled`/children, ex.: `src/components/Layout.tsx:189-223`), então o impacto hoje é só em quem confiar na API.
- **Correção curta:** implementar controlado/`asChild` de verdade ou remover as props da API.

### H06 — Navegações rápidas concorrentes em `transitionNavigate`

- **Evidência/limite:** cada clique registra listeners de rota e um timeout de 2500ms (`src/utils/transitionNavigate.ts:25-51`) e o `TransitionLink` não deduplica cliques (`src/components/TransitionLink.tsx:15-30`). Múltiplos `startViewTransition` simultâneos têm comportamento dependente do navegador; não reproduzido nesta fase.
- **Correção curta:** ignorar novo clique enquanto houver transição pendente (ref global no util).

### H07 — Ponto "hovered" pode referenciar amostra já substituída por refresh

- **Evidência/limite:** Estatísticas guarda `hoveredPoint/hoveredHistPoint/hoveredCompPoint` como objeto copiado (`src/pages/statistics.tsx:115,128-133`) enquanto os dados são substituídos a cada 2s (`src/pages/statistics.tsx:200-203`); o gráfico de payback guarda `hoveredPoint` similar (`src/components/PaybackAmortizationChart.tsx:61`). O tooltip pode mostrar valor da amostra anterior sob o cursor — efeito apenas visual, não reproduzido pixel a pixel.
- **Correção curta:** guardar o índice/tempo e re-derivar o ponto dos dados atuais a cada render.

### H08 — Espelho `userRef` × estado no AuthContext é pareado hoje, frágil amanhã

- **Evidência/limite:** todo `setUser` atual tem par em `userRef.current` (`src/context/AuthContext.tsx:126,155,162,182,220`), mas o desenho exige lembrar nos dois lugares em cada caminho futuro de mutação de sessão.
- **Correção curta:** fonte única (estado) + leitura via ref só onde o callback assíncrono precisa; ou reducer de sessão.

## 5. Contagens (conferidas no texto)

- Confirmados: **28** — P0: 1 (C01) · P1: 9 (C02–C10) · P2: 15 (C11–C25) · P3: 3 (C26–C28)
- Hipóteses: **8** (H01–H08), sem severidade atribuída

## 6. Inventário de UI para o app nativo (especificação visual/estrutural)

Convenções globais observadas: tema escuro "obsidian" (`#070A0D`/`#11171C`, bordas `#222F3E`), primária emerald (`#10B981`), mono JetBrains para telemetria e Inter para texto (`src/pages/_document.tsx:17-24`); cards com raio 4–8px (dash) ou 16–24px (kiosk); alvos de toque ≥44px na navegação mobile; toasts em viewport inferior (`src/components/ui/toast.tsx:40-54`) via `src/hooks/use-toast.ts:39-53`. Regra de honestidade já presente em parte do app e que deve virar contrato nativo: valor ausente = `—`, nunca 0 fabricado (`src/pages/statistics.tsx:260-271`, `src/pages/kiosk.tsx:199-243`) — exceto nos desvios de C10.

### 6.1 Shell global (`Layout` + `_app`)

- Header sticky: logo Zap + "WattFlow v2.4 Pro", navegação desktop com 5 abas (Painel `/`, Estatísticas `/statistics`, Automações `/automations`, Dispositivos `/devices`, Configurações `/settings`), pill de conexão SSE, atalho Kiosk (ícone Monitor), chip de perfil (nome/e-mail quando `user`) e botão Sair (`src/components/Layout.tsx:89-103,139-309`). Ao rolar >25px o header encolhe (h-12) e os rótulos da nav colapsam (`src/components/Layout.tsx:80-87,149,211-215`).
- Mobile: bottom nav fixa com as mesmas 5 abas, ícone+rótulo 11px, indicador superior na aba ativa, área segura (`safe-area-inset-bottom`) (`src/components/Layout.tsx:12-68,340`).
- Rodapé: "SISTEMA ATS INTEGRADO • ECOFLOW POWER OCEAN" + crédito (`src/components/Layout.tsx:323-335`). Prompt de instalação PWA flutuante no topo (`src/components/PwaInstallPrompt.tsx:82-153`), dispensável por 7 dias via `localStorage`.
- Estados do shell: com `isLoading` de auth, tela cheia "Carregando WattFlow…" (`src/components/Layout.tsx:109-129`); sem usuário, chip/sair somem mas a navegação permanece visível (`src/components/Layout.tsx:255-306`). `Toaster` global em `_app` (`src/pages/_app.tsx:25-40`); registro de service worker em `window load` (`src/pages/_app.tsx:9-22`).

### 6.2 Telas

**Dashboard — Painel de Energia EcoFlow & ATS (`src/pages/index.tsx`, rota `/`)**

- Ordem vertical: banner Auto-Storm (`StormAlertBanner`, rosa, com "Gerenciar" → `/automations` e X de dispensar — `src/components/StormAlertBanner.tsx:39-110`), banner manual Modo Tempestade (âmbar, botão Desativar), faixa de comando (título, badge SSE/8s, `TariffStatusBadge`, nó "FONTE: SOLAR/BATERIA | REDE (ATS BYPASS) | STANDBY", botão Modo Tempestade, botão Sincronizar — `src/pages/index.tsx:415-554`), alerta de feedback (verde/vermelho, `role="alert"` — `src/pages/index.tsx:556-574`), alerta de não-configuração (`src/pages/index.tsx:576-579`).
- Corpo: gauges/KPIs de bateria, solar, saída e líquido derivados de telemetria com fallback para polling (`src/pages/index.tsx:315-335`); seção "Inteligência Solar, Clima, Inversor & Diagnóstico BMS" com `PaybackSummaryWidget` (`src/pages/index.tsx:1038,1044`) e `WeatherWidget` (`src/pages/index.tsx:1238`); seção de carga de saída do inversor (`src/pages/index.tsx:1333`); grade com `BatteryHealthWidget` e `AtsHealthWidget initialData` compacto (`src/pages/index.tsx:1393-1397`); simulador por aparelhos — grade de cards clicáveis ON/OFF com potência/categoria (`src/pages/index.tsx:1432-1511`) e comparativo Real × Simulação (`src/pages/index.tsx:1513+`); potência de recarga AC (`src/pages/index.tsx:1674`); tabela/lista de logs recentes de comutação (`src/pages/index.tsx:1749`).
- Estados: aparelho vazio mostra texto de inicialização (loading e vazio se confundem — `src/pages/index.tsx:1443-1446`); valores nulos como `—`; feedback de sync/storm com spinner no botão; sem skeleton de página (widgets têm skeletons próprios, seção 6.3).

**Estatísticas — Balanço Energético EcoFlow (`src/pages/statistics.tsx`, rota `/statistics`)**

- Cabeçalho: eyebrow "ECOFLOW ATS MATRIX · SYS.ID: WF-9940-LFP", título "(Últimos 30 Minutos)", última sincronização "há Xs/aguardando", botões Exportar Relatório (abre modal) e Atualizar (`src/pages/statistics.tsx:398-444`).
- Seção 1 Potência Instantânea (Ao Vivo): 3 cards (Geração PV, Saída, Líquido) com sparkline SVG, delta % vs média e badge GERANDO/STANDBY/SEM LEITURA (`src/pages/statistics.tsx:447-506`).
- Seção 2 Gasto & Balanço Acumulado (energia/consumo/líquido em Wh/kWh — `src/pages/statistics.tsx:727`), Seção 3 Economia Financeira Real (`src/pages/statistics.tsx:873-876`), Seção 4 Curva Multitemporal (`src/pages/statistics.tsx:1009-1064`): abas Hoje vs Ontem / Hoje 00h-23h59 / 7 Dias / 30 Dias / Anual, botão imprimir, legenda de séries e pills de KPI; gráfico SVG com hover (pontos hoje/ontem) e opacidade reduzida durante loading (`src/pages/statistics.tsx:1100-1126`), erro com texto + botão de retry (`src/pages/statistics.tsx:1114-1125`).
- Seguem: `PaybackAmortizationChart` (`#curva-payback`, `src/pages/statistics.tsx:1632`), `AtsHealthWidget` (`#ats-health`, `src/pages/statistics.tsx:1697`), Painel Analítico de Previsão Solar e BMS com medidor de temperatura (`src/pages/statistics.tsx:1701,1864`), Projeção de Cargas/Autonomia (`src/pages/statistics.tsx:2038`) e Tabela de Amostras de Telemetria (`src/pages/statistics.tsx:2149,2274`). Modal de relatórios montado sempre, aberto por estado (`src/pages/statistics.tsx:2369-2372`).
- Estados: loading de histórico com `opacity-40` + skeleton inicial; erro de histórico com retry; sem dados ⇒ KPIs em `—` via helpers `fmtUnit/fmtCurrency/reading` (`src/pages/statistics.tsx:243-271`).

**Automações — Gatilhos & Regras (`src/pages/automations.tsx`, rota `/automations`)**

- Formulário único (`noValidate`) com cabeçalho, "Loop 24/7 Ativo", botões Restaurar Padrões (torna) e Salvar Alterações (`type=submit`, spinner — `src/pages/automations.tsx:420-462`).
- Módulos com sliders (`input range` estilizado por tom) + toggles (`Toggle/ToggleRow` locais, `src/pages/automations.tsx:42-106`): limiares ATS ligar/desligar e automação ativa; Auto-Storm (reserva %, gatilho de chuva mm, pré-carga); Smart Charging (min/max W de recarga AC); Tarifa Branca (ativa, dias úteis, horários ponta/intermediário, piso de reserva, bloqueio de carga); Histerese adaptativa + janela anti-chattering (min) e modo apenas-diurno; Módulo 06 avançado com toggles extras, card "Janela Solar do Dia" (nascer/pôr via `formatSolarTime`, badge Modo Noturno/Período Solar Ativo — `src/pages/automations.tsx:983-1002`) e sliders condicionais de corte ensolarado/nublado quando a histerese adaptativa está ativa (`src/pages/automations.tsx:1004-1049`).
- Estados: **sem gate de loading** — o formulário aparece com defaults (90/30 etc., `src/pages/automations.tsx:110-147`) e é sobrescrito ao carregar (risco C09/C11); feedback só por toast (`src/pages/automations.tsx:165-171`).

**Dispositivos (`src/pages/devices.tsx`, rota `/devices`)**

- Seções: Saúde da Bateria & BMS — presets de estação em pills (RIVER 2 Pro 768Wh … DELTA Pro 3 4096Wh, `src/pages/devices.tsx:44-51`), sliders de capacidade e limiares térmicos, limites nativos de SOC vindos da telemetria (`src/pages/devices.tsx:131-138,526-527`); Chave ATS Tomzn + desgaste mecânico dos relés com barra/tema (`src/pages/devices.tsx:1078,1146`); Simulador de Autonomia Residencial — perfis pré-definidos (`src/pages/devices.tsx:54-58`), slider de carga manual e métricas (`src/pages/devices.tsx:519-547,1218`); Calibração e Diagnóstico ATS com varredura de barramento e exportação de diagnóstico (`src/pages/devices.tsx:553-638,1384`); Painel de Teste de Comutação Segura com 3 botões (Telemetria/Ligar AC/Desligar AC) protegidos por modal de palavra (`src/pages/devices.tsx:1443-1518`); Gerenciador de Aparelhos & Cargas — simulação por seleção, cadastro (nome/W/categoria/ícone) e grade de aparelhos com excluir (`src/pages/devices.tsx:1521-1778`).
- Modal de confirmação destrutiva: digitar exatamente LIGAR/DESLIGAR/TELEMETRIA, Enter confirma, Esc cancela, clique fora fecha, animação de saída 180ms (`src/pages/devices.tsx:400-407,1784-1879`).
- Estados: spinner "Carregando lista de aparelhos…" (`src/pages/devices.tsx:1687-1691`), vazio "Nenhum aparelho cadastrado ainda." (`src/pages/devices.tsx:1692-1695`), feedback de teste em caixa `role="alert"` (`src/pages/devices.tsx:1494-1517`), toasts nas demais ações. Salvar hardware recarrega settings ao concluir (`src/pages/devices.tsx:218-224`).

**Configurações (`src/pages/settings.tsx`, rota `/settings`)**

- Formulário único com cabeçalho cockpit: Restaurar Padrões de Fábrica (na prática recarrega do servidor — C24) e Salvar Todas as Configurações; banner de feedback ACK 200 OK/ERRO (`src/pages/settings.tsx:766-836`).
- Bento grid: 1) EcoFlow Developer Open API (endpoint, Access Key com copiar, Access Secret mascarado com olho, serial, botão Descobrir Dispositivos + lista/badge do detectado, fita de status handshake — `src/pages/settings.tsx:843-1060`); 2) Canais de Notificação (Web Push assinar/testar com estado de permissão, Telegram testar, WhatsApp testar, campos mascarados — `src/pages/settings.tsx:1061-1296`); 3) Relatório Executivo Noturno (ativo, horário, métricas generation/savings/atsCycles/soc — `src/pages/settings.tsx:1297-1371`); 4) Alertas Críticos em Tempo Real (toggles por evento + cooldown — `src/pages/settings.tsx:1372-1441`); 5) Parâmetros Econômicos & CAPEX (tarifas base/ponta/intermediária/fora-ponta, símbolo de moeda, CAPEX/data/inflação/meta, barra de progresso de amortização — `src/pages/settings.tsx:1442-1617`, progresso em `src/pages/settings.tsx:1570`).
- Estados: sem gate de loading (defaults até chegar `loadSettings` — C09); cada ação auxiliar tem feedback próprio (mensagem inline + toast) e flag de progresso nos botões de teste/assinatura.

**Perfil (`src/pages/profile.tsx`, rota `/profile`)**

- Seções empilhadas: Dados Pessoais e E-mail (nome, e-mail, senha atual só quando o e-mail muda — `src/pages/profile.tsx:80-82,844-955`); Segurança & Alteração de Senha com checklist de força em tempo real (`src/pages/profile.tsx:646+`, seção em `src/pages/profile.tsx:974`); Autenticação 2FA (Iniciar setup → QR Code + segredo copiável + token de 6 dígitos + senha; Desativar via modal com senha — `src/pages/profile.tsx:1129-1340,1583-1606`); Passkeys/Biometria (lista, criar com WebAuthn, excluir por item — `src/pages/profile.tsx:1341-1446`); Sessões Ativas e Dispositivos Autorizados (lista com UA/IP/datas, revogar uma com `window.confirm`, revogar outras mantendo a atual — `src/pages/profile.tsx:222-266,1447+`).
- Estados: "Carregando sessões…" (`src/pages/profile.tsx:1472`), erro de sessões via toast + flag, feedbacks inline por formulário, botões com spinner/`disabled` por operação (exceto setup 2FA — C25).

**Login (`src/pages/login.tsx`, rota `/login`)**

- Top bar com badge "TELEMETRIA EMS: ONLINE" e "ENCLAVE TLS 1.3 / FIDO2"; card central 440px com logo, título e selo de barramento (`src/pages/login.tsx:171-221`). Formulário e-mail/senha (olho de visibilidade), "Lembrar-me", alerta de erro, botão Entrar com spinner (``disabled={isLoading}`` — `src/pages/login.tsx:385`).
- Passo 2FA condicional: formulário de token de 6 dígitos com Voltar (`src/pages/login.tsx:235-290`). "Esqueci a senha" e "Entrar com Passkey" são botões que só mostram toast de indisponibilidade (`src/pages/login.tsx:141-158`) — no nativo, omitir ou desabilitar com explicação.
- Estados: erro inline + toast (inclui tratamento específico 429), sem skeleton.

**Registro (`src/pages/register.tsx`, rota `/register`)**

- Card central; se cadastro público desabilitado (prop SSR `ALLOW_PUBLIC_REGISTRATION` — `src/pages/register.tsx:15-21`), alerta âmbar, campos desabilitados e CTA troca para "Ir para Login" (`src/pages/register.tsx:108-121,195-214`). Senha 12–128 validada no cliente e no input (`src/pages/register.tsx:36-41,183-184`).

**Kiosk — Modo Painel de Parede (`src/pages/kiosk.tsx`, rota `/kiosk`, sem Layout)**

- Tela cheia preta OLED, sem scroll: faixa superior (logo + WALL PANEL + status + relógio/data 1s), controles auto-ocultos após 5s de inatividade (mousemove/touch/keydown — `src/pages/kiosk.tsx:137-157`) com fullscreen, sair e indicador de WakeLock; miolo em 3 colunas — gauge circular de bateria (SVG r=82, cor por faixa ≤25 erro/≤50 âmbar/>50 primária — `src/pages/kiosk.tsx:253-271`), Solar PV + líquido, Carga AC com consumo diário/autonomia; rodapé sinóptico ATS com 4 nós (Painéis PV → EcoFlow BMS → Chave ATS → Residência) e setas (`src/pages/kiosk.tsx:692-794`); extras fora do mock: pills compactos de bateria, tarifa, clima e conexão (`src/pages/kiosk.tsx:800-812`).
- Estados: nenhum valor inventado — `—`, "Aguardando telemetria", "Sem histórico hoje", "sem leitura" (`src/pages/kiosk.tsx:199-243,653-657,686`); `isLoading` existe mas não é usado na renderização (`src/pages/kiosk.tsx:60,183`) — primeiro paint já mostra `—`. Endereço ATS default-true antes de qualquer leitura é o desvio de C06 (`src/pages/kiosk.tsx:246-251`).

### 6.3 Componentes reutilizáveis (especificação)

| Componente | Variantes/contrato visual | Dados/estados |
|---|---|---|
| `ConnectionStatusIndicator` (`src/components/ConnectionStatusIndicator.tsx:28-78`) | Pill status: LIVE/Ao Vivo (emerald+ping), POLLING (emerald), CONNECTING (sky), RECONNECTING (amber), OFFLINE (rose); rótulo oculto no mobile salvo `showLabelOnMobile`; clique reconecta quando não-LIVE; tooltip com última atualização | Hoje assina telemetria sozinho (C02); no nativo deve ser apresentacional |
| `TariffStatusBadge` (`src/components/TariffStatusBadge.tsx:8-32,115-227`) | Pill "Tarifa: R$/kWh"; compacto muda rótulo/cor por período (PONTA rose/INTER amber/FORA PONTA emerald); expandido mantém valor + tooltip explicativo | Sem TOU ⇒ "Tarifa Fixa Única" no tooltip; sem dados ⇒ `--/kWh`; loading = pill pulsante (`src/components/TariffStatusBadge.tsx:70-80`) |
| `BatteryHealthWidget` (`src/components/BatteryHealthWidget.tsx`) | Compacto: pill "°C \| SOH \| ciclos" ou selo "Hardware EMS Integrado" (River 2, tooltip explicativo); Expandido: badge térmico, banners de corte/throttling, régua 20–60°C, anel SVG de SOH e grade de métricas | Loading = bloco pulsante; falha ⇒ defaults fabricados (C10) |
| `AtsHealthWidget` (`src/components/AtsHealthWidget.tsx`) | Compacto: pill "ATS: % (∼anos)" linkando `/statistics#ats-health`; Expandido: gauge de vida útil + barra, 3 cards (ciclos realizados, durabilidade, última comutação) | Loading = bloco pulsante; falha ⇒ fallback 100% (C10) |
| `WeatherWidget` (`src/components/WeatherWidget.tsx`) | Compacto: ícone + máx °C + geração estimada + selos NO-BREAK/STANDBY; Expandido: destaque climático, geração solar do dia (HSP), nascer/pôr do sol, card Auto-Storm com limiares | Loading = skeleton estrutural; sem localização ⇒ card CTA para `/settings`; outro erro sem dados ⇒ some (retorna `null` — `src/components/WeatherWidget.tsx:145-149`) |
| `PaybackSummaryWidget` / `PaybackAmortizationChart` (`src/components/PaybackSummaryWidget.tsx`, `src/components/PaybackAmortizationChart.tsx`) | Resumo: 3 KPIs (CAPEX, economia acumulada +% pago, saldo), trilha de progresso com marcos 0–100%, ritmo mensal/diário, previsão de break-even, projeção 10 anos; Gráfico: SVG 1000×260, linha histórica + projetada tracejada, linha de CAPEX, marcador de break-even, hover com valores | Não configurado (ou erro) ⇒ CTA "Configurar Investimento/CAPEX" (`src/components/PaybackSummaryWidget.tsx:91-128`); loading = skeleton com grade de métricas |
| `StormAlertBanner` (`src/components/StormAlertBanner.tsx:39-110`) | Banner rose `role=alert`: título, selo "Defesa Meteorológica Ativa", hora do disparo, texto com reserva % e pré-carga, chips Inversor em Standby/Proteção contra Blackout, ações Gerenciar e dispensar | Some ao dispensar (C16) |
| `ReportExportModal` (`src/components/ReportExportModal.tsx`) | Dialog centrado com scroll-lock e Esc: seletor de período (24h/7d/30d/mês/custom), datas customizadas, delimitador CSV, preview em 4 KPI cards, rodapé Fechar/Exportar CSV/Imprimir-PDF | Preview: skeleton 4 cards, erro em caixa rose, vazio explicativo; export com spinner + feedback inline e toast |
| `PwaInstallPrompt` (`src/components/PwaInstallPrompt.tsx`) | Card flutuante superior: Android (prompt nativo Instalar/Agora não) ou iOS (passo a passo Safari) | Dispensado por 7 dias; no nativo este componente não se aplica |
| `Layout`/`BottomNav` (`src/components/Layout.tsx`) | Ver 6.1 | Loading de auth em tela cheia |
| `Tooltip` (`src/components/ui/tooltip.tsx`) | Hover/focus, posicionamento por `side`, seta; largura máx 280px/xs | Props controladas/`asChild` ignoradas (H05) — não usar como contrato |
| `Toast` (`src/components/ui/toast.tsx` + `src/hooks/use-toast.ts`) | Viewport inferior-direita, tipos success/error/warning/info/loading com ícone, título+descrição, fechar | Uso transversal para sucesso/erro de todas as mutações |
| `TransitionLink` (`src/components/TransitionLink.tsx` + `src/utils/transitionNavigate.ts`) | Link com View Transitions quando disponível; fallback `router.push`; Ctrl/Cmd/shift/clique-meio abrem comportamento padrão | Sem dedupe de cliques (H06) |

### 6.4 Matriz de estados por tela (para o contrato nativo)

| Tela/Widget | Loading | Vazio/ausente | Erro | Offline/stale |
|---|---|---|---|---|
| Dashboard | Widgets com skeleton; página sem skeleton geral | Aparelhos: texto de inicialização; valores `—` | `syncFeedback` de erro; toasts | Badge CICLO SSE/8s; snapshot congelado possível (C06) |
| Estatísticas | Histórico com opacidade+retry; KPIs `—` | `—` via helpers; sem leitura ⇒ "SEM LEITURA" | Erro de histórico com retry (`src/pages/statistics.tsx:1114-1125`) | "há Xs" da última sincronização |
| Automações | **Sem estado** (defaults visíveis) | Solar `—` quando sem previsão | Toast de erro (parcial em C07) | N/A (formulário) |
| Dispositivos | Spinner aparelhos; botões com spinner | "Nenhum aparelho cadastrado ainda." | Toast + caixa `role=alert` do test-control | SOC da simulação cai para 100 se sem telemetria (C23 vizinho) |
| Configurações | **Sem estado** (defaults visíveis) | Segredos mascarados `••••` + flags `has*` | Banner ACK/ERRO + toasts por canal | Push: "Não Suportado/Bloqueado/Pendente" (`src/pages/settings.tsx:634-640`) |
| Perfil | "Carregando sessões…" | Listas vazias por seção | Toasts + feedback inline | Sessão preservada offline pelo AuthContext |
| Login/Registro | Botão spinner/`disabled` | N/A | Alerta inline + toast (429 específico) | Erro de conexão genérico |
| Kiosk | Inexistente na render (`—` inicial) | "sem leitura"/"Sem histórico hoje" | Log em console; valores `—` | Indicador de conexão + WakeLock |
| Widgets (bateria/ATS/tarifa/payback) | Bloco/pill pulsante | CTA de configuração (payback) ou `null` (clima) | Silencioso com retenção do anterior — **exceto ATS/bateria que fabricam saúde (C10)** | Mantêm dado anterior sem marca de idade |

### 6.5 Contrato mínimo de estado para o app nativo (derivado dos achados)

1. **Uma única fonte de telemetria** por sessão (sem C02): store com `{snapshot, updatedAt, connectionStatus}`; todo widget consome dela, com idade visível quando `stale`.
2. **Nunca fabricar saúde/valor** em erro ou ausência (C10): ausente = `—`/estado de erro explícito.
3. **Toda mutação física** (AC on/off, storm-mode, sync, auth) com chave de idempotência, trava de voo no cliente e confirmação tipada para comutação manual (padrão já existente em Dispositivos).
4. **Formulários**: gate de loading antes de editar + dirty por campo antes de aplicar carga tardia (C09/C11); salvamento atômico ou feedback de sucesso parcial (C07).
5. **Sincronização entre telas/abas**: invalidação por broadcast/storage e conflito otimista (C08); no nativo, equivalem a deep-link/state-restore com versão do recurso.
6. **Polling único com guarda de voo** e intervalos por criticidade (status 8s, estatísticas ≥30s, clima ≥15min) em vez de 2s no endpoint pesado (C03).


