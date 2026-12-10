import React, { useState, useEffect, useCallback, useRef } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import {
  Sun,
  Zap,
  BatteryCharging,
  ArrowLeft,
  Maximize,
  Minimize,
  Thermometer,
  ShieldCheck,
  ArrowRight,
  Home,
} from "lucide-react";
import { useVisibilityPolling } from "../hooks/useVisibilityPolling";
import { useLiveTelemetry } from "../hooks/useLiveTelemetry";
import { ConnectionStatusIndicator } from "../components/ConnectionStatusIndicator";
import { WeatherWidget } from "../components/WeatherWidget";
import { TariffStatusBadge } from "../components/TariffStatusBadge";
import { BatteryHealthWidget } from "../components/BatteryHealthWidget";

interface KioskTelemetryData {
  currentWatts: number;
  currentOutputWatts: number;
  netWatts: number;
  peakWatts: number;
  totalReadingsCount: number;
  batteryPercentage: number | null;
  lastAction?: string | null;
  autonomyEstimate?: {
    formattedRuntime: string;
    isRecharging: boolean;
    isIdle: boolean;
    status: "CHARGING" | "DISCHARGING" | "IDLE" | "DEPLETED" | "FULL";
  };
  bmsAnalytics?: {
    temperatureCelsius: number | null;
    sohPercentage: number | null;
    bmsCycles: number | null;
    thermalStatus: "NORMAL" | "WARM" | "HOT" | "CRITICAL";
    voltageVolts: number | null;
  };
  atsHealth?: {
    healthPercentage: number;
    currentCycles: number;
    lifespanCycles: number;
    status: "EXCELLENT" | "GOOD" | "ATTENTION" | "CRITICAL";
  };
}

