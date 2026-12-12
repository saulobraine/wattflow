import React, { useState, FormEvent } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import {
  Zap,
  Lock,
  Mail,
  AlertCircle,
  ArrowRight,
  ShieldCheck,
  ArrowLeft,
  Eye,
  EyeOff,
  Fingerprint,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { toast } from "../hooks/use-toast";
import { TransitionLink } from "../components/TransitionLink";
import { transitionNavigate } from "../utils/transitionNavigate";

export default function LoginPage() {
  const router = useRouter();
  const { refreshUser } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [totpToken, setTotpToken] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, rememberMe }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        if (response.status === 429) {
          const message =
            data.message || "Muitas tentativas de login. Aguarde alguns instantes e tente novamente.";
          setErrorMessage(message);
          toast({ title: "Muitas tentativas", description: message, variant: "destructive" });
          return;
        }
        const message = data.message || "Credenciais inválidas.";
        setErrorMessage(message);
        toast({ title: "Falha no login", description: message, variant: "destructive" });
        return;
      }

      if (data.requiresTwoFactor && data.challengeToken) {
        setChallengeToken(data.challengeToken);
        setTotpToken("");
        toast({
          title: "Verificação 2FA",
          description: "Informe o código TOTP de 6 dígitos do seu autenticador.",
          variant: "default",
        });
        return;
      }

      toast({
        title: "Login realizado",
        description: "Bem-vindo de volta ao WattFlow.",
        variant: "success",
      });
      await refreshUser();
      transitionNavigate(router, "/");
    } catch {
      const message = "Erro ao conectar com o servidor.";
      setErrorMessage(message);
      toast({ title: "Erro de conexão", description: message, variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  const handleTwoFactorSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!challengeToken) return;

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/auth/login-2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeToken,
          token: totpToken,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        if (response.status === 429) {
          const message =
            data.message || "Muitas tentativas de verificação. Aguarde alguns instantes e tente novamente.";
          setErrorMessage(message);
          toast({ title: "Muitas tentativas", description: message, variant: "destructive" });
          return;
        }
        const message = data.message || "Código 2FA inválido ou expirado.";
        setErrorMessage(message);
        toast({ title: "Falha na verificação 2FA", description: message, variant: "destructive" });
        return;
      }

      toast({
        title: "Autenticação confirmada",
        description: "Verificação em duas etapas concluída com sucesso.",
        variant: "success",
      });
      await refreshUser();
      transitionNavigate(router, "/");
    } catch {
      const message = "Erro ao validar o código de autenticação.";
      setErrorMessage(message);
      toast({ title: "Erro de conexão", description: message, variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  const handleBackToLogin = () => {
    setChallengeToken(null);
    setTotpToken("");
    setErrorMessage(null);
  };

  // Controles presentes no design 01-login sem endpoint correspondente em /api/auth/*.
  // Feedback explícito para não deixar link/botão morto (ver Divergência de escopo).
  const handleForgotPassword = () => {
    toast({
      title: "Recuperação indisponível",
      description: "O fluxo de recuperação de senha ainda não está habilitado.",
      variant: "default",
    });
  };

  const [isPasskeyLoading, setIsPasskeyLoading] = useState(false);

  function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function bytesToBase64Url(bytes: Uint8Array): string {
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  const handlePasskeyLogin = async () => {
    if (!window.PublicKeyCredential) {
      const message = "Este navegador não suporta passkeys (WebAuthn).";
      setErrorMessage(message);
      toast({ title: "Passkey indisponível", description: message, variant: "destructive" });
      return;
    }

    setIsPasskeyLoading(true);
    setErrorMessage(null);

    try {
      const challengeRes = await fetch("/api/auth/passkey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CHALLENGE", rememberMe }),
      });
      const challengeJson = await challengeRes.json().catch(() => ({}));
      if (!challengeJson.success || !challengeJson.data?.challenge) {
        throw new Error(challengeJson.message || "Falha ao gerar desafio WebAuthn.");
      }

      const { challenge, rpId } = challengeJson.data;
      const credential = (await navigator.credentials.get({
        publicKey: {
          challenge: base64UrlToBytes(challenge),
          rpId: rpId || window.location.hostname,
          userVerification: "required",
          timeout: 60000,
        },
      })) as PublicKeyCredential | null;

      if (!credential) {
        throw new Error("A autenticação por passkey foi cancelada.");
      }

      const assertion = credential.response as AuthenticatorAssertionResponse;
      const authRes = await fetch("/api/auth/passkey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "AUTHENTICATE",
          credentialId: bytesToBase64Url(new Uint8Array(credential.rawId)),
          authenticatorData: bytesToBase64Url(new Uint8Array(assertion.authenticatorData)),
          clientDataJSON: bytesToBase64Url(new Uint8Array(assertion.clientDataJSON)),
          signature: bytesToBase64Url(new Uint8Array(assertion.signature)),
          userHandle: assertion.userHandle
            ? bytesToBase64Url(new Uint8Array(assertion.userHandle))
            : null,
          transports:
            (credential as PublicKeyCredential & { getTransports?: () => string[] }).getTransports?.() ??
            undefined,
          rememberMe,
        }),
      });
      const authJson = await authRes.json().catch(() => ({}));

      if (!authRes.ok || !authJson.success) {
        const message = authJson.message || "Falha na autenticação por passkey.";
        setErrorMessage(message);
        toast({ title: "Falha no login", description: message, variant: "destructive" });
        return;
      }

      if (authJson.requiresTwoFactor && authJson.challengeToken) {
        setChallengeToken(authJson.challengeToken);
        setTotpToken("");
        toast({
          title: "Passkey verificada",
          description: "Informe o código TOTP de 6 dígitos para concluir o login.",
          variant: "default",
        });
        return;
      }

      toast({
        title: "Login realizado",
        description: "Bem-vindo de volta ao WattFlow.",
        variant: "success",
      });
      await refreshUser();
      transitionNavigate(router, "/");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Erro ao autenticar com passkey.";
      // AbortError do prompt do autenticador = cancelamento pelo usuário, sem ruído de erro.
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setErrorMessage(message);
      toast({ title: "Falha no login", description: message, variant: "destructive" });
    } finally {
      setIsPasskeyLoading(false);
    }
  };

  return (
    <>
      <Head>
        <title>Entrar na Conta | WattFlow</title>
      </Head>
      <div className="bg-obsidian-900 text-slate-200 font-sans min-h-screen flex flex-col justify-between relative selection:bg-emerald-500/20 selection:text-emerald-400 overflow-x-hidden animate-fade-in">
        {/* Subtle technical grid and ambient radial spotlight */}
        <div className="fixed inset-0 bg-grid-pattern pointer-events-none" />
        <div className="fixed inset-0 radial-glow pointer-events-none" />

        {/* Top bar telemetry badge */}
        <header className="w-full relative z-10 px-4 sm:px-6 py-4 flex items-center justify-between border-b border-obsidian-600/30">
          <div className="flex items-center gap-3">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-[4px] bg-obsidian-850 border border-obsidian-600/60 font-mono text-[11px] text-slate-400 whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>
                TELEMETRIA EMS: <strong className="text-slate-200">ONLINE</strong>
              </span>
            </div>
            <div className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1 rounded-[4px] bg-obsidian-850/60 border border-obsidian-600/40 font-mono text-[11px] text-slate-500">
              <span>WATTFLOW GATEWAY</span>
            </div>
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500">
            <Lock className="w-3.5 h-3.5 shrink-0 text-emerald-400/80" aria-hidden="true" />
            <span className="hidden sm:inline">ENCLAVE TLS 1.3 / FIDO2</span>
          </div>
        </header>

        {/* Central Authentication Container */}
        <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-8">
          <div className="w-full max-w-[440px] animate-card stagger-1">
            {/* Header: Logo & Titles */}
            <div className="text-center mb-8">
              <div className="inline-flex items-center justify-center p-3 rounded-[8px] bg-obsidian-800 border border-obsidian-600/80 shadow-lg shadow-emerald-950/30 mb-4">
                <div className="w-10 h-10 rounded-[6px] bg-obsidian-850 flex items-center justify-center border border-emerald-500/30">
                  <Zap className="w-6 h-6 text-emerald-400 drop-shadow-[0_0_8px_rgba(16,185,129,0.5)]" aria-hidden="true" />
                </div>
              </div>

              <div className="flex items-center justify-center gap-2 mb-2">
                <h1 className="text-2xl font-bold tracking-tight text-white font-sans">WattFlow</h1>
              </div>
              <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
                Acesse sua conta para gerenciar seu orquestrador de energia
              </p>
            </div>

            {/* Main Login Card */}
            <div className="bg-obsidian-800 border border-obsidian-600 rounded-[8px] p-6 sm:p-7 shadow-2xl shadow-black/80 backdrop-blur-sm relative">
              {/* Header decor strip inside card */}
              <div className="flex items-center justify-between pb-4 mb-5 border-b border-obsidian-600/60 font-mono text-[11px]">
                <span className="text-slate-400 flex items-center gap-1.5 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  AUTENTICAÇÃO DO BARRAMENTO
                </span>
                <span className="text-slate-500">LOCAL ATS #01</span>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="animate-alert mb-5 p-3.5 rounded-[6px] bg-rose-500/10 border border-rose-500/40 text-rose-300 flex items-center gap-3 text-xs sm:text-sm"
                >
                  <AlertCircle className="w-5 h-5 shrink-0 text-rose-400" aria-hidden="true" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {challengeToken ? (
                <form onSubmit={handleTwoFactorSubmit} className="space-y-4">
                  <div className="p-3.5 rounded-[6px] bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-3">
                    <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-emerald-300">
                        Verificação em Duas Etapas (2FA)
                      </div>
                      <p className="text-xs text-slate-300">
                        Informe o código TOTP de 6 dígitos gerado pelo seu aplicativo autenticador.
                      </p>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="login-totp-input"
                      className="block font-mono text-[11px] font-medium tracking-wider text-slate-300 uppercase mb-1.5"
                    >
                      Código TOTP (6 dígitos)
                    </label>
                    <input
                      id="login-totp-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      required
                      autoFocus
                      value={totpToken}
                      onChange={(e) => setTotpToken(e.target.value.replace(/\D/g, ""))}
                      placeholder="000000"
                      className="w-full px-4 py-3 min-h-[44px] rounded-[6px] bg-obsidian-850 border border-obsidian-600 text-slate-100 text-center font-mono text-xl tracking-[0.25em] sm:tracking-[0.35em] focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/50 transition-all"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading || totpToken.length !== 6}
                    aria-label="Verificar código 2FA e entrar"
                    className="w-full py-2.5 px-4 min-h-[44px] rounded-[6px] bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 text-obsidian-950 font-semibold font-sans text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition-all duration-150 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed group"
                  >
                    <span>{isLoading ? "Verificando..." : "Verificar e Entrar"}</span>
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={handleBackToLogin}
                    disabled={isLoading}
                    className="w-full py-2.5 px-3 min-h-[44px] rounded-[6px] text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-obsidian-750 transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Voltar ao login</span>
                  </button>
                </form>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  {/* Field: E-MAIL */}
                  <div>
                    <label
                      className="font-mono text-[11px] font-medium tracking-wider text-slate-300 uppercase mb-1.5 flex items-center justify-between"
                      htmlFor="login-email-input"
                    >
                      <span>E-MAIL</span>
                      <span className="text-[10px] text-slate-500 font-normal">Identificador</span>
                    </label>
                    <div className="relative group">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500 group-focus-within:text-emerald-400 transition-colors">
                        <Mail className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <input
                        id="login-email-input"
                        name="email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="nome@exemplo.com"
                        className="w-full pl-10 pr-4 py-2.5 min-h-[44px] sm:min-h-0 bg-obsidian-850 border border-obsidian-600 rounded-[6px] text-base sm:text-sm text-slate-100 placeholder-slate-600 font-mono focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/50 transition-all duration-150"
                      />
                    </div>
                  </div>

                  {/* Field: SENHA */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        className="font-mono text-[11px] font-medium tracking-wider text-slate-300 uppercase"
                        htmlFor="login-password-input"
                      >
                        SENHA
                      </label>
                      <button
                        type="button"
                        onClick={handleForgotPassword}
                        className="font-mono text-[10px] text-emerald-400 hover:text-emerald-300 hover:underline transition-colors cursor-pointer"
                      >
                        Esqueceu a chave?
                      </button>
                    </div>
                    <div className="relative group">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500 group-focus-within:text-emerald-400 transition-colors">
                        <Lock className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <input
                        id="login-password-input"
                        name="password"
                        type={showPassword ? "text" : "password"}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Insira sua senha mestre"
                        className="w-full pl-10 pr-10 py-2.5 min-h-[44px] sm:min-h-0 bg-obsidian-850 border border-obsidian-600 rounded-[6px] text-base sm:text-sm text-slate-100 placeholder-slate-600 font-mono focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/50 transition-all duration-150"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label="Alternar visibilidade da senha"
                        className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Checkbox: Manter conectado */}
                  <div className="pt-1 flex items-center">
                    <label
                      htmlFor="login-remember-me"
                      className="flex items-center gap-2.5 cursor-pointer select-none min-h-[32px] sm:min-h-0"
                    >
                      <input
                        id="login-remember-me"
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-4 h-4 rounded-[4px] bg-obsidian-850 border-obsidian-600 text-emerald-500 focus:ring-0 focus:ring-offset-0 focus:outline-none accent-emerald-500 cursor-pointer"
                      />
                      <span className="text-xs text-slate-300 font-sans">
                        Manter conectado por 30 dias
                      </span>
                    </label>
                  </div>

                  {/* Primary Submit Button */}
                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={isLoading}
                      aria-label="Entrar no WattFlow"
                      className="w-full py-2.5 px-4 min-h-[44px] rounded-[6px] bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 text-obsidian-950 font-semibold font-sans text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition-all duration-150 group cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <span>{isLoading ? "Entrando..." : "Entrar no WattFlow"}</span>
                      <span
                        className="font-mono text-base transform group-hover:translate-x-0.5 transition-transform"
                        aria-hidden="true"
                      >
                        →
                      </span>
                    </button>
                  </div>

                  {/* Passkey / Hardware FIDO2 */}
                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={isPasskeyLoading}
                      onClick={handlePasskeyLogin}
                      className="w-full py-2 px-3 min-h-[44px] sm:min-h-0 rounded-[6px] bg-obsidian-850 hover:bg-obsidian-750 border border-obsidian-600/70 text-slate-300 font-mono text-[11px] flex items-center justify-center gap-2 text-center transition-colors cursor-pointer"
                    >
                      <Fingerprint className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                      <span>{isPasskeyLoading ? "Aguardando passkey..." : "Autenticar com Passkey / Hardware FIDO2"}</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Discreet Card Footer */}
              <div className="mt-6 pt-5 border-t border-obsidian-600/60 text-center font-sans text-xs text-slate-400">
                Ainda não possui uma conta?{" "}
                <TransitionLink
                  href="/register"
                  className="text-emerald-400 hover:text-emerald-300 font-medium ml-1 inline-flex items-center gap-1 hover:underline"
                >
                  Criar Conta (BYOK)
                </TransitionLink>
              </div>
            </div>

            {/* Peripheral Status / Security note */}
            <div className="mt-6 flex items-center justify-between px-2 font-mono text-[10px] text-slate-600">
              <span className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-slate-600" />
                ECOFLOW API v2
              </span>
              <span>MODBUS RTU / ATS COMPLIANT</span>
              <span>PEUKERT v1.8</span>
            </div>
          </div>
        </main>

        {/* Global Footer */}
        <footer className="w-full relative z-10 px-6 py-4 border-t border-obsidian-600/30 flex flex-col sm:flex-row items-center justify-between text-[11px] text-slate-500 font-mono gap-2">
          <div>SISTEMA ATS INTEGRADO • ECOFLOW POWER OCEAN</div>
          <div>wattflow - desenvolvido com ♥ por Braine • V2.4 PRO</div>
        </footer>
      </div>
    </>
  );
}
