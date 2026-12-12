# Revisão Sentinel — delta F6E (G1/G2/N2 do backend M4) — F6G

- **Base:** `feat/android-native` (HEAD `55beab5`; delta F6E não commitado) sobre o review F6C (`review-m4backend-sentinel.md`, APROVADO COM AJUSTES).
- **Escopo:** `impl-m4-backend.md` §6 (reescrita) e §10, diff de `automations.ts`, CTs novos em `statisticsInvalidation.test.ts`, `VOLATILE_KEYS` + fixtures do golden.
- **Método:** leitura do delta real + reexecução própria completa: golden **7/7 ×2** em container Postgres 16 descartável próprio (`wattflow-f6g-pg`/55442, schema via `migrate diff` → `psql`, sem `db push`; teardown container+volume+SQL temporário feitos), focados **47/47**, suíte **700 passed + 11 skipped**, `tsc --noEmit` exit 0. Árvore não alterada pelo Sentinel.

## Veredito: [APROVADO] — G1, G2 e N2 fechados de fato; zero bloqueios restantes no delta

---

## 1. G1 (snippet seguro de regeneração): FECHADO

A §6 do log foi reescrita exatamente no caminho exigido (`impl-m4-backend.md:123-150`):

- **Pre-flight com allowlist** (`:126-130`): host precisa ser `127.0.0.1`/`localhost` e o banco `/wattflow_golden`, senão `throw` — para antes de qualquer comando contra o banco.
- **Schema sem conexão e sem push** (`:137-142`): proibição explícita de `prisma db push` com o `.env` do repo presente (com a causa raiz do incidente F6B nº 1), seguida de `prisma migrate diff --from-empty --to-schema-datamodel … --script` → arquivo SQL → `psql -v ON_ERROR_STOP=1` no container.
- **Sem resíduo executável:** busca por `db push` no log inteiro retorna somente a proibição (`:137`), a nota histórica da execução F6A (`:154`) e o registro da correção (`:212`). Nenhum comando executável usa push.
- O caminho foi o mesmo que usei nas minhas reexecuções F6C/F6G (11 tabelas aplicadas, compare 7/7) — o snippet é reproduzível como está escrito.

## 2. G2 (`timestamp` fora da normalização): FECHADO

- `"timestamp"` saiu de `VOLATILE_KEYS` (`m4Golden.it.test.ts:143-157`, com comentário explicando o porquê); `currentTimestamp` permanece — chave distinta.
- **Contagem conferida por mim nas fixtures:** `history-24h` 96, `history-7d` 168, `history-30d` 180, `history-year` 12, `history-today-vs-yesterday` 73 = **529 timestamps reais** (`"timestamp": "2026-…"`), **zero** `"timestamp": "<volatile>"` nos 5 arquivos.
- **Único `<volatile>` restante em todas as fixtures:** 1 ocorrência em `statistics-main.json` (`lastForecastCheckAt`, genuinamente derivado do relógio real) — ou seja, nenhuma máscara de dado sobreviveu.
- **Demais 10 fixtures:** a byte-identidade contra o backup F6A é afirmação do ApexDev que eu não posso re-derivar (fixtures seguem não rastreadas no git — `git ls-files` vazio; não há cópia F6A preservada neste workspace). O que posso e fiz: o compare **7/7 em duas execuções seguidas no meu container**, com os 529 timestamps agora comparados de verdade, prova que o conteúdo atual das 15 fixtures é consistente com o código e determinístico entre seeds. Se qualquer uma das outras 10 tivesse mudado de conteúdo, ou o compare falharia ou a mudança seria invisível por construção — não é o caso (CSVs comparam byte a byte; JSONs só normalizam UUID/`lastForecastCheckAt`, conferido acima).
- Teardown do meu container/volume concluído; repositório intocado fora da fatia.

## 3. N2 (automations limpa payback): CORRETO

- **Código:** `automations.ts` importa `clearPaybackCache` (`:17`) e o chama ao lado de `clearStatisticsCache()` nos **dois** funis de sucesso — legado web (`:185-187`) e versionado/Bearer (`:285-288`). Os returns de 400 (`:124-130`, `:155-162`), 409 (`:216-224`, `:261-272`) e o `catch` 500 permanecem antes/fora dos clears — nunca limpa em erro, mesma disciplina do SEN-24.
- **CTs estendidos** (`statisticsInvalidation.test.ts:378-437`, +2 casos): POST versionado **com tarifa no payload** (`peakTariffPerKwh: 2.1`, `:399`) → próximo GET payback **MISS** com recompute (`findManyLogs` avança); POST **409 stale → payback HIT mantido** e zero recompute. Ambos com baseline HIT afirmado antes do save (não-vacuidade, mesmo padrão dos casos SEN-24).
- Cobertura residual conhecida: o ramo legado também limpa (leitura do funil), mas sem CT dedicado — cai no backlog N4 já nomeado, não é defeito do delta.

## 4. Backlog N1/N3–N6: nomeado e **não** implementado (grep de conferência)

| ID | Estado confirmado por leitura |
| :--- | :--- |
| N1 | `statistics.ts:126` e `payback.ts:27` seguem com `Map.clear()` global |
| N3 | `statistics.ts:1017,1053` (e `:600`) seguem com `toLocaleTimeString("pt-BR")` **sem** `timeZone` |
| N4 | `statisticsInvalidation.test.ts` tem 6 casos, todos do caminho versionado; sem CT de legado/400/500 |
| N5 | `OpenMeteoSolarForecastService.ts:211` — `formatterCache` segue sem teto |
| N6 | `m4Golden.it.test.ts:443` — `process.env.TZ` segue pinado no `beforeAll` |

Nenhuma implementação oculta além do declarado na §10; nenhum dos cinco bloqueia o delta (já eram não-bloqueantes no F6C).

## 5. Números reexecutados (todos conferem com o log §10)

| Verificação | Declarado | Observado |
| :--- | :--- | :--- |
| Focados M4 (8 arquivos) | 47/47 | **47/47** |
| Suíte completa | 700 passed + 11 skipped | **700 passed + 11 skipped** (77 arquivos) |
| `tsc --noEmit` | 0 erros | **exit 0** |
| Golden compare | 7/7 ×2 | **7/7 ×2** (container próprio, timestamps reais) |

## Síntese

| Item F6C | Estado no delta F6E |
| :--- | :--- |
| G1 — snippet com `db push` | **Fechado** — allowlist + `migrate diff`→`psql` + proibição explícita; sem push residual |
| G2 — `timestamp` mascarado (529×) | **Fechado** — fora de `VOLATILE_KEYS`; 529 reais conferidos; único volatile restante é legítimo |
| N2 — payback não limpo por automations | **Fechado** — clears nos dois sucessos, nunca em 409/400; CTs MISS/HIT provam |
| N1/N3/N4/N5/N6 | Backlog nomeado, sem implementação oculta — não-bloqueantes |

**[APROVADO]** — o delta F6E fecha os três ajustes do F6C sem regressão; liberar para commit como está, mantendo N1/N3–N6 no backlog nomeado.
