# Revisão Sentinel — re-review delta F7L (B-1 fio do toggle + B-2 guarda do discover) — F7M

- **Base:** `feat/android-native` (confirmada); review anterior F7K (`review-m5fixes-sentinel.md`, REPROVADO com B-1/B-2). Fix 2 (health) e P3b já aprovados no F7K — fora deste delta.
- **Método:** leitura do delta nos arquivos reais + **sonda de fio repetida** (teste JVM temporário com a config exata do app, executado e removido — árvore limpa conferida) + reexecução fresca: `testDevDebugUnitTest` (**107/107, 0 falhas**), `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` **0 errors** (33 warnings + 1 info).

## Veredito: [APROVADO COM AJUSTES] — B-1 e B-2 resolvidos; zero bloqueios no delta

**Liberação: re-smoke S6+S7 do E2EGuardian LIBERADO; commits do lote M5 LIBERADOS.** O único ajuste nomeado é o irmão `AdvancedDto` (P2, fatia própria do PixelCraft — não bloqueia este lote, ver §3).

---

## 1. B-1 resolvido no fio: CONFIRMADO por sonda repetida

- **Correção estrutural:** `action: String` **sem default** em `AppliancesDtos.kt:56`; literal explícito no único ponto de construção de produção (`AppliancesViewModel.kt:159` — grep próprio em `app/src` confirma: nenhuma outra construção em `main/`, e a de teste também passa o campo). Sem default para comparar, `encodeDefaults=false` já não tem o que omitir. `encodeDefaults` **não** foi ligado globalmente (`NetworkModule.kt:46-51` inalterado).
- **Sonda refeita (mesma do F7K, atualizada para o novo construtor):** serializando o DTO real com a config do app, o corpo agora é:

  ```json
  {"action":"toggleSimulation","applianceIds":["x"],"isActive":true}
  ```

  O `action` está no fio. (Na primeira tentativa a sonda nem compilou — omitir o campo tornou-se erro de compilação, o que por si só prova que a omissão ficou estruturalmente impossível nas construções.)
- **CT de fio fiel:** `toggle_lote_serializa_action_no_fio` (`AppliancesViewModelTest.kt:139-154`) replica a config do `NetworkModule` (`ignoreUnknownKeys=true`, `explicitNulls=false`, `encodeDefaults` no default) — idêntica nos pontos que afetam codificação à instância real — e assevera `"toggleSimulation"`, `applianceIds` e o id no texto serializado. É a mesma prova da sonda, agora permanente na suíte.
- Nenhuma outra forma de POST (individual/create/delete) foi alterada.

## 2. B-2 resolvido: CONFIRMADO

- O CAS de `discoverInFlight` agora acontece **depois** da leitura do estado (`SettingsViewModel.kt:838-844`): todo `return` de estado não-carregável (`Loading`/`LoadError`) é pré-CAS e não pode mais vazar a guarda. O `finally` da corrotina lançada segue liberando a guarda no caminho feliz.
- **Janela nova procurada e não encontrada:** entre a leitura do estado e o CAS não há suspensão — ambos rodam na thread Main serializada dos eventos de UI; se outro voo já detém a guarda, o CAS continua sendo a arbitragem (caminho feliz do duplo toque preservado, CT do F7J verde).
- **CT com gate genuíno** (`discover_em_loading_nao_vaza_guarda`, `SettingsViewModelTest.kt:501-530`): toque durante `Loading` (settings travado por `CompletableDeferred`) = **0 chamadas**; após o `Loaded`, novo toque = **1 chamada** e estado `Listed` publicado. Prova exatamente o vazamento antigo e a recuperação.

## 3. Auditoria de vizinhos do B-1: mecanismo do irmão CONFIRMADO; disposição = fatia própria (não bloqueia o lote)

