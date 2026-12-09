# Preparação do smoke M1 — app Android nativo somente-leitura (E2EGuardian)

**Status: PREPARAÇÃO — nada foi executado.** Este documento é o roteiro exato e ordenado para rodar o smoke do M1 **quando o APK nativo existir** e quando a janela do backend estiver congelada (o backend está sendo alterado em paralelo por outra fatia; registrar o commit do backend no dia da execução, passo 1.1). Nenhum servidor foi subido, nenhum `adb` foi rodado e nenhum código foi tocado na preparação desta instrução.

Fontes: `android/README.md` (build debug `:20-33`, backend local `:35-39`, proxy de fixtures `:41-49`), `e2e/fixtures/android-proxy.mjs`, `docker-compose.yml`, `docs/android-native/plano-qa-certifier.md` (marco (c) MVP `:115-123`, Apêndice A `:285-290`) e nomes de variáveis de `.env.example` (somente nomes; os valores do `.env.example` são placeholders de produção e **não** devem ser copiados).

Regras de segurança (valem para a execução futura):

- Nunca ler a nota "Credenciais EcoFlow (PROD)", nunca usar o `.env` real, nunca chamar a API real da EcoFlow nem serviços de produção. O smoke inteiro é loopback + fixtures (`android/README.md:45`).
- Nenhuma evidência pode conter: URL completa com senha, cookies de sessão, segredo TOTP, senhas ou tokens. Os arquivos temporários com esses valores ficam só em `%TEMP%` e são apagados no teardown (seção 6).
- Organização de terminais da execução: **Terminal A** = backend Next (fica em foreground), **Terminal B** = proxy de fixtures (foreground), **Terminal C** = comandos (`curl`, `docker`, `adb`, `emulator`). Todos em PowerShell, a partir da raiz do repo, salvo indicação contrária.

## 0. Gates de entrada (STOP conditions — antes de qualquer cenário)

Não começar se qualquer item falhar; registrar o motivo como **BLOCKED**, nunca como PASS.

| Gate | Verificação exata | PASS | FAIL/BLOCKED |
|---|---|---|---|
| G0.1 APK nativo existe | `Test-Path $Apk` com o caminho do build M1; registrar tamanho e, se `aapt2` estiver no PATH, `aapt2 dump badging $Apk` filtrando `package:` e `launchable-activity:` para preencher `$Pkg`/`$Activity` (padrão de inspeção de recursos já usado no repo em `android/README.md:61`) | Arquivo presente; package/activity anotados no evidence log | APK ausente → aguardar a fatia do app; não improvisar com o APK TWA (`android/app/...` é outro app, `android/README.md:3`) |
| G0.2 Transporte de sessão do APK = cookie | Confirmar com a fatia do app qual transporte o M1 usa. O proxy só encaminha o header `cookie` (`android-proxy.mjs:65`) e autentica as rotas-fixture lendo `request.headers.cookie` em `GET /api/auth/me` do upstream (`android-proxy.mjs:83-88`). A decisão Bearer × cookie está pendente no plano (`plano-qa-certifier.md:326`) | M1 envia cookie `wattflow_session` nas chamadas — proxy enxerga a sessão | M1 usa Bearer → **BLOCKED**: as rotas-fixture responderão 401 "Usuário não autenticado." (`android-proxy.mjs:250`). Escalar para estender o proxy (fatia paralela); não contornar desligando autenticação |
| G0.3 AVD `televault` disponível | `emulator -avd televault` sobe; `adb shell getprop sys.boot_completed` retorna `1`; anotar `adb shell getprop ro.build.version.sdk` (esperado: 35 ou 36, conforme a imagem da AVD) e o SERIAL de `adb devices` (estado `device`, nunca `unauthorized`/`offline`) | Boot completo, API anotada | AVD ausente não completa o boot → BLOCKED |
| G0.4 Portas livres no host | `Get-NetTCPConnection -State Listen` filtrado para 3000, 3001, 55432: nenhum listener antes de começar | Portas livres | Porta ocupada → identificar o dono; jamais matar processo alheio nem reutilizar servidor pré-existente (a suíte web reutiliza com `reuseExistingServer` em `playwright.config.ts:28` — o smoke M1 não pode) |

## 1. Backend descartável em loopback até `GET /api/health` 200

