# Impl M7 — Cliente push FCM (Fase 2) + tela de registro (PixelCraft, F9D)

- Branch confirmada antes de codar: `feat/android-native` (topo `b319244` no início da fatia).
- Base: freeze `impl-m7-backend.md` §§2–5 (F9A/F9B aprovado) + `invalid_current_password` da F8K.
- Escopo: somente `android/` + este log. Sem backend/web, sem commits, sem `google-services.json`.

## Desenho

### Build condicional (sem json o app compila e roda)
- BoM do Firebase (33.5.0) + `firebase-messaging` **sempre** no classpath; o plugin
  `com.google.gms.google-services` é aplicado **só quando `app/google-services.json`
  existe** (`apply(plugin=...)` condicional; alias `apply false` no root/app).
  O json é injetado por CI/entorno e nunca commitado — `android/.gitignore` já tinha
  a entrada `google-services.json` (conferido, sem mudança).
- Sem o arquivo não há `FirebaseApp`: `FirebasePushTokenProvider` guarda tudo com
  `FirebaseApp.getApps(...)` + try/catch — `fetchToken()` devolve null e o estado de
  push é **Indisponível honesto** (nunca token fingido, nunca crash por ausência).
- `gradle.properties`: `org.gradle.jvmargs=-Xmx2g -XX:MaxMetaspaceSize=512m` — sem
  isto, `checkDevDebugDuplicateClasses` estoura o metaspace default com o classpath
  do Firebase (falha real observada na primeira execução desta fatia).

### PushRepository + ganchos de sessão
- `POST /api/mobile/devices/push-token {token, deviceId, platform:"android", appVersion}`
  via `PushApi` (cliente autenticado); **sem `userId`** no corpo (o servidor deriva).
  `deviceId` = UUID de instalação persistido em DataStore (`wattflow-install`), gerado 1×.
- Registro após sessão válida nos três pontos: `finishLogin` (login/TOTP/registro com
  par), `restore()` ao pousar `Authenticated`. Idempotência local por
  `sha256(token)`+usuário em memória — revalidações não repetem o POST (teto 10/h do
  servidor preservado). `onNewToken` com sessão re-registra; sem sessão, guarda o
  token rotacionado e registra no próximo estabelecimento.
- **Desregistro antes do logout** nos dois fluxos: `SessionRepository.logout()` chama
  `unregisterBeforeLogout()` antes do `logout-device`; logout global (Perfil) chama
  antes do `POST /api/auth/logout`. Falha do DELETE **não bloqueia** (nomeada no
  estado); 404 (já revogado) é sucesso silencioso; o upsert do próximo login reconcilia.
- 409 `device_limit` → `DeviceLimit`; 429 → `RateLimited(until)` do `Retry-After`;
  demais → `Failed(msg)` — todos nomeados, **nenhum derruba a sessão**.
  Token nunca em log/print/intent (só em memória e no corpo da requisição).

### Permissão POST_NOTIFICATIONS
- API 33+: priming **uma vez por instalação** (flag no DataStore) na Dashboard com
  sessão válida + FCM configurado — rationale nomeado antes do pedido do sistema.
  Negar ⇒ estado "Desativadas", sem re-pedir sozinho. Re-pedir só pelo botão explícito
  em Perfil › Notificações; negacao permanente (`shouldShowRationale == false` após
  deny) cai para os Ajustes do sistema. Abaixo da API 33: implícita.

### Recebimento e deep link
- `WattflowMessagingService` (data messages): sombra/bloqueio com título **"WattFlow"**
  e texto genérico ("Você tem um alerta no WattFlow.") — o `detail` operacional
  **nunca** aparece na notificação. O detalhe é guardado no `PushRepository` e lido
  no card "Alerta WattFlow" (Dashboard e Ajustes, dispensável).
- Toque: `PendingIntent` explícito para a `MainActivity` com extras internos
  (rota/eventType/detail — nunca token, nunca comando); `MainActivity` guarda o
  alerta e a rota pendente; o NavHost consome só na área autenticada.
  Mapa: `health`/`battery_health` → Ajustes; todo o resto (storm/fonte/bateria e
  desconhecidos) → Dashboard. Canal `alerts` criado em runtime (IMPORTANCE_DEFAULT).
  Foreground posta do mesmo jeito; sem permissão o sistema descarta e o detalhe
  continua guardado para a próxima abertura.

