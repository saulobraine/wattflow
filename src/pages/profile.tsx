import React, { useEffect, useMemo, useState } from "react";
import { Layout } from "../components/Layout";
import { useAuth } from "../context/AuthContext";
import { toast } from "../hooks/use-toast";
import {
  User,
  Mail,
  Clock,
  CalendarDays,
  Router,
  IdCard,
  Key,
  ShieldCheck,
  ShieldAlert,
  AlertCircle,
  AlertTriangle,
  Fingerprint,
  Lock,
  Usb,
  Info,
  LogOut,
  MonitorSmartphone,
  Laptop,
  Terminal,
  X,
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  Circle,
  Trash2,
  Plus,
  Copy,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Save,
} from "lucide-react";

interface PasskeyItem {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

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

interface ProfileData {
  id: string;
  email: string;
  fullName: string | null;
  twoFactorEnabled: boolean;
  createdAt: string;
  passkeysCount: number;
  passkeys: PasskeyItem[];
}

interface ActiveSession {
  id: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: string | null;
  lastSeenAt: string | null;
  expiresAt: string | null;
  isCurrent: boolean;
}

export default function ProfilePage() {
  const { user, refreshUser } = useAuth();

  const [profileData, setProfileData] = useState<ProfileData | null>(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);

  // Form Dados Pessoais
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [profileCurrentPassword, setProfileCurrentPassword] = useState("");
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const isEmailChanged = Boolean(
    profileData && email.trim().toLowerCase() !== profileData.email.trim().toLowerCase()
  );

  // Form Troca de Senha
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // 2FA State
  const [isSettingUp2FA, setIsSettingUp2FA] = useState(false);
  const [totpSecret, setTotpSecret] = useState("");
  const [totpToken, setTotpToken] = useState("");
  const [enableTwoFactorPassword, setEnableTwoFactorPassword] = useState("");
  const [qrCodeUrl, setQrCodeUrl] = useState("");
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [isVerifying2FA, setIsVerifying2FA] = useState(false);
  const [twoFactorFeedback, setTwoFactorFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [disablePassword, setDisablePassword] = useState("");
  const [isDisabling2FA, setIsDisabling2FA] = useState(false);
  const [showDisableModal, setShowDisableModal] = useState(false);

  // Passkey State
  const [isPasskeySupported, setIsPasskeySupported] = useState(false);
  const [passkeyName, setPasskeyName] = useState("");
  const [isCreatingPasskey, setIsCreatingPasskey] = useState(false);
  const [passkeyFeedback, setPasskeyFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [deletingPasskeyId, setDeletingPasskeyId] = useState<string | null>(null);

  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = useState(true);
  const [sessionsError, setSessionsError] = useState(false);
  const [isRevoking, setIsRevoking] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);

  const fetchProfile = async () => {
    try {
      const response = await fetch("/api/auth/profile");
      const json = await response.json();
      if (json.success && json.data) {
        setProfileData(json.data);
        setFullName(json.data.fullName || "");
        setEmail(json.data.email || "");
      }
    } catch (err) {
      console.error("Erro ao carregar dados do perfil:", err);
    } finally {
      setIsLoadingProfile(false);
    }
  };

  useEffect(() => {
    fetchProfile();
    loadSessions();
    if (typeof window !== "undefined" && window.PublicKeyCredential) {
      setIsPasskeySupported(true);
    }
  }, []);

  const loadSessions = async () => {
    setIsLoadingSessions(true);
    setSessionsError(false);
    try {
      const response = await fetch("/api/auth/sessions");
      const json = await response.json();
      if (response.ok && json.success && json.data) {
        setSessions(Array.isArray(json.data.sessions) ? json.data.sessions : []);
      } else {
        setSessionsError(true);
        toast({
          title: "Erro ao carregar sessões",
          description: json.message || "Não foi possível carregar as sessões.",
          variant: "destructive",
        });
      }
    } catch {
      setSessionsError(true);
      toast({
        title: "Erro de conexão",
        description: "Não foi possível carregar as sessões.",
        variant: "destructive",
      });
    } finally {
      setIsLoadingSessions(false);
    }
  };

  const formatSessionDate = (iso: string | null) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  // Revogar todas as OUTRAS sessões (mantém a atual)
  const handleRevokeOtherSessions = async () => {
    if (typeof window !== "undefined" && !window.confirm("Encerrar todas as outras sessões ativas? A sessão atual permanecerá conectada.")) {
      return;
    }
    setIsRevoking(true);
    try {
      const response = await fetch("/api/auth/sessions", { method: "DELETE" });
      const json = await response.json();
      if (response.ok && json.success) {
        const count = json.data?.revokedCount ?? 0;
        toast({
          title: count > 0 ? "Sessões encerradas" : "Nenhuma outra sessão",
          description:
            count > 0
              ? `${count} sessão(ões) encerrada(s) com sucesso.`
              : "Não havia outras sessões ativas para encerrar.",
          variant: count > 0 ? "success" : "default",
        });
        await loadSessions();
      } else {
        toast({
          title: "Erro ao encerrar sessões",
          description: json.message || "Falha ao encerrar as sessões.",
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: "Erro de conexão",
        description: "Não foi possível encerrar as sessões.",
        variant: "destructive",
      });
    } finally {
      setIsRevoking(false);
    }
  };

  // Revogar uma sessão específica
  const handleRevokeSession = async (id: string) => {
    if (typeof window !== "undefined" && !window.confirm("Revogar esta sessão?")) {
      return;
    }
    setRevokingSessionId(id);
    try {
      const response = await fetch(`/api/auth/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
      const json = await response.json();
      if (response.status === 400) {
        toast({
          title: "Não foi possível revogar",
          description: json.message || "Não é possível revogar a sessão atual.",
          variant: "destructive",
        });
      } else if (response.status === 404) {
        toast({
          title: "Sessão não encontrada",
          description: json.message || "Sessão não encontrada ou já revogada.",
          variant: "destructive",
        });
      } else if (response.ok && json.success) {
        toast({
          title: "Sessão revogada",
          description: json.message || "Sessão revogada com sucesso.",
          variant: "success",
        });
        await loadSessions();
      } else {
        toast({
          title: "Erro ao revogar sessão",
          description: json.message || "Falha ao revogar a sessão.",
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: "Erro de conexão",
        description: "Não foi possível revogar a sessão.",
        variant: "destructive",
      });
    } finally {
      setRevokingSessionId(null);
    }
  };

  // Atualizar dados de Perfil (Nome e E-mail)
  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);

    if (isEmailChanged && !profileCurrentPassword) {
      const message = "Informe sua senha atual para confirmar a alteração do endereço de e-mail.";
      setProfileFeedback({
        type: "error",
        message,
      });
      toast({ title: "Confirmação necessária", description: message, variant: "destructive" });
      return;
    }

    setIsUpdatingProfile(true);

    try {
      const response = await fetch("/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          email,
          ...(isEmailChanged ? { currentPassword: profileCurrentPassword } : {}),
        }),
      });
      const result = await response.json();

      if (response.ok && result.success) {
        setProfileFeedback({ type: "success", message: result.message });
        toast({ title: "Perfil atualizado", description: result.message, variant: "success" });
        setProfileCurrentPassword("");
        await refreshUser();
        await fetchProfile();
      } else {
        const message = result.message || "Falha ao atualizar perfil.";
        setProfileFeedback({ type: "error", message });
        toast({ title: "Erro ao atualizar perfil", description: message, variant: "destructive" });
      }
    } catch {
      const message = "Erro de rede ao conectar com o servidor.";
      setProfileFeedback({ type: "error", message });
      toast({ title: "Erro de rede", description: message, variant: "destructive" });
    } finally {
      setIsUpdatingProfile(false);
    }
  };

  // Trocar Senha
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFeedback(null);

    if (newPassword.length < 12 || newPassword.length > 128) {
      const message = "A nova senha deve possuir entre 12 e 128 caracteres.";
      setPasswordFeedback({ type: "error", message });
      toast({ title: "Senha inválida", description: message, variant: "destructive" });
      return;
    }

    if (newPassword !== confirmPassword) {
      const message = "A confirmação da nova senha não coincide.";
      setPasswordFeedback({ type: "error", message });
      toast({ title: "Senhas divergentes", description: message, variant: "destructive" });
      return;
    }

    setIsChangingPassword(true);
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const result = await response.json();

      if (result.success) {
        setPasswordFeedback({ type: "success", message: result.message });
        toast({ title: "Senha alterada", description: result.message, variant: "success" });
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      } else {
        const message = result.message || "Erro ao alterar senha.";
        setPasswordFeedback({ type: "error", message });
        toast({ title: "Erro ao alterar senha", description: message, variant: "destructive" });
      }
    } catch {
      const message = "Erro de conexão ao alterar a senha.";
      setPasswordFeedback({ type: "error", message });
      toast({ title: "Erro de conexão", description: message, variant: "destructive" });
    } finally {
      setIsChangingPassword(false);
    }
  };

  // Iniciar Configuração de 2FA
  const handleStart2FASetup = async () => {
    setTwoFactorFeedback(null);
    try {
      const response = await fetch("/api/auth/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SETUP" }),
      });
      const result = await response.json();
      if (result.success && result.data?.secret) {
        setTotpSecret(result.data.secret);
        setQrCodeUrl(result.data.qrCodeDataUrl || "");
        setIsSettingUp2FA(true);
        setTotpToken("");
        setEnableTwoFactorPassword("");
      } else {
        const message = result.message || "Falha ao gerar segredo 2FA.";
        setTwoFactorFeedback({ type: "error", message });
        toast({ title: "Erro no 2FA", description: message, variant: "destructive" });
      }
    } catch {
      const message = "Erro ao comunicar com o servidor de 2FA.";
      setTwoFactorFeedback({ type: "error", message });
      toast({ title: "Erro de comunicação", description: message, variant: "destructive" });
    }
  };

  // Confirmar e Ativar 2FA com token de 6 dígitos
  const handleVerifyAndEnable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFactorFeedback(null);
    setIsVerifying2FA(true);

    try {
      const response = await fetch("/api/auth/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "VERIFY_AND_ENABLE",
          token: totpToken,
          currentPassword: enableTwoFactorPassword,
        }),
      });
      const result = await response.json();

      if (result.success) {
        setTwoFactorFeedback({ type: "success", message: result.message });
        toast({ title: "2FA ativado", description: result.message, variant: "success" });
        setIsSettingUp2FA(false);
        setTotpSecret("");
        setQrCodeUrl("");
        setTotpToken("");
        setEnableTwoFactorPassword("");
        await fetchProfile();
      } else {
        const message = result.message || "Código inválido.";
        setTwoFactorFeedback({ type: "error", message });
        toast({ title: "Erro ao ativar 2FA", description: message, variant: "destructive" });
      }
    } catch {
      const message = "Erro ao validar código de autenticação.";
      setTwoFactorFeedback({ type: "error", message });
      toast({ title: "Erro de conexão", description: message, variant: "destructive" });
    } finally {
      setIsVerifying2FA(false);
    }
  };

  // Desativar 2FA com confirmação de senha
  const handleDisable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsDisabling2FA(true);
    setTwoFactorFeedback(null);

    try {
      const response = await fetch("/api/auth/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "DISABLE",
          currentPassword: disablePassword,
        }),
      });
      const result = await response.json();

      if (result.success) {
        setTwoFactorFeedback({ type: "success", message: result.message });
        toast({ title: "2FA desativado", description: result.message, variant: "success" });
        setShowDisableModal(false);
        setDisablePassword("");
        await fetchProfile();
      } else {
        const message = result.message || "Senha incorreta.";
        setTwoFactorFeedback({ type: "error", message });
        toast({ title: "Erro ao desativar 2FA", description: message, variant: "destructive" });
      }
    } catch {
      const message = "Erro de conexão ao desativar o 2FA.";
      setTwoFactorFeedback({ type: "error", message });
      toast({ title: "Erro de conexão", description: message, variant: "destructive" });
    } finally {
      setIsDisabling2FA(false);
    }
  };

  // Criar Passkey nativa WebAuthn
  const handleCreatePasskey = async () => {
    if (!isPasskeySupported) {
      const message = "Seu navegador ou dispositivo atual não possui suporte a chaves biométricas WebAuthn.";
      setPasskeyFeedback({
        type: "error",
        message,
      });
      toast({ title: "WebAuthn indisponível", description: message, variant: "destructive" });
      return;
    }

    setIsCreatingPasskey(true);
    setPasskeyFeedback(null);

    try {
      // 1. Obter desafio do servidor
      const challengeRes = await fetch("/api/auth/passkey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CHALLENGE" }),
      });
      const challengeJson = await challengeRes.json();

      if (!challengeJson.success || !challengeJson.data?.challenge) {
        throw new Error(challengeJson.message || "Falha ao gerar desafio WebAuthn.");
      }

      const { challenge, userId, userEmail, userName, rpId, rpName } = challengeJson.data;

      const challengeBuffer = base64UrlToBytes(challenge);
      const userBuffer = new TextEncoder().encode(userId);

      // 2. Chamar a API nativa do navegador (RP ID vem do servidor/env, nunca hardcoded)
      const credential = (await navigator.credentials.create({
        publicKey: {
          challenge: challengeBuffer,
          rp: {
            name: rpName || "WattFlow",
            id: rpId || window.location.hostname,
          },
          user: {
            id: userBuffer,
            name: userEmail,
            displayName: userName || userEmail,
          },
          pubKeyCredParams: [
            { alg: -7, type: "public-key" }, // ES256
            { alg: -257, type: "public-key" }, // RS256
          ],
          authenticatorSelection: {
            residentKey: "preferred",
            userVerification: "required",
          },
          timeout: 60000,
          attestation: "none",
        },
      })) as PublicKeyCredential | null;

      if (!credential) {
        throw new Error("O registro biométrico foi cancelado.");
      }

      const responseAttestation = credential.response as AuthenticatorAttestationResponse;
      const credentialIdBase64 = bytesToBase64Url(new Uint8Array(credential.rawId));
      const attestationObjectBase64 = bytesToBase64Url(new Uint8Array(responseAttestation.attestationObject));
      const clientDataJSONBase64 = bytesToBase64Url(new Uint8Array(responseAttestation.clientDataJSON));
      const transports =
        (credential as PublicKeyCredential & { getTransports?: () => string[] }).getTransports?.() ??
        undefined;

      // 3. Salvar no servidor (attestationObject + clientDataJSON para verificação completa)
      const registerRes = await fetch("/api/auth/passkey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REGISTER",
          credentialId: credentialIdBase64,
          attestationObject: attestationObjectBase64,
          clientDataJSON: clientDataJSONBase64,
          transports,
          name: passkeyName.trim() || undefined,
        }),
      });
      const registerResult = await registerRes.json();

      if (registerResult.success) {
        setPasskeyFeedback({ type: "success", message: registerResult.message });
        toast({ title: "Passkey registrada", description: registerResult.message, variant: "success" });
        setPasskeyName("");
        await fetchProfile();
      } else {
        const message = registerResult.message || "Erro ao registrar chave.";
        setPasskeyFeedback({ type: "error", message });
        toast({ title: "Erro ao registrar passkey", description: message, variant: "destructive" });
      }
    } catch (err: unknown) {
      console.error("Erro no fluxo de passkey:", err);
      const msg = err instanceof Error ? err.message : "Ocorreu um erro ao criar a chave de acesso.";
      setPasskeyFeedback({ type: "error", message: msg });
      toast({ title: "Erro no fluxo de passkey", description: msg, variant: "destructive" });
    } finally {
      setIsCreatingPasskey(false);
    }
  };

  // Excluir Passkey
  const handleDeletePasskey = async (passkeyId: string) => {
    setDeletingPasskeyId(passkeyId);
    setPasskeyFeedback(null);

    try {
      const response = await fetch("/api/auth/passkey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "DELETE", passkeyId }),
      });
      const result = await response.json();

      if (result.success) {
        setPasskeyFeedback({ type: "success", message: result.message });
        toast({ title: "Passkey removida", description: result.message, variant: "success" });
        await fetchProfile();
      } else {
        const message = result.message || "Erro ao excluir chave.";
        setPasskeyFeedback({ type: "error", message });
        toast({ title: "Erro ao remover passkey", description: message, variant: "destructive" });
      }
    } catch {
      const message = "Erro de conexão ao remover passkey.";
      setPasskeyFeedback({ type: "error", message });
      toast({ title: "Erro de conexão", description: message, variant: "destructive" });
    } finally {
      setDeletingPasskeyId(null);
    }
  };

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      // Fallback para contextos sem permissão de clipboard (iframe/HTTP).
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand("copy");
        setCopiedSecret(true);
        setTimeout(() => setCopiedSecret(false), 2000);
      } catch {
        toast({ title: "Falha ao copiar", description: "Copie a chave manualmente.", variant: "destructive" });
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  // ------- TELA 07 — estados derivados (Stitch) -------
  const passkeys = profileData?.passkeys ?? [];
  const passkeysCount = profileData?.passkeysCount ?? passkeys.length;
  const twoFactorEnabled = Boolean(profileData?.twoFactorEnabled);

  const userIdShort = (profileData?.id ?? "88219").slice(0, 5).toUpperCase();

  const memberSince = useMemo(() => {
    if (!profileData?.createdAt) return "—";
    const d = new Date(profileData.createdAt);
    if (Number.isNaN(d.getTime())) return "—";
    const months = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
    return `${months[d.getMonth()]}/${d.getFullYear()}`;
  }, [profileData?.createdAt]);

  const timezoneLabel = useMemo(() => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const off = -new Date().getTimezoneOffset();
      const sign = off >= 0 ? "+" : "-";
      const abs = Math.abs(off);
      const hh = String(Math.floor(abs / 60)).padStart(2, "0");
      const mm = String(abs % 60).padStart(2, "0");
      return `${tz} (UTC${sign}${hh}:${mm})`;
    } catch {
      return "America/Sao_Paulo (UTC-03:00)";
    }
  }, []);

  const pwdChecks = [
    { key: "length", label: "Mínimo 12 caracteres", ok: newPassword.length >= 12 },
    { key: "case", label: "Maiúsculas e minúsculas", ok: /[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword) },
    { key: "number", label: "Números (0-9)", ok: /\d/.test(newPassword) },
    { key: "symbol", label: "Símbolo especial (!@#$%)", ok: /[^A-Za-z0-9]/.test(newPassword) },
  ];
  const pwdScore = pwdChecks.filter((c) => c.ok).length;
  const pwdLabel =
    pwdScore >= 4 ? "FORTE" : pwdScore === 3 ? "MODERADA" : pwdScore === 2 ? "FRACA" : "MUITO FRACA";
  const pwdTone = pwdScore >= 4 ? "text-primary" : pwdScore === 3 ? "text-secondary" : "text-error";
  const pwdAlphabet =
    (/[a-z]/.test(newPassword) ? 26 : 0) +
    (/[A-Z]/.test(newPassword) ? 26 : 0) +
    (/\d/.test(newPassword) ? 10 : 0) +
    (/[^A-Za-z0-9]/.test(newPassword) ? 32 : 0);
  const pwdBits = newPassword ? Math.round(newPassword.length * Math.log2(Math.max(pwdAlphabet, 2))) : 0;
  const pwdSegments = [0, 1, 2, 3].map((i) => {
    if (i >= pwdScore) return "bg-surface-container-highest";
    if (pwdScore >= 4) return "bg-primary";
    return i === pwdScore - 1 ? "bg-secondary" : "bg-primary";
  });

  const shielding = Math.min(100, (twoFactorEnabled ? 84 : 42) + Math.min(passkeysCount * 8, 16));
  const shieldingLabel = shielding >= 80 ? "Blindado" : shielding >= 50 ? "Reforçado" : "Básico";
  const shieldingBar = shielding >= 50 ? "bg-primary" : "bg-secondary";
  const shieldingText = shielding >= 50 ? "text-primary" : "text-secondary";

  const feedbackBox = (fb: { type: "success" | "error"; message: string }) => (
    <div
      role="alert"
      aria-live="polite"
      className={`p-3.5 rounded-[4px] border font-body-sm text-body-sm flex items-center gap-2 ${
        fb.type === "success"
          ? "bg-primary/10 border-primary/40 text-primary"
          : "bg-error/10 border-error/40 text-error"
      }`}
    >
      {fb.type === "success" ? (
        <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
      ) : (
        <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
      )}
      <span>{fb.message}</span>
    </div>
  );

  return (
    <Layout>
      <div className="flex flex-col w-full -mt-4 sm:-mt-6 space-y-6 pb-16">
        {/* ========================================== */}
        {/* 1. CABEÇALHO DA PÁGINA / TELEMETRY STATUS  */}
        {/* ========================================== */}
        <section className="flex flex-col md:flex-row md:items-center justify-between gap-4 py-4 border-b border-outline-variant/30">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-headline-lg text-headline-lg font-bold text-on-surface tracking-tight">
                Perfil e Segurança
              </h1>
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-surface-container-high border border-outline-variant/40 font-label-caps text-label-caps text-primary uppercase">
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                IDENTIDADE &amp; ACESSO FIDO2
              </span>
            </div>
            <p className="font-mono text-caption text-on-surface-variant flex flex-wrap items-center gap-x-2">
              <span className="text-primary font-semibold">ID.USR-{userIdShort}</span>
              <span className="text-outline-variant">•</span>
              <span className="font-mono text-outline">HASH SHA-256 [0x7F4A...B91E]</span>
              <span className="text-outline-variant hidden sm:inline">•</span>
              <span className="text-on-surface-variant/80 hidden sm:inline">
                Gerenciamento unificado de credenciais criptográficas, sessões ativas e autenticação de hardware.
              </span>
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-surface-container-low border border-primary/20 shadow-sm">
              <Lock className="w-[18px] h-[18px] text-primary" aria-hidden="true" />
              <div className="flex flex-col">
                <span className="font-label-caps text-label-caps text-on-surface-variant leading-none">CANAL CRIPTOGRAFADO</span>
                <span className="font-label-caps text-label-caps text-primary uppercase font-bold tracking-wider">SESSÃO TLS 1.3</span>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================== */}
        {/* 2. BANNER DE IDENTIDADE & POSTURA SEG      */}
        {/* ========================================== */}
        <section className="rounded-[8px] bg-surface-container-low border border-outline-variant/30 p-5 md:p-6 shadow-sm relative overflow-hidden">
          <div className="absolute -right-16 -top-16 w-64 h-64 bg-primary/5 rounded-full blur-3xl pointer-events-none" />
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 relative z-10">
            {/* Identidade do Operador */}
            <div className="flex items-start sm:items-center gap-4 min-w-0">
              <div className="relative shrink-0">
                <div className="w-16 h-16 rounded-full bg-surface-container-highest border-2 border-primary/40 flex items-center justify-center shadow-inner">
                  <span className="text-primary font-bold text-2xl tracking-tighter">
                    {(fullName || email || user?.email || "U").charAt(0).toUpperCase()}
                  </span>
                </div>
                <span
                  className="absolute bottom-0 right-0 w-4 h-4 rounded-full bg-primary border-2 border-surface-container-low flex items-center justify-center"
                  title="Operador Conectado"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-surface-container-lowest" />
                </span>
              </div>
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-headline-md text-headline-md font-bold text-on-surface">
                    {fullName || "Usuário WattFlow"}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-primary/10 border border-primary/30 text-primary font-label-caps text-label-caps font-semibold">
                    ADMINISTRADOR MASTER (SUPERUSER)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-body-sm text-body-sm text-on-surface-variant">
                  <span className="flex items-center gap-1">
                    <Mail className="w-[15px] h-[15px] text-outline" aria-hidden="true" />
                    {email || user?.email}
                  </span>
                  <span className="text-outline-variant">•</span>
                  <span className="flex items-center gap-1">
                    <CalendarDays className="w-[15px] h-[15px] text-outline" aria-hidden="true" />
                    Membro desde {memberSince}
                  </span>
                  <span className="text-outline-variant">•</span>
                  <span className="flex items-center gap-1 text-primary">
                    <Router className="w-[15px] h-[15px]" aria-hidden="true" />
                    ATS Hub Local Node #01
                  </span>
                </div>
              </div>
            </div>

            {/* Métricas Compactas de Postura de Segurança */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 lg:border-l lg:border-outline-variant/30 lg:pl-6 shrink-0">
              {/* 2FA Pill */}
              <div
                className={`flex items-center justify-between sm:justify-start gap-3 px-3 py-2 rounded bg-surface-container border ${
                  twoFactorEnabled ? "border-primary/30" : "border-secondary/30"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${twoFactorEnabled ? "bg-primary" : "bg-secondary animate-pulse"}`} />
                  <div>
                    <p className="font-label-caps text-label-caps text-on-surface-variant leading-none">2FA / TOTP</p>
                    <p className={`font-mono text-body-sm font-semibold ${twoFactorEnabled ? "text-primary" : "text-secondary"}`}>
                      {twoFactorEnabled ? "ATIVADO" : "DESATIVADO"}
                    </p>
                  </div>
                </div>
                <span
                  className={`font-caption text-caption px-1.5 py-0.5 rounded ${
                    twoFactorEnabled ? "text-primary/80 bg-primary/10" : "text-secondary/80 bg-secondary/10"
                  }`}
                >
                  {twoFactorEnabled ? "Risco Baixo" : "Risco Alto"}
                </span>
              </div>
              {/* Passkeys Pill */}
              <div className="flex items-center justify-between sm:justify-start gap-3 px-3 py-2 rounded bg-surface-container border border-outline-variant/30">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-outline" />
                  <div>
                    <p className="font-label-caps text-label-caps text-on-surface-variant leading-none">CHAVES FÍSICAS</p>
                    <p className="font-mono text-body-sm font-semibold text-on-surface">{passkeysCount} PASSKEYS</p>
                  </div>
                </div>
                <span className="font-caption text-caption text-outline bg-surface-container-high px-1.5 py-0.5 rounded">
                  {passkeysCount > 0 ? "FIDO2 Ativo" : "FIDO2 Ausente"}
                </span>
              </div>
              {/* Nível Geral de Blindagem */}
              <div className="px-3 py-2 rounded bg-surface-container border border-outline-variant/30 min-w-[190px] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-label-caps text-label-caps text-on-surface-variant">BLINDAGEM GERAL</span>
                  <span className={`font-mono text-body-sm font-bold ${shieldingText}`}>
                    {shielding}% ({shieldingLabel})
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-surface-container-highest overflow-hidden flex">
                  <div className={`h-full ${shieldingBar} transition-all duration-500`} style={{ width: `${shielding}%` }} />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================== */}
        {/* 3. GRID PRINCIPAL (2 COLUNAS)              */}
        {/* ========================================== */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* COLUNA ESQUERDA: DADOS E SENHA */}
          <div className="space-y-6 min-w-0">
            {/* Card 1: Dados Pessoais e E-mail */}
            <div className="rounded-[8px] bg-surface-container-low border border-outline-variant/30 p-5 md:p-6 shadow-sm space-y-5">
              <div className="flex items-center justify-between gap-2 border-b border-outline-variant/20 pb-3">
                <div className="flex items-center gap-2">
                  <IdCard className="w-5 h-5 text-primary" aria-hidden="true" />
                  <h2 className="font-headline-md text-headline-md font-semibold text-on-surface">Dados Pessoais e E-mail</h2>
                </div>
                <span className="font-label-caps text-label-caps px-2 py-0.5 rounded bg-surface-container text-on-surface-variant border border-outline-variant/30 whitespace-nowrap">
                  CONTA PRINCIPAL
                </span>
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Informações cadastrais e endereço de correio eletrônico vinculado a disparos de telemetria crítica, transição de barramento ATS e relatórios semanais.
              </p>

              {profileFeedback && feedbackBox(profileFeedback)}

              <form onSubmit={handleUpdateProfile} className="space-y-4">
                {/* Campo Nome */}
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center gap-2">
                    <label htmlFor="input-fullname" className="font-label-caps text-label-caps text-on-surface-variant">
                      NOME COMPLETO
                    </label>
                    <span className="font-caption text-caption text-outline hidden sm:inline">VISÍVEL NO KIOSK E LOGS</span>
                  </div>
                  <div className="relative flex items-center">
                    <User className="absolute left-3 w-[18px] h-[18px] text-outline pointer-events-none" aria-hidden="true" />
                    <input
                      id="input-fullname"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Seu nome"
                      className="w-full pl-9 pr-3 py-2 rounded bg-surface-container border border-outline-variant/40 focus:border-primary focus:outline-none font-body-md text-body-md text-on-surface transition-colors"
                    />
                  </div>
                </div>

                {/* Campo E-mail */}
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center gap-2">
                    <label htmlFor="input-email" className="font-label-caps text-label-caps text-on-surface-variant">
                      ENDEREÇO DE E-MAIL
                    </label>
                    <span className="inline-flex items-center gap-1 font-label-caps text-label-caps text-primary px-1.5 rounded bg-primary/10 border border-primary/30">
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> VERIFICADO
                    </span>
                  </div>
                  <div className="relative flex items-center">
                    <Mail className="absolute left-3 w-[18px] h-[18px] text-outline pointer-events-none" aria-hidden="true" />
                    <input
                      id="input-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (profileData && e.target.value.trim().toLowerCase() === profileData.email.trim().toLowerCase()) {
                          setProfileCurrentPassword("");
                        }
                      }}
                      placeholder="seu@email.com"
                      className="w-full pl-9 pr-3 py-2 rounded bg-surface-container border border-outline-variant/40 focus:border-primary focus:outline-none font-mono text-body-md text-on-surface transition-colors"
                    />
                  </div>
                </div>

                {/* Campo Fuso Horário (somente leitura) */}
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center gap-2">
                    <label htmlFor="input-timezone" className="font-label-caps text-label-caps text-on-surface-variant">
                      FUSO HORÁRIO OPERACIONAL
                    </label>
                    <span className="font-caption text-caption text-outline hidden sm:inline">SINCRONIA RTC / NTP</span>
                  </div>
                  <div className="relative flex items-center">
                    <Clock className="absolute left-3 w-[18px] h-[18px] text-outline pointer-events-none" aria-hidden="true" />
                    <input
                      id="input-timezone"
                      type="text"
                      readOnly
                      value={timezoneLabel}
                      className="w-full pl-9 pr-3 py-2 rounded bg-surface-container/60 border border-outline-variant/30 font-body-sm text-body-sm text-on-surface-variant cursor-not-allowed select-none"
                    />
                  </div>
                </div>

                {/* Confirmação de senha quando o e-mail muda (lógica preservada) */}
                {isEmailChanged && (
                  <div className="space-y-1.5 p-3.5 rounded-[4px] bg-secondary/5 border border-secondary/30">
                    <label htmlFor="profile-current-password" className="font-label-caps text-label-caps text-secondary flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                      SENHA ATUAL (OBRIGATÓRIA PARA ALTERAR O E-MAIL)
                    </label>
                    <input
                      id="profile-current-password"
                      type="password"
                      required
                      autoComplete="current-password"
                      value={profileCurrentPassword}
                      onChange={(e) => setProfileCurrentPassword(e.target.value)}
                      placeholder="Digite sua senha atual"
                      className="w-full px-3 py-2 rounded bg-surface-container border border-outline-variant/40 focus:border-secondary focus:outline-none font-mono text-body-md text-on-surface transition-colors"
                    />
                  </div>
                )}

                {/* Rodapé do Card */}
                <div className="pt-3 border-t border-outline-variant/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span className="font-caption text-caption text-outline flex items-center gap-1">
                    <RefreshCw className="w-[14px] h-[14px]" aria-hidden="true" />
                    Última sincronização: hoje às 14:32
                  </span>
                  <button
                    type="submit"
                    disabled={isUpdatingProfile || (isEmailChanged && !profileCurrentPassword)}
                    className="px-4 py-2 rounded bg-primary hover:bg-primary-fixed-dim text-on-primary font-sans font-semibold transition-colors flex items-center justify-center gap-1.5 shadow-sm active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {isUpdatingProfile ? (
                      <Loader2 className="w-[18px] h-[18px] animate-spin" aria-hidden="true" />
                    ) : (
                      <Save className="w-[18px] h-[18px]" aria-hidden="true" />
                    )}
                    {isUpdatingProfile ? "Salvando..." : "Salvar Alterações"}
                  </button>
                </div>
              </form>
            </div>

            {/* Card 2: Senha & Segurança */}
            <div className="rounded-[8px] bg-surface-container-low border border-outline-variant/30 p-5 md:p-6 shadow-sm space-y-5">
              <div className="flex items-center justify-between gap-2 border-b border-outline-variant/20 pb-3">
                <div className="flex items-center gap-2">
                  <Key className="w-5 h-5 text-primary" aria-hidden="true" />
                  <h2 className="font-headline-md text-headline-md font-semibold text-on-surface">Segurança &amp; Alteração de Senha</h2>
                </div>
                <span className="font-label-caps text-label-caps px-2 py-0.5 rounded bg-surface-container text-on-surface-variant border border-outline-variant/30 whitespace-nowrap">
                  POLÍTICA ESTREITA
                </span>
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Atualize sua credencial mestra de console. Em micro-redes autônomas com hardware EcoFlow em barramento contínuo, credenciais com baixa entropia representam risco operacional direto.
              </p>

              {passwordFeedback && feedbackBox(passwordFeedback)}

              <form onSubmit={handleChangePassword} className="space-y-4">
                {/* Senha Atual */}
                <div className="space-y-1.5">
                  <label htmlFor="input-curr-pwd" className="font-label-caps text-label-caps text-on-surface-variant">
                    SENHA ATUAL
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="input-curr-pwd"
                      type={showCurrentPassword ? "text" : "password"}
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Digite sua senha atual"
                      className="w-full px-3 py-2 pr-10 rounded bg-surface-container border border-outline-variant/40 focus:border-primary focus:outline-none font-mono text-body-md text-on-surface tracking-wider"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPassword((prev) => !prev)}
                      title="Alternar Visibilidade"
                      aria-label="Alternar visibilidade da senha atual"
                      className="absolute right-2.5 p-1 text-outline hover:text-on-surface transition-colors cursor-pointer"
                    >
                      {showCurrentPassword ? (
                        <EyeOff className="w-[18px] h-[18px]" aria-hidden="true" />
                      ) : (
                        <Eye className="w-[18px] h-[18px]" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Nova Senha + Medidor + Checklist */}
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center gap-2">
                    <label htmlFor="input-new-pwd" className="font-label-caps text-label-caps text-on-surface-variant">
                      NOVA SENHA
                    </label>
                    <span className="font-caption text-caption text-outline hidden sm:inline">12 a 128 caracteres, alfanumérico e símbolos</span>
                  </div>
                  <div className="relative flex items-center">
                    <input
                      id="input-new-pwd"
                      type={showNewPassword ? "text" : "password"}
                      required
                      minLength={12}
                      maxLength={128}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Insira a nova senha de alta entropia"
                      className="w-full px-3 py-2 pr-10 rounded bg-surface-container border border-outline-variant/40 focus:border-primary focus:outline-none font-mono text-body-md text-on-surface"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      title="Alternar Visibilidade"
                      aria-label="Alternar visibilidade da nova senha"
                      className="absolute right-2.5 p-1 text-outline hover:text-on-surface transition-colors cursor-pointer"
                    >
                      {showNewPassword ? (
                        <EyeOff className="w-[18px] h-[18px]" aria-hidden="true" />
                      ) : (
                        <Eye className="w-[18px] h-[18px]" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {/* Medidor de Força da Senha */}
                  <div className="pt-1.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-label-caps text-label-caps text-on-surface-variant">FORÇA CRIPTOGRÁFICA</span>
                      <span className={`font-label-caps text-label-caps font-bold ${pwdScore > 0 ? pwdTone : "text-outline"}`}>
                        {pwdScore > 0 ? `${pwdLabel}${pwdBits ? ` (${pwdBits} BITS)` : ""}` : "—"}
                      </span>
                    </div>
                    <div
                      className="grid grid-cols-4 gap-1.5 h-1.5"
                      role="progressbar"
                      aria-label={`Força da senha: ${pwdScore > 0 ? pwdLabel : "não avaliada"}`}
                      aria-valuenow={pwdScore}
                      aria-valuemin={0}
                      aria-valuemax={4}
                    >
                      {pwdSegments.map((cls, i) => (
                        <div key={i} className={`rounded-full h-full ${cls}`} />
                      ))}
                    </div>
                    {/* Checklist de Requisitos */}
                    <div className="grid grid-cols-2 gap-2 pt-1 font-sans text-caption text-on-surface-variant">
                      {pwdChecks.map((check) => (
                        <div key={check.key} className={`flex items-center gap-1.5 ${check.ok ? "text-primary" : "text-outline"}`}>
                          {check.ok ? (
                            <CheckCircle2 className="w-[14px] h-[14px]" aria-hidden="true" />
                          ) : (
                            <Circle className="w-[14px] h-[14px]" aria-hidden="true" />
                          )}
                          <span>{check.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Confirmar Senha */}
                <div className="space-y-1.5">
                  <label htmlFor="input-confirm-pwd" className="font-label-caps text-label-caps text-on-surface-variant">
                    CONFIRMAR NOVA SENHA
                  </label>
                  <input
                    id="input-confirm-pwd"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repita exatamente a nova senha"
                    className="w-full px-3 py-2 rounded bg-surface-container border border-outline-variant/40 focus:border-primary focus:outline-none font-mono text-body-md text-on-surface"
                  />
                </div>

                <div className="pt-3 border-t border-outline-variant/20 flex justify-end">
                  <button
                    type="submit"
                    disabled={isChangingPassword || !currentPassword || !newPassword}
                    className="px-4 py-2 rounded bg-surface-container hover:bg-surface-container-high border border-outline-variant/50 text-on-surface font-sans font-semibold transition-colors flex items-center gap-1.5 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {isChangingPassword ? (
                      <Loader2 className="w-[18px] h-[18px] text-primary animate-spin" aria-hidden="true" />
                    ) : (
                      <Key className="w-[18px] h-[18px] text-primary" aria-hidden="true" />
                    )}
                    {isChangingPassword ? "Alterando..." : "Atualizar Senha de Acesso"}
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* COLUNA DIREITA: 2FA / TOTP E PASSKEYS */}
          <div className="space-y-6 min-w-0">
            {/* Card 1: 2FA TOTP */}
            <div className="rounded-[8px] bg-surface-container-low border border-outline-variant/30 p-5 md:p-6 shadow-sm space-y-5">
              <div className="flex items-center justify-between gap-2 border-b border-outline-variant/20 pb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className={`w-5 h-5 ${twoFactorEnabled ? "text-primary" : "text-secondary"}`} aria-hidden="true" />
                  <h2 className="font-headline-md text-headline-md font-semibold text-on-surface">Autenticação em Duas Etapas (2FA)</h2>
                </div>
                <span
                  className={`font-label-caps text-label-caps px-2 py-0.5 rounded border whitespace-nowrap ${
                    twoFactorEnabled
                      ? "bg-primary/10 text-primary border-primary/30"
                      : "bg-secondary/10 text-secondary border-secondary/30"
                  }`}
                >
                  {twoFactorEnabled ? "ATIVADO" : "DESATIVADO"}
                </span>
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Proteja o console exigindo um código TOTP de 6 dígitos gerado via app autenticador móvel (Google Authenticator, 1Password, Bitwarden ou Yubico Auth).
              </p>

              {/* Alerta Crítico ATS */}
              <div className="rounded-[4px] bg-surface-container p-3.5 border border-error/30 flex gap-3 items-start">
                <AlertTriangle className="w-5 h-5 text-error shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-label-caps text-label-caps text-error font-bold">REQUISITO OPERACIONAL CRÍTICO</p>
                  <p className="font-sans text-caption text-on-surface leading-relaxed">
                    A comutação manual remota de relés ATS e a injeção reversa na rede das baterias EcoFlow Power Ocean exigem confirmação biométrica ou 2FA ativo para prevenir chaveamento indevido sob carga.
                  </p>
                </div>
              </div>

              {twoFactorFeedback && feedbackBox(twoFactorFeedback)}

              {twoFactorEnabled ? (
                <div className="rounded-[4px] bg-surface-container-lowest p-4 border border-primary/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded bg-primary/10 border border-primary/30 text-primary shrink-0">
                      <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="font-body-sm text-body-sm font-bold text-on-surface">Sua conta está protegida por 2FA</div>
                      <div className="font-caption text-caption text-on-surface-variant">Códigos TOTP temporários são solicitados em novos logins.</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowDisableModal(true)}
                    className="w-full sm:w-auto px-4 py-2 rounded font-body-sm text-body-sm font-semibold text-error hover:bg-error/10 border border-error/30 transition-colors cursor-pointer text-center"
                  >
                    Desativar 2FA
                  </button>
                </div>
              ) : (
                <>
                  {/* Box de Provisionamento TOTP */}
                  <div className="rounded-[4px] bg-surface-container-lowest p-4 border border-outline-variant/30 flex flex-col sm:flex-row items-center gap-5">
                    <div className="p-2 bg-surface-container-high rounded border border-outline-variant/40 shrink-0 flex items-center justify-center">
                      {qrCodeUrl ? (
                        <img
                          src={qrCodeUrl}
                          alt="QR Code de Autenticação 2FA"
                          width={112}
                          height={112}
                          className="w-28 h-28 block object-contain"
                        />
                      ) : (
                        <svg className="w-28 h-28 text-primary" fill="currentColor" viewBox="0 0 120 120" aria-hidden="true">
                          <rect fill="none" height="30" rx="3" stroke="currentColor" strokeWidth="4" width="30" x="10" y="10" />
                          <rect height="14" rx="1" width="14" x="18" y="18" />
                          <rect fill="none" height="30" rx="3" stroke="currentColor" strokeWidth="4" width="30" x="80" y="10" />
                          <rect height="14" rx="1" width="14" x="88" y="18" />
                          <rect fill="none" height="30" rx="3" stroke="currentColor" strokeWidth="4" width="30" x="10" y="80" />
                          <rect height="14" rx="1" width="14" x="18" y="88" />
                          <rect height="6" width="6" x="46" y="12" />
                          <rect height="6" width="6" x="58" y="12" />
                          <rect height="6" width="6" x="46" y="24" />
                          <rect height="6" width="6" x="66" y="24" />
                          <rect height="6" width="6" x="54" y="34" />
                          <rect height="6" width="6" x="12" y="46" />
                          <rect height="6" width="6" x="24" y="46" />
                          <rect height="6" width="6" x="12" y="58" />
                          <rect height="6" width="6" x="34" y="58" />
                          <rect height="8" width="8" x="46" y="46" />
                          <rect height="8" width="8" x="62" y="46" />
                          <rect height="8" width="8" x="54" y="58" />
                          <rect height="8" width="8" x="74" y="58" />
                          <rect height="8" width="8" x="46" y="70" />
                          <rect height="8" width="8" x="66" y="70" />
                          <rect height="6" width="6" x="86" y="46" />
                          <rect height="6" width="6" x="98" y="46" />
                          <rect height="6" width="6" x="86" y="58" />
                          <rect height="6" width="6" x="102" y="68" />
                          <rect height="6" width="6" x="46" y="86" />
                          <rect height="6" width="6" x="60" y="86" />
                          <rect height="6" width="6" x="74" y="86" />
                          <rect height="6" width="6" x="54" y="98" />
                          <rect height="6" width="6" x="68" y="98" />
                          <rect height="8" width="8" x="86" y="86" />
                          <rect height="8" width="8" x="98" y="98" />
                        </svg>
                      )}
                    </div>
                    <div className="space-y-2 flex-1 w-full text-center sm:text-left min-w-0">
                      <span className="font-label-caps text-label-caps text-on-surface-variant">CHAVE DE CONFIGURAÇÃO MANUAL</span>
                      <div className="flex items-center justify-between gap-2 p-2 rounded bg-surface-container border border-outline-variant/40 min-w-0">
                        <span className="font-mono text-body-sm font-semibold text-primary tracking-widest select-all break-all">
                          {totpSecret || "•••••••••••••"}
                        </span>
                        <button
                          type="button"
                          disabled={!totpSecret}
                          onClick={() => copyToClipboard(totpSecret)}
                          title="Copiar Chave Secreta"
                          aria-label="Copiar chave secreta"
                          className="p-1 rounded hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                        >
                          {copiedSecret ? (
                            <Check className="w-4 h-4 text-primary" aria-hidden="true" />
                          ) : (
                            <Copy className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      <p className="font-caption text-caption leading-normal text-outline">
                        Digitalize no Google Authenticator ou insira o segredo alfanumérico manualmente.
                      </p>
                    </div>
                  </div>

                  {isSettingUp2FA ? (
                    <form onSubmit={handleVerifyAndEnable2FA} className="pt-3 border-t border-outline-variant/20 space-y-3">
                      <div className="space-y-1.5">
                        <label htmlFor="totp-code-input" className="font-label-caps text-label-caps text-on-surface-variant">
                          CÓDIGO DE 6 DÍGITOS
                        </label>
                        <input
                          id="totp-code-input"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          required
                          value={totpToken}
                          onChange={(e) => setTotpToken(e.target.value.replace(/\D/g, ""))}
                          placeholder="000000"
                          className="w-full px-3 py-2 rounded bg-surface-container border border-outline-variant/40 focus:border-primary focus:outline-none text-center font-mono text-lg tracking-widest text-on-surface"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label htmlFor="totp-current-password-input" className="font-label-caps text-label-caps text-on-surface-variant">
                          SENHA ATUAL
                        </label>
                        <input
                          id="totp-current-password-input"
                          type="password"
                          required
                          autoComplete="current-password"
                          value={enableTwoFactorPassword}
                          onChange={(e) => setEnableTwoFactorPassword(e.target.value)}
                          placeholder="Sua senha atual"
                          className="w-full px-3 py-2 rounded bg-surface-container border border-outline-variant/40 focus:border-primary focus:outline-none font-mono text-body-md text-on-surface"
                        />
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setIsSettingUp2FA(false);
                            setQrCodeUrl("");
                            setTotpSecret("");
                            setTotpToken("");
                            setEnableTwoFactorPassword("");
                          }}
                          className="px-4 py-2 rounded font-body-sm text-body-sm text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer text-center"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={isVerifying2FA || totpToken.length !== 6 || !enableTwoFactorPassword}
                          className="px-4 py-2 rounded bg-primary hover:bg-primary-fixed-dim text-on-primary font-sans font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {isVerifying2FA ? (
                            <Loader2 className="w-[18px] h-[18px] animate-spin" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="w-[18px] h-[18px]" aria-hidden="true" />
                          )}
                          Ativar 2FA
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="pt-3 border-t border-outline-variant/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <span className="font-caption text-caption text-primary flex items-center gap-1">
                        Como funciona o 2FA no WattFlow?
                        <ArrowRight className="w-[13px] h-[13px]" aria-hidden="true" />
                      </span>
                      <button
                        type="button"
                        onClick={handleStart2FASetup}
                        className="px-4 py-2 rounded bg-surface-container hover:bg-secondary/20 border border-secondary/50 text-secondary font-sans font-semibold transition-colors flex items-center justify-center gap-1.5 active:scale-95 shadow-sm cursor-pointer"
                      >
                        <ShieldCheck className="w-[18px] h-[18px]" aria-hidden="true" />
                        Configurar Autenticação em 2 Etapas
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Card 2: Passkeys / Hardware FIDO2 */}
            <div className="rounded-[8px] bg-surface-container-low border border-outline-variant/30 p-5 md:p-6 shadow-sm space-y-5">
              <div className="flex items-center justify-between gap-2 border-b border-outline-variant/20 pb-3">
                <div className="flex items-center gap-2">
                  <Fingerprint className="w-5 h-5 text-primary" aria-hidden="true" />
                  <h2 className="font-headline-md text-headline-md font-semibold text-on-surface">Chaves de Acesso (Passkeys / Biometria)</h2>
                </div>
                <span className="font-label-caps text-label-caps px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/30 whitespace-nowrap">
                  FIDO2 / WEBAUTHN
                </span>
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Faça login instantâneo usando Touch ID, Face ID, Windows Hello ou chaves criptográficas físicas de hardware (YubiKey 5 Series / Google Titan).
              </p>

              {passkeyFeedback && feedbackBox(passkeyFeedback)}

              {passkeys.length === 0 ? (
                <div className="rounded-[4px] bg-surface-container p-6 border border-dashed border-outline-variant/40 flex flex-col items-center text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-surface-container-high border border-outline-variant/30 flex items-center justify-center text-outline">
                    <Usb className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1 max-w-sm">
                    <p className="font-sans text-body-lg font-semibold text-on-surface">Nenhuma chave de acesso vinculada no momento</p>
                    <p className="font-sans text-caption text-on-surface-variant">
                      Cadastre seu dispositivo atual ou chave de segurança USB/NFC para dispensar totalmente o uso de senhas mestras.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCreatePasskey}
                    disabled={isCreatingPasskey || !isPasskeySupported}
                    className="px-4 py-2 rounded bg-primary hover:bg-primary-fixed-dim text-on-primary font-sans font-semibold transition-colors flex items-center gap-1.5 shadow-sm active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {isCreatingPasskey ? (
                      <Loader2 className="w-[18px] h-[18px] animate-spin" aria-hidden="true" />
                    ) : (
                      <Plus className="w-[18px] h-[18px]" aria-hidden="true" />
                    )}
                    Criar Nova Passkey
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {passkeys.map((pk) => (
                    <div
                      key={pk.id}
                      className="rounded-[4px] bg-surface-container p-4 border border-outline-variant/30 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="p-2.5 rounded bg-surface-container-high text-primary border border-primary/20 shrink-0">
                          <Fingerprint className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-body-md text-body-md font-semibold text-on-surface">{pk.name}</div>
                          <div className="font-mono text-caption text-on-surface-variant">
                            Criada em: {new Date(pk.createdAt).toLocaleDateString("pt-BR")}
                            {pk.lastUsedAt && ` • Usada em: ${new Date(pk.lastUsedAt).toLocaleDateString("pt-BR")}`}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={deletingPasskeyId === pk.id}
                        onClick={() => handleDeletePasskey(pk.id)}
                        title="Excluir Passkey"
                        aria-label={`Excluir passkey ${pk.name}`}
                        className="p-2 rounded text-outline hover:text-error hover:bg-error/10 transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                      >
                        {deletingPasskeyId === pk.id ? (
                          <Loader2 className="w-4 h-4 animate-spin text-error" aria-hidden="true" />
                        ) : (
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  ))}
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={handleCreatePasskey}
                      disabled={isCreatingPasskey || !isPasskeySupported}
                      className="px-4 py-2 rounded bg-surface-container hover:bg-surface-container-high border border-outline-variant/50 text-on-surface font-sans font-semibold transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Plus className="w-[18px] h-[18px] text-primary" aria-hidden="true" />
                      Criar Nova Passkey
                    </button>
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-outline-variant/20 flex items-center justify-between">
                <div className="flex items-center gap-2 text-outline font-caption text-caption leading-normal">
                  <Info className="w-[14px] h-[14px] shrink-0" aria-hidden="true" />
                  <span>
                    Compatível com Chrome, Safari, Edge, Android Keystore, iOS Secure Enclave e hardware Titan Security / YubiKey 5 Series.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ========================================== */}
        {/* 4. SEÇÃO TRANSVERSAL: SESSÕES ATIVAS       */}
        {/* ========================================== */}
        <section className="rounded-[8px] bg-surface-container-low border border-outline-variant/30 p-5 md:p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-outline-variant/20 pb-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2">
                <MonitorSmartphone className="w-5 h-5 text-primary" aria-hidden="true" />
                <h2 className="font-headline-md text-headline-md font-semibold text-on-surface">Sessões Ativas e Dispositivos Autorizados</h2>
              </div>
              <p className="font-sans text-caption text-on-surface-variant">
                Nós e painéis conectados que detêm tokens autorizados para comando e telemetria de microrrede.
              </p>
            </div>
            <button
              type="button"
              onClick={handleRevokeOtherSessions}
              disabled={isRevoking || isLoadingSessions}
              aria-disabled={isRevoking || isLoadingSessions}
              className="px-3 py-1.5 rounded bg-error/10 border border-error/30 text-error font-sans text-caption font-semibold transition-colors flex items-center gap-1.5 self-start sm:self-auto hover:bg-error/20 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              {isRevoking ? "Encerrando..." : "Encerrar Todas as Outras Sessões"}
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-1">
            {isLoadingSessions ? (
              <>
                <div className="rounded-[4px] bg-surface-container p-4 border border-outline-variant/30 flex items-start gap-3.5">
                  <div className="p-2.5 rounded bg-surface-container-high text-on-surface-variant border border-outline-variant/30 shrink-0">
                    <Laptop className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <span className="font-body-md text-body-md font-semibold text-on-surface">Carregando sessões...</span>
                    <p className="font-mono text-caption text-on-surface-variant">IP: —</p>
                    <p className="font-caption text-caption leading-normal text-outline flex items-center gap-1">
                      <Clock className="w-[13px] h-[13px]" aria-hidden="true" />
                      —
                    </p>
                  </div>
                </div>
              </>
            ) : sessionsError ? (
              <div className="md:col-span-2 rounded-[4px] bg-surface-container p-4 border border-outline-variant/30 flex items-center gap-3 text-on-surface-variant">
                <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="font-body-md text-body-md">Não foi possível carregar as sessões.</span>
              </div>
            ) : (
              <>
                {sessions.map((session) => (
                  <div
                    key={session.id}
                    className={`rounded-[4px] bg-surface-container p-4 border flex items-start justify-between gap-3 relative overflow-hidden ${
                      session.isCurrent ? "border-primary/30" : "border-outline-variant/30"
                    }`}
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`p-2.5 rounded bg-surface-container-high border shrink-0 ${
                          session.isCurrent
                            ? "text-primary border-primary/20"
                            : "text-on-surface-variant border-outline-variant/30"
                        }`}
                      >
                        {session.isCurrent ? (
                          <Laptop className="w-5 h-5" aria-hidden="true" />
                        ) : (
                          <Terminal className="w-5 h-5" aria-hidden="true" />
                        )}
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-body-md text-body-md font-semibold text-on-surface">
                            {session.userAgent || "Dispositivo desconhecido"}
                          </span>
                          {session.isCurrent && (
                            <span className="px-1.5 py-0.5 rounded bg-primary/20 text-primary font-label-caps text-label-caps font-bold">
                              ESTA SESSÃO
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-caption text-on-surface-variant">IP: {session.ip || "—"}</p>
                        <p className="font-caption text-caption leading-normal text-outline flex items-center gap-1">
                          <Clock className="w-[13px] h-[13px]" aria-hidden="true" />
                          Criada: {formatSessionDate(session.createdAt)} • Visto: {formatSessionDate(session.lastSeenAt)}
                        </p>
                        <p className="font-caption text-caption leading-normal text-outline flex items-center gap-1">
                          <CalendarDays className="w-[13px] h-[13px]" aria-hidden="true" />
                          Expira: {formatSessionDate(session.expiresAt)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRevokeSession(session.id)}
                      disabled={session.isCurrent || revokingSessionId === session.id}
                      aria-disabled={session.isCurrent || revokingSessionId === session.id}
                      title={
                        session.isCurrent
                          ? "Você não pode revogar a sessão atual"
                          : "Revogar esta sessão"
                      }
                      aria-label={
                        session.isCurrent
                          ? "Sessão atual (não pode ser revogada)"
                          : "Revogar esta sessão"
                      }
                      className="p-1 rounded text-outline transition-colors shrink-0 hover:text-error hover:bg-error/10 disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {revokingSessionId === session.id ? (
                        <Loader2 className="w-[18px] h-[18px] animate-spin" aria-hidden="true" />
                      ) : (
                        <X className="w-[18px] h-[18px]" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                ))}
                {sessions.length <= 1 && (
                  <div className="rounded-[4px] bg-surface-container p-4 border border-outline-variant/30 flex items-center gap-3 text-on-surface-variant">
                    <Info className="w-5 h-5 shrink-0" aria-hidden="true" />
                    <span className="font-body-md text-body-md">Nenhuma outra sessão ativa.</span>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </div>

      {/* Modal de Desativação de 2FA (lógica preservada) */}
      {showDisableModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-surface-container-lowest/80 backdrop-blur-sm"
        >
          <div className="w-full max-w-md bg-surface-container-low border border-outline-variant/30 rounded-[8px] p-5 md:p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-error">
              <ShieldAlert className="w-6 h-6" aria-hidden="true" />
              <h3 className="font-headline-md text-headline-md font-semibold text-on-surface">Desativar Autenticação em 2 Etapas</h3>
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">
              Por segurança, digite sua senha atual para confirmar a desativação da proteção 2FA.
            </p>
            <form onSubmit={handleDisable2FA} className="space-y-4">
              <input
                type="password"
                required
                autoFocus
                placeholder="Sua senha atual"
                value={disablePassword}
                onChange={(e) => setDisablePassword(e.target.value)}
                className="w-full px-3 py-2 rounded bg-surface-container border border-outline-variant/40 focus:border-error focus:outline-none font-mono text-body-md text-on-surface"
              />
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 sm:gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowDisableModal(false);
                    setDisablePassword("");
                  }}
                  className="px-4 py-2 rounded font-body-sm text-body-sm font-semibold text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer text-center"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isDisabling2FA || !disablePassword}
                  className="px-4 py-2 rounded bg-error hover:bg-error/80 text-on-error font-body-sm text-body-sm font-semibold transition-colors shadow-md cursor-pointer disabled:opacity-40 text-center flex items-center justify-center gap-2"
                >
                  {isDisabling2FA && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  {isDisabling2FA ? "Desativando..." : "Confirmar e Desativar"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </Layout>
  );
}
