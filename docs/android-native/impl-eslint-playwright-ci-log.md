# Log de implementação — Gate ESLint (G4) de verdade + job Playwright (G6-web)

- **Papel:** PipelineForge · **Branch:** `feat/android-native` · **Natureza:** config/CI + correções triviais de tipo apontadas pelo lint. **Sem commit/push.** `package.json`/`package-lock.json` alterados pelo `npm install` (esperado, listado na §1).
- **Fontes:** `etapa0-evidencia-web.md` (lint exit 1 por setup interativo; smoke Playwright isolado 4/4), `impl-ci-android-log.md` (workflows da fase3j), `playwright.config.ts`, `prep-smoke-m1.md`/`etapa0` §4 (isolamento do smoke).
- **Segurança:** nenhum `.env` real usado (lint/tsc não carregam env; nenhum build de produção rodado nesta missão); nenhum serviço de produção chamado.

## 1. Arquivos criados/alterados nesta missão

| Arquivo | Ação |
| --- | --- |
| `eslint.config.mjs` | **criado** — flat config via FlatCompat (§2) |
| `package.json` | `lint`: `next lint` → `eslint .`; + devDeps `eslint@^9.39.5`, `eslint-config-next@^15.5.29`, `@eslint/eslintrc` (ver §2) |
| `package-lock.json` | alterado pelo `npm install --save-dev` (árvore do ESLint 9 + config-next + types transitivos). O install reportou `7 vulnerabilities (2 moderate, 5 high)` pré-existentes no relatório do npm — nenhum `audit fix` executado (fora de escopo) |
| `.github/workflows/ci.yml` | + step `Lint (G4)` no job `test`; + job `e2e` Playwright (§5) |
| `src/infrastructure/database/prismaClient.ts`, `src/infrastructure/notifications/WebPushService.ts`, `src/pages/api/battery/health.ts` | somente `--fix` (`prefer-const`, §3) |
| `src/hooks/useLiveTelemetry.ts`, `src/hooks/__tests__/useLiveTelemetry.test.ts`, `src/pages/kiosk.tsx`, `src/pages/settings.tsx` | correções manuais triviais de tipo (§3) — nenhum comportamento alterado |

(Arquivos `android/**/*.kt` aparecem modificados no `git status` por outras frentes trabalhando em paralelo nesta sessão; esta missão não os tocou — o lint ignora `android/**`.)

## 2. Instalação e convenção flat (com os dois erros reais do caminho)

```text
$ npm view eslint-config-next@15 version   → última 15.5.29 (mesma do next@15.5.29 instalado)
$ npm view eslint-config-next@15.5.29 peerDependencies → { eslint: '^7.23.0 || ^8.0.0 || ^9.0.0', typescript: '>=3.3.1' }
$ npm install --save-dev eslint@^9 eslint-config-next@15.5.29
→ eslint v9.39.5 · eslint-config-next 15.5.29 (exit 0)
```

Duas falhas reais antes do primeiro lint útil, ambas registradas porque definem a forma final da config:

1. `ERR_MODULE_NOT_FOUND: Cannot find module 'eslint-config-next/core-web-vitals'` (exit 2) — em ESM o import exige a extensão `.js`.
2. `TypeError: nextVitals is not iterable` (exit 2) — no 15.5, `core-web-vitals.js`/`typescript.js` exportam objetos legados `{extends: [...]}`, não arrays flat. A ponte oficial dessa versão é o `FlatCompat` (`@eslint/eslintrc`, presente como transitivo e agora devDep direta via `npm install --save-dev @eslint/eslintrc` → 3.3.7 no registro).

Config final (`eslint.config.mjs`, convenção atual do Next 15 para flat config):

