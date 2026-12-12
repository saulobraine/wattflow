# Certificação Funcional Pós-M7 — Commits `4bf8ee6`, `4c6faab`, `240ffeb` (+ `2d207a6`, `d0eb942`, `9ac672f`, `650056b`, `b923fda`) — Certifier

**Data:** 2026-12-10 · **Branch:** `feat/android-native` · **HEAD:** `b923fda` · **Base:** `f906241` · **Estado: FINAL** (substitui o estado intermediário “correções aplicadas, aguardando re-review”) · **Natureza:** certificação documental + reexecução de testes; nenhum código de produto alterado por mim; nenhum push/PR por esta certificação.

**Fontes:** diffs integrais de `4bf8ee6` (53 arquivos), `4c6faab` (6), `240ffeb` (12), `2d207a6` (1, teste), `d0eb942` (4), `9ac672f` (3), `650056b` (2), `b923fda` (5); `certificacao-m7-certifier.md` (padrão); reprovação Sentinel `f906241..240ffeb` (B1+B2, via Maestro) e **re-review Sentinel `2d207a6..b923fda`: APROVADO COM AJUSTES, zero bloqueantes** (parecer comunicado pelo Maestro em 2026-12-10; nenhum arquivo `review-*-sentinel.md` separado para este ciclo em `docs/android-native/` até o fechamento). Verificações próprias (2026-12-10): em `b923fda` — focais do delta **60/60** (5 arquivos: `settingsAdvancedPersistence`, `weatherRisk`, `registrationAndPasskey`, `webauthnHelper`, `ConfigurationRepository`), `authSecret.test.ts` **12/12**, suíte web completa **810 passed | 14 skipped** (89 arquivos), `tsc --noEmit` exit 0. Não reexecutados: JVM/Android e Playwright e2e (herdado, §4).

**Rastro de estados:** (1) rascunho inicial CERTIFICADO COM RESSALVAS — invalidado; (2) correção urgente: Sentinel reprovou `f906241..240ffeb` (B1/B2) ⇒ NÃO CERTIFICADO COM RESSALVAS BLOQUEANTES; (3) intermediário: correções `d0eb942`/`9ac672f`/`650056b`/`b923fda` aplicadas, aguardando re-review; (4) **este estado final**, após re-review APROVADO COM AJUSTES.

## VEREDITO FINAL: CERTIFICADO COM RESSALVA

**Ressalva única do ciclo: I2-A** (ajuste não-bloqueante pós-merge do re-review, §3). Ressalvas R-M7-1..8 são pré-existentes, fora de escopo, e **não são reabertas** por esta certificação.

| Commit | Critério implícito | Veredito final (estado corrigido, quando houver) |
|---|---|---|
| `4bf8ee6` feat financeiro/auth/dashboard | Cálculo financeiro correto, auth sem regressão, toggles persistentes | **CERTIFICADO COM RESSALVA** (I2-A toca o auth deste lote via `b923fda`) |
| `4c6faab` teto solar = entrada máxima | Previsão limitada ao teto do dispositivo, sem presumir modelo | **CERTIFICADO COM RESSALVA** (como corrigido por `9ac672f`+`650056b`) |
| `240ffeb` sem painéis = sem premissa falsa | 0 Wp honesto; nenhum fallback virando comando real | **CERTIFICADO COM RESSALVA** (como corrigido por `d0eb942`+`650056b`) |
| `2d207a6` test bordas do teto | Bordas do resolve cobertas | **CERTIFICADO COM RESSALVA** (evidência, sem código de produto) |
| `d0eb942` restaura 1200W (B1) | `maxAcChargingWatts` nunca 0 por fallback | **CERTIFICADO COM RESSALVA** |
| `9ac672f` remove teto hardcoded (B2, forecast/statistics) | Sem modelo presumido nos chamadores | **CERTIFICADO COM RESSALVA** |
| `650056b` null no orquestrador + guarda 1200 (B2+B1) | Orquestrador sem teto presumido e sem `setAcChargingSpeed(0)` | **CERTIFICADO COM RESSALVA** |
| `b923fda` endurece passkey I1–I3 | Sem vazamento de erro, CSRF, CBOR com tetos | **CERTIFICADO COM RESSALVA** (I2-A) |

