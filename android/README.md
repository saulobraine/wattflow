# WattFlow para Android

O APK abre a PWA WattFlow em uma Trusted Web Activity (TWA), usando o Android Browser Helper. O navegador mantém a sessão, o service worker, os downloads e as APIs web. A interface e as APIs continuam na mesma origem Next.js. Quando a associação de domínio não é validada, o navegador exibe uma Custom Tab com barra de endereço.

## Inventário

| Rota | Fluxos existentes e APIs |
| --- | --- |
| `/` | Dashboard, estado EcoFlow/ATS, telemetria SSE, tarifa, modo tempestade e controle. `dashboard-status`, `telemetry/stream`, `tariff/status`, `storm-mode`, `test-control`, `weather/forecast`. |
| `/login`, `/register` | E-mail e senha, TOTP no login, cadastro condicionado a `ALLOW_PUBLIC_REGISTRATION`. `auth/login`, `auth/login-2fa`, `auth/register`. |
| `/profile` | Perfil, senha, TOTP, lista e remoção de passkeys e logout. `auth/me`, `auth/profile`, `auth/change-password`, `auth/2fa`, `auth/passkey`, `auth/logout`. A versão web retorna 501 para criar passkeys e o login atual usa senha. |
| `/settings` | Configuração EcoFlow BYOK, descoberta de dispositivos, geolocalização e teste de notificações. `settings`, `devices/discover`, `test-notification`. |
| `/automations` | Gatilhos e perfis de carga. `automations`, `appliances`. |
| `/statistics` | Histórico, indicadores, bateria, ROI e exportação de relatórios. `statistics`, `statistics/history`, `statistics/export`, `battery/health`, `finance/payback`, `reports/export`. |
| `/kiosk` | Painel de acompanhamento e telemetria para exibição contínua. |
| Infraestrutura | `health`, `sync`, `mqtt-stream` e `cron/daily-report` continuam no servidor. |

As APIs da tabela usam o prefixo `/api/`. A sessão é persistida no servidor e o cookie usa `HttpOnly`, `SameSite=Lax` e `Secure` em produção. O navegador da TWA conserva esses atributos e aplica as mesmas regras de origem. O service worker oferece a tela offline da PWA. Telemetria, automação, histórico e autenticação dependem do servidor.

## Build debug

Requisitos de build incluem JDK 17, Android SDK Platform 36 e Build Tools 35.0.0. Configure `JAVA_HOME` e `ANDROID_HOME` no ambiente. O projeto usa Gradle Wrapper 8.11.1 com SHA-256 fixado, AGP 8.9.2, Android Browser Helper 2.6.2, minSdk 23 e targetSdk 35. Para manter o checkout livre de artefatos, copie a pasta `android` para um diretório isolado e rode os comandos nessa cópia.

```powershell
.\gradlew.bat :app:assembleDebug :app:lintDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb reverse tcp:3000 tcp:3000
adb shell am start -n app.wattflow.android.debug/app.wattflow.android.WattFlowActivity
```

O APK debug padrão abre `http://127.0.0.1:3000/` do dispositivo. Com `adb reverse`, essa porta aponta para o WattFlow dev na máquina que executa o ADB. Execute o servidor com `npm run dev -- -H 127.0.0.1 -p 3000` em um checkout descartável, com PostgreSQL de teste, segredos próprios de teste, `ALLOW_PUBLIC_REGISTRATION=true` e `DISABLE_LOCAL_CRON=true`. Use `npm run prisma:push` somente com a URL do banco de teste confirmada. Use uma conta sintética e mantenha a instalação sem credenciais EcoFlow ou de notificações reais. Simule respostas das integrações em ambiente de teste para validar telemetria e controles com dados.

Para usar um WattFlow de teste em HTTPS, faça outro build com `-PwattflowDebugOrigin=https://wattflow-test.example`, substituindo o domínio reservado pelo host de teste. A URL é definida no build e mantida fixa pelo launcher. Um navegador Android compatível com TWA ou Custom Tabs precisa estar instalado.

### Backend local para o smoke

Configure `DATABASE_URL` para o PostgreSQL descartável e `ENCRYPTION_KEY` com 32 bytes aleatórios codificados em 64 caracteres hexadecimais para exercitar o TOTP. No checkout de teste, com essas variáveis e as flags acima no ambiente, rode `npm ci`, `npm run prisma:push` e `npm run dev -- -H 127.0.0.1 -p 3000`. No host do ADB, `curl.exe -f http://127.0.0.1:3000/api/health` deve retornar HTTP 200 com `status: healthy`. Confirme a conectividade com o banco cadastrando a conta sintética pelo app.

Esse setup permite validar navegação, sessão e TOTP com o backend real em banco descartável. O cenário de telemetria e controle exige fixtures ou stubs separados. `DISABLE_LOCAL_CRON=true` desativa a coleta automática local e a documentação de smoke pressupõe integrações simuladas para esses fluxos.

