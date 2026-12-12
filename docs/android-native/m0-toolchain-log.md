# Log M0 — Toolchain (execução PipelineForge)

- **Marco:** M0 do `plano-build-ci-nativo.md` §1/§5, executado nesta máquina em escopo de usuário.
- **Hosts:** caminho do destino é `G:\projetos\wattflow\docs\android-native\m0-toolchain-log.md` (este arquivo).
- **Segurança:** nota "Credenciais EcoFlow (PROD)" não lida; nenhum serviço de produção chamado; `.env` real não usado; nada em `Program Files`, nenhum serviço, nenhuma elevação além da sessão escalada do terminal.

## 1. Pré-checagem (antes de instalar)

Comandos e resultados:

```text
git check-ignore -v android/local.properties
→ android/.gitignore:4:/local.properties   android/local.properties   (exit 0: IGNORADO → criação permitida)

Test-Path android\local.properties → False
java / javac (Get-Command) → NOT FOUND (ambos)
JAVA_HOME / ANDROID_HOME → vazias
%LOCALAPPDATA%\Programs\Temurin → inexistente
Espaço livre em C: → 409,8 GB
SDK hoje: platforms;android-35 · build-tools;34.0.0 e 35.0.0 (sem android-36)
```

Baseline `git status --porcelain` antes do M0: apenas arquivos não rastreados pré-existentes (`.claude`, `.gemini`, `.mcp.json`, `codeql_ssrf_fix_summary.md`, `diagnostico_automacao_2026-12-08.md`, `docs/android-native/`, `fix_summary.md`, `fix_summary_v2.md`, `pr_body.md`, `pr_production_body.md`). Nenhum código-fonte alterado por este marco.

## 2. JDK 17 portátil (Adoptium, escopo de usuário)

```powershell
$dir = "$env:LOCALAPPDATA\Programs\Temurin"
Invoke-WebRequest -Uri 'https://api.adoptium.net/v3/binary/latest/17/ga/windows/x64/jdk/hotspot/normal/eclipse' `
  -OutFile "$dir\temurin-jdk17.zip" -UseBasicParsing
# → baixado bytes=191150540 (182,3 MB)

tar -xf "$dir\temurin-jdk17.zip" -C "$dir\extract"   # Expand-Archive falhou (overload); tar do Windows OK, exit 0
# pasta interna: jdk-17.0.21.1+2 → movida para:
# C:\Users\admin\AppData\Local\Programs\Temurin\jdk-17
& "$dir\jdk-17\bin\java.exe" -version
# → openjdk version "17.0.21.1" 2026-11-17 (Temurin-17.0.21.1+2)
```

## 3. Variáveis persistidas (escopo User) e PATH

```powershell
[Environment]::SetEnvironmentVariable('JAVA_HOME', "$env:LOCALAPPDATA\Programs\Temurin\jdk-17", 'User')
[Environment]::SetEnvironmentVariable('ANDROID_HOME', "$env:LOCALAPPDATA\Android\Sdk", 'User')
[Environment]::SetEnvironmentVariable('ANDROID_SDK_ROOT', "$env:LOCALAPPDATA\Android\Sdk", 'User')
# PATH de usuário (idempotente, sem duplicar): jdk-17\bin · platform-tools · cmdline-tools\latest\bin · emulator
```

Saída real de conferência do registro e da resolução de comandos na sessão:

```text
JAVA_HOME=C:\Users\admin\AppData\Local\Programs\Temurin\jdk-17
ANDROID_HOME=C:\Users\admin\AppData\Local\Android\Sdk
PATH User contem jdk17=True
PATH User contem platform-tools=True
java   -> C:\Users\admin\AppData\Local\Programs\Temurin\jdk-17\bin\java.exe
javac  -> C:\Users\admin\AppData\Local\Programs\Temurin\jdk-17\bin\javac.exe
adb    -> C:\Users\admin\AppData\Local\Android\Sdk\platform-tools\adb.exe
sdkmanager -> C:\Users\admin\AppData\Local\Android\Sdk\cmdline-tools\latest\bin\sdkmanager.bat
```

Nota: terminais já abertos não enxergam as variáveis User novas; cada sessão deve recarregar a partir do registro ou ser reaberta:

```powershell
$env:JAVA_HOME = [Environment]::GetEnvironmentVariable('JAVA_HOME','User')
$env:ANDROID_HOME = [Environment]::GetEnvironmentVariable('ANDROID_HOME','User')
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\cmdline-tools\latest\bin;$env:ANDROID_HOME\emulator;" + $env:Path
```

## 4. Licenças e pacotes SDK

```powershell
(1..100 | ForEach-Object { 'y' }) | sdkmanager --sdk_root="$env:ANDROID_HOME" --licenses
# → "All SDK package licenses accepted." (licenses exit=0)

