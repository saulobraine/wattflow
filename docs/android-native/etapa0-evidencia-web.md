# Evidência Etapa-0 web — build, lint, coverage e smoke Playwright

**Data:** 2026-12-09 · **Branch:** `feat/android-native` · **Executor:** UnitTestEngine
**Missão:** `fase3j-unit-etapa0.md` (ressalva R6 da certificação M1: faltavam evidências
web de `next build`, lint, coverage re-medida e Playwright).
Método: um comando por vez, saídas reais, **sem corrigir código**. Nenhum commit.

## Segurança e ambiente (todas as execuções)

- Nota "Credenciais EcoFlow (PROD)" não lida; nenhum serviço de produção ou API
  real da EcoFlow chamado.
- `.env` real **não** foi lido, impresso nem copiado como fonte. Registro de
  carregamento pelas ferramentas, sem valores: o build exibiu
  `- Environments: .env` (Next.js) e o `prisma db push` exibiu
  `Environment variables loaded from .env` — nenhuma variável foi impressa.
- Comandos web (build/lint/coverage) com `DATABASE_URL='postgresql://u:p@127.0.0.1:1/db'`
  (fictícia de loopback) + `DISABLE_LOCAL_CRON='true'` no shell.
- Playwright (§4) usou **somente** banco descartável próprio em loopback
  (`127.0.0.1:55432`, container/volume efêmeros removidos no teardown), segredos
  aleatórios gerados na sessão (nunca impressos) e conta sintética auto-registrada
  pela própria spec. O gate pré-push imprimiu apenas
  `postgresql: 127.0.0.1 55432 /wattflow_etapa0_test`.
- Divulgação pré-existente ao rodar a suíte (não é falha da Etapa-0): testes da
  Etapa 3 tentam HTTPS real ao Telegram com token fictício `"mock-token"`
  (achado F-01 da auditoria anterior); passaram consumindo tempo, sem credencial
  real e sem tocar EcoFlow/banco.

## Tabela comando × exit × resultado × observações

| # | Comando | Exit | Resultado (números reais) | Observações |
|---|---|---|---|---|
| 1 | `npm run build` (`next build`) | **0** | Next.js 15.5.29; `Compiled successfully in 11.3s`; páginas estáticas 10/10; tempo de parede medido **110.7s** | Sem warnings/erros no output além do aviso `Experiments: viewTransition`. A tabela de rotas lista inclusive arquivos de teste de `src/pages/api/__tests__/*` como rotas `ƒ` (quirk pré-existente, não falhou). Artefato `.next/` gerado (ignorado) |
| 2 | `npm run lint` (`next lint`) | **1** | **Quebrado/depreciado no Next 15**: banner de depreciação + prompt interativo de setup do ESLint, abortado em shell não-TTY após **3.2s**; **0 achados** (nada foi lintado) | Texto exato na §2. Não há config de ESLint na raiz nem `eslint` nas `devDependencies` (`package.json:31-46`). CI não roda lint (`.github/workflows/ci.yml:44,47` só tem tsc+coverage) |
| 3 | `npm run test:coverage` | **0** | **66 arquivos passed, 640 passed, 0 failed**; duração Vitest **14.79s** (parede 22.9s). Totais: statements **56.82%**, branches **45.85%**, functions **50.75%**, lines **57.30%** (5594/9762) | Thresholds **aprovados** (55/44/48/56 em `vitest.config.mts:42-45`); exit 0 do comando já reflete o ratchet. **640 confere** o esperado pós-D1 (638 + 2 de `impl-d1-logout-fix.md:69`) |
| 4a | Setup isolado p/ Playwright: Postgres descartável + gate + `npm run prisma:push` | **0** (`PUSH_EXIT=0`) | Container `postgres:16-alpine` em `127.0.0.1:55432`; gate `postgresql: 127.0.0.1 55432 /wattflow_etapa0_test`; push sincronizou em 475ms (`Database is now in sync`), generate em 349ms | `prisma db push` **somente** no banco descartável confirmado pelo gate (padrão `prep-smoke-m1.md:35-94`); nenhum push/migrate contra banco real. Prisma imprimiu `Environment variables loaded from .env` (sem valores) |
| 4b | `npx playwright test e2e/security-hardening.spec.ts` (smoke prioritário) | **0** (`PLAYWRIGHT_EXIT=0`) | **4 passed (15.8s)**, 4 workers, chromium | Smoke escolhido por ser o menor specimen isolável: login (`:4`, 3.5s), redirect p/ login (`:14`, 3.6s), fail-closed mqtt-stream/sync (`:23`, 100ms), SSRF settings c/ conta sintética auto-registrada (`:43`, 316ms). Warning do webServer: `next start` × `output: standalone` (servidor funcionou e os testes passaram); teardown removeu container+volume e liberou 3005/55432 |

