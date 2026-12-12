# F7I — Smoke E2E M5 (E2EGuardian)

- Device: `emulator-5554` (AVD pré-existente, intocado no teardown), APK M5 dev-debug.
- Backend descartável próprio (`wattflow-f7i-pg`, loopback `127.0.0.1:55447`, schema via `prisma migrate diff` → SQL → `psql`; `ENCRYPTION_KEY` aleatória de 32 bytes), reverse direto `3000→3000`, conta sintética `f7i-synthetic@example.test` **sem linha de configuração** no início. Nenhuma credencial/produção real envolvida; chaves EcoFlow/Telegram usadas são fictícias de teste.
- Oráculos: contagens do log do backend descartável + GETs diretos + dumps de UI. Contagens completas em [smoke-m5-evidence/counts.txt](/projetos/wattflow/docs/android-native/smoke-m5-evidence/counts.txt); linhas por rota em [backend-relevant-lines.txt](/projetos/wattflow/docs/android-native/smoke-m5-evidence/backend-relevant-lines.txt). Screenshots em `smoke-m5-evidence/` (varredura Bearer/token: **0 hits**).

## Placar

| Cenário | Veredito |
|---|---|
| S1 wizard não-configurado + cancelar sem persistir | **PASS** |
| S2 discover sem auto-seleção (sem creds e fictícias) | **PASS** |
| S3a criar mascarado/versionado (confirmação nomeada, double-tap) | **PASS** |
| S3b editar serial com secret vazio preservado | **PASS** |
| S4 conflito 409 + Recarregar com valores externos | **PASS** |
| S5 test-notification (exatamente 1 POST, erro visível) | **PASS** |
| S6 devices/health honestos | **PASS com ressalva** (seção presa em "Carregando…") |
| S7 cargas: toggle em lote / duplicada / excluir | **FAIL** (toggle) — duplicada e excluir PASS |
| S8 regressão dashboard/stats/logout/relaunch | **PASS** |

**Veredito geral: REPROVADO no S7 (toggle).** Demais cenários aprovados; nenhuma correção de código feita nesta missão (evidência + hipótese apenas).

## Detalhes e oráculos

### S1 — PASS
Conta sem config → wizard de 3 passos visível ao abrir Ajustes; Cancelar no passo 1 volta ao Dashboard; reabrir mostra o wizard de novo; **0 POST `/api/settings`** (tally final: nenhuma criação antes do S3).

### S2 — PASS
Discover sem credenciais → erro 400 tipado visível ("Credenciais… ausentes"), nenhuma pré-seleção. Discover com credenciais fictícias → erro tipado visível ("accessKey is invalid", via EcoFlow com chave inventada), **0 POST `/api/settings`**; tally: `POST /api/devices/discover 400 ×2`.

### S3a — PASS
Confirmação nomeada exibe o serial mascarado ("controlar Estação · SN ••••-001"); double-tap em Salvar = **exatamente 1 POST** de criação; GET `/api/settings` seguinte: `hasEcoflowAccessSecret=true` (mascarado, segredo nunca em texto claro nos dumps). Tally: `POST /api/settings 200` inclui esta criação.

### S3b — PASS
Edição serial com campo de segredo vazio → diálogo "Trocar de estação?" → "Salvar e controlar" → **1 POST versionado 200**; `hasEcoflowAccessSecret=true` mantido, serial atualizado (`EF-F7I-FAKE-002`).

### S4 — PASS
POST externo (curl) sobe a versão do servidor (`2026-12-09T15:17:10.607Z`); salvar no app → **409** com card de conflito mostrando a versão do servidor, edição local intacta. "Recarregar" (com confirmação de descarte) → valores externos (`F7I-EXT-KEY-999`/`EXT-CHAT-999`), **zero overwrite** (nenhum POST novo no reload). Tally: `POST /api/settings 200 ×3` (criação S3a, edição S3b, externo S4) + `409 ×1` (save do app).

### S5 — PASS
"Testar Telegram" = **exatamente 1 POST `/api/test-notification`**; sem Bot Token/Chat ID a UI mostra "Preencha o Bot Token e o Chat ID…" (tally: `POST /api/test-notification 400 ×1`, pré-requisito). O caminho `200 success:false` (falha de entrega com token fictício) não foi exercitado via app nesta missão.

