# F6R — Segundo re-smoke de export com logcat: classificação da exceção (E2EGuardian)

- **Data:** 2026-12-09 · **Branch:** `feat/android-native` @ `55beab5` (working tree M4+F6M+F6P não commitado) · **Dispositivo:** `emulator-5554` (preexistente, intocado)
- **Correção sob teste (F6P):** leitura explícita via `use{}` no helper (`api.exportCsv(range).use { it.bytes() }`, `api.exportReportHtml(period).use { it.string() }`) + `Log.w` só nos catches de export do VM (tag `WattFlowStats`, formato `export <csv|pdf> falhou: <Classe>: <mensagem>` — `StatisticsViewModel.kt:77,320-325`). Presença no APK confirmada no dex (tag e `logExportFailure`).
- **Ambiente (runbook F6B/F6I/F6O):** pre-flight registrado (`wattflow_f6r_test`@55443, allowlist, porta livre); schema via `migrate diff`→SQL→`psql` (11 tabelas, sem `db push`); backend descartável com chave aleatória de 32B; seed equivalente F6I/F6O (11 logs + agregados + config/CAPEX via POST de payback — probes diretas: payback configurado R$ 6,05/38pts, CSV 24h 200 BOM 6668B); reverse 3000 direto, sem proxy; conta sintética via API, login IME Done no app. Baselines do backend antes dos toques do app: `statistics/export`=1 (probe direta), `reports/export`=0.
- **Protocolo de coleta (novidade F6R):** `adb logcat -c` antes de **cada** toque de export; após estabilizar (~3–5s), `logcat -d` filtrado ao tag `WattFlowStats` do processo do app (recortes em `resmoke2-exports-evidence/`).
- **Veredito: regressão PASS · R5b FAIL [F,F,F] classificada · R6b FAIL [F,F,F] classificada.** Objetivo (2) da missão cumprido integralmente: **a exceção real é `NetworkOnMainThreadException` (mensagem null) em 6/6 toques falhos** — RuntimeException, portanto o retry terminal do F6M (só `IOException`) nunca dispara (delta = 1 GET em todos os toques, como em F6I/F6O).

## Cenários

| # | Cenário | Veredito | Por toque: GETs (backend), log `WattFlowStats`, estado |
|---|---|---|---|
| Regressão | Chips 24h→30d→24h | **PASS** | 24h "Resumo — 24 horas" 96 pontos (pico 1.200W) → 30d 180 pontos (1.250W) → volta 24h 96 pontos; tela íntegra no APK novo |
| R5b | CSV até 3 toques (para no 1º sucesso byte-true) | **FAIL [F,F,F]** | Tap1: GETs 1→2 (Δ1), `export csv falhou: NetworkOnMainThreadException: null`, `exportError`, chooser não abriu. Tap2: 2→3 (Δ1), mesma classe. Tap3: 3→4 (Δ1), mesma classe. Nenhum sucesso byte-true; a classe logada de cada toque é o entregável |
| R6b | PDF até 3 toques (sucesso = preview WebView + texto local; PrintManager se alcançável) | **FAIL [F,F,F]** | Tap1: GETs 0→1 (Δ1), `export pdf falhou: NetworkOnMainThreadException: null`. Tap2: 1→2 (Δ1), mesma classe. Tap3: 2→3 (Δ1), mesma classe. Backend **200** nos 3; preview WebView e PrintManager não alcançados |

## Classificação (síntese para o ApexDev — sem correção nesta missão)

- **Classe:** `NetworkOnMainThreadException`, mensagem `null` — explica retroativamente os fallbacks "Não foi possível gerar/carregar…" sem detalhe de F6I/F6O e por que o retry do F6M (restrito a `IOException`) jamais soma um 2º GET: `NetworkOnMainThreadException` é `RuntimeException`, propaga de imediato por desenho.
- **Mecanismo (hipótese fundamentada):** `viewModelScope.launch` roda no dispatcher Main; a chamada Retrofit suspende no IO, mas `bytes()`/`string()` do `ResponseBody` — mesmo dentro do `use{}` do F6P — executa na thread do chamador (Main). O StrictMode barra a leitura de rede nessa thread. Os sucessos intermitentes de F6I/F6O (sempre Δ=1, sem retry) são compatíveis com leituras que não chegam a bloquear de forma detectável (corpo já bufferizado); quando a leitura espera a rede, a exceção dispara. O `use{}` garante fechamento, mas não muda a thread.
- **Direção de fix:** mover a leitura completa do corpo para fora da Main — ex.: `withContext(Dispatchers.IO)` envolvendo `api.export*.use { bytes()/string() }` no repositório (ou no helper), mantendo o retry `IOException`-only do F6M por cima. Manter o `Log.w` do F6P facilita a próxima verificação.
- **Histórico:** F6I [CSV: 3 falhas→sucesso no 4º; PDF: 4 falhas→sucesso no 5º] e F6O [CSV: sucesso no 1º, falhas nos seguintes; PDF: 3/3 falhas] tinham a mesma causa não classificada; com o log do F6P, F6R fecha o diagnóstico em 6/6.

## Teardown (executado e conferido)

Backend encerrado pelo pidfile; `adb reverse` removido (lista vazia); container `wattflow-f6r-pg` e volume `wattflow_f6r_pgdata` removidos; `%TEMP%\f6r-evidence` apagado (token/jar/chave/dumps completos só lá). **Portas 3000 e 55443 livres** (3001 nunca subiu); `55432` da fatia paralela e o emulador preexistente intocados. Evidência redigida (counts + 6 recortes de logcat só com tag/classe/mensagem) em `docs/android-native/resmoke2-exports-evidence/`. Nenhum código alterado, nenhum commit.