Referência normativa: `android/README.md:31` e `:37` (checkout descartável, PostgreSQL de teste, segredos próprios de teste, `ALLOW_PUBLIC_REGISTRATION=true`, `DISABLE_LOCAL_CRON=true`, `prisma:push` somente com a URL de teste confirmada). Variáveis referenciadas **somente por nome** (`.env.example`): `DATABASE_URL` (`:20`), `DIRECT_URL` (`:21`), `AUTH_SECRET` (`:24`), `ENCRYPTION_KEY` (`:27`), `CRON_SECRET_TOKEN` (`:30`), `POSTGRES_USER` (`:15`), `POSTGRES_PASSWORD` (`:16`), `POSTGRES_DB` (`:17`), `ALLOW_PUBLIC_REGISTRATION` (`:42`), `DISABLE_LOCAL_CRON` (`:45`).

### 1.1 Registrar o backend sob teste (Terminal C)

```powershell
git rev-parse --short HEAD   # anotar no evidence log: é o commit que o smoke certifica
New-Item -ItemType Directory -Force "$env:TEMP\wattflow-m1-evidence" | Out-Null
```

### 1.2 Banco de teste isolado (somente o PostgreSQL do compose, instância descartável própria)

O `docker-compose.yml` do repo **não** deve ser subido inteiro para este smoke: o serviço `app` expõe a porta 3050 no host (`docker-compose.yml:69`), o `cron-scheduler` dispara o stream MQTT ao subir (`docker-compose.yml:129`), e o volume padrão `wattflow_postgres_data` (`docker-compose.yml:148-149`) é o volume persistente do projeto — não é descartável. O smoke usa **apenas o PostgreSQL 16** (mesma imagem do serviço `postgres`, `docker-compose.yml:6`), numa instância separada, com volume próprio descartável e porta só em loopback (o compose já prevê esse padrão como comentário em `docker-compose.yml:27-28`).

```powershell
# Terminal C — credencial efêmera do banco de teste (fica só na sessão; nunca imprimir)
$M1_PG_USER = 'wattflow_m1'
$M1_PG_DB   = 'wattflow_m1_test'
$M1_PG_PASSWORD = node -e "process.stdout.write(require('crypto').randomBytes(18).toString('hex'))"
docker rm -f wattflow-m1-pg 2>$null   # limpeza defensiva de run anterior; ignorar erro se não existir
docker run -d --name wattflow-m1-pg `
  -e "POSTGRES_USER=$M1_PG_USER" -e "POSTGRES_PASSWORD=$M1_PG_PASSWORD" -e "POSTGRES_DB=$M1_PG_DB" `
  -p 127.0.0.1:55432:5432 `
  -v wattflow_m1_pgdata:/var/lib/postgresql/data `
  postgres:16-alpine
# Aguardar o Postgres aceitar conexões (mesmo probe do healthcheck do compose, docker-compose.yml:32)
for ($i=0; $i -lt 30; $i++) { docker exec wattflow-m1-pg pg_isready -U $M1_PG_USER -d $M1_PG_DB *> $null; if ($LASTEXITCODE -eq 0) { break }; Start-Sleep 2 }
docker exec wattflow-m1-pg pg_isready -U $M1_PG_USER -d $M1_PG_DB   # esperado: "... accepting connections"
```

### 1.3 Variáveis do backend de teste e GATE DE CONFIRMAÇÃO do banco (Terminal A, antes de qualquer comando do repo)

```powershell
# Terminal A — gerar segredos de teste da sessão (formatos exigidos pelos nomes em .env.example)
$env:ENCRYPTION_KEY     = node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))"  # 64 hex = 32 bytes (android/README.md:37)
$env:AUTH_SECRET        = node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))"  # 64 hex (.env.example:23-24)
$env:CRON_SECRET_TOKEN  = node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))"  # >= 32 chars (.env.example:29-30)
$env:DATABASE_URL       = "postgresql://${M1_PG_USER}:${M1_PG_PASSWORD}@127.0.0.1:55432/${M1_PG_DB}?schema=public"
$env:DIRECT_URL         = $env:DATABASE_URL
$env:ALLOW_PUBLIC_REGISTRATION = 'true'   # .env.example:42 (padrão de produção é false; o smoke exige true, android/README.md:31)
$env:DISABLE_LOCAL_CRON        = 'true'   # .env.example:45 (android/README.md:31,39 — sem coleta/MQTT local)
# NÃO definir NODE_ENV=production: o .env.example:6 é do VPS; o smoke roda `next dev` (android/README.md:37).

# GATE: imprimir SOMENTE esquema/host/porta/banco (nunca a URL completa) e conferir antes do prisma:push
node -e "const u=new URL(process.env.DATABASE_URL); console.log(u.protocol, u.hostname, u.port, u.pathname)"
# Esperado na saída, exatamente: postgresql: 127.0.0.1 55432 /wattflow_m1_test
```

