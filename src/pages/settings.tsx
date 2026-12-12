import React, { useEffect, useMemo, useState, FormEvent } from "react";
import { Layout } from "../components/Layout";
import { toast } from "../hooks/use-toast";
import type { PaybackAnalysisResponse } from "../domain/services/PaybackCalculatorService";
import {
  Cloud,
  Lock,
  Cpu,
  Copy,
  Eye,
  EyeOff,
  Radar,
  ChevronDown,
  BellRing,
  Smartphone,
  Megaphone,
  Send,
  MessageSquare,
  Moon,
  AlertTriangle,
  Landmark,
  Calculator,
  RefreshCw,
  RotateCcw,
  BadgeCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
  TrendingUp,
} from "lucide-react";

type ReportMetricKey = "generation" | "savings" | "atsCycles" | "soc";

const REPORT_METRICS: { key: ReportMetricKey; label: string }[] = [
  { key: "generation", label: "Geração Total Fotovoltaica (kWh)" },
  { key: "savings", label: "Economia Estimada em R$ (Tarifa Base)" },
  { key: "atsCycles", label: "Contagem de Ciclos Comutação ATS" },
  { key: "soc", label: "Nível SoC de Fechamento do Banco" },
];

const ALERT_TONES: Record<"error" | "tertiary" | "secondary", { dot: string; badge: string }> = {
  error: { dot: "bg-error", badge: "text-error bg-error-container/40" },
  tertiary: { dot: "bg-tertiary", badge: "text-tertiary bg-surface-container-lowest" },
  secondary: { dot: "bg-secondary", badge: "text-secondary bg-surface-container-lowest" },
};

function ToggleSwitch({
  checked,
  onChange,
  ariaLabel,
  size = "md",
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  ariaLabel: string;
  size?: "md" | "sm";
}) {
  const track = size === "sm" ? "w-9 h-5 after:h-4 after:w-4" : "w-11 h-6 after:h-5 after:w-5";
  return (
    <label className="relative inline-flex items-center cursor-pointer shrink-0">
      <input
        type="checkbox"
        className="sr-only peer"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={ariaLabel}
      />
      <div
        className={`${track} bg-surface-container rounded-full peer peer-checked:bg-primary after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-on-primary-container after:rounded-full after:transition-all peer-checked:after:translate-x-full peer-checked:after:border-white`}
      />
    </label>
  );
}

export default function SettingsPage() {
  // Credenciais EcoFlow Open API
  const [ecoflowEndpointRegion, setEcoflowEndpointRegion] = useState("https://api.ecoflow.com");
  const [ecoflowAccessKey, setEcoflowAccessKey] = useState("");
  const [ecoflowAccessSecret, setEcoflowAccessSecret] = useState("");
  const [ecoflowSerialNumber, setEcoflowSerialNumber] = useState("");

  interface DiscoveredDeviceItem {
    sn: string;
    deviceName: string;
    productName: string;
    online: number;
  }

  const [isDiscoveringDevices, setIsDiscoveringDevices] = useState(false);
  const [discoveredDevices, setDiscoveredDevices] = useState<DiscoveredDeviceItem[]>([]);
  const [activeDetectedBadge, setActiveDetectedBadge] = useState<{
    productName: string;
    online: number;
  } | null>(null);
  const [discoveryMessage, setDiscoveryMessage] = useState<{
    isSuccess: boolean;
    text: string;
  } | null>(null);

  // Canais de Notificação
  const [isNotificationActive, setIsNotificationActive] = useState(true);
  const [isWebPushActive, setIsWebPushActive] = useState(true);
  const [isTelegramActive, setIsTelegramActive] = useState(true);
  const [isWhatsAppActive, setIsWhatsAppActive] = useState(true);
  const [isPushSupported, setIsPushSupported] = useState(true);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | "unsupported">("default");
  const [isSubscribingPush, setIsSubscribingPush] = useState(false);
  const [isTestingPush, setIsTestingPush] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<{
    isSuccess: boolean;
    message: string;
  } | null>(null);

  const [telegramBotToken, setTelegramBotToken] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [whatsappPhoneNumber, setWhatsappPhoneNumber] = useState("");
  const [whatsappApiKey, setWhatsappApiKey] = useState("");

  // Relatório Executivo Noturno
  const [isDailyReportActive, setIsDailyReportActive] = useState<boolean>(true);
  const [dailyReportTime, setDailyReportTime] = useState<string>("21:00");

  // Alertas Críticos Multi-Canal
  const [isAlertOnBlackout, setIsAlertOnBlackout] = useState<boolean>(true);
  const [isAlertOnGridRestore, setIsAlertOnGridRestore] = useState<boolean>(true);
  const [isAlertOnOverload, setIsAlertOnOverload] = useState<boolean>(true);
  const [isAlertOnThermalRisk, setIsAlertOnThermalRisk] = useState<boolean>(true);
  const [isAlertOnAtsFailure, setIsAlertOnAtsFailure] = useState<boolean>(true);
  const [alertCooldownMinutes, setAlertCooldownMinutes] = useState<number>(10);

  // Parâmetros Econômicos & Tarifa
  const [energyCostPerKwh, setEnergyCostPerKwh] = useState<number>(0.92);
  const [currencySymbol, setCurrencySymbol] = useState<string>("R$");
  const [peakTariffPerKwh, setPeakTariffPerKwh] = useState<number>(1.85);
  const [intermediateTariffPerKwh, setIntermediateTariffPerKwh] = useState<number>(1.15);
  const [offPeakTariffPerKwh, setOffPeakTariffPerKwh] = useState<number>(0.65);

  // Retorno sobre Investimento (Payback Solar & CAPEX)
  const [solarPanelCapacityWatts, setSolarPanelCapacityWatts] = useState<number>(0);
  const [totalCapexBrl, setTotalCapexBrl] = useState<number>(0.0);
  const [installationDate, setInstallationDate] = useState<string>("");
  const [annualEnergyInflationRate, setAnnualEnergyInflationRate] = useState<number>(6.5);
  const [targetPaybackYears, setTargetPaybackYears] = useState<number>(3.0);
  const [capexNotes, setCapexNotes] = useState<string>("");

  // Estados de controle e feedback
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Testes de canais
  const [isTestingTelegram, setIsTestingTelegram] = useState(false);
  const [telegramFeedback, setTelegramFeedback] = useState<{
    isSuccess: boolean;
    message: string;
  } | null>(null);

  const [isTestingWhatsApp, setIsTestingWhatsApp] = useState(false);
  const [whatsappFeedback, setWhatsappFeedback] = useState<{
    isSuccess: boolean;
    message: string;
  } | null>(null);

  // Segredos mascarados
  const [hasEcoflowAccessSecret, setHasEcoflowAccessSecret] = useState(false);
  const [ecoflowAccessSecretMasked, setEcoflowAccessSecretMasked] = useState("");
  const [hasTelegramBotToken, setHasTelegramBotToken] = useState(false);
  const [telegramBotTokenMasked, setTelegramBotTokenMasked] = useState("");
  const [hasWhatsappApiKey, setHasWhatsappApiKey] = useState(false);
  const [whatsappApiKeyMasked, setWhatsappApiKeyMasked] = useState("");

  const loadSettings = async () => {
    try {
      const response = await fetch("/api/settings");
      const json = await response.json();
      if (!response.ok || !json.success) {
        setFeedback({
          type: "error",
          message: json.message || "Erro ao carregar configurações do servidor.",
        });
        return;
      }
      if (json.data) {
        setEcoflowEndpointRegion(json.data.ecoflowEndpointRegion || "https://api.ecoflow.com");
        setEcoflowAccessKey(json.data.ecoflowAccessKey || "");
        setHasEcoflowAccessSecret(Boolean(json.data.hasEcoflowAccessSecret));
        setEcoflowAccessSecretMasked(json.data.ecoflowAccessSecretMasked || "");
        setEcoflowAccessSecret("");
        setEcoflowSerialNumber(json.data.ecoflowSerialNumber || "");

        setHasTelegramBotToken(Boolean(json.data.hasTelegramBotToken));
        setTelegramBotTokenMasked(json.data.telegramBotTokenMasked || "");
        setTelegramBotToken("");
        setTelegramChatId(json.data.telegramChatId || "");

        setWhatsappPhoneNumber(json.data.whatsappPhoneNumber || "");
        setHasWhatsappApiKey(Boolean(json.data.hasWhatsappApiKey));
        setWhatsappApiKeyMasked(json.data.whatsappApiKeyMasked || "");
        setWhatsappApiKey("");

        setIsNotificationActive(json.data.isNotificationActive ?? true);
        setIsWebPushActive(json.data.isWebPushActive ?? true);
        setIsTelegramActive(json.data.isTelegramActive ?? true);
        setIsWhatsAppActive(json.data.isWhatsAppActive ?? true);
        setIsDailyReportActive(json.data.isDailyReportActive ?? true);
        setDailyReportTime(json.data.dailyReportTime || "21:00");

        setIsAlertOnBlackout(json.data.isAlertOnBlackout ?? true);
        setIsAlertOnGridRestore(json.data.isAlertOnGridRestore ?? true);
        setIsAlertOnOverload(json.data.isAlertOnOverload ?? true);
        setIsAlertOnThermalRisk(json.data.isAlertOnThermalRisk ?? true);
        setIsAlertOnAtsFailure(json.data.isAlertOnAtsFailure ?? true);
        setAlertCooldownMinutes(
          typeof json.data.alertCooldownMinutes === "number" ? json.data.alertCooldownMinutes : 10
        );

        setEnergyCostPerKwh(
          typeof json.data.energyCostPerKwh === "number" ? json.data.energyCostPerKwh : 0.92
        );
        setCurrencySymbol(json.data.currencySymbol || "R$");
        setPeakTariffPerKwh(
          typeof json.data.peakTariffPerKwh === "number" ? json.data.peakTariffPerKwh : 1.85
        );
        setIntermediateTariffPerKwh(
          typeof json.data.intermediateTariffPerKwh === "number" ? json.data.intermediateTariffPerKwh : 1.15
        );
        setOffPeakTariffPerKwh(
          typeof json.data.offPeakTariffPerKwh === "number" ? json.data.offPeakTariffPerKwh : 0.65
        );

        setSolarPanelCapacityWatts(
          typeof json.data.solarPanelCapacityWatts === "number"
            ? json.data.solarPanelCapacityWatts
            : 0
        );
        setTotalCapexBrl(
          typeof json.data.totalCapexBrl === "number" ? json.data.totalCapexBrl : 0.0
        );
        setInstallationDate(
          json.data.installationDate ? json.data.installationDate.split("T")[0] : ""
        );
        setAnnualEnergyInflationRate(
          typeof json.data.annualEnergyInflationRate === "number"
            ? json.data.annualEnergyInflationRate
            : 6.5
        );
        setTargetPaybackYears(
          typeof json.data.targetPaybackYears === "number" ? json.data.targetPaybackYears : 3.0
        );
        setCapexNotes(json.data.capexNotes || "");

        setCriticalAlertChannel(json.data.criticalAlertChannel || "");
        setEcoFlowStatus(json.data.ecoFlowStatus ?? null);
        setReportMetrics({
          generation: json.data.dailyReportMetricGeneration ?? true,
          savings: json.data.dailyReportMetricSavings ?? true,
          atsCycles: json.data.dailyReportMetricAtsCycles ?? true,
          soc: json.data.dailyReportMetricSoc ?? true,
        });
      }
    } catch (err) {
      console.error("Erro ao carregar configurações:", err);
      setFeedback({
        type: "error",
        message: "Falha de comunicação ao carregar as configurações salvas.",
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
    if (typeof window !== "undefined") {
      const supported =
        "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      setIsPushSupported(supported);
      if (supported) {
        setPushPermission(Notification.permission);
      } else {
        setPushPermission("unsupported");
      }
    }
  }, []);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ecoflowEndpointRegion,
          ecoflowAccessKey,
          ecoflowAccessSecret,
          ecoflowSerialNumber,
          telegramBotToken,
          telegramChatId,
          whatsappPhoneNumber,
          whatsappApiKey,
          isNotificationActive,
          isWebPushActive,
          isTelegramActive,
          isWhatsAppActive,
          isDailyReportActive,
          dailyReportTime,
          isAlertOnBlackout,
          isAlertOnGridRestore,
          isAlertOnOverload,
          isAlertOnThermalRisk,
          isAlertOnAtsFailure,
          alertCooldownMinutes: Number(alertCooldownMinutes),
          energyCostPerKwh: Number(energyCostPerKwh),
          currencySymbol,
          peakTariffPerKwh: Number(peakTariffPerKwh),
          intermediateTariffPerKwh: Number(intermediateTariffPerKwh),
          offPeakTariffPerKwh: Number(offPeakTariffPerKwh),
          solarPanelCapacityWatts: Number(solarPanelCapacityWatts),
          totalCapexBrl: Number(totalCapexBrl),
          installationDate: installationDate || undefined,
          annualEnergyInflationRate: Number(annualEnergyInflationRate),
          targetPaybackYears: Number(targetPaybackYears),
          capexNotes: capexNotes || undefined,
          criticalAlertChannel,
          dailyReportMetricGeneration: reportMetrics.generation,
          dailyReportMetricSavings: reportMetrics.savings,
          dailyReportMetricAtsCycles: reportMetrics.atsCycles,
          dailyReportMetricSoc: reportMetrics.soc,
        }),
      });

      const json = await response.json();
      if (json.success) {
        const message = "Configurações e credenciais salvas com sucesso!";
        setFeedback({ type: "success", message });
        toast({ title: "Configurações salvas", description: message, variant: "success" });
        await loadSettings();
      } else {
        const message = json.message || "Erro ao salvar credenciais.";
        setFeedback({ type: "error", message });
        toast({ title: "Erro ao salvar", description: message, variant: "destructive" });
      }
    } catch {
      const message = "Falha na comunicação com o servidor.";
      setFeedback({ type: "error", message });
      toast({ title: "Erro de comunicação", description: message, variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDiscoverDevices = async () => {
    setIsDiscoveringDevices(true);
    setDiscoveryMessage(null);
    try {
      const response = await fetch("/api/devices/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpointRegion: ecoflowEndpointRegion,
          accessKey: ecoflowAccessKey,
          accessSecret: ecoflowAccessSecret,
        }),
        signal: AbortSignal.timeout(30000),
      });
      // Corpo pode ser HTML (pagina de erro do Next/proxy em 5xx): ler como
      // texto primeiro para nao mascarar o status real como "erro de rede".
      const rawBody = await response.text();
      let json: {
        success?: boolean;
        message?: string;
        devices?: DiscoveredDeviceItem[];
      } = {};
      try {
        json = JSON.parse(rawBody);
      } catch {
        json = {};
      }
      // W-1 (F8A): o handler responde devices/count na RAIZ (sem campo data) —
      // ler json.data.devices escondia todo sucesso como erro nesta tela.
      const devices: DiscoveredDeviceItem[] = Array.isArray(json.devices) ? json.devices : [];
      if (json.success) {
        setDiscoveredDevices(devices);
        if (devices.length > 0) {
          const first = devices[0];
          setEcoflowSerialNumber(first.sn);
          setActiveDetectedBadge({
            productName: first.productName || first.deviceName || "Estação EcoFlow",
            online: first.online,
          });
          const text = `Sucesso! Localizado(s) ${devices.length} dispositivo(s). Selecionado: ${first.deviceName || first.productName} (${first.sn}).`;
          setDiscoveryMessage({ isSuccess: true, text });
          toast({ title: "Dispositivo Localizado", description: text, variant: "success" });
        } else {
          setDiscoveryMessage({
            isSuccess: false,
            text: "Nenhum dispositivo encontrado vinculado a esta conta EcoFlow Developer.",
          });
        }
      } else {
        setDiscoveryMessage({
          isSuccess: false,
          text:
            json.message ||
            `Falha na descoberta de dispositivos (HTTP ${response.status} do servidor WattFlow). Verifique suas chaves Open API e tente novamente.`,
        });
      }
    } catch (error) {
      const isTimeout = error instanceof DOMException && error.name === "TimeoutError";
      setDiscoveryMessage({
        isSuccess: false,
        text: isTimeout
          ? "Tempo limite excedido ao consultar os dispositivos EcoFlow (30s). Tente novamente; se persistir, verifique se o servidor local está em execução."
          : "Não foi possível conectar ao servidor (WattFlow) para buscar os dispositivos. Verifique se o servidor local está em execução e recarregue a página. A API EcoFlow é consultada pelo servidor, não pelo navegador.",
      });
    } finally {
      setIsDiscoveringDevices(false);
    }
  };

  const handleTestTelegram = async () => {
    setIsTestingTelegram(true);
    setTelegramFeedback(null);
    try {
      const response = await fetch("/api/test-notification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "TELEGRAM",
          telegramBotToken,
          telegramChatId,
        }),
      });
      const json = await response.json();
      const message = json.message || "Resposta do teste Telegram recebida.";
      setTelegramFeedback({ isSuccess: json.success, message });
      toast({
        title: json.success ? "Teste Telegram enviado" : "Falha no teste Telegram",
        description: message,
        variant: json.success ? "success" : "destructive",
      });
    } catch {
      const message = "Erro de rede ao disparar teste para o Telegram.";
      setTelegramFeedback({ isSuccess: false, message });
      toast({ title: "Erro de rede", description: message, variant: "destructive" });
    } finally {
      setIsTestingTelegram(false);
    }
  };

  const handleTestWhatsApp = async () => {
    setIsTestingWhatsApp(true);
    setWhatsappFeedback(null);
    try {
      const response = await fetch("/api/test-notification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "WHATSAPP",
          whatsappPhoneNumber,
          whatsappApiKey,
        }),
      });
      const json = await response.json();
      const message = json.message || "Resposta do teste WhatsApp recebida.";
      setWhatsappFeedback({ isSuccess: json.success, message });
      toast({
        title: json.success ? "Teste WhatsApp enviado" : "Falha no teste WhatsApp",
        description: message,
        variant: json.success ? "success" : "destructive",
      });
    } catch {
      const message = "Erro de rede ao disparar teste para o WhatsApp.";
      setWhatsappFeedback({ isSuccess: false, message });
      toast({ title: "Erro de rede", description: message, variant: "destructive" });
    } finally {
      setIsTestingWhatsApp(false);
    }
  };

  const handleSubscribePush = async () => {
    if (!isPushSupported || typeof window === "undefined") {
      toast({
        title: "Não suportado",
        description: "Seu navegador não suporta notificações Web Push nativas.",
        variant: "destructive",
      });
      return;
    }
    setIsSubscribingPush(true);
    setPushFeedback(null);
    try {
      const permission = await Notification.requestPermission();
      setPushPermission(permission);
      if (permission !== "granted") {
        const msg =
          permission === "denied"
            ? "Permissão bloqueada no navegador. Habilite notificações nas configurações do site."
            : "Permissão de notificações não concedida.";
        setPushFeedback({ isSuccess: false, message: msg });
        toast({ title: "Push não concedido", description: msg, variant: "destructive" });
        return;
      }

      const keyResponse = await fetch("/api/push/public-key");
      const keyContentType = keyResponse.headers.get("content-type") || "";
      let keyJson: { publicKey?: string; message?: string } | null = null;
      if (keyContentType.includes("application/json")) {
        keyJson = await keyResponse.json();
      } else {
        const errText = await keyResponse.text();
        throw new Error(`Resposta inesperada do servidor (${keyResponse.status}): ${errText.slice(0, 80)}`);
      }

      if (!keyResponse.ok || !keyJson?.publicKey) {
        throw new Error(keyJson?.message || "Chave pública VAPID não configurada.");
      }

      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();

      if (!subscription) {
        const padding = "=".repeat((4 - (keyJson.publicKey.length % 4)) % 4);
        const base64 = (keyJson.publicKey + padding).replace(/-/g, "+").replace(/_/g, "/");
        const rawData = window.atob(base64);
        const outputArray = new Uint8Array(rawData.length);
        for (let i = 0; i < rawData.length; ++i) {
          outputArray[i] = rawData.charCodeAt(i);
        }
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: outputArray,
        });
      }

      const saveResponse = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify(subscription),
      });

      const saveContentType = saveResponse.headers.get("content-type") || "";
      let saveJson: { success?: boolean; message?: string } | null = null;
      if (saveContentType.includes("application/json")) {
        saveJson = await saveResponse.json();
      } else {
        const errText = await saveResponse.text();
        throw new Error(`Falha na comunicação com o servidor (${saveResponse.status}): ${errText.slice(0, 80)}`);
      }

      if (saveResponse.ok && saveJson?.success) {
        setPushFeedback({
          isSuccess: true,
          message: "Notificações Web Push ativadas com sucesso neste dispositivo!",
        });
        toast({
          title: "Web Push Conectado",
          description: "Alertas de comutação ATS ativos no navegador.",
          variant: "success",
        });
      } else {
        throw new Error(saveJson?.message || "Erro ao salvar inscrição no servidor.");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Falha ao assinar Web Push.";
      setPushFeedback({ isSuccess: false, message: msg });
      toast({ title: "Falha no Web Push", description: msg, variant: "destructive" });
    } finally {
      setIsSubscribingPush(false);
    }
  };

  const handleTestPush = async () => {
    setIsTestingPush(true);
    setPushFeedback(null);
    try {
      const response = await fetch("/api/push/test", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({
          title: "WattFlow - Teste de Notificação",
          message: "Notificação de teste recebida com sucesso! O canal Web Push está ativo.",
        }),
      });

      const contentType = response.headers.get("content-type") || "";
      let json: { success?: boolean; message?: string } | null = null;
      if (contentType.includes("application/json")) {
        json = await response.json();
      } else {
        const errText = await response.text();
        throw new Error(`Servidor retornou resposta inesperada (${response.status}): ${errText.slice(0, 80)}`);
      }

      if (response.ok && json?.success) {
        setPushFeedback({ isSuccess: true, message: json?.message || "Notificação de teste disparada com sucesso!" });
        toast({
          title: "Push Enviado",
          description: "Verifique se o alerta chegou na central de notificações.",
          variant: "success",
        });
      } else {
        throw new Error(json?.message || "Erro ao disparar notificação.");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro ao testar push.";
      setPushFeedback({ isSuccess: false, message: msg });
      toast({ title: "Erro no Push", description: msg, variant: "destructive" });
    } finally {
      setIsTestingPush(false);
    }
  };

  // ------------------------------------------------------------------
  // TELA 06 — elementos visuais da região do mock (Stitch)
  // ------------------------------------------------------------------
  const [showEcoflowSecret, setShowEcoflowSecret] = useState(false);
  const [reportMetrics, setReportMetrics] = useState<Record<ReportMetricKey, boolean>>({
    generation: true,
    savings: true,
    atsCycles: true,
    soc: true,
  });

  interface EcoFlowStatus {
    status: "ok" | "error";
    latencyMs: number | null;
    checkedAt: string;
    quotaRemaining: number | null;
    message: string | null;
  }
  const [ecoFlowStatus, setEcoFlowStatus] = useState<EcoFlowStatus | null>(null);
  const [criticalAlertChannel, setCriticalAlertChannel] = useState("");

  // Amortização REAL via GET /api/finance/payback (mesma fonte do widget da home
  // e da curva em Estatísticas). A meta em meses é só referência configurada —
  // NÃO mede dinheiro economizado.
  const [paybackData, setPaybackData] = useState<PaybackAnalysisResponse | null>(null);
  const [paybackLoading, setPaybackLoading] = useState(true);
  const [paybackError, setPaybackError] = useState<string | null>(null);
  const [paybackReloadKey, setPaybackReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setPaybackLoading(true);
      setPaybackError(null);
      try {
        const res = await fetch("/api/finance/payback", { cache: "no-store" });
        const json = await res.json();
        if (cancelled) return;
        if (res.ok && json.success && json.data) {
          setPaybackData(json.data as PaybackAnalysisResponse);
        } else {
          setPaybackData(null);
          setPaybackError(json?.message || "Não foi possível carregar a amortização real.");
        }
      } catch {
        if (!cancelled) {
          setPaybackData(null);
          setPaybackError("Falha de rede ao carregar a amortização real.");
        }
      } finally {
        if (!cancelled) setPaybackLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [paybackReloadKey]);

  const paybackProjection = useMemo(() => {
    const targetMonths = Math.max(1, Math.round((Number(targetPaybackYears) || 0) * 12));
    let elapsedMonths = 0;
    if (installationDate) {
      const start = new Date(`${installationDate}T00:00:00`);
      if (!Number.isNaN(start.getTime())) {
        const now = new Date();
        elapsedMonths = Math.max(
          0,
          (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth())
        );
      }
    }

    const isConfigured = Boolean(paybackData?.isConfigured && paybackData.totalCapexBrl > 0);
    const pct = isConfigured
      ? Math.max(0, Math.min(100, paybackData!.amortizationPercentage))
      : null;
    const amortized = isConfigured ? paybackData!.amortizedAmountBrl : null;

    let breakEvenLabel: string | null = null;
    if (isConfigured && paybackData) {
      const iso = paybackData.isBreakEvenAchieved
        ? paybackData.actualBreakEvenDateIso
        : (paybackData.simplePayback.estimatedBreakEvenDateIso ??
          paybackData.discountedPayback.estimatedBreakEvenDateIso);
      if (iso) {
        const d = new Date(iso);
        if (!Number.isNaN(d.getTime())) {
          const raw = d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
          breakEvenLabel = raw.charAt(0).toUpperCase() + raw.slice(1).replace(" de ", " / ");
        }
      }
    }

    return { targetMonths, elapsedMonths, pct, amortized, breakEvenLabel, isConfigured };
  }, [paybackData, targetPaybackYears, installationDate]);

  const pushStatusLabel = !isPushSupported
    ? "Não Suportado"
    : pushPermission === "granted"
      ? "Ativo (Navegador)"
      : pushPermission === "denied"
        ? "Bloqueado"
        : "Pendente de Autorização";

  const ecoFlowTone =
    ecoFlowStatus?.status === "ok"
      ? {
          icon: "ok" as const,
          text: "text-primary",
          topContainer: "bg-primary-container/15 text-primary",
          dot: "bg-primary",
          label: `API Conectada • Latência ${ecoFlowStatus.latencyMs ?? "—"}${ecoFlowStatus.latencyMs == null ? "" : "ms"}`,
        }
      : ecoFlowStatus?.status === "error"
        ? {
            icon: "error" as const,
            text: "text-error",
            topContainer: "bg-error-container/20 text-error",
            dot: "bg-error",
            label: `API em Falha • ${ecoFlowStatus.message ?? "—"}`,
          }
        : {
            icon: "neutral" as const,
            text: "text-on-surface-variant",
            topContainer: "bg-surface-container text-on-surface-variant",
            dot: "bg-outline-variant",
            label: "API Sem Diagnóstico • —",
          };

  const ecoFlowRibbonLabel =
    ecoFlowStatus?.status === "ok"
      ? `Handshake API V2: 200 OK • Latência ${ecoFlowStatus.latencyMs ?? "—"}${ecoFlowStatus.latencyMs == null ? "" : "ms"}`
      : ecoFlowStatus?.status === "error"
        ? `Handshake API V2: FALHA • ${ecoFlowStatus.message ?? "—"}`
        : "Handshake API V2: — • Latência —";

  const handleFactoryReset = () => {
    loadSettings();
    toast({
      title: "Configurações Recarregadas",
      description: "Valores persistidos foram recarregados do servidor.",
      variant: "default",
    });
  };

  const handleCopyAccessKey = () => {
    if (!ecoflowAccessKey) {
      return;
    }
    navigator.clipboard
      .writeText(ecoflowAccessKey)
      .then(() =>
        toast({ title: "Chave Copiada", description: "Access Key copiada para a área de transferência.", variant: "success" })
      )
      .catch(() => toast({ title: "Falha ao copiar", description: "Não foi possível copiar a chave.", variant: "destructive" }));
  };

  const handleRecalculate = () => {
    setPaybackReloadKey((key) => key + 1);
    toast({
      title: "Projeção Recalculada",
      description: "Os balizadores de ROI, Break-Even e Payback foram reprocessados.",
      variant: "success",
    });
  };

  const alertRows = [
    {
      title: "Blecaute na Concessionária",
      badge: "LATÊNCIA < 500ms",
      tone: "error",
      pulse: true,
      desc: "Disparo instantâneo no milissegundo em que a ATS comuta para alimentação das baterias EcoFlow.",
      channels: "Todos Canais",
      checked: isAlertOnBlackout,
      onChange: setIsAlertOnBlackout,
    },
    {
      title: "Retorno de Rede Pública Estabilizada",
      badge: "TIMER: 3 MINUTOS",
      tone: "tertiary",
      pulse: false,
      desc: "Confirmação de que a tensão da concessionária permaneceu em 127V/220V sem surtos antes da retransferência da ATS.",
      channels: "Push + Telegram",
      checked: isAlertOnGridRestore,
      onChange: setIsAlertOnGridRestore,
    },
    {
      title: "Sobrecarga AC / Consumo Crítico",
      badge: "> 2.800 W POR 10s",
      tone: "secondary",
      pulse: false,
      desc: "Alerta preventivo antes que os inversores atinjam o limite de corte de pico de 3.600W.",
      channels: "Todos Canais",
      checked: isAlertOnOverload,
      onChange: setIsAlertOnOverload,
    },
    {
      title: "Risco Térmico da Bateria (LiFePO4)",
      badge: "SOS / CRÍTICO > 45°C",
      tone: "error",
      pulse: false,
      desc: "Gatilho de resfriamento forçado e comutação para bypass em caso de superaquecimento celular.",
      channels: "SOS Imediato",
      checked: isAlertOnThermalRisk,
      onChange: setIsAlertOnThermalRisk,
    },
    {
      title: "Anomalia ou Falha Mecânica na ATS",
      badge: "DELAYS > 25ms",
      tone: "secondary",
      pulse: false,
      desc: "Disparo se os contatos da ATS Tomzn levarem mais de 25ms para fechar arco ou perda de telemetria Modbus.",
      channels: "Push + Telegram",
      checked: isAlertOnAtsFailure,
      onChange: setIsAlertOnAtsFailure,
    },
  ] as const;

  return (
    <Layout>
      <form
        onSubmit={handleSubmit}
        noValidate
        className="flex flex-col w-full -mt-4 sm:-mt-6 space-y-space-lg pb-16"
      >
        {/* ============================================================ */}
        {/* TOP COCKPIT CONTROL HEADER */}
        {/* ============================================================ */}
        <section className="flex flex-col xl:flex-row items-start xl:items-center justify-between gap-space-md bg-surface-container-low p-space-lg rounded-[8px] shadow-md relative overflow-hidden">
          <div className="absolute -right-24 -top-24 w-80 h-80 rounded-full bg-primary/5 pointer-events-none blur-3xl" />
          <div className="space-y-space-xs z-10">
            <div className="flex flex-wrap items-center gap-space-sm">
              <h1 className="font-headline-xl text-headline-xl text-on-surface tracking-tight">
                Configurações do Sistema
              </h1>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-primary-container/20 text-primary font-label-caps text-label-caps tracking-wide uppercase">
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                Sistema Operacional Seguro
              </span>
              <span className="font-label-caps text-label-caps text-on-surface-variant bg-surface-container-high px-2 py-1 rounded">
                SYS.CFG-2024 • KERNEL TELEMETRIA v2.4.9
              </span>
            </div>
            <p className="font-body-md text-body-md text-on-surface-variant max-w-3xl">
              <strong className="text-on-surface font-medium">
                Credenciais, Mensageria &amp; Parâmetros Econômicos:
              </strong>{" "}
              Central unificada de parametrização de chaves de API, gateways de alerta via push/mensageiros e
              balizadores contábeis de payback.
            </p>
          </div>
          <div className="flex items-center gap-space-sm shrink-0 z-10 w-full xl:w-auto justify-end">
            <button
              type="button"
              onClick={handleFactoryReset}
              className="px-4 py-2.5 rounded font-body-sm text-body-sm font-medium text-on-surface-variant bg-surface-container-high hover:bg-surface-variant hover:text-on-surface transition-all flex items-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-[18px] h-[18px]" aria-hidden="true" />
              <span>Restaurar Padrões de Fábrica</span>
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2.5 rounded font-body-sm text-body-sm font-semibold bg-primary text-on-primary hover:bg-surface-tint shadow-lg transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isSaving ? (
                <Loader2 className="w-[18px] h-[18px] animate-spin" aria-hidden="true" />
              ) : (
                <BadgeCheck className="w-[18px] h-[18px]" aria-hidden="true" />
              )}
              <span>{isSaving ? "Sincronizando..." : "Salvar Todas as Configurações"}</span>
            </button>
          </div>
        </section>

        {/* TOAST / FEEDBACK (oculto por padrão) */}
        {feedback && (
          <div
            role="alert"
            aria-live="polite"
            className={`flex items-center justify-between gap-space-md p-space-md rounded-lg shadow-xl transition-all ${
              feedback.type === "success"
                ? "bg-surface-container-high text-primary"
                : "bg-error-container/30 text-error"
            }`}
          >
            <div className="flex items-center gap-3">
              {feedback.type === "success" ? (
                <CheckCircle2 className="w-5 h-5 shrink-0 text-primary" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-5 h-5 shrink-0 text-error" aria-hidden="true" />
              )}
              <span className="font-body-sm text-body-sm text-on-surface">{feedback.message}</span>
            </div>
            <span className="font-label-caps text-label-caps uppercase">
              {feedback.type === "success" ? "ACK 200 OK" : "ERRO"}
            </span>
          </div>
        )}

        {/* ============================================================ */}
        {/* BENTO GRID */}
        {/* ============================================================ */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-space-lg">
          {/* ---------------------------------------------------------- */}
          {/* 1. EcoFlow Developer Open API (Span 12) */}
          {/* ---------------------------------------------------------- */}
          <section className="xl:col-span-12 bg-surface-container-low p-space-lg rounded-[8px] shadow-sm space-y-space-md">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm pb-space-sm">
              <div className="flex items-center gap-space-sm">
                <div className="w-8 h-8 rounded bg-surface-container flex items-center justify-center text-primary shrink-0">
                  <Cloud className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-headline-md text-headline-md text-on-surface tracking-tight">
                    1. EcoFlow Developer Open API
                  </h2>
                  <p className="font-caption text-caption text-on-surface-variant">
                    Integração direta com a nuvem IoT da EcoFlow para telemetria em tempo real de baterias River e
                    Delta Pro.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-surface-container text-tertiary font-label-caps text-label-caps uppercase">
                  <Lock className="w-[14px] h-[14px]" aria-hidden="true" />
                  Cifrado (AES-256)
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-label-caps text-label-caps uppercase ${ecoFlowTone.topContainer}`}
                  title={ecoFlowStatus?.checkedAt || undefined}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${ecoFlowTone.dot}`} />
                  {ecoFlowTone.label}
                </span>
              </div>
            </div>

            {/* Form Row 1: Region & SN */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-space-md items-end">
              <div className="md:col-span-4 space-y-1">
                <label
                  htmlFor="ecoflow-region-select"
                  className="block font-label-caps text-label-caps text-on-surface-variant uppercase"
                >
                  Região do Endpoint
                </label>
                <div className="relative">
                  <select
                    id="ecoflow-region-select"
                    value={ecoflowEndpointRegion}
                    onChange={(e) => setEcoflowEndpointRegion(e.target.value)}
                    className="w-full h-10 px-3 pr-8 rounded bg-surface-container-lowest text-on-surface font-telemetry-md text-telemetry-md appearance-none focus:outline-none focus:bg-surface-container-high transition-colors cursor-pointer"
                  >
                    <option value="https://api.ecoflow.com">Global / Brasil (api.ecoflow.com)</option>
                    <option value="https://api-e.ecoflow.com">Europa (api-e.ecoflow.com)</option>
                    {/* Sem api-a.ecoflow.com (América do Norte): fora da allowlist server-side
                        (ecoflowAllowlist.ts) — a opção falhava sempre com 400. Remoção intencional. */}
                  </select>
                  <ChevronDown
                    className="absolute right-2.5 top-2.5 w-[18px] h-[18px] text-on-surface-variant pointer-events-none"
                    aria-hidden="true"
                  />
                </div>
              </div>

              <div className="md:col-span-5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="ecoflow-sn-input"
                    className="block font-label-caps text-label-caps text-on-surface-variant uppercase"
                  >
                    Número de Série (SN) do Dispositivo
                  </label>
                  <span className="font-label-caps text-label-caps text-primary bg-primary-container/20 px-1.5 rounded whitespace-nowrap">
                    Detectado: {activeDetectedBadge?.productName ?? "—"}
                  </span>
                </div>
                <div className="relative flex items-center">
                  <input
                    id="ecoflow-sn-input"
                    type="text"
                    spellCheck={false}
                    placeholder="Ex: R331ZEB..."
                    value={ecoflowSerialNumber}
                    onChange={(e) => setEcoflowSerialNumber(e.target.value)}
                    className="w-full h-10 px-3 rounded bg-surface-container-lowest text-on-surface font-telemetry-md text-telemetry-md focus:outline-none focus:bg-surface-container-high transition-colors uppercase"
                  />
                  <Cpu
                    className="absolute right-2.5 w-[18px] h-[18px] text-outline pointer-events-none"
                    aria-hidden="true"
                  />
                </div>
              </div>

              <div className="md:col-span-3">
                <button
                  type="button"
                  onClick={handleDiscoverDevices}
                  disabled={isDiscoveringDevices || !ecoflowAccessKey}
                  className="w-full h-10 px-4 rounded font-body-sm text-body-sm font-semibold bg-surface-container text-primary hover:bg-surface-container-high transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
                >
                  {isDiscoveringDevices ? (
                    <Loader2 className="w-[18px] h-[18px] animate-spin" aria-hidden="true" />
                  ) : (
                    <Radar className="w-[18px] h-[18px]" aria-hidden="true" />
                  )}
                  <span>{isDiscoveringDevices ? "Buscando..." : "Buscar Dispositivos"}</span>
                </button>
              </div>
            </div>

            {discoveryMessage && (
              <div
                className={`p-space-sm rounded font-caption text-caption font-mono ${
                  discoveryMessage.isSuccess ? "bg-surface-container-lowest text-primary" : "bg-error-container/30 text-error"
                }`}
              >
                {discoveryMessage.text}
              </div>
            )}

            {/* Form Row 2: Access Credentials */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-space-md">
              <div className="space-y-1">
                <label
                  htmlFor="ecoflow-ak-input"
                  className="block font-label-caps text-label-caps text-on-surface-variant uppercase"
                >
                  Access Key
                </label>
                <div className="relative flex items-center">
                  <input
                    id="ecoflow-ak-input"
                    type="text"
                    placeholder="AK..."
                    value={ecoflowAccessKey}
                    onChange={(e) => setEcoflowAccessKey(e.target.value)}
                    className="w-full h-10 px-3 pr-10 rounded bg-surface-container-lowest text-on-surface font-telemetry-md text-telemetry-md focus:outline-none focus:bg-surface-container-high transition-colors"
                  />
                  <button
                    type="button"
                    onClick={handleCopyAccessKey}
                    title="Copiar Chave"
                    aria-label="Copiar Access Key"
                    className="absolute right-1.5 h-7 w-7 flex items-center justify-center rounded hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
                  >
                    <Copy className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="ecoflow-sk-input"
                    className="block font-label-caps text-label-caps text-on-surface-variant uppercase"
                  >
                    Access Secret
                  </label>
                  {hasEcoflowAccessSecret && (
                    <span className="font-label-caps text-label-caps text-tertiary bg-surface-container px-1.5 rounded whitespace-nowrap">
                      Hardware Enclave Secure Storage
                    </span>
                  )}
                </div>
                <div className="relative flex items-center">
                  <input
                    id="ecoflow-sk-input"
                    type={showEcoflowSecret ? "text" : "password"}
                    placeholder={hasEcoflowAccessSecret ? ecoflowAccessSecretMasked || "••••••••••••••••" : "SK..."}
                    value={ecoflowAccessSecret}
                    onChange={(e) => setEcoflowAccessSecret(e.target.value)}
                    className="w-full h-10 px-3 pr-10 rounded bg-surface-container-lowest text-on-surface font-telemetry-md text-telemetry-md focus:outline-none focus:bg-surface-container-high transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEcoflowSecret((v) => !v)}
                    title="Alternar Visibilidade"
                    aria-label={showEcoflowSecret ? "Ocultar Access Secret" : "Mostrar Access Secret"}
                    className="absolute right-1.5 h-7 w-7 flex items-center justify-center rounded hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
                  >
                    {showEcoflowSecret ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Diagnostic Status Ribbon */}
            <div
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 bg-surface-container-lowest rounded font-caption text-caption"
              title={ecoFlowStatus?.checkedAt || undefined}
            >
              <div className={`flex items-center gap-2 font-telemetry-md text-telemetry-md ${ecoFlowTone.text}`}>
                {ecoFlowTone.icon === "ok" ? (
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                ) : ecoFlowTone.icon === "error" ? (
                  <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{ecoFlowRibbonLabel}</span>
              </div>
              <div className="flex items-center gap-3 flex-wrap text-on-surface-variant font-telemetry-md text-telemetry-md">
                <span>
                  Quota Restante:{" "}
                  <strong className="text-on-surface">
                    {ecoFlowStatus?.quotaRemaining == null
                      ? "—"
                      : ecoFlowStatus.quotaRemaining.toLocaleString("pt-BR")}
                  </strong>{" "}
                  requisições diárias
                </span>
                <span className="w-1.5 h-1.5 rounded-full bg-outline-variant" />
                <span>Próxima renovação: —</span>
              </div>
            </div>
          </section>

          {/* ---------------------------------------------------------- */}
          {/* 2. Canais de Notificação (Span 8) */}
          {/* ---------------------------------------------------------- */}
          <section className="xl:col-span-8 bg-surface-container-low p-space-lg rounded-[8px] shadow-sm space-y-space-md">
            <div className="flex items-center justify-between gap-space-sm pb-space-sm">
              <div className="flex items-center gap-space-sm">
                <div className="w-8 h-8 rounded bg-surface-container flex items-center justify-center text-primary shrink-0">
                  <BellRing className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-headline-md text-headline-md text-on-surface tracking-tight">
                    2. Canais de Notificação
                  </h2>
                  <p className="font-caption text-caption text-on-surface-variant">
                    Gateways de envio de eventos instantâneos e alarmes de sistema.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <ToggleSwitch
                  checked={isNotificationActive}
                  onChange={setIsNotificationActive}
                  ariaLabel="Notificações Ativas"
                />
                <span className="font-label-caps text-label-caps text-on-surface uppercase hidden sm:inline-block">
                  Notificações Ativas
                </span>
              </div>
            </div>

            {/* Web Push Banner */}
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-space-sm p-space-md bg-surface-container-lowest rounded-lg">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded bg-surface-container-high flex items-center justify-center text-tertiary shrink-0">
                  <Smartphone className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-body-md text-body-md font-semibold text-on-surface">
                      Notificações Web Push (PWA)
                    </span>
                    <span className="font-label-caps text-label-caps text-primary bg-primary-container/20 px-1.5 py-0.5 rounded">
                      {pushStatusLabel}
                    </span>
                  </div>
                  <p className="font-caption text-caption text-on-surface-variant">
                    Notificações nativas na área de trabalho e celular sem depender de apps de terceiros.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 w-full md:w-auto">
                <button
                  type="button"
                  onClick={handleSubscribePush}
                  disabled={isSubscribingPush}
                  className="flex-1 md:flex-none px-3 py-1.5 rounded font-body-sm text-body-sm bg-surface-container hover:bg-surface-container-high text-on-surface transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSubscribingPush ? "Ativando..." : "Reautorizar"}
                </button>
                <button
                  type="button"
                  onClick={handleTestPush}
                  disabled={isTestingPush}
                  className="flex-1 md:flex-none px-3 py-1.5 rounded font-body-sm text-body-sm bg-primary/20 text-primary hover:bg-primary/30 transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Megaphone className="w-4 h-4" aria-hidden="true" />
                  <span>{isTestingPush ? "Disparando..." : "Testar Push"}</span>
                </button>
              </div>
            </div>

            {pushFeedback && (
              <div
                className={`p-space-sm rounded font-caption text-caption font-mono ${
                  pushFeedback.isSuccess ? "bg-surface-container-lowest text-primary" : "bg-error-container/30 text-error"
                }`}
              >
                {pushFeedback.message}
              </div>
            )}

            {/* Sub-Cards 2-Column Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-space-md">
              {/* Telegram */}
              <div className="bg-surface-container p-space-md rounded-lg space-y-space-sm flex flex-col justify-between">
                <div className="space-y-space-sm">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Send className="w-5 h-5 text-tertiary" aria-hidden="true" />
                      <span className="font-body-lg text-body-lg font-semibold text-on-surface">Telegram Bot</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-label-caps text-label-caps bg-surface-container-lowest px-2 py-0.5 rounded flex items-center gap-1 ${isTelegramActive ? "text-primary" : "text-on-surface-variant"}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${isTelegramActive ? "bg-primary" : "bg-outline-variant"}`} />
                        {isTelegramActive ? "Online" : "Desabilitado"}
                      </span>
                      <ToggleSwitch
                        size="sm"
                        checked={isTelegramActive}
                        onChange={setIsTelegramActive}
                        ariaLabel="Habilitar canal Telegram"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="telegram-token"
                      className="block font-label-caps text-label-caps text-on-surface-variant uppercase"
                    >
                      Bot Token
                    </label>
                    <input
                      id="telegram-token"
                      type="password"
                      placeholder={hasTelegramBotToken ? telegramBotTokenMasked || "••••••••" : "123456:ABC-DEF..."}
                      value={telegramBotToken}
                      onChange={(e) => setTelegramBotToken(e.target.value)}
                      className="w-full h-9 px-2.5 rounded bg-surface-container-lowest text-on-surface font-telemetry-md text-telemetry-md focus:outline-none focus:bg-surface-container-high transition-colors"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="telegram-chat"
                      className="block font-label-caps text-label-caps text-on-surface-variant uppercase"
                    >
                      Chat ID / Grupo
                    </label>
                    <input
                      id="telegram-chat"
                      type="text"
                      placeholder="Ex: -100123456789"
                      value={telegramChatId}
                      onChange={(e) => setTelegramChatId(e.target.value)}
                      className="w-full h-9 px-2.5 rounded bg-surface-container-lowest text-on-surface font-telemetry-md text-telemetry-md focus:outline-none focus:bg-surface-container-high transition-colors"
                    />
                    <label
                      htmlFor="critical-alert-channel"
                      className="block font-label-caps text-label-caps text-on-surface-variant uppercase"
                    >
                      Canal
                    </label>
                    <input
                      id="critical-alert-channel"
                      type="text"
                      placeholder="#wattflow-alertas-criticos"
                      value={criticalAlertChannel}
                      onChange={(e) => setCriticalAlertChannel(e.target.value)}
                      className="w-full h-9 px-2.5 rounded bg-surface-container-lowest text-on-surface font-telemetry-md text-telemetry-md focus:outline-none focus:bg-surface-container-high transition-colors"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleTestTelegram}
                  disabled={isTestingTelegram}
                  className="w-full mt-2 py-2 rounded font-body-sm text-body-sm bg-surface-container-lowest hover:bg-surface-container-high text-tertiary transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isTestingTelegram ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{isTestingTelegram ? "Enviando..." : "Testar Mensagem Telegram"}</span>
                </button>
                {telegramFeedback && (
                  <span className="font-caption text-caption font-mono text-tertiary block">
                    {telegramFeedback.message}
                  </span>
                )}
              </div>

              {/* WhatsApp */}
              <div className="bg-surface-container p-space-md rounded-lg space-y-space-sm flex flex-col justify-between">
                <div className="space-y-space-sm">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MessageSquare className="w-5 h-5 text-primary" aria-hidden="true" />
                      <span className="font-body-lg text-body-lg font-semibold text-on-surface">
                        WhatsApp (CallMeBot)
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-label-caps text-label-caps bg-surface-container-lowest px-2 py-0.5 rounded flex items-center gap-1 ${isWhatsAppActive ? "text-primary" : "text-on-surface-variant"}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${isWhatsAppActive ? "bg-primary" : "bg-outline-variant"}`} />
                        {isWhatsAppActive ? "Ativo" : "Desabilitado"}
                      </span>
                      <ToggleSwitch
                        size="sm"
                        checked={isWhatsAppActive}
                        onChange={setIsWhatsAppActive}
                        ariaLabel="Habilitar canal WhatsApp"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="whatsapp-phone"
                      className="block font-label-caps text-label-caps text-on-surface-variant uppercase"
                    >
                      Número de Telefone Internacional
                    </label>
                    <input
                      id="whatsapp-phone"
                      type="text"
                      placeholder="+5511999999999"
                      value={whatsappPhoneNumber}
                      onChange={(e) => setWhatsappPhoneNumber(e.target.value)}
                      className="w-full h-9 px-2.5 rounded bg-surface-container-lowest text-on-surface font-telemetry-md text-telemetry-md focus:outline-none focus:bg-surface-container-high transition-colors"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="whatsapp-key"
                      className="block font-label-caps text-label-caps text-on-surface-variant uppercase"
                    >
                      API Key (CallMeBot)
                    </label>
                    <input
                      id="whatsapp-key"
                      type="password"
                      placeholder={hasWhatsappApiKey ? whatsappApiKeyMasked || "••••••••" : "Chave da API"}
                      value={whatsappApiKey}
                      onChange={(e) => setWhatsappApiKey(e.target.value)}
                      className="w-full h-9 px-2.5 rounded bg-surface-container-lowest text-on-surface font-telemetry-md text-telemetry-md focus:outline-none focus:bg-surface-container-high transition-colors"
                    />
                    <span className="font-caption text-caption text-on-surface-variant block">
                      Auth Key validada para broadcast
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleTestWhatsApp}
                  disabled={isTestingWhatsApp}
                  className="w-full mt-2 py-2 rounded font-body-sm text-body-sm bg-surface-container-lowest hover:bg-surface-container-high text-primary transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isTestingWhatsApp ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{isTestingWhatsApp ? "Enviando..." : "Testar Disparo WhatsApp"}</span>
                </button>
                {whatsappFeedback && (
                  <span className="font-caption text-caption font-mono text-primary block">
                    {whatsappFeedback.message}
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* ---------------------------------------------------------- */}
          {/* 3. Relatório Executivo Noturno (Span 4) */}
          {/* ---------------------------------------------------------- */}
          <section className="xl:col-span-4 bg-surface-container-low p-space-lg rounded-[8px] shadow-sm space-y-space-md flex flex-col justify-between">
            <div className="space-y-space-sm">
              <div className="flex items-center justify-between gap-space-sm pb-space-sm">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded bg-surface-container flex items-center justify-center text-secondary shrink-0">
                    <Moon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h2 className="font-headline-md text-headline-md text-on-surface tracking-tight">
                    3. Relatório Noturno
                  </h2>
                </div>
                <ToggleSwitch
                  size="sm"
                  checked={isDailyReportActive}
                  onChange={setIsDailyReportActive}
                  ariaLabel="Relatório Noturno Ativo"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="daily-report-time"
                  className="block font-label-caps text-label-caps text-on-surface-variant uppercase"
                >
                  Horário Programado de Disparo
                </label>
                <div className="relative flex items-center">
                  <input
                    id="daily-report-time"
                    type="time"
                    value={dailyReportTime}
                    onChange={(e) => setDailyReportTime(e.target.value)}
                    className="w-full h-10 px-3 rounded bg-surface-container-lowest text-on-surface font-telemetry-md text-telemetry-md focus:outline-none focus:bg-surface-container-high transition-colors"
                  />
                  <span className="absolute right-3 font-label-caps text-label-caps text-on-surface-variant pointer-events-none">
                    BRT
                  </span>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <span className="block font-label-caps text-label-caps text-on-surface-variant uppercase">
                  Métricas Inclusas no Sumário
                </span>
                <div className="space-y-1.5">
                  {REPORT_METRICS.map((metric) => (
                    <label
                      key={metric.key}
                      className="flex items-center gap-2 p-2 rounded bg-surface-container cursor-pointer hover:bg-surface-container-high transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={reportMetrics[metric.key]}
                        onChange={(e) =>
                          setReportMetrics((prev) => ({ ...prev, [metric.key]: e.target.checked }))
                        }
                        className="rounded bg-surface-container-lowest text-primary focus:ring-0 w-4 h-4 cursor-pointer"
                      />
                      <span className="font-body-sm text-body-sm text-on-surface">{metric.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <div className="pt-2">
              <div className="p-2.5 rounded bg-surface-container-lowest flex items-center justify-between text-on-surface-variant font-caption text-caption">
                <span>Destinatários:</span>
                <span className="text-on-surface font-telemetry-md text-telemetry-md">Telegram &amp; WhatsApp</span>
              </div>
            </div>
          </section>

          {/* ---------------------------------------------------------- */}
          {/* 4. Alertas Críticos em Tempo Real (Span 12) */}
          {/* ---------------------------------------------------------- */}
          <section className="xl:col-span-12 bg-surface-container-low p-space-lg rounded-[8px] shadow-sm space-y-space-md">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm pb-space-sm">
              <div className="flex items-center gap-space-sm">
                <div className="w-8 h-8 rounded bg-surface-container flex items-center justify-center text-error shrink-0">
                  <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-headline-md text-headline-md text-on-surface tracking-tight">
                    4. Alertas Críticos em Tempo Real (Gatilhos Imediatos)
                  </h2>
                  <p className="font-caption text-caption text-on-surface-variant">
                    Políticas de interrupção instantânea, comutação de barramento e despacho de notificações
                    prioritárias.
                  </p>
                </div>
              </div>
              <span className="font-label-caps text-label-caps text-primary bg-primary-container/20 px-3 py-1 rounded whitespace-nowrap self-start sm:self-auto">
                {alertRows.filter((row) => row.checked).length} GATILHOS ATIVOS
              </span>
            </div>

            <div className="space-y-2">
              {alertRows.map((row) => {
                const tone = ALERT_TONES[row.tone];
                return (
                  <div
                    key={row.title}
                    className="flex flex-col md:flex-row md:items-center justify-between gap-space-sm p-3.5 bg-surface-container rounded-lg"
                  >
                    <div className="flex items-start md:items-center gap-3">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 mt-1 md:mt-0 ${tone.dot} ${
                          row.pulse ? "animate-ping" : ""
                        }`}
                      />
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-body-md text-body-md font-semibold text-on-surface">{row.title}</span>
                          <span className={`font-label-caps text-label-caps px-1.5 rounded ${tone.badge}`}>
                            {row.badge}
                          </span>
                        </div>
                        <p className="font-caption text-caption text-on-surface-variant">{row.desc}</p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between md:justify-end gap-3 shrink-0">
                      <div className="flex items-center gap-1 text-on-surface-variant font-label-caps text-label-caps bg-surface-container-lowest px-2 py-1 rounded">
                        <Smartphone className="w-[15px] h-[15px] text-primary" aria-hidden="true" />
                        <Send className="w-[15px] h-[15px] text-tertiary" aria-hidden="true" />
                        {row.channels !== "Push + Telegram" && (
                          <MessageSquare className="w-[15px] h-[15px] text-primary" aria-hidden="true" />
                        )}
                        <span className="ml-1 text-on-surface">{row.channels}</span>
                      </div>
                      <ToggleSwitch
                        size="sm"
                        checked={row.checked}
                        onChange={row.onChange}
                        ariaLabel={`Ativar alerta: ${row.title}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* ---------------------------------------------------------- */}
          {/* 5. Parâmetros Econômicos & CAPEX (Span 12) */}
          {/* ---------------------------------------------------------- */}
          <section className="xl:col-span-12 bg-surface-container-low p-space-lg rounded-[8px] shadow-sm space-y-space-md">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm pb-space-sm">
              <div className="flex items-center gap-space-sm">
                <div className="w-8 h-8 rounded bg-surface-container flex items-center justify-center text-primary shrink-0">
                  <Landmark className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-headline-md text-headline-md text-on-surface tracking-tight">
                    5. Parâmetros Econômicos &amp; CAPEX
                  </h2>
                  <p className="font-caption text-caption text-on-surface-variant">
                    Balizadores contábeis utilizados pelos algoritmos de ROI, Break-Even e Payback em tempo real.
                  </p>
                </div>
              </div>
              <span className="font-label-caps text-label-caps text-on-surface-variant bg-surface-container px-2 py-1 rounded whitespace-nowrap self-start sm:self-auto">
                Economia real desde a instalação
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-space-md">
              {/* Param 1: Tarifa Referência */}
              <div className="p-space-md rounded-[4px] bg-surface-container space-y-space-xs">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="energy-cost"
                    className="font-label-caps text-label-caps text-on-surface-variant uppercase"
                  >
                    Tarifa Referência
                  </label>
                  <span className="font-label-caps text-label-caps text-primary bg-primary-container/20 px-1.5 rounded whitespace-nowrap">
                    Bandeira Verde
                  </span>
                </div>
                <div className="relative flex items-center">
                  <span className="absolute left-3 font-telemetry-md text-telemetry-md text-on-surface-variant pointer-events-none">
                    {currencySymbol}
                  </span>
                  <input
                    id="energy-cost"
                    type="number"
                    step="0.01"
                    min="0.1"
                    value={energyCostPerKwh}
                    onChange={(e) => setEnergyCostPerKwh(parseFloat(e.target.value) || 0.92)}
                    className="w-full h-10 pl-11 pr-16 rounded bg-surface-container-lowest text-on-surface font-telemetry-lg text-telemetry-lg focus:outline-none focus:bg-surface-container-high transition-colors"
                  />
                  <span className="absolute right-3 font-telemetry-md text-telemetry-md text-on-surface-variant pointer-events-none">
                    / kWh
                  </span>
                </div>
                <p className="font-caption text-caption text-on-surface-variant">
                  Concessionária local (Enel/CPFL).
                </p>
              </div>

              {/* Param 2: CAPEX Inicial */}
              <div className="p-space-md rounded-[4px] bg-surface-container space-y-space-xs">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="total-capex"
                    className="font-label-caps text-label-caps text-on-surface-variant uppercase"
                  >
                    CAPEX Inicial do Sistema
                  </label>
                  <span className="font-label-caps text-label-caps text-tertiary bg-surface-container-lowest px-1.5 rounded whitespace-nowrap">
                    Hardware Total
                  </span>
                </div>
                <div className="relative flex items-center">
                  <span className="absolute left-3 font-telemetry-md text-telemetry-md text-on-surface-variant pointer-events-none">
                    {currencySymbol}
                  </span>
                  <input
                    id="total-capex"
                    type="number"
                    step="50"
                    min="0"
                    placeholder="Ex: 12500"
                    value={totalCapexBrl}
                    onChange={(e) => setTotalCapexBrl(parseFloat(e.target.value) || 0)}
                    className="w-full h-10 pl-11 pr-3 rounded bg-surface-container-lowest text-on-surface font-telemetry-lg text-telemetry-lg focus:outline-none focus:bg-surface-container-high transition-colors"
                  />
                </div>
                <p className="font-caption text-caption text-on-surface-variant truncate" title={capexNotes || undefined}>
                  {capexNotes || "Hardware do sistema (painéis + EcoFlow + ATS)."}
                </p>
              </div>

              {/* Param 2b: Potência dos Painéis (Wp) — base da previsão de geração solar */}
              <div className="p-space-md rounded-[4px] bg-surface-container space-y-space-xs">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="solar-panel-capacity"
                    className="font-label-caps text-label-caps text-on-surface-variant uppercase"
                  >
                    Potência total dos painéis (Wp)
                  </label>
                  <span className="font-label-caps text-label-caps text-tertiary bg-surface-container-lowest px-1.5 rounded whitespace-nowrap">
                    Geração estimada
                  </span>
                </div>
                <div className="relative flex items-center">
                  <input
                    id="solar-panel-capacity"
                    type="number"
                    step="50"
                    min="0"
                    placeholder="0 = não configurado"
                    value={solarPanelCapacityWatts}
                    onChange={(e) => setSolarPanelCapacityWatts(parseInt(e.target.value, 10) || 0)}
                    className="w-full h-10 pl-3 pr-3 rounded bg-surface-container-lowest text-on-surface font-telemetry-lg text-telemetry-lg focus:outline-none focus:bg-surface-container-high transition-colors"
                  />
                  <span className="absolute right-3 font-telemetry-md text-telemetry-md text-on-surface-variant pointer-events-none">
                    Wp
                  </span>
                </div>
                <p className="font-caption text-caption text-on-surface-variant">
                  Usado na previsão diária: Wp × HSP × 85%, limitado à entrada solar do dispositivo.
                </p>
              </div>

              {/* Param 3: Data de Instalação */}
              <div className="p-space-md rounded-[4px] bg-surface-container space-y-space-xs">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="installation-date"
                    className="font-label-caps text-label-caps text-on-surface-variant uppercase"
                  >
                    Data de Instalação
                  </label>
                  <span className="font-label-caps text-label-caps text-primary bg-surface-container-lowest px-1.5 rounded whitespace-nowrap">
                    ~{paybackProjection.elapsedMonths} meses ativo
                  </span>
                </div>
                <input
                  id="installation-date"
                  type="date"
                  value={installationDate}
                  onChange={(e) => setInstallationDate(e.target.value)}
                  className="w-full h-10 px-3 rounded bg-surface-container-lowest text-on-surface font-telemetry-lg text-telemetry-lg focus:outline-none focus:bg-surface-container-high transition-colors"
                />
                <p className="font-caption text-caption text-on-surface-variant">Início do ciclo contábil.</p>
              </div>

              {/* Param 4: Amortização real (GET /api/finance/payback) */}
              <div className="p-space-md rounded-[4px] bg-surface-container space-y-space-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-label-caps text-label-caps text-on-surface-variant uppercase">
                    Amortização Real do CAPEX
                  </div>
                  <span className="font-label-caps text-label-caps text-primary bg-primary-container/20 px-1.5 rounded whitespace-nowrap">
                    {paybackLoading
                      ? "Carregando…"
                      : paybackProjection.isConfigured
                        ? `${(paybackProjection.pct ?? 0).toLocaleString("pt-BR", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}%`
                        : "Sem dados"}
                  </span>
                </div>
                <div className="font-telemetry-lg text-telemetry-lg text-primary">
                  {paybackLoading
                    ? "Calculando…"
                    : paybackProjection.isConfigured
                      ? (paybackProjection.breakEvenLabel ?? "—")
                      : "—"}
                </div>
                <div className="space-y-1 pt-1">
                  {paybackLoading ? (
                    <p className="font-caption text-caption text-on-surface-variant" role="status">
                      Consultando a economia real acumulada…
                    </p>
                  ) : paybackError ? (
                    <p className="font-caption text-caption text-error" role="alert">
                      {paybackError} Use “Recalcular” para tentar de novo.
                    </p>
                  ) : !paybackProjection.isConfigured ? (
                    <p className="font-caption text-caption text-on-surface-variant">
                      Cadastre o CAPEX e a data de instalação para liberar a amortização real.
                    </p>
                  ) : (
                    <>
                      <div
                        role="progressbar"
                        aria-label="Progresso real de amortização do CAPEX"
                        aria-valuenow={Math.round(paybackProjection.pct ?? 0)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="w-full h-2 rounded bg-surface-container-lowest overflow-hidden flex"
                      >
                        <div
                          className="h-full bg-primary"
                          style={{ width: `${paybackProjection.pct ?? 0}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between font-caption text-caption text-on-surface-variant">
                        <span>
                          {(paybackProjection.pct ?? 0).toLocaleString("pt-BR", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                          % amortizado
                        </span>
                        <span className="text-on-surface font-medium">
                          {currencySymbol}{" "}
                          {(paybackProjection.amortized ?? 0).toLocaleString("pt-BR", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </span>
                      </div>
                      <p className="font-caption text-caption text-on-surface-variant">
                        Break-even estimado: {paybackProjection.breakEvenLabel ?? "—"}
                      </p>
                    </>
                  )}
                </div>
                <p className="font-caption text-caption text-outline">
                  Meta configurada: {paybackProjection.targetMonths} meses — referência, não é o valor
                  amortizado.
                </p>
              </div>
            </div>

            {/* Recalculation Footer Action */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-space-sm p-space-md bg-surface-container-lowest rounded-[4px]">
              <div className="flex items-center gap-2">
                <Calculator className="w-5 h-5 text-secondary shrink-0" aria-hidden="true" />
                <span className="font-body-sm text-body-sm text-on-surface-variant">
                  Amortização calculada sobre a economia real (tarifa × kWh compensados desde a
                  instalação), com correção de inflação tarifária configurada.
                </span>
              </div>
              <button
                type="button"
                onClick={handleRecalculate}
                className="px-4 py-2 rounded font-body-sm text-body-sm font-semibold bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors flex items-center gap-2 shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
                <span>Recalcular Projeção Financeira</span>
              </button>
            </div>
          </section>
        </div>

        {/* ============================================================ */}
        {/* EXTRAS WIP (fora da região do mock) — re-estilizados */}
        {/* ============================================================ */}
        <section className="bg-surface-container-low p-space-lg rounded-[8px] shadow-sm space-y-space-md">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm pb-space-sm">
            <div className="flex items-center gap-space-sm">
              <div className="w-8 h-8 rounded bg-surface-container flex items-center justify-center text-primary shrink-0">
                <TrendingUp className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-headline-md text-headline-md text-on-surface tracking-tight">
                  6. Tarifas Avançadas &amp; Projeção
                </h2>
                <p className="font-caption text-caption text-on-surface-variant">
                  Parâmetros complementares de tarifação horária e projeção de payback do WattFlow.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-space-md">
            <div className="space-y-1">
              <label
                htmlFor="peak-tariff"
                className="block font-label-caps text-label-caps text-on-surface-variant uppercase"
              >
                Tarifa no Horário de Ponta ({currencySymbol}/kWh)
              </label>
              <input
                id="peak-tariff"
                type="number"
                step="0.01"
                min="0.1"
                value={peakTariffPerKwh}
                onChange={(e) => setPeakTariffPerKwh(parseFloat(e.target.value) || 1.85)}
                className="w-full h-10 px-3 rounded bg-surface-container-lowest text-on-surface font-telemetry-md text-telemetry-md focus:outline-none focus:bg-surface-container-high transition-colors"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="currency-symbol"
                className="block font-label-caps text-label-caps text-on-surface-variant uppercase"
              >
                Símbolo da Moeda
              </label>
              <input
                id="currency-symbol"
                type="text"
                value={currencySymbol}
                onChange={(e) => setCurrencySymbol(e.target.value || "R$")}
                className="w-full h-10 px-3 rounded bg-surface-container-lowest text-on-surface font-telemetry-md text-telemetry-md focus:outline-none focus:bg-surface-container-high transition-colors"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="target-payback-years"
                className="block font-label-caps text-label-caps text-on-surface-variant uppercase"
              >
                Meta de Payback (Anos)
              </label>
              <input
                id="target-payback-years"
                type="number"
                step="0.5"
                min="0.5"
                value={targetPaybackYears}
                onChange={(e) => setTargetPaybackYears(parseFloat(e.target.value) || 3.0)}
                className="w-full h-10 px-3 rounded bg-surface-container-lowest text-on-surface font-telemetry-md text-telemetry-md focus:outline-none focus:bg-surface-container-high transition-colors"
              />
            </div>

            <div className="space-y-1 sm:col-span-2 lg:col-span-3">
              <label
                htmlFor="capex-notes"
                className="block font-label-caps text-label-caps text-on-surface-variant uppercase"
              >
                Notas dos Equipamentos Instalados
              </label>
              <input
                id="capex-notes"
                type="text"
                placeholder="Ex: EcoFlow DELTA 2 Max + Chave ATS Tomzn 63A + 2x Painéis 400W"
                value={capexNotes}
                onChange={(e) => setCapexNotes(e.target.value)}
                className="w-full h-10 px-3 rounded bg-surface-container-lowest text-on-surface font-body-md text-body-md focus:outline-none focus:bg-surface-container-high transition-colors"
              />
            </div>
          </div>
        </section>
      </form>
    </Layout>
  );
}
