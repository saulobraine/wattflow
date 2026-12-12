# F8I — Smoke E2E M6 (E2EGuardian)

- Device: `emulator-5554` (pré-existente, intocado), APK `assembleDevDebug` atual, branch `feat/android-native` confirmada, sem código e sem commits.
- Ambiente pelo runbook: gate §1 `host=127.0.0.1 port=55450 db=wattflow_f8i_test allowlist=True porta_livre=True`; Postgres descartável `wattflow-f8i-pg` (55450), schema via `prisma migrate diff` → SQL → `psql ON_ERROR_STOP` (nunca `db push`); backend dev em 3000 (`DISABLE_LOCAL_CRON=true`, `ALLOW_PUBLIC_REGISTRATION=true`, chave de criptografia aleatória 32B só no processo). Conta sintética `f8i-synthetic@example.test` com senha conhecida (P1), depois e-mail trocado para `f8i-novo@example.test` (S2) e senha trocada (S3, P2). Segredos só fictícios; segredo TOTP exibido em tela ficou só em `%TEMP%` (apagado no teardown; nenhum screenshot o contém — guarda por bounds verificada em runtime) e **não** está neste doc nem na evidência (varredura inclui o valor: 0 hits).
- **Desvio de ambiente documentado (restart):** o bucket do limiter de `/api/auth/2fa` (8/usuário/15 min compartilhado por SETUP+VERIFY+DISABLE, `2fa.ts:42`) esgotou no meio do S4 (amplificação ×4 dos 401, abaixo) → 429 persistente. Recuperação: reinício do processo do backend descartável no meio da missão (buckets em memória resetam; `AUTH_SECRET` reutilizado preservou os JWT — a sessão do app sobreviveu via refresh; a `ENCRYPTION_KEY` foi rotacionada, deixando indecifrável o segredo EcoFlow fictício semeado no S8 — já registrado como PASS antes do restart e sem uso nas pernadas seguintes). Tallies separados em `backend-out.log` (pré-restart) e `backend-out2.log` (pós-restart) em [smoke-m6-evidence/counts.txt](/projetos/wattflow/docs/android-native/smoke-m6-evidence/counts.txt); linhas por rota em [backend-relevant-lines.txt](/projetos/wattflow/docs/android-native/smoke-m6-evidence/backend-relevant-lines.txt). Screenshots em `smoke-m6-evidence/` (10 PNGs; varredura Bearer/token/segredo-TOTP: **0 hits**).
- **Fase A:** reverse direto `3000` (S1–S6, S8). **Fase B:** proxy do repo `success` na 3001 (S7 + regressão), reverse `3000→3001`.

## Placar

| Cenário | Veredito |
|---|---|
| S1 perfil/nome | **PASS** |
| S2 trocar e-mail (a/b/c) | **PASS** (notas de sessão/amplificação) |
| S3 trocar senha | **PASS** |
| S4 ciclo 2FA | **PASS com ressalva nomeada** (SetupReady perdido em falha de VERIFY) |
| S5 sessões | **PASS com desvios documentados** |
| S6 sincronizar agora | **PASS** |
| S7 AC em LIVE via proxy | **PASS com limitação de instrumentação** (poll não contável) |
| S8 AdvancedDto default no fio | **PASS** |
| Regressão (dashboard/stats/logout) | **PASS** |

## Detalhes e oráculos (tallies do backend descartável, por ação)

### S1 — PASS
Perfil mostra nome/e-mail/2FA-off da conta sintética. Editar só o nome → Salvar = **1 PATCH** `/api/auth/profile` **200** (Δ=1), GET reflete `F8I Synthetic Editada`, e-mail intocado, snackbar "Dados salvos." Sem senha exigida (campos de senha vazios).

