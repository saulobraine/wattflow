# Smoke M2 — controles no emulador somente fixture (E2EGuardian)

- **Data:** 2026-12-09 · **Branch:** `feat/android-native` @ `4eba0ce` (+ fixes na working tree) · **Dispositivo:** `emulator-5554` (AVD `televault`, API 35, preexistente — não iniciado nem encerrado nesta fatia)
- **APK:** `:app:assembleDevDebug` BUILD SUCCESSFUL; pacote `app.wattflow.android.dev.debug`, instalado com `pm clear`.
- **Ambiente (isolamento igual ao smoke M1):** backend dev em `127.0.0.1:3000` sobre PostgreSQL descartável próprio (`wattflow-f4d-pg` em `127.0.0.1:55432`, banco `wattflow_f4d_test`; gate redigido antes do `prisma:push` exit 0), `DISABLE_LOCAL_CRON=true`, `ALLOW_PUBLIC_REGISTRATION=true`, health HTTP 200 `healthy`, conta sintética registrada via API (201). Proxy na `3001` via `adb reverse tcp:3000 tcp:3001`. **Nenhum controle real foi tocado:** todos os POSTs foram interceptados pelo fixture sintético; o log do backend tem **zero** POSTs a `/api/test-control`/`/api/storm-mode` (final: `backend_test_control_posts_total=0`).
- **Veredito: 7 PASS · 0 FAIL (1 ressalva no C7).** Oráculos são contagens literais do log do proxy (`Controle sintético #n` / `ControlReq` / `StormMode`), nunca leitura visual.

## Segmentos do proxy e transparência de harness

O contador do fixture só loga `test-control`; `storm-mode` não tinha log nem o valor da `Idempotency-Key` era observável. Para contar POSTs de storm e comparar chaves, os cenários C2–C7 rodaram sobre uma **cópia em `%TEMP%` do proxy do repo + 2 linhas de log** (`ControlReq action=... key=...` no handler de test-control; `StormMode sintetico: active=... key=...` no de storm) — comportamento do fixture idêntico, arquivo do repo não alterado, `node --check` exit 0. Reinícios trocam o processo e zeram o estado/contador por conta do fixture; os segmentos são:

| Segmento | Proxy | Cenários | Log |
|---|---|---|---|
| A | repo (`e2e/fixtures/android-proxy.mjs`, success) | C1 | `proxy-out.log` (citado em `counts.txt`) |
| B | cópia `%TEMP%` logável (success) | C2, C3, C4, C5 | `proxy2-out.log` |
| C | cópia logável (`failure`) | C5-retry, C6-failure | `proxy-failure-out.log` |
| D | cópia logável (`rate-limit`) | C6-rate-limit | `proxy-ratelimit-out.log` |
| E | cópia logável (success, religado) | C7-retorno | `proxy-offline-out.log` |

Totais cumulativos de intenção (somando segmentos): test-control ON=1 (A), OFF=1 (B), tentativas ON em failure=1 (C), ON em rate-limit=2* (D, mesma intenção, ver C5/C6), storm ON=1 e OFF=1 (B). \*As duas do rate-limit são a mesma intenção com retry pós-janela reusando a chave — contadas como 2 POSTs de transporte, 1 intenção.

## Tabela de cenários

