# Revisão Sentinel — telas M5 (PixelCraft F7G) + fix web A3 — F7H

- **Base:** `feat/android-native`; contrato de referência = freeze F7C aprovado no F7F (`impl-m5-backend.md` §§1–6).
- **Método:** leitura integral dos VM/DTOs/APIs novos + telas amostradas nos pontos de contrato + reexecução própria fresca: `testDevDebugUnitTest` com resultados apagados (**102/102, 0 failures/errors/skipped**, 13 suítes), `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` **0 errors** (33 warnings + 1 info) — idênticos ao log. Sem emulador nesta missão.

## Veredito: [APROVADO COM AJUSTES] — zero bloqueios nas telas M5

**Liberação: smoke E2E das telas M5 LIBERADO; commits locais do lote M5 LIBERADOS** (backend F7C + fixture F7D + telas F7G + web A3 de 1 linha), com o resíduo web W-1 como fatia seguinte nomeada (não bloqueia o lote nativo — ver §7).

---

## 1. Fidelidade ao contrato congelado: CONFIRMADO

- **GET sem `data` → wizard:** `data == null` vira `Unconfigured` com baselines/pendentes limpos (`SettingsViewModel.kt:291-297`); o save do wizard cria **sem `expectedUpdatedAt`** (`:595`, omitido do JSON por `explicitNulls=false` em `NetworkModule.kt:50` — o mesmo cuidado do M3). Com linha, todo POST carrega a versão lida do GET (`serverVersion = data.updatedAt`, `:331`, reaplicada em cada payload de seção, `:610-617`).
- **Corpo só com graváveis:** `SettingsPostRequestDto` contém somente campos do schema de escrita — server-owned do freeze §2 (`atsLastSwitchedAt`, `lastBattery*`, ecos `has*`/`*Masked`, `ecoFlowStatus`) estão **fora do DTO** e portanto nunca são enviados; ausência (null omitido) = não toca, como manda o contrato.
- **Segredo:** formulários nascem vazios (`:340,343,349,352`); vazio/não tocado é omitido do payload (`:465,468,478,481`), digitado substitui; a tela exibe apenas flags/máscara do GET (`savedSecrets`) e o texto “salvo •••• (toque para substituir)” (`SettingsScreen.kt:633,668,744,777`); após save bem-sucedido os campos digitados são limpos (`:741,746`). Nenhum `Log.*` nos arquivos de settings (busca zerada) — segredo nunca em log/intent/print.
- **409 `settings_conflict`:** estado `Conflict` expõe a versão do servidor extraída do corpo (`AppError.Conflict409.serverVersion`), a edição permanece intacta e *dirty* (provado em CT: chave nova `key-1→key-2` só na escolha explícita `saveOverServerVersion`, `SettingsViewModelTest.kt:187-204`). O card de conflito **não** oferece retry genérico — só “Manter minhas alterações e salvar” (com versão) ou “Recarregar do servidor” (`SettingsScreen.kt:1261-1305`): sem sobrescrita silenciosa e sem loop.
- **400 `version_required`:** vira estado nomeado `VersionRequired` (inclusive o ramo local “linha sem versão no GET bloqueia salvar” com 0 POST, `SettingsViewModel.kt:601-609`); CT prova exatamente 1 chamada mesmo após `advanceUntilIdle` — sem retry automático.
- **401 → login** (clear em load/save/discover/test/health) e **429 por `Retry-After`** com janela nas duas camadas (VM recusa; tela desabilita) — padrão herdado, sem loop.

## 2. Concorrência/estado: CONFIRMADO

- **Chave num ponto único** (`launchSave`, `:676-683`): pendente só é reutilizada com payload **idêntico** (igualdade de data class incluindo `expectedUpdatedAt`); divergiu ou intenção pós-409/serial-confirmada → chave nova gerada antes do POST. É o padrão M3T-B1 transplantado corretamente — o par misto (payload novo + chave velha) não tem caminho.
- **Trava de voo única de save** (`saveInFlight` CAS, `:675`): duplo toque = 1 POST/1 chave (CT). Ambíguo (offline/5xx) não limpa o pendente → retry manual com mesmo payload reusará a chave; editou → chave nova. Nada é enfileirado: offline vira `OfflineAmbiguous` nomeado com texto honesto (“nada foi enfileirado”, `SettingsScreen.kt:1225-1242`).
- **Epoch de carga** presente (resposta tardia de GET descartada, `:283,304`).
- **Dirty guard completo:** derivado de baseline por seção; `BackHandler` do sistema **e** botão voltar da AppBar pedem confirmação nomeada de descarte (`SettingsScreen.kt:83-118,127-133`); recarregar sujo também pede confirmação (`confirmReloadDiscard`). Wizard sujo sai pelo Cancelar (nada persistido — CT: cancelar = 0 POST).

