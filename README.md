# WattFlow &bull; Orquestrador de Energia Inteligente (EcoFlow + ATS)

Sistema de orquestração de energia portátil para automação de comutação de cargas via inversor da estação EcoFlow (River 2 / Delta 2 / Delta Pro) integrado a uma **Chave de Transferência Automática (ATS)** física.

Quando a bateria atinge o limite superior configurado, o WattFlow aciona a saída AC da EcoFlow, fazendo com que a chave ATS transfira as cargas da residência para a energia solar/bateria. Quando o nível da bateria desce até o limite inferior de proteção, a saída AC é desligada e a chave ATS transfere instantaneamente para a rede elétrica da concessionária.

Construído sob os princípios estritos do **Object Calisthenics**, **Next.js (Pages Router)**, **Prisma ORM**, **PostgreSQL** e **Tailwind CSS**.

---

## 🚀 Como Subir o Ambiente com Docker

O projeto inclui um setup completo via **Docker** e **Docker Compose**, contendo:
1. **`app`**: Aplicação Next.js compilada em modo `standalone` com Prisma Client.
2. **`postgres`**: Banco de dados PostgreSQL 16 Alpine local (compatível com a estrutura do Supabase).
3. **`cron-scheduler`**: Container leve que dispara periodicamente o endpoint `/api/sync` para monitoramento contínuo.

### 1. Iniciar todos os serviços

Para subir a aplicação, o banco de dados e o agendador em segundo plano:

```bash
docker compose up -d --build
```

O container da aplicação executa automaticamente o `prisma db push` na inicialização para criar todas as tabelas necessárias no banco de dados.

> **Nota de migração (schema):** o deploy deste projeto usa `prisma db push` (`prisma/schema.prisma` é a fonte de verdade; ver `docker-entrypoint.sh`). O diretório `prisma/migrations/` é **complementar** e não é o caminho de deploy — `prisma migrate deploy` exigiria um baseline gerado a partir do banco atual. Ao adicionar/alterar colunas, rode `npx prisma db push` no ambiente alvo.

### Retenção de telemetria (agregados)

O `SyncExecutionLog` cresce sem limite. Para manter histórico de longo prazo sem perder a série, o cron `POST /api/cron/telemetry-rollup` (mesma auth do daily-report: `Authorization: Bearer <CRON_SECRET_TOKEN>`) agrega e poda em **ordem obrigatória: agregar → podar**:

1. **Hora anterior → `telemetry_hourly_aggregates`** (média/min/max/SOC/temp, energia por trapézio, `sampleCount`, `acOnMinutes`). `UPSERT` só para buckets ainda inexistentes — nunca sobrescreve bucket cujo bruto já foi podado.
2. **Horário → `telemetry_daily_aggregates`** (dias fechados, `upsert` idempotente). O diário tem retenção indefinida.
3. **Poda do bruto** mais antigo que `TELEMETRY_RAW_RETENTION_DAYS`, limitada até onde existe agregado horário (nunca remove bruto de bucket sem agregado).

Backfill do histórico existente (sem podar): `POST /api/cron/telemetry-rollup?backfill=true` (aceita `&from=`/`&to=`). Idempotente: rodar 2x não duplica nem zera.

Leitura: `/api/statistics`, `/api/statistics/history` e `/api/reports/export` usam o bruto para janelas curtas e reconstroem a parcela antiga a partir do agregado diário quando a janela ultrapassa a retenção. A pesquisa da série agregada fica em `GET /api/statistics/aggregates?granularity=hour|day&from=&to=&format=json|csv`.

### 2. Acessar a Aplicação

Abra o navegador em:
- **Dashboard Principal**: [http://localhost:3000](http://localhost:3000)
- **Credenciais (BYOK)**: [http://localhost:3000/settings](http://localhost:3000/settings)
- **Gatilhos de Automação**: [http://localhost:3000/automations](http://localhost:3000/automations)

### 3. Verificar Logs dos Ambientes

Para acompanhar a sincronização e logs em tempo real:

```bash
# Todos os containers
docker compose logs -f

# Apenas a aplicação WattFlow
docker compose logs -f app

# Apenas o agendador periódico (Cron)
docker compose logs -f cron-scheduler
```

### 4. Parar os Serviços

```bash
docker compose down
```

Para remover também os volumes de dados persistentes:

```bash
docker compose down -v
```

---

## ☁️ Conectando ao Supabase na Nuvem

Se preferir utilizar diretamente o PostgreSQL hospedado no Supabase em vez do container local:

1. Obtenha as strings de conexão no painel do seu projeto no Supabase (**Project Settings > Database**).
2. Atualize o arquivo `.env`:

```env
DATABASE_URL="postgresql://postgres.[SEU-PROJETO]:[SUA-SENHA]@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
DIRECT_URL="postgresql://postgres.[SEU-PROJETO]:[SUA-SENHA]@aws-0-sa-east-1.pooler.supabase.com:5432/postgres"
```

---

## 🛠️ Comandos Locais de Desenvolvimento (Sem Docker)

Caso queira rodar localmente na máquina com Node.js instalado:

```bash
# 1. Instalar dependências
npm install

# 2. Gerar cliente do Prisma
npx prisma generate

# 3. Sincronizar banco de dados
npx prisma db push

# 4. Iniciar servidor de desenvolvimento
npm run dev
```

---

## ✅ Pré-commit / TDD gate

Antes de cada `git commit`, o hook `.githooks/pre-commit` roda **localmente**:

1. **Gate de diff**: se o commit altera código em `src/**/*.{ts,tsx}` (excluindo `*.test.*`, `*.spec.*`, `__tests__/`, `__mocks__/`, `*.d.ts`), exige ao menos um arquivo de teste no diff (`*.test.ts(x)`, `*.spec.ts(x)` ou sob qualquer `__tests__/`). Sem teste → bloqueia.
2. `npx tsc --noEmit` — typecheck (bloqueia se houver erro de TypeScript).
3. `npx vitest run` — suíte de testes unitários/integração (bloqueia se algum teste falhar).

Se qualquer etapa falhar, o commit é **bloqueado**. Só libera com **teste no diff + TypeScript + testes verdes**. O hook **nunca** roda `next build`.

### Instalação

O hook é versionado em `.githooks/` e apontado via `core.hooksPath`. O script `prepare` do `package.json` já amarra tudo após instalar dependências:

```bash
npm install   # dispara "prepare" -> git config core.hooksPath .githooks
```

Para amarrar manualmente (sem reinstalar):

```bash
git config core.hooksPath .githooks
git update-index --chmod=+x .githooks/pre-commit  # exec bit p/ Linux/mac (inócuo no Windows)
```

### Pular conscientemente

Em emergência, pule o gate inteiro (assuma o risco — o CI vai barrar de qualquer forma):

```bash
git commit --no-verify -m "..."
```

Para pular **somente** o gate de diff (mantendo `tsc` + testes), use `SKIP_TEST_DIFF_CHECK=1` — o hook apenas avisa e segue:

```bash
SKIP_TEST_DIFF_CHECK=1 git commit -m "..."
```

### Regra do time

> **Commit que altera `src/` precisa trazer teste no diff, e exige `tsc` + testes verdes.** O gate local é conveniência; o **CI (`ci.yml`, PipelineForge) repete o mesmo gate no servidor** — pular o hook não pula o pipeline.