**STOP:** só prosseguir se a saída do gate mostrar host `127.0.0.1`, porta `55432` e banco `wattflow_m1_test`. Qualquer outro valor = banco errado → abortar este passo sem rodar `prisma:push` (`android/README.md:31`). Salvar apenas a saída redigida do gate no evidence log.

### 1.4 Schema no banco descartável e subida do backend (Terminal A)

```powershell
# Terminal A (somente após o gate 1.3)
if (-not (Test-Path 'node_modules')) { npm ci }        # android/README.md:37
npm run prisma:push                                    # somente com a URL de teste confirmada (android/README.md:31)
npm run dev -- -H 127.0.0.1 -p 3000                    # foreground; base do proxy (android-proxy.mjs:4)
```

### 1.5 Gate de saúde (Terminal C, com o backend compilando em A)

```powershell
# Terminal C — repetir até 200 (a primeira resposta compila a rota; tolerar até ~120s)
for ($i=0; $i -lt 60; $i++) {
  $code = curl.exe -s -o "$env:TEMP\wattflow-m1-evidence\health.json" -w "%{http_code}" http://127.0.0.1:3000/api/health
  if ($code -eq '200') { break }; Start-Sleep 2
}
Write-Output "HTTP=$code"; Get-Content "$env:TEMP\wattflow-m1-evidence\health.json"
# PASS: HTTP=200 e corpo com status: healthy (android/README.md:37). FAIL: qualquer outro desfecho após o loop.
```

## 2. Conta sintética, proxy de fixtures (3001), `adb reverse` e AVD

### 2.1 Conta sintética no banco descartável (Terminal C)

Registro via API para ter oráculo determinístico (201), seguido de login pela UI do app no cenário M1-01. Os valores abaixo são **sintéticos e descartáveis** (banco `wattflow_m1_test`); o cookie fica só no `%TEMP%` e é apagado no teardown.

```powershell
$M1_EMAIL = 'm1.smoke@wattflow.local'
$M1_PASSWORD = 'StrongM1Smoke!123'
$body = @{ email=$M1_EMAIL; password=$M1_PASSWORD; fullName='M1 Smoke Tester' } | ConvertTo-Json
$code = curl.exe -s -o "$env:TEMP\wattflow-m1-evidence\register.json" -w "%{http_code}" `
  -c "$env:TEMP\wattflow-m1-api-cookies.txt" -H 'Content-Type: application/json' `
  -H 'Origin: http://127.0.0.1:3000' --data-raw $body http://127.0.0.1:3000/api/auth/register
Write-Output "register HTTP=$code"   # PASS: 201. FAIL: qualquer outro código (2ª run sobre o mesmo banco: usar e-mail novo com sufixo)
```

### 2.2 Proxy de fixtures na 3001 (Terminal B)

```powershell
# Terminal B — modo success (padrão). NÃO usar failure/rate-limit no M1: esses modos só afetam controles,
# que são escopo M2 (android-proxy.mjs:8-11,184-195; android/README.md:49).
node e2e/fixtures/android-proxy.mjs
# Esperado no stdout: Smoke Android em http://127.0.0.1:3001 (success)   (android-proxy.mjs:277)
# Anotar o horário desse log na instrução = t0 da linha do tempo (a sequência começa no 1º stream da conta, android/README.md:47)
```

### 2.3 AVD `televault`, instalação e encaminhamento (Terminal C)

```powershell
emulator -avd televault   # em janela própria; aguardar boot completo antes de qualquer adb útil
adb wait-for-device
for ($i=0; $i -lt 60; $i++) { if ((adb shell getprop sys.boot_completed).Trim() -eq '1') { break }; Start-Sleep 2 }
adb shell getprop ro.build.version.sdk   # anotar: 35 ou 36
$SERIAL = (adb devices | Select-String "`tdevice$").Line.Split("`t")[0]
adb install -r $Apk
adb -s $SERIAL reverse tcp:3000 tcp:3001   # device:3000 -> host:3001 do proxy (android/README.md:43)
adb -s $SERIAL reverse --list             # salvar no evidence log (PASS: linha tcp:3000 -> tcp:3001)
adb -s $SERIAL shell am start -n "$Pkg/$Activity"
```