```js
import { FlatCompat } from "@eslint/eslintrc";
import { defineConfig, globalIgnores } from "eslint/config";
const compat = new FlatCompat({ baseDirectory: __dirname });
export default defineConfig([
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  globalIgnores([".next/**", "out/**", "build/**", "coverage/**",
    "test-results/**", "playwright-report/**", "android/**", "public/sw.js",
    "next-env.d.ts",          // gerado pelo Next ("do not edit"): o triple-slash é dele
    "qa03r-tmp.cjs", "qa03shot-tmp.cjs"]),  // rascunhos já ignorados pelo git
  { files: ["**/*.test.{ts,tsx}", "e2e/**"],   // justificativa na §3
    rules: { "@typescript-eslint/no-explicit-any": "warn",
             "@typescript-eslint/no-require-imports": "off" } },
  { files: ["scripts/**"],     // daemon CommonJS: require() é legítimo
    rules: { "@typescript-eslint/no-require-imports": "off" } },
]);
```

## 3. Lint real — contagens antes, depois do `--fix` e final

Primeira medição válida (FlatCompat, antes de qualquer severidade ajustada):

```text
TOTAL errors=135 warnings=70 arquivos_com_achados=54 arquivos_lintados=263
ERROS:    @typescript-eslint/no-explicit-any 120 · no-require-imports 9 · prefer-const 5 · triple-slash-reference 1
WARNINGS: @typescript-eslint/no-unused-vars 65 · (parse) 3 · react-hooks/exhaustive-deps 1 · @next/next/no-img-element 1
```

`eslint . --fix` primeiro (automático): `prefer-const` zerado (5× `let`→`const` em `prismaClient.ts`, `WebPushService.ts`×2 e `battery/health.ts`×2 — só essas 3 fontes tocadas pelo fix). Restaram **130 erros / 67 warnings**:

- **`no-explicit-any` (120):** 113 em testes/e2e (23 arquivos — casts `as any` em fakes de Prisma/clientes da suíte de 640 testes) e **7 em produção** (`useLiveTelemetry.ts`×2, `kiosk.tsx`×2, `settings.tsx`×3).
- **`no-require-imports` (9):** `scripts/local-sync-daemon.js`×5 (daemon CJS legítimo), teste `pwaAndSecurityHeaders.test.ts`×2, rascunhos gitignored `qa03*-tmp.cjs`×2.
- **`triple-slash-reference` (1):** `next-env.d.ts` gerado.

Tratamento aplicado (sem refactor em massa, sem enfraquecer produção):

1. **Produção zerada por correção trivial de tipo** (7 `any` → tipos reais, zero mudança de runtime):
   - `useLiveTelemetry.ts`: `eventSourceClass` de `any` para `typeof EventSource | null` (a tentativa estrutural via interface `EventSourceLike` quebrou o `tsc` nos dois sentidos — assinatura do `onopen` real e fakes de teste — e foi substituída pelo tipo honesto; os fakes de teste receberam cast explícito `as unknown as typeof EventSource` nos 2 pontos de injeção).
   - `kiosk.tsx`: `useRef<any>` → `useRef<WakeLockSentinel | null>` e `(navigator as any).wakeLock` → `navigator.wakeLock` (o tipo do `lib.dom` atual para o retorno é `WakeLockSentinel`; `WakeLock` não compila aqui).
   - `settings.tsx`: 3× `let x: any` de respostas JSON → `{ publicKey?: string; message?: string } | null` / `{ success?: boolean; message?: string } | null`.
2. **Testes/e2e:** `no-explicit-any` → `warn`, `no-require-imports` → `off`, **somente** nesses paths (justificativa na config). Produção segue `error`.
3. **`scripts/**`:** `no-require-imports` → `off` (CJS legítimo).
4. **Ignores:** `next-env.d.ts` (gerado) e os 2 rascunhos gitignored saem do escopo; o triple-slash continua `error` em código-fonte real.

Resultado final medido (`npm run lint`, JSON conferido por script de resumo):

