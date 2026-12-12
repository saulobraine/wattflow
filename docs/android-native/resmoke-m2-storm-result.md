# Re-smoke storm pós-B1/B2 — resultado (E2EGuardian)

- **Data:** 2026-12-09 · **Branch:** `feat/android-native` @ `4eba0ce` (correções B1/B2 na working tree, `impl-m2-fixes-pixelcraft.md`) · **Dispositivo:** `emulator-5554` (AVD `televault`, API 35, preexistente — não iniciado nem encerrado)
- **APK:** `:app:assembleDevDebug` BUILD SUCCESSFUL (build atual com os fixes; 11.100.709 bytes), instalado com `pm clear`.
- **Ambiente:** backend dev em `127.0.0.1:3000` sobre PostgreSQL descartável próprio (`wattflow-f4g-pg` em `127.0.0.1:55432`, banco `wattflow_f4g_test`; gate redigido antes do `prisma:push` exit 0), `DISABLE_LOCAL_CRON=true`, `ALLOW_PUBLIC_REGISTRATION=true`, health HTTP 200 `healthy`, conta sintética registrada via API (201). Proxy em `127.0.0.1:3001` modo `success`: cópia em `%TEMP%` do proxy do repo + log de requisições já validado no smoke M2 (2 linhas: `ControlReq ... key=...` e `StormMode sintetico: active=... key=...`; comportamento idêntico, fixture do repo intacto, `node --check` exit 0 nas duas cópias). `adb reverse tcp:3000 tcp:3001` ativo. Nenhum controle real foi tocado (fixture intercepta tudo).
- **Veredito: R1 PASS · R2 PASS · R3 PASS** — por contagem literal do log do proxy, com as chaves de idempotência abaixo.

## Cenários

| # | Cenário | Veredito | Contagens e oráculo |
|---|---|---|---|
| R1 | Storm ON com duplo toque no sheet: exatamente 1 POST; sem reopen, dentro da janela de readback o app mostra confirmado e o botão Desativar aparece (pollNow em LIVE) | **PASS** | Pré-condição confirmada no dump: LIVE tempo real (`Atualizado há 5s (tempo real)`, selo "Ao Vivo", 87%/910 W). Dois toques rápidos no Confirmar do sheet → **um único** log: `StormMode sintetico: active=true key=bbf13abb-3d50-4620-b467-e352e717e158`. Aos +16s **sem qualquer reopen/force-stop**: rótulo "Modo Tempestade: ATIVADO", botão "Desativar Modo Tempestade" visível e feedback confirmado "Modo tempestade simulado." + Dispensar. É o comportamento que faltava no smoke M2 (lá: "Não confirmado" e rótulo só após reopen) — o `pollNow()` pós-200 (B2) fechou o ciclo em LIVE |
| R2 | Desativar logo em seguida (1 toque): exatamente 1 POST off; chave do off diferente da do on | **PASS** | Um toque em "Desativar Modo Tempestade" → **um único** `StormMode sintetico: active=false key=90de60db-0022-4f44-be7c-d765b0d4b025` — chave **diferente** da do ON (`bbf13abb…`), como exige o B1 (desired divergente gera chave nova). Aos +16s: "Modo Tempestade: DESATIVADO", botão "Ativar Modo Tempestade" de volta e feedback confirmado "Modo tempestade simulado." |
| R3 | Regressão pontual AC: ligar com confirmação válida = 1 POST test-control | **PASS** | Diálogo DESLIGAR→LIGAR: palavra `LIGAR` + Confirmar (1 toque) → exatamente um `ControlReq action=ECOFLOW_ON key=b12a160d-2dd0-41ff-bce8-91a69d9d69fe` e um `Controle sintético #1: ECOFLOW_ON (success)` no segmento — nenhum outro POST de controle na sessão. Feedback da UI: "Comando enviado, mas o estado atual não confirmou a ação." (readback AC continua dependente de snapshot novo; o `pollNow` do B2 é só do storm — o oráculo do R3 é a contagem, cumprida) |

Log bruto do segmento (íntegra em `resmoke-m2-storm-evidence/counts.txt`):

```
Smoke Android em http://127.0.0.1:3001 (success)
StormMode sintetico: active=true key=bbf13abb-3d50-4620-b467-e352e717e158
StormMode sintetico: active=false key=90de60db-0022-4f44-be7c-d765b0d4b025
ControlReq action=ECOFLOW_ON key=b12a160d-2dd0-41ff-bce8-91a69d9d69fe
Controle sintético #1: ECOFLOW_ON (success)
```

## Evidências

`docs/android-native/resmoke-m2-storm-evidence/` (8 arquivos pequenos, sem segredos): dumps `uiautomator` pré-R1 (LIVE), pós-R1 sem reopen, pós-R2 e pós-R3; screencaps pós-R1 e pós-R3; `health.json`; `counts.txt` com o log integral do proxy. Logs completos, cookie jar e respostas com tokens ficaram só no `%TEMP%` e foram apagados.

## Teardown (executado e conferido)

Proxy e backend encerrados pelas árvores de PID; `adb reverse --remove tcp:3000` executado (`reverse --list` vazio); container `wattflow-f4g-pg` e volume `wattflow_f4g_pgdata` removidos; diretórios temporários de evidência e da cópia do proxy apagados. **Portas 3000, 3001 e 55432 livres** (nenhum listener), nenhum container restante. O emulador `emulator-5554` segue em execução (preexistente a esta missão, não iniciado por ela).
