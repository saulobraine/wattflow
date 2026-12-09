# Re-smoke S16 (logout pós-ativacao TOTP via cookie) — resultado (E2EGuardian)

- **Data:** 2026-12-09 · **Branch:** `feat/android-native` @ `0ed4df3` (correção D1 na working tree, conforme `impl-d1-logout-fix.md`) · **Dispositivo:** `emulator-5554` (AVD `televault`, API 35, preexistente — não iniciado nem encerrado nesta fatia)
- **APK:** `:app:assembleDevDebug` BUILD SUCCESSFUL (up-to-date; 11.046.683 bytes, mesmo artefato do log do fix), pacote `app.wattflow.android.dev.debug`, instalado com `pm clear`.
- **Ambiente:** backend dev em `127.0.0.1:3000` sobre PostgreSQL descartável próprio (`wattflow-f3h-pg` em `127.0.0.1:55432`, banco `wattflow_f3h_test`; gate redigido `postgresql: 127.0.0.1 55432 /wattflow_f3h_test` antes do `prisma:push`, exit 0), `DISABLE_LOCAL_CRON=true`, `ALLOW_PUBLIC_REGISTRATION=true`, `GET /api/health` HTTP 200 `healthy`. Conta sintética registrada via API (201). **Proxy do repo** em `127.0.0.1:3001` (versão Bearer promovida na F3G, SHA-256 `ED6793CE828CBB9C5DFB0CF00C80EBF3075A975B956126B252FBBD0EF003E7F8`, `node --check` exit 0) — nenhuma cópia temporária usada. `adb reverse tcp:3000 tcp:3001` ativo durante os cenários.
- **Veredito: S16 CORRIGIDO — PASS. Regressão pontual: PASS.**

## Reprodução do caminho D1 (login no app → TOTP via cookie → um Sair)

Passos executados nesta ordem, sem force-stop entre a ativação e o Sair (mesma sessão viva do app):

1. Cold start após `pm clear`: tela de login (evidência `coldstart.xml`).
2. Login por senha no app (envio pelo IME Done) → dashboard com a conta sintética (`d1-dashboard.xml`): sessão mobile criada pelo app, conta ainda **sem** TOTP.
3. Ativação do TOTP pelo cliente API com cookie web (mesmo caminho do smoke original): `POST /api/auth/2fa SETUP` → HTTP 200; `VERIFY_AND_ENABLE` com código da janela anterior + senha atual → **HTTP 200**, `twoFactorEnabled:true`. (Segredo e código ficaram só no `%TEMP%`, apagados no teardown; nenhum valor em evidência.)
4. Retorno ao app (processo vivo, mesma sessão): dashboard exibido antes do toque (`d1-pre-sair` no log da sessão; textos idênticos ao passo 2).
5. **Um único toque em "Sair".** Resultado imediato: UI na tela de login (`d1-after-sair.xml`).

Oráculo no servidor (log do backend, recorte medido desde a linha imediatamente anterior ao toque):

- Exatamente **um** `POST /api/auth/logout-device` novo, com **HTTP 200** na primeira invocação: `POST /api/auth/logout-device 200 in 206ms`. Total no log até este ponto: **1**, nenhum 401. (No smoke M1, este mesmo passo foi 401 seguido de `refresh 401` — defeito D1, `smoke-m1-result.md` S16.)
- Famílias posteriores à revogação: **nenhuma** chamada `POST /api/auth/refresh` (200 ou 401) registrada após o logout-device 200 nos recortes medidos. A limpeza local pós-200 faz o reopen seguinte ir direto ao login sem tentar refresh — ou seja, não há sessão zumbi nem restauração silenciosa; o "401 subsequente esperado" da missão se realiza como ausência de refresh válido (a família foi revogada pelo próprio logout, não orfanada).
6. Force-stop + reopen: tela de login imediata (`d1-reopen.xml`), zero linhas de auth novas no backend (nenhum restore tentado contra família morta).

## Regressão pontual (mesma sessão de teste, logo após o passo 6)

| Verificação | Resultado | Evidência |
|---|---|---|
| Login + TOTP completo pelo app entra no dashboard | **PASS** — login senha para na etapa "Verificação em duas etapas (2FA)"; código correto da janela corrente aceito; dashboard 87%/910 W/360 W, selo "Ao Vivo" | `reg-totp-step` e `reg-dashboard.xml` (+ `reg-dashboard.png`) |
| Force-stop + reopen com sessão válida restaura sem login | **PASS** — reopen direto no dashboard autenticado (87/910/360, "Ao Vivo"), sem tela de login | `reg-restored.xml` |
| Segundo Sair após login novo também retorna 200 | **PASS** — exatamente um POST novo desde o recorte pré-toque: `POST /api/auth/logout-device 200 in 107ms`; total no log = **2**, ambos 200, nenhum 401; UI retorna ao login | `reg-after-sair2.xml`, `counts.txt` |

Observação secundária (não reprova): no dashboard pós-TOTP o rótulo de idade exibiu "Atualizado há 8s (tempo real)"/"há 6s (tempo real)" — o contador de idade anda mesmo em LIVE neste build, sem efeito sobre o veredito.

## Evidências

`docs/android-native/resmoke-s16-evidence/` (10 arquivos pequenos, sem segredos): dumps `uiautomator` de cold start, dashboard pré/pós-ativação, pós-Sair, reopen, regressão (etapa TOTP está no dump da sessão; dashboard e restore) e pós-segundo-Sair; `reg-dashboard.png`; `health.json`; `counts.txt` com as duas linhas literais de `logout-device` do backend. Um screencap do instante pós-Sair saiu preto (transição de tela) e foi **excluído** da evidência — o dump XML do mesmo instante é a prova. Logs completos, tokens, cookie jar, segredo TOTP e helper temporário ficaram só no `%TEMP%` e foram apagados.

## Teardown (executado e conferido)

Proxy e backend encerrados pelas árvores de PID; `adb reverse --remove tcp:3000` executado (`reverse --list` vazio); container `wattflow-f3h-pg` e volume `wattflow_f3h_pgdata` removidos; diretório temporário de sessão apagado. **Portas 3000, 3001 e 55432 livres** (nenhum listener), nenhum container restante. O emulador `emulator-5554` segue em execução (preexistente a esta missão, não iniciado por ela).