Pré-condição verificável do proxy antes do app: com a sessão da API em `m1-api-cookies.txt`, `GET http://127.0.0.1:3001/api/dashboard-status` deve responder 200 sintético (a rota-fixture autentica via upstream, `android-proxy.mjs:82-89`, e serve a baseline/fora-da-janela). Se responder 401 com cookie válido, o gate G0.2 falhou — parar e escalar.

## 3. Sequência de cenários M1 (somente-leitura) com oráculo observável

Convenção de oráculo: cada cenário tem (a) estado observável na UI do APK, (b) evidência de servidor/proxy quando aplicável e (c) critério PASS/FAIL fechado. "Screenshot" = `adb -s $SERIAL shell screencap -p /sdcard/m1-<cenario>.png` + `adb pull`, salvo em `%TEMP%\wattflow-m1-evidence\` com o nome indicado. Registrar o instante de cada transição relevante pelo relógio do host (proxy e backend são wall-clock: `android-proxy.mjs:92`). Nenhum cenário usa equipamento real; telemetria vem só do proxy (`android/README.md:45`).

Observação de ordem: o passo de TOTP (M1-02) termina com login concluído no dashboard, o que dispara o primeiro stream e inicia a linha do tempo do proxy (`android/README.md:47`). Por isso M1-03 manda **reiniciar o proxy** (reiniciar repõe a sequência, `android/README.md:49`) e reabrir o dashboard imediatamente — a baseline só é observável se o primeiro stream nascer com menos de ~2,5s de sequência (após 2,5s o proxy já serve a segunda amostra na abertura, `android-proxy.mjs:96,157`).

### M1-00 — Gate de saúde do backend (já executado na seção 1.5)

Objetivo: provar backend descartável íntegro antes de qualquer UI. Oráculo: `HTTP=200` + `status: healthy` (`android/README.md:37`). PASS/FAIL conforme 1.5. Sem este PASS, nenhum cenário seguinte roda.

### M1-01 — Login com senha chega ao dashboard

- Pré-condição: M1-00 PASS; conta sintética registrada (2.1, HTTP 201 salvo); proxy no ar em modo `success` (2.2) — nesta etapa o proxy ainda não precisa ter iniciado a timeline; sessão da API válida no upstream.
- Passos: abrir o APK (2.3) → asseverar tela de login → digitar e-mail/senha sintéticos → Entrar.
- Oráculo observável: (a) UI sai do login e exibe o dashboard (screenshot `m1-01-dashboard.png`); (b) `GET /api/auth/me` de conferência com o cookie da conta sintética via backend direto responde autenticado (comando do executor no Terminal C, saída redigida sem cookie no evidence log).
- PASS: dashboard visível após o toque de Entrar, sem erro na tela. FAIL: permanece no login com erro, crash, ou dashboard em branco/placeholder sem dados da fixture.

### M1-02 — TOTP: ativar, sessão não existe antes do código, código correto entra (e reuso é recusado)

Objetivo: cobrir o fluxo senha→TOTP do marco (c) (`plano-qa-certifier.md:117`), incluindo o oráculo "sem sessão antes do segundo fator".

- Pré-condição: conta sintética **sem** 2FA (estado pós-M1-01, antes de ativar); helper de geração de código TOTP **somente no `%TEMP%`** (o executor materializa um `.mjs` temporário com o mesmo algoritmo das specs web, `e2e/sec-etapa2.spec.ts:28-43`; nunca versionar segredo nem helper no repo). O segredo fica apenas em `%TEMP%\m1-totp-secret.txt`.
- Passos de setup (Terminal C, cliente API com cookie jar de 2.1):
  1. `POST /api/auth/2fa` com `{"action":"SETUP"}` + `Origin: http://127.0.0.1:3000` → salvar `data.secret` **apenas** no arquivo temporário (não imprimir no log de evidências).
  2. Gerar o código da janela anterior (helper com `Date.now()-30000`, mesmo expediente de `sec-etapa2.spec.ts:77`) e `POST /api/auth/2fa` com `{"action":"VERIFY_AND_ENABLE","token":"<codigo>","currentPassword":"<senha sintética>"}` → esperar HTTP 200.
  3. No APK: Sair (logout da UI) → relogar com e-mail/senha → **parar na tela de código**.