Comando do CI para a suíte E2E completa (item 4, parte não executada): reproduzir o
isolamento da §4 (Postgres descartável em loopback + gate + `prisma:push` só nele +
segredos efêmeros da sessão) e então rodar `npm run test:e2e`
(`package.json:14`, `playwright test` com `testDir: ./e2e`,
`playwright.config.ts:8`), ou um único spec com
`npx playwright test e2e/<spec>.spec.ts`. Hoje `ci.yml` **não** tem job de
build/lint/E2E (`.github/workflows/ci.yml:44,47`).

## 1. Build — detalhe

- Exit **0**; compilação em 11.3s reportados pelo Next; estáticas 10/10 geradas;
  maior rota `/statistics` 24 kB / 163 kB First Load; shared 139 kB.
- Nenhum warning de build além de `Experiments (use with caution): viewTransition`.
  A fase `Linting and checking validity of types` passou sem diagnósticos.
- Observação: a saída lista os testes de `src/pages/api/__tests__/*` e
  `src/pages/api/auth/__tests__/*` como rotas de API compiladas (`ƒ ... 0 B`).
  Não quebrou o build; fica registrado como ruído estrutural pré-existente.
- O build absorveu o `.env` como fonte de ambiente listada pelo Next
  (`- Environments: .env`); o `DATABASE_URL` do shell era o fictício de loopback
  e nenhuma conexão de banco foi necessária para compilar/gerar as páginas.

## 2. Lint — detalhe (quebrado por depreciação, exatamente como saiu)

Exit do `npm run lint`: **1**, em 3.2s, sem produzir nenhum achado (nada chegou a
ser lintado). Saída integral:

```text
> wattflow@1.0.0 lint
> next lint

`next lint` is deprecated and will be removed in Next.js 16.
For new projects, use create-next-app to choose your preferred linter.
For existing projects, migrate to the ESLint CLI:
npx @next/codemod@canary next-lint-to-eslint-cli .

? How would you like to configure ESLint? https://nextjs.org/docs/app/api-reference/config/eslint
  Strict (recommended)
  Base
  Cancel ⚠ If you set up ESLint yourself, we recommend adding the Next.js ESLint plugin...
```

Em shell não-interativo o prompt de setup não tem como responder e o processo
aborta com exit 1. Causa raiz estrutural: não existe configuração de ESLint no
repo (nenhum `.eslintrc*`/`eslint.config.*` na raiz) e `eslint` não está nas
`devDependencies` (`package.json:31-46`); o script é apenas
`"lint": "next lint"` (`package.json:10`). Correção (fora do escopo desta
evidência, registrada para o dono da fatia): migrar para a ESLint CLI conforme o
próprio aviso do Next (`npx @next/codemod@canary next-lint-to-eslint-cli .`),
adicionar config+dependência e trocar o script/`ci.yml`.

## 3. Coverage — detalhe (pós-D1)

- `npm run test:coverage` exit **0** com ratchet verde: thresholds atuais
  statements 55 / branches 44 / functions 48 / lines 56
  (`vitest.config.mts:42-45`) contra medição **56.82 / 45.85 / 50.75 / 57.30**
  (lines 5594 de 9762). Margens: +1.82pp / +1.85pp / +2.75pp / +1.30pp.
- Contagens: **66 arquivos, 640 passed, 0 failed** (duração Vitest 14.79s;
  import 46%, tests 41%, transform 7%, worker 6%).
- Ajuste ao estado pós-D1: **640 confere** o esperado — 638 verificados na
  rodada R1 + 2 novos do D1 em `mobileRefreshFlow` (16 casos no arquivo;
  `impl-d1-logout-fix.md:67-69`). Nenhum teste pulado/falho.
