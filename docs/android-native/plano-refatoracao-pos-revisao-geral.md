# Plano de Refatoração — Pós-Revisão Geral (QA Staff)

**Data:** 2026-12-11
**Base:** revisão geral de todo o código (gates 1–4) sobre `c606cbd` + delta cosmético local dos alertas CodeQL (não commitado)
**Regra do plano:** nenhum item P2 é promovido a bloqueador; refactor só entra com evidência, teste de regressão antes/depois e escopo cirúrgico por commit. Ordem = risco decrescente × benefício crescente.

---

## 0. Estado de referência

| Item | Severidade (revisão geral) | Estado |
|---|---|---|
| Comutação autônoma não executava sem navegador | P1 (bug de produção) | Corrigido em `b4e63b6` |
| Deploy em `push:main` sem gate de CI | P1 (gates 2 e 3) | Corrigido em `c606cbd` |
| 22 `any` em `orchestratorSwitchAudit.test.ts` | P1 (gate 1 do fix) | Corrigido em `bdacee0` |
| Alertas CodeQL #12/#15/#16/#17 | Falso-positivo (auditoria) | Cosmético local pronto, não commitado |
| Alertas CodeQL #13/#14 | Falso-positivo | Intocados; só dismiss futuro |
| Demais itens abaixo | P2 | Pendentes, não bloqueadores do merge |

---

## Fase 1 — Destravar o merge sem refatorar (pré-requisito operacional)

**Objetivo:** permitir o merge do PR #116 sem tocar em arquitetura.

1. Commitar o delta cosmético local (3 arquivos) em commit próprio:
   `fix(codeql): adotar padrões lineares e hostname explícito nos pontos sinalizados`
   - `sessionHelper.ts:52` — Bearer `[^\s]+`
   - `e2e/fixtures/android-proxy.mjs` — `new URL(safePath, upstream)`
   - `channelToggles.test.ts` — hostname via `new URL`
2. Push → novo scan CodeQL: esperar fechamento de #12/#15/#16/#17 por ausência.
   - Risco declarado: fallback `includes` em não-URL no teste pode manter #16/#17. Se sinalizar de novo, remover o fallback (segunda fatia mínima) em vez de dismiss.
3. Dismiss fundamentado de #13/#14 (`false_positive`, justificativas da auditoria Sentinel).
4. Gates 2 e 4 revalidam o novo SHA; merge.
5. Pós-merge monitorado: CI em `main` → deploy via `workflow_run` com `DEPLOY_SHA=head_sha`; dedupe D-1 antes do primeiro deploy real em DB populado; confirmar `DISABLE_LOCAL_CRON` na VPS.

**Critério de aceite:** ruleset liberada, runs verdes no SHA final, deploy gated observado em `main`.

---

## Fase 2 — Higiene de tipagem e lint (baixo risco, alto sinal)

**Objetivo:** remover ruído que esconde regressões futuras de lint/tipagem, sem mudar comportamento.

| # | Item | Onde | Ação |
|---|---|---|---|
| 2.1 | ~100 `any` em testes | `daylightOnlyAutomation.test.ts`, `IntelligenceSuiteEtapa1.test.ts`, `nightfallAcTransition.test.ts` (top) e demais | Tipar stubs com `as unknown as TipoNomeado` (padrão já usado nos testes novos); 1 arquivo por commit |
| 2.2 | 31 `unused-vars` | 26 arquivos com warnings | Remover símbolos mortos ou prefixar intencionalmente; nunca suprimir regra |
| 2.3 | `DispatchAccess.outcome?: string` | `orchestratorSwitchAudit.test.ts:83-106` | Reusar `EcoFlowAcDispatchResult`/`AcSwitchOutcome` exportados (`:69-78`) |
| 2.4 | 2 warnings no fixture | `android-proxy.mjs:81` (`connection`, `transferEncoding` unused) | Remover destructure morto |

**Critério de aceite por item:** eslint do arquivo com 0 warnings novos; suite afetada verde; `tsc` exit 0. Sem gates completos por arquivo — revalidação do gate 1 basta, com amostragem do gate 3 a cada lote.

---

## Fase 3 — Observabilidade pontual (baixo risco)

| # | Item | Onde | Ação |
|---|---|---|---|
| 3.1 | Catch silencioso herdado | `ConfigurationRepository.ts:478-480` | `console.error` estruturado com `recordId` (padrão CONFIG_INVALID `:414-420`) + teste com `findFirst` rejeitando |
| 3.2 | Contratos E2E frouxos | `security-hardening.spec.ts:27,32`, `live-telemetry-sse:44` (`[401,500]`) | Apertar para `401` quando secret configurado |
| 3.3 | Skips silenciosos por cookie | 21× `test.skip()` sem `expect(201)` no `beforeAll` | Transformar falha de fixture em erro visível (1 assert por `beforeAll`) |