- Oráculo observável: (a) Passo 2 retorna 200 com `twoFactorEnabled` verdadeiro no corpo salvo (redigido); (b) após o login por senha no APK, a UI está na etapa de código e o dashboard **não** é alcançável (screenshot `m1-02-totp-step.png`); (c) conferência de servidor: uma consulta autenticada ao `GET /api/auth/me` **sem** completar o 2FA responde não autenticado (oráculo executado com o cliente API: login senha → resposta com `requiresTwoFactor` e nenhum cookie de sessão no jar — mesmo invariante de `sec-etapa2.spec.ts:112-117`); (d) digitar código errado uma vez → UI mantém na etapa com erro legível (screenshot `m1-02-totp-wrong.png`); (e) digitar o código correto da janela corrente → dashboard (screenshot `m1-02-dashboard.png`).
- PASS: (a)–(e) todos observados, nesta ordem. FAIL: dashboard antes do código, erro genérico/crash no código errado, ou código correto recusado dentro da janela corrente.
- Anti-replay (obrigatório no mesmo cenário, espelha `plano-qa-certifier.md:180`): após (e), Sair de novo → login senha → reusar **o mesmo código** do passo (e) → Esperado: recusado com erro claro e nenhuma sessão (conferência (c) repetida). PASS exige a recusa; FAIL se o reuso entrar.

### M1-03 — Dashboard SSE ao vivo: 95% / 1.400 W → 72% / 620 W

- Pré-condição: M1-02 PASS (sessão ativa); proxy **reiniciado** a menos de 2s (timeline zerada, conta como nova sequência ao primeiro stream); `adb reverse` ativo (2.3).
- Passos: reabrir/retornar ao dashboard do APK imediatamente após o restart do proxy (Terminal B) → observar sem tocar em nada por ~4s.
- Oráculo observável: duas amostras em ordem na UI — primeiro `95% / 1.400 W / 420 W` (baseline `live-telemetry.json:2-4`; screenshot `m1-03-baseline.png`), depois `72% / 620 W / 180 W` (segunda amostra aos 2,5s, `android-proxy.mjs:6,96`; screenshot `m1-03-second.png`), com indicador de tempo real aceso.
- PASS: as duas triplas aparecem em ordem, cada uma em screenshot distinto, sem ação do usuário entre elas. FAIL: só uma amostra observada (baseline perdida por abertura tardia → repetir o restart+reabertura uma vez; persistindo, FAIL), valores zerados/congelados, ou qualquer valor diferente das fixtures.

### M1-04 — Stream fecha e o app cai para polling: 48% / 240 W / 0 W

- Pré-condição: M1-03 PASS com timeline em curso (não reiniciar o proxy).
- Passos: **não tocar no app**; apenas observar entre o fechamento do stream inicial (6s após o primeiro stream, `android-proxy.mjs:160`) e o fim da janela de erro (13s, `android-proxy.mjs:93-96`). Conferir a UI a cada ~2s.
- Oráculo observável: o indicador sai do estado de tempo real para o estado de polling/atrasado **e** os valores passam a `48% / 240 W / 0 W com saída AC desligada` (amostra de fallback `android-proxy.mjs:94`; screenshot `m1-04-polling.png`), exatamente como roteirizado em `android/README.md:47` ("Nos 7 segundos seguintes, o polling deve mostrar 48% / 240 W / 0 W").
- PASS: transição LIVE→polling observada dentro da janela de 7s com a tripla de fallback exibida (não congelar em 72/620/180, não fabricar 95%). FAIL: valores congelados, tela em branco com erro cru, ou indicador ainda "tempo real" exibindo dado da janela de queda.

### M1-05 — Recuperação: 87% / 910 W e indicador de tempo real de volta

