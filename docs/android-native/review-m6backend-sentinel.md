# Revisão Sentinel — backend M6 (F8A: V9 501 + sessões/perfil freeze + W-1) — F8D

- **Base:** `feat/android-native`; baseline declarada 732+12 → **739 passed + 12 skipped**.
- **Método:** leitura dos diffs e handlers reais + CTs novos/caracterização + reexecução própria: focados M6 **62/62** (8 arquivos), suíte completa **739 passed + 12 skipped**, `tsc --noEmit` exit 0 — todos idênticos ao log.

## Veredito: [APROVADO] — zero bloqueios

**Liberação: telas M6 sobre o contrato congelado LIBERADAS; commits do lote M6 LIBERADOS** (incluindo o commit web A3+W-1+teste saindo do gate1 sem bypass — ver §5).

---

## 1. V9 alvo e caracterização: CONFIRMADO

- O “200 sem revogar” era de fato nos dois handlers de sessões: `revokeSessionById` retorna `"unsupported"` sem delegate funcional (`sessionRegistry.ts:215-218` — linhas conferidas no arquivo real) e o handler `[id].ts` caía no 200 genérico também para esse outcome; `revokeOtherSessions` retorna `null` sem `updateMany` (`:248-250`) e o `index.ts` respondia `200` com `revokedCount ?? 0`. Não era passkey: `passkey.ts` está fora do diff (implementação real, intocada).
- A ordem caracterizar→corrigir é verificável no desenho final: `sessionRevokeUnsupported.test.ts` documenta os dois passos (caracterização verde afirmando o 200-sem-revogar antes do fix; contrato final 501 tipado depois), com delegate sem `findFirst`/`updateMany` exercitando o registry real — não um mock do outcome.

## 2. 501 só na fronteira: CONFIRMADO

- **Registry intocado:** `git diff` de `sessionRegistry.ts` vazio. A correção vive só nos handlers: `[id].ts:82-90` (`unsupported` → `501 {error:"session_revoke_unsupported"}` antes do 200) e `index.ts` (`revokedCount === null` → mesmo 501; o `?? 0` saiu junto).
- **Nenhum outro status mudou:** ordem do handler preservada — 405 → 401 → CSRF → 400 id inválido → `is_current` 400 → `not_found` 404 → `unsupported` 501 → 200 revogada. `error?: string` aditivo nas duas interfaces de resposta.
- **Refresh tokenizado intacto:** `logout-device` e o refresh mobile não passam por esses handlers; os vizinhos reexecutados por mim (`mobileRefreshFlow` 16 + `mobileBearerContract` + `sessionsApi` + `sessionRevocation`, dentro dos 62 focados) estão verdes sem nenhuma expectativa alterada — a alegação 35/35 de vizinhos do log reproduz dentro do conjunto focado maior.

## 3. Sessões — distinções e não-vazamento: CONFIRMADO

- **Escopo anti-enumeração:** a busca é `{id, userId, revokedAt: null}` (`sessionRegistry.ts:221`) — sessão de outro usuário, já revogada ou inexistente convergem para `not_found` → **404 indistinguível** (CT novo assevera 404 + mensagem + `update` nunca chamado, `sessionsApi.test.ts:213-233`). A distinção real para a tela M6 é 400 (atual: use o logout) vs 404 (não encontrada/alheia).
- **Não-vazamento provado no corpo serializado:** o CT novo faz `JSON.stringify(res.body)` e assevera ausência do jti atual, da substring `jti` e da substring `token` (`:257-260`) — não só o objeto. O payload do GET expõe só `id/userAgent/ip/datas/isCurrent`.
- `revokeOtherSessions` preserva a atual por `jti: {not: currentJti}` (`sessionRegistry.ts:256`; CT assevera o `where`). Datas ISO e `ip`/`userAgent` anuláveis são o shape do registry (conferido no CT de listagem existente); vencidas ficam fora pela query do registry (sem mudança nesta fatia).

## 4. Perfil/2FA freeze por amostragem: CONFIRMADO