- Artefatos em `coverage/` regenerados (ignorado pelo git, `.gitignore:43`).

## 4. Playwright — avaliação de isolamento e smoke executado

**Avaliação: viável e proporcional — executado somente o smoke prioritário.**

Pré-condições conferidas antes de subir qualquer coisa: portas 3005/55432 livres,
Docker 29.10.1 (server) respondendo, imagem `postgres:16-alpine` em cache,
Chromium do Playwright instalado (`%LOCALAPPDATA%\ms-playwright`), nenhum
container/volume `etapa0` pré-existente. Padrão aplicado (adaptado de
`prep-smoke-m1.md:35-94` ao web, sem APK/emulador/proxy de fixtures):

1. `docker run` Postgres efêmero em `127.0.0.1:55432` (volume próprio
   `wattflow_etapa0_pgdata`, credencial aleatória da sessão, nunca impressa);
2. segredos de sessão aleatórios (64 hex) gerados em memória;
   `DATABASE_URL`/`DIRECT_URL` só para esse banco, `ALLOW_PUBLIC_REGISTRATION=true`,
   `DISABLE_LOCAL_CRON=true` e `E2E_DISABLE_LOCAL_CRON=true` (o config lê a
   segunda, `playwright.config.ts:44-45`);
3. **gate** imprimindo só protocolo/host/porta/banco —
   `postgresql: 127.0.0.1 55432 /wattflow_etapa0_test` → `GATE_OK`, e só então
   `npm run prisma:push` (exit 0, sync em 475ms) **exclusivamente** nesse banco;
4. `npx playwright test e2e/security-hardening.spec.ts` — o `webServer` do config
   sobe `next start -p 3005 -H 127.0.0.1` (`playwright.config.ts:26-29`) reusando
   o build do item 1, com a porta conferida livre antes (sem reuso de servidor
   alheio);
5. teardown na mesma sessão: container e volume removidos, portas 3005/55432
   livres ao final (conferido); scripts seguintes só de leitura confirmaram
   zero resíduo Docker.

Resultado do smoke: **4 passed (15.8s)**, exit 0 — login renderizado (3.5s),
redirect de rota protegida (3.6s), fail-closed de `/api/mqtt-stream` e
`/api/sync` (100ms), SSRF de `/api/settings` com conta sintética registrada
pela spec (316ms). Única observação: warning do `webServer`
(`"next start" does not work with "output: standalone" configuration. Use
"node .next/standalone/server.js" instead.`) — o servidor subiu, respondeu e
os 4 testes passaram; registrado como ruído a corrigir no config (dono CI/web).

Não executado de propósito: os outros 11 specs de `e2e/` (a missão pede só o
smoke prioritário). Para a suíte completa no CI, usar o isolamento acima +
`npm run test:e2e`. Bloqueio atual para E2E em CI: nenhum job E2E existe em
`ci.yml` (só `tsc` + `vitest --coverage`, `:44,47`) — criar o job é trabalho de
GitOps/PipelineForge, não desta evidência.

## 5. Artefatos gerados (não commitar — apenas relatados)

Todos ignorados pelo git (conferido com `git check-ignore`):

- `.next/` — build de produção (`.gitignore:8`);
- `coverage/` — relatório v8 desta rodada (`.gitignore:43`);
- `playwright-report/` e `test-results/` — saída do smoke (`:39`, `:40`).

Nenhum arquivo rastreado foi alterado por build/lint/coverage/smoke
(`git status` filtrado por esses artefatos: vazio). Container/volume
`etapa0` e variáveis efêmeras da sessão foram removidos/liberados no teardown.

## 6. Veredito Etapa-0 web

| Item R6 | Evidência agora |
|---|---|
| `next build` | **Verde** — exit 0, sem warnings além de `viewTransition` |
| Lint web | **Quebrado por depreciação** — `next lint` exit 1 com prompt de setup; 0 achados porque nada rodou. Requer migração p/ ESLint CLI (dono: fatia web/CI) |
| Coverage re-medida/ratchet | **Verde** — 640 passed, thresholds 56.82/45.85/50.75/57.30 acima do ratchet |
| Playwright web | **Smoke prioritário verde e isolado** — 4/4 em `security-hardening.spec.ts` contra Postgres descartável; suíte completa fica como comando de CI documentado acima |