```text
TOTAL errors=0 warnings=180 arquivos_com_achados=47 arquivos_lintados=260
WARNINGS: @typescript-eslint/no-explicit-any 113 (testes, rebaixado escopado)
          @typescript-eslint/no-unused-vars 65 · react-hooks/exhaustive-deps 1 · @next/next/no-img-element 1
✖ 180 problems (0 errors, 180 warnings)   ·   npm run lint exit=0
```

Warnings restantes são débito visível, não gate: `no-unused-vars` concentra-se em `statistics.tsx` (10), `devices.tsx` (8), `index.tsx` (6), `PaybackAmortizationChart.tsx` (5) e no resto da suíte. **Burn-down proposto** (dono: frentes web/PixelCraft nos arquivos que tocar): remover variáveis/imports mortos arquivo a arquivo ao editar cada tela (nunca em lote cego); tipar os fakes de teste mais quentes (`daylightOnlyAutomation` 17, `IntelligenceSuiteEtapa1` 16) para reduzir os 113 `any` de teste; corrigir `exhaustive-deps`/`no-img-element` isolados no próximo toque. Meta de endurecimento: quando warnings < 50, adicionar `--max-warnings 0` ao script e transformar o débito em erro. Até lá o gate falha só em `error` — provado abaixo.

### Prova de que o gate falha com erro plantado

Arquivo temporário `src/gate-probe.tsx` (hook condicional), lint isolado, depois removido:

```text
src/gate-probe.tsx
  5:21  error  React Hook "useState" is called conditionally... react-hooks/rules-of-hooks
✖ 1 problem (1 error, 0 warnings)   ·   probe lint exit=1   ·   probe removido: True
```

### Sanidade dos arquivos tocados

```text
npx tsc --noEmit                                   → exit 0
npx vitest run src/hooks/__tests__/useLiveTelemetry.test.ts → 9 passed, exit 0
```

## 4. Job Playwright no `ci.yml` (G6-web, `security-hardening`)

Novo job `e2e` espelhando o isolamento do prep-smoke/etapa0 (`etapa0-evidencia-web.md:108`): Postgres **efêmero como service** (`postgres:16-alpine`, healthcheck `pg_isready`), env dummy próprio do job (`DATABASE_URL`/`DIRECT_URL` só para o service, `DISABLE_LOCAL_CRON=true` **e** `E2E_DISABLE_LOCAL_CRON=true` — a config lê a segunda, `playwright.config.ts:44`), **gate** que imprime só `postgresql: 127.0.0.1 5432 /wattflow_test` e aborta se a URL não for o banco efêmero, `npx prisma db push` exclusivamente nele, `npm run build`, Chromium com cache por hash do `package-lock.json`, e só a spec do smoke isolado:

```yaml
      - name: Playwright (security-hardening)
        run: npx playwright test e2e/security-hardening.spec.ts
```

O `webServer` do `playwright.config.ts:23` sobe `next start` reusando esse build (em CI `reuseExistingServer` é false). Artefatos `test-results/**` + `playwright-report/**` com retenção de 14 dias (`if: always()`). O job `test` ganhou o step `Lint (G4)` entre type-check e unitários. Validação:

```text
ci.yml: OK jobs=['test', 'e2e'] · android-ci.yml: OK jobs=['verify', 'release'] · deploy.yml: OK jobs=['deploy']
```

## 5. Limites declarados

- **Playwright em CI não foi executado aqui** (missão): a evidência válida do cenário é o smoke local isolado da Etapa-0 (4/4 em `security-hardening.spec.ts` contra Postgres descartável, `etapa0-evidencia-web.md:36`); a primeira execução real do job é o PR do GitOps. Warning conhecido do `webServer` (`next start` × `output: standalone`, servidor funcionou no smoke) segue registrado para correção no config.
- Os 180 warnings não falham o gate por desenho atual (sem `--max-warnings`); o burn-down da §3 é o caminho para endurecer.
- Nenhum commit/push foi feito; os arquivos desta missão estão na árvore para o GitOps compor o PR.