- **O irmão é real.** `AdvancedDto` (`AutomationsDtos.kt:71-95`) tem 23 campos, dos quais **21 com defaults não-nulos** espelho do servidor (85, 200, 1000, `"17:30"`, `false`…; os outros 2 são `null` intencionais). É construído em `AutomationsViewModel.kt:429` (`form.advanced.toDto()`). Com `encodeDefaults=false`, submeter deliberadamente um campo igual ao default do DTO quando o servidor guarda outro valor **omite o campo do fio**; o servidor mescla só campos presentes (“Campos ausentes nao sao tocados”, `automations.ts:133-140`) e mantém o valor antigo — **escrita silenciosamente perdida** na superfície de Automações (M3).
- **A afirmação do apêndice sobre os demais DTOs está correta:** varredura dos defaults não-nulos em todo o pacote `dto/` retorna apenas DTOs de **resposta** (`success=false` etc., nunca codificados) e o `tokenType="Bearer"` de resposta de auth — nenhum outro DTO de request tem default não-nulo. `SettingsPostRequestDto`/`DiscoverRequestDto`/`ApplianceCreateRequestDto` só têm defaults `null` (omissão intencional) ou campos obrigatórios.
- **Julgamento — severidade P2, destino: fatia própria do PixelCraft (Automations), NÃO bloqueia o lote M5.** Razões: (i) superfície distinta (M3, já entregue — comportamento pré-existente, não regressão do F7L); (ii) gatilho estreito (usuário fixa deliberadamente o valor-default exato divergindo do servidor); (iii) o lote M5 não toca Automações. Correção sugerida na própria fatia: `@EncodeDefault(ALWAYS)` seletivo nos 21 campos (preserva os defaults de decode do GET) ou DTO de escrita sem defaults espelhados na construção — em ambos os casos com CT em nível de fio análogo ao do B-1. Prazo nomeado: **antes do próximo toque na tela de Automações ou do próximo claim de fidelidade de escrita advanced** (o que vier primeiro).
- Imprecisão menor do apêndice, sem efeito no mecanismo: fala em “23 defaults não-nulos”; são 23 campos, 21 com default não-nulo (2 são `null`).

## 4. Anti-clobber e reexecução: CONFIRMADO

- Somente os 5 arquivos declarados no delta (DTO, `AppliancesViewModel`, `SettingsViewModel`, 2 testes); health (Fix 2) e P3b **intocados** — conferidos por leitura dos trechos no destino (iguais aos aprovados no F7K).
- Marcadores verdes na reexecução fresca: M3T-B1 (`AutomationsViewModelTest` 9/9 — vizinho do `AdvancedDto`, sem confusão com o irmão: o `forceNewKey` é a mecânica de chave do `launchSave`, o irmão é o conteúdo do payload `advanced`), M4T-1 + confinamento IO (`StatisticsViewModelTest` 20/20), D1 (`SessionRepositoryTest` 12/12).
- **Reexecução própria:** JVM **107/107** fresco (Settings 16, Appliances 6), `assembleDevDebug` BUILD SUCCESSFUL, `lintDevDebug` 0 errors/33 warnings. Sonda removida antes da contagem — status conferido limpo; branch `feat/android-native` reconfirmada.

## Síntese

| Item | Resultado |
| :--- | :--- |
| B-1 no fio (`action` sem default + literal único + sonda) | **Resolvido** — corpo real com `"toggleSimulation"` provado por sonda repetida e CT de fio fiel |
| B-2 (CAS pós-leitura, sem vazamento) | **Resolvido** — todo return pré-CAS; CT com gate prova 0 chamadas em `Loading` e recuperação |
| Irmão `AdvancedDto` (21 defaults não-nulos, perda silenciosa no M3) | **Confirmado real; P2 com dono PixelCraft (fatia Automations), não bloqueia o lote M5** |
| Reexecução / anti-clobber | 107/107 fresco, assemble OK, lint 0 errors; health/P3b intocados; M3T-B1/M4T-1/IO/D1 verdes |

**[APROVADO COM AJUSTES]** — liberar o re-smoke S6+S7 do E2EGuardian (prova de fio definitiva em runtime) e os commits do lote M5 como estão; registrar o irmão `AdvancedDto` como fatia P2 nomeada do PixelCraft (Automations), com `@EncodeDefault(ALWAYS)` seletivo ou DTO de escrita sem defaults + CT de fio, antes do próximo toque em Automações.
