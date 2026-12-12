import React, { useEffect, useState } from "react";
import { TransitionLink } from "../components/TransitionLink";
import { Layout } from "../components/Layout";
import { useVisibilityPolling } from "../hooks/useVisibilityPolling";
import { useLiveTelemetry } from "../hooks/useLiveTelemetry";
import { WeatherWidget, formatSolarTime } from "../components/WeatherWidget";
import { StormAlertBanner } from "../components/StormAlertBanner";
import { TariffStatusBadge } from "../components/TariffStatusBadge";
import { BatteryHealthWidget } from "../components/BatteryHealthWidget";
import { AtsHealthWidget } from "../components/AtsHealthWidget";
import { PaybackSummaryWidget } from "../components/PaybackSummaryWidget";
import { formatCurrency } from "../utils/currencyFormatter";
import {
  BatteryCharging,
  Power,
  RefreshCw,
  AlertCircle,
  ArrowUpRight,
  ArrowDownRight,
  Clock,
  CheckCircle2,
  Zap,
  Sun,
  Moon,
  ArrowLeftRight,
  Inbox,
  Activity,
  Sliders,
  CloudLightning,
  DollarSign,
  Timer,
  Loader2,
  CloudSun,
  Thermometer,
  CloudRain,
  Gauge,
  Flame,
  SunMedium,
  BellRing,
  AlertTriangle,
  Layers,
  Refrigerator,
  Wifi,
  Laptop,
  Tv,
  AirVent,
  Lightbulb,
  Check,
} from "lucide-react";
import type { ApplianceItem } from "./api/appliances";
import type {
  FinancialSavingsMetrics,
  AutonomyEstimateMetrics,
  SolarForecastMetrics,
  BmsAnalyticsMetrics,
  AtsHealthMetrics,
  SolarExpectationLevel,
  TariffPeriod,
} from "./api/statistics";

interface SyncLogItem {
  id: string;
  batteryPercentage: number;
  solarInputWatts: number;
  actionTriggered: string;
  executionDetails: string | null;
  executedAt: string;
}

interface DashboardData {
  isConfigured: boolean;
  isAutomationActive: boolean;
  isStormModeActive?: boolean;
  turnOnThreshold: number;
  turnOffThreshold: number;
  deviceMaxChargeSoc?: number | null;
  deviceMinDsgSoc?: number | null;
  lastBatteryPercentage: number | null;
  lastSolarWatts: number | null;
  lastOutputWatts?: number | null;
  inverterMaxWatts?: number;
  isSmartChargingActive?: boolean;
  minAcChargingWatts?: number;
  maxAcChargingWatts?: number;
  currentAcChargingWatts?: number;
  chargeOnlyOffPeak?: boolean;
  cloudyPrechargeActive?: boolean;
  lastSmartChargeAdjustAt?: string | null;
  lastAction: string | null;
  lastSyncTime: string | null;
  logs: SyncLogItem[];
}