### S6 — PASS com ressalva
Devices/health honestos: "sem handshake registrado", valores null como "—". Backend: `GET /api/battery/health 404 ×2` (pré-config) → `200 ×3` (pós-config). **Ressalva:** a seção de saúde fica presa em "Carregando saúde da bateria…" desde o fetch pré-config (404) até o "Recarregar saúde" manual — reproduz também ao reentrar na tela de Ajustes. Hipótese: estado de loading do VM não é resetado no erro 404 inicial (stale loading).

### S7 — FAIL (toggle) / PASS (duplicada, excluir)
- **Toggle via UI: FAIL determinístico (2 tentativas).** Cada toque no switch dispara exatamente 1 POST `/api/appliances`, mas o backend responde **400 "Nome do aparelho é obrigatório."** e os totais não mudam. Causa raiz localizada: o discriminador do handler tenta lote → individual → create ([appliances.ts:197](/projetos/wattflow/src/pages/api/appliances.ts:197)); o schema em lote exige o campo `action: "toggleSimulation"` ([apiSchemas.ts:571](/projetos/wattflow/src/infrastructure/security/apiSchemas.ts:571)), ausente do DTO em lote enviado pelo app (`{applianceIds, isActive}`) → o lote é rejeitado, cai no ramo create e falha na validação de `name`. Prova direta (curl, formato individual `{applianceId, isActiveInSimulation:true}`) → **200**, totais sobem (100 W) e `formattedSimulatedRuntime` servidor = `16h 23m`: o backend sabe alternar; o contrato lote app↔backend está desencontrado **no literal `action`**.
- **Duplicada: PASS com ressalva.** Adicionar carga com nome existente ("Geladeira Inverter") → ΔPOST=1 → backend **409** (tally `POST /api/appliances 409 ×1`), GET seguinte mantém 6 itens. A mensagem de erro na UI não foi confirmada nos dumps (nenhum snackbar capturado na janela de observação; screenshot `s7-duplicate-409.png` preservado).
- **Excluir-cancelar: PASS.** Diálogo "Excluir carga?" → Cancelar → **ΔDELETE=0**.
- **Excluir-confirmar: PASS.** Confirmar → **ΔDELETE=1** (`DELETE /api/appliances 200 ×1`), GET seguinte = 5 itens (Geladeira fora no servidor e na tela recarregada).
- Rótulo do simulador presente ("Parâmetro do simulador | 80% | Totais calculados no servidor…"); runtime formatado do servidor lido via GET (acima).

### S8 — PASS
Dashboard renderiza (Painel de Energia, "Ao Vivo", nulls como "—"); Estatísticas abre com 1 GET history (24h) e o chip **"30 dias" = exatamente +1 GET** (`history?range=30d ×1`), heading "Resumo — 30 dias"; "Sair da conta" (sem diálogo) → tela de login; force-stop + relaunch **permanece no login** (sessão limpa; tally `POST /api/auth/logout-device 200 ×1`).

## Hipóteses / encaminhamento (sem correção nesta missão)
1. **Toggle (bloqueante):** alinhar o contrato de lote — adicionar `action="toggleSimulation"` ao DTO do app ou remover o literal obrigatório de `applianceBatchToggleSchema` (a especificação F7C/descrições do lote falam em `{applianceIds,isActive}`). Decisão ApexDev/Sentinel; reexecutar apenas o subitem toggle do S7 após o fix.
2. **S6:** resetar o estado de loading da saúde no erro (404 pré-config) ou disparar refetch ao entrar na tela.
3. **S7-duplicada (observação):** confirmar a visibilidade da mensagem 409 na UI (snackbar pode ter expirado antes do dump).

## Teardown (verificado)
Backend morto pelo pidfile + filho `next-server` (cmdline conferida), porta 3000 livre; `adb reverse tcp:3000` removido; container `wattflow-f7i-pg` e volume `wattflow_f7i_pgdata` removidos, porta 55447 livre; diretório temporário de evidência (com token) apagado. Intocados: emulador `emulator-5554` e o container de outra fatia `wattflow-f5d-pg` (55432).
