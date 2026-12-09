# Smoke M7 (F9F) — resultado

Escopo: startup sem Firebase, contrato push-token, tela de registro (flag on/off),
fan-out/deep-link apenas onde observáveis sem FCM real. Ambiente descartável:
Postgres `wattflow-f9f-pg` em `127.0.0.1:55452`, backend dev em `127.0.0.1:3000`,
`adb reverse tcp:3000` direto, emulador `emulator-5554`, contas sintéticas
`@example.test`. `google-services.json` ausente confirmado antes do build.
Nenhum código alterado. Evidências em `smoke-m7-evidence/` (`counts.txt` +
3 screenshots; varredura textual Bearer/token/senha = 0 hits).

## Placar

| Cenário | Veredito |
| :--- | :--- |
| S1 startup sem Firebase | PASS |
| S2 push-token API | PASS |
| S3 registro flag on | PASS com desvio nomeado |
| S4 registro flag off | PASS |
| S5 fan-out | N/A parcial (observável honesto; FCM não exercitável) |
| S6 regressão | PASS (toggle N/A sem estação) |
| S7 deep link | N/A documentado |

## S1 — startup sem Firebase: PASS

- Logcat: único `FirebaseApp` é WARNING "no default options found" (sem config);
  nenhum FATAL/`AndroidRuntime` do app (hits restantes eram ruído de
  monkey/RuntimeInit de sistema). Login renderizou e, após login sintético,
  chegou ao Dashboard.
- Perfil › Notificações mostra o estado honesto exato:
  "Indisponíveis neste aparelho (configuração FCM ausente)." (screenshot
  `s1-notifications-unavailable.png`). Nenhum prompt de permissão espúrio
  observado na abertura.

## S2 — push-token via API: PASS

Sequência com `Authorization: Bearer` sintético; cada ação com delta de log
`devices/push-token` = 1 (antes/depois por ação). Tokens fictícios; posse
conferida por SHA-256 no banco descartável (valores nunca impressos).

- (a) POST token T (A) → 200; repetição idêntica → 200 (upsert idempotente).
- (b) POST com `userId` no corpo → 400 `user_id_not_allowed`; linhas no DB
  para o hash do 2º token = 0.
- (c) Mesmo token T com Bearer B → 200; DB: dono é B (transferência por posse).
- (d) DELETE (B, T) → 200 "Registro de push removido."; repetição → 404
  "Registro de push não encontrado."
- (e) Re-POST (A, T) → 200; DELETE alheio (B, T) → 404 indistinguível e a
  linha segue ativa/dono A no DB; DELETE do dono (A, T) → 200.
- (f) Sem auth: POST → 401; DELETE → 401 (corpos em `counts.txt`).

Nota de harness: a 1ª tentativa do S2 retornou 401 em tudo por corrupção de
token no script (saída poluída capturada). Os tallies dessa tentativa são
artefato de harness e foram descartados; a sequência acima é a rodada limpa.

## S3 — tela de registro, flag ON: PASS com desvio nomeado

- Senha curta (`Ab1@x`): contador local ao vivo "A senha precisa de 12 a 128
  caracteres (atual: 5)"; ao enviar, 1 POST `register` → 400 com erro visível
  "A senha deve possuir entre 12 e 128 caracteres." (validação no servidor,
  não bloqueio local silencioso). Formulário retido.
- E-mail duplicado (conta A): 1 POST → 409 no backend; dump imediato mostra
  "Este email já está em uso. Entre com a sua senha." (screenshot
  `s3-register-409.png`); e-mail retido, senha limpa.
- Registro válido: 1 POST → 201. **Desvio vs. o esperado na missão:** em vez
  de voltar ao login pré-preenchido, o app entra direto no Dashboard já
  autenticado. Corroboração via API: `POST /api/auth/register` 201 devolve
  `mobileSession` (chaves `success,message,mobileSession,user`), ou seja, o
  cliente apenas usa a sessão retornada — comportamento consistente
  API↔app, mas diverge da expectativa "sem assumir sessão" do roteiro.

## S4 — flag OFF (`ALLOW_PUBLIC_REGISTRATION=false`): PASS

Backend reiniciado só para esta fatia (nova `ENCRYPTION_KEY` descartável;
`AUTH_SECRET` preservada; tallies no log novo). API:

- `POST /api/auth/register` (nova conta E) → 403 "O cadastro público de
  novas contas está desabilitado neste servidor."; DB: usuários com o e-mail
  E = 0 antes e depois.
- Login de E → 401 "Credenciais de acesso incorretas." (prova negativa).

Tela: tentar criar E pelo app → 1 POST 403 e erro visível imediato
"O cadastro público de novas contas está desativado no momento."
(screenshot `s4-register-403.png`); e-mail retido no formulário.

Artefato de harness registrado: o 1º restart do backend subiu com
`DATABASE_URL` errada (senha divergente do contêiner) e logins retornaram
500 HTML do Prisma; detectado pela sonda negativa, corrigido relendo a URL
do próprio contêiner descartável. Não é defeito de produto.

## S5 — fan-out: N/A parcial

Observável sem FCM real:

- `POST /api/test-notification` sem canal → 400 nomeado ("Canal de
  notificação inválido. Utilize TELEGRAM, WHATSAPP ou WEB_PUSH.").
- Com `{channel:"WEB_PUSH"}` autenticado → 200 "Notificação Web Push de
  teste despachada…" — canal web-push, **não** é fan-out FCM.
- O fan-out FCM em si não é exercitável sem `google-services.json`/projeto
  FCM real (vedado nesta missão). Não declaro PASS por ausência de erro.
  Prova JVM existente: gate pré-fan-out e `configured:false` honesto sem
  tocar o banco — `review-m7deltas-sentinel.md` §1 (F9E).

## S6 — regressão: PASS (toggle N/A)

- Dashboard abre ("Sem leituras ainda", fonte não confirmada); Estatísticas
  abre (24h/7d/30d/Ano, zeros honestos); Perfil abre (dados da conta C).
- Toggle de aparelho: **N/A neste ambiente** — Dashboard sem estação
  configurada expõe 0 switches (nenhum dispositivo para alternar); o
  contrato de 1 POST já foi provado nas fatias M5/M6 com fixture.
- Logout limpo ("Sair") → tela de login; force-stop + relançamento →
  permanece no login (sem sessão residual).

## S7 — deep link: N/A documentado

Sem config FCM nenhuma mensagem pode chegar ao aparelho, então o clique em
notificação não é observável nesta fatia. Mapa de rotas provado em JVM:
`review-m7deltas-sentinel.md` §8 (`routeFor`: health→Ajustes, resto→
Dashboard), com a observação M7-R6 (eventTypes reais do fan-out caem no
Dashboard). Requer fatia com FCM de teste dedicado.

## Teardown

Backend (os três processos desta fatia) encerrados pelos pidfiles/dono da
porta 3000; `adb reverse --remove tcp:3000`; contêiner `wattflow-f9f-pg` e
volume `wattflow_f9f_pgdata` removidos; portas 3000/55452 livres.
Intocados: emulador `emulator-5554` e o contêiner paralelo `wattflow-f5d-pg`
(55432). Evidência temporária (tokens/chaves) apagada após a cópia limpa.