export default function DashboardPage() {
  const { telemetry: liveTelemetry, isLive } = useLiveTelemetry();
  const [data, setData] = useState<DashboardData | null>(null);
  const [isStatsLoading, setIsStatsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Estados da Suíte de Inteligência Operacional (Modo Tempestade, Autonomia, Economia, Previsão Solar & BMS)
  const [isStormModeActive, setIsStormModeActive] = useState<boolean>(false);
  const [isTogglingStormMode, setIsTogglingStormMode] = useState<boolean>(false);
  const [autonomyData, setAutonomyData] = useState<AutonomyEstimateMetrics | null>(null);
  const [savingsData, setSavingsData] = useState<FinancialSavingsMetrics | null>(null);
  const [solarForecast, setSolarForecast] = useState<SolarForecastMetrics | null>(null);
  const [bmsAnalytics, setBmsAnalytics] = useState<BmsAnalyticsMetrics | null>(null);
  const [atsHealth, setAtsHealth] = useState<AtsHealthMetrics | null>(null);
  const [appliances, setAppliances] = useState<ApplianceItem[]>([]);
  const [batteryCapacityWh, setBatteryCapacityWh] = useState<number>(2048);
  const [isTogglingAppliance, setIsTogglingAppliance] = useState<string | null>(null);

  // Estados do Modo No-Break Preventivo Preditivo (Auto-Storm)
  const [autoStormInfo, setAutoStormInfo] = useState<{
    isStormAlertActive: boolean;
    lastStormAlertDescription: string | null;
    lastStormAlertTriggeredAt: string | null;
    autoStormReserveThreshold: number;
    autoStormPrechargeAc: boolean;
  }>({
    isStormAlertActive: false,
    lastStormAlertDescription: null,
    lastStormAlertTriggeredAt: null,
    autoStormReserveThreshold: 85,
    autoStormPrechargeAc: true,
  });

  const fetchAppliances = async () => {
    try {
      const res = await fetch("/api/appliances");
      const json = await res.json();
      if (json.success && json.data) {
        setAppliances(json.data.appliances || []);
        if (json.data.batteryCapacityWh) {
          setBatteryCapacityWh(json.data.batteryCapacityWh);
        }
      }
    } catch (e) {
      console.error("Erro ao carregar aparelhos:", e);
    }
  };

  const handleToggleAppliance = async (applianceId: string, currentActive: boolean) => {
    const nextVal = !currentActive;
    setAppliances((prev) =>
      prev.map((a) => (a.id === applianceId ? { ...a, isActiveInSimulation: nextVal } : a))
    );
    setIsTogglingAppliance(applianceId);
    try {
      const res = await fetch("/api/appliances", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applianceId,
          isActiveInSimulation: nextVal,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setAppliances((prev) =>
          prev.map((a) => (a.id === applianceId ? { ...a, isActiveInSimulation: currentActive } : a))
        );
      }
    } catch {
      setAppliances((prev) =>
        prev.map((a) => (a.id === applianceId ? { ...a, isActiveInSimulation: currentActive } : a))
      );
    } finally {
      setIsTogglingAppliance(null);
    }
  };

  // 1. Telemetria e status essencial: carregamento imediato (SSE-First)
  const fetchDashboardStatus = async () => {
    try {
      const statusRes = await fetch("/api/dashboard-status");
      const statusJson = await statusRes.json();
      if (statusJson.success && statusJson.data) {
        setData(statusJson.data);
        if (typeof statusJson.data.isStormModeActive === "boolean") {
          setIsStormModeActive(statusJson.data.isStormModeActive);
        }
      }
    } catch (err) {
      console.error("Erro ao carregar status operacional:", err);
    }
  };

  // 2. Configurações de Auto-Storm e alertas em background
  const fetchSettings = async () => {
    try {
      const settingsRes = await fetch("/api/settings");
      const settingsJson = await settingsRes.json();
      if (settingsJson.success && settingsJson.data) {
        setAutoStormInfo({
          isStormAlertActive: settingsJson.data.isStormAlertActive ?? false,
          lastStormAlertDescription: settingsJson.data.lastStormAlertDescription ?? null,
          lastStormAlertTriggeredAt: settingsJson.data.lastStormAlertTriggeredAt ?? null,
          autoStormReserveThreshold: settingsJson.data.autoStormReserveThreshold ?? 85,
          autoStormPrechargeAc: settingsJson.data.autoStormPrechargeAc ?? true,
        });
      }
    } catch (err) {
      console.error("Erro ao carregar configurações de alertas:", err);
    }
  };

  // 3. Estatísticas analíticas pesadas: carregamento assíncrono em background
  const fetchStatistics = async () => {
    try {
      const statsRes = await fetch("/api/statistics");
      const statsJson = await statsRes.json();
      if (statsJson.success && statsJson.data) {
        if (statsJson.data.autonomyEstimate) {
          setAutonomyData(statsJson.data.autonomyEstimate);
        }
        if (statsJson.data.financialSavings) {
          setSavingsData(statsJson.data.financialSavings);
        }
        if (statsJson.data.solarForecast) {
          setSolarForecast(statsJson.data.solarForecast);
        }
        if (statsJson.data.bmsAnalytics) {
          setBmsAnalytics(statsJson.data.bmsAnalytics);
        }
        if (statsJson.data.atsHealth) {
          setAtsHealth(statsJson.data.atsHealth);
        }
      }
    } catch (err) {
      console.error("Erro ao carregar estatísticas analíticas:", err);
    } finally {
      setIsStatsLoading(false);
    }
  };

  useEffect(() => {
    // Renderização imediata (SSE-First): dispara chamadas assíncronas desacopladas
    fetchDashboardStatus();
    fetchSettings();
    fetchStatistics();
    fetchAppliances();
  }, []);

  // Polling para status operacional:
  // Se SSE (isLive) estiver ativo, o stream já entrega telemetria contínua, desacelerando o polling para 30s.
  // Se o SSE estiver inativo, faz polling a cada 8s como fallback.
  useVisibilityPolling({
    pollingIntervalMs: isLive ? 30000 : 8000,
    onPoll: fetchDashboardStatus,
  });

  // Polling espaçado de 2 minutos para as estatísticas analíticas pesadas (Open-Meteo, BMS e Payback)
  useVisibilityPolling({
    pollingIntervalMs: 120000,
    onPoll: fetchStatistics,
  });

  const handleToggleStormMode = async () => {
    setIsTogglingStormMode(true);
    try {
      const nextMode = !isStormModeActive;
      const response = await fetch("/api/storm-mode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isStormModeActive: nextMode }),
      });
      const json = await response.json();
      if (json.success) {
        setIsStormModeActive(nextMode);
        setSyncFeedback({
          type: "success",
          message: nextMode
            ? "Modo Tempestade ATIVADO: Inversor desarmado para a rede da concessionária para preservar 100% da bateria."
            : "Modo Tempestade DESATIVADO: Orquestração solar/bateria normalizada.",
        });
        await fetchDashboardStatus();
      } else {
        setSyncFeedback({
          type: "error",
          message: json.message || "Falha ao alterar Modo Tempestade.",
        });
      }
    } catch {
      setSyncFeedback({
        type: "error",
        message: "Erro de comunicação ao acionar Modo Tempestade.",
      });
    } finally {
      setIsTogglingStormMode(false);
    }
  };

  const triggerManualSync = async () => {
    setIsSyncing(true);
    setSyncFeedback(null);
    try {
      const response = await fetch("/api/sync", { method: "POST" });
      const result = await response.json();
      if (result.success) {
        const detail = result.data?.detailMessage || result.message || "Sincronização realizada com sucesso!";
        setSyncFeedback({ type: "success", message: detail });
        await fetchDashboardStatus();
        return;
      }
      const failureMessage = result.message || "Falha na sincronização.";
      setSyncFeedback({ type: "error", message: failureMessage });
    } catch {
      setSyncFeedback({ type: "error", message: "Erro de rede ao conectar com a rota de sincronização." });
    } finally {
      setIsSyncing(false);
    }
  };

  const battery = liveTelemetry?.batteryPercentage ?? data?.lastBatteryPercentage ?? null;
  const solarWatts = liveTelemetry?.solarInputWatts ?? data?.lastSolarWatts ?? null;
  const outputWatts = liveTelemetry?.outputWatts ?? data?.lastOutputWatts ?? null;
  const netWatts = solarWatts !== null && outputWatts !== null ? solarWatts - outputWatts : null;
  const hasBatteryReading =
    liveTelemetry?.batteryPercentage !== undefined ||
    (data?.lastBatteryPercentage !== null && data?.lastBatteryPercentage !== undefined);

  const isSolarBatteryMode =
    liveTelemetry?.isAcOutputEnabled !== undefined
      ? liveTelemetry.isAcOutputEnabled
      : data?.lastAction === "ENABLE_ECOFLOW_AC" ||
        data?.lastAction === "BATTERY_HIGH_DISCHARGE" ||
        data?.lastAction === "TURN_OFF";

  const isGridMode =
    liveTelemetry?.isAcOutputEnabled !== undefined
      ? !liveTelemetry.isAcOutputEnabled
      : data?.lastAction === "DISABLE_ECOFLOW_AC" ||
        data?.lastAction === "BATTERY_LOW_RECHARGE" ||
        data?.lastAction === "TURN_ON";

  const renderActionBadge = (action: string, isCompact = false) => {
    if (action === "ENABLE_ECOFLOW_AC" || action === "BATTERY_HIGH_DISCHARGE" || action === "TURN_OFF") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 transition-all">
          <ArrowUpRight className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
          <span className="truncate">{isCompact ? "Solar / Bateria" : "ATS no EcoFlow (Solar/Bateria)"}</span>
        </span>
      );
    }
    if (action === "DISABLE_ECOFLOW_AC" || action === "BATTERY_LOW_RECHARGE" || action === "TURN_ON") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/30 transition-all">
          <ArrowDownRight className="w-3 h-3 text-rose-400 shrink-0" aria-hidden="true" />
          <span className="truncate">{isCompact ? "Rede Elétrica" : "ATS na Concessionária (Rede)"}</span>
        </span>
      );
    }
    if (action === "MONITORAMENTO") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 transition-all">
          <Activity className="w-3 h-3 text-cyan-400 shrink-0" aria-hidden="true" />
          <span className="truncate">{isCompact ? "Telemetria" : "Monitoramento (Telemetria)"}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30 transition-all">
        <Clock className="w-3 h-3 text-amber-400 shrink-0" aria-hidden="true" />
        <span className="truncate">{isCompact ? "Histerese" : "Histerese (Estado Mantido)"}</span>
      </span>
    );
  };

  const getSolarExpectationBadge = (level: SolarExpectationLevel | null | undefined) => {
    switch (level) {
      case "SOLAR_EXCELLENT":
        return {
          label: "Sol Pleno",
          classes: "bg-amber-500/20 text-amber-300 border-amber-500/40",
          icon: Sun,
        };
      case "SOLAR_GOOD":
        return {
          label: "Sol Parcial / Bom",
          classes: "bg-sky-500/20 text-sky-300 border-sky-500/40",
          icon: CloudSun,
        };
      case "SOLAR_MODERATE":
        return {
          label: "Sol Moderado",
          classes: "bg-indigo-500/20 text-indigo-300 border-indigo-500/40",
          icon: CloudSun,
        };
      case "SOLAR_POOR":
      default:
        return {
          label: "Nublado / Chuva",
          classes: "bg-slate-800 text-slate-300 border-slate-700",
          icon: CloudRain,
        };
    }
  };

  return (
    <Layout>
      {/* -mt-* neutraliza o py do shell: no mock 02-07 o conteúdo encosta no header (main pt-16, sem py) e o ritmo vertical vem das seções. */}
      <div className="flex flex-col w-full -mt-4 sm:-mt-6 md:pb-space-sm">
        {/* Banner de Alerta Crítico: Modo No-Break Preventivo Preditivo (Auto-Storm) */}
        <StormAlertBanner
          className="mb-4"
          isStormAlertActive={autoStormInfo.isStormAlertActive}
          alertDescription={autoStormInfo.lastStormAlertDescription}
          triggeredAt={autoStormInfo.lastStormAlertTriggeredAt}
          reserveThreshold={autoStormInfo.autoStormReserveThreshold}
          isPrechargeActive={autoStormInfo.autoStormPrechargeAc}
        />

        {/* Banner de Alerta Crítico: Modo Tempestade Ativo */}
        {isStormModeActive && (
          <section
            role="alert"
            aria-label="Alerta de Modo Tempestade Ativo"
            className="animate-card stagger-1 mb-4 p-4 sm:p-5 rounded-[8px] bg-[#F59E0B]/10 border border-[#F59E0B]/60 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all"
          >
            <div className="flex items-start gap-3.5">
              <div className="p-2.5 rounded-[4px] bg-[#F59E0B]/20 text-[#F59E0B] shrink-0 mt-0.5 border border-[#F59E0B]/40">
                <CloudLightning className="w-5 h-5 animate-pulse" aria-hidden="true" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-amber-200">
                    ⚠️ Modo Tempestade Ativo — Proteção contra Blackout
                  </h2>
                  <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-[4px] bg-[#F59E0B]/20 text-[#F59E0B] border border-[#F59E0B]/40 font-mono">
                    ATS Retida na Rede
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-amber-200/80 mt-1 leading-relaxed">
                  O inversor EcoFlow foi desarmado para a rede da concessionária para preservar 100% da carga da bateria para caso de interrupção no fornecimento.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleToggleStormMode}
              disabled={isTogglingStormMode}
              aria-label="Desativar Modo Tempestade"
              className="px-4 py-2.5 rounded-[4px] bg-[#F59E0B] hover:bg-amber-400 text-[#0B0F12] font-bold text-xs sm:text-sm transition-all duration-150 flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-50 active:scale-95"
            >
              {isTogglingStormMode ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#0B0F12]" aria-hidden="true" />
              ) : (
                <Power className="w-4 h-4" aria-hidden="true" />
              )}
              {isTogglingStormMode ? "Alterando..." : "Desativar Modo Tempestade"}
            </button>
          </section>
        )}

        {/* TOP OPERATIONAL BAR & COMMAND STRIP */}
        <section
          aria-label="Status Geral do Sistema"
          className="relative z-50 animate-card stagger-1 w-full flex flex-col xl:flex-row xl:items-center justify-between gap-space-md py-space-lg mb-space-md border-b border-outline-variant/30"
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="w-7 h-7 rounded-[2px] bg-primary/10 flex items-center justify-center text-primary border border-primary/20 shrink-0">
                <Zap className="w-4 h-4" aria-hidden="true" />
              </div>
              <h1 className="font-headline-lg text-headline-lg font-bold tracking-tight text-on-surface">
                Painel de Energia EcoFlow &amp; ATS
              </h1>
              <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-[2px] bg-surface-container-high border border-outline-variant/40">
                <span className={`w-1.5 h-1.5 rounded-full ${isLive ? "bg-primary animate-pulse" : "bg-secondary"}`} />
                <span className="font-label-caps text-label-caps text-on-surface-variant">
                  {isLive ? "CICLO TELEMETRIA: SSE" : "CICLO TELEMETRIA: 8s"}
                </span>
              </div>
            </div>
            <p className="font-body-sm text-body-sm text-outline">
              Monitoramento e controle bidirecional em tempo real &bull; Micro-rede de alta fidelidade
            </p>
          </div>

          {/* Telemetry Badges & Action Triggers */}
          <div className="flex flex-wrap items-center gap-space-sm sm:gap-space-md">
            <TariffStatusBadge />

            {/* Fonte Atual Node */}
            <div
              className={`flex items-center gap-2 px-3 py-1.5 rounded-[2px] border ${
                isSolarBatteryMode
                  ? "bg-primary/10 border-primary/30 text-primary"
                  : isGridMode
                  ? "bg-tertiary-container/10 border-tertiary/30 text-tertiary"
                  : "bg-surface-container-low border-outline-variant/30 text-on-surface-variant"
              }`}
            >
              <span className="relative flex h-2 w-2">
                <span
                  className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                    isSolarBatteryMode ? "bg-primary" : isGridMode ? "bg-tertiary" : "bg-outline"
                  }`}
                />
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    isSolarBatteryMode ? "bg-primary" : isGridMode ? "bg-tertiary" : "bg-outline"
                  }`}
                />
              </span>
              <span className="font-label-caps text-label-caps font-bold tracking-wide">
                {isSolarBatteryMode
                  ? "FONTE: SOLAR / BATERIA"
                  : isGridMode
                  ? "FONTE: REDE (ATS BYPASS)"
                  : "FONTE: STANDBY"}
              </span>
            </div>

            {/* Control Triggers */}
            <div className="flex items-center gap-2 ml-auto xl:ml-0">
              <button
                type="button"
                onClick={handleToggleStormMode}
                disabled={isTogglingStormMode}
                aria-label={isStormModeActive ? "Desativar Modo Tempestade" : "Ativar Modo Tempestade"}
                className={`group flex items-center gap-2 px-3.5 py-1.5 rounded-[2px] transition-all border cursor-pointer disabled:cursor-not-allowed active:scale-[0.98] ${
                  isStormModeActive
                    ? "bg-secondary text-on-secondary border-secondary"
                    : "bg-secondary/10 hover:bg-secondary/20 border-secondary/40 text-secondary"
                }`}
              >
                {isTogglingStormMode ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CloudLightning className="w-4 h-4 group-hover:rotate-12 transition-transform" aria-hidden="true" />
                )}
                <span className="font-label-caps text-label-caps font-semibold uppercase tracking-wider">
                  {isStormModeActive ? "Tempestade Ativa" : "Modo Tempestade"}
                </span>
              </button>

              <button
                onClick={triggerManualSync}
                disabled={isSyncing || !data?.isConfigured}
                aria-label="Sincronizar telemetria e estado agora"
                className="flex items-center gap-2 px-4 py-1.5 rounded-[2px] bg-primary text-on-primary font-body-sm text-body-sm font-semibold hover:bg-primary-fixed transition-all shadow-sm shadow-primary/25 active:scale-[0.98] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isSyncing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>{isSyncing ? "Sincronizando..." : "Sincronizar"}</span>
              </button>
            </div>
          </div>
        </section>

        {/* Feedback de Sincronização */}
        {syncFeedback && (
          <div
            role="alert"
            aria-live="polite"
            className={`animate-alert mb-4 p-4 rounded-[8px] border flex items-center gap-3 text-sm transition-all duration-200 ${
              syncFeedback.type === "success"
                ? "bg-[#10B981]/10 border-[#10B981]/40 text-emerald-300"
                : "bg-rose-500/10 border-rose-500/40 text-rose-300"
            }`}
          >
            {syncFeedback.type === "success" ? (
              <CheckCircle2 className="w-5 h-5 shrink-0 text-[#10B981]" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-5 h-5 shrink-0 text-rose-400" aria-hidden="true" />
            )}
            <span className="font-medium">{syncFeedback.message}</span>
          </div>
        )}

        {/* Alerta de Configuração Pendente */}
        {data && !data.isConfigured && (
          <div
            role="status"
            className="animate-alert mb-4 p-4 rounded-[8px] bg-[#F59E0B]/10 border border-[#F59E0B]/40 text-amber-300 flex items-start gap-3"
          >
            <AlertCircle className="w-5 h-5 mt-0.5 shrink-0 text-[#F59E0B]" aria-hidden="true" />
            <div className="text-sm">
              <span className="font-bold block">Configuração da EcoFlow Pendente</span>
              Preencha sua Access Key, Secret Key e Número de Série da estação nas{" "}
              <TransitionLink href="/settings" className="app-touch-target underline font-semibold hover:text-amber-200 transition-colors">
                Configurações (BYOK)
              </TransitionLink>{" "}
              para que a orquestração com a chave ATS funcione.
            </div>
          </div>
        )}

        {/* BENTO GRID 4x2 INDUSTRIAL COCKPIT (8 TELEMETRY BLOCKS) */}
        <section aria-label="Indicadores Operacionais" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-space-md mb-space-lg">
          {/* CARD 1: SOC BATERIA */}
          <div className="animate-card stagger-2 flex flex-col justify-between p-space-lg rounded-[8px] bg-surface-container-low border border-outline-variant/30 hover:border-primary/40 transition-colors">
            <div className="flex items-start justify-between gap-2 mb-space-md">
              <div className="flex items-center gap-2">
                <BatteryCharging className="w-[18px] h-[18px] text-primary" aria-hidden="true" />
                <span className="font-label-caps text-label-caps uppercase text-outline">
                  SOC Bateria
                </span>
              </div>
              <span className="font-label-caps text-[10px] px-2 py-0.5 rounded-[2px] bg-surface-container text-on-surface-variant border border-outline-variant/30">
                EcoFlow Delta Pro
              </span>
            </div>

            <div className="flex items-baseline justify-between mb-space-sm">
              <span className="font-telemetry-xl text-[44px] leading-tight font-bold text-on-surface tracking-tight">
                {hasBatteryReading ? battery : "—"}
                <span className="text-primary text-[28px] font-normal ml-0.5">%</span>
              </span>
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-[2px] bg-primary/10 border border-primary/20">
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                <span className="font-telemetry-md text-primary font-semibold">
                  {netWatts !== null ? (netWatts >= 0 ? `+${netWatts} W` : `${netWatts} W`) : "—"}
                </span>
              </div>
            </div>

            {/* Segmented Hardware Bar */}
            <div className="w-full mb-space-md">
              <div className="w-full h-2 rounded-[2px] bg-surface-container-lowest overflow-hidden flex gap-0.5 p-0.5">
                <div
                  className="h-full bg-primary rounded-sm transition-all duration-500 shadow-[0_0_8px_rgba(78,222,163,0.5)]"
                  style={{ width: `${Math.min(100, Math.max(0, battery ?? 0))}%` }}
                />
                <div className="h-full bg-surface-container-highest rounded-sm flex-1" />
              </div>
            </div>

            <div className="pt-space-sm border-t border-outline-variant/20 flex flex-col gap-1">
              <div className="flex justify-between font-body-sm text-body-sm text-on-surface-variant">
                <span>Capacidade:</span>
                <span className="font-telemetry-md text-on-surface">
                  {battery !== null
                    ? `${Math.round((batteryCapacityWh * battery) / 100).toLocaleString("pt-BR")} Wh / ${batteryCapacityWh.toLocaleString("pt-BR")} Wh`
                    : `— / ${batteryCapacityWh.toLocaleString("pt-BR")} Wh`}
                </span>
              </div>
              <div className="flex justify-between font-caption text-caption text-outline">
                <span>
                  Temp do Módulo: {bmsAnalytics?.temperatureCelsius !== null && bmsAnalytics?.temperatureCelsius !== undefined ? `${bmsAnalytics.temperatureCelsius.toFixed(1)}°C` : "—"}
                </span>
                <span>
                  Ciclos LFP: {bmsAnalytics?.bmsCycles ?? "—"}
                </span>
              </div>
            </div>
          </div>

          {/* CARD 2: SOLAR PV */}
          <div className="animate-card stagger-2 flex flex-col justify-between p-space-lg rounded-[8px] bg-surface-container-low border border-outline-variant/30 hover:border-secondary/40 transition-colors">
            <div className="flex items-start justify-between gap-2 mb-space-md">
              <div className="flex items-center gap-2">
                <Sun className="w-[18px] h-[18px] text-secondary" aria-hidden="true" />
                <span className="font-label-caps text-label-caps uppercase text-outline">
                  Geração Solar PV
                </span>
              </div>
              <div
                className={`flex items-center gap-1.5 px-2 py-0.5 rounded-[2px] border ${
                  solarWatts !== null && solarWatts > 0
                    ? "bg-secondary/10 border-secondary/30 text-secondary"
                    : "bg-surface-container border-outline-variant/30 text-on-surface-variant"
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${solarWatts !== null && solarWatts > 0 ? "bg-secondary animate-ping" : "bg-outline"}`} />
                <span className="font-label-caps text-[10px] font-bold uppercase">
                  {solarWatts !== null && solarWatts > 0 ? "Geração Ativa" : "Standby"}
                </span>
              </div>
            </div>

            <div className="flex items-baseline justify-between mb-space-sm">
              <span className="font-telemetry-xl text-[44px] leading-tight font-bold text-secondary tracking-tight">
                {solarWatts !== null ? solarWatts : "—"}
                <span className="text-on-surface-variant text-[24px] font-normal ml-1">W</span>
              </span>
              <svg className="w-20 h-8 text-secondary overflow-visible" fill="none" viewBox="0 0 100 40" aria-hidden="true">
                <path d="M0 35 Q 20 30, 35 22 T 65 14 T 100 8" stroke="currentColor" strokeLinecap="round" strokeWidth="2.2" />
                <path d="M0 35 Q 20 30, 35 22 T 65 14 T 100 8 L 100 40 L 0 40 Z" fill="currentColor" fillOpacity="0.12" />
              </svg>
            </div>

            <div className="pt-space-md border-t border-outline-variant/20 flex flex-col gap-1 mt-auto">
              <div className="flex justify-between font-body-sm text-body-sm text-on-surface-variant">
                <span>Consumo AC Atual:</span>
                <span className="font-telemetry-md text-on-surface">{outputWatts !== null ? `${outputWatts} W` : "—"}</span>
              </div>
              <div className="flex justify-between font-caption text-caption text-outline">
                <span>Irradiância Prevista:</span>
                <span className="font-telemetry-md text-secondary">
                  {solarForecast?.radiationMj !== null && solarForecast?.radiationMj !== undefined
                    ? `${solarForecast.radiationMj.toFixed(1)} MJ/m²`
                    : "— MJ/m²"}
                </span>
              </div>
            </div>
          </div>

          {/* CARD 3: ESTIMATIVA DE AUTONOMIA */}
          <div className="animate-card stagger-2 flex flex-col justify-between p-space-lg rounded-[8px] bg-surface-container-low border border-outline-variant/30 hover:border-primary/40 transition-colors">
            <div className="flex items-start justify-between gap-2 mb-space-md">
              <div className="flex items-center gap-2">
                <Timer className="w-[18px] h-[18px] text-primary" aria-hidden="true" />
                <span className="font-label-caps text-label-caps uppercase text-outline">
                  Estimativa Autonomia
                </span>
              </div>
              <span
                className={`font-label-caps text-[10px] px-2 py-0.5 rounded-[2px] font-semibold border ${
                  autonomyData?.isRecharging
                    ? "bg-surface-container text-primary border-primary/20"
                    : "bg-surface-container text-tertiary border-tertiary/30"
                }`}
              >
                {autonomyData?.mode === "FULL"
                  ? "Bateria Cheia"
                  : autonomyData?.isRecharging
                    ? "Recarregando"
                    : autonomyData && !autonomyData.isIdle
                      ? "Autonomia Preditiva"
                      : "Estável"}
              </span>
            </div>

            <div className="flex flex-col mb-space-sm">
              {isStatsLoading && !autonomyData ? (
                <div className="space-y-1.5 my-1" aria-busy="true">
                  <div className="h-8 w-28 bg-surface-container rounded-[2px] animate-pulse" />
                  <div className="h-3 w-36 bg-surface-container/70 rounded-[2px] animate-pulse" />
                </div>
              ) : autonomyData?.mode === "FULL" ? (
                <>
                  <span className="font-telemetry-xl text-[36px] leading-tight font-bold text-primary tracking-tight">
                    Bateria Cheia
                  </span>
                  <span className="font-caption text-caption text-on-surface-variant mt-1">
                    SOC 100% — excedente solar em manutenção
                  </span>
                </>
              ) : autonomyData?.isRecharging ? (
                <>
                  <span className="font-telemetry-xl text-[36px] leading-tight font-bold text-primary tracking-tight">
                    ~{autonomyData.formattedChargeTime ?? autonomyData.formattedRuntime}
                  </span>
                  <span className="font-caption text-caption text-on-surface-variant mt-1">
                    Tempo para recarregar até 100%
                    {autonomyData.netChargeWatts > 0 ? ` (líq. +${autonomyData.netChargeWatts}W)` : ""}
                  </span>
                </>
              ) : autonomyData && !autonomyData.isIdle && autonomyData.formattedRuntime ? (
                <>
                  <span className="font-telemetry-xl text-[36px] leading-tight font-bold text-tertiary tracking-tight">
                    ~{autonomyData.formattedRuntime}
                  </span>
                  <span className="font-caption text-caption text-on-surface-variant mt-1">
                    Autonomia estimada na carga atual
                  </span>
                </>
              ) : (
                <>
                  <span className="font-telemetry-xl text-[36px] leading-tight font-bold text-outline tracking-tight">
                    —
                  </span>
                  <span className="font-caption text-caption text-outline mt-1">Aguardando telemetria</span>
                </>
              )}
            </div>

            <div className="pt-space-md border-t border-outline-variant/20 flex flex-col gap-1 mt-auto">
              <div className="flex justify-between font-body-sm text-body-sm text-on-surface-variant">
                <span>Status Operacional:</span>
                <span className="font-telemetry-md text-primary font-bold">
                  {autonomyData?.mode === "FULL"
                    ? "Cheio / Manutenção"
                    : autonomyData?.isRecharging
                      ? "Recarregando"
                      : autonomyData && !autonomyData.isIdle && autonomyData.formattedRuntime
                        ? "Descarga"
                        : "Estável"}
                </span>
              </div>
              <div className="flex justify-between font-caption text-caption text-outline">
                <span>Carga Crítica Consumindo:</span>
                <span className="font-telemetry-md text-on-surface">{outputWatts !== null ? `${outputWatts} W` : "—"}</span>
              </div>
            </div>
          </div>

          {/* CARD 4: ECONOMIA FINANCEIRA */}
          <div className="animate-card stagger-2 flex flex-col justify-between p-space-lg rounded-[8px] bg-surface-container-low border border-outline-variant/30 hover:border-primary/40 transition-colors">
            <div className="flex items-start justify-between gap-2 mb-space-md">
              <div className="flex items-center gap-2">
                <DollarSign className="w-[18px] h-[18px] text-primary" aria-hidden="true" />
                <span className="font-label-caps text-label-caps uppercase text-outline">
                  Economia Financeira
                </span>
              </div>
              <span className="font-label-caps text-[10px] px-2 py-0.5 rounded-[2px] bg-surface-container text-on-surface-variant border border-outline-variant/30">
                Autoconsumo
              </span>
            </div>

            <div className="flex items-baseline justify-between mb-space-sm">
              {isStatsLoading && !savingsData ? (
                <div className="space-y-1.5 my-1" aria-busy="true">
                  <div className="h-9 w-28 bg-surface-container rounded-[2px] animate-pulse" />
                </div>
              ) : (
                <span className="font-telemetry-xl text-[44px] leading-tight font-bold text-on-surface tracking-tight">
                  {savingsData ? formatCurrency(savingsData.todaySavings, savingsData.currencySymbol) : "—"}
                </span>
              )}
              <span className="font-caption text-caption text-primary flex items-center gap-0.5 bg-primary/10 px-1.5 py-0.5 rounded-[2px] border border-primary/20">
                <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                Hoje
              </span>
            </div>

            <div className="pt-space-md border-t border-outline-variant/20 flex flex-col gap-1 mt-auto">
              <div className="flex justify-between font-body-sm text-body-sm text-on-surface-variant">
                <span>Hoje (Autoconsumo):</span>
                <span className="font-telemetry-md text-primary font-semibold">
                  {savingsData ? `${savingsData.todayKwh.toFixed(2)} kWh` : "— kWh"}
                </span>
              </div>
              <div className="flex justify-between font-caption text-caption text-outline">
                <span>Acumulado Mês:</span>
                <span className="font-telemetry-md text-on-surface">
                  {savingsData ? formatCurrency(savingsData.monthSavings, savingsData.currencySymbol) : "—"}
                </span>
              </div>
            </div>
          </div>

          {/* CARD 5: FONTE ATS (CHAVE DE TRANSFERÊNCIA) */}
          <div className="animate-card stagger-3 flex flex-col justify-between p-space-lg rounded-[8px] bg-surface-container-low border border-outline-variant/30 hover:border-tertiary/40 transition-colors">
            <div className="flex items-start justify-between gap-2 mb-space-md">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="w-[18px] h-[18px] text-tertiary" aria-hidden="true" />
                <span className="font-label-caps text-label-caps uppercase text-outline">
                  Fonte ATS
                </span>
              </div>
              <div
                className={`flex items-center gap-1.5 px-2 py-0.5 rounded-[2px] bg-surface-container border ${
                  isSolarBatteryMode
                    ? "text-primary border-primary/30"
                    : isGridMode
                    ? "text-tertiary border-tertiary/30"
                    : "text-on-surface-variant border-outline-variant/30"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isSolarBatteryMode ? "bg-primary" : isGridMode ? "bg-tertiary" : "bg-outline"
                  }`}
                />
                <span className="font-label-caps text-[10px] font-bold uppercase">
                  {isSolarBatteryMode ? "INVERSOR" : isGridMode ? "FECHADO" : "STANDBY"}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between mb-space-sm">
              <div className="flex items-baseline gap-2">
                <span
                  className={`font-telemetry-xl text-[38px] leading-tight font-bold tracking-tight ${
                    isSolarBatteryMode ? "text-primary" : isGridMode ? "text-tertiary" : "text-on-surface-variant"
                  }`}
                >
                  {isSolarBatteryMode ? "SOLAR" : isGridMode ? "REDE" : "—"}
                </span>
                <span className="font-caption text-caption text-outline uppercase tracking-wider">
                  {isSolarBatteryMode ? "(Ilha)" : isGridMode ? "(Bypass)" : ""}
                </span>
              </div>
              {atsHealth && (
                <div className="flex flex-col items-end gap-1">
                  <span
                    className="font-label-caps text-[10px] px-1.5 py-0.5 rounded-[2px] bg-surface-container text-on-surface-variant border border-outline-variant/30"
                    title={`Saúde mecânica ATS: ${atsHealth.healthPercentage.toFixed(1)}%`}
                  >
                    {atsHealth.healthPercentage.toFixed(0)}% SOH
                  </span>
                  <span className="font-caption text-[10px] text-outline">
                    ~{atsHealth.estimatedYearsRemaining}a vida útil relés
                  </span>
                </div>
              )}
            </div>

            <div className="pt-space-md border-t border-outline-variant/20 flex flex-col gap-1 mt-auto">
              <div className="flex justify-between font-body-sm text-body-sm text-on-surface-variant">
                <span>Modo de Operação:</span>
                <span className="font-telemetry-md text-on-surface font-semibold">
                  {isSolarBatteryMode ? "Inversor ATS" : isGridMode ? "Rede ATS" : "Standby"}
                </span>
              </div>
              <div className="flex justify-between font-caption text-caption text-outline">
                <span>Ciclos Relés:</span>
                <span className="font-telemetry-md text-tertiary">
                  {atsHealth ? `${atsHealth.currentCycles} / ${atsHealth.lifespanCycles}` : "—"}
                </span>
              </div>
            </div>
          </div>

          {/* CARD 6: STATUS DA AUTOMAÇÃO */}
          <div className="animate-card stagger-3 flex flex-col justify-between p-space-lg rounded-[8px] bg-surface-container-low border border-outline-variant/30 hover:border-primary/40 transition-colors">
            <div className="flex items-start justify-between gap-2 mb-space-md">
              <div className="flex items-center gap-2">
                <Sliders className="w-[18px] h-[18px] text-primary" aria-hidden="true" />
                <span className="font-label-caps text-label-caps uppercase text-outline">
                  Status da Automação
                </span>
              </div>
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-[2px] bg-primary/10 border border-primary/20">
                <span className={`w-1.5 h-1.5 rounded-full ${data?.isAutomationActive ? "bg-primary animate-ping" : "bg-secondary"}`} />
                <span className="font-label-caps text-[10px] text-primary font-bold">LOOP 24/7</span>
              </div>
            </div>

            <div className="flex items-baseline justify-between mb-space-sm">
              <span
                className={`font-telemetry-xl text-[38px] leading-tight font-bold tracking-tight ${
                  data?.isAutomationActive ? "text-primary" : "text-secondary"
                }`}
              >
                {data?.isAutomationActive ? "ATIVA" : "PAUSA"}
              </span>
              <span className="font-telemetry-md text-on-surface-variant flex items-center gap-1">
                <RefreshCw className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                {isLive ? "SSE" : "8s"}
              </span>
            </div>

            <div className="pt-space-md border-t border-outline-variant/20 flex flex-col gap-1 mt-auto">
              <div className="flex justify-between font-body-sm text-body-sm text-on-surface-variant">
                <span>Algoritmo Operante:</span>
                <span className="font-telemetry-md text-on-surface">Otimização Econômica</span>
              </div>
              <div className="flex justify-between font-caption text-caption text-outline">
                <span>Estado:</span>
                <span className="font-telemetry-md text-primary">
                  {data?.isAutomationActive ? "Orquestração Contínua" : "Aguardando Ativação"}
                </span>
              </div>
            </div>
          </div>

          {/* CARD 7: CORTE ATS (PROTEÇÃO DE DESCARGA) */}
          <div className="animate-card stagger-4 flex flex-col justify-between p-space-lg rounded-[8px] bg-surface-container-low border border-outline-variant/30 hover:border-error/40 transition-colors">
            <div className="flex items-start justify-between gap-2 mb-space-md">
              <div className="flex items-center gap-2">
                <Power className="w-[18px] h-[18px] text-error" aria-hidden="true" />
                <span className="font-label-caps text-label-caps uppercase text-outline">
                  Corte ATS (Retorno)
                </span>
              </div>
              <span
                className={`font-label-caps text-[10px] px-2 py-0.5 rounded-[2px] border font-semibold ${
                  solarForecast?.isAdaptiveActive
                    ? "bg-secondary/10 text-secondary border-secondary/30"
                    : "bg-error-container/20 text-error border-error/30"
                }`}
              >
                {solarForecast?.isAdaptiveActive ? "Corte Adaptado" : "Segurança"}
              </span>
            </div>

            <div className="flex items-baseline justify-between mb-space-sm">
              <span className="font-telemetry-xl text-[44px] leading-tight font-bold text-error tracking-tight">
                &le;{" "}
                {solarForecast?.isAdaptiveActive
                  ? solarForecast.effectiveTurnOffThreshold
                  : (liveTelemetry?.deviceMinDsgSoc || data?.deviceMinDsgSoc)
                  ? Math.max(data?.turnOffThreshold ?? 30, (liveTelemetry?.deviceMinDsgSoc ?? data?.deviceMinDsgSoc)!)
                  : (data?.turnOffThreshold ?? 30)}
                <span className="text-[26px] font-normal">%</span>
              </span>
              <span className="font-label-caps text-[11px] text-outline border border-outline-variant/40 px-2 py-1 rounded-[2px] bg-surface-container">
                {(liveTelemetry?.deviceMinDsgSoc || data?.deviceMinDsgSoc) &&
                (data?.turnOffThreshold ?? 30) < (liveTelemetry?.deviceMinDsgSoc ?? data?.deviceMinDsgSoc)!
                  ? "Histerese: Sync"
                  : "Histerese: —"}
              </span>
            </div>

            <div className="pt-space-md border-t border-outline-variant/20 flex flex-col gap-1 mt-auto">
              <div className="flex justify-between font-body-sm text-body-sm text-on-surface-variant">
                <span>Piso de Segurança:</span>
                <span className="font-telemetry-md text-on-surface">
                  {(liveTelemetry?.deviceMinDsgSoc !== null && liveTelemetry?.deviceMinDsgSoc !== undefined) ||
                  (data?.deviceMinDsgSoc !== null && data?.deviceMinDsgSoc !== undefined)
                    ? `${liveTelemetry?.deviceMinDsgSoc ?? data?.deviceMinDsgSoc}% (App EcoFlow)`
                    : `${data?.turnOffThreshold ?? 30}% (Configurado)`}
                </span>
              </div>
              <div className="flex justify-between font-caption text-caption text-outline">
                <span>Ação ao atingir limiar:</span>
                <span className="text-on-surface-variant">Bypass p/ Rede Pública</span>
              </div>
            </div>
          </div>

          {/* CARD 8: ATIVAÇÃO ATS (MODO BATERIA / ILHA) */}
          <div className="animate-card stagger-4 flex flex-col justify-between p-space-lg rounded-[8px] bg-surface-container-low border border-outline-variant/30 hover:border-primary/40 transition-colors">
            <div className="flex items-start justify-between gap-2 mb-space-md">
              <div className="flex items-center gap-2">
                <Zap className="w-[18px] h-[18px] text-primary" aria-hidden="true" />
                <span className="font-label-caps text-label-caps uppercase text-outline">
                  Ativação ATS (Bateria)
                </span>
              </div>
              <span className="font-label-caps text-[10px] px-2 py-0.5 rounded-[2px] bg-primary/10 text-primary border border-primary/20 font-semibold">
                Modo Ilha
              </span>
            </div>

            <div className="flex items-baseline justify-between mb-space-sm">
              <span className="font-telemetry-xl text-[44px] leading-tight font-bold text-primary tracking-tight">
                &ge;{" "}
                {(liveTelemetry?.deviceMaxChargeSoc || data?.deviceMaxChargeSoc)
                  ? Math.min(data?.turnOnThreshold ?? 90, (liveTelemetry?.deviceMaxChargeSoc ?? data?.deviceMaxChargeSoc)!)
                  : (data?.turnOnThreshold ?? 90)}
                <span className="text-[26px] font-normal">%</span>
              </span>
              <span className="font-label-caps text-[11px] text-primary border border-primary/30 px-2 py-1 rounded-[2px] bg-primary/5">
                {(liveTelemetry?.deviceMaxChargeSoc || data?.deviceMaxChargeSoc) &&
                (data?.turnOnThreshold ?? 90) > (liveTelemetry?.deviceMaxChargeSoc ?? data?.deviceMaxChargeSoc)!
                  ? "SOC ≥ Limiar (Sync)"
                  : "SOC ≥ Limiar"}
              </span>
            </div>

            <div className="pt-space-md border-t border-outline-variant/20 flex flex-col gap-1 mt-auto">
              <div className="flex justify-between font-body-sm text-body-sm text-on-surface-variant">
                <span>Teto de Carga:</span>
                <span className="font-telemetry-md text-on-surface">
                  {(liveTelemetry?.deviceMaxChargeSoc !== null && liveTelemetry?.deviceMaxChargeSoc !== undefined) ||
                  (data?.deviceMaxChargeSoc !== null && data?.deviceMaxChargeSoc !== undefined)
                    ? `${liveTelemetry?.deviceMaxChargeSoc ?? data?.deviceMaxChargeSoc}% (App EcoFlow)`
                    : `${data?.turnOnThreshold ?? 90}% (Preservação)`}
                </span>
              </div>
              <div className="flex justify-between font-caption text-caption text-outline">
                <span>Condição de disparo:</span>
                <span className="text-primary font-medium">Bateria &ge; Limiar</span>
              </div>
            </div>
          </div>
        </section>

        {/* Módulo de Retorno sobre Investimento (Payback Solar & Amortização do CAPEX) */}
        <PaybackSummaryWidget />

        {/* Seções funcionais preservadas (além do mock Stitch 02) */}
        <div className="flex flex-col gap-4 sm:gap-6 mt-space-lg">
        {/* Seção Executiva de Inteligência Avançada (Previsão Solar, Clima, Inversor & BMS EcoFlow) */}
        <section
          aria-label="Inteligência Solar, Clima, Inversor & Diagnóstico BMS"
          className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6"
        >
          {/* Card 1: Previsão Solar Preditiva (Open-Meteo) */}
          <div className="animate-card stagger-4 interactive-card p-5 sm:p-6 rounded-[8px] bg-[#11171C] border border-[#222F3E] space-y-5 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#222F3E] pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400 shrink-0 border border-amber-500/20">
                    <CloudSun className="w-5 h-5 animate-float" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-slate-100 flex items-center gap-2">
                      Previsão Solar Preditiva
                    </h2>
                    <p className="text-xs text-slate-400">
                      Irradiância via Open-Meteo &amp; Histerese Adaptativa Autônoma
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
                  {isStatsLoading && !solarForecast ? (
                    <div className="h-6 w-28 bg-slate-800 rounded-full animate-pulse" />
                  ) : (
                    <>
                      {solarForecast?.isDaylightOnlyActive && !solarForecast?.isDaylight && (
                        <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold px-2.5 py-1 rounded-full border shadow-sm bg-indigo-950/90 text-indigo-300 border-indigo-600/70 shadow-indigo-950/40">
                          <Moon className="w-3.5 h-3.5 text-indigo-400" aria-hidden="true" />
                          Modo Noturno (Standby)
                        </span>
                      )}
                      {(() => {
                        const badge = getSolarExpectationBadge(solarForecast?.expectation);
                        const BadgeIcon = badge.icon;
                        return (
                          <span className={`inline-flex items-center gap-1.5 text-xs font-mono font-bold px-3 py-1 rounded-full border shadow-sm ${badge.classes}`}>
                            <BadgeIcon className="w-3.5 h-3.5" aria-hidden="true" />
                            {badge.label}
                          </span>
                        );
                      })()}
                    </>
                  )}
                </div>
              </div>

              {/* Destaque do Limiar de Corte (Adaptativo vs Estático) */}
              <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800/80 space-y-2">
                {isStatsLoading && !solarForecast ? (
                  <div className="space-y-2.5 animate-pulse py-1" aria-busy="true">
                    <div className="flex justify-between">
                      <div className="h-3 w-32 bg-slate-800 rounded" />
                      <div className="h-3 w-28 bg-slate-800/60 rounded" />
                    </div>
                    <div className="h-8 w-48 bg-slate-800/80 rounded" />
                    <div className="h-3 w-full bg-slate-800/50 rounded" />
                  </div>
                ) : solarForecast?.isAdaptiveActive ? (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                      <span className="text-xs uppercase font-semibold tracking-wider text-slate-400">
                        Corte Adaptativo do Dia
                      </span>
                      <span className="text-xs font-mono text-slate-400">
                        Padrão: {data?.turnOffThreshold ?? 30}% | Efetivo:{" "}
                        <strong className="text-amber-300">
                          {solarForecast ? `${solarForecast.effectiveTurnOffThreshold}%` : `${data?.turnOffThreshold ?? 30}%`}
                        </strong>
                      </span>
                    </div>

                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl sm:text-3xl font-extrabold font-mono text-amber-300">
                        {solarForecast
                          ? `Corte adaptado para ${solarForecast.effectiveTurnOffThreshold}% hoje`
                          : "Aguardando previsão meteorológica"}
                      </span>
                    </div>

                    <p className="text-xs text-slate-400 leading-relaxed pt-1">
                      {solarForecast?.forecastSummary ||
                        "Com base na irradiância solar prevista para hoje, a histerese ajusta a profundidade de descarga da bateria para maximizar a economia."}
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                      <span className="text-xs uppercase font-semibold tracking-wider text-slate-400">
                        Nível de Corte Estático (Meteorologia Inativa)
                      </span>
                      <span className="text-xs font-mono text-slate-400">
                        Configurado: <strong className="text-rose-400">{data?.turnOffThreshold ?? 30}%</strong>
                      </span>
                    </div>

                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl sm:text-3xl font-extrabold font-mono text-slate-200">
                        Corte fixo em {data?.turnOffThreshold ?? 30}%
                      </span>
                    </div>

                    <p className="text-xs text-slate-400 leading-relaxed pt-1">
                      Ajuste climático automático desativado nas automações. O sistema opera 100% estático e fiel aos limites cadastrados, sem modulação pela previsão do tempo.
                    </p>
                  </>
                )}
              </div>

              {/* Grid com Métricas da Previsão */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800/80">
                  <span className="text-slate-400 block text-[11px]">Irradiância Diária</span>
                  <span className="text-base sm:text-lg font-bold font-mono text-slate-200 mt-0.5 block">
                    {isStatsLoading && !solarForecast ? (
                      <span className="h-5 w-16 bg-slate-800 rounded animate-pulse inline-block" />
                    ) : solarForecast?.radiationMj !== null && solarForecast?.radiationMj !== undefined ? (
                      `${solarForecast.radiationMj.toFixed(1)} MJ/m²`
                    ) : (
                      "— MJ/m²"
                    )}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800/80">
                  <span className="text-slate-400 block text-[11px]">Horas de Sol Estimadas</span>
                  <span className="text-base sm:text-lg font-bold font-mono text-slate-200 mt-0.5 block">
                    {isStatsLoading && !solarForecast ? (
                      <span className="h-5 w-14 bg-slate-800 rounded animate-pulse inline-block" />
                    ) : solarForecast?.sunshineDurationSeconds ? (
                      `${(solarForecast.sunshineDurationSeconds / 3600).toFixed(1)}h`
                    ) : (
                      "— h"
                    )}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800/80 col-span-2 sm:col-span-1">
                  <span className="text-slate-400 block text-[11px]">Histerese Adaptativa</span>
                  <span className={`text-xs font-bold font-mono mt-1.5 block ${
                    solarForecast?.isAdaptiveActive ? "text-emerald-400" : "text-slate-400"
                  }`}>
                    {isStatsLoading && !solarForecast ? (
                      <span className="h-4 w-20 bg-slate-800 rounded animate-pulse inline-block" />
                    ) : solarForecast?.isAdaptiveActive ? (
                      "ATIVA (Dinâmica)"
                    ) : (
                      "Standby / Fixa"
                    )}
                  </span>
                </div>
              </div>

              {/* Horários de Nascer e Pôr do Sol */}
              {(solarForecast?.sunrise || solarForecast?.sunset) && (
                <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-1.5 text-amber-300 font-mono">
                      <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
                      <span>Nascer: <strong className="text-slate-100">{formatSolarTime(solarForecast.sunrise)}</strong></span>
                    </div>
                    <span className="text-slate-600">•</span>
                    <div className="flex items-center gap-1.5 text-indigo-300 font-mono">
                      <Moon className="w-4 h-4 text-indigo-400" aria-hidden="true" />
                      <span>Pôr do Sol: <strong className="text-slate-100">{formatSolarTime(solarForecast.sunset)}</strong></span>
                    </div>
                  </div>

                  {solarForecast.isDaylightOnlyActive && (
                    <div>
                      {!solarForecast.isDaylight ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold font-mono bg-indigo-950 text-indigo-300 border border-indigo-700/60 shadow-sm">
                          <Moon className="w-3 h-3 text-indigo-400" />
                          Modo Noturno (Standby)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold font-mono bg-emerald-950 text-emerald-300 border border-emerald-700/60 shadow-sm">
                          <Sun className="w-3 h-3 text-emerald-400" />
                          Período Solar Ativo
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-slate-800/60 flex items-center justify-between text-[11px] text-slate-500 font-mono">
              <span>Fonte: Open-Meteo Solar Forecast API</span>
              <span>Cache TTL: 2 horas</span>
            </div>
          </div>

          {/* Card 2: Clima & Previsão Meteorológica Local (Auto-Storm) */}
          <WeatherWidget />

          {/* Card 3: Monitoramento do Inversor & Sobrecarga AC */}
          <div className="animate-card stagger-5 interactive-card p-5 sm:p-6 rounded-[8px] bg-[#11171C] border border-[#222F3E] space-y-5 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#222F3E] pb-4">
                <div className="flex items-center gap-3">
                  <div className={`p-2.5 rounded-xl shrink-0 border ${
                    (data?.inverterMaxWatts ?? 2400) > 0 && outputWatts !== null && (outputWatts / (data?.inverterMaxWatts ?? 2400)) >= 0.9
                      ? "bg-rose-500/10 text-rose-400 border-rose-500/30"
                      : "bg-sky-500/10 text-sky-400 border-sky-500/20"
                  }`}>
                    <Zap className="w-5 h-5 animate-float" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-slate-100 flex items-center gap-2">
                      Carga do Inversor
                    </h2>
                    <p className="text-xs text-slate-400">
                      Potência ativa de saída AC vs limite nominal
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  {(() => {
                    const maxWatts = data?.inverterMaxWatts ?? 2400;
                    const loadPct = maxWatts > 0 && outputWatts !== null ? (outputWatts / maxWatts) * 100 : 0;
                    if (loadPct >= 90) {
                      return (
                        <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold px-3 py-1 rounded-full border shadow-sm bg-rose-500/20 text-rose-300 border-rose-500/40 animate-pulse">
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                          Sobrecarga (≥ 90%)
                        </span>
                      );
                    }
                    if (loadPct >= 70) {
                      return (
                        <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold px-3 py-1 rounded-full border shadow-sm bg-amber-500/10 text-amber-300 border-amber-500/30">
                          <span className="w-2 h-2 rounded-full bg-amber-400" aria-hidden="true" />
                          Carga Alta
                        </span>
                      );
                    }
                    return (
                      <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold px-3 py-1 rounded-full border shadow-sm bg-emerald-500/10 text-emerald-300 border-emerald-500/30">
                        <span className="w-2 h-2 rounded-full bg-emerald-400" aria-hidden="true" />
                        Operação Segura
                      </span>
                    );
                  })()}
                </div>
              </div>

              {/* Destaque da Carga Atual e Barra de Uso */}
              <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800/80 space-y-3">
                {(() => {
                  const maxWatts = data?.inverterMaxWatts ?? 2400;
                  const loadPct = maxWatts > 0 && outputWatts !== null ? (outputWatts / maxWatts) * 100 : 0;
                  const isOverload = loadPct >= 90;
                  return (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-xs uppercase font-semibold tracking-wider text-slate-400 flex items-center gap-1.5">
                          <Activity className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                          Demanda Residencial
                        </span>
                        <span className="text-xs font-mono text-slate-400">
                          Capacidade: <strong className="text-slate-200">{maxWatts} W</strong>
                        </span>
                      </div>

                      <div className="flex items-baseline gap-2">
                        <span className={`text-3xl sm:text-4xl font-extrabold font-mono tracking-tight ${
                          isOverload
                            ? "text-rose-400 animate-pulse"
                            : loadPct >= 70
                            ? "text-amber-300"
                            : "text-sky-300"
                        }`}>
                          {outputWatts !== null ? `${outputWatts.toLocaleString("pt-BR")} W` : "—"}
                        </span>
                        <span className="text-xs text-slate-400 font-mono">
                          ({loadPct.toFixed(1)}% do limite)
                        </span>
                      </div>

                      {/* Barra de Progresso com Alerta de Sobrecarga */}
                      <div className="space-y-1">
                        <div
                          className="w-full bg-slate-900 rounded-full h-3 p-0.5 border border-slate-800 overflow-hidden"
                          role="progressbar"
                          aria-valuenow={outputWatts ?? 0}
                          aria-valuemin={0}
                          aria-valuemax={maxWatts}
                          aria-label="Carga de saída do inversor EcoFlow"
                        >
                          <div
                            className={`h-full rounded-full transition-all duration-700 ease-out ${
                              loadPct < 70
                                ? "bg-gradient-to-r from-emerald-500 to-sky-400"
                                : loadPct < 90
                                ? "bg-gradient-to-r from-emerald-500 via-amber-400 to-amber-500"
                                : "bg-gradient-to-r from-amber-500 via-rose-500 to-red-600 animate-pulse"
                            }`}
                            style={{
                              width: `${Math.max(3, Math.min(100, loadPct))}%`,
                            }}
                          />
                        </div>
                        <div className="flex justify-between text-[10px] font-mono text-slate-500">
                          <span>0 W</span>
                          <span className="text-amber-500/80">70% ({Math.round(maxWatts * 0.7)}W)</span>
                          <span className="text-rose-500/80">90% ({Math.round(maxWatts * 0.9)}W)</span>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Grid com Sub-Métricas do Inversor */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800/80">
                  <span className="text-slate-400 block text-[11px]">Potência Nominal</span>
                  <span className="text-base sm:text-lg font-bold font-mono text-slate-200 mt-0.5 block">
                    {data?.inverterMaxWatts ?? 2400} W
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800/80">
                  <span className="text-slate-400 block text-[11px]">Folga Disponível</span>
                  <span className="text-base sm:text-lg font-bold font-mono text-emerald-400 mt-0.5 block">
                    {outputWatts !== null ? `${Math.max(0, (data?.inverterMaxWatts ?? 2400) - outputWatts).toLocaleString("pt-BR")} W` : "—"}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800/80 col-span-2 sm:col-span-1">
                  <span className="text-slate-400 block text-[11px]">Status da Saída AC</span>
                  <span className={`text-xs font-bold font-mono mt-1.5 block ${
                    outputWatts !== null && outputWatts > 0 ? "text-emerald-400" : "text-slate-400"
                  }`}>
                    {outputWatts === null ? "—" : outputWatts > 0 ? "Fornecendo AC" : "Standby / Rede"}
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800/60 flex items-center justify-between text-[11px] text-slate-500 font-mono">
              <span>Proteção Anti-Sobrecarga: Ativa</span>
              <span>Alerta: ≥ 90%</span>
            </div>
          </div>

          {/* Card 4: Saúde da Bateria & BMS (LiFePO4) */}
          <BatteryHealthWidget />

          {/* Card 5: Saúde Operacional da ATS (Chave de Transferência Automática) */}
          <div className="md:col-span-2">
            <AtsHealthWidget initialData={atsHealth} />
          </div>
        </section>

        {/* Seção Etapa 4: Simulador de Autonomia por Carga & Solar Smart Charging */}
        <section
          aria-label="Simulador de Autonomia por Carga & Solar Smart Charging"
          className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6"
        >
          {/* Card 1: Simulador de Autonomia por Carga (lg:col-span-2) */}
          <div className="lg:col-span-2 animate-card stagger-5 interactive-card p-5 sm:p-6 rounded-[8px] bg-[#11171C] border border-[#222F3E] space-y-5 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#222F3E] pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 shrink-0 border border-emerald-500/20">
                    <Layers className="w-5 h-5 animate-float" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-slate-100 flex items-center gap-2">
                      Simulador de Autonomia por Carga
                    </h2>
                    <p className="text-xs text-slate-400">
                      Selecione os eletrodomésticos ativos para projetar a duração exata da bateria
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold px-3 py-1 rounded-full border shadow-sm bg-emerald-500/10 text-emerald-300 border-emerald-500/30">
                    <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    {appliances.filter((a) => a.isActiveInSimulation).length} / {appliances.length} Cargas Ativas
                  </span>
                </div>
              </div>

              {/* Chips / Cards Clicáveis dos Aparelhos */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="font-semibold uppercase tracking-wider text-[11px]">
                    Toque no aparelho para ligar / desligar na simulação:
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 hidden sm:inline">
                    Auto-sincronizado com /api/appliances
                  </span>
                </div>

                {appliances.length === 0 ? (
                  <div className="p-6 rounded-xl bg-slate-950 border border-slate-800 text-center text-xs text-slate-500">
                    Inicializando cargas essenciais residenciais...
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {appliances.map((appliance) => {
                      const isActive = appliance.isActiveInSimulation;
                      const isToggling = isTogglingAppliance === appliance.id;

                      return (
                        <button
                          key={appliance.id}
                          type="button"
                          onClick={() => handleToggleAppliance(appliance.id, isActive)}
                          disabled={isToggling}
                          aria-pressed={isActive}
                          className={`p-3 rounded-xl border text-left transition-all duration-200 cursor-pointer active:scale-95 flex flex-col justify-between group relative overflow-hidden ${
                            isActive
                              ? "bg-emerald-500/10 border-emerald-500/50 shadow-md shadow-emerald-950/30 text-slate-100"
                              : "bg-slate-950/80 border-slate-800/90 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1 mb-2">
                            <div className={`p-2 rounded-lg transition-colors ${
                              isActive ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-900 text-slate-500 group-hover:text-slate-300"
                            }`}>
                              {appliance.icon === "Refrigerator" && <Refrigerator className="w-4 h-4" />}
                              {appliance.icon === "Wifi" && <Wifi className="w-4 h-4" />}
                              {appliance.icon === "Laptop" && <Laptop className="w-4 h-4" />}
                              {appliance.icon === "Tv" && <Tv className="w-4 h-4" />}
                              {appliance.icon === "AirVent" && <AirVent className="w-4 h-4" />}
                              {appliance.icon === "Lightbulb" && <Lightbulb className="w-4 h-4" />}
                              {appliance.icon !== "Refrigerator" &&
                                appliance.icon !== "Wifi" &&
                                appliance.icon !== "Laptop" &&
                                appliance.icon !== "Tv" &&
                                appliance.icon !== "AirVent" &&
                                appliance.icon !== "Lightbulb" && <Zap className="w-4 h-4" />}
                            </div>

                            <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full font-bold border transition-colors ${
                              isActive
                                ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                                : "bg-slate-900 text-slate-600 border-slate-800"
                            }`}>
                              {isActive ? "ON" : "OFF"}
                            </span>
                          </div>

                          <div>
                            <span className="text-xs font-bold block truncate">
                              {appliance.name}
                            </span>
                            <div className="flex items-center justify-between gap-1 mt-1 text-[11px] font-mono">
                              <span className={isActive ? "text-amber-300 font-semibold" : "text-slate-500"}>
                                {appliance.averageWatts} W
                              </span>
                              <span className="text-[9px] uppercase text-slate-500 tracking-wider">
                                {appliance.category}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Comparativo de Autonomia: Consumo Real vs Simulação */}
              {(() => {
                const batteryWh = batteryCapacityWh || 2048;
                const batteryPct = liveTelemetry?.batteryPercentage ?? data?.lastBatteryPercentage ?? null;
                const remainingWh = batteryPct !== null ? batteryWh * (batteryPct / 100) : 0;

                const activeSimulatedWatts = appliances
                  .filter((a) => a.isActiveInSimulation)
                  .reduce((sum, a) => sum + a.averageWatts, 0);

                const simulatedMinutes =
                  activeSimulatedWatts > 0
                    ? Math.round((remainingWh / Math.max(10, activeSimulatedWatts)) * 60)
                    : 0;

                const realOutputWatts = liveTelemetry?.outputWatts ?? data?.lastOutputWatts ?? null;
                const realSolarWatts = liveTelemetry?.solarInputWatts ?? data?.lastSolarWatts ?? null;
                const netDrainWatts = Math.max(10, (realOutputWatts ?? 0) - (realSolarWatts ?? 0));
                const realBaselineMinutes = batteryPct !== null ? Math.round((remainingWh / netDrainWatts) * 60) : 0;

                const deltaMinutes = activeSimulatedWatts > 0 ? simulatedMinutes - realBaselineMinutes : 0;

                const formatTime = (mins: number) => {
                  if (mins <= 0) return "0m";
                  const h = Math.floor(mins / 60);
                  const m = Math.round(mins % 60);
                  return h === 0 ? `${m}m` : `${h}h ${m.toString().padStart(2, "0")}m`;
                };

                return (
                  <div className="p-4 rounded-xl bg-slate-950/90 border border-slate-800/90 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 border-b border-slate-800/80 pb-2">
                      <span className="text-xs uppercase font-semibold tracking-wider text-slate-300 flex items-center gap-1.5">
                        <Activity className="w-3.5 h-3.5 text-emerald-400" />
                        Projeção Comparativa de Autonomia (SOC: {batteryPct !== null ? `${batteryPct}%` : "—"})
                      </span>
                      <span className="text-xs font-mono text-slate-400">
                        Carga Total Simulada: <strong className="text-emerald-300">{activeSimulatedWatts} W</strong>
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {/* 1. Consumo Real Medido */}
                      <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                        <span className="text-[11px] text-slate-400 block">Consumo Real Medido</span>
                        <div className="text-xl sm:text-2xl font-bold font-mono text-slate-100 my-0.5">
                          {realOutputWatts !== null ? `${realOutputWatts} W` : "—"}
                        </div>
                        <span className="text-xs font-mono text-sky-400 block">
                          {batteryPct !== null ? `~${formatTime(realBaselineMinutes)} restantes` : "—"}
                        </span>
                      </div>

                      {/* 2. Com a Simulação Ativa */}
                      <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                        <span className="text-[11px] text-slate-400 block">Cenário Simulado</span>
                        <div className="text-xl sm:text-2xl font-bold font-mono text-emerald-300 my-0.5">
                          {activeSimulatedWatts} W
                        </div>
                        <span className="text-xs font-mono text-emerald-400 block">
                          {activeSimulatedWatts > 0 ? (batteryPct !== null ? `~${formatTime(simulatedMinutes)} projetadas` : "—") : "Selecione cargas"}
                        </span>
                      </div>

                      {/* 3. Impacto Temporal */}
                      <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                        <span className="text-[11px] text-slate-400 block">Impacto na Autonomia</span>
                        <div className={`text-xl sm:text-2xl font-bold font-mono my-0.5 ${
                          activeSimulatedWatts === 0
                            ? "text-slate-500"
                            : deltaMinutes >= 0
                            ? "text-emerald-400"
                            : "text-amber-400"
                        }`}>
                          {activeSimulatedWatts === 0 || batteryPct === null
                            ? "—"
                            : `${deltaMinutes >= 0 ? "+" : ""}${formatTime(deltaMinutes)}`}
                        </div>
                        <span className="text-[10px] text-slate-400 block">
                          {activeSimulatedWatts === 0
                            ? "Nenhum aparelho ativo"
                            : batteryPct === null
                            ? "SOC indisponível"
                            : deltaMinutes >= 0
                            ? "Economia de carga vs real"
                            : "Estresse de carga vs real"}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="pt-2 border-t border-slate-800/60 flex items-center justify-between text-[11px] text-slate-500 font-mono">
              <span>Simulador Off-Grid EcoFlow</span>
              <TransitionLink href="/settings" className="app-touch-target text-emerald-400 hover:underline">
                Gerenciar Aparelhos &rarr;
              </TransitionLink>
            </div>
          </div>

          {/* Card 2: Solar Smart Charging & Recarga AC (lg:col-span-1) */}
          <div className="animate-card stagger-5 interactive-card p-5 sm:p-6 rounded-[8px] bg-[#11171C] border border-[#222F3E] space-y-5 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#222F3E] pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400 shrink-0 border border-amber-500/20">
                    <SunMedium className="w-5 h-5 animate-float" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-slate-100 flex items-center gap-2">
                      Solar Smart Charging
                    </h2>
                    <p className="text-xs text-slate-400">
                      Modulação de recarga AC e blindagem de tarifa
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <span className={`inline-flex items-center gap-1.5 text-xs font-mono font-bold px-3 py-1 rounded-full border shadow-sm ${
                    data?.isSmartChargingActive
                      ? "bg-amber-500/10 text-amber-300 border-amber-500/30"
                      : "bg-slate-800 text-slate-400 border-slate-700"
                  }`}>
                    <span className={`w-2 h-2 rounded-full ${data?.isSmartChargingActive ? "bg-amber-400" : "bg-slate-500"}`} />
                    {data?.isSmartChargingActive ? "Ativo" : "Standby"}
                  </span>
                </div>
              </div>

              {/* Destaque da Potência Atual de Carregamento AC */}
              <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800/80 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs uppercase font-semibold tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-amber-400" />
                    Potência de Recarga AC
                  </span>
                  <span className="text-xs font-mono text-slate-400">
                    Limite: <strong className="text-slate-200">{data?.maxAcChargingWatts ?? 1200} W</strong>
                  </span>
                </div>

                <div className="flex items-baseline gap-2">
                  <span className="text-3xl sm:text-4xl font-extrabold font-mono tracking-tight text-amber-300">
                    {data?.currentAcChargingWatts ?? 400} W
                  </span>
                  <span className="text-xs text-slate-400 font-mono">
                    (Min: {data?.minAcChargingWatts ?? 200}W | Max: {data?.maxAcChargingWatts ?? 1200}W)
                  </span>
                </div>

                {/* Barra de Progresso da Velocidade de Recarga */}
                <div className="space-y-1">
                  <div
                    className="w-full bg-slate-900 rounded-full h-3 p-0.5 border border-slate-800 overflow-hidden"
                    role="progressbar"
                    aria-valuenow={data?.currentAcChargingWatts ?? 400}
                    aria-valuemin={data?.minAcChargingWatts ?? 200}
                    aria-valuemax={data?.maxAcChargingWatts ?? 1200}
                    aria-label="Potência atual de recarga AC da EcoFlow"
                  >
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-400 transition-all duration-700 ease-out"
                      style={{
                        width: `${Math.max(
                          5,
                          Math.min(
                            100,
                            (((data?.currentAcChargingWatts ?? 400) - (data?.minAcChargingWatts ?? 200)) /
                              Math.max(1, (data?.maxAcChargingWatts ?? 1200) - (data?.minAcChargingWatts ?? 200))) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] font-mono text-slate-500">
                    <span>{data?.minAcChargingWatts ?? 200}W (Mínimo)</span>
                    <span>{data?.maxAcChargingWatts ?? 1200}W (Máximo)</span>
                  </div>
                </div>
              </div>

              {/* Badges de Status Operacionais em Tempo Real */}
              <div className="space-y-2 text-xs">
                {isStormModeActive ? (
                  <div className="p-3 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-200 flex items-center gap-2 font-mono font-bold animate-pulse">
                    <CloudLightning className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>MODO TEMPESTADE: Carga Máxima ({data?.maxAcChargingWatts ?? 1200}W)</span>
                  </div>
                ) : savingsData?.currentTariffPeriod === "PEAK" && (data?.chargeOnlyOffPeak ?? true) ? (
                  <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-200 flex items-center gap-2 font-mono font-bold">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>BLOQUEIO DE PONTA ATIVO: Economizando {typeof savingsData?.currentTariffRate === "number" ? `${formatCurrency(savingsData?.currentTariffRate, savingsData?.currencySymbol)}+/kWh` : "—"}</span>
                  </div>
                ) : solarForecast?.expectation === "SOLAR_POOR" && (data?.cloudyPrechargeActive ?? true) ? (
                  <div className="p-3 rounded-xl bg-sky-500/20 border border-sky-500/40 text-sky-200 flex items-center gap-2 font-mono font-bold">
                    <CloudRain className="w-4 h-4 text-sky-400 shrink-0" />
                    <span>PRÉ-RECARGA DE CHUVA: Preparando reserva até {autoStormInfo.autoStormReserveThreshold}%</span>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-slate-300 flex items-center gap-2 font-mono">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Modulação Solar &amp; Tarifa Normalizada</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800/80">
                    <span className="text-slate-500 block">Bloqueio Ponta</span>
                    <span className={`font-bold ${data?.chargeOnlyOffPeak ?? true ? "text-emerald-400" : "text-slate-400"}`}>
                      {data?.chargeOnlyOffPeak ?? true ? "Ativado" : "Desativado"}
                    </span>
                  </div>

                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800/80">
                    <span className="text-slate-500 block">Pré-Recarga Chuva</span>
                    <span className={`font-bold ${data?.cloudyPrechargeActive ?? true ? "text-sky-400" : "text-slate-400"}`}>
                      {data?.cloudyPrechargeActive ?? true ? "Ativado" : "Desativado"}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800/60 flex items-center justify-between text-[11px] text-slate-500 font-mono">
              <span>EcoFlow AC Charging: MQTT &amp; REST</span>
              <span>Proteção Anti-Oscilação: 50W</span>
            </div>
          </div>
        </section>

        {/* Tabela de Execuções e Logs Recentes */}
        <section
          aria-label="Histórico de Logs Recentes"
          className="animate-card stagger-5 interactive-card p-5 sm:p-6 rounded-[8px] bg-[#11171C] border border-[#222F3E] space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#222F3E] pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-100">Logs Recentes de Comutação</h2>
              <p className="text-xs text-slate-400">
                Histórico das últimas 10 verificações e ações sobre o inversor EcoFlow e chave ATS
              </p>
            </div>
            <div className="text-xs text-slate-500 font-mono">
              {data?.lastSyncTime
                ? `Último sync: ${new Date(data.lastSyncTime).toLocaleTimeString()}`
                : "Sem sincronização recente"}
            </div>
          </div>

          {/* Mobile View: Feed de Cards Verticais / Timeline (< md) */}
          <div className="md:hidden space-y-3">
            {data?.logs && data.logs.length > 0 ? (
              data.logs.map((log) => (
                <div
                  key={log.id}
                  className="p-3 rounded-xl bg-slate-950/70 border border-slate-800/80 shadow-sm space-y-2 animate-fade-in"
                >
                  {/* Topo do card: Horário legível à esquerda + Badge da Ação à direita */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-slate-500 shrink-0" aria-hidden="true" />
                      {new Date(log.executedAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </span>
                    <div className="shrink-0">{renderActionBadge(log.actionTriggered, true)}</div>
                  </div>

                  {/* Métricas em pills lado a lado */}
                  <div className="flex items-center gap-2 pt-0.5">
                    {/* Bateria */}
                    <div
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-semibold border ${
                        log.batteryPercentage >= (data?.turnOnThreshold ?? 90)
                          ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/20"
                          : log.batteryPercentage <= (data?.turnOffThreshold ?? 30)
                          ? "bg-rose-500/10 text-rose-300 border-rose-500/20"
                          : "bg-slate-900 text-slate-200 border-slate-800"
                      }`}
                    >
                      <BatteryCharging className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                      <span>{log.batteryPercentage}%</span>
                    </div>

                    {/* Solar */}
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-semibold bg-amber-500/10 text-amber-300 border border-amber-500/20">
                      <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                      <span>{log.solarInputWatts ?? 0} W</span>
                    </div>
                  </div>

                  {/* Detalhes da Execução */}
                  {log.executionDetails && (
                    <div className="text-xs text-slate-300 font-sans break-words bg-slate-900/80 p-2 rounded-lg border border-slate-800/50 leading-relaxed">
                      {log.executionDetails}
                    </div>
                  )}
                </div>
              ))
            ) : (
              <div className="py-6 text-center text-slate-500 font-sans">
                <div className="flex flex-col items-center justify-center gap-2">
                  <Inbox className="w-7 h-7 text-slate-600" aria-hidden="true" />
                  <span className="text-xs font-medium text-slate-400">Nenhum registro encontrado</span>
                </div>
              </div>
            )}
          </div>

          {/* Desktop & Tablet View: Tabela Tradicional Densa (>= md) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs" aria-label="Tabela de logs recentes de comutação da chave ATS">
              <thead className="bg-slate-950/60 text-slate-400 uppercase font-semibold border-b border-slate-800">
                <tr>
                  <th scope="col" className="px-4 py-3">Horário</th>
                  <th scope="col" className="px-4 py-3">Bateria</th>
                  <th scope="col" className="px-4 py-3">Solar</th>
                  <th scope="col" className="px-4 py-3">Ação ATS / EcoFlow</th>
                  <th scope="col" className="px-4 py-3">Detalhes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {data?.logs && data.logs.length > 0 ? (
                  data.logs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-800/40 transition-colors duration-150">
                      <td className="px-4 py-3 text-slate-400 whitespace-nowrap">
                        {new Date(log.executedAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 font-bold text-slate-200">
                        {log.batteryPercentage}%
                      </td>
                      <td className="px-4 py-3 text-amber-400 font-bold">
                        {log.solarInputWatts ?? 0} W
                      </td>
                      <td className="px-4 py-3">{renderActionBadge(log.actionTriggered)}</td>
                      <td className="px-4 py-3 text-slate-400 max-w-xs truncate font-sans" title={log.executionDetails || ""}>
                        {log.executionDetails || "—"}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-slate-500 font-sans">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <Inbox className="w-8 h-8 text-slate-600" aria-hidden="true" />
                        <span className="font-medium text-slate-400">Nenhum registro de sincronização encontrado</span>
                        <p className="text-xs text-slate-500 max-w-sm">
                          Os logs serão registrados automaticamente pelos ciclos de sincronização ou ao clicar em &ldquo;Sincronizar Agora&rdquo;.
                        </p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        </div>
      </div>
    </Layout>
  );
}