### Perfil › Notificações
Status honesto — Ativas / Desativadas (permissão) / Indisponíveis neste aparelho
(FCM ausente) / Erro de registro nomeado (device_limit/429/falha) — com botão
"Ativar notificações" quando aplicável e "Tentar registrar de novo" no erro.
Sem promessa de entrega ponta a ponta (fan-out é a fatia paralela F9C).

### Tela de registro (freeze §5)
- "Criar conta" na tela de Login → formulário (nome opcional, e-mail, senha com
  checklist factual 12–128 visível): `POST /api/auth/register` no cliente público.
- 403 flag desligada → `RegistrationDisabled`; 409 → `EmailInUse`; 400 → nomeado com
  a mensagem do servidor; 429 → janela do `Retry-After`; offline/rede → `Failed`
  com retry manual (nada enfileira). Trava de voo: duplo toque = 1 POST; senha limpa
  ao concluir qualquer desfecho; nunca em log.
- Sucesso 201 **sem** par mobile → volta ao Login com aviso "Conta criada" + e-mail
  pré-preenchido (rota `login?prefillEmail=…&registered=true`). **Com** par → sessão
  estabelecida como no login normal (loga no Dashboard e já registra o push).

## CTs novos (+20; baseline 147 → 167)

Push (`PushRepositoryTest`, 13): registro pós-sessão com payload exato; idempotência
(2º estabelecimento = 0 POST extra); rotação re-registra; rotação sem sessão guarda e
registra no login; Firebase ausente ⇒ Unavailable sem POST; 409 `device_limit`
nomeado; 429 nomeado com janela; permissão negada ⇒ Desativadas + priming persiste
(e API 32 nunca Desativadas); **ordem delete-antes-do-logout** asseverada em log
compartilhado nos dois fluxos (device e global); DELETE falho não bloqueia o logout;
notificação genérica (detalhe fora do texto); deep link conhecido/desconhecido → rota.
Registro (`RegisterViewModelTest`, 7): 403/409/400 nomeados; sucesso sem par → Login
com prefill sem sessão; com par → sessão estabelecida e tokens persistidos; duplo
toque = 1 POST; prefill+aviso no LoginViewModel.

## Números (reais)

- `:app:testDevDebugUnitTest` — **167 testes, 0 falhas** (147 + 20 novos).
- `:app:assembleDevDebug` — OK (com e sem `google-services.json`: o arquivo não
  existe no repo e o plugin ficou fora — compilou assim mesmo).
- `:app:lintDevDebug` — **0 errors / 44 warnings** (33 anteriores + 11:
  `GradleDependency` das deps novas e 1 `ImplicitSamInstance` falso-positivo no
  `@Body` do DELETE — todos warning-level; gate da missão é 0 erros).
- Trio final em ~80s (a primeira execução baixou Firebase/DataStore e levou ~3min).

## Fora deliberado (backlog nomeado)

- **Kiosk e widget**: fora — condições próprias de device real; nenhuma superfície
  morta foi criada. Donos: fatia própria com device real (PixelCraft + E2EGuardian).
- **Entrega FCM real**: fora de alcance sem credencial/`google-services.json` —
  o smoke valida registro/exibição; a entrega depende do fan-out (F9C, ApexDev) e
  da credencial do entorno.
- **Startup sem Firebase**: o `FirebaseInitProvider` do firebase-common roda na
  abertura mesmo sem o plugin; nosso código nunca toca o Firebase sem guarda, mas
  o smoke em device sem json deve confirmar abertura limpa (E2EGuardian).
- Marcadores reverificados intactos na árvore real: M3T-B1, IO do export, D1,
  `toggleSimulation` (F7L), `AdvancedDto` (F8B), B-1/F8G, SetupReady (F8J),
  skip 401 (F8L).

## Próximo passo sugerido

Review do Sentinel + smoke do registro de push (contador no backend; entrega FCM
real só com credencial do entorno).
