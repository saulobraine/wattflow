# F7Q — Micro re-smoke M5 (E2EGuardian)

- Device: `emulator-5554` (pré-existente, intocado), APK `assembleDevDebug` atual (F7O incluído), branch `feat/android-native` confirmada, sem código e sem commits.
- Ambiente pelo runbook: gate §1 `host=127.0.0.1 port=55449 db=wattflow_f7q_test allowlist=True porta_livre=True`; Postgres descartável `wattflow-f7q-pg` (55449), schema via `prisma migrate diff` → SQL → `psql ON_ERROR_STOP` (nunca `db push`); `ENCRYPTION_KEY` aleatória de 32B só no processo descartável; backend dev em 3000 (`DISABLE_LOCAL_CRON=true`, `ALLOW_PUBLIC_REGISTRATION=true`); reverse direto `3000→3000`; conta sintética `f7q-synthetic@example.test` com a linha de configuração padrão do registro removida no banco descartável (GET settings 200 sem `data`) para o estado pré-config do R2. Segredos usados fictícios de teste.
- Oráculos: contagens do log do backend descartável + GETs diretos + dumps de UI (árvore completa). Contagens em [resmoke2-m5-evidence/counts.txt](/projetos/wattflow/docs/android-native/resmoke2-m5-evidence/counts.txt); linhas por rota em [backend-relevant-lines.txt](/projetos/wattflow/docs/android-native/resmoke2-m5-evidence/backend-relevant-lines.txt); screenshots dos dois momentos + correções em `resmoke2-m5-evidence/` (varredura Bearer/token: **0 hits**).

## Placar

| Subitem | Veredito |
|---|---|
| R1-duplicada visível (o FAIL do F7N) | **PASS** |
| R2-card BYOK do Dashboard refresca ao reentrar | **PASS** |
| Regressão mínima (toggle 200, login/logout) | **PASS** |

## Detalhes e oráculos

### R1-duplicada visível — PASS
Base (GET): 6 aparelhos. Adicionar "Geladeira Inverter" (nome existente, 100 W): **ΔPOST=1 → backend 409** `duplicate_appliance_name`; GET seguinte mantém **6 itens**. Dumps imediatos com árvore completa:
- **t0:** inline no formulário — `"Já existe uma carga com este nome."`
- **t+2s:** inline persistente **e** snackbar overlay — `"Erro ao adicionar carga: Já existe uma carga com este nome."`

Formulário retido com o nome digitado (`Geladeira Inverter` no campo em t+2s). Correção: renomear para "Geladeira F7Q" e salvar → **ΔPOST=1 → 201** (create), GET seguinte = **7 itens** com o novo nome, e **zero texto de erro** no dump pós-sucesso (sem resíduo visual). Tally da missão: `POST /api/appliances 409 ×1`, `201 ×1`, `200 ×1` (regressão), `400 ×0`.

Nota de método (transparência): as duas primeiras submissões desta missão pararam na validação do app (0 POST) por preenchimento invertido dos campos do formulário sob deslocamento de layout do IME — evidenciado pelos próprios dumps (EditText do nome com "100" e o da potência com o texto do nome; erro "Potência inválida" visível). A submissão válida foi disparada só após verificar os textos dos nós EditText por rótulo. Os erros de validação intermediários também apareceram inline+snackbar, corroborando o mecanismo F7O.

### R2-card BYOK refresca — PASS
Conta sem configuração → Dashboard exibe o card "Sua estação ainda não foi configurada" (screenshot `r2-dash-before.png`). Configuração criada **externamente**: 1× POST `/api/settings` via API (Bearer da conta sintética) → **200** (único POST settings da missão). Sair para Estatísticas e **voltar ao Dashboard sem force-stop**: o card **some** (dump pós-volta sem textos "não configurada"/"configurar a estação"; screenshot `r2-dash-after.png`). Contadores: `GET /api/dashboard-status` = 2 antes da volta → **3** após (+1 poll na reentrada, `pollNow()` evidenciado no fio). O card stale observado no F7N/F7I não reproduz mais.

### Regressão mínima — PASS
Toggle de "Geladeira Inverter": **ΔPOST=1 → 200**, tela recarrega ("Carga marcada 100 W", "Autonomia estimada 16h 23m"). Login limpo no início da missão (login → Dashboard) e logout limpo ao final ("Sair da conta" → tela de login; tally `POST /api/auth/logout-device 200 ×1`).

## Teardown (verificado)
Backend parado pelo pidfile + filho `next-server` (cmdline conferida), porta 3000 livre; `adb reverse --remove tcp:3000` conferido vazio; container `wattflow-f7q-pg` e volume `wattflow_f7q_pgdata` removidos, porta 55449 livre; pasta temporária da evidência (com token) apagada. Intocados: emulador `emulator-5554` e os containers alheios (`wattflow-f5d-pg` em 55432 segue de pé).