## 3. Discover sem auto-seleção: CONFIRMADO

- `discover()` só lê e lista (`Listed`, vazia = sucesso honesto com `count:0`); `chooseDevice` apenas preenche o formulário e marca dirty — **0 POST** nesse ato (`:883-902`).
- Serial divergente da salva: `saveCredentials` abre confirmação nomeada com o texto `controlar {nome} · SN ••••{finais}` (`SettingsScreen.kt:512`) **antes** de qualquer POST; cancelar = 0 POST; confirmar = intenção nova (`forceNewKey=true`).
- `invalid_endpoint_region` aparece como erro tipado visível (`DiscoverUiState.Failed.errorCode`, CT). Precedência do corpo segue o freeze: chave/segredo digitados têm precedência, blank omitido cai para o armazenado no servidor (`:827-833`).

## 4. Test-notification pelo corpo: CONFIRMADO

- 200 com `success:false` mostra `errorDetails` do corpo (nunca “falhou o POST”); sucesso idem pelo corpo (`:936-952`; CT dedicado).
- **WEB_PUSH ausente da tela nativa:** busca por `WEB_PUSH` em `ui/settings/` = **zero hits**; o VM recusa qualquer canal fora de `TELEGRAM`/`WHATSAPP` com estado nomeado (`:916-932`). A5 respeitado — web-push não é prometido como push do app.

## 5. Dispositivos/health: CONFIRMADO

- Nulos exibem `—`/indisponível via formatadores (incl. os novos `celsius`/`volts`/`amps`, null → `MISSING`); nenhum zero fabricado nas linhas de texto (CT `health_nulos_preservados_sem_zero_fabricado`).
- 404 vira estado nomeado `NotConfigured`; `ecoFlowStatus == null` mostra “sem handshake registrado” (`SettingsScreen.kt:1016`). Idade/origem não são exibidas como se medidas.

## 6. Cargas/simulador: CONFIRMADO

- Totais e runtime vêm **somente** do servidor (`totalSimulatedWatts`, `formattedSimulatedRuntime` copiados do payload, `AppliancesViewModel.kt:124-127`); o cliente não recalcula nada.
- `batteryPercentage` é tratado como parâmetro do simulador em todos os lugares: campo nomeado `simulatorBatteryPercentage` com doc explícita (`:33-37`), rótulo “Parâmetro do simulador” e aviso “não a bateria medida” na tela (`AppliancesScreen.kt:219-224`). O `100` fixo do POST 201 do backend é ignorado porque a VM recarrega do servidor após mutações (nunca usa o corpo do 201 como fonte).
- Duplicado → 409 `duplicate_appliance_name` visível como mensagem nomeada (`:279-285`); excluir só com confirmação (cancelar = 0 DELETE provado em CT); toggle em lote escopado pelo servidor via `applianceIds`.

## 7. Fix web A3: correção de 1 linha CONFIRMADA; resíduo **não bloqueia** esta fatia

- Diff exato de 1 linha (`settings.tsx:345` → `POST /api/devices/discover`); grep próprio em `src/`+`e2e/`: **zero chamadores restantes** da rota velha — era o único.
- **Resíduo real (W-1):** a página lê `json.data.devices` (`settings.tsx:355-356`), mas o handler responde `devices`/`count` na raiz (freeze §3) — logo `json.data` é indefinido e o discover **web sempre cai no ramo de erro**, mesmo com a URL corrigida. Julgamento: **backlog nomeado com dono (ApexDev/web), não bloqueia o lote M5**, porque (i) o discover web já estava quebrado antes (rota inexistente → 404; o fix não regride nada), (ii) o contrato nativo M5 não depende da página web, e (iii) a correção do corpo é uma mudança web separada e trivial. Fica registrado que **paridade web do discover não pode ser declarada** até essa leitura ser ajustada (incluindo notar que a página web auto-seleciona o primeiro dispositivo — comportamento legado pré-existente, fora do contrato mobile).