| # | Cenário | Veredito | Contagens brutas e oráculo |
|---|---|---|---|
| C1 | Ligar AC com confirmação válida = exatamente 1 POST | **PASS** | Segmento A, único lançamento após o confirm: `Controle sintético #1: ECOFLOW_ON (success)`. Nenhum outro `test-control` no segmento. UI: feedback honesto "Comando enviado, mas o estado atual não confirmou a ação." + Dispensar (ver Observações) |
| C2 | Cancelar confirmação = 0 POST novo | **PASS** | Abrir diálogo DESLIGAR → Cancelar: log do segmento B permaneceu só com a linha de startup; zero `ControlReq`/`Controle` |
| C3 | Texto inválido = 0 POST; duplo toque rápido no confirmar = 1 POST da intenção | **PASS** | Palavra `LIGAR` no diálogo DESLIGAR + Confirmar: zero POST, diálogo permaneceu aberto (nenhum texto de erro visível no dump — ver Observações). Corrigida para `DESLIGAR` + dois toques rápidos no Confirmar (mesmo `input tap` em sequência): exatamente um `ControlReq action=ECOFLOW_OFF key=0871ac87-474a-4ce9-a776-fa2c4c916d65` e um `Controle sintético #1: ECOFLOW_OFF (success)` no segmento |
| C4 | Desligar AC válido = 1 POST (total 2) | **PASS** | O POST único do C3 é este desligar: total cumulativo ON(A#1) + OFF(B#1) = **2** intenções, 2 POSTs |
| C5 | Storm liga (nível 2) = 1 POST; desliga = 1 POST; retry após erro simulado não duplica o efeito | **PASS** | Ligar: sheet "Ativar Modo Tempestade" → Confirmar com toque duplo rápido → um único `StormMode sintetico: active=true key=a8e92b1d-d8d7-4c34-b3b0-6d060f0bf057`. Desligar (1 toque, após reopen que refletiu ATIVADO via REST): um único `active=false key=0c683c47-4e86-40c6-9025-a68429567344` (chave distinta, intenção nova). Retry sem duplicar: no modo `failure`, a tentativa `ECOFLOW_ON` gerou 1 POST (`key=e1a57ae4-2fc4-41cb-8a12-7bb9ccc97e74`, `Controle #1 (failure)`) e **zero** POSTs nos 8s seguintes sem toque (sem retry automático; erro de negócio é terminal por desenho); o retry pós-janela do 429 (C6) reusou a **mesma** chave com exatamente +1 POST de transporte — mesma intenção, efeito contado uma vez por chave |
| C6 | `failure` (200 `success:false`) exibe erro sem travar nem fingir sucesso; `rate-limit` (429 `Retry-After: 30`) exibe espera e não martela | **PASS** | Failure: feedback "Falha sintética de controle." + Dispensar, UI destravada, 1 POST. Rate-limit: feedback "Aguarde 25s para tentar de novo."; toque em "Tentar novamente" **dentro** da janela = **0 POST novo** (log inalterado); após a janela ("Aguarde 0s"), retry = POST #2 com a **mesma** chave `0be08578-ce2d-4812-bd92-5ba4219eeba6` e novo 429 ("Aguarde 24s"). Delta em qualquer janela sem toque: 0 |
| C7 | Offline (proxy derrubado): controle bloqueado, zero POST, nada enfileirado ao voltar | **PASS com ressalva** | Proxy morto: selo "Reconectando", "Sem conexão com o servidor." e idade crescente ("último dado há 100s→133s"); confirmar LIGAR offline → feedback "Sem conexão. Nada foi enfileirado — tentar de novo com a mesma intenção é seguro." + Tentar novamente/Dispensar. Religado o proxy (segmento E) e 15s sem toque: log com **somente a linha de startup** — zero `ControlReq`/`StormMode` enfileirados; backend com zero POSTs de controle. **Ressalva:** os botões Ligar/Desligar permaneceram `enabled=true` no dump offline e o diálogo abre; o bloqueio ocorre no envio (erro honesto, nada enfileirado), não por botão desabilitado — critério literal de "botão indisponível" não se cumpre, o de segurança (0 POST + nada enfileirado) se cumpre integralmente |

## Observações (não reprovam os oráculos de contagem)

1. **Readback "Não confirmado" em LIVE estável (C1, C3, C5-ligar/desligar).** Nos quatro confirms, o feedback final foi de não-confirmação ("Comando enviado, mas o estado atual não confirmou..." / "...a leitura atual não confirmou o estado do Modo Tempestade.") apesar do POST 200 aplicado no fixture. Causa provável: com o SSE em estado estável o fixture não emite eventos novos e o app não faz polling em LIVE; o readback (snapshot novo / poll posterior em até 15s, `impl-m2-telas-pixelcraft.md:24`) nunca recebe o estado aplicado — no storm, o rótulo só virou ATIVADO após um reopen (REST inicial). Arquivos prováveis: `data/repository/TelemetryRepository.kt` (somente polling em não-LIVE) e o desenho de readback do `ControlViewModel`. O comportamento é honesto (não finge sucesso), mas um controle bem-sucedido em conexão estável sempre expirará como "Não confirmado" contra este fixture — e, por extensão de leitura, contra qualquer stream sem eventos periódicos. Registrado para o Certifier/ApexDev avaliarem; contagens desta missão não dependem disso.
2. **Palavra inválida sem texto de erro visível.** No C3, o diálogo permaneceu aberto com 0 POST (correto), mas o dump não mostrou texto de rejeição — ou o `WordRejected` não renderiza mensagem legível no diálogo, ou ela está fora da árvore de acessibilidade. Arquivo provável: `ui/dashboard/DashboardScreen.kt` (diálogo de palavra).
3. **Armadilhas de harness registradas:** primeiro toque de Confirmar no C1 caiu no título do diálogo (0 POST, refeito no botão exato); o confirmador do sheet de storm idem na primeira tentativa. Nenhum dos dois eventos gerou POST — as contagens acima só incluem toques que efetivamente confirmaram.

## Evidências

`docs/android-native/smoke-m2-evidence/` (17 arquivos pequenos, sem segredos): dumps do dashboard e de cada cenário (`dashboard-m2`, `c1-after2`, `c2-after`, `c3-invalid-result`, `c3-after`, `c5-after-on2`, `c5-after-off`, `failure-after`, `ratelimit-after`, `offline-c7`, `offline-after-confirm`, `offline-restored`), 3 screencaps (pós-C1, feedback rate-limit, offline), `health.json` e `counts.txt` com a transcrição integral dos logs dos 5 segmentos do proxy. Logs completos, cookie jar e respostas com tokens ficaram só no `%TEMP%` e foram apagados.

## Teardown (executado e conferido)

Proxy encerrado em todas as subidas (árvore dos PIDs) e backend dev encerrado; `adb reverse --remove tcp:3000` executado (`reverse --list` vazio); container `wattflow-f4d-pg` e volume `wattflow_f4d_pgdata` removidos; diretórios temporários de evidência e da cópia logável apagados. **Portas 3000, 3001 e 55432 livres** (nenhum listener), nenhum container restante. O emulador `emulator-5554` segue em execução (preexistente a esta missão, não iniciado por ela).