### S2 — PASS
(a) E-mail divergido sem senha → campo condicional "Senha atual para confirmar o novo email" aparece; Salvar → bloqueio nomeado "Trocar o email exige a senha atual." com **ΔPATCH=0**.
(b) Senha errada → visível **"Senha atual incorreta: Senha atual incorreta."** (corpo do servidor presente verbatim, com prefixo duplicado cosmético), sessão intacta no Perfil (retry possível). Na pernada, 4× PATCH 401 no tally (amplificação de retry do `TokenAuthenticator` sobre 401 — mesmo padrão em VERIFY/DISABLE; 400 não amplifica).
(c) Senha certa → **1 PATCH 200**; GET profile com o novo e-mail (token antigo 401 após `tokenVersion++`, conforme freeze; relogin API com novo e-mail 200). Observação: a sessão do app **encerra na sequência** (refresh pós tokenVersion++ → login); relogin no app com o novo e-mail funcionou. "Dados salvos." exibido antes da queda.

### S3 — PASS
Nova curta (6): validação local "A nova senha precisa de pelo menos 12 caracteres." + checklist `(atual: 6)`, **0 POST** change-password. Atual errada + nova válida (18): **1 POST 400**, inline "A senha atual digitada está incorreta.", campos limpos, sessão intacta no Perfil. Atual certa + nova válida: **1 POST 200**; aviso exibido ("Senha alterada | Sua senha foi alterada com sucesso. Entre novamente com a nova senha. | Entrar novamente") e transição ao login observada sem toque efetivo no botão (auto-avanço em segundos — registrado como observado). Force-stop + relaunch **permanece no login**; login com a **nova** senha → Dashboard (login 200).

### S4 — PASS com ressalva nomeada (SetupReady)
(a) SETUP: segredo textual + QR (bitmap e fallback `otpauth://`) visíveis; POST 200. (Screenshot omitido de propósito: segredo em tela.)
(b) VERIFY senha errada (código 000000): visível **"Senha atual incorreta."** (corpo do servidor), tally 401 (×4 amplificado), **sessão intacta no Perfil — núcleo B-1 PASS**; porém **SetupReady NÃO é preservado**: ao dispensar o aviso, a seção volta a Idle ("Ativar 2FA") e exige novo SETUP (novo segredo). FAIL nomeado **desta cláusula** apenas.
(c) VERIFY código errado (senha certa): **1 POST 400**, "Código de autenticação incorreto, expirado ou já utilizado.", sessão intacta; setup descartado de novo (mesma cláusula).
(d) VERIFY código correto (RFC 6238 calculado no harness a partir do segredo exibido; vetor RFC validado após corrigir overflow de byte do harness): **1 POST 200**, perfil "Status: ativa para esta conta.", **sem logout**.
(e) Logout do aparelho → login senha → **prompt TOTP** ("Verificação em duas etapas (2FA)") → código → **login-2fa 200** → Dashboard.
(f) DISABLE senha errada: diálogo nomeado ("Desativar o 2FA? … volta a aceitar entrada só com a senha"), 401 "Senha atual incorreta." (×4), segue ativa. DISABLE certa confirmada: **1 POST 200**, "Status: desativada." + botão Ativar de volta.
Rate-limit: o bucket compartilhado 8/15min esgotou após as falhas (b/c + amplificações) → 429 "Muitas tentativas…" (recuperado via restart do descartável, desvio acima); pós-restart: 2fa 200×3 (SETUP final, VERIFY ok, DISABLE ok) + 401×4 (DISABLE errada).

### S5 — PASS com desvios documentados
Lista legível (UA · IP · desde/visto pt-BR); sessão atual selada **"Esta sessão (atual)"** (okhttp) **sem botão de revogar** (texto do selo difere do literal da missão, substância igual). Estado inicial real tinha 12 sessões (sondas/logins da missão acumulam; cada login API cria sessão) — para reproduzir a base literal, usei o próprio botão "Encerrar outras sessões" (1 DELETE all 200; lista volta a só a atual). Registro do desvio: o wipe preserva famílias mobile "best-effort" (freeze F8A), restou uma sessão curl extra — a contagem literal "2" foi aproximada (GET final = **2**: atual + curl). Revogar a outra **com confirmação nomeada** ("Encerrar a sessão curl/8.22.0 (127.0.0.1)?") = **1 DELETE 200**, linha some. Cancelar confirmação numa segunda = **0 DELETE**, linha permanece. 404/501 **N/A** (não forçados sem adulterar o registry; prova JVM/F8D).

