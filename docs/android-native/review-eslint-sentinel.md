# Review Sentinel — Diff ESLint/CI (PipelineForge, G4 + job Playwright)

Revisão somente-leitura contra `impl-eslint-playwright-ci-log.md` e o diff
real da fatia (`eslint.config.mjs`, `package.json`/lock,
`.github/workflows/ci.yml`, correções de tipo em produção).
A árvore contém outras frentes não commitadas (backend M2 já revisado,
frontend Android M2 em curso); a atribuição abaixo é por arquivo da
fatia, com diff semântico (`-w`) nos arquivos de produção.

## VEREDITO: APROVADO COM AJUSTES

**Zero bloqueios.** A config flat é fiel ao `eslint-config-next` 15.5
pretendido (FlatCompat é a ponte oficial dessa versão; as regras
`@typescript-eslint/*`, `react-hooks/*` e `@next/next/*` estão
efetivamente ativas, como o próprio output do lint prova), nenhum
rebaixamento silencioso em produção, o probe foi removido de verdade e o
job Playwright roda isolado com Postgres efêmero e segredos dummy.
Os 6 ajustes restantes são higiene/documentação (N1–N6), incluindo o
burn-down dos 180 warnings, já com dono e meta no log.

Verificação do revisor: `npm run lint` → **0 errors, 180 warnings,
exit 0** (bate com o log); `npx eslint public/sw.js --no-ignore` →
0 errors/2 warnings; `npx tsc --noEmit` exit 0;
`useLiveTelemetry.test.ts` 9/9. Probe: `src/gate-probe.tsx` **não existe**
na árvore (conferido por `Test-Path` e pelo `git status`).

## Config flat e governança das regras

- `eslint.config.mjs` (48 linhas, único arquivo novo além dos listados):
  `FlatCompat.extends("next/core-web-vitals", "next/typescript")` sobre
  `eslint@^9.39.5` + `eslint-config-next@15.5.29` (par do `next@15.5.29`
  já pinado; peer `^9` satisfeito). Incluir `next/typescript` é **mais
  estrito** que o `next lint` antigo, não mais fraco — é ele que traz
  `no-explicit-any`/`no-unused-vars`/`no-require-imports` como errors/
  warns em produção.
- **Únicos enfraquecimentos, todos escopados e justificados no código**:
  `@typescript-eslint/no-explicit-any → warn` e `no-require-imports →
  off` apenas em `**/*.test.{ts,tsx}` e `e2e/**`; `no-require-imports →
  off` apenas em `scripts/**` (daemon CJS legítimo). Nenhum outro `rules:`
  no arquivo — produção herda integralmente o preset, incluindo
  `react-hooks/rules-of-hooks` como error (foi o que o probe mediu).
  As justificativas do log (§2–§3) batem com o código ponto a ponto.
- `globalIgnores`: artefatos de build/testes, `android/**` (Kotlin — fora
  do alcance do ESLint por desenho), `next-env.d.ts` (gerado) e os dois
  rascunhos gitignored. **Exceção: `public/sw.js` é hand-written**
  (Service Worker v2 versionado, com diretivas críticas de segurança no
  cabeçalho) — ignorá-lo cria ponto cego; hoje ele só tem 2 warnings de
  `no-unused-vars` (medido com `--no-ignore`), então o blind spot é de
  governança, não de defeito atual. → N1.

## Correções de tipo em produção — comportamento inalterado

Diff semântico total das 7 fontes tocadas: **17 inserções/17 deleções**,
todas mecânicas:

- `--fix` `prefer-const`: `battery/health.ts` (5× `let`→`const`, sem
  reassign posterior) — verificado linha a linha.
- `useLiveTelemetry.ts`: `eventSourceClass: any` → `typeof EventSource |
  null` (contrato e campo privado); os dois pontos de injeção nos testes
  receberam o cast duplo explícito `as unknown as typeof EventSource`.
  Nenhum cast esconde `null/undefined` novo: o default continua resolvendo
  para o `EventSource` global ou `null` via `??`, e o uso é guardado.
- `kiosk.tsx`: `useRef<WakeLockSentinel | null>` + `navigator.wakeLock`
  tipado do `lib.dom` (o retorno real é `WakeLockSentinel` no TS 5.8) —
  `addEventListener("release")` e `release()` seguem sobre a mesma API.
- `settings.tsx`: os 3 `let x: any = null` de respostas JSON viraram
  tipos estruturais mínimos com campos opcionais (`publicKey/message`,
  `success/message`) — todos os acessos existentes estão dentro dos
  campos declarados e dos mesmos guards de content-type; `tsc` limpo
  confirma que nenhum acesso ficou sobre tipo que esconderia um
  `null`/`undefined` que o `any` mascarava (se houvesse, o strict
  acusaria nos pontos tocados).
- Ressalva de forma (não de comportamento): o `--fix` **removeu** as
  diretivas `// eslint-disable-next-line no-var` de `prismaClient.ts` e
  `WebPushService.ts` (diretivas não usadas viram alvo do fix no ESLint
  9), deixando linhas em branco no lugar. Runtime idêntico (são
  comentários), mas a intenção original se perde se `no-var` for ligado
  no futuro. → N2.
