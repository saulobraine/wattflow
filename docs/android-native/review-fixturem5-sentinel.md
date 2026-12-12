# Revisão Sentinel — promoção do fixture M5 (F7D: discover + test-notification) — F7E

- **Branch/commit-base:** `feat/android-native` @ `55beab5` (F6A já commitado; F7D +3 linhas não commitadas)
- **Escopo:** diff real em `e2e/fixtures/android-proxy.mjs`, leitura integral do arquivo (290 linhas), `impl-fixture-m5-log.md`, `impl-fixture-m5-evidence/counts.txt`.
- **Método:** revisão estática somente (sem smoke novo, sem banco). Recomputações próprias: S-P2 por script sobre o arquivo do repo, `node --check`, SHA-256, varredura de segredos na evidência.

## Veredito: [APROVADO] — zero bloqueios; liberar a fatia para o commit do GitOps no lote M5

---

## 1. Diff e mecânica: CONFIRMADOS

- **Diff real = +3 linhas**, exatamente o declarado: 2 na allowlist (`/api/devices/discover`, `/api/test-notification` sob o grupo “Upstream writes (POST only)”, `android-proxy.mjs:24-25`) + 1 no `upstreamWrites` com as duas entradas POST (`:49-52`). Nada mais tocado — os modos sintéticos (função `control`, `controlOutcome` success/failure/rate-limit, `:186-205`) estão byte-idênticos por construção do diff.
- **Ordem do roteador correta e inalterada:** validação de host/path (`:236-240`) → `upstreamWrites` (`:242-245`, antes da gate sintética) → `proxy()` com revalidação contra a allowlist (`:65-72`). As rotas novas herdam a mecânica F6A sem desvio.
- **GET segue 404 do proxy por desenho:** `upstreamWrites.get(pathname)` é `'POST'` ≠ `'GET'`; as rotas não estão em `fixtureMethods`, `pages`, `upstreamReads` nem `authPaths` → cai no 404 “Rota fora do smoke sintético.” (`:247-254`). POST-only estrutural, não por status do backend.
- **Reenvio completo:** `proxy()` encaminha `authorization` + `cookie` + corpo (`:74-76,88`) — é o que permite ao backend descartável responder 401 sem Authorization e 400 tipados com sessão, como nas probes.

## 2. Consistência S-P2: RECOMPUTADA por mim — zero divergências CONFIRMADO

Script próprio sobre o arquivo do repo (extração dos 5 conjuntos e confronto com `ALLOWED_UPSTREAM_PATHS`):

```
upstreamWrites   n=4  fora_da_allowlist=0
upstreamReads    n=8  fora_da_allowlist=0
authPaths        n=9  fora_da_allowlist=0
pages            n=8  fora_da_allowlist=0
fixtureMethods   n=9  fora_da_allowlist=0
ALLOWLIST n=36
DIVERGENCIAS=0
```

Os números são exatamente os declarados no log (`n=4/8/9/8/9`). A asserção do patch está correta — e a rede de segurança estrutural permanece: qualquer entrada futura em `upstreamWrites` sem allowlist tomaria 400 no `proxy()` em vez de vazar silenciosamente.

## 3. SSRF/segurança: CONFIRMADO

- **Allowlist fechada:** conjunto estático de literais; nenhuma entrada curinga, prefixo ou regex nova. Os dois paths novos são literais completos, sem segmento controlado pelo usuário.
- **Nenhuma credencial logada nos caminhos novos:** leitura integral — os únicos `console.log` do arquivo são o banner de modo (`:290`) e o contador de controles sintéticos (`:192`, só nome da ação/modo). Headers e corpos nunca são impressos; o `proxy()` não loga.
- **Probes negativas coerentes com o desenho:** POST sem Authorization → 401 **do backend** (o proxy encaminha sem sintetizar auth); GET nas duas rotas → 404 do proxy; rota inexistente → 404 do proxy. Os três resultados são exatamente os que o roteador lido produz.

## 4. Sintaxe e hash: RECOMPUTADOS

- `node --check e2e/fixtures/android-proxy.mjs` → **exit 0** (reexecutado por mim).
- SHA-256 atual `BCDE7EBA…D44` — confere com o declarado no log e no `counts.txt` (o arquivo validado nas probes é o do repo).

## 5. Evidência textual: COERENTE, zero segredos

- `counts.txt` (48 linhas) varrido: os únicos hits das palavras-chave são **mensagens de erro do backend** (“Access Key e Secret Key ausentes”, “Preencha o Bot Token…”) e a menção à seed fictícia — nenhum valor de token, chave ou JWT; URL do banco aparece redigida (sem senha) na linha GATE. Confirma o “0 hits” do runbook §5 no sentido material (nenhum segredo presente).
- A tabela de probes do log é consistente com o desenho e com as linhas do backend no `counts.txt`: 400 tipados nas duas rotas (validação antes de qualquer envio), 401 sem auth, regressões automations/settings 200, test-control nos 3 modos (200/200-falha/429+`Retry-After`).
- **Nota A1 fechada:** a promoção do proxy independe do status que o backend dará ao `endpointRegion` inválido — o `proxy()` apenas repassa `statusCode` e corpo (`:78-82`). Quando a fatia paralela F7C trocar o 500 pelo 400 tipado, **nenhuma mudança no fixture é necessária**; o oráculo “nunca 404 do proxy” permanece válido nos dois casos.

## 6. Observação não-bloqueante

| ID | Sev. | Nota |
| :--- | :--- | :--- |
| O-1 | P3 | A probe de discover com credenciais fictícias fez o backend descartável chamar o host real da API EcoFlow **somente com chave/segredo inventados** (rejeitados com erro tipado “accessKey is invalid”), declarado transparentemente nas Limitações do log. Nenhum segredo real foi enviado nem exposto, e a prova do passthrough não depende dessa chamada externa. Para smokes futuros, preferir o oráculo sem saída externa (credenciais ausentes → 400 local já prova o passthrough) para manter estrita a regra “nunca chamar a EcoFlow real” mesmo com credenciais inventadas. Não bloqueia esta fatia. |

## Síntese

| Item | Resultado |
| :--- | :--- |
| Diff +3 e mecânica (writes após host/path, antes da sintética; GET→404) | Confirmado por leitura integral |
| S-P2 recomputado | **0 divergências** (4/8/9/8/9 ⊆ 36), idêntico ao declarado |
| SSRF/segredos no proxy | Allowlist fechada, sem wildcard; nenhum log de credencial/corpo |
| `node --check` + SHA | exit 0 reexecutado; hash `BCDE7EBA…` confere |
| Evidência (`counts.txt`/probes) | Coerente com o desenho; zero segredo material; nota A1 correta (proxy agnóstico a status) |

**[APROVADO]** — liberar a fatia F7D para o commit do GitOps no lote M5, com a observação O-1 registrada para os próximos smokes.