- `profile.ts`, `2fa.ts` e `passkey.ts` com **diff vazio** — nenhuma mudança de contrato fora §§1/4 do freeze.
- PATCH email: sem `currentPassword` → 400 e senha errada → 401 sem persistir — regressão verde no CT existente (`sessionRevocation`, dentro dos 62 focados; nesses ramos o `update` nunca é chamado, como o CT assevera). 409 email em uso e sucesso com invalidação de sessões (`tokenVersion++` + cookie rotacionado) inalterados.
- **SETUP novo com CT:** segredo pendente persistido **cifrado** (`expect.stringMatching(/^enc:v1:/)`, `:405-408`), persistido ≠ segredo devolvido ao usuário (`:410`), `twoFactorSecret` definitivo intocado (`:411`), resposta com `twoFactorEnabled:false` + `secret`/`otpauthUrl`/`qrCodeDataUrl` (`:396-403`); já ativo → **409 sem persistir** (`mockUserUpdate` nunca chamado, `:434-435`). VERIFY_AND_ENABLE/DISABLE seguem em regressão verde.

## 5. W-1 mínimo e gate1 honesto: CONFIRMADO

- Diff em `settings.tsx` vs HEAD = linha A3 (URL corrigida, preservada) + leitura `json.devices` na raiz com guarda `Array.isArray` e guarda `json.success` sem `&& json.data` (2 linhas de código + comentário). O bloco legado de auto-seleção pós-descoberta (badge/toast) está **intocado** — nada de “corrigir o legado” nesta fatia; o ramo de erro continua pela mensagem existente, cobrindo o 400 `invalid_endpoint_region` da F7C.
- O caso `W-1 (F8A)` (`devicesDiscoverContract.test.ts:403-439`) é o elo que faltava e **não** é duplicação vazia: os casos anteriores asseveravam o shape do handler; este assevera a forma que a tela web consome — sucesso com `devices`/`count` na raiz e **`data === undefined`**, e erro tipado também na raiz com `data === undefined`. É exatamente a regressão que o bug W-1 causava.
- O par produção+teste entra no mesmo diff/commit: **sai do gate1 sem bypass** (sem `--no-verify`, sem commit separado órfão de teste).

## 6. Reexecução própria: CONFIRMADA integralmente

| Verificação | Declarado | Observado |
| :--- | :--- | :--- |
| Focados M6 (8 arquivos) | 62/62 | **62/62** (nota: `mobileBearerContract` mora em `src/infrastructure/auth/__tests__/`) |
| Suíte completa | 739 passed + 12 skipped (80/83) | **739 passed + 12 skipped (80/83)** |
| `tsc --noEmit` | 0 erros | **exit 0** |

## 7. Higiene/anti-clobber: CONFIRMADO

- `android/` intocado pelo F8A (o delta `AdvancedDto` na árvore é a fatia paralela F8B, já aprovada no F8C) — escopos disjuntos, sem divergência.
- Nenhum `.env` real ou rede externa: todos os CTs rodam com mocks no padrão do repo (o log declara `DATABASE_URL` dummy loopback apenas como ambiente dos testes unitários).

## Síntese

| Item | Resultado |
| :--- | :--- |
| V9 localizado nos handlers (não passkey), caracterização→fix verificável | Confirmado (registry `:215-218,248-250`; CT em dois passos) |
| 501 só na fronteira, registry intocado, demais status intactos, refresh vizinho verde | Confirmado (diff dos handlers + 62 focados) |
| Sessões: 404 indistinguível escopado, GET sem jti/`token` no corpo serializado, preservação da atual | Confirmado (registry `:221,256` + 2 CTs novos) |
| Perfil/2FA: ramos 400/401 sem persistir em regressão; SETUP cifrado + 409 sem persistir; handlers de produção fora do diff | Confirmado |
| W-1: leitura na raiz mínima sobre A3, legado intocado, caso de teste é o elo de consumo web | Confirmado — gate1 satisfeito sem bypass |
| Reexecução | 62/62 focados, 739+12 suíte, tsc 0 — tudo reproduzido |

**[APROVADO]** — liberar as telas M6 sobre o contrato congelado (§§1–4) e os commits do lote M6 como estão, incluindo o commit web A3+W-1+teste. Backlog anterior (A6 zod no discover; N1/N3–N6 do F6C) segue nomeado e inalterado, fora desta fatia.
