# Verificação independente — Correções R1 da fatia A1 (F3C)

**Data:** 2026-12-09
**Verificador:** UnitTestEngine (independente; somente execução/leitura, sem correção)
**Branch:** `feat/android-native` (confirmada via `git branch --show-current`)
**Missão:** `fase3d-unit-r1.md` — focados do contrato (esperado 26), suíte completa
(esperado 638 se o log `impl-a1-fixes.md` estiver correto) e `tsc --noEmit`,
confirmando ou refutando cada contagem do log.

## 0. Segurança e ambiente

- A nota "Credenciais EcoFlow (PROD)" **não** foi lida; nenhum serviço de produção
  ou API real da EcoFlow foi chamado (clientes EcoFlow/MQTT mockados na suíte).
- O `.env` real **não** foi lido, impresso nem copiado como fonte. Registro: as
  ferramentas podem carregar o arquivo `.env` padrão para o ambiente do processo
  sem imprimir valores (comportamento já anotado no log A1,
  `impl-a1-backend-contrato.md:156`); o `DATABASE_URL` explícito do shell abaixo
  foi definido antes de cada comando e nenhum valor de `.env` foi acessado aqui.
- Ambiente idêntico ao do log A1 §4, em todos os comandos:
  `DATABASE_URL='postgresql://u:p@127.0.0.1:1/db'` (fictícia de loopback, porta 1)
  e `DISABLE_LOCAL_CRON='true'`. Nenhum `prisma push`/`migrate`/`generate` foi
  executado nesta verificação.
- Divulgação de comportamento pré-existente (não é falha da R1): os testes da
  Etapa 3 tentam HTTPS real ao Telegram com token fictício `"mock-token"` (sem
  mock do dispatcher; achado F-01 da auditoria anterior). Nesta rodada: arquivo
  `IntelligenceSuiteEtapa3.test.ts` de 10358ms (testes de 6089ms/2178ms/2024ms),
  todos verdes. Nenhuma credencial real envolvida; nenhuma chamada à EcoFlow/banco.

## 1. Comandos executados (exatos, a partir de `G:\projetos\wattflow`)

```powershell
cd G:\projetos\wattflow
$env:DATABASE_URL='postgresql://u:p@127.0.0.1:1/db'; $env:DISABLE_LOCAL_CRON='true'

# (1) Focados do contrato
npx vitest run src/infrastructure/auth/__tests__/mobileBearerContract.test.ts src/pages/api/auth/__tests__/mobileRefreshFlow.test.ts src/pages/api/auth/__tests__/sessionsApi.test.ts

# (2) Suite completa
npm test

# (3) Typecheck
npx tsc --noEmit
```

Execuções em shell escalado (o Vite escreve `node_modules/.vite-temp` e o `git`
recusa por *dubious ownership* no usuário do sandbox — mesmo motivo dos logs
anteriores). Script `test` = `vitest run` (`package.json:11`), Vitest 5.1.2.

## 2. Números reais

| Execução | Arquivos | Passed | Failed | Skipped | Duração Vitest | Exit |
|---|---|---|---|---|---|---|
| (1) Focados | 3 passed (3) | **26 passed (26)** | 0 | 0 | 2.51s | 0 |
| (2) Completa | **66 passed (66)** | **638 passed (638)** | **0** | 0 | **12.43s** | 0 |
| (3) `tsc --noEmit` | — | — | — | — | — | **0** (sem saída) |

Focados por arquivo (rodada focada; na completa os mesmos arquivos passaram):

| Arquivo | Casos | Tempo focado | Tempo na completa |
|---|---|---|---|
| `mobileBearerContract.test.ts` | 8 | 16ms | 17ms |
| `mobileRefreshFlow.test.ts` | 14 | 1514ms | 3221ms |
| `sessionsApi.test.ts` | 4 | 22ms | 21ms |
| **Total focado** | **26** | **2.51s** | — |

Suíte completa: `Test Files 66 passed (66)` · `Tests 638 passed (638)` ·
`Duration 12.43s (import 47%, tests 45%, transform 7%, worker 1%)`.
Nenhum `FAIL` na saída completa (conferida a saída persistida integral).

Os 4 casos novos da R1 em `mobileRefreshFlow.test.ts` (contagem de `it(` no
arquivo: 14, contra 10 na verificação pré-R1) passaram nas duas rodadas:

