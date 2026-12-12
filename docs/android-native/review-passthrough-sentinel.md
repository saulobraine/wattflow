# Revisão Sentinel — passthrough do fixture E2E (R-M3-5 / F6B)

- **Branch/commit-base:** `feat/android-native` @ `c837815` (+ fatia não commitada F6A)
- **Escopo revisado:** `e2e/fixtures/android-proxy.mjs` (287 linhas, leitura integral), `git diff` real (+10/−0), `impl-fixture-passthrough-log.md`, `impl-fixture-passthrough-evidence/counts.txt`.
- **Método:** leitura linha a linha do fixture real + diff conferido contra HEAD + `node --check` reexecutado (exit 0). Logs do ApexDev conferidos no `counts.txt`; Sentinel **não** subiu stack nem tocou em banco nesta missão.

## Veredito: [APROVADO COM AJUSTES] — zero bloqueios de código

O diff é mínimo (10 inserções, 0 remoções), exatamente como declarado no log, e a mecânica está correta. Os ajustes são de higiene/registro, não de comportamento. O incidente operacional nº 1 (seção 4) é julgado aceitável na conduta e exige a mitigação registrada — sem bloqueio da fatia.

---

## 1. O que foi conferido e está correto

1. **Allowlist/alvo corretos** — `ALLOWED_UPSTREAM_PATHS` ganha `/api/statistics/aggregates`, `/api/statistics/export`, `/api/reports/export` (linhas 27–28 orig. → diff confere); `upstreamReads` espelha o mesmo conjunto (linhas 44–47). `ALLOWED_UPSTREAM_PATHS` já era a gate de roteamento para reads e auth; manter as duas listas consistentes está certo.
2. **Escrita upstream é pontual** — `upstreamWrites` cobre só `POST /api/automations` e `POST /api/settings` (linhas 49–52). O check `upstreamWrites.get(pathname) === request.method` roda **depois** da validação de host/path (linhas 233–242) e **antes** da gate sintética (linhas 243+) — a ordem está certa: host/path inválido nunca chega ao proxy, e a escrita roteia direto ao backend sem passar pelo sintetizador.
3. **Negativos coerentes** — método divergente cai nas gates existentes: `POST /api/statistics/export` → branch de leitura (linha 252) → 405; `GET /api/telemetry/stream` (não listado) → 404; rota inexistente → 404. São os mesmos caminhos pré-existentes do fixture, não lógica nova — risco baixo por construção.
4. **Assimetria documentada e provada** — `GET /api/settings` continua sintetizado pelo fixture (FIXTURE-LOCAL), `POST` vai ao backend real. É a única assimetria nova; o log a declara e as probes E2E (400 stale, 200 save, 409 conflict) a exercitam. Aceitável para fixture de smoke local.
5. **Auth nas rotas promovidas é do backend** — o passthrough não injeta nem valida credencial; requests sem Bearer recebem 401 do backend (prova: `GET /api/statistics/export` sem auth → 401 registrado). O fixture continua sem tocar em segredo.
6. **Nenhum segredo logado** — leitura integral: os únicos logs são o banner de modo (linha 128) e o contador de controles sintéticos (linha 189). Nada de headers, cookies ou bodies.
7. **Modos sintéticos intactos** — diff aditivo apenas; os modos `failure`/`rate-limit`/`success` e os controles (`ECOFLOW_TELEMETRY`, `APP_ERROR`) não foram tocados. Smoke verde nos três modos registrado em `proxy-*-out.log`.
8. **HEAD em reads upstream** preservado (linha 251) — coerente com o comportamento anterior para rotas read-only.

## 2. Ajustes não-bloqueantes

