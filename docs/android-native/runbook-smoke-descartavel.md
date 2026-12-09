# Runbook permanente — ambiente descartável de smoke

- **Dono:** PipelineForge · **Branch:** `feat/android-native` · **Origem:** ressalva R-M4-6 da certificação M4 (`certificacao-m4-certifier.md:45`) — a mitigação do incidente F6A ainda não existia como runbook permanente.
- **Incidente que originou este runbook (F6A #1):** o Prisma CLI carregou o `DATABASE_URL` do `.env` do repo, ignorando a variável de shell, e o `db push` sincronizou o banco configurado lá (`impl-fixture-passthrough-log.md:13`). O Sentinel julgou a conduta aceitável (detecção + parada + transparência, sem escrita de dados evidenciada) e a causa raiz sistêmica: neste repo, tooling que lê `.env` torna qualquer smoke "isolado por variável de shell" uma ilusão (`review-passthrough-sentinel.md:41`).
- **Regra de ouro:** neste repo, **nunca confiar em variável de shell para o Prisma CLI** enquanto o `.env` existir na raiz — ele vence (`review-passthrough-sentinel.md:47`). Todo smoke usa Postgres **descartável próprio em loopback**, nome próprio de banco/container/volume e teardown completo. Este runbook tem<REDACTED_SECRET> caminho seguro já praticado nos smokes F6I/F6O/F6R/F6U e no golden pós-G1 (`impl-m4-backend.md:209`).

## 1. Pré-flight obrigatório (antes de qualquer escrita)

Nenhum `docker run` de banco, `psql`, `prisma` ou backend sobe antes deste gate passar **na URL efetivamente resolvida** (não na intenção). O gate imprime só host/porta/banco — nunca usuário/senha:

```powershell
function Test-DisposableDbUrl([string]$Url) {
  $u = [Uri]$Url
  $db = $u.AbsolutePath.TrimStart('/')
  $okHost = $u.Host -in @('127.0.0.1', 'localhost')
  $okDb = ($db -match '^wattflow(_[a-z0-9]+)?_test$') -or
          ($db -match '^wattflow_f[0-9]') -or ($db -match '^f6[a-z0-9_]*$')
  $portFree = -not (Get-NetTCPConnection -LocalPort $u.Port -ErrorAction SilentlyContinue)
  Write-Output "host=$($u.Host) port=$($u.Port) db=$db allowlist=$($okHost -and $okDb) porta_livre=$portFree"
  if (-not ($okHost -and $okDb)) { throw "banco/host fora da allowlist de descartáveis: abortando" }
  if (-not $portFree) { throw "porta $($u.Port) ocupada por outra fatia: escolha outra porta alta" }
}
Test-DisposableDbUrl $env:DATABASE_URL
# Esperado (formato do pre-flight F6I): host=127.0.0.1 port=55441 db=wattflow_f6i_test allowlist=True porta_livre=True
```

- Allowlist de bancos descartáveis: `wattflow_<fatia>_test`, `wattflow_f<N>*`, `f6*` — a mesma ideia da mitigação do Sentinel (`*-f5d*`, `*-f6*`, `wattflow_test*`, `review-passthrough-sentinel.md:46`) e do gate do golden (`impl-m4-backend.md:129`). Banco fora da lista = abortar, nunca "só inspecionar um pouco": no incidente, a identidade do banco errado **não foi inspecionada** (regra de segurança) e a fatia parou na hora (`impl-fixture-passthrough-log.md:13`, `review-passthrough-sentinel.md:37`).
- Porta do Postgres é **alta e própria da fatia** (ex.: 55441/F6I, 55440/golden, 55432/etapa0): conferir livre no gate e nunca reutilizar a porta de uma fatia paralela (§4).
- Container/volume também têm nome próprio da fatia (`wattflow-<fatia>-pg` / `wattflow_<fatia>_pgdata`) e não podem colidir com os de outras frentes.

## 2. PROIBIÇÃO: `prisma db push` com o `.env` do repo presente

Nunca rodar `prisma db push`, `prisma migrate deploy` ou qualquer escrita de schema do Prisma CLI no checkout principal enquanto `.env` existir na raiz (`impl-m4-backend.md:137`). Os únicos caminhos permitidos:

### Caminho A (padrão, sem cópia): `migrate diff` → SQL → `psql` no container

O `migrate diff` não conecta no banco: gera o SQL do schema e quem aplica é o `psql` **dentro do container descartável** — o `.env` do repo não participa da escrita. Snippet completo copiável (derivado de `impl-m4-backend.md:137`):

```powershell
# 1) Container descartável próprio (senha aleatória da sessão, nunca literal em log/doc):
$pgPwBytes = New-Object byte[] 16
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($pgPwBytes)
$pgPw = ($pgPwBytes | ForEach-Object { $_.ToString('x2') }) -join ''
docker run -d --name wattflow-<fatia>-pg `
  -e POSTGRES_USER=wattflow -e POSTGRES_PASSWORD=$pgPw `
  -e POSTGRES_DB=wattflow_<fatia>_test `
  -v wattflow_<fatia>_pgdata:/var/lib/postgresql/data `
  -p 127.0.0.1:<porta-alta>:5432 postgres:16-alpine
# aguardar: docker exec wattflow-<fatia>-pg pg_isready -U wattflow -d wattflow_<fatia>_test

# 2) Gate do §1 sobre a URL montada -> só então gerar e aplicar o schema:
$sql = npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script | Out-String
[System.IO.File]::WriteAllText("$env:TEMP\wattflow-<fatia>-schema.sql", $sql, (New-Object System.Text.UTF8Encoding($false)))
Get-Content "$env:TEMP\wattflow-<fatia>-schema.sql" -Raw |
  docker exec -i wattflow-<fatia>-pg psql -U wattflow -d wattflow_<fatia>_test -v ON_ERROR_STOP=1
# Esperado: CREATE TABLE ... (11+ tabelas) e nenhum erro; conferir com \dt via psql se precisar.
```

Foi a correção determinística do incidente F6A (`impl-fixture-passthrough-log.md:13`) e o caminho dos smokes F6I/F6O/F6R/F6U (`smoke-m4-result.md:5`) e do golden pós-G1 (`impl-m4-backend.md:140`).

### Caminho B: cópia isolada do projeto SEM `.env`

Quando o smoke precisa do backend dev inteiro com variáveis de shell garantidas (ou do `db push` em si): copiar a árvore excluindo `.env` (e `node_modules`/`.next`), instalar (`npm ci`) e só então `prisma db push` com a env da sessão — o padrão que o CI já usa (`review-passthrough-sentinel.md:45`). Conferir antes de qualquer escrita que a cópia não tem `.env` (`Test-Path .\.env` = `False`) e que a URL passou no gate do §1. Nunca usar atalho tipo "apagar/renomear o `.env` real": a cópia nasce sem ele, o original não é tocado.

## 3. Chave de criptografia: hex aleatória de 32B, só no processo descartável

Segredos EcoFlow/Bearer do backend descartável são cifrados com `ENCRYPTION_KEY`. A chave **fallback do `playwright.config.ts`** é rejeitada como trivial/conhecida (`isTrivialHexKey`): `encryptSecret` lança, a emissão do par mobile retorna `null` e o **Bearer some** (o login web segue por cookie, mascarando o problema) — incidente F6A #2 (`impl-fixture-passthrough-log.md:14`, reconfirmado em `smoke-m4-result.md:5`). Regra:

```powershell
$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$env:ENCRYPTION_KEY = ($bytes | ForEach-Object { $_.ToString('x2') }) -join ''
# Registrar SOMENTE formato/comprimento, nunca o valor:
Write-Output ("ENCRYPTION_KEY formato_ok=" + ($env:ENCRYPTION_KEY -match '^[0-9a-f]{64}$'))
```

- A chave vive **só na sessão/processo descartável** (backend dev do smoke) e morre com ele; nunca persistir em arquivo do repo, `.env`, log ou evidência. No log da fatia, registrar apenas a frase-padrão: "ENCRYPTION_KEY aleatória de 32B só no processo descartável" (`smoke-m4-result.md:5`).
- `AUTH_SECRET`/`CRON_SECRET_TOKEN` do descartável seguem a mesma disciplina (gerados na sessão, ≥32 chars, nunca impressos); os dummies fixos do `ci.yml` são para CI, não substituem a aleatoriedade quando o smoke emite Bearer/cifra segredo.

## 4. Topologia, seed mínimo por tipo de smoke e teardown

### 4.1 Topologia (o que sobe, em que porta)

| Processo | Como sobe | Dono do encerramento |
| --- | --- | --- |
| Postgres descartável | container próprio (§2), porta alta livre conferida (§1) | `docker rm -f wattflow-<fatia>-pg` + `docker volume rm wattflow_<fatia>_pgdata` |
| Backend dev (Next) | `npm run dev -- -H 127.0.0.1 -p 3000` com env da sessão (§1–§3) + `DISABLE_LOCAL_CRON=true`, `ALLOW_PUBLIC_REGISTRATION=true`; **PID registrado em pidfile** em `%TEMP%` | parar **só esse PID** (e filhos dele) |
| Proxy fixture (quando o cenário usa) | `node e2e/fixtures/android-proxy.mjs [success\|failure\|rate-limit]` na 3001, também com pidfile | parar **só esse PID** |
| App no emulador | APK `devDebug` já instalado; o app sempre disca `127.0.0.1:3000` dentro do guest | `adb reverse` (abaixo) |

```powershell
adb -s <serial> reverse tcp:3000 tcp:3000   # backend descartável direto (padrão F6I)
adb -s <serial> reverse tcp:3000 tcp:3001   # via proxy fixture (SSE/controles sintéticos)
adb -s <serial> reverse --list              # conferir o mapa vigente antes de cada cenário
```

O steering é **só** por `adb reverse` (o app disca loopback do guest; `-PwattflowDebugOrigin` exige HTTPS e não serve para proxy HTTP — `smoke-m4-result.md:26`). Serial explícito sempre (`-s`), nunca o default ambíguo.

### 4.2 Seed sintético mínimo por tipo de smoke

Regra comum: conta **sintética via API** (registro/login com e-mail inventado `@wattflow.local` e senha sintética), segredos fictícios (`ak-…`/`as-…`/serial `EF-…` de teste), e `./api/health` 200 antes do app. Nunca cadastrar credencial EcoFlow real nem tocar equipamento real — telemetria/controle sempre simulados.

| Tipo de smoke | Seed mínimo (no descartável) | Origem do padrão |
| --- | --- | --- |
| **Auth/sessão/TOTP** | Conta via API (register → login); TOTP setup/ativação via API quando o cenário exige; Bearer emitido exige §3 | F6I: login direto sem TOTP, `mobileSession` emitido (`smoke-m4-result.md:5`) |
| **Dashboard/SSE + controle (proxy)** | Conta via API + config sintética mínima via `POST /api/settings` **ou** o `GET` sintético do proxy (`FIXTURE-LOCAL`); controle só nos modos do fixture, com contador de POSTs = 1 por confirmação | corpo mínimo destrava o 400 do probe (`impl-fixture-passthrough-log.md:15`); contador = 1 (`smoke-m4-result.md:20`) |
| **Estatísticas/exports (F6I)** | 11 logs brutos (1h→29d; SOC 45–88%; solar 300–1250W; saídas 100–600W), 4 hourly, 3 daily; config com Access Key/Serial sintéticos + `totalCapexBrl`/`installationDate` via `POST /api/finance/payback` (o POST limpa o cache em memória — `UPDATE` direto no banco **não** invalida) | `smoke-m4-result.md:6` e achado `:25` |
| **Golden A12 / prova gated** | Seed **do próprio teste** (determinístico/PRNG ou `beforeAll` do gated), nunca seed manual paralelo; relógio/seed fixos conforme o teste | `impl-m4-backend.md:113` (golden); prova gated cria usuário/config/sessões no `beforeAll` |

Antes da UI, rodar **probes diretas** do contrato (status/contadores) no backend descartável: foi o que separou "backend 200" de "app falhou" nos smokes de export (`smoke-m4-result.md:6`).

### 4.3 Teardown completo (executado e conferido, nesta ordem)

```powershell
# 1) Backend e proxy pelos pidfiles próprios (nunca Stop-Process por nome em bloco):
Stop-Process -Id (Get-Content "$env:TEMP\<fatia>-backend.pid") -ErrorAction SilentlyContinue
Stop-Process -Id (Get-Content "$env:TEMP\<fatia>-proxy.pid") -ErrorAction SilentlyContinue
# 2) Reverses do serial usado (conferir --list vazia):
adb -s <serial> reverse --remove tcp:3000; adb -s <serial> reverse --list
# 3) Banco próprio:
docker rm -f wattflow-<fatia>-pg; docker volume rm wattflow_<fatia>_pgdata
# 4) Evidência bruta (token/jar/chave/logs completos só existiram em %TEMP%): apagar a pasta da fatia.
# 5) Conferir portas livres (Get-NetTCPConnection nas portas usadas) e docker ps sem o container da fatia.
```

Padrões conferidos nos teardowns F6A/F6I (`impl-fixture-passthrough-log.md:39`, `smoke-m4-result.md:30`): pidfiles para backend/proxy, reverses removidos, container+volume removidos, pasta `%TEMP%` da evidência apagada, portas livres ao final.

### 4.4 O que NUNCA tocar

- **Emulador preexistente** (`emulator-5554`/`televault`): não iniciar, encerrar, fazer wipe nem trocar de imagem — ele é compartilhado entre fatias (`smoke-m4-result.md:3`).
- **Containers/volumes/portas de outras frentes:** conferir `docker ps` antes/depois filtrando **só o nome próprio**; a porta da fatia paralela (ex.: 55432 de outra frente) segue intocada (`smoke-m4-result.md:30`). Nunca `docker system prune`, `killall` de node/java ou `Stop-Process -Name` em bloco.
- **O `.env` e o banco do repo**: nunca escrever neles, nunca inspecionar o banco real para "ver o dano" (§1), nunca rodar comandos do Prisma CLI no checkout principal (§2).
- **Equipamento/serviços reais**: nenhum controle contra EcoFlow real; telemetria/controle de smoke só via fixture/backend descartável (§4.2).

## 5. Checklist de evidência segura (antes de escrever o resultado do smoke)

- [ ] Evidência contém só **contadores, status HTTP, deltas e textos de UI redigidos** (padrão `counts.txt` dos smokes) — nunca token, `Authorization`, `Cookie`/`Set-Cookie`, corpo com segredo, senha, chave de criptografia ou PII. Contas são sintéticas, mas token de sessão sintético também é segredo de sessão: não vai para log nem doc.
- [ ] Gate registrado só com host/porta/banco redigidos (§1); comandos colados no log/doc **sem valores** de env sensível (senha de container e URLs com credencial ficam só na sessão).
- [ ] Varredura final nos arquivos de evidência antes de relatar (ajustar ao seu shell; nenhum hit é o esperado):
  `Select-String -Path <evidencia> -Pattern 'Bearer |wattflow_session|Set-Cookie|ENCRYPTION_KEY\s*=|password\s*[:=]'`
- [ ] **PNG/XML de UI fora de commit por padrão**: capturas e dumps ficam em `%TEMP%`/artefatos ignorados; no resultado do smoke vai a descrição textual (contadores/textos), não o binário. Screenshot só entra no repo se a fatia autorizar explicitamente e após revisão de que não há segredo na imagem.
- [ ] Logs completos de backend/proxy (com headers/bodies possíveis) só em `%TEMP%`, apagados no teardown (§4.3) — a evidência permanente guarda só as linhas-contador redigidas.
- [ ] Teardown conferido e declarado no resultado: pidfiles parados, reverses vazios, container/volume removidos, portas livres, emulador e fatias paralelas intocados.

## 6. Mapa regra → incidente/evidência

| Regra | Origem |
| --- | --- |
| Gate host/banco/porta antes de qualquer escrita (§1) | Incidente F6A #1 (`impl-fixture-passthrough-log.md:13`); mitigação do Sentinel (`review-passthrough-sentinel.md:46`); snippet pós-G1 (`impl-m4-backend.md:126`) |
| Proibição de `db push` com `.env` presente; `migrate diff`→`psql` ou cópia sem `.env` (§2) | Incidente F6A #1; correção determinística (`impl-fixture-passthrough-log.md:13`); caminho seguro praticado F6I/golden (`smoke-m4-result.md:5`, `impl-m4-backend.md:137`) |
| `ENCRYPTION_KEY` aleatória 32B só na sessão; fallback do Playwright rejeitado (§3) | Incidente F6A #2 (`impl-fixture-passthrough-log.md:14`), reconfirmado no F6I (`smoke-m4-result.md:5`) |
| Seed mínimo por tipo + probes diretas pré-app (§4.2) | F6I (`smoke-m4-result.md:6`); probe de settings (`impl-fixture-passthrough-log.md:15`); golden/prova gated (`impl-m4-backend.md:113`) |
| Teardown por pidfile, reverses, container/volume, portas (§4.3) | Teardowns F6A/F6I (`impl-fixture-passthrough-log.md:39`, `smoke-m4-result.md:30`) |
| Nunca tocar emulador/portas/containers alheios (§4.4) | F6I/F6O (`resmoke-exports-result.md:22`): fatia paralela e emulador preexistente intocados |
| Evidência só com contadores redigidos; PNG/XML fora de commit (§5) | Padrão `counts.txt` F6A/F6I (`impl-fixture-passthrough-log.md:39`, `smoke-m4-result.md:30`); ressalva R-M4-6 (`certificacao-m4-certifier.md:45`) |

> Este runbook é o caminho **padrão** para todo smoke descartável a partir do M5. Smoke que desviar dele precisa declarar o desvio e o motivo no resultado da fatia — nunca improvisar um caminho paralelo com o `.env` do repo presente.
