# F6U — Terceiro re-smoke de export após confinamento IO (F6S) (E2EGuardian)

- **Data:** 2026-12-09 · **Branch:** `feat/android-native` @ `55beab5` (working tree M4+F6M+F6P+F6S não commitado) · **Dispositivo:** `emulator-5554` (preexistente, intocado)
- **Correção sob teste (F6S):** fetch+leitura dos exports confinados a `Dispatchers.IO` (`exportDispatcher` + `withContext(exportDispatcher)` envolvendo chamada, consumo completo e retry no helper — `StatisticsRepository.kt:115,123-132`), mantidos o retry terminal do F6M (só `IOException`) e o `Log.w` `WattFlowStats` do F6P. Símbolos `exportDispatcher`/`WattFlowStats`/`logExportFailure` confirmados no dex do APK instalado.
- **Ambiente (runbook F6B/F6I/F6O/F6R):** pre-flight registrado (`wattflow_f6u_test`@55444); schema via `migrate diff`→SQL→`psql` (11 tabelas, sem `db push`); backend descartável com chave aleatória de 32B; seed equivalente (11 logs + agregados + config/CAPEX via POST de payback; probes diretas: payback R$ 6,05/38pts, CSV 24h 200 BOM 6668B); reverse 3000 direto, sem proxy; conta sintética via API, login IME Done. Baselines do backend antes dos toques do app: `statistics/export`=1 (probe direta), `reports/export`=0.
- **Protocolo por toque (como no F6R):** `adb logcat -c` antes do toque; após estabilizar, coleta filtrada `WattFlowStats` do processo do app + dump de UI + delta de GETs no backend.
- **Veredito: regressão PASS · R5c PASS limpo (1º toque) · R6c PASS limpo (1º toque).** Exatamente o comportamento esperado pós-fix: **sucesso no primeiro toque dos dois exports, delta=1 GET por toque, zero linhas `WattFlowStats` de falha** (recortes vazios em `resmoke3-exports-evidence/`). O diagnóstico do F6R (`NetworkOnMainThreadException` em 6/6 toques falhos) está **resolvido pelo confinamento IO**.

## Cenários

| # | Cenário | Veredito | Por toque: GETs (backend), logcat, estado |
|---|---|---|---|
| Regressão | Chips 24h→30d→24h | **PASS** | 24h "Resumo — 24 horas" 96 pontos (pico 1.200W) → 30d 180 pontos (1.250W) → volta 24h 96 pontos |
| R5c | CSV: 1º toque → chooser + arquivo byte-true, Δ=1, logcat sem falha | **PASS limpo** | **Toque único: Δ=1** (1→2), chooser `ACTION_SEND` aberto ("Sharing 1 file — estatisticas-24h.csv", Drive/Gmail/Quick Share), sem `exportError`, **`logWattFlowStats=0`**. Arquivo byte-true: **6668B, BOM `ef bb bf`, 97 linhas**, header `Data_Hora,Bateria_SOC_Percent,Geracao_Solar_Watts,Consumo_Residencial_Watts,Saldo_Liquido_Watts,Fonte_Ativa,Faixa_Tarifaria,Economia_Estimada_BRL`. Protocolo para no 1º sucesso completo |
| R6c | PDF: 1º toque → preview WebView + texto local, Δ=1, logcat limpo; imprimir abre preview do sistema | **PASS limpo** | **Toque único: Δ=1** (0→1, backend 200), sem `exportError`, **`logWattFlowStats=0`**. Preview: card "Relatório (página do servidor)" com `WebView` carregando o HTML; texto visível "O servidor entrega o relatório como página para impressão — o PDF é gerado localmente pelo sistema."; "Imprimir em PDF" abre o preview do sistema ("Select a printer… Page 1 of 1") |

## Fechamento do diagnóstico (F6I → F6U)

A cadeia de exports do M4 ficou consistente: o backend sempre respondeu 200 com Δ=1 por toque; as falhas eram do cliente. O F6R classificou **6/6** falhas como `NetworkOnMainThreadException` (leitura do `ResponseBody` na Main, apesar do `use{}` do F6P) — classe que o retry do F6M, restrito a `IOException`, corretamente não captura (**nunca disparou em F6I/F6O/F6R/F6U**, inclusive nos sucessos: Δ=1 em todos). O F6S confinou chamada+leitura+retry a `Dispatchers.IO` e o F6U confirma o comportamento-alvo nos dois exports já no 1º toque, sem nenhuma linha de falha no log. O retry terminal permanece como rede de segurança dormente para `IOException` de transporte real.

## Teardown (executado e conferido)

Backend encerrado pelo pidfile; `adb reverse` removido (lista vazia); container `wattflow-f6u-pg` e volume `wattflow_f6u_pgdata` removidos; `%TEMP%\f6u-evidence` apagado (token/jar/chave/dumps completos só lá). **Portas 3000 e 55444 livres** (3001 nunca subiu); `55432` da fatia paralela e o emulador preexistente intocados. Evidência redigida (counts + recortes de logcat vazios dos dois toques) em `docs/android-native/resmoke3-exports-evidence/`. Nenhum código alterado, nenhum commit.