---

## 1. Mapa commit → critério → evidência

| Commit | Critério | Evidência (CT, reexecutada) |
|---|---|---|
| `4bf8ee6` | Economia sample-and-hold (gap ≤2h), mês/total medidos sem extrapolação fabricada, tarifa dinâmica por amostra | `integrateSolarEnergyKwh` substitui média×span em `statistics.ts`/`cron/daily-report.ts`; `SolarEnergyIntegration.test.ts`, `statisticsFinancialSavings.test.ts`, `dailyReportEnergy.test.ts` verdes |
| `4bf8ee6` | Payback sobre histórico real além do bruto retido ~30d | `loadTelemetryLogsForWindow` (bruto+agregados) em `finance/payback.ts`; `paybackCalculator.test.ts` verde (teto da precisão horária nomeado no código) |
| `4bf8ee6` | Autonomia sem flicker (histerese ±10W, `FULL`) | `autonomyEstimate.test.ts` verde |
| `4bf8ee6` | Auth legado sem regressão; passkey/2FA novo | `registrationAndPasskey.test.ts` + `webauthnHelper.test.ts` verdes; cerimônias próprias em `node:crypto` (anti-clone, rate-limit, challenge httpOnly) |
| `4bf8ee6` | Toggles Telegram/WhatsApp persistentes e respeitados | Migration+schema+dispatcher; `channelToggles.test.ts` verde; Android DTO/ViewModel espelha (JVM não reexecutada, §4) |
| `4bf8ee6` | Discover 500 genérico sem vazar segredo; `WEBAUTHN_*` fail-closed no compose | Diff conferido; risco operacional de provisionamento (§4, herdado) |
| `4c6faab` | `effective = min(painéis, teto do modelo)` com campos expostos na resposta | `resolveEffectiveSolarCapacityWatts` + `SOLAR_INPUT_MAX_WATTS`; testes 1200→220W capped / 1200 cheio no Delta Pro verdes em `weatherRisk.test.ts` |
| `240ffeb` | Painéis não configurados (0) não inventam Wp; widget honesto | Default 0 em schema/migration/repo/settings/statistics/forecast/orquestrador; teste 6,0 HSP → 1,12 kWh c/ modelo e 0 kWh sem modelo |
| `2d207a6` | Bordas: painel == teto não-capped, negativo→0, 0 sem modelo = 0, ordem Max/Pro-3 | `weatherRisk.test.ts` (+39 linhas) verde |
| `d0eb942` (B1) | Fallback de `maxAcChargingWatts` volta a 1200 (repo + GET/POST settings) | Asserts novos: `settingsAdvancedPersistence.test.ts:133` (`toBe(1200)`) + `ConfigurationRepository.test.ts` — verdes (60/60) |
| `9ac672f` (B2) | `forecast.ts:120,144` + `statistics.ts:523` sem `"River 2 Pro"` presumido | Passam `?? null`; varredura nos chamadores: 0 hits |
| `650056b` (B2+B1) | Orquestrador `deviceModel: null` (linha 166); guarda `(… ?? 1200) \|\| 1200` antes de `setAcChargingSpeed` | Teste B1 `weatherRisk.test.ts:354`: registro 0 ⇒ chamado com 1200, nunca 0 (spy); B2 `weatherRisk.test.ts:652,710`: `deviceModel: null` ⇒ efetiva 0 sem teto presumido — verdes |
| `b923fda` (I1) | Chave pública corrompida ⇒ 401 genérico, sem vazar erro de decrypt | Teste `registrationAndPasskey.test.ts:292` verde |
| `b923fda` (I2) | Login userless reusa `enforceCsrfProtection`; enforcer valida Origin em GET explícito | Diff + `authSecret.test.ts` 12/12 verde; **ressalva I2-A** (§3) |
| `b923fda` (I3) | CBOR: profundidade ≤10, bytes ≤16KB, coleção ≤1000/≤buffer | Teste `webauthnHelper.test.ts:218` verde |