- Pré-condição: M1-04 PASS, timeline ≥ 13s (recuperação em `android-proxy.mjs:7,96`).
- Passos: continuar observando sem tocar no app por até 10s após a janela de queda; se necessário, forçar um novo stream saindo e voltando ao dashboard uma vez.
- Oráculo observável: valores `87% / 910 W / 360 W` **e** indicador de volta para tempo real, ambos na mesma tela (screenshot `m1-05-recovered.png`), conforme `android/README.md:47` ("o indicador deve voltar para tempo real").
- PASS: tripla de recuperação + selo de tempo real juntos. FAIL: valores recuperados com selo de polling preso, ou selo de tempo real sem os valores novos (dado velho como tempo real — o defeito que `plano-qa-certifier.md:62` manda não importar).

### M1-06 — (Bônus de sessão) Persistência após morte de processo

- Pré-condição: M1-05 PASS (sessão ativa, timeline já recuperada).
- Passos: `adb -s $SERIAL shell am force-stop $Pkg` → reabrir o APK pelo ícone/launch intent → observar 5s.
- Oráculo observável: app reabre autenticado no dashboard (sem tela de login), já em sequência recuperada (87/910/360 ou posterior do proxy). Screenshot `m1-06-reopened.png`.
- PASS: continua autenticado no dashboard. FAIL: volta ao login sem revogação (perda de sessão do marco (c), `plano-qa-certifier.md:120`) ou crash na reabertura. Registrar no evidence log o intervalo medido entre login (M1-02e) e este force-stop (a cautela documentada para a TWA em `android/README.md:89-91` não se presumir persistência imediata).

### M1-07 — Sessão revogada (401) devolve o app ao login sem toque do usuário

- Pré-condição: sessão ativa no APK (pós M1-05/M1-06); cliente API capaz de completar login+TOTP e deslogar (ou seja, o helper de M1-02 continua no `%TEMP%`).
- Passos (Terminal C, não tocar no APK durante o disparo):
  1. Cliente API: login senha → (resposta `requiresTwoFactor`) → `login-2fa` com código recém-gerado → sessão API válida; salvar a resposta de `GET /api/auth/me` (autenticado) como "antes".
  2. Cliente API: `POST /api/auth/logout` com `Origin: http://127.0.0.1:3000` → salvar código HTTP; repetir `GET /api/auth/me` com o mesmo jar → salvar como "depois".
  3. Observar o APK por até 2 ciclos de atualização (polling configurado do build; na ausência de valor documentado do build, teto de 30s).
- Oráculo observável: (a) servidor — "antes" autenticado e "depois" não autenticado/401 (revogação por `tokenVersion`, comportamento já provado para a web em `plano-qa-certifier.md:168`); (b) UI — o APK abandona o dashboard e volta à tela de login **sozinho** (screenshot `m1-07-back-to-login.png`), sem conectividade nova de stream com a sessão morta.
- PASS: (a) e (b) observados dentro do teto. FAIL: APK continua exibindo dashboard/"tempo real" após o teto, ou crash em vez de retorno ao login.

### M1-08 — 429 com `Retry-After` tratado sem loop de tentativas

Objetivo: provar que, sob rate limit, o app mostra espera clara e **não** entra em retry infinito. A fonte do 429 neste cenário é o rate limit de login do backend (brute force até 429, `plano-qa-certifier.md:180`) — **não** o modo `rate-limit` do proxy, que só afeta controles (`android-proxy.mjs:184-187`) e portanto não dispara em login/leitura.

- Pré-condição: APK na tela de login (pós M1-07); nenhuma sonda paralela via `curl`/`adb` ao endpoint de login durante o cenário (sonda paralela consumiria/contaminaria o contador do limitador).
- Passos: no APK, submeter a senha **errada** da conta sintética repetidamente (contar cada submissão no evidence log), até a UI indicar espera/bloqueio ou completar 10 submissões; então **não tocar no app por 15s**; screenshot ao final da janela (`m1-08-after-429.png`) e screenshot do instante da primeira indicação de espera (`m1-08-wait-state.png`).
- Oráculo observável: (a) a UI sai de "credencial inválida" para um estado de espera explícito (mensagem com tempo de espera/`Retry-After` ou contagem regressiva) sem crash; (b) durante os 15s de observação, **nenhuma** nova submissão automática ocorre — a tela permanece no mesmo estado de espera (comparar os dois screenshots e o contador manual de submissões: inalterado durante a janela).
- PASS: (a) e (b) observados; submissões manuais registradas (esperado: o 429 chega em até 10 tentativas, como no teto usado pela suíte web). FAIL: loop/retry automático visível, spinner infinito sem mensagem de espera, crash, ou nenhuma indicação de espera após 10 submissões (registrar o comportamento real e marcar FAIL — não insistir além de 10 para não esticar o bloqueio da conta de teste).
- Nota de recuperação: aguardar o valor de `Retry-After` exibido é opcional para o veredito M1; o banco é descartável e a próxima execução recomeça do zero. Se a espera exibida for longa, registrar o valor e encerrar o cenário como julgado por (a)+(b).