- R1-01 revogação pela lista mata família/refresh — `:501`
- R1-01 sessão ausente ou expirada barra refresh sem rotacionar — `:523`
- R1-02 falha ao gravar hash consumido propaga 500 sem emitir token — `:551`
  (o `stderr` com `push de hash consumido falhou (simulado)` em
  `mobileSessionHelper.ts:353` é o log esperado do caminho de erro simulado)
- N4 rotação dupla em voo com `updateMany` adiado tem um único vencedor — `:561`

## 3. Confirmar ou refutar cada contagem do log `impl-a1-fixes.md`

| Contagem/afirmação do log | Fonte no log | Verificação independente | Veredito |
|---|---|---|---|
| Focados: `mobileRefreshFlow` 14 + `mobileBearerContract` 8 + `sessionsApi` 4 = **26/26** | `impl-a1-fixes.md:93` | Rodada focada: 3 arquivos, 26 passed (8/14/4), 2.51s, exit 0. Contagem textual de `it(`: 8/14/4 | **CONFIRMADO** |
| Suíte completa: **66 arquivos, 638 passed** (634 da A1 + 4 novos), 0 falhas | `impl-a1-fixes.md:94` | `npm test`: 66 passed (66), 638 passed (638), 12.43s, exit 0; aritmética confere (634 verificados na rodada pré-R1 + 4 = 638) | **CONFIRMADO** |
| `npx tsc --noEmit` exit 0 | `impl-a1-fixes.md:95` | Exit 0, nenhuma saída | **CONFIRMADO** |
| `mobileRefreshFlow.test.ts` com `+4 testes` nesta fatia | `impl-a1-fixes.md:113` | Arquivo tem 14 casos; os 4 novos são os títulos R1-01 (`:501`), R1-01 ausente/expirada (`:523`), R1-02 (`:551`) e N4 (`:561`); contagem 10→14 confere com a verificação pré-R1 | **CONFIRMADO** |
| Branch `feat/android-native` | `impl-a1-fixes.md:3` | `git branch --show-current` → `feat/android-native` | **CONFIRMADO** |
| Migration gerada offline em `prisma/migrations/20261209030000_add_mobile_session_families/migration.sql` (não aplicada) | `impl-a1-fixes.md:61-66,114` | Arquivo existe na working tree (não rastreado); nada aplicado/executado por esta verificação | **CONFIRMADO (existência)** |
| Suíte anterior da A1: 634 passed (base do "+4") | `impl-a1-fixes.md:94` (via `impl-a1-backend-contrato.md:167`) | Verificação pré-R1 (`verificacao-testes-a1.md`) mediu 66 arquivos/634 passed | **CONSISTENTE** |

**Nenhuma contagem foi refutada.** Não há divergência de arquivos, passed,
failed ou exit entre o log R1 e as execuções independentes. As únicas diferenças
são de tempo de parede, que variam por rodada (completa: 12.43s aqui; o arquivo
Etapa 3 pré-existente com rede real segue dominando a variância).

## 4. Falhas

**Nenhuma.** Não há arquivo/caso falho, erro a transcrever ou ajuste necessário
— nem em código de produção nem nos testes novos. As correções R1-01/R1-02/N4
comportam-se conforme o log nos cenários cobertos pelos 4 testes novos, dentro
do limite já declarado no próprio log: o fake de teste não implementa rollback
real de transação (observável no contrato é `500` sem `mobileSession`,
`impl-a1-fixes.md:45-47`) — esta verificação confirma o comportamento observável
nos mocks, sem banco real.

## 5. Árvore conferida (somente leitura, antes/depois idêntico)

`git status --short -- src prisma` ao final repete o conjunto pré-execução:
modificações da A1+R1 (inclui `sessionRegistry.ts` da R1-01), novos arquivos
`mobileSessionHelper.ts`/`refresh.ts`/`logout-device.ts`, os dois testes do
contrato, a pasta da migration R1-03 e este relatório. Alterações em `android/`
pertencem à fatia A2 (fora do escopo R1, conforme o log, `:4-5`) e não foram
tocadas. Nenhum commit foi feito por esta verificação.

## 6. Veredito

Correções R1 verificadas independentemente e **verdes**:

- focados do contrato: **26/26** (`mobileBearerContract` 8 + `mobileRefreshFlow` 14 + `sessionsApi` 4);
- suíte completa: **66 arquivos, 638 passed, 0 failed**, 12.43s;
- `npx tsc --noEmit`: **exit 0**;
- contagens do log `impl-a1-fixes.md` (§ Testes, linhas 93–95): **todas confirmadas**,
  nenhuma refutada.

