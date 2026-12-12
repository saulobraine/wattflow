# Re-smoke M3 sem-configuração — primeiro salvamento (conta nova) (E2EGuardian)

- **Data:** 2026-12-09 · **Branch:** `feat/android-native` @ `c837815` (fix M3D-B1 na working tree, `impl-m3d-fix.md`) · **Dispositivo:** `emulator-5554` (AVD `televault`, API 35, preexistente — não iniciado nem encerrado)
- **APK:** `:app:assembleDevDebug` BUILD SUCCESSFUL; pacote `app.wattflow.android.dev.debug`, instalado com `pm clear`.
- **Ambiente:** backend dev em `127.0.0.1:3000` sobre PostgreSQL descartável próprio (gate redigido antes do `prisma:push` exit 0, schema atualizado no descartável), `DISABLE_LOCAL_CRON=true`, `ALLOW_PUBLIC_REGISTRATION=true`, health HTTP 200 `healthy`. Proxy em `127.0.0.1:3001` modo `success`: cópia em `%TEMP%` do proxy do repo + log de requisições (`Req METODO path key=...`) e repasse de escrita para `POST /api/automations` (o fixture do repo responde 404 a essa rota — mesma adaptação validada no smoke M3; fixture do repo intacto). `adb reverse tcp:3000 tcp:3001`. Nomes/porta isolados (`wattflow-f5g-pg`, `55439`) por colisão com fatia paralela na `55432` (intocada). Conta sintética nova registrada via API (201).
- **Premissa corrigida em campo (transparente):** o registro **semeia** a linha de configuração — o primeiro GET direto retornou defaults 90/30 já com `updatedAt` presente. Para exercitar o ramo de criação do M3D-B1, a linha da conta sintética em `user_configurations` foi removida **somente no banco descartável** (`DELETE 1`), simulando a conta sem configuração legada; o GET direto subsequente confirmou o estado-alvo: defaults `90/30`, histerese de leitura `5`, **`updatedAt: null`** (e `GET /api/settings` → "Nenhuma configuração cadastrada."). Todo o resto do fluxo é o do app real contra o backend real.
- **Veredito: S1 PASS · S2 PASS · S3 PASS** — por contagem no log do proxy/backend e GETs diretos.

**Contagens brutas centrais** (íntegra em `resmoke-m3-semconfig-evidence/counts.txt`):

```
Req POST /api/automations key=e254326b-4364-43b1-9e19-e7f5b12de6d1   <- S2 criação (duplo toque)
Req POST /api/automations key=3e03a024-54bf-43c1-bdb8-1e9277cf73e2   <- S3 versionado
backend: POST /api/automations 200 in 34ms · 200 in 41ms   (zero 400 version_required, zero 409)
```

## Cenários

| # | Cenário | Veredito | Evidência e oráculo |
|---|---|---|---|
| S1 | Abrir Automações na conta nova: defaults do servidor marcados como padrão (não-configurada), salvar habilitado após editar | **PASS** | GET direto pré-abertura: `turnOnThreshold:90, turnOffThreshold:30, hysteresisWindowMinutes:5, updatedAt:null` (após remoção da linha semeada). Na tela: aviso "Você ainda não configurou as automações. Os valores abaixo são os padrões do servidor — edite e salve para ativar suas regras." + defaults 90%/30%/5 min exibidos como atuais do formulário (`s1-screen.xml`). Após a edição do S2, a barra "Alterações não salvas" + Salvar habilitado apareceram, e o aviso de não-configurada sumiu ao concluir o salvamento |
| S2 | Editar um campo e Salvar (duplo toque): exatamente 1 POST, sucesso/criação sem 400 `version_required` nem 409; GET direto reflete o valor criado | **PASS** | Slider Liga 90→**95%** (dirty visível). Dois toques rápidos em Salvar → **exatamente 1** `Req POST /api/automations key=e254326b-…` no proxy e um único `POST /api/automations 200` no backend (nenhum 400/409 na janela). Feedback "Automations saved successfully." GET direto: `turnOnThreshold:95`, `updatedAt:2026-12-09T12:52:46.021Z` (versão de criação, não-nula), histerese gravada **5** (o app enviou o espelho lido do GET; o default de schema 12 só vale quando o campo é omitido) |
| S3 | Editar outro campo e Salvar de novo: 1 POST versionado (com `expectedUpdatedAt` da criação), GET reflete; sem conflito no fluxo feliz | **PASS** | Slider histerese 5→**29 min** (dirty). Um toque em Salvar → **exatamente +1** POST (`key=3e03a024-…`, intenção nova) e segundo `POST /api/automations 200` no backend — sucesso com linha já existente prova o envio da versão (Bearer sem versão + linha ⇒ 400 `version_required` pelo F1; nenhum 400/409 ocorreu). GET direto: `hysteresisWindowMinutes:29`, `turnOnThreshold:95` mantido, `updatedAt:2026-12-09T12:53:31.140Z` (versão nova do segundo salvamento) |

Nota de execução: a primeira tentativa de editar a histerese no S3 tocou posição deslocada após a remoção do aviso de não-configuração (layout mudou; nenhum POST saiu — salvar sem dirty é no-op, contagem permaneceu 1, como esperado). O S3 foi refeito com a coordenada do slider no dump corrente e é o registrado acima.

## Evidências

`docs/android-native/resmoke-m3-semconfig-evidence/` (6 arquivos, sem segredos): dumps S1, S2 (editado + salvo) e S3 (editado + salvo); `counts.txt` com GET inicial semeado, confirmação `updatedAt:null` pós-DELETE, log integral do proxy, linhas POST do backend e GETs pós-S2/S3. Logs completos, cookie jar e respostas com tokens ficaram só no `%TEMP%` e foram apagados.

## Teardown (executado e conferido)

Proxy e backend encerrados pelas árvores de PID; `adb reverse --remove tcp:3000` executado (`reverse --list` vazio); container `wattflow-f5g-pg` e volume `wattflow_f5g_pgdata` removidos; diretórios temporários `f5g-evidence`/`f5g-proxy` apagados. **Portas 3000, 3001 e 55439 livres** (nenhum listener). A porta **55432 segue ocupada pelo container `wattflow-f5d-pg` da fatia paralela** — não é desta execução e foi deixado intocado. O emulador `emulator-5554` segue em execução (preexistente, não iniciado por esta missão).