## 8. Anti-clobber no destino: CONFIRMADO

- Marcadores conferidos no destino e verdes na reexecução: M3T-B1 (`AutomationsViewModel` 9/9), M4T-1 (`pendingRange` + `StatisticsViewModelTest` 20/20, incl. confinamento IO F6S), D1 (`SessionRepositoryTest` 12/12).
- **Backend intocado pelo F7G:** o status mostra `api/**`/`prisma` apenas com o delta F7C (revisado e aprovado no F7F) — nenhuma linha nova do PixelCraft nessas árvores; `android/` contém somente a fatia M5-telas.
- `AppError.Validation.errorCode` é aditivo com default `null` e só é populado no ramo 400/422 — consumidores antigos intactos (suíte inteira verde o prova).

## 9. Backlog do log §7: julgamento item a item

| Item | Julgamento |
| :--- | :--- |
| 1. Seções fora das três (alertas/smart/storm/tarifas) não editadas | **Aceito** — ausência = não toca (correto no contrato); dono PixelCraft nas superfícies próprias |
| 2. Hardware editável só exibição | **Aceito** — ação nomeada separada depois; tela declara o limite (`SettingsScreen.kt:1025`) |
| 3. Bottom-nav de 5 abas fora | **Aceito** — entrada por botões nomeados (Ajustes + banner BYOK navegável), nenhum destino morto |
| 4. Hardening R-M4-3/R-M4-4 posterior | **Aceito** — fora do escopo declarado da fatia |
| 5. Resíduo web `json.data.devices` | **W-1 acima** — backlog com dono ApexDev/web; não bloqueia o lote nativo |
| 6. A6 (discover sem zod por campo) | **Aceito** — dono ApexDev; cliente já tipa o que existe (`invalid_endpoint_region`) |

## Ajustes/residuais menores (não-bloqueantes)

| ID | Sev. | Onde | Nota |
| :--- | :--- | :--- | :--- |
| W-1 | P2 (web) | `settings.tsx:355` | Leitura do corpo do discover web (`json.data.devices` vs raiz) — fatia web seguinte, dono ApexDev. Bloqueia só a declaração de paridade web. |
| M5-P3a | P3 | `SettingsViewModel.kt:817` | `discover()` sem guarda de voo: duplo toque emite 2 POSTs de leitura (rate-limit 20/min do servidor contém; nenhum efeito colateral). Adicionar CAS como nas demais ações. |
| M5-P3b | P3 | `AppliancesViewModel.kt:163-166` | `busy` cai no `finally` antes do reload pós-mutação concluir — jitter cosmético do indicador; sem correção de dados (reload é a fonte). |

## Síntese

| Item | Resultado |
| :--- | :--- |
| Contrato versionado/mascarado (GET sem `data`, POST só graváveis, segredo omitido) | Confirmado por leitura + CTs |
| 409/400 tipados sem sobrescrita silenciosa nem loop; dirty guard incl. voltar do sistema | Confirmado (card de conflito sem retry genérico; `BackHandler`) |
| Chave única por intenção (padrão M3T-B1) + trava de voo + offline sem fila | Confirmado (`launchSave` ponto único; CTs de contagem/chave) |
| Discover sem auto-seleção + confirmação nomeada; test-notification pelo corpo; sem WEB_PUSH | Confirmado |
| Health nulos honestos; simulador só com totais do servidor | Confirmado |
| Fix web A3 (1 linha) | Confirmado; resíduo W-1 = backlog nomeado, não bloqueia o lote |
| Reexecução | JVM **102/102** fresco (Settings 12 + Appliances 5), assemble OK, lint 0 errors |
| Anti-clobber | M3T-B1/M4T-1/IO/D1 verdes; backend intocado pelo F7G |

**[APROVADO COM AJUSTES]** — liberar o smoke E2E das telas M5 e os commits locais do lote M5; W-1 entra como primeira fatia web seguinte (dono ApexDev), e M5-P3a/P3b como micro-higiene do hardening.
