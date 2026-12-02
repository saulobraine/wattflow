# Baseline de Cobertura — WattFlow

**Data da medição:** 2026-12-02
**Comando:** `npx vitest run --coverage` (provider `v8`)
**Escopo:** `src/**/*.{ts,tsx}` (testes, mocks, `*.d.ts`, `prisma/` e `.next/` excluídos)

## Números globais

| Métrica | Cobertura | Coberto / Total |
|---|---|---|
| Statements | **56.59%** | 5356 / 9463 |
| Branches | **45.95%** | 4170 / 9074 |
| Functions | **50.00%** | 596 / 1192 |
| Lines | **57.07%** | 5283 / 9256 |

## Cobertura por diretório

| Diretório | Linhas cob. | Linhas tot. | % Linhas | Stmts % | Func % | Branch % |
|---|---|---|---|---|---|---|
| src/application | 377 | 440 | 85.68% | 85.68% | 80.56% | 78.92% |
| src/domain | 1292 | 1429 | 90.41% | 90.24% | 85.65% | 80.44% |
| src/infrastructure | 1807 | 2289 | 78.94% | 78.88% | 82.06% | 71.03% |
| src/pages/api | 1548 | 2369 | 65.34% | 65.17% | 72.46% | 60.80% |
| src/hooks | 178 | 282 | 63.12% | 59.60% | 59.38% | 63.68% |
| src/components | 14 | 504 | 2.78% | 2.67% | 3.81% | 4.56% |
| src/pages (fora de api) | 0 | 1751 | 0.00% | 0.00% | 0.00% | 0.00% |
| Outros (lib/utils/context) | 67 | 192 | 34.90% | 36.87% | 38.24% | 53.02% |

## Top 20 arquivos com mais linhas descobertas

| # | Arquivo | Linhas descobertas | Total | % Linhas |
|---|---|---|---|---|
| 1 | src/pages/profile.tsx | 340 | 340 | 0% |
| 2 | src/pages/settings.tsx | 302 | 302 | 0% |
| 3 | src/pages/devices.tsx | 294 | 294 | 0% |
| 4 | src/pages/statistics.tsx | 228 | 228 | 0% |
| 5 | src/infrastructure/http/EcoFlowHttpClient.ts | 197 | 381 | 48.29% |
| 6 | src/pages/automations.tsx | 175 | 175 | 0% |
| 7 | src/pages/index.tsx | 168 | 168 | 0% |
| 8 | src/infrastructure/services/EcoFlowMqttStreamService.ts | 122 | 606 | 79.86% |
| 9 | src/pages/kiosk.tsx | 111 | 111 | 0% |
| 10 | src/context/AuthContext.tsx | 99 | 99 | 0% |
| 11 | src/components/ReportExportModal.tsx | 94 | 94 | 0% |
| 12 | src/pages/api/test-notification.ts | 80 | 80 | 0% |
| 13 | src/pages/login.tsx | 78 | 78 | 0% |
| 14 | src/components/PaybackAmortizationChart.tsx | 74 | 74 | 0% |
| 15 | src/pages/api/statistics.ts | 68 | 344 | 80.23% |
| 16 | src/hooks/useLiveTelemetry.ts | 65 | 193 | 66.32% |
| 17 | src/pages/api/finance/payback.ts | 60 | 78 | 23.07% |
| 18 | src/components/WeatherWidget.tsx | 58 | 58 | 0% |
| 19 | src/pages/api/auth/2fa.ts | 53 | 108 | 50.92% |
| 20 | src/pages/api/battery/health.ts | 50 | 74 | 32.43% |

## Ratchet de cobertura (thresholds do CI)

Definidos em `vitest.config.mts` **logo abaixo** da baseline medida, para o CI
falhar se a cobertura **cair**. Não se exige 100% — o objetivo é impedir regressão.

| Métrica | Baseline medida | Threshold (CI) |
|---|---|---|
| Statements | 56.59% | **55%** |
| Branches | 45.95% | **44%** |
| Functions | 50.00% | **48%** |
| Lines | 57.07% | **56%** |

### Como subir o threshold ao longo do tempo

1. Adicione testes para os arquivos do "Top 20 descobertos" (a maior parte são
   páginas React em `src/pages/*.tsx` com 0%).
2. Rode `npm run test:coverage` e anote a nova cobertura global.
3. Atualize os `thresholds` em `vitest.config.mts` para ~1 ponto abaixo do novo
   valor medido (mesma margem de segurança).
4. Atualize esta tabela e a data da medição no mesmo PR.

Regra prática: o threshold nunca desce; sobe apenas quando a nova baseline
supera o valor anterior com margem.

## Comandos

```bash
npm run test:coverage          # cobertura + thresholds (falha se cair)
npm run test                    # apenas testes
npx tsc --noEmit                # type-check
```

Artefatos gerados em `coverage/` (text, lcov, json-summary, html).