## 4. O que fica para o M2 (controles) — explicitamente fora do smoke M1

O M1 é somente-leitura (marco (c): "ver dashboard somente-leitura com telemetria de fixture", `plano-qa-certifier.md:117`; nenhum controle físico neste marco, ou só com fixture, `:121`). Os cenários abaixo **não** rodam no smoke M1; ficam roteirizados aqui apenas para o executor reconhecer o limite e não "testar por acidente" um botão de controle:

| Fora do M1 (M2) | Oráculo quando o M2 rodar (já instrumentado no proxy) |
|---|---|
| Controles AC (ler/ligar/desligar) e telemetria sob demanda em Configurações/Dispositivos | Contador por conta no proxy (`android-proxy.mjs:182-183`): cancelar a confirmação = contador inalterado (0 POST extra); texto inválido no modal = 0 POST extra (o gate já existe na web em `devices.tsx:449-450`); confirmação válida = contador +1 exatamente (`android/README.md:49`) |
| Storm-mode e sync manuais | Mesmo contador: exatamente 1 POST por alternância/sync confirmado; stub ecoa estado (`android-proxy.mjs:265-272`) |
| Falha de negócio do controle (HTTP 200 `success:false`) | Proxy modo `failure` (`android-proxy.mjs:188-195`): erro honesto na UI, estado exibido inalterado, contador +1 (tentativa sem efeito) |
| Rate-limit de controle (HTTP 429 `Retry-After: 30`) | Proxy modo `rate-limit` (`android-proxy.mjs:184-187`): mensagem de espera, zero rajada dentro da janela, +1 POST só após a janela |
| Clique duplo / morte no meio do POST de controle | Contador == 1 sob tap repetido; pós-kill, reconciliar pelo estado lido do servidor, nunca reenviar (`plano-qa-certifier.md:60,204`) |

**Gate global de não-controle do M1:** ao final de todos os cenários, o stdout do proxy (Terminal B) deve conter **zero** linhas `Controle sintético` e o log do backend (Terminal A) deve conter **zero** POSTs de controle, storm-mode/sync manuais disparados pelo APK. Qualquer ocorrência = M1 executado fora do escopo somente-leitura → smoke reprovado por escopo, independentemente dos PASSs de leitura (investigar se o build expôs ação de escrita).

## 5. Checklist de evidências e critério consolidado de PASS/FAIL