### S6 — PASS
"Sincronizar agora" = **exatamente 1 POST** `/api/sync` → **200**; UI mostra o detalhe do servidor **"Nenhuma configuração ativa foi cadastrada no banco de dados."** (honesto no descartável, sem sucesso fingido) e o botão volta ao estado habilitado (sem spinner eterno).

### S7 — PASS com limitação de instrumentação
Fase B (proxy `success`): Dashboard LIVE (fixture: 72%, 620 W, "Ao Vivo"). AC LIGAR com palavra tipada ("Digite LIGAR…") = **1 controle** no log do proxy (`Controle sintético #1: ECOFLOW_ON (success)` — contador do fixture, zero duplicado). Readback: **"Comando sintético confirmado: ECOFLOW_ON."** estável (t+3s e t+7s), nunca preso em aguardando nem falso-confirmado no `failure`. **Limitação:** o tally `dashboard-status` +1 do `pollNow` (R-M2-5) **não é observável no fio** — o fixture serve `/api/dashboard-status` sinteticamente sem logar requests (`android-proxy.mjs:270` `dashboard()`; só `control()` loga, `:192`) e o backend não recebe a rota nesta fase. Prova substituta: readback Confirmado em runtime + CT JVM do F8E (`pollNow` +1, confirmação só com SSE novo). Recomendação: logar contagem de `dashboard-status` no fixture para missões futuras.

### S8 — PASS (R-M5-1 em runtime)
Seed via API: `peakStartTime="18:00"` persistido (GET confere; POST precisou do trio EcoFlow fictício porque o cadastro padrão estava vazio — 400 inicial nomeado registrado). No app (Automações → Tarifa dinâmica → "Início da ponta"): recolocar **"17:30"** (default do DTO) e salvar = **1 POST** `/api/automations` **200**; GET settings seguinte mostra **`peakStartTime="17:30"` persistido** (antes do F8B ficaria "18:00" — a omissão do fio). Campo acionável nesta fatia (sem N/A).

### Regressão — PASS
Dashboard abre nos dois modos (direto: fonte honesta/nulls "—"; LIVE fixture: valores sintéticos), Estatísticas abre (direto e via proxy), navegação voltar sem travar, logout do dispositivo limpo ao final (Δ+1 `logout-device` 200 → login).

## Achados transversais (para ApexDev/Sentinel decidirem)
1. **SetupReady descartado em qualquer falha de VERIFY** (local ou servidor): volta a Idle e exige novo SETUP (novo segredo). Sessão sempre intacta (B-1 ok). Sugestão: preservar SetupReady no estado Failed do VM.
2. **Amplificação ×4 em respostas 401** (PATCH profile, VERIFY, DISABLE): cada toque vira 4 POSTs no tally — queima o budget do limiter (2FA: 8/15min compartilhado) e pode virar 429 em uso real com retries do usuário. Revisar o loop do `TokenAuthenticator` para 401-que-é-erro-de-credencial (heurística por `message`/rota?).
3. **S2b prefixo duplicado**: "Senha atual incorreta: Senha atual incorreta." (título = corpo). Cosmético.
4. **Fixture sem log de `dashboard-status`**: impede provar `pollNow` no fio (S7) — logar a rota no proxy em fatia futura.

## Teardown (verificado)
Proxy parado pelo pidfile; backend parado pelo pidfile (pós-restart: 30160) + filho `next-server` (cmdline conferida), portas 3000/3001 livres; `adb reverse --remove tcp:3000` conferido vazio; container `wattflow-f8i-pg` e volume `wattflow_f8i_pgdata` removidos, porta 55450 livre; pasta temporária da evidência (tokens, segredo TOTP, dumps, senhas de requisição) apagada. Intocados: emulador `emulator-5554` e containers alheios (`wattflow-f5d-pg` em 55432 segue de pé).