- O churn de EOL (diff bruto de milhares de linhas em `kiosk.tsx`,
  `settings.tsx`, `useLiveTelemetry.ts` com diff `-w` trivial) é
  normalização de finais de linha do editor — correto em si, mas o
  GitOps deve commitá-lo consciente para não poluir a revisão. → N3.

## Job Playwright no CI — isolado, sem segredo real, nunca produção

- `ci.yml` (diff conferido inteiro): o job `test` ganhou `Lint (G4)`
  entre type-check e unitários (e um step `Build (G1)` não listado na
  tabela do log — melhoria inócua, ver N6). O job `e2e` sobe
  `postgres:16-alpine` como **service efêmero** com healthcheck
  `pg_isready` (somado às retries existentes), env 100% dummy e literal
  (`user/pass`, `ENCRYPTION_KEY` sintética de 64 hex, `AUTH_SECRET`/
  `CRON_SECRET_TOKEN` com prefixo `ci-…` — nenhum é segredo real nem vem
  do secrets store).
- O gate compara a `DATABASE_URL` com o Postgres do job e **aborta antes
  do `prisma db push`** se não for o efêmero; o push, o build e o
  `next start` do webServer atuam só sobre esse banco descartável, com
  `DISABLE_LOCAL_CRON=true` **e** `E2E_DISABLE_LOCAL_CRON=true` (a config
  lê a segunda — correto nos dois). Roda só `security-hardening.spec.ts`,
  com cache do Chromium por hash do lock e artefatos 14d `if: always()`.
- Observação de robustez (não bloqueia, o env do job é hardcoded pelo
  próprio workflow): o gate é *substring* (`case … *127.0.0.1:5432/
  wattflow_test*`) — um host forjado contendo a substring passaria. Com o
  env fixo é defesa contra override acidental, não contra atacante; ainda
  assim, igualdade exata da URL é a forma que o comentário promete. → N5.

## Ajustes não-bloqueantes

### N1 — `public/sw.js` hand-written fora do lint

- `eslint.config.mjs:23` ignora um Service Worker versionado e
  security-sensitive sem justificativa (o arquivo tem hoje só 2 warnings
  de `no-unused-vars`, medidos com `--no-ignore`).
- Correção: remover `public/sw.js` dos ignores (aceitar os 2 warnings no
  burn-down) ou justificar no comentário por que ele fica de fora.

### N2 — `--fix` apagou as intenções `no-var` com linhas em branco

- `prismaClient.ts:4` e `WebPushService.ts:34,36`: os
  `eslint-disable-next-line no-var` viraram linhas só com espaços.
- Correção: restaurar os comentários (ou desligar
  `reportUnusedDisableDirectives` na config e recuperar as diretivas) —
  o `var` global é deliberado nesses dois arquivos.

### N3 — Churn de EOL nos três arquivos grandes

- O diff bruto de `kiosk.tsx`/`settings.tsx`/`useLiveTelemetry.ts` é
  majoritariamente troca de CRLF↔LF (semântica: 4–6 linhas cada).
- Correção: GitOps commita consciente do volume ou adiciona
  `.gitattributes` (`*.ts/*.tsx eol=lf`) para o churn não voltar a cada
  toque de editor.

### N4 — Burn-down dos 180 warnings (já desenhado no log, registrar como meta)

- Medição do revisor bate: 0 errors / 180 warnings (113× `any` em
  testes, 65× `no-unused-vars`, 1× `exhaustive-deps`, 1× `no-img-element`).
  O plano do log (arquivo a arquivo ao tocar cada tela; `--max-warnings
  0` quando < 50) está correto e com dono — este ajuste só o transforma
  em item rastreável. Antes da meta, o único warning com potencial de
  defeito real é o `react-hooks/exhaustive-deps` (1): inspecioná-lo no
  próximo toque no arquivo em vez de esperar o lote.

### N5 — Gate do Postgres por substring e flag de registro no job e2e

- `.github/workflows/ci.yml` (step do gate): padrão `case` por substring
  em vez de igualdade; `ALLOW_PUBLIC_REGISTRATION=true` no job (necessário
  ao smoke e seguro só porque o banco é efêmero — sem comentário dizendo
  isso no YAML).
- Correção: comparar a URL exata esperada e comentar a flag como
  válida somente naquele job efêmero.

### N6 — Step `Build (G1)` no CI não consta da tabela do log

- O log §1 lista só Lint + job e2e, mas o diff também adiciona
  `npm run build` ao job `test` (e renomeia o job). É melhoria de gate,
  não defeito — só registrar para a trilha documental fechar com o diff.

## Conclusão

**APROVADO COM AJUSTES** — gate de lint de verdade (preset fiel, sem
enfraquecimento em produção, comportamento das correções de tipo nulo),
probe removido, CI de Playwright isolado sem segredo real e sem tocar
produção, escopo da fatia confinado aos arquivos listados (diff
semântico). N1–N6 entram como follow-ups nomeados; o burn-down N4 é o
único com meta numérica (warnings < 50 ⇒ `--max-warnings 0`).