**Critério de aceite:** teste novo/ajustado cobrindo o ramo; comportamento de produção inalterado exceto log adicional sem segredo/PII.

---

## Fase 4 — Integridade de schema em runtime (risco operacional médio)

| # | Item | Onde | Ação |
|---|---|---|---|
| 4.1 | `prisma db push --skip-generate` em runtime | `docker-entrypoint.sh:24` | Trocar por `prisma migrate deploy` com migrations versionadas; `db push` só em dev |
| 4.2 | Pré-condição do deploy | VPS/DB populado | Dedupe D-1 (`userConfigurationId,name`) + contagem registrada antes da migration SEN-44 |

**Critério de aceite:** boot em banco efêmero sobe do zero só com migrations; drift schema×DB falha alto (set -e) em vez de `drop` silencioso. Exige janela de deploy coordenada — não fazer junto com feature.

---

## Fase 5 — Cobertura E2E proporcional (risco baixo, valor alto)

| # | Item | Onde | Ação |
|---|---|---|---|
| 5.1 | Só 4 de 69 testes Playwright no CI | `ci.yml` job Playwright + `e2e/` (12 specs) | Incluir progressivamente as demais specs no job do PR (retries já configurados) ou job `workflow_dispatch`/nightly dedicado |
| 5.2 | Specs não-gated | `sec-etapa2/3/4`, `analytical-reports`, `auto-storm-flow`, demais | Triar flaky × deterministic antes de ligar; corrigir fixture (ver 3.3) antes de gated |

**Critério de aceite:** job E2E verde determinístico (2 corridas), sem skip silencioso novo.

---

## Fase 6 — Arquitetura do orquestrador (risco alto; só com drivers de negócio)

**Não executar como faxina.** Só entra quando houver ganho mensurável (nova feature no orquestrador, bug de acoplamento comprovado ou custo de mudança alto).

| # | Item | Onde | Desenho mínimo quando disparar |
|---|---|---|---|
| 6.1 | `OrchestratorSyncUseCase` ~1710 linhas, multi-responsabilidade | `src/application/OrchestratorSyncUseCase.ts` | Extrair colaboradores por eixo de mudança já existente (ex.: dispatch AC, reconfirmação, auditoria de log), 1 extração por commit com testes de caracterização antes |
| 6.2 | Dependência de concretos de infra sem ports | imports `:1-2,13-23` | Introduzir port mínima só para o colaborador extraído (Rule of Three); sem reescrever o use case inteiro |
| 6.3 | Inversão domínio→infra | `SolarSmartChargingService.ts:2` | Mover `SolarExpectationLevel` para `src/domain` (tipo puro, sem ciclo) |

**Pré-condições obrigatórias:** testes de caracterização cobrindo os caminhos tocados, diff público dos métodos movidos, gates 1+3 por extração e gate 4 por lote. Comportamento observável (outcome/pendingRetry/logs) idêntico antes/depois.

---

## Fase 7 — Nomes de domínio (oportunístico, junto a tocar o arquivo)

| # | Item | Onde | Ação |
|---|---|---|---|
| 7.1 | `*Helper` genéricos | 7 arquivos (`sessionHelper`, `cronAuthHelper`, …) | Renomear só quando o arquivo for tocado por outro motivo; manter exports estáveis ou atualizar chamadores no mesmo commit |

Nunca abrir commit só para rename.

---

## Ordem de execução recomendada

1. **Fase 1** — destrava merge (operacional, zero refactor).
2. **Fase 2** — higiene com maior retorno por risco (tipagem/lint).
3. **Fases 3 e 5** — observabilidade e cobertura E2E (paralelizáveis, independentes).
4. **Fase 4** — schema/migrate com janela de deploy.
5. **Fases 6–7** — só sob demanda real, nunca como pré-condição de entrega.

## Regras permanentes (do prompt QA)

- P2 não bloqueia entrega e não é elevado artificialmente.
- Refactor fora de escopo sem ganho mensurável é revertido.
- Cada fatia: commit Conventional próprio, escopo separado (CI ≠ teste ≠ produto), hooks verdes sem `--no-verify`, revalidação do gate afetado + gates a jusante.
- Sem evidência executável, declarar não-executado — nunca aprovar por ausência de teste.
