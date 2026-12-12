# F8N — Micro re-smoke M6 (E2EGuardian)

- Device: `emulator-5554` (pré-existente, intocado), APK `assembleDevDebug` atual com marcadores F8J/F8L verificados no dex (`invalid_current_password`, `pendingSetup`), branch `feat/android-native` confirmada antes de qualquer escrita.
- Ambiente pelo runbook: gate §1 `host=127.0.0.1 port=55451 db=wattflow_f8n_test allowlist=True porta_livre=True`; Postgres descartável `wattflow-f8n-pg` (55451), schema via `prisma migrate diff` → SQL → `psql ON_ERROR_STOP` (nunca `db push`); backend dev em 3000 (`DISABLE_LOCAL_CRON=true`, `ALLOW_PUBLIC_REGISTRATION=true`, chave aleatória 32B só no processo); reverse direto `3000→3000`; conta sintética `f8n-synthetic@example.test` (senha P1 conhecida, 2FA desligado no início). Segredo TOTP só em `%TEMP%` durante a missão (comparado por igualdade no harness, **nunca impresso** em artefato; screenshots omitidos quando o segredo estava em quadro — guarda por bounds verificada em runtime).
- Oráculos (inventário antes de cada ação): tallies do log do backend descartável + GETs diretos + dumps de UI. Contagens em [resmoke-m6-evidence/counts.txt](/projetos/wattflow/docs/android-native/resmoke-m6-evidence/counts.txt); sequência 2FA/refresh em [backend-relevant-lines.txt](/projetos/wattflow/docs/android-native/resmoke-m6-evidence/backend-relevant-lines.txt); screenshots em `resmoke-m6-evidence/` (**sem** captura do setup com segredo visível, por desenho). Varredura Bearer/token/segredo-TOTP: **0 hits**. Sem código, sem commits.

## Placar

| Subitem | Veredito |
|---|---|
| R1 SetupReady preservado em retry (SETUP=1) | **PASS** |
| R2 401 de credencial = exatamente 1 POST, 0 refresh (PATCH/VERIFY/DISABLE) | **PASS** (3/3 toques) |
| R3 sessão morta no servidor → login sem loop | **PASS** |

## Detalhes e oráculos

### R1 — PASS
Ativação completa com um único SETUP. Sequência de POSTs `/api/auth/2fa` da ativação: **`200` (SETUP) → `401` (VERIFY senha errada) → `400` (VERIFY código errado) → `200` (VERIFY correto)**.
- VERIFY senha errada: erro nomeado "Senha atual incorreta.", sessão intacta, tela **segue em setup** (QR + campos + "Confirmar e ativar o 2FA") com o **mesmo segredo exibido** (igualdade S0=S1 verificada no harness, sem imprimir o valor).
- VERIFY código errado (senha certa, código válido+500000): **"Código de autenticação incorreto, expirado ou já utilizado."**, setup preservado, segredo igual pela 2ª vez.
- VERIFY correto (RFC 6238 do mesmo segredo): **200**, perfil "Status: ativa para esta conta.", **sem logout**. SETUP=1 para a ativação inteira (o tally acima tem exatamente um 200 de abertura).

### R2 — PASS (3/3)
Cada toque de credencial errada = **exatamente 1 POST**, **0 POST `/api/auth/refresh`** na janela do toque, sessão intacta:
- **PATCH profile** (troca de e-mail, senha errada): ΔPATCH=1 (401 `invalid_current_password`), Δrefresh=0; mensagem visível **"Senha atual incorreta." exatamente uma vez** — sem o prefixo duplicado do F8I ("Senha atual incorreta: Senha atual incorreta."). Continua no Perfil.
- **VERIFY** (pernada R1 acima): Δ=1 (401), Δrefresh=0.
- **DISABLE** (após ativar): diálogo nomeado, senha errada → Δ=1 (401), Δrefresh=0, "Senha atual incorreta.", segue ativa; senha certa confirmada → Δ+1=**200**, "Status: desativada." (conta como no início). Os únicos 2 POSTs de refresh da missão caem **fora** das janelas R2: um na recuperação do ANR (abaixo) e um no R3.

### R3 — PASS
Sessão morta no servidor via DB descartável: famílias mobile do usuário revogadas (`revokedAt` + `tokenVersion++` nas famílias e no usuário; 4 famílias — app + sondas). Próxima ação no app (voltar ao Dashboard): `GET dashboard-status 401` → **1 POST refresh 401** (Δrefresh=1 na pernada) → **tela de login**, estável na re-leitura (+5s, sem ciclo Dashboard↔login, sem loop). Tally refresh da missão: 2 no total (1 recuperação pós-ANR + 1 terminal aqui) — nunca ≥4 ciclos. (O cenário foi exercitável de verdade via DB, sem tampar o cliente.)

## Incidente de harness registrado (não é veredito)
Na primeira abertura do diálogo de DISABLE, o app apresentou **ANR** ("WattFlow isn't responding"), persistiu após "Wait" e foi recuperado com force-stop + relaunch (sessão caiu; relogin senha+TOTP funcionou; nenhuma pernada de critério foi executada durante o ANR — tally 2FA intacto em 4). Na repetição imediata o mesmo fluxo abriu normal (sem ANR nas demais aberturas da missão). Registrado como transitório de emulador/app sem reprodução; nenhuma captura com segredo foi feita.

## Teardown (verificado)
Backend parado pelo pidfile + filho `next-server` (cmdline conferida), porta 3000 livre; `adb reverse --remove tcp:3000` conferido vazio; container `wattflow-f8n-pg` e volume `wattflow_f8n_pgdata` removidos, porta 55451 livre; pasta temporária da evidência (tokens, segredo TOTP S0, dumps) apagada. Intocados: emulador `emulator-5554` (além do uso da missão) e containers alheios (`wattflow-f5d-pg` em 55432 segue de pé).