Salvar tudo sob `%TEMP%\wattflow-m1-evidence\` (fora do repo). Nomes exatos:

| # | Artefato | Como produzir | Prova de |
|---|---|---|---|
| E01 | `env-gate.txt` | Saída redigida do gate 1.3 (protocolo/host/porta/banco) | Banco é o descartável `wattflow_m1_test` em loopback |
| E02 | `health.json` + linha `HTTP=200` | Passo 1.5 | Backend íntegro sob teste |
| E03 | `backend-commit.txt` | `git rev-parse --short HEAD` (passo 1.1) | Qual backend o smoke cobriu (backend em alteração paralela) |
| E04 | `register.json` (status 201) | Passo 2.1 | Conta sintética criada no banco descartável |
| E05 | `avd.txt` | `sys.boot_completed`, `ro.build.version.sdk`, `adb devices`, `adb reverse --list` | AVD `televault` + encaminhamento 3000→3001 ativos |
| E06 | `apk.txt` | Tamanho do APK + saída filtrada de `aapt2 dump badging` (package/activity), quando disponível | Artefato exato testado |
| E07 | `m1-01-dashboard.png` | Screencap pós-login | M1-01 |
| E08 | `m1-02-totp-step.png`, `m1-02-totp-wrong.png`, `m1-02-dashboard.png` + respostas redigidas de setup/enable e da conferência "sem sessão" | M1-02 passos 1–3 e (a)–(e) | TOTP sem bypass, código errado recusado, reuso recusado |
| E09 | `m1-03-baseline.png`, `m1-03-second.png` | M1-03 (restart do proxy + reabertura imediata) | Sequência SSE inicial 95/1400/420 → 72/620/180 |
| E10 | `m1-04-polling.png` | M1-04 (janela 6s–13s) | Fallback 48/240/0 com selo fora de tempo real |
| E11 | `m1-05-recovered.png` | M1-05 (≥13s) | Recuperação 87/910/360 + tempo real |
| E12 | `m1-06-reopened.png` + intervalo login→force-stop anotado | M1-06 | Persistência de sessão pós-morte de processo |
| E13 | `m1-07-antes.txt`, `m1-07-depois.txt`, `m1-07-back-to-login.png` | M1-07 passos 1–3 | Revogação 401 derruba acesso e devolve ao login |
| E14 | `m1-08-wait-state.png`, `m1-08-after-429.png` + contagem de submissões | M1-08 | 429 com espera explícita e zero retry automático em 15s |
| E15 | `proxy-stdout.txt` (cópia do Terminal B) + contagens executadas | `Select-String` por `Controle sintético` (esperado: 0) sobre a cópia; idem para POSTs de controle no log do Terminal A | Gate global somente-leitura (seção 4) |
| E16 | Tabela-veredito preenchida (abaixo) | Executor marca PASS/FAIL/BLOCKED por cenário com o arquivo-fonte | Decisão do smoke |

Critério consolidado por cenário (resumo executável; o detalhe normativo é a seção 3):

| Cenário | PASS se | FAIL se |
|---|---|---|
| M1-00 Saúde | HTTP 200 + `healthy` | qualquer outro desfecho após o loop de espera |
| M1-01 Login | Dashboard visível após Entrar, sem erro | Fica no login, crash, dashboard vazio |
| M1-02 TOTP | Sem dashboard antes do código; errado recusado; correto entra; reuso recusado | Qualquer bypass, crash ou recusa indevida na janela |
| M1-03 SSE inicial | 95/1400/420 e depois 72/620/180, em ordem, sem toque | Amostra perdida após 1 repetição, valores divergentes/congelados |
| M1-04 Queda→polling | LIVE→polling com 48/240/0 na janela de 7s | Congela, zera, ou mantém selo de tempo real falso |
| M1-05 Recuperação | 87/910/360 + selo tempo real juntos | Um sem o outro |
| M1-06 Persistência (bônus) | Reabre autenticado no dashboard | Volta ao login sem revogação ou crash |
| M1-07 Revogação 401 | Servidor nega depois; APK volta ao login sozinho no teto | APK segue no dashboard após o teto |
| M1-08 429 sem loop | Espera explícita; zero submissão automática em 15s | Retry automático, spinner infinito, crash, ou nenhuma espera em 10 tentativas |
| Gate somente-leitura | Zero POST de controle (E15) | ≥ 1 POST de controle disparado pelo APK |

**Veredito do smoke M1:** `PASS` somente com M1-00…M1-05, M1-07, M1-08 e o gate somente-leitura em PASS (M1-06 bônus: FAIL isolado vira ressalva registrada, não reprova sozinho — salvo se a fatia do app declarar persistência como requisito do build). Qualquer FAIL nos cenários obrigatórios ou qualquer BLOCKED de gate (seção 0) = smoke **não** aprovado, com o bloqueio nomeado. Nenhum screenshot substitui o oráculo de servidor onde ele é exigido (M1-02c, M1-07a).

## 6. Teardown e restauração (nesta ordem, Terminal C salvo indicação)

1. Restaurar o encaminhamento do device: `adb -s $SERIAL reverse tcp:3000 tcp:3000` (`android/README.md:43`) e salvar `adb reverse --list` final.
2. Encerrar o proxy (Ctrl+C no Terminal B) e o backend (Ctrl+C no Terminal A).
3. Remover o banco descartável: `docker rm -f -v wattflow-m1-pg` e `docker volume rm wattflow_m1_pgdata`.
4. Apagar os temporários com segredo/sessão: `%TEMP%\m1-totp-secret.txt`, `%TEMP%\m1-api-cookies.txt` e o helper TOTP temporário de M1-02. Manter apenas os artefatos E01–E16 (já redigidos).
5. Conferir portas 3000/3001/55432 livres (`Get-NetTCPConnection`) e listar `%TEMP%\wattflow-m1-evidence\` no evidence log de encerramento.