sdkmanager --sdk_root="$env:ANDROID_HOME" "platforms;android-36" "build-tools;36.0.0"
# → install exit=0 (100% Unzipping... android-36)
```

## 5. `android/local.properties`

Confirmado ignorado antes de criar (`android/.gitignore:4:/local.properties`, §1); conteúdo gerado:

```text
sdk.dir=C:\\Users\\admin\\AppData\\Local\\Android\\Sdk
```

`git check-ignore -v android/local.properties` continua apontando para `android/.gitignore:4` após a criação — arquivo não rastreável, como exigido.

## 6. Verificação final (saídas reais)

```text
$ java -version
openjdk version "17.0.21.1" 2026-11-17
OpenJDK Runtime Environment Temurin-17.0.21.1+2 (build 17.0.21.1+2)
OpenJDK 64-Bit Server VM Temurin-17.0.21.1+2 (build 17.0.21.1+2, mixed mode, sharing)

$ javac -version
javac 17.0.21.1

$ sdkmanager --sdk_root="$env:ANDROID_HOME" --list_installed   (filtrado)
build-tools;34.0.0  | 34.0.0 | Android SDK Build-Tools 34 | build-tools\34.0.0
build-tools;35.0.0  | 35.0.0 | Android SDK Build-Tools 35 | build-tools\35.0.0
build-tools;36.0.0  | 36.0.0 | Android SDK Build-Tools 36 | build-tools\36.0.0
emulator            | 37.3.10 | Android Emulator          | emulator
platform-tools      | 37.0.3 | Android SDK Platform-Tools | platform-tools
platforms;android-35 | 2 | Android SDK Platform 35 | platforms\android-35
platforms;android-36 | 2 | Android SDK Platform 36 | platforms\android-36

$ adb devices
List of devices attached
emulator-5554	device

$ adb devices -l
emulator-5554  device product:sdk_gphone64_x86_64 model:sdk_gphone64_x86_64 device:emu64xa transport_id:14

$ .\gradlew.bat --version        (em android/, bônus do M0-09)
Gradle 8.11.1 · Kotlin 2.0.20 · Groovy 3.0.22
Launcher JVM: 17.0.21.1 (Eclipse Adoptium 17.0.21.1+2)
Daemon JVM: C:\Users\admin\AppData\Local\Programs\Temurin\jdk-17
OS: Windows 11 10.0 amd64
```

Nenhum download falhou. Única falha de ferramenta no caminho: `Expand-Archive` do PowerShell 5.1 não aceitou o ZIP do Adoptium (erro de overload); contornado com o `tar` do Windows (exit 0), sem impacto no resultado. Nenhum código-fonte foi alterado e nenhum commit foi feito; `git status --porcelain` ao final mostra somente os não rastreados pré-existentes (§1) mais este log em `docs/android-native/`.

## 7. Como desfazer

```powershell
# Variáveis de usuário:
[Environment]::SetEnvironmentVariable('JAVA_HOME', $null, 'User')
[Environment]::SetEnvironmentVariable('ANDROID_HOME', $null, 'User')
[Environment]::SetEnvironmentVariable('ANDROID_SDK_ROOT', $null, 'User')
# PATH de usuário: remover as entradas jdk-17\bin, platform-tools, cmdline-tools\latest\bin e emulator
# JDK portátil:
Remove-Item "$env:LOCALAPPDATA\Programs\Temurin\jdk-17" -Recurse -Force
Remove-Item "$env:LOCALAPPDATA\Programs\Temurin\temurin-jdk17.zip" -Force
# Pacotes instalados neste M0 (com JAVA_HOME ainda válido):
sdkmanager --sdk_root="$env:LOCALAPPDATA\Android\Sdk" --uninstall "platforms;android-36" "build-tools;36.0.0"
# Arquivo gerado:
Remove-Item 'G:\projetos\wattflow\android\local.properties' -Force
```

Não desfazer (pré-existentes): SDK, `android-35`, build-tools 34/35, licenças anteriores e o AVD `televault`.