### Telemetria e controles com fixtures locais

Com o backend descartável ativo em `127.0.0.1:3000`, execute na raiz do repositório `node e2e/fixtures/android-proxy.mjs`. O proxy escuta somente em `127.0.0.1:3001`. No computador, abra `http://127.0.0.1:3001/`. Para o APK debug existente, o responsável pelo emulador aponta a porta 3000 do dispositivo para a porta 3001 do host com `adb -s SERIAL reverse tcp:3000 tcp:3001`. Ao terminar, restaure o encaminhamento anterior, `adb -s SERIAL reverse tcp:3000 tcp:3000`.

Use uma conta sintética do banco descartável. O proxy encaminha autenticação, páginas e leituras locais selecionadas ao Next.js. A configuração de teste mostra identificadores fictícios para habilitar os botões de controle. Telemetria, saúde da bateria, estatísticas, controles, sincronização e modo tempestade são atendidos pelo proxy. Descoberta de dispositivos, previsão meteorológica, notificações e coleta MQTT ficam bloqueadas. A garantia se aplica às requisições feitas pelo proxy. Mantenha o upstream descartável em loopback com a coleta automática desativada.

1. O primeiro stream inicia a sequência compartilhada por todas as conexões daquela conta. Confira 95% / 1.400 W / 420 W e depois 72% / 620 W / 180 W. Todos os streams iniciais fecham em 6 segundos. Nos 7 segundos seguintes, o polling deve mostrar 48% / 240 W / 0 W com saída AC desligada. Após a recuperação, o stream mantém 87% / 910 W / 360 W e o indicador deve voltar para tempo real.
2. Em Estatísticas, compare os filtros `24h`, `7d` e `Hoje vs Ontem`. As séries sintéticas mudam por faixa. O comparativo contém pontos de hoje e de ontem.
3. Em Configurações, teste leitura, desligamento e acionamento de saída AC. Cancele uma confirmação e tente outra com texto inválido. A confirmação válida deve gerar um único POST. O terminal do proxy registra apenas a ação, o cenário e a contagem. Reinicie com `node e2e/fixtures/android-proxy.mjs failure` para a falha de negócio HTTP 200 e com `node e2e/fixtures/android-proxy.mjs rate-limit` para HTTP 429 com `Retry-After: 30`. Reiniciar também repõe a sequência SSE e o estado dos controles.

## Release e Digital Asset Links

O responsável pela distribuição deve configurar `wattflowCanonicalOrigin` com a origem HTTPS canônica sob controle do projeto. Forneça-a como propriedade protegida do processo de release. `assembleRelease` falha sem essa propriedade, mesmo se o override de debug estiver definido. Como o repositório não declara uma origem canônica, a configuração não traz um destino de produção predefinido. A assinatura de distribuição é aplicada pelo processo de entrega.

```powershell
.\gradlew.bat :app:assembleRelease "-PwattflowCanonicalOrigin=$env:WATTFLOW_CANONICAL_ORIGIN"
```

Para validar a compilação, o bundle e o lint sem um host ativo, rode `./gradlew.bat :app:assembleRelease :app:bundleRelease :app:lintRelease -PwattflowCanonicalOrigin=https://wattflow-test.example` no PowerShell. O APK e o AAB saem sem assinatura em `app/build/outputs/apk/release/` e `app/build/outputs/bundle/release/`, respectivamente. Execute `:app:assembleRelease` e `:app:bundleRelease` separadamente sem a propriedade canônica, inclusive com apenas `wattflowDebugOrigin` definido. Ambos devem falhar quando o Gradle resolver a origem dos recursos de release.

Confira os recursos empacotados com `aapt2 dump resources <apk>` e busque `wattflow_url` e `asset_statements`. O debug padrão deve conter a URL de loopback e `[]`. Os APKs configurados para HTTPS devem conter a URL da variante e a declaração DAL com a mesma origem. Em cada variante, repita o build com a propriedade da outra variante definida como `http://invalido.example` para confirmar o isolamento.

No host canônico, publique `/.well-known/assetlinks.json` com HTTPS, resposta direta 200 e `Content-Type: application/json`. Use o SHA-256 do certificado que assina o APK entregue, obtido com `apksigner verify --print-certs <apk>`. Se a Play Store assinar a distribuição, use o certificado de assinatura de apps da Play. Use apenas `app.wattflow.android` no host de produção.

```json
[
  {
    "relation": ["delegate_permission/common.handle_all_urls"],
    "target": {
      "namespace": "android_app",
      "package_name": "app.wattflow.android",
      "sha256_cert_fingerprints": ["<SHA-256 do certificado de distribuição>"]
    }
  }
]
```