export default function KioskPage() {
  const router = useRouter();
  const {
    telemetry: liveTelemetry,
    connectionStatus,
    reconnect,
  } = useLiveTelemetry();
  const [telemetry, setTelemetry] = useState<KioskTelemetryData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState("");
  const [currentDate, setCurrentDate] = useState("");
  const [isWakeLockActive, setIsWakeLockActive] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const controlsTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // 1. Relógio Digital de Alta Precisão (HH:mm:ss) e Data
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setCurrentTime(now.toLocaleTimeString("pt-BR", { hour12: false }));
      setCurrentDate(
        now.toLocaleDateString("pt-BR", {
          weekday: "long",
          day: "2-digit",
          month: "long",
          year: "numeric",
        })
      );
    };
    updateClock();
    const interval = setInterval(updateClock, 1000);
    return () => clearInterval(interval);
  }, []);

  // 2. Screen Wake Lock API (Impede que a tela do Quadro Elétrico apague)
  const requestWakeLock = useCallback(async () => {
    if (typeof window !== "undefined" && "wakeLock" in navigator) {
      try {
        wakeLockRef.current = await navigator.wakeLock.request("screen");
        setIsWakeLockActive(true);
        wakeLockRef.current.addEventListener("release", () => {
          setIsWakeLockActive(false);
        });
      } catch (err) {
        console.warn("Screen Wake Lock indisponível:", err);
        setIsWakeLockActive(false);
      }
    }
  }, []);

  useEffect(() => {
    requestWakeLock();
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        requestWakeLock();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
      }
    };
  }, [requestWakeLock]);

  // 3. Alternância de Tela Cheia (Fullscreen API)
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  // 4. Auto-hide de Controles de Gestão após 5s de inatividade
  const handleUserActivity = () => {
    setShowControls(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = setTimeout(() => {
      setShowControls(false);
    }, 5000);
  };

  useEffect(() => {
    window.addEventListener("mousemove", handleUserActivity);
    window.addEventListener("touchstart", handleUserActivity);
    window.addEventListener("keydown", handleUserActivity);
    handleUserActivity();
    return () => {
      window.removeEventListener("mousemove", handleUserActivity);
      window.removeEventListener("touchstart", handleUserActivity);
      window.removeEventListener("keydown", handleUserActivity);
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    };
  }, []);

  // 5. Coleta de Telemetria Contínua
  const fetchTelemetry = async () => {
    try {
      const res = await fetch(`/api/statistics?t=${Date.now()}`);
      const json = await res.json();
      if (json.success && json.data) {
        const d = json.data;
        const lastLog = d.recentLogs && d.recentLogs.length > 0 ? d.recentLogs[0] : null;
        setTelemetry({
          currentWatts: d.currentWatts ?? (lastLog?.solarInputWatts ?? 0),
          currentOutputWatts: d.currentOutputWatts ?? (lastLog?.outputWatts ?? 0),
          netWatts: d.netWatts ?? ((d.currentWatts ?? 0) - (d.currentOutputWatts ?? 0)),
          peakWatts: d.peakWatts ?? 0,
          totalReadingsCount: d.totalReadingsCount ?? 0,
          batteryPercentage: lastLog?.batteryPercentage ?? null,
          lastAction: lastLog?.actionTriggered ?? "HOLD_CURRENT_STATE",
          autonomyEstimate: d.autonomyEstimate,
          bmsAnalytics: d.bmsAnalytics,
          atsHealth: d.atsHealth,
        });
      }
    } catch (err) {
      console.error("Erro ao sincronizar Kiosk:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchTelemetry();
  }, []);

  useVisibilityPolling({
    pollingIntervalMs: 2000,
    onPoll: fetchTelemetry,
  });

  // Cálculos Derivados do Kiosk (Reativos via Live Telemetry)
  // totalReadingsCount === 0 => nenhuma leitura real nas últimas 24h. O backend
  // devolve currentWatts/lastSolarWatts = 0 como default; isso NÃO é medição zero.
  const hasReadings = (telemetry?.totalReadingsCount ?? 0) > 0;
  const solarWatts = hasReadings
    ? liveTelemetry?.solarInputWatts ?? telemetry?.currentWatts ?? null
    : null;
  const loadWatts = hasReadings
    ? liveTelemetry?.outputWatts ?? telemetry?.currentOutputWatts ?? null
    : null;
  const netWatts =
    solarWatts !== null && loadWatts !== null
      ? solarWatts - loadWatts
      : hasReadings
      ? telemetry?.netWatts ?? null
      : null;
  const batteryPct = hasReadings
    ? liveTelemetry?.batteryPercentage ?? telemetry?.batteryPercentage ?? null
    : null;
  const temperature = hasReadings
    ? liveTelemetry?.batteryTempCelsius ??
      liveTelemetry?.batteryTemperature ??
      telemetry?.bmsAnalytics?.temperatureCelsius ??
      null
    : null;
  const soh = hasReadings ? telemetry?.bmsAnalytics?.sohPercentage ?? null : null;

  // Contrato "estático -> dinâmico": valores reais ou null (nunca inventados).
  const solarTodayKwh = liveTelemetry?.solarTodayKwh ?? null;
  const dailyConsumptionKwh = liveTelemetry?.dailyConsumptionKwh ?? null;
  const mpptVoltage = hasReadings ? liveTelemetry?.mpptVoltageVolts ?? null : null;
  const mpptCurrent = hasReadings ? liveTelemetry?.mpptCurrentAmps ?? null : null;
  const autonomyMinutes = liveTelemetry?.autonomyMinutes ?? null;
  const autonomyHours = liveTelemetry?.autonomyHours ?? null;
  const batteryVolts = hasReadings ? liveTelemetry?.batteryVolts ?? null : null;
  const batteryAmps = hasReadings ? liveTelemetry?.batteryAmps ?? null : null;
  const solarNowWatts = hasReadings
    ? liveTelemetry?.solarInputWatts ?? telemetry?.currentWatts ?? null
    : null;
  const loadNowWatts = hasReadings
    ? liveTelemetry?.outputWatts ?? telemetry?.currentOutputWatts ?? null
    : null;
  const autonomyLabel =
    autonomyMinutes !== null
      ? `${Math.floor(autonomyMinutes / 60)}h ${autonomyMinutes % 60}min`
      : autonomyHours !== null
      ? `${autonomyHours}h`
      : "sem leitura";

  // Lógica da ATS e Fonte Ativa
  const isAtsOnBattery =
    liveTelemetry?.isAcOutputEnabled !== undefined
      ? liveTelemetry.isAcOutputEnabled
      : telemetry?.lastAction === "BATTERY_HIGH_DISCHARGE" ||
        (loadWatts !== null && loadWatts > 0 && batteryPct !== null && batteryPct >= 30) ||
        telemetry?.lastAction !== "BATTERY_LOW_RECHARGE";

  // Cor Dinâmica da Bateria (tokens Stitch por HUE: emerald→primary, rose→error, amber→secondary)
  let batteryColorClass = "text-primary";
  let batteryStrokeColor = "#4edea3";
  if (batteryPct === null) {
    batteryColorClass = "text-outline";
    batteryStrokeColor = "#49454f";
  } else if (batteryPct <= 25) {
    batteryColorClass = "text-error";
    batteryStrokeColor = "#ffb4ab";
  } else if (batteryPct <= 50) {
    batteryColorClass = "text-secondary";
    batteryStrokeColor = "#ffb95f";
  }

  // Raio e Circunferência do Gauge Circular (viewBox 200x200, r=82)
  const radius = 82;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = batteryPct !== null ? Math.min(100, Math.max(0, batteryPct)) : 0;
  const strokeDasharray = `${((clampedPct / 100) * circumference).toFixed(1)} ${circumference.toFixed(1)}`;

  return (
    <>
      <Head>
        <title>Modo Kiosk | Wall Panel WattFlow</title>
        <meta name="theme-color" content="#000000" />
      </Head>

      {/* PALETA DEDICADA (spec D5): o Kiosk mantém a paleta própria OLED/black do mock
          08-kiosk.png convertida para os tokens Stitch por HUE — amber=secondary,
          emerald=primary, cyan=tertiary, rose=error. Não segue o mapeamento
          carga=primary/ATS=tertiary das telas 02–07 (decisão registrada). */}
      <div className="min-h-screen w-full overflow-x-hidden bg-black text-on-surface select-none font-sans cursor-default">
        <h1 className="sr-only">WattFlow — Modo Kiosk (Wall Panel)</h1>

        {/* ==============================================================
            REGIÃO DO MOCK (pixel-perfect) — painel full-screen
            ============================================================== */}
        <div className="w-full min-h-screen flex flex-col justify-between p-4 lg:p-6">
          {/* FAIXA SUPERIOR: BARRA DE TELEMETRIA COMPACTA */}
          <header className="w-full bg-surface-container-lowest border border-white/10 rounded-[16px] px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 shadow-2xl shrink-0">
            {/* ESQUERDA: LOGO + WALL PANEL + STATUS */}
            <div className="flex items-center gap-3.5">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-[8px] bg-primary/10 border border-primary/40 flex items-center justify-center text-primary shadow-[0_0_15px_rgba(78,222,163,0.3)]">
                  <Zap className="w-5 h-5 animate-pulse" aria-hidden="true" />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xl font-extrabold tracking-tight text-on-surface">
                    Watt<span className="text-primary">Flow</span>
                  </span>
                  <span className="font-label-caps text-label-caps px-2 py-0.5 rounded-[4px] bg-primary/20 text-primary border border-primary/30 uppercase">
                    WALL PANEL
                  </span>
                </div>
              </div>

              <div className="h-5 w-px bg-white/15 hidden sm:block" />

              <div
                className="hidden sm:flex items-center gap-2 font-mono text-xs font-medium text-primary bg-primary/10 px-3 py-1 rounded-full border border-primary/30"
                title={isWakeLockActive ? "Tela mantida ativa (Wake Lock)" : "Wake Lock indisponível"}
              >
                <span className="w-2 h-2 rounded-full bg-primary animate-pulse inline-block shadow-[0_0_8px_#4edea3]" />
                <span>Conectado ao Barramento</span>
              </div>
            </div>

            {/* CENTRO: PÍLULAS DE HARDWARE, EMS, CLIMA & AO VIVO */}
            <div className="hidden xl:flex items-center gap-3">
              <div className="flex items-center gap-3 px-3.5 py-1.5 rounded-[12px] bg-black/60 border border-white/10 font-mono text-xs text-on-surface-variant">
                <div className="flex items-center gap-1.5">
                  <Thermometer className="w-3.5 h-3.5 text-tertiary" aria-hidden="true" />
                  <span className="text-outline font-label-caps text-label-caps">Células:</span>
                  <span className="text-primary font-semibold">
                    {temperature !== null ? `${temperature.toFixed(1)}°C` : "—"}
                  </span>
                </div>
                <span className="text-white/20">|</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-outline font-label-caps text-label-caps">SOH:</span>
                  <span className="text-primary font-bold">{soh !== null ? `${soh}%` : "—"}</span>
                </div>
                <span className="text-white/20">|</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-outline font-label-caps text-label-caps">ATS:</span>
                  <span className="text-secondary font-semibold">
                    {telemetry?.atsHealth
                      ? `${telemetry.atsHealth.currentCycles} / ${telemetry.atsHealth.lifespanCycles} ciclos`
                      : "—"}
                  </span>
                </div>
              </div>

              <div className="px-2.5 py-1 rounded-[8px] bg-white/5 border border-white/10 font-mono text-label-caps text-outline flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-tertiary" aria-hidden="true" />
                <span>Hardware EMS Integrado</span>
              </div>

              <div className="px-3 py-1 rounded-[8px] bg-white/5 border border-white/10 font-mono text-xs text-on-surface-variant flex items-center gap-2">
                <span className="text-outline">
                  Est. Solar:{" "}
                  <strong className="text-on-surface">
                    {solarTodayKwh !== null ? `${solarTodayKwh.toFixed(2)} kWh` : "Sem histórico hoje"}
                  </strong>
                </span>
              </div>

              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-error/10 border border-error/30 text-error font-mono text-xs font-bold uppercase tracking-wider">
                <span className="w-2 h-2 rounded-full bg-error animate-pulse" />
                <span>Ao Vivo</span>
              </div>
            </div>

            {/* DIREITA: RELÓGIO DIGITAL, DATA, FULLSCREEN E RETORNO */}
            <div className="flex items-center gap-4">
              <div className="text-right">
                <div className="font-mono text-2xl lg:text-3xl font-extrabold tracking-wider text-on-surface tabular-nums drop-shadow-[0_0_12px_rgba(255,255,255,0.4)]">
                  {currentTime || "00:00:00"}
                </div>
                <div className="font-caption text-caption leading-normal text-outline tracking-tight capitalize">
                  {currentDate}
                </div>
              </div>

              <div className="h-8 w-px bg-white/15 hidden sm:block" />

              <div
                className={`flex items-center gap-2 transition-opacity duration-300 ${
                  showControls ? "opacity-100" : "opacity-0 pointer-events-none"
                }`}
              >
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label="Alternar Tela Cheia"
                  title="Alternar Tela Cheia"
                  className="p-2 rounded-[12px] bg-white/5 hover:bg-white/10 text-on-surface-variant hover:text-on-surface border border-white/10 transition-colors cursor-pointer"
                >
                  {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
                </button>
                <button
                  type="button"
                  onClick={() => router.push("/")}
                  aria-label="Sair do Modo Kiosk"
                  className="flex items-center gap-1.5 px-3 py-2 rounded-[12px] bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 text-xs font-semibold tracking-wide transition-all shadow-[0_0_15px_rgba(78,222,163,0.15)] cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Painel</span>
                </button>
              </div>
            </div>
          </header>

          {/* ÁREA CENTRAL: 3 COLUNAS SIMÉTRICAS DE ALTO CONTRASTE (OLED) */}
          <main className="grid grid-cols-1 lg:grid-cols-3 gap-5 lg:gap-6 my-4 flex-1 items-stretch min-h-0">
            {/* COLUNA 1: GERAÇÃO SOLAR PV */}
            <div
              className="rounded-[24px] p-6 lg:p-8 flex flex-col justify-between relative overflow-hidden border border-secondary/25"
              style={{
                background: "linear-gradient(180deg, rgba(12, 17, 23, 0.95) 0%, rgba(5, 8, 11, 0.98) 100%)",
                boxShadow:
                  "0 0 50px -15px rgba(255, 185, 95, 0.25), inset 0 0 30px -10px rgba(255, 185, 95, 0.08)",
              }}
            >
              <div className="absolute -top-24 -left-24 w-64 h-64 bg-secondary/10 rounded-full blur-3xl pointer-events-none" />

              <div>
                <div className="flex items-center justify-between mb-4 gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-[8px] bg-secondary/15 border border-secondary/30 flex items-center justify-center text-secondary shrink-0">
                      <Sun className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <h2 className="font-mono text-xs font-bold tracking-widest text-secondary uppercase">
                      Geração Solar PV
                    </h2>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-secondary/15 text-secondary font-mono text-xs font-semibold border border-secondary/30 ">
                    Pico: {telemetry?.peakWatts ? `${telemetry.peakWatts} W` : "—"}
                  </span>
                </div>

                {/* Números gigantes do mock (112px/88px/72px): sem token equivalente —
                    os fontSize tokens do Stitch param em telemetry-xl (30px). ponytail: valores
                    arbitrários fiéis ao mock; migrar para token se surgir escala >= display. */}
                <div className="mt-8 mb-6 text-center lg:text-left">
                  <div className="text-[5.5rem] lg:text-[7rem] leading-none font-mono font-black text-secondary tracking-tighter drop-shadow-[0_0_35px_rgba(255,185,95,0.5)]">
                    {solarWatts !== null ? solarWatts : "—"}
                    {solarWatts !== null && (
                      <span className="text-3xl lg:text-4xl ml-2 font-bold text-secondary/80">W</span>
                    )}
                  </div>
                  <p className="font-mono text-sm text-on-surface-variant mt-3 flex items-center justify-center lg:justify-start gap-2">
                    <span
                      className={`w-2 h-2 rounded-full inline-block ${
                        mpptVoltage !== null || mpptCurrent !== null ? "bg-secondary animate-ping" : "bg-outline"
                      }`}
                    />
                    <span>
                      {mpptVoltage !== null || mpptCurrent !== null
                        ? `MPPT: ${mpptVoltage !== null ? `${mpptVoltage.toFixed(1)} V` : ""}${
                            mpptVoltage !== null && mpptCurrent !== null ? " · " : ""
                          }${mpptCurrent !== null ? `${mpptCurrent.toFixed(2)} A` : ""}`
                        : "MPPT: sem leitura"}
                    </span>
                  </p>
                </div>
              </div>

              <div className="pt-6 border-t border-white/10 grid grid-cols-2 gap-3 bg-black/40 rounded-[16px] p-4">
                {/* Divergência INTENCIONAL (decisão Maestro): slot "Eficiência MPPT" removido
                    porque mpptEfficiencyPct é sempre null na API EcoFlow. */}
                <div className="col-span-2">
                  <div className="font-label-caps text-label-caps text-outline uppercase">Acumulado Hoje</div>
                  {solarTodayKwh !== null ? (
                    <div className="font-mono text-lg font-bold text-on-surface mt-0.5">
                      {solarTodayKwh.toFixed(3)}{" "}
                      <span className="text-xs text-outline font-normal">kWh</span>
                    </div>
                  ) : (
                    <div className="mt-0.5">
                      <div className="font-mono text-sm text-outline">Sem histórico hoje</div>
                      {solarNowWatts !== null && (
                        <div className="font-mono text-label-caps text-outline mt-0.5">
                          agora: {solarNowWatts} W
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* COLUNA 2 (CENTRAL): GAUGE CIRCULAR SOC + BALANÇO LÍQUIDO */}
            <div
              className="rounded-[24px] p-6 lg:p-8 flex flex-col items-center justify-between relative overflow-hidden border border-primary/30 bg-black/80"
              style={{
                background:
                  "linear-gradient(180deg, rgba(12, 17, 23, 0.95) 0%, rgba(5, 8, 11, 0.98) 100%)",
                boxShadow:
                  "0 0 50px -15px rgba(78, 222, 163, 0.25), inset 0 0 30px -10px rgba(78, 222, 163, 0.08)",
              }}
            >
              <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-80 h-80 bg-primary/10 rounded-full blur-3xl pointer-events-none" />

              <div className="w-full flex items-center justify-between mb-2 gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-[8px] bg-primary/15 border border-primary/30 flex items-center justify-center text-primary shrink-0">
                    <BatteryCharging className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <h2 className="font-mono text-xs font-bold tracking-widest text-primary uppercase">
                    Nível de Carga (SOC)
                  </h2>
                </div>
                <span className="font-mono text-xs font-semibold text-outline px-2 py-0.5 rounded bg-white/5 border border-white/10 ">
                  EcoFlow Delta Pro
                </span>
              </div>

              {/* GAUGE CIRCULAR SVG DE ALTA PRECISÃO (2πr ≈ 515.2; 66% ≈ 340) */}
              <div className="relative w-64 h-64 lg:w-72 lg:h-72 my-2 flex items-center justify-center">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 200 200">
                  {/* Background Track */}
                  <circle
                    cx="100"
                    cy="100"
                    r={radius}
                    fill="none"
                    stroke="rgba(255,255,255,0.06)"
                    strokeWidth="14"
                    strokeLinecap="round"
                  />
                  {/* Range Tick Markers (50% e 85%) */}
                  <circle
                    cx="100"
                    cy="100"
                    r={radius}
                    fill="none"
                    stroke="rgba(255,180,171,0.3)"
                    strokeWidth="14"
                    strokeDasharray="2 300"
                    strokeDashoffset="-257"
                  />
                  <circle
                    cx="100"
                    cy="100"
                    r={radius}
                    fill="none"
                    stroke="rgba(78,222,163,0.5)"
                    strokeWidth="14"
                    strokeDasharray="2 300"
                    strokeDashoffset="-437"
                  />
                  {/* Valor do SOC */}
                  <circle
                    cx="100"
                    cy="100"
                    r={radius}
                    fill="none"
                    stroke={batteryStrokeColor}
                    strokeWidth="14"
                    strokeDasharray={strokeDasharray}
                    strokeLinecap="round"
                    className="transition-all duration-1000 ease-out"
                    style={{ filter: `drop-shadow(0 0 16px ${batteryStrokeColor}cc)` }}
                  />
                </svg>

                {/* Texto Central do Gauge */}
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <div
                    className={`text-[4.5rem] lg:text-[5.5rem] font-mono font-black tracking-tighter leading-none ${batteryColorClass}`}
                  >
                    {batteryPct !== null ? (
                      <>
                        {batteryPct}
                        <span className="text-3xl font-bold opacity-80">%</span>
                      </>
                    ) : (
                      "—"
                    )}
                  </div>
                  <div className="font-mono text-xs font-semibold text-on-surface-variant mt-1">
                    {batteryVolts !== null ? `${batteryVolts.toFixed(2)} V` : "—"}{" "}
                    <span className="text-outline font-normal">·</span>{" "}
                    {batteryAmps !== null ? `${batteryAmps.toFixed(2)} A` : "—"}
                  </div>
                  <div className="mt-2 font-mono text-label-caps text-primary flex items-center gap-1">
                    <span className="font-bold">
                      {netWatts !== null ? (netWatts >= 0 ? `▲ +${netWatts} W` : `▼ ${netWatts} W`) : "—"}
                    </span>
                    <span className="text-outline">líquido</span>
                  </div>
                </div>
              </div>

              {/* Pílula de Status & Balanço Líquido */}
              <div className="w-full space-y-2.5">
                <div className="w-full py-2 px-4 rounded-[12px] bg-primary/10 border border-primary/30 text-center flex items-center justify-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                  <span className="font-mono text-xs font-bold text-primary tracking-wide">
                    {telemetry?.autonomyEstimate?.isRecharging
                      ? "Geração supera consumo • Recarregando"
                      : telemetry?.autonomyEstimate?.status === "FULL"
                        ? "Bateria cheia • Manutenção"
                        : telemetry?.autonomyEstimate?.formattedRuntime &&
                            !telemetry.autonomyEstimate.isIdle
                          ? `Autonomia: ~${telemetry.autonomyEstimate.formattedRuntime}`
                          : "Monitoramento Contínuo Ativo"}
                  </span>
                </div>

                <div className="w-full py-2.5 px-4 rounded-[12px] bg-black/70 border border-white/10 text-center">
                  <div className="font-label-caps text-label-caps text-outline uppercase">Balanço Líquido</div>
                  <div
                    className={`font-mono text-sm font-extrabold mt-0.5 ${
                      netWatts !== null && netWatts >= 0 ? "text-primary" : "text-secondary"
                    }`}
                  >
                    {netWatts !== null ? (netWatts > 0 ? `+${netWatts}` : netWatts) : "—"} W{" "}
                    <span className="text-outline font-medium">
                      {netWatts !== null ? (netWatts >= 0 ? "(Superávit Solar)" : "(Déficit / Dreno Bateria)") : "—"}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* COLUNA 3: CARGA RESIDENCIAL AC */}
            <div
              className="rounded-[24px] p-6 lg:p-8 flex flex-col justify-between relative overflow-hidden border border-tertiary/25"
              style={{
                background: "linear-gradient(180deg, rgba(12, 17, 23, 0.95) 0%, rgba(5, 8, 11, 0.98) 100%)",
                boxShadow:
                  "0 0 50px -15px rgba(76, 215, 246, 0.25), inset 0 0 30px -10px rgba(76, 215, 246, 0.08)",
              }}
            >
              <div className="absolute -top-24 -right-24 w-64 h-64 bg-tertiary/10 rounded-full blur-3xl pointer-events-none" />

              <div>
                <div className="flex items-center justify-between mb-4 gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-[8px] bg-tertiary/15 border border-tertiary/30 flex items-center justify-center text-tertiary shrink-0">
                      <Home className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <h2 className="font-mono text-xs font-bold tracking-widest text-tertiary uppercase">
                      Carga Residencial AC
                    </h2>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-tertiary/15 text-tertiary font-mono text-xs font-semibold border border-tertiary/30 ">
                    {isAtsOnBattery ? "Inversor Ativo" : "Bypass Rede"}
                  </span>
                </div>

                <div className="mt-8 mb-6 text-center lg:text-left">
                  <div className="text-[5.5rem] lg:text-[7rem] leading-none font-mono font-black text-tertiary tracking-tighter drop-shadow-[0_0_35px_rgba(76,215,246,0.5)]">
                    {loadWatts !== null ? loadWatts : "—"}
                    {loadWatts !== null && (
                      <span className="text-3xl lg:text-4xl ml-2 font-bold text-tertiary/80">W</span>
                    )}
                  </div>
                  <p className="font-mono text-sm text-on-surface-variant mt-3 flex items-center justify-center lg:justify-start gap-2">
                    <span className="w-2 h-2 rounded-full bg-tertiary inline-block" />
                    <span>
                      {loadWatts === null
                        ? "Aguardando telemetria"
                        : loadWatts > 0
                        ? "Fornecendo Carga AC • 220V 60Hz"
                        : "Standby Cargas Críticas • 220V 60Hz"}
                    </span>
                  </p>
                </div>
              </div>

              <div className="pt-6 border-t border-white/10 grid grid-cols-2 gap-3 bg-black/40 rounded-[16px] p-4">
                <div>
                  <div className="font-label-caps text-label-caps text-outline uppercase">Consumo Diário</div>
                  {dailyConsumptionKwh !== null ? (
                    <div className="font-mono text-lg font-bold text-on-surface mt-0.5">
                      {dailyConsumptionKwh.toFixed(3)}{" "}
                      <span className="text-xs text-outline font-normal">kWh</span>
                    </div>
                  ) : (
                    <div className="mt-0.5">
                      <div className="font-mono text-sm text-outline">Sem histórico hoje</div>
                      {loadNowWatts !== null && (
                        <div className="font-mono text-label-caps text-outline mt-0.5">
                          agora: {loadNowWatts} W
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div>
                  <div className="font-label-caps text-label-caps text-outline uppercase">Autonomia Estimada</div>
                  <div className="font-mono text-lg font-bold text-tertiary mt-0.5">
                    {autonomyLabel}
                  </div>
                </div>
              </div>
            </div>
          </main>

          {/* RODAPÉ SINÓPTICO: FLUXO DE ENERGIA EM TEMPO REAL */}
          <footer className="w-full bg-surface-container-lowest border border-white/10 rounded-[16px] p-5 shadow-2xl shrink-0">
            {/* BANNER DE STATUS ATS */}
            <div className="flex flex-wrap items-center justify-between pb-4 border-b border-white/10 gap-2">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-3 h-3 rounded-full animate-pulse ${
                    isAtsOnBattery ? "bg-primary shadow-[0_0_10px_#4edea3]" : "bg-secondary shadow-[0_0_10px_#ffb95f]"
                  }`}
                />
                <span
                  className={`font-mono text-xs lg:text-sm font-bold tracking-wide uppercase ${
                    isAtsOnBattery ? "text-primary" : "text-secondary"
                  }`}
                >
                  Fonte Ativa na Chave ATS:{" "}
                  {isAtsOnBattery ? "Posição B (Solar & Bateria EcoFlow)" : "Posição A (Rede Concessionária / Bypass)"}
                </span>
              </div>
              <div className="flex items-center gap-3 font-mono text-xs text-outline">
                <span>
                  Tempo de Chaveamento: <strong className="text-on-surface">—</strong> (Zero Flicker)
                </span>
                <span className="text-white/20">|</span>
                <span className="text-primary">Proteção Ativa</span>
              </div>
            </div>

            {/* DIAGRAMA SINÓPTICO DE 4 NÓS CONECTADOS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-5 relative">
              {/* NÓ 1: PAINÉIS PV */}
              <div className="relative bg-black/70 border border-secondary/40 rounded-[16px] p-4 text-center flex flex-col items-center justify-center shadow-[0_0_20px_rgba(255,185,95,0.15)]">
                <div className="w-10 h-10 rounded-[12px] bg-secondary/10 border border-secondary/30 flex items-center justify-center text-secondary mb-2">
                  <Sun className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="font-mono text-xs font-semibold text-on-surface-variant uppercase">Painéis PV</div>
                <div className="font-mono text-xl font-black text-secondary mt-1">{solarWatts !== null ? `${solarWatts} W` : "—"}</div>
                <div className="font-mono text-label-caps text-outline mt-0.5">4x Painéis 300W</div>

                <div className="hidden lg:flex absolute -right-3 top-1/2 -translate-y-1/2 z-10 w-6 h-6 rounded-full bg-black border border-secondary/50 text-secondary items-center justify-center text-xs font-bold">
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </div>
              </div>

              {/* NÓ 2: ECOFLOW BMS */}
              <div className="relative bg-black/70 border border-primary/50 rounded-[16px] p-4 text-center flex flex-col items-center justify-center shadow-[0_0_20px_rgba(78,222,163,0.2)]">
                <div className="w-10 h-10 rounded-[12px] bg-primary/15 border border-primary/40 flex items-center justify-center text-primary mb-2">
                  <BatteryCharging className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="font-mono text-xs font-semibold text-on-surface-variant uppercase">EcoFlow BMS</div>
                <div className="font-mono text-xl font-black text-primary mt-1">
                  {batteryPct !== null ? `${batteryPct}% SOC` : "—"}
                </div>
                <div className="font-mono text-label-caps text-primary/80 mt-0.5">
                  {netWatts !== null ? (netWatts >= 0 ? `Absorvendo +${netWatts} W` : `Fornecendo ${Math.abs(netWatts)} W`) : "—"}
                </div>

                <div className="hidden lg:flex absolute -right-3 top-1/2 -translate-y-1/2 z-10 w-6 h-6 rounded-full bg-black border border-white/20 text-outline items-center justify-center text-xs font-bold">
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </div>
              </div>

              {/* NÓ 3: CHAVE ATS */}
              <div
                className={`relative bg-black/70 border rounded-[16px] p-4 text-center flex flex-col items-center justify-center ${
                  isAtsOnBattery
                    ? "border-primary/40 shadow-[0_0_20px_rgba(78,222,163,0.15)]"
                    : "border-secondary/40 shadow-[0_0_20px_rgba(255,185,95,0.15)]"
                }`}
              >
                <div className="w-10 h-10 rounded-[12px] bg-secondary/10 border border-secondary/30 flex items-center justify-center text-secondary mb-2">
                  <Zap className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="font-mono text-xs font-semibold text-on-surface-variant uppercase">Chave ATS</div>
                <div
                  className={`font-mono text-lg font-bold mt-1 ${
                    isAtsOnBattery ? "text-primary" : "text-secondary"
                  }`}
                >
                  {isAtsOnBattery ? "Saída Solar" : "Rede Elétrica (220V)"}
                </div>
                <div className="font-mono text-label-caps text-outline mt-0.5">
                  {isAtsOnBattery ? "Inversor Ativo (Tomzn 63A)" : "Bypass Ativo (Tomzn 63A)"}
                </div>

                <div className="hidden lg:flex absolute -right-3 top-1/2 -translate-y-1/2 z-10 w-6 h-6 rounded-full bg-black border border-tertiary/50 text-tertiary items-center justify-center text-xs font-bold">
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </div>
              </div>

              {/* NÓ 4: RESIDÊNCIA (CARGAS) */}
              <div className="relative bg-black/70 border border-tertiary/40 rounded-[16px] p-4 text-center flex flex-col items-center justify-center shadow-[0_0_20px_rgba(76,215,246,0.15)]">
                <div className="w-10 h-10 rounded-[12px] bg-tertiary/10 border border-tertiary/30 flex items-center justify-center text-tertiary mb-2">
                  <Home className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="font-mono text-xs font-semibold text-on-surface-variant uppercase">Residência</div>
                <div className="font-mono text-xl font-black text-tertiary mt-1">{loadWatts !== null ? `${loadWatts} W` : "—"}</div>
                <div className="font-mono text-label-caps text-outline mt-0.5">
                  {loadWatts === null ? "—" : loadWatts > 0 ? "Fornecendo Carga AC" : "Cargas em Standby"}
                </div>
              </div>
            </div>
          </footer>
        </div>

        {/* ==============================================================
            EXTRAS DO WIP SEM REGIÃO NO MOCK (Opção 2 — após o mock)
            ============================================================== */}
        <div className="w-full px-4 lg:px-6 pb-4 lg:pb-6">
          <div className="flex flex-wrap items-center gap-3">
            <BatteryHealthWidget compact={true} />
            <TariffStatusBadge compact={true} />
            <WeatherWidget compact={true} />
            <ConnectionStatusIndicator
              status={connectionStatus}
              onReconnect={reconnect}
              showLabelOnMobile={true}
              className="border-white/10 bg-black/60"
            />
          </div>
        </div>
      </div>
    </>
  );
}