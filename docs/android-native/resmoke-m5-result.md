# F7N — Re-smoke M5 (E2EGuardian)

- Device: `emulator-5554` (pré-existente, intocado), APK `assembleDevDebug` atual (F7J+F7L), branch `feat/android-native` confirmada, sem mudanças de código e sem commits.
- Ambiente pelo runbook (`docs/android-native/runbook-smoke-descartavel.md`): gate §1 `host=127.0.0.1 port=55448 db=wattflow_f7n_test allowlist=True porta_livre=True`; Postgres descartável `wattflow-f7n-pg` (55448), schema via `prisma migrate diff` → SQL → `psql ON_ERROR_STOP` (nunca `db push`); `ENCRYPTION_KEY` aleatória de 32B só no processo descartável; backend dev em 3000 com `DISABLE_LOCAL_CRON=true`/`ALLOW_PUBLIC_REGISTRATION=true`; reverse direto `3000→3000`; conta sintética `f7n-synthetic@example.test` — o registro cria uma linha de configuração padrão, removida no banco descartável (GET settings 200 sem `data`) para o estado pré-config do R6. Segredos usados são fictícios de teste.
- Oráculos: contagens do log do backend descartável + GETs diretos + dumps de UI. Contagens em [resmoke-m5-evidence/counts.txt](/projetos/wattflow/docs/android-native/resmoke-m5-evidence/counts.txt); linhas por rota em [backend-relevant-lines.txt](/projetos/wattflow/docs/android-native/resmoke-m5-evidence/backend-relevant-lines.txt); screenshots dos momentos-chave em `resmoke-m5-evidence/` (varredura Bearer/token: **0 hits**).

## Placar

| Subitem | Veredito |
|---|---|
| R7-toggle em lote no fio (o que reprovou no F7I) | **PASS** |
| R6-saúde (sai do Loading sozinha; recarrega ao reentrar) | **PASS com ressalva de superfície** (ver abaixo) |
| R7-duplicada 409 com mensagem visível | **FAIL nomeado (visibilidade)** — backend correto |
| Regressão rápida (dashboard honesto, 3 seções, voltar) | **PASS** |

## Detalhes e oráculos

### R7-toggle — PASS
Base (GET): 6 aparelhos, `totalSimulatedWatts=0`, Geladeira Inverter 100 W inativa. Toque no switch: **exatamente 1 POST** `/api/appliances` → **200** (Δ=1); GET seguinte: `total=100 W` (ΔW = +100, coerente com o aparelho), `formattedSimulatedRuntime=16h 23m`, aparelho ativo; a tela recarrega no mesmo turno ("Carga marcada 100 W", "Autonomia estimada 16h 23m") sem ação manual. Segundo toque: +1 POST → **200**, GET reverte (`total=0`, `0m`, inativo) e a tela volta a "0 W / 0m". Tally final da missão: `POST /api/appliances 200 ×2`, **`400 ×0`** — zero ocorrências da assinatura da queda no ramo create ("Nome do aparelho é obrigatório.") que reprovou o F7I. O fix F7J (`action:"toggleSimulation"` no fio) está provado em runtime.

### R6-saúde — PASS com ressalva de superfície
- **Pernada pré-config (fio exato, superfície distinta):** conta sem configuração → abrir Ajustes dispara **1 GET** `/api/battery/health` → **404** (contagem da missão exata: 1 pré-config). Ressalva: a superfície pré-config é o wizard em tela cheia (11 textos, nenhum nó da seção de saúde) — a seção não é alcançável antes da configuração, logo a transição "Loading → estado nomeado" não tem superfície observável nesta pernada; o que se comprova é o disparo único do fetch e o 404 nomeado no backend.
- **Pernada de reentrada (o bug do F7I não reproduz):** configuração criada via seed API (POST settings único 200, valores fictícios) → sair para o Dashboard e **reentrar** em Ajustes: +1 GET health (total da missão: **1×404 + 1×200**, o esperado). Rolando até a seção de Dispositivos **sem tocar em "Recarregar saúde"**, ela já está em `Ready`: "sem handshake registrado", nulos como "—" (temperaturas), valores presentes (SOH 100%, ciclos) e **nenhum "Carregando…"** na árvore. Ou seja: sai do Loading sozinha e recarrega ao reentrar, sem botão manual.

### R7-duplicada (visibilidade) — FAIL nomeado deste subitem
Adicionar "Geladeira Inverter" (nome existente, 100 W) → ΔPOST=1 → backend **409** `duplicate_appliance_name`, GET seguinte mantém 6 itens (mérito do servidor correto). Porém, nos dumps **imediatos** após o toque (t0 e t+2 s, 33 textos cada, busca textual completa), **nenhum texto de erro** aparece — sem snackbar, sem erro inline, formulário retido em silêncio. Pelo critério da missão, FAIL nomeado **deste subitem** (não contamina toggle/regressão): o 409 não é comunicado ao usuário na UI de Cargas. Hipótese: o `mutationError` do create não é elevado a snackbar/erro de campo nesta tela.

### Regressão rápida — PASS
Ajustes exibe as três seções na mesma passada (Economia/CAPEX "Salvar economia", Dispositivos/histórico de saúde "Recarregar saúde da bateria"/"Handshake EcoFlow", "Abrir cargas e simulador"); voltar Cargas→Ajustes→Dashboard sem travar. Dashboard com fonte honesta: "FONTE NÃO CONFIRMADA", nulos "—", "Sem leituras ainda…". Observação pré-existente (já vista no F7I-S8, fora do critério): o card "Sua estação ainda não foi configurada" persiste no Dashboard mesmo após o seed da configuração — o estado de configuração do Dashboard não é refrescado ao entrar.

## Teardown (verificado)
Backend parado pelo pidfile + filho `next-server` (cmdline conferida), porta 3000 livre; `adb reverse --remove tcp:3000` conferido vazio; container `wattflow-f7n-pg` e volume `wattflow_f7n_pgdata` removidos, porta 55448 livre; pasta temporária da evidência (com token) apagada. Intocados: emulador `emulator-5554` e os containers alheios (`wattflow-f5d-pg` em 55432 segue de pé).