Confirme o status e o corpo com `curl.exe -i https://HOST_CANONICO/.well-known/assetlinks.json`, confira o pacote e o fingerprint contra o APK e abra o aplicativo assinado em um Android com Chrome para confirmar a tela cheia sem barra de origem. Para testar a associação em homologação, use o host e o certificado de homologação com `app.wattflow.android.debug`.

O Gradle gera a declaração no sentido app → site no recurso `asset_statements`, referenciado no manifesto. A propriedade de origem precisa corresponder ao esquema, host e porta efetivos da PWA aberta. Use `apksigner verify --print-certs` no APK debug de homologação para obter o certificado daquele build e publique a declaração site → app no próprio host de homologação. Para diagnosticar falhas no dispositivo, use `adb logcat -d | Select-String 'OriginVerifier|digital_asset_links'`. Consulte o [guia de integração de TWA do Chrome](https://developer.chrome.com/docs/android/trusted-web-activity/integration-guide/).

### Validação da área útil em homologação

Neste projeto, fullscreen é a TWA verificada sem a barra de origem do navegador. Os controles do sistema Android seguem o modo de navegação do dispositivo. O Chrome define o viewport efetivo e os insets de tela. A PWA usa `viewport-fit=cover` e `env(safe-area-inset-*)` no shell.

1. Faça um build com `-PwattflowDebugOrigin=https://HOST_HOMOLOGACAO`, obtenha o fingerprint do APK debug e publique o DAL para `app.wattflow.android.debug` no mesmo host. O Chrome do dispositivo deve alcançar a PWA e o arquivo DAL por HTTPS com certificado confiável. Abra pelo ícone e confirme que a barra de origem desaparece. O debug padrão em loopback serve para o smoke em Custom Tab. O host reservado `wattflow-test.example` serve para validar o empacotamento.
2. Nos dois modos, cubra viewports CSS efetivos de 360×780, 412×915 e 800×1280 e rode o cenário em retrato e paisagem. Registre o tamanho obtido no Chrome, inclusive com o teclado aberto. Confirme cinco abas acessíveis, gráficos e controles sem overflow horizontal e navegação e CTA acima dos insets. Abra um formulário e verifique que o teclado permite alcançar, preencher e enviar os campos.
3. A partir de uma rota autenticada, siga um link interno e use Back para voltar. Abra um link de teste de outra origem e confira a indicação de origem do navegador. Volte à página original e confira o retorno à TWA sem barra e a sessão ativa. Repita o retorno na Custom Tab. Use conta e links sintéticos.
4. Marque explicitamente **Manter conectado por 30 dias**, entre pelo APK e confirme `isAuthenticated: true` em `/api/auth/me`. Repita a verificação ao voltar pelos Recentes e após fechar o Chrome e reabrir pelo ícone. Registre separadamente um teste com `am force-stop` e o intervalo entre o login e o encerramento. Para diagnóstico, registre somente a presença e a validade do cookie e o booleano de autenticação. Após logout e Back, `/api/auth/me` deve indicar `isAuthenticated: false`.

No controle em Custom Tab com Android 15 e Chrome 124, a opção marcada gerou um cookie de 30 dias. O fechamento normal da aba preservou a sessão e manteve o processo do Chrome ativo. No `force-stop`, o cookie desapareceu após cerca de 1,75 segundo desde o início do login e sobreviveu após uma espera de cerca de 51 segundos, com a mesma expiração e sessão ativa. Com a opção desmarcada, `rememberMe=false` gerou um cookie persistente de 24 horas, que também manteve a expiração e a sessão após 50 segundos de espera e `force-stop`. O padrão é compatível com a gravação em lote de cookies persistentes pelo Chromium. A TWA HTTPS verificada ainda precisa do mesmo controle. [Código do armazenamento de cookies no Chromium 124](https://chromium.googlesource.com/chromium/src/+/refs/tags/124.0.6367.219/net/extras/sqlite/sqlite_persistent_cookie_store.cc)

## Smoke Android

1. Abrir pelo ícone, confirmar a origem esperada e verificar o fallback em loopback.
2. Cadastrar conta sintética, entrar com senha, ativar TOTP, sair e entrar novamente com TOTP. Fechar e reabrir para verificar persistência. Fazer logout e verificar redirecionamento ao tentar rota protegida.
3. Navegar pelo dashboard, configurações, automações, estatísticas, perfil e kiosk. Conferir voltar do Android, links que abrem outra aba, exportação e downloads.
4. Com telemetria e integrações simuladas, verificar atualização dos dados, criação/edição de automação, exportação com histórico e resposta de controle sem equipamento real.
5. Em HTTPS de teste com associação válida, confirmar TWA sem barra. Testar a tela offline, geolocalização mediante permissão e reconexão da telemetria.

A certificação dos fluxos depende do smoke em Android com um backend de teste. A paridade é com as capacidades da PWA atual, inclusive suas limitações de passkeys e de uso offline.