| ID | Severidade | Onde | Recomendação |
|----|------------|------|--------------|
| S-P1 | P3 | `android-proxy.mjs` — passthrough `POST` | Sem limite de tamanho de body no `request.pipe` (linhas 112–123). No fixture local o backend é a autoridade de limite, então é só nota: se um dia o proxy for reutilizado fora de loopback, adicionar cap antes do `pipe`. Não mudar agora. |
| S-P2 | P3 | `upstreamReads` vs `ALLOWED_UPSTREAM_PATHS` | Duas listas manuais para o mesmo conjunto — risco futuro de divergência silenciosa (rota em uma, ausente na outra → 405/404 confuso em smoke). Sugestão: derivar `upstreamReads` de um subconjunto nomeado ou assert de consistência no boot do fixture. Dívida boa, não urgente. |
| S-P3 | P3 | Log F6A §4 | As probes de negativos foram registradas no log, mas os `proxy-out.log` arquivados não contêm as linhas 404/405 dos negativos (só modos). Para auditoria futura, anexar a saída das sondas negativas em arquivo próprio na evidência. |

## 3. Incidente nº 1 — julgamento

**Fato (log F6A §7):** durante o setup, o `prisma db push` sincronizou o schema no banco apontado pelo `.env` do repo, porque o Prisma CLI carrega o `.env` e **ignora a variável de ambiente do shell**. A E2ETool detectou, o ApexDev parou, registrou, trocou para `migrate diff` + `psql` em banco descartável, e **não** evidenciou escrita de dados além do sync de schema, nem leu/inspecionou o banco real.

**Julgamento da conduta: aceitável.** Três pontos sustentam:
1. **Detecção e parada imediatas** — a fatia não seguiu empilhando operações sobre o banco errado; a correção (diff + psql em descartável) é o caminho seguro.
2. **Registro transparente** — o incidente está no log da fatia com causa raiz correta (precedência do `.env` no Prisma CLI), sem romantizar nem omitir. É exatamente o comportamento esperado.
3. **Sem evidência de dano** — `db push` de sync de schema sobre o mesmo schema vigente é, no pior caso, um no-op estrutural; não há registro de escrita de dados, leitura do banco real ou vazamento. Sentinel **não** inspecionou esse banco (fora do escopo e desnecessário).

**Causa raiz (sistêmica, não individual):** neste repo, tooling que lê `.env` (Prisma CLI) torna qualquer smoke “isolado por variável de shell” uma ilusão. O defeito é do setup/runbook, não da pessoa.

### Mitigação recomendada (para o Maestro atribuir — não-bloqueante para esta fatia)

1. **Runbook de smoke local** (`android/README.md` ou doc de E2E): proibir `prisma db push`/`migrate` com `.env` do repo presente; exigir cópia isolada do projeto **sem** `.env` (o padrão que o CI já usa) ou, no mínimo, `migrate diff` + `psql`, nunca push “cego”.
2. **Pre-flight obrigatório** antes de qualquer comando contra banco em smoke: imprimir host/banco **redigidos** (sem credencial) da URL efetivamente resolvida e comparar com um allowlist de nomes descartáveis (`*-f5d*`, `*-f6*`, `wattflow_test*`); divergiu → aborta. Espelha a gate `case "$DATABASE_URL" *"|"*"*` que os jobs de CI já aplicam.
3. **Nunca confiar em variável de shell para o Prisma CLI neste repo** — enquanto o `.env` existir na raiz, ele vence. Quem rodar smoke do host deve assumir isso no procedimento.

## 4. Síntese

| Item | Resultado |
|------|-----------|
| Diff real vs declarado | +10/−0 confere; `node --check` exit 0 reexecutado |
| Positivos (3 reads + 2 writes) | OK por leitura do router + probes registradas |
| Negativos (405/404/404) | OK por leitura das gates; sondas no log |
| Modos sintéticos | Intactos (diff aditivo) |
| Segredos | Nenhum log/material novo no fixture |
| Incidente nº 1 | Conduta aceitável; mitigação recomendada (§3), sem bloqueio |

**[APROVADO COM AJUSTES]** — liberar o commit da fatia F6A com os ajustes S-P1…S-P3 como backlog menor e a mitigação do §3 atribuída ao dono do runbook de smoke.