## 2. B1/B2 — da reprovação à correção aprovada

- **B1** nasceu em `240ffeb` (`maxAcChargingWatts ?? 0` em repo/settings/orquestrador ⇒ `setAcChargingSpeed(0)` real em registro legado). Corrigido por `d0eb942` (1200 restaurado + asserts) e `650056b` (guarda no orquestrador + teste do ramo 0). **Aprovado no re-review.**
- **B2** nasceu em `4c6faab` (`"River 2 Pro"` hardcoded nos 3 chamadores; modelo falso p/ qualquer outro aparelho). Corrigido por `9ac672f`+`650056b` (todos passam `null`: sem teto presumido; painéis configurados mandam; 0+sem modelo = 0 kWh). **Aprovado no re-review.** Resíduo não-bloqueante: o catálogo de tetos fica dormente até `deviceModel` virar dado (campo na configuração) — sem isso, nenhum chamador aplica teto algum, o que é honesto, não falso.

## 3. Ressalva única I2-A (pós-merge, não-bloqueante)

**I2-A — `sessionHelper.ts:153-165`:** `enforceCsrfProtection` passou a validar Origin também em método seguro (GET) quando chamado explicitamente (caso do GET de CHALLENGE em `passkey.ts`). Ajuste aprovado com ressalva no re-review: **documentar/restringir a flag em GET futuro + teste dedicado de GET ausente em `authSecret.test.ts`** (hoje 12/12 verdes cobrem CSRF, sem o caso GET-sem-Origin dedicado). Dono: ApexDev (pós-merge). Fecha quando o teste dedicado existir e a semântica GET estiver documentada/restrita; **não bloqueia este lote**.

## 4. Fora do veredito (pré-existentes, não reabertos)

- **R-M7-1..8** da `certificacao-m7-certifier.md`: intactas, fora de escopo (FCM real, biometria, kiosk, widget, deploy D-1, enforcement CI, release/instrumentado, residuais P3).
- Observações herdadas deste ciclo, **sem reabertura**: passkey sem prova com autenticador real/navegador (CT apenas) e provisionamento `WEBAUTHN_RP_ID/ORIGIN` obrigatório no deploy; linhas `solarPanelCapacityWatts=1200` gravadas entre `4bf8ee6` e `240ffeb` não retroagem a 0 (decisão de dados no deploy); e2e Playwright de toggles escrito e JVM/Android não reexecutados nesta certificação. Nenhuma altera o veredito acima nos critérios do re-review; ficam para as janelas próprias.

## 5. Assinatura

| Campo | Valor |
|---|---|
| Marco certificado | Ciclo pós-M7 `f906241..b923fda`: financeiro sample-and-hold/agregados, auth legado + passkey endurecida, teto solar sem modelo presumido, painéis 0 honestos — com B1/B2/I1/I3 corrigidos e aprovados no re-review |
| Evidência-chave | Re-review Sentinel APROVADO COM AJUSTES (zero bloqueantes); focais delta 60/60, `authSecret` 12/12, suíte 810 passed/14 skipped, `tsc` 0 — reexecutados por mim em `b923fda` |
| Parecer Certifier | **CERTIFICADO COM RESSALVA** (única: I2-A, pós-merge não-bloqueante; R-M7-1..8 fora de escopo, não reabertas) |
| Push/PR | **Não executado** por esta certificação; commit local do doc apenas |
| Assinatura/data | _Certifier — Analista de QA · 2026-12-10_ |
