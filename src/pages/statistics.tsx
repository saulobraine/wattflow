import React, { useEffect, useState } from "react";
import { Layout } from "../components/Layout";
import { useVisibilityPolling } from "../hooks/useVisibilityPolling";
import { useLiveTelemetry } from "../hooks/useLiveTelemetry";
import { ReportExportModal } from "../components/ReportExportModal";
import { PaybackAmortizationChart } from "../components/PaybackAmortizationChart";
import { AtsHealthWidget } from "../components/AtsHealthWidget";
import { formatCurrency } from "../utils/currencyFormatter";
import {
  Sun,
  Zap,
  TrendingUp,
  TrendingDown,
  BatteryCharging,
  RefreshCw,
  Clock,
  ArrowUpRight,
  ArrowDownRight,
  BarChart3,
  Calendar,
  Activity,
  Gauge,
  Scale,
  ArrowLeftRight,
  ShieldCheck,
  RotateCcw,
  DollarSign,
  Timer,
  Wallet,
  CloudSun,
  Thermometer,
  Flame,
  CloudRain,
  Layers,
  Download,
  Printer,
  FileSpreadsheet,
  Cpu,
  History,
} from "lucide-react";
import type {
  StatisticsRange,
  StatisticsHistoryResponse,
  StatisticsHistoryPoint,
  TodayVsYesterdayPoint,
  StatisticsHistoryComparison,
} from "../domain/services/AggregationEngine";
import type {
  FinancialSavingsMetrics,
  AutonomyEstimateMetrics,
  SolarForecastMetrics,
  BmsAnalyticsMetrics,
  SolarExpectationLevel,
  TariffPeriod,
  ApplianceSimulationMetrics,
} from "./api/statistics";

export interface AtsHealthData {
  lifespanCycles: number;
  currentCycles: number;
  remainingCycles: number;
  healthPercentage: number;
  estimatedYearsRemaining: number;
  dailyRate: number;
  atsLastSwitchedAt: string | null;
  status: "EXCELLENT" | "GOOD" | "ATTENTION" | "CRITICAL";
  isProratedEstimate?: boolean;
}

interface SolarChartPoint {
  time: string;
  watts: number;
  outputWatts: number;
  netWatts: number;
  battery: number;
}

interface StatisticsData {
  currentWatts: number;
  currentOutputWatts: number;
  netWatts: number;
  peakWatts: number;
  averageWatts: number;
  averageOutputWatts: number;
  estimatedEnergyWattHours: number;
  estimatedEnergyKwh: number;
  estimatedConsumedWattHours: number;
  estimatedConsumedKwh: number;
  netEnergyWattHours: number;
  netEnergyKwh: number;
  totalReadingsCount: number;
  chartPoints: SolarChartPoint[];
  recentLogs: Array<{
    id: string;
    batteryPercentage: number;
    solarInputWatts: number;
    outputWatts: number;
    actionTriggered: string;
    executionDetails: string | null;
    executedAt: string;
  }>;
  atsHealth?: AtsHealthData;
  financialSavings?: FinancialSavingsMetrics;
  autonomyEstimate?: AutonomyEstimateMetrics;
  solarForecast?: SolarForecastMetrics;
  bmsAnalytics?: BmsAnalyticsMetrics;
  applianceSimulation?: ApplianceSimulationMetrics;
}

export default function StatisticsPage() {
  const { telemetry: liveTelemetry } = useLiveTelemetry();
  const [data, setData] = useState<StatisticsData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hoveredPoint, setHoveredPoint] = useState<SolarChartPoint | null>(null);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [payback, setPayback] = useState<{
    isConfigured: boolean;
    annualProjectedSavingsBrl: number;
  } | null>(null);

  // Estados do Histórico Multitemporal & Análise Avançada
  const [selectedRange, setSelectedRange] = useState<StatisticsRange>("24h");
  const [historyData, setHistoryData] = useState<StatisticsHistoryResponse | null>(null);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [hoveredHistPoint, setHoveredHistPoint] = useState<StatisticsHistoryPoint | null>(null);
  const [hoveredCompPoint, setHoveredCompPoint] = useState<{
    today?: TodayVsYesterdayPoint;
    yesterday?: TodayVsYesterdayPoint;
    time: string;
  } | null>(null);

  const fetchHistory = async (range: StatisticsRange) => {
    setIsHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await fetch(`/api/statistics/history?range=${range}&t=${Date.now()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (res.ok && json.range) {
        setHistoryData(json);
      } else {
        setHistoryError(json.message || "Não foi possível carregar o histórico multitemporal.");
      }
    } catch (err) {
      console.error("Erro ao carregar histórico multitemporal:", err);
      setHistoryError("Falha de conexão ao carregar o histórico multitemporal.");
    } finally {
      setIsHistoryLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory(selectedRange);
  }, [selectedRange]);

  const fetchStatistics = async () => {
    try {
      const response = await fetch(`/api/statistics?t=${Date.now()}`, {
        cache: "no-store",
      });
      const json = await response.json();
      if (json.success && json.data) {
        setData(json.data);
        setLastSyncAt(Date.now());
      }
    } catch (error) {
      console.error("Erro ao carregar estatísticas:", error);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchStatistics();
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/finance/payback?t=${Date.now()}`, { cache: "no-store" });
        const json = await res.json();
        if (!cancelled && res.ok && json.success && json.data) {
          setPayback(json.data);
        }
      } catch (error) {
        console.error("Erro ao carregar payback:", error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useVisibilityPolling({
    pollingIntervalMs: 2000,
    onPoll: fetchStatistics,
  });

  const handleRefresh = () => {
    setIsRefreshing(true);
    fetchStatistics();
  };

  const rawMaxGen = Math.max(
    ...(data?.chartPoints.map((point) => point.watts) || [0]),
    data?.currentWatts ?? 0,
    0
  );
  const rawMaxOut = Math.max(
    ...(data?.chartPoints.map((point) => point.outputWatts) || [0]),
    data?.currentOutputWatts ?? 0,
    0
  );
  const rawMaxNet = Math.max(
    ...(data?.chartPoints.map((point) => Math.abs(point.netWatts)) || [0]),
    Math.abs(data?.netWatts ?? 0),
    0
  );
  const rawMaxWatts = Math.max(rawMaxGen, rawMaxOut, rawMaxNet);

  const calculateScaleMax = (maxVal: number) => {
    if (maxVal <= 0) return 100;
    const withHeadroom = maxVal * 1.25;
    if (withHeadroom <= 100) return 100;
    if (withHeadroom <= 200) return 200;
    if (withHeadroom <= 400) return 400;
    if (withHeadroom <= 600) return 600;
    if (withHeadroom <= 800) return 800;
    if (withHeadroom <= 1000) return 1000;
    if (withHeadroom <= 1500) return 1500;
    return Math.ceil(withHeadroom / 500) * 500;
  };

  const scaleMaxWatts = calculateScaleMax(rawMaxWatts);
  const scaleMidWatts = Math.round(scaleMaxWatts / 2);

  const hasReadings = (data?.totalReadingsCount ?? 0) > 0;
  const liveSolarWatts = hasReadings
    ? liveTelemetry?.solarInputWatts ?? data?.currentWatts ?? null
    : null;
  const liveOutputWatts = hasReadings
    ? liveTelemetry?.outputWatts ?? data?.currentOutputWatts ?? null
    : null;
  const liveNetWatts =
    liveSolarWatts !== null && liveOutputWatts !== null
      ? liveSolarWatts - liveOutputWatts
      : hasReadings
      ? data?.netWatts ?? null
      : null;

  const isInstantNetPositive = liveNetWatts !== null && liveNetWatts >= 0;
  const atsHealth = data?.atsHealth;

  // Helper: valor + unidade; ausente => estado honesto "—" (nunca 0 fabricado).
  const fmtUnit = (v: number | null | undefined, unit: string, digits?: number): string =>
    v === null || v === undefined ? "—" : `${digits != null ? v.toFixed(digits) : v} ${unit}`;

  // Helper: moeda; ausente => "—" (nunca R$ 0,00 fabricado para campo não calculado).
  const fmtCurrency = (v: number | null | undefined, symbol?: string): string =>
    v === null || v === undefined ? "—" : formatCurrency(v, symbol);

  // Helper: KPIs derivados de leituras só são reais quando há leituras persistidas;
  // sem leituras o backend devolve 0 default (não é leitura real) => trata como ausente.
  const reading = (v: number | null | undefined): number | null =>
    hasReadings ? v ?? null : null;

  const getSolarExpectationBadge = (level: SolarExpectationLevel | null | undefined) => {
    switch (level) {
      case "SOLAR_EXCELLENT":
        return {
          label: "Sol Pleno",
          classes: "bg-secondary/20 text-secondary border-secondary/40",
          icon: Sun,
        };
      case "SOLAR_GOOD":
        return {
          label: "Sol Parcial / Bom",
          classes: "bg-tertiary/20 text-tertiary border-tertiary/40",
          icon: CloudSun,
        };
      case "SOLAR_MODERATE":
        return {
          label: "Sol Moderado",
          classes: "bg-primary/20 text-primary border-primary/40",
          icon: CloudSun,
        };
      case "SOLAR_POOR":
      default:
        return {
          label: "Nublado / Chuva",
          classes: "bg-surface-container text-on-surface-variant border-outline-variant/40",
          icon: CloudRain,
        };
    }
  };

  const getBmsThermalTheme = (tempCelsius: number | null | undefined) => {
    if (tempCelsius === null || tempCelsius === undefined) {
      return {
        text: "text-primary",
        bg: "bg-primary",
        badge: "bg-primary/80 text-primary border-primary/70 shadow-primary/40",
        label: "Hardware EMS Ativo / Proteção Térmica Integrada",
      };
    }
    if (tempCelsius < 38) {
      return {
        text: "text-primary",
        bg: "bg-primary",
        badge: "bg-primary/80 text-primary border-primary/60",
        label: "Normal / Fria",
      };
    }
    if (tempCelsius <= 45) {
      return {
        text: "text-secondary",
        bg: "bg-secondary",
        badge: "bg-secondary/80 text-secondary border-secondary/60",
        label: "Aquecimento Moderado",
      };
    }
    return {
      text: "text-error",
      bg: "bg-error",
      badge: "bg-error/80 text-error border-error/60",
      label: "Alerta Térmico Crítico",
    };
  };

  const getTariffPeriodBadge = (
    period?: TariffPeriod,
    rate?: number,
    isDynamicActive?: boolean
  ) => {
    if (!isDynamicActive) {
      return {
        label: "Tarifa Convencional",
        classes: "bg-surface-container text-on-surface-variant border-outline-variant/40",
        dot: "bg-on-surface-variant",
        desc: "Tarifa fixa única",
      };
    }
    switch (period) {
      case "PEAK":
        return {
          label: `Ponta (R$ ${rate?.toFixed(2) ?? "--"})`,
          classes: "bg-error/20 text-error border-error/40 animate-pulse",
          dot: "bg-error",
          desc: "Horário mais caro — prioridade máxima solar/bateria",
        };
      case "INTERMEDIATE":
        return {
          label: `Intermediário (R$ ${rate?.toFixed(2) ?? "--"})`,
          classes: "bg-secondary/20 text-secondary border-secondary/40",
          dot: "bg-secondary",
          desc: "Tarifa moderada pré/pós ponta",
        };
      case "OFF_PEAK":
      default:
        return {
          label: `Fora de Ponta (R$ ${rate?.toFixed(2) ?? "--"})`,
          classes: "bg-primary/20 text-primary border-primary/40",
          dot: "bg-primary",
          desc: "Tarifa reduzida",
        };
    }
  };

  // Mini sparkline data-driven (viewBox 200x40) usada nos cards de Potência Instantânea.
  const buildSparkline = (values: number[], width = 200, height = 40) => {
    const safe = values.filter((v) => Number.isFinite(v));
    if (safe.length < 2) return { line: "", area: "" };
    const max = Math.max(...safe.map((v) => Math.abs(v)), 1);
    const step = width / (safe.length - 1);
    const points = safe.map((v, i) => {
      const x = i * step;
      const y = height - 2 - (Math.max(0, Math.abs(v)) / max) * (height - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const line = `M${points.join(" L")}`;
    return { line, area: `${line} L${width},${height} L0,${height} Z` };
  };

  const syncAgoSeconds = lastSyncAt ? Math.max(0, Math.round((Date.now() - lastSyncAt) / 1000)) : null;

  return (
    <Layout>
      <div className="flex flex-col w-full -mt-4 sm:-mt-6 space-y-space-lg pb-space-xl">
        {/* Top Level Telemetry Header & Industrial Toolbar */}
        <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md pt-space-sm pb-space-xs">
          <div className="space-y-space-xs">
            <div className="flex items-center gap-space-sm">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[2px] bg-surface-container-high text-primary font-label-caps text-label-caps tracking-wider uppercase">
                <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
                ECOFLOW ATS MATRIX
              </span>
              <span className="font-label-caps text-label-caps text-outline">SYS.ID: WF-9940-LFP</span>
            </div>
            <h1 className="font-headline-xl text-headline-xl text-on-surface tracking-tight font-bold">
              Balanço Energético EcoFlow{" "}
              <span className="font-body-md text-body-md font-normal text-on-surface-variant">
                (Últimos 30 Minutos)
              </span>
            </h1>
            <p className="font-body-md text-body-md text-on-surface-variant max-w-3xl">
              Análise histórica consolidada, rendimento fotovoltaico e curva de consumo em tempo real com algoritmo de ATS dinâmico.
            </p>
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center gap-space-sm shrink-0">
            <div className="hidden sm:flex flex-col items-end pr-space-sm">
              <span className="font-label-caps text-label-caps text-outline uppercase tracking-wider">
                Última sincronização
              </span>
              <span className="font-telemetry-md text-telemetry-md text-primary font-semibold flex items-center gap-1">
                <History className="w-3.5 h-3.5" aria-hidden="true" />
                {syncAgoSeconds === null ? "aguardando" : `há ${syncAgoSeconds}s`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsReportModalOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[4px] bg-surface-container-high text-on-surface hover:bg-surface-container-highest transition-colors font-body-sm text-body-sm font-medium shadow-sm cursor-pointer"
            >
              <Download className="w-4 h-4 text-tertiary" aria-hidden="true" />
              Exportar Relatório
            </button>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing || isLoading}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-[4px] bg-primary text-on-primary hover:bg-primary-fixed-dim transition-all shadow-md font-body-sm text-body-sm font-semibold active:scale-95 disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? "animate-spin" : ""}`} aria-hidden="true" />
              Atualizar
            </button>
          </div>
        </section>

        {/* SEÇÃO 1: Potência Instantânea (Ao Vivo) */}
        <section className="space-y-space-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-space-sm">
              <Activity className="w-5 h-5 text-primary" aria-hidden="true" />
              <h2 className="font-headline-md text-headline-md text-on-surface font-semibold tracking-tight">
                Potência Instantânea (Ao Vivo)
              </h2>
            </div>
            <span className="font-label-caps text-label-caps px-2 py-0.5 rounded-[2px] bg-surface-container-high text-tertiary uppercase tracking-widest font-mono">
              TELEMETRIA {liveTelemetry ? "SSE" : "2s"}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-space-md">
            {/* Card 1: Geração Solar PV */}
            {(() => {
              const spark = buildSparkline((data?.chartPoints ?? []).map((p) => p.watts));
              const avg = data?.averageWatts ?? 0;
              const delta =
                avg > 0 && liveSolarWatts !== null ? ((liveSolarWatts - avg) / avg) * 100 : null;
              return (
                <div className="animate-card stagger-2 rounded-[8px] bg-surface-container-low p-space-lg flex flex-col justify-between shadow-sm relative overflow-hidden group hover:bg-surface-container transition-colors">
                  <div className="absolute -right-8 -bottom-8 w-32 h-32 bg-secondary/5 rounded-full blur-2xl pointer-events-none" />
                  <div>
                    <div className="flex items-center justify-between mb-space-sm">
                      <span className="font-label-caps text-label-caps text-outline uppercase tracking-wider flex items-center gap-1.5">
                        <Sun className="w-4 h-4 text-secondary" aria-hidden="true" />
                        Geração Solar PV
                      </span>
                      <span
                        className={`font-label-caps text-label-caps px-2 py-0.5 rounded-[2px] uppercase font-bold tracking-wider ${
                          liveSolarWatts !== null && liveSolarWatts > 0 ? "bg-primary/10 text-primary" : "bg-surface-container-high text-outline"
                        }`}
                      >
                        {liveSolarWatts === null ? "SEM LEITURA" : liveSolarWatts > 0 ? "GERANDO" : "STANDBY"}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2 mb-space-sm">
                      <span className="font-telemetry-xl text-telemetry-xl font-bold text-on-surface tracking-tight">
                        {liveSolarWatts ?? "—"}
                      </span>
                      <span className="font-telemetry-md text-telemetry-md text-outline font-semibold">W</span>
                      <span className="font-caption text-caption text-primary flex items-center ml-auto font-mono">
                        {delta === null ? (
                          "—"
                        ) : (
                          <>
                            {delta >= 0 ? (
                              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            {delta >= 0 ? "+" : ""}
                            {delta.toFixed(1)}%
                          </>
                        )}
                      </span>
                    </div>
                    <div className="w-full h-8 mb-space-sm">
                      {spark.line ? (
                        <svg
                          className="w-full h-full text-secondary"
                          fill="none"
                          preserveAspectRatio="none"
                          viewBox="0 0 200 40"
                          aria-hidden="true"
                        >
                          <path
                            d={spark.line}
                            stroke="currentColor"
                            strokeLinecap="round"
                            strokeWidth="2"
                            vectorEffect="non-scaling-stroke"
                          />
                          <path d={spark.area} fill="currentColor" fillOpacity="0.12" />
                        </svg>
                      ) : (
                        <div className="w-full h-full rounded-[2px] bg-surface-container-lowest/60" />
                      )}
                    </div>
                  </div>
                  <div className="pt-space-xs flex flex-col gap-0.5 bg-surface-container-lowest/50 -mx-space-lg -mb-space-lg p-space-md rounded-b-[8px]">
                    <div className="flex items-center justify-between font-label-caps text-label-caps text-on-surface-variant font-mono">
                      <span>Média do ciclo: {fmtUnit(reading(data?.averageWatts), "W")}</span>
                      <span className="text-secondary font-semibold">PICO {fmtUnit(reading(data?.peakWatts), "W")}</span>
                    </div>
                    <span className="font-caption text-caption text-outline">
                      {liveSolarWatts === null
                        ? "Sem leitura instantânea."
                        : liveSolarWatts > 0
                        ? "Entrada fotovoltaica captando energia ao vivo."
                        : "Sem radiação solar direta no momento."}
                    </span>
                  </div>
                </div>
              );
            })()}

            {/* Card 2: Consumo em Tempo Real */}
            {(() => {
              const spark = buildSparkline((data?.chartPoints ?? []).map((p) => p.outputWatts));
              return (
                <div className="animate-card stagger-3 rounded-[8px] bg-surface-container-low p-space-lg flex flex-col justify-between shadow-sm relative overflow-hidden group hover:bg-surface-container transition-colors">
                  <div className="absolute -right-8 -bottom-8 w-32 h-32 bg-tertiary/5 rounded-full blur-2xl pointer-events-none" />
                  <div>
                    <div className="flex items-center justify-between mb-space-sm">
                      <span className="font-label-caps text-label-caps text-outline uppercase tracking-wider flex items-center gap-1.5">
                        <Zap className="w-4 h-4 text-tertiary" aria-hidden="true" />
                        Consumo em Tempo Real
                      </span>
                      <span
                        className={`font-label-caps text-label-caps px-2 py-0.5 rounded-[2px] uppercase font-bold tracking-wider ${
                          liveOutputWatts !== null && liveOutputWatts > 0
                            ? "bg-tertiary-container/20 text-tertiary"
                            : "bg-surface-container-high text-outline"
                        }`}
                      >
                        {liveOutputWatts === null ? "SEM LEITURA" : liveOutputWatts > 0 ? "EM CARGA" : "SEM CARGA"}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2 mb-space-sm">
                      <span className="font-telemetry-xl text-telemetry-xl font-bold text-on-surface tracking-tight">
                        {liveOutputWatts ?? "—"}
                      </span>
                      <span className="font-telemetry-md text-telemetry-md text-outline font-semibold">W</span>
                      <span className="font-caption text-caption text-tertiary flex items-center ml-auto font-mono">
                        {liveOutputWatts === null ? "—" : liveOutputWatts > 0 ? "EM CARGA" : "ESTÁVEL"}
                      </span>
                    </div>
                    <div className="w-full h-8 mb-space-sm">
                      {spark.line ? (
                        <svg
                          className="w-full h-full text-tertiary"
                          fill="none"
                          preserveAspectRatio="none"
                          viewBox="0 0 200 40"
                          aria-hidden="true"
                        >
                          <path
                            d={spark.line}
                            stroke="currentColor"
                            strokeLinecap="round"
                            strokeWidth="2"
                            vectorEffect="non-scaling-stroke"
                          />
                          <path d={spark.area} fill="currentColor" fillOpacity="0.1" />
                        </svg>
                      ) : (
                        <div className="w-full h-full rounded-[2px] bg-surface-container-lowest/60" />
                      )}
                    </div>
                  </div>
                  <div className="pt-space-xs flex flex-col gap-0.5 bg-surface-container-lowest/50 -mx-space-lg -mb-space-lg p-space-md rounded-b-[8px]">
                    <div className="flex items-center justify-between font-label-caps text-label-caps text-on-surface-variant font-mono">
                      <span>Média do ciclo: {fmtUnit(reading(data?.averageOutputWatts), "W")}</span>
                      <span className="text-tertiary font-semibold">
                        Total: {fmtUnit(reading(data?.estimatedConsumedKwh), "kWh", 2)}
                      </span>
                    </div>
                    <span className="font-caption text-caption text-outline">
                      Potência entregue pelas saídas AC e DC em tempo real.
                    </span>
                  </div>
                </div>
              );
            })()}

            {/* Card 3: Balanço Instantâneo */}
            {(() => {
              const spark = buildSparkline((data?.chartPoints ?? []).map((p) => p.netWatts));
              return (
                <div className="animate-card stagger-4 rounded-[8px] bg-surface-container-low p-space-lg flex flex-col justify-between shadow-sm relative overflow-hidden group hover:bg-surface-container transition-colors">
                  <div className="absolute -right-8 -bottom-8 w-32 h-32 bg-primary/10 rounded-full blur-2xl pointer-events-none" />
                  <div>
                    <div className="flex items-center justify-between mb-space-sm">
                      <span className="font-label-caps text-label-caps text-outline uppercase tracking-wider flex items-center gap-1.5">
                        {isInstantNetPositive ? (
                          <TrendingUp className="w-4 h-4 text-primary" aria-hidden="true" />
                        ) : (
                          <TrendingDown className="w-4 h-4 text-secondary" aria-hidden="true" />
                        )}
                        Balanço Instantâneo
                      </span>
                      <span
                        className={`font-label-caps text-label-caps px-2 py-0.5 rounded-[2px] uppercase font-bold tracking-wider ${
                          liveNetWatts === null
                            ? "bg-surface-container-high text-outline"
                            : liveNetWatts > 0
                            ? "bg-primary-container text-on-primary-container"
                            : liveNetWatts < 0
                            ? "bg-secondary-container/30 text-secondary"
                            : "bg-surface-container-high text-outline"
                        }`}
                      >
                        {liveNetWatts === null ? "SEM LEITURA" : liveNetWatts > 0 ? "SUPERÁVIT" : liveNetWatts < 0 ? "DÉFICIT" : "EQUILÍBRIO"}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2 mb-space-sm">
                      <span
                        className={`font-telemetry-xl text-telemetry-xl font-bold tracking-tight ${
                          isInstantNetPositive ? "text-primary" : "text-secondary"
                        }`}
                      >
                        {liveNetWatts === null ? "—" : liveNetWatts > 0 ? `+${liveNetWatts}` : liveNetWatts}
                      </span>
                      <span
                        className={`font-telemetry-md text-telemetry-md font-semibold ${
                          isInstantNetPositive ? "text-primary" : "text-secondary"
                        }`}
                      >
                        W
                      </span>
                      <span className="font-caption text-caption text-primary flex items-center ml-auto font-mono">
                        {liveNetWatts === null ? "—" : liveNetWatts >= 0 ? "FLUXO ATIVO" : "EM DESCARGA"}
                      </span>
                    </div>
                    <div className="w-full h-8 mb-space-sm flex items-center px-2 bg-surface-container-lowest rounded-[2px]">
                      <div className="w-full flex items-center justify-between gap-1 text-[11px] font-mono text-outline">
                        <span className="flex items-center gap-1 text-secondary font-medium">
                          <span className="h-1.5 w-1.5 rounded-full bg-secondary" /> PV
                        </span>
                        <div className="flex-1 flex items-center justify-center overflow-hidden px-2">
                          {spark.line ? (
                            <svg
                              className="w-full h-4 text-primary"
                              fill="none"
                              preserveAspectRatio="none"
                              viewBox="0 0 200 40"
                              aria-hidden="true"
                            >
                              <path
                                d={spark.line}
                                stroke="currentColor"
                                strokeLinecap="round"
                                strokeWidth="2"
                                vectorEffect="non-scaling-stroke"
                              />
                            </svg>
                          ) : (
                            <span className="text-primary font-bold tracking-widest animate-pulse">————▶</span>
                          )}
                        </div>
                        <span className="flex items-center gap-1 text-primary font-medium">
                          <span className="h-1.5 w-1.5 rounded-full bg-primary" /> Delta Pro
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="pt-space-xs flex flex-col gap-0.5 bg-surface-container-lowest/50 -mx-space-lg -mb-space-lg p-space-md rounded-b-[8px]">
                    <div className="flex items-center justify-between font-label-caps text-label-caps text-on-surface-variant font-mono">
                      <span>
                        Recarga Líquida:{" "}
                        {liveNetWatts === null ? (
                          "—"
                        ) : (
                          <>
                            {liveNetWatts > 0 ? "+" : ""}
                            {liveNetWatts} W
                          </>
                        )}
                      </span>
                      <span className="text-primary font-semibold">ATS: MODO ILHA</span>
                    </div>
                    <span className="font-caption text-caption text-outline">
                      {liveNetWatts === null
                        ? "Sem leitura de balanço no momento."
                        : liveNetWatts > 0
                        ? "Geração supera o consumo; excedente absorvido pela bateria."
                        : liveNetWatts < 0
                        ? "Consumo maior que a geração; bateria fornecendo energia."
                        : "Geração e consumo em equilíbrio instantâneo."}
                    </span>
                  </div>
                </div>
              );
            })()}
          </div>
        </section>

        {/* SEÇÃO 2: Gasto & Balanço Energético Acumulado */}
        <section className="space-y-space-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-space-sm">
              <Calendar className="w-5 h-5 text-secondary" aria-hidden="true" />
              <h2 className="font-headline-md text-headline-md text-on-surface font-semibold tracking-tight">
                Gasto &amp; Balanço Energético Acumulado{" "}
                <span className="font-body-md text-body-md text-outline font-normal">(Hoje 00h às 23h59)</span>
              </h2>
            </div>
            <span className="font-label-caps text-label-caps text-outline uppercase font-mono hidden sm:inline">
              INTEGRAÇÃO DE ENERGIA DIÁRIA
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-space-md">
            {/* Card 1: Energia Solar Gerada */}
            {(() => {
              const solarKwh = data?.estimatedEnergyKwh ?? 0;
              const consumedKwh = data?.estimatedConsumedKwh ?? 0;
              const maxKwh = Math.max(solarKwh, consumedKwh, 0.001);
              return (
                <div className="animate-card stagger-4 rounded-[8px] bg-surface-container-low p-space-lg flex flex-col justify-between shadow-sm relative overflow-hidden">
                  <div>
                    <div className="flex items-center justify-between mb-space-xs">
                      <span className="font-label-caps text-label-caps text-outline uppercase tracking-wider">
                        Energia Solar Gerada
                      </span>
                      <Sun className="w-5 h-5 text-secondary" aria-hidden="true" />
                    </div>
                    <div className="flex items-baseline gap-2 mb-space-xs">
                      <span className="font-telemetry-xl text-telemetry-xl font-bold text-on-surface tracking-tight">
                        {hasReadings && data?.estimatedEnergyKwh != null ? solarKwh.toFixed(3) : "—"}
                      </span>
                      <span className="font-telemetry-md text-telemetry-md text-outline font-semibold">kWh</span>
                      <span className="font-caption text-caption text-outline ml-auto font-mono">
                        ({fmtUnit(reading(data?.estimatedEnergyWattHours), "Wh")})
                      </span>
                    </div>
                    <div className="w-full bg-surface-container-lowest h-1.5 rounded-full overflow-hidden my-space-sm">
                      <div
                        className="bg-secondary h-full rounded-full transition-all duration-700"
                        style={{ width: `${Math.max(4, Math.min(100, (solarKwh / maxKwh) * 100))}%` }}
                      />
                    </div>
                  </div>
                  <p className="font-body-sm text-body-sm text-on-surface-variant font-mono">
                    Pico solar: <strong className="text-on-surface">{fmtUnit(reading(data?.peakWatts), "W")}</strong> • energia limpa
                    captada no ciclo
                  </p>
                </div>
              );
            })()}

            {/* Card 2: Energia Consumida */}
            {(() => {
              const solarKwh = data?.estimatedEnergyKwh ?? 0;
              const consumedKwh = data?.estimatedConsumedKwh ?? 0;
              const maxKwh = Math.max(solarKwh, consumedKwh, 0.001);
              return (
                <div className="animate-card stagger-5 rounded-[8px] bg-surface-container-low p-space-lg flex flex-col justify-between shadow-sm relative overflow-hidden">
                  <div>
                    <div className="flex items-center justify-between mb-space-xs">
                      <span className="font-label-caps text-label-caps text-outline uppercase tracking-wider">
                        Energia Consumida
                      </span>
                      <Zap className="w-5 h-5 text-tertiary" aria-hidden="true" />
                    </div>
                    <div className="flex items-baseline gap-2 mb-space-xs">
                      <span className="font-telemetry-xl text-telemetry-xl font-bold text-on-surface tracking-tight">
                        {hasReadings && data?.estimatedConsumedKwh != null ? consumedKwh.toFixed(3) : "—"}
                      </span>
                      <span className="font-telemetry-md text-telemetry-md text-outline font-semibold">kWh</span>
                      <span className="font-caption text-caption text-outline ml-auto font-mono">
                        ({fmtUnit(reading(data?.estimatedConsumedWattHours), "Wh")})
                      </span>
                    </div>
                    <div className="w-full bg-surface-container-lowest h-1.5 rounded-full overflow-hidden my-space-sm">
                      <div
                        className="bg-tertiary h-full rounded-full transition-all duration-700"
                        style={{ width: `${Math.max(4, Math.min(100, (consumedKwh / maxKwh) * 100))}%` }}
                      />
                    </div>
                  </div>
                  <p className="font-body-sm text-body-sm text-on-surface-variant font-mono">
                    Consumo base: <strong className="text-on-surface">{fmtUnit(reading(data?.averageOutputWatts), "W")} médios</strong> •
                    ATS operando em modo Ilha
                  </p>
                </div>
              );
            })()}

            {/* Card 3: Saldo Líquido Diário */}
            {(() => {
              const solarKwh = data?.estimatedEnergyKwh ?? 0;
              const consumedKwh = data?.estimatedConsumedKwh ?? 0;
              const netKwh = data?.netEnergyKwh ?? 0;
              const autossuficiencia =
                hasReadings && data?.estimatedConsumedKwh != null && data.estimatedConsumedKwh > 0
                  ? (solarKwh / consumedKwh) * 100
                  : null;
              return (
                <div className="animate-card stagger-6 rounded-[8px] bg-surface-container-low p-space-lg flex flex-col justify-between shadow-sm relative overflow-hidden">
                  <div>
                    <div className="flex items-center justify-between mb-space-xs">
                      <span className="font-label-caps text-label-caps text-primary uppercase tracking-wider font-semibold">
                        Saldo Líquido Diário
                      </span>
                      <Wallet className="w-5 h-5 text-primary" aria-hidden="true" />
                    </div>
                    <div className="flex items-baseline gap-2 mb-space-xs">
                      <span className="font-telemetry-xl text-telemetry-xl font-bold text-primary tracking-tight">
                        {hasReadings && data?.netEnergyKwh != null
                          ? netKwh > 0
                            ? `+${netKwh.toFixed(3)}`
                            : netKwh.toFixed(3)
                          : "—"}
                      </span>
                      <span className="font-telemetry-md text-telemetry-md text-primary font-semibold">kWh</span>
                      <span className="font-caption text-caption text-primary ml-auto font-mono font-bold">
                        {hasReadings && data?.netEnergyWattHours != null ? (
                          <>
                            {data.netEnergyWattHours > 0 ? "+" : ""}
                            {data.netEnergyWattHours} Wh
                          </>
                        ) : (
                          "—"
                        )}
                      </span>
                    </div>
                    <div className="w-full bg-surface-container-lowest h-1.5 rounded-full overflow-hidden my-space-sm">
                      <div className="bg-primary h-full rounded-full transition-all duration-700" style={{ width: "100%" }} />
                    </div>
                  </div>
                  <p className="font-body-sm text-body-sm text-on-surface-variant font-mono flex items-center justify-between">
                    <span>Injetado na bateria EcoFlow</span>
                    <span className="text-primary font-bold">
                      Autossuficiência: {autossuficiencia === null ? "—" : `${autossuficiencia.toFixed(1)}%`}
                    </span>
                  </p>
                </div>
              );
            })()}
          </div>
        </section>

        {/* SEÇÃO 3: Economia Financeira Real (Panorama) */}
        {data?.financialSavings && hasReadings && (
          <section
            aria-label="Economia Financeira Real"
            className="animate-card stagger-4 rounded-[8px] bg-surface-container-low p-space-lg shadow-sm relative overflow-hidden"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md pb-space-sm">
              <div className="space-y-space-xs">
                <div className="flex flex-wrap items-center gap-space-sm">
                  {(() => {
                    const tariff = getTariffPeriodBadge(
                      data.financialSavings.currentTariffPeriod,
                      data.financialSavings.currentTariffRate,
                      data.financialSavings.isDynamicTariffActive
                    );
                    return (
                      <span className="font-label-caps text-label-caps px-2 py-0.5 rounded-[2px] bg-surface-container-high text-primary uppercase font-mono font-bold">
                        {tariff.label.toUpperCase()} •{" "}
                        {formatCurrency(
                          data.financialSavings.currentTariffRate ?? data.financialSavings.energyCostPerKwh,
                          data.financialSavings.currencySymbol
                        )}
                        /kWh
                      </span>
                    );
                  })()}
                  <span
                    title={
                      data.autonomyEstimate?.formattedRuntime
                        ? `Autonomia estimada: ${data.autonomyEstimate.formattedRuntime}`
                        : undefined
                    }
                    className="font-label-caps text-label-caps px-2 py-0.5 rounded-[2px] bg-surface-container-high text-secondary uppercase font-mono"
                  >
                    {data.autonomyEstimate?.isRecharging ? "CARGA SOLAR ATIVA" : "DESCARGA ATIVA"}
                    {data.autonomyEstimate?.formattedRuntime && (
                      <span className="sr-only">
                        {" "}
                        — autonomia estimada: {data.autonomyEstimate.formattedRuntime}
                      </span>
                    )}
                  </span>
                  <span className="font-label-caps text-label-caps text-outline uppercase font-mono">BANDEIRA VERDE</span>
                </div>
                <h3 className="font-headline-md text-headline-md text-on-surface font-bold tracking-tight">
                  Economia Financeira Real (Solar &amp; Armazenamento LFP)
                </h3>
              </div>
              <div className="flex items-center gap-space-md bg-surface-container-lowest/70 px-space-md py-space-sm rounded-[4px] shrink-0">
                <div>
                  <span className="font-label-caps text-label-caps text-outline uppercase">Acumulado do Mês</span>
                  <div className="font-telemetry-lg text-telemetry-lg font-bold text-on-surface">
                    {formatCurrency(data.financialSavings.monthSavings, data.financialSavings.currencySymbol)}{" "}
                    <span className="font-body-sm text-body-sm font-normal text-outline">
                      ({data.financialSavings.monthKwh.toFixed(1)} kWh compensados)
                    </span>
                  </div>
                  <span className="font-caption text-caption text-outline font-mono">
                    Total: {formatCurrency(data.financialSavings.totalSavings, data.financialSavings.currencySymbol)} (
                    {data.financialSavings.totalKwh.toFixed(1)} kWh)
                  </span>
                </div>
                <DollarSign className="w-7 h-7 text-primary" aria-hidden="true" />
              </div>
            </div>

            {/* Valor principal + destaques de distribuição */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-md mt-space-md pt-space-xs items-center">
              <div className="lg:col-span-4 bg-surface-container-lowest p-space-md rounded-[4px] flex flex-col justify-center">
                <span className="font-label-caps text-label-caps text-outline uppercase tracking-wider mb-1">
                  Impacto Financeiro Diário
                </span>
                <div className="flex items-baseline gap-2">
                  <span className="font-telemetry-xl text-telemetry-xl font-bold text-primary">
                    {formatCurrency(data.financialSavings.todaySavings, data.financialSavings.currencySymbol)}
                  </span>
                  <span className="font-body-md text-body-md text-on-surface">economizados hoje</span>
                </div>
                <span className="font-caption text-caption text-primary flex items-center gap-1 mt-1 font-mono">
                  <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                  {data.financialSavings.todayKwh.toFixed(2)} kWh compensados no dia
                </span>
              </div>
              <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-space-sm">
                <div className="bg-surface-container-lowest/40 p-space-sm rounded-[4px]">
                  <div className="flex items-center gap-1.5 text-secondary font-label-caps text-label-caps uppercase mb-1">
                    <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                    Pico Evitado
                  </div>
                  <span className="font-telemetry-md text-telemetry-md font-semibold text-on-surface">
                    {fmtCurrency(data.financialSavings.peakSavingsToday, data.financialSavings.currencySymbol)}
                  </span>
                  <p className="font-caption text-caption text-outline mt-0.5">
                    Transferência ATS no horário de alta demanda
                  </p>
                </div>
                <div className="bg-surface-container-lowest/40 p-space-sm rounded-[4px]">
                  <div className="flex items-center gap-1.5 text-tertiary font-label-caps text-label-caps uppercase mb-1">
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    Fora de Ponta
                  </div>
                  <span className="font-telemetry-md text-telemetry-md font-semibold text-on-surface">
                    {fmtCurrency(data.financialSavings.offPeakSavingsToday, data.financialSavings.currencySymbol)}
                  </span>
                  <p className="font-caption text-caption text-outline mt-0.5">
                    Geração solar direta e autoconsumo no ciclo
                  </p>
                </div>
                <div className="bg-surface-container-lowest/40 p-space-sm rounded-[4px]">
                  <div className="flex items-center gap-1.5 text-primary font-label-caps text-label-caps uppercase mb-1">
                    <BatteryCharging className="w-3.5 h-3.5" aria-hidden="true" />
                    Período Vigente
                  </div>
                  <span className="font-telemetry-md text-telemetry-md font-semibold text-on-surface">
                    {data.financialSavings.isDynamicTariffActive
                      ? data.financialSavings.currentTariffPeriod === "PEAK"
                        ? "Ponta"
                        : data.financialSavings.currentTariffPeriod === "INTERMEDIATE"
                        ? "Intermediário"
                        : "Fora de Ponta"
                      : "Convencional"}
                  </span>
                  <p className="font-caption text-caption text-outline mt-0.5">
                    {formatCurrency(
                      data.financialSavings.currentTariffRate ?? data.financialSavings.energyCostPerKwh,
                      data.financialSavings.currencySymbol
                    )}{" "}
                    / kWh aplicados agora
                  </p>
                </div>
              </div>
            </div>
          </section>
        )}


        {/* SEÇÃO 4: Curva Multitemporal Interativa (Geração vs Consumo) */}
        <section
          aria-label="Histórico Multitemporal e Curva Sobreposta"
          className="animate-card stagger-6 rounded-[8px] bg-surface-container-low p-space-lg shadow-sm space-y-space-md"
        >
          {/* Cabeçalho: diagnóstico + abas de período */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md">
            <div className="space-y-space-xs">
              <span className="font-label-caps text-label-caps text-outline uppercase tracking-wider font-mono">
                DIAGNÓSTICO HORÁRIO DE POTÊNCIA
              </span>
              <h3 className="font-headline-md text-headline-md text-on-surface font-bold tracking-tight">
                Curva Multitemporal: Geração Solar vs Cargas Críticas
              </h3>
            </div>

            <div className="flex items-center gap-2 self-start lg:self-auto max-w-full">
              <div className="flex items-center p-1 rounded-[4px] bg-surface-container-lowest overflow-x-auto max-w-full no-print">
                {(
                  [
                    { id: "today-vs-yesterday", label: "Hoje vs Ontem" },
                    { id: "24h", label: "Hoje 00h-23h59" },
                    { id: "7d", label: "7 Dias" },
                    { id: "30d", label: "30 Dias" },
                    { id: "year", label: "Anual" },
                  ] as const
                ).map((tab) => {
                  const isActive = selectedRange === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setSelectedRange(tab.id);
                        setHoveredHistPoint(null);
                        setHoveredCompPoint(null);
                      }}
                      className={`px-3 py-1 font-body-sm text-body-sm whitespace-nowrap rounded-[2px] transition-colors cursor-pointer ${
                        isActive
                          ? "bg-primary text-on-primary font-semibold shadow-sm"
                          : "text-outline hover:text-on-surface"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="p-1.5 rounded-[2px] text-outline hover:text-on-surface transition-colors no-print shrink-0 cursor-pointer"
                aria-label="Imprimir relatório executivo ou salvar como PDF"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Legenda das séries + KPI pills */}
          <div className="flex flex-wrap items-center justify-between gap-space-sm pt-space-xs pb-space-xs bg-surface-container-lowest/50 p-space-sm rounded-[4px]">
            <div className="flex flex-wrap items-center gap-space-md">
              <div className="flex items-center gap-2">
                <span className="h-2 w-4 rounded-full bg-primary inline-block" />
                <span className="font-label-caps text-label-caps text-on-surface font-mono">Geração Solar PV (W)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-2 w-4 rounded-full bg-tertiary inline-block" />
                <span className="font-label-caps text-label-caps text-on-surface font-mono">Consumo Cargas (W)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-0.5 w-4 bg-secondary inline-block border-t border-dashed border-secondary" />
                <span className="font-label-caps text-label-caps text-on-surface font-mono">Balanço Líquido (W)</span>
              </div>
            </div>
            <div className="flex items-center gap-2 font-mono text-label-caps">
              <span className="px-2 py-0.5 rounded-[2px] bg-surface-container-high text-secondary">
                Pico: {hasReadings ? fmtUnit(historyData?.summary?.peakSolarWatts ?? reading(data?.peakWatts), "W") : "—"}
              </span>
              <span className="px-2 py-0.5 rounded-[2px] bg-surface-container-high text-tertiary">
                Média: {fmtUnit(reading(data?.averageOutputWatts), "W")}
              </span>
              <span className="px-2 py-0.5 rounded-[2px] bg-surface-container-high text-primary">
                Eficiência:{" "}
                {hasReadings && historyData?.summary?.gridAvoidancePercentage != null
                  ? `${historyData.summary.gridAvoidancePercentage.toFixed(1)}%`
                  : "—"}
              </span>
            </div>
          </div>

          {isHistoryLoading && (
            <span className="text-caption font-mono text-primary flex items-center gap-1.5 animate-pulse">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              Atualizando série...
            </span>
          )}

          {/* Canvas do gráfico conforme o modo selecionado */}
          {!hasReadings ? (
            <div className="py-16 text-center text-outline text-body-sm">
              Sem dados no período
            </div>
          ) : (
          <div className={`transition-opacity duration-300 ${isHistoryLoading ? "opacity-40" : "opacity-100"}`}>
            {historyError ? (
              <div className="py-12 px-4 text-center rounded-[4px] bg-surface-container-lowest border border-error/40 space-y-3">
                <div className="text-body-md text-error">{historyError}</div>
                <button
                  type="button"
                  onClick={() => fetchHistory(selectedRange)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-[4px] bg-surface-container-high border border-outline-variant/30 font-body-sm text-body-sm font-semibold text-on-surface hover:text-primary hover:border-primary/50 transition-all cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Tentar Novamente
                </button>
              </div>
            ) : isHistoryLoading && !historyData ? (
              <div className="py-16 text-center text-outline text-body-sm flex flex-col items-center justify-center gap-2">
                <RefreshCw className="w-5 h-5 animate-spin text-primary" aria-hidden="true" />
                <span>Carregando dados do histórico...</span>
              </div>
            ) : selectedRange === "today-vs-yesterday" ? (
              /* ===== MODO A: HOJE vs ONTEM ===== */
              !historyData?.comparison ? (
                <div className="py-16 text-center text-outline text-body-sm">
                  Carregando dados comparativos de Hoje vs Ontem...
                </div>
              ) : (
                <div className="space-y-space-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm bg-surface-container-lowest/70 p-space-sm rounded-[4px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-caption text-caption font-mono text-outline">Eficiência Fotovoltaica Comparativa:</span>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[2px] font-label-caps text-label-caps font-bold border ${
                          historyData.comparison.divergencePercentage >= 0
                            ? "bg-primary/15 text-primary border-primary/30"
                            : "bg-secondary/15 text-secondary border-secondary/30"
                        }`}
                      >
                        {historyData.comparison.divergencePercentage >= 0 ? (
                          <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <TrendingDown className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {historyData.comparison.divergencePercentage >= 0 ? "+" : ""}
                        {historyData.comparison.divergencePercentage.toFixed(1)}% vs ontem
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 font-caption text-caption font-mono">
                      <div className="flex items-center gap-1.5">
                        <span className="w-4 h-1 bg-primary rounded-full" />
                        <span className="text-on-surface font-bold">
                          Hoje ({historyData.comparison.todayTotalKwh.toFixed(2)} kWh)
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="w-4 h-1 border-t-2 border-dashed border-outline" />
                        <span className="text-outline">
                          Ontem ({historyData.comparison.yesterdayTotalKwh.toFixed(2)} kWh)
                        </span>
                      </div>
                    </div>
                  </div>

                  {(() => {
                    const comp = historyData.comparison;
                    const todayPts = comp.todayPoints;
                    const yesterdayPts = comp.yesterdayPoints;
                    const totalDaySlots = 96;
                    const maxPtsCount = Math.max(todayPts.length, yesterdayPts.length, totalDaySlots);

                    const maxWatts = Math.max(
                      comp.todayPeakWatts,
                      comp.yesterdayPeakWatts,
                      ...todayPts.map((p) => p.solarWatts),
                      ...yesterdayPts.map((p) => p.solarWatts),
                      100
                    );
                    const scaleMax = calculateScaleMax(maxWatts);
                    const scaleMid = Math.round(scaleMax / 2);

                    const svgW = 1000;
                    const svgH = 220;
                    const padX = 35;
                    const padTop = 20;
                    const padBottom = 25;
                    const chartW = svgW - padX * 2;
                    const chartH = svgH - padTop - padBottom;
                    const yZero = svgH - padBottom;

                    const getTodayX = (i: number) => padX + (i / (totalDaySlots - 1)) * chartW;
                    const getYesterdayX = (i: number, total: number) =>
                      padX + (total > 1 ? (i / (total - 1)) * chartW : chartW / 2);
                    const getY = (watts: number) => {
                      const clamped = Math.max(0, Math.min(watts, scaleMax));
                      return yZero - (clamped / scaleMax) * chartH;
                    };

                    const todayPath = todayPts
                      .map((p, i) => `${i === 0 ? "M" : "L"} ${getTodayX(i).toFixed(1)} ${getY(p.solarWatts).toFixed(1)}`)
                      .join(" ");
                    const todayArea =
                      todayPts.length > 0
                        ? `${todayPath} L ${getTodayX(todayPts.length - 1).toFixed(1)} ${yZero} L ${getTodayX(0).toFixed(1)} ${yZero} Z`
                        : "";
                    const yesterdayPath = yesterdayPts
                      .map((p, i) => `${i === 0 ? "M" : "L"} ${getYesterdayX(i, yesterdayPts.length).toFixed(1)} ${getY(p.solarWatts).toFixed(1)}`)
                      .join(" ");

                    return (
                      <div className="relative h-52 sm:h-64 w-full pt-6 pb-2 px-1 overflow-x-clip">
                        <div className="absolute inset-x-1 inset-y-0 pt-6 pb-6 pointer-events-none flex flex-col justify-between z-0">
                          <div className="w-full flex items-center justify-between border-b border-dashed border-outline-variant/40">
                            <span className="font-caption text-caption font-mono text-outline select-none -translate-y-2">
                              {scaleMax} W
                            </span>
                          </div>
                          <div className="w-full flex items-center justify-between border-b border-dashed border-outline-variant/30">
                            <span className="font-caption text-caption font-mono text-outline select-none -translate-y-2">
                              {scaleMid} W
                            </span>
                          </div>
                          <div className="w-full flex items-center justify-between border-b border-outline-variant/60">
                            <span className="font-caption text-caption font-mono text-outline select-none -translate-y-2">0 W</span>
                          </div>
                        </div>

                        <svg
                          viewBox={`0 0 ${svgW} ${svgH}`}
                          preserveAspectRatio="none"
                          className="w-full h-full relative z-10"
                        >
                          <defs>
                            <linearGradient id="todaySolarGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#10b981" stopOpacity="0.32" />
                              <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                            </linearGradient>
                          </defs>
                          <path d={todayArea} fill="url(#todaySolarGrad)" />
                          <path
                            d={yesterdayPath}
                            fill="none"
                            stroke="#86948a"
                            strokeWidth="2"
                            strokeDasharray="5 4"
                            vectorEffect="non-scaling-stroke"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <path
                            d={todayPath}
                            fill="none"
                            stroke="#10b981"
                            strokeWidth="2.5"
                            vectorEffect="non-scaling-stroke"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          {todayPts.map((p, i) => (
                            <circle
                              key={i}
                              cx={getTodayX(i)}
                              cy={getY(p.solarWatts)}
                              r={3}
                              fill="#10b981"
                              stroke="#090f14"
                              strokeWidth="1.5"
                              vectorEffect="non-scaling-stroke"
                            />
                          ))}
                        </svg>

                        <div className="history-chart-points absolute inset-0 pt-6 pb-6 px-1 flex items-stretch justify-between z-20">
                          {Array.from({ length: maxPtsCount }).map((_, idx) => {
                            const ptToday = todayPts[idx];
                            const ptYesterday = yesterdayPts[idx];
                            const time =
                              ptToday?.time ||
                              ptYesterday?.time ||
                              `${Math.floor((idx * 15) / 60)
                                .toString()
                                .padStart(2, "0")}:${((idx * 15) % 60).toString().padStart(2, "0")}`;
                            const diff =
                              ptToday !== undefined ? ptToday.solarWatts - (ptYesterday?.solarWatts ?? 0) : null;
                            const isSelected =
                              hoveredCompPoint?.today === ptToday && hoveredCompPoint?.yesterday === ptYesterday;

                            return (
                              <div
                                key={idx}
                                onMouseEnter={() =>
                                  setHoveredCompPoint({ today: ptToday, yesterday: ptYesterday, time })
                                }
                                onMouseLeave={() => setHoveredCompPoint(null)}
                                onTouchStart={() =>
                                  setHoveredCompPoint({ today: ptToday, yesterday: ptYesterday, time })
                                }
                                onPointerDown={() =>
                                  setHoveredCompPoint({ today: ptToday, yesterday: ptYesterday, time })
                                }
                                className="history-chart-point flex-1 min-w-0 h-full relative cursor-pointer group flex items-start justify-center"
                              >
                                <div
                                  className={`history-chart-tooltip transition-all duration-150 pointer-events-none absolute -top-12 z-30 bg-surface-container-lowest/95 border border-outline-variant text-on-surface px-3 py-1.5 rounded-[2px] font-caption text-caption font-mono whitespace-normal sm:whitespace-nowrap max-w-[280px] sm:max-w-none shadow-2xl flex items-center gap-2 ${
                                    isSelected ? "opacity-100 scale-100" : "opacity-0 group-hover:opacity-100 scale-95"
                                  } ${
                                    idx < maxPtsCount * 0.3
                                      ? "left-0"
                                      : idx > maxPtsCount * 0.7
                                      ? "right-0"
                                      : "left-1/2 -translate-x-1/2"
                                  }`}
                                >
                                  <span className="text-outline">{time}:</span>
                                  {ptToday !== undefined ? (
                                    <>
                                      <span className="font-bold text-primary">Hoje: {ptToday.solarWatts}W</span>
                                      <span className="text-outline-variant">•</span>
                                      <span className="font-bold text-on-surface-variant">
                                        Ontem: {ptYesterday?.solarWatts != null ? `${ptYesterday.solarWatts}W` : "—"}
                                      </span>
                                      {diff !== null && (
                                        <>
                                          <span className="text-outline-variant">•</span>
                                          <span className={diff >= 0 ? "text-primary font-bold" : "text-secondary font-bold"}>
                                            {diff >= 0 ? `+${diff}W` : `${diff}W`}
                                          </span>
                                        </>
                                      )}
                                    </>
                                  ) : (
                                    <>
                                      <span className="text-outline">Hoje: Aguardando leitura</span>
                                      <span className="text-outline-variant">•</span>
                                      <span className="font-bold text-on-surface-variant">
                                        Ontem: {ptYesterday?.solarWatts != null ? `${ptYesterday.solarWatts}W` : "—"}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  <div className="flex justify-between items-center font-caption text-caption font-mono text-outline px-3 pt-2 border-t border-outline-variant/30">
                    <span>00:00 (Madrugada)</span>
                    <span className="text-outline hidden sm:inline">12:00 (Zênite Solar)</span>
                    <span>23:59 (Noite)</span>
                  </div>
                </div>
              )
            ) : /* ===== MODO B: SÉRIES TEMPORAIS AGREGADAS ===== */
            !historyData?.points || historyData.points.length === 0 ? (
              <div className="py-16 text-center text-outline text-body-sm">
                Nenhuma leitura consolidada disponível para este período.
              </div>
            ) : (
              <div className="space-y-space-sm">
                {(() => {
                  const pts = historyData.points;
                  const ptsCount = pts.length;
                  const maxVal = Math.max(
                    ...pts.map((p) => Math.max(p.solarWatts, p.outputWatts, Math.abs(p.netWatts))),
                    100
                  );
                  const scaleMax = calculateScaleMax(maxVal);
                  const scaleMid = Math.round(scaleMax / 2);

                  const svgW = 1000;
                  const svgH = 220;
                  const padX = 35;
                  const padTop = 20;
                  const padBottom = 25;
                  const chartW = svgW - padX * 2;
                  const chartH = svgH - padTop - padBottom;
                  const yZero = svgH - padBottom;

                  const getX = (i: number) =>
                    padX + (ptsCount > 1 ? (i / (ptsCount - 1)) * chartW : chartW / 2);
                  const getY = (watts: number) => {
                    const clamped = Math.max(0, Math.min(watts, scaleMax));
                    return yZero - (clamped / scaleMax) * chartH;
                  };

                  const solarPath = pts
                    .map((p, i) => `${i === 0 ? "M" : "L"} ${getX(i).toFixed(1)} ${getY(p.solarWatts).toFixed(1)}`)
                    .join(" ");
                  const solarArea =
                    pts.length > 0
                      ? `${solarPath} L ${getX(ptsCount - 1).toFixed(1)} ${yZero} L ${getX(0).toFixed(1)} ${yZero} Z`
                      : "";
                  const outputPath = pts
                    .map((p, i) => `${i === 0 ? "M" : "L"} ${getX(i).toFixed(1)} ${getY(p.outputWatts).toFixed(1)}`)
                    .join(" ");
                  const netPath = pts
                    .map((p, i) => `${i === 0 ? "M" : "L"} ${getX(i).toFixed(1)} ${getY(Math.max(0, p.netWatts)).toFixed(1)}`)
                    .join(" ");

                  // Marcador de pico solar e ponto "live" (última leitura)
                  let peakIdx = 0;
                  pts.forEach((p, i) => {
                    if (p.solarWatts > pts[peakIdx].solarWatts) peakIdx = i;
                  });
                  const lastIdx = ptsCount - 1;

                  return (
                    <>
                      <div className="relative h-52 sm:h-64 w-full pt-6 pb-2 px-1 overflow-x-clip">
                        <div className="absolute inset-x-1 inset-y-0 pt-6 pb-6 pointer-events-none flex flex-col justify-between z-0">
                          <div className="w-full flex items-center justify-between border-b border-dashed border-outline-variant/40">
                            <span className="font-caption text-caption font-mono text-outline select-none -translate-y-2">
                              {scaleMax} W
                            </span>
                          </div>
                          <div className="w-full flex items-center justify-between border-b border-dashed border-outline-variant/30">
                            <span className="font-caption text-caption font-mono text-outline select-none -translate-y-2">
                              {scaleMid} W
                            </span>
                          </div>
                          <div className="w-full flex items-center justify-between border-b border-outline-variant/60">
                            <span className="font-caption text-caption font-mono text-outline select-none -translate-y-2">0 W</span>
                          </div>
                        </div>

                        <svg
                          viewBox={`0 0 ${svgW} ${svgH}`}
                          preserveAspectRatio="none"
                          className="w-full h-full relative z-10"
                        >
                          <defs>
                            <linearGradient id="histSolarGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#10b981" stopOpacity="0.32" />
                              <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                            </linearGradient>
                          </defs>
                          <path d={solarArea} fill="url(#histSolarGrad)" />
                          <path
                            d={solarPath}
                            fill="none"
                            stroke="#10b981"
                            strokeWidth="2.5"
                            vectorEffect="non-scaling-stroke"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <path
                            d={outputPath}
                            fill="none"
                            stroke="#4cd7f6"
                            strokeWidth="2"
                            vectorEffect="non-scaling-stroke"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <path
                            d={netPath}
                            fill="none"
                            stroke="#ffb95f"
                            strokeWidth="1.75"
                            strokeDasharray="4 3"
                            vectorEffect="non-scaling-stroke"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          {/* Marcação do pico solar */}
                          <line
                            x1={getX(peakIdx)}
                            x2={getX(peakIdx)}
                            y1={getY(pts[peakIdx].solarWatts)}
                            y2={yZero}
                            stroke="#10b981"
                            strokeDasharray="2 2"
                            strokeOpacity="0.5"
                            vectorEffect="non-scaling-stroke"
                          />
                          <circle
                            cx={getX(peakIdx)}
                            cy={getY(pts[peakIdx].solarWatts)}
                            r={4.5}
                            fill="#10b981"
                            stroke="#090f14"
                            strokeWidth="2"
                            vectorEffect="non-scaling-stroke"
                          />
                          {/* Ponto live (última leitura) */}
                          <circle
                            cx={getX(lastIdx)}
                            cy={getY(pts[lastIdx].outputWatts)}
                            r={4}
                            fill="#4edea3"
                            vectorEffect="non-scaling-stroke"
                          />
                        </svg>

                        <div className="history-chart-points absolute inset-0 pt-6 pb-6 px-1 flex items-stretch justify-between z-20">
                          {pts.map((point, i) => {
                            const isSelected = hoveredHistPoint === point;
                            return (
                              <div
                                key={i}
                                onMouseEnter={() => setHoveredHistPoint(point)}
                                onMouseLeave={() => setHoveredHistPoint(null)}
                                onTouchStart={() => setHoveredHistPoint(point)}
                                onPointerDown={() => setHoveredHistPoint(point)}
                                className="history-chart-point flex-1 min-w-0 h-full relative cursor-pointer group flex items-start justify-center"
                              >
                                <div
                                  className={`history-chart-tooltip transition-all duration-150 pointer-events-none absolute -top-12 z-30 bg-surface-container-lowest/95 border border-outline-variant text-on-surface px-3 py-1.5 rounded-[2px] font-caption text-caption font-mono whitespace-normal sm:whitespace-nowrap max-w-[280px] sm:max-w-none shadow-2xl flex items-center gap-2 ${
                                    isSelected ? "opacity-100 scale-100" : "opacity-0 group-hover:opacity-100 scale-95"
                                  } ${
                                    i < ptsCount * 0.3
                                      ? "left-0"
                                      : i > ptsCount * 0.7
                                      ? "right-0"
                                      : "left-1/2 -translate-x-1/2"
                                  }`}
                                >
                                  <span className="text-outline">{point.label}:</span>
                                  <span className="font-bold text-primary">{point.solarWatts}W Sol</span>
                                  <span className="text-outline-variant">•</span>
                                  <span className="font-bold text-tertiary">{point.outputWatts}W Uso</span>
                                  <span className="text-outline-variant">•</span>
                                  <span
                                    className={point.netWatts >= 0 ? "text-primary font-bold" : "text-secondary font-bold"}
                                  >
                                    {point.netWatts > 0 ? `+${point.netWatts}` : point.netWatts}W Bal
                                  </span>
                                  <span className="text-outline-variant">•</span>
                                  <span className="text-primary">
                                    {point.batteryPercentage != null ? `${point.batteryPercentage}%` : "—"}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex justify-between items-center font-caption text-caption font-mono text-outline px-3 pt-2 border-t border-outline-variant/30">
                        <span>{pts[0]?.label || "Início"}</span>
                        <span className="text-outline hidden sm:inline">Período consolidado</span>
                        <span>{pts[lastIdx]?.label || "Fim"}</span>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}
          </div>
          )}

          {/* Insights sub-footer */}
          {(() => {
            const sf = data?.solarForecast;
            const ats = data?.atsHealth;
            const bms = data?.bmsAnalytics;
            const insights: Array<{ icon: React.ReactNode; text: string }> = [];

            if (sf?.irradianceKwhM2 != null) {
              insights.push({
                icon: <TrendingUp className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />,
                text: `Irradiância do período: ${sf.irradianceKwhM2.toFixed(2)} kWh/m²`,
              });
            } else if (sf?.expectation) {
              insights.push({
                icon: <TrendingUp className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />,
                text: `Previsão solar: ${getSolarExpectationBadge(sf.expectation).label}`,
              });
            }

            if (hasReadings && ats) {
              insights.push({
                icon: <Activity className="w-3.5 h-3.5 text-tertiary shrink-0" aria-hidden="true" />,
                text: `Saúde do ATS: ${ats.healthPercentage.toFixed(0)}%`,
              });
            }

            if (hasReadings && bms?.sohPercentage != null) {
              insights.push({
                icon: <BatteryCharging className="w-3.5 h-3.5 text-secondary shrink-0" aria-hidden="true" />,
                text: `Saúde da bateria (SOH): ${bms.sohPercentage.toFixed(0)}%`,
              });
            } else if (bms?.thermalStatus) {
              const thermalLabel =
                bms.thermalStatus === "NORMAL"
                  ? "Normal"
                  : bms.thermalStatus === "WARM"
                  ? "Atenção"
                  : bms.thermalStatus === "HOT"
                  ? "Quente"
                  : "Crítico";
              insights.push({
                icon: <BatteryCharging className="w-3.5 h-3.5 text-secondary shrink-0" aria-hidden="true" />,
                text: `Térmica da bateria: ${thermalLabel}`,
              });
            }

            if (insights.length === 0) {
              return (
                <div className="pt-space-xs font-mono text-caption text-outline">
                  Sem dados suficientes para análise automática.
                </div>
              );
            }

            return (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-space-sm pt-space-xs font-mono text-caption text-outline">
                {insights.map((insight, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    {insight.icon}
                    {insight.text}
                  </div>
                ))}
              </div>
            );
          })()}
        </section>
        {/* Curva de Amortização & Payback Solar (Amortização do CAPEX e ROI) */}
        <PaybackAmortizationChart />


        {/* Rodapé Operacional do Painel de Amortização */}
        <div className="animate-card stagger-6 flex flex-col sm:flex-row items-center justify-between gap-space-sm pt-space-xs bg-surface-container-lowest/50 p-space-sm rounded-[4px] font-mono font-caption text-caption text-outline">
          <span>
            Cálculo ponderado por sazonalidade solar no hemisfério Sul e degradação celular LFP &lt; 0.5%/ano.
          </span>
          <span className="text-primary font-semibold">
            ECONOMIA ESTIMADA APÓS AMORTIZAÇÃO:{" "}
            {payback && payback.isConfigured
              ? `${payback.annualProjectedSavingsBrl > 0 ? "+" : ""}${formatCurrency(
                  payback.annualProjectedSavingsBrl
                )}/ano`
              : "—"}
          </span>
        </div>

          {/* Resumo executivo da janela (extra, fora do mock) */}
          {historyData?.summary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-space-sm">
              <div className="p-space-sm rounded-[4px] bg-surface-container-lowest/70">
                <span className="font-caption text-caption font-mono text-outline uppercase block">Geração Solar</span>
                <div className="font-telemetry-md text-telemetry-md font-bold font-mono text-secondary mt-0.5">
                  {hasReadings ? `${historyData.summary.totalSolarGeneratedKwh.toFixed(2)} kWh` : "—"}
                </div>
                <span className="font-caption text-caption text-outline font-mono">
                  Pico: {hasReadings ? `${historyData.summary.peakSolarWatts} W` : "—"}
                </span>
              </div>
              <div className="p-space-sm rounded-[4px] bg-surface-container-lowest/70">
                <span className="font-caption text-caption font-mono text-outline uppercase block">Consumo Residencial</span>
                <div className="font-telemetry-md text-telemetry-md font-bold font-mono text-tertiary mt-0.5">
                  {hasReadings ? `${historyData.summary.totalConsumedKwh.toFixed(2)} kWh` : "—"}
                </div>
                <span className="font-caption text-caption text-outline font-mono">
                  Pico: {hasReadings ? `${historyData.summary.peakOutputWatts} W` : "—"}
                </span>
              </div>
              <div className="p-space-sm rounded-[4px] bg-surface-container-lowest/70">
                <span className="font-caption text-caption font-mono text-outline uppercase block">Economia Estimada</span>
                <div className="font-telemetry-md text-telemetry-md font-bold font-mono text-primary mt-0.5">
                  {hasReadings ? `R$ ${historyData.summary.estimatedSavingsBrl.toFixed(2)}` : "—"}
                </div>
                <span className="font-caption text-caption text-outline font-mono">
                  {hasReadings
                    ? `Saldo: ${historyData.summary.netEnergyKwh >= 0 ? "+" : ""}${historyData.summary.netEnergyKwh.toFixed(2)} kWh`
                    : "—"}
                </span>
              </div>
              <div className="p-space-sm rounded-[4px] bg-surface-container-lowest/70">
                <span className="font-caption text-caption font-mono text-outline uppercase block">Cobertura Solar</span>
                <div className="font-telemetry-md text-telemetry-md font-bold font-mono text-primary mt-0.5">
                  {hasReadings ? `${historyData.summary.gridAvoidancePercentage.toFixed(1)}%` : "—"}
                </div>
                <span className="font-caption text-caption text-outline font-mono">
                  Bateria Média:{" "}
                  {hasReadings && historyData.summary.averageBatteryPercentage != null
                    ? `${historyData.summary.averageBatteryPercentage.toFixed(0)}%`
                    : "—"}
                </span>
              </div>
            </div>
          )}
        {/* 3. Saúde Operacional da ATS (Chave de Transferência Automática) */}
        <AtsHealthWidget initialData={atsHealth} />

        {/* 4. Painel Analítico: Previsão Solar Preditiva & Diagnóstico BMS (Etapa 2) */}
        <section
          aria-label="Painel Analítico de Previsão Solar e BMS"
          className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6"
        >
          {/* Card Analítico 1: Previsão Solar Preditiva & Histerese Adaptativa */}
          {data?.solarForecast && (
            <div className="animate-card stagger-5 interactive-card p-4 sm:p-6 rounded-[8px] bg-surface-container-low border border-outline-variant/30 shadow-xl space-y-5 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-outline-variant/30 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-[8px] bg-secondary/10 text-secondary shrink-0 border border-secondary/20">
                      <CloudSun className="w-5 h-5 animate-float" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="text-base sm:text-lg font-bold text-on-surface flex items-center gap-2">
                        Previsão Solar Preditiva
                      </h3>
                      <p className="text-xs text-on-surface-variant">
                        Irradiância Open-Meteo &amp; Modulação Adaptativa de Descarga
                      </p>
                    </div>
                  </div>

                  {(() => {
                    const badge = getSolarExpectationBadge(data.solarForecast?.expectation);
                    const BadgeIcon = badge.icon;
                    return (
                      <span className={`inline-flex items-center gap-1.5 text-xs font-mono font-bold px-3 py-1 rounded-full border shadow-sm ${badge.classes}`}>
                        <BadgeIcon className="w-3.5 h-3.5" aria-hidden="true" />
                        {badge.label}
                      </span>
                    );
                  })()}
                </div>

                {/* Banner de Destaque do Limiar */}
                <div className="p-4 rounded-[8px] bg-surface-container-lowest border border-outline-variant/30 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs uppercase font-semibold tracking-wider text-on-surface-variant">
                      Limiar de Corte Efetivo
                    </span>
                    <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded-full border ${
                      data.solarForecast.isAdaptiveActive
                        ? "bg-secondary text-secondary border-secondary/60"
                        : "bg-surface-container-low text-on-surface-variant border-outline-variant/30"
                    }`}>
                      {data.solarForecast.isAdaptiveActive ? "Adaptativo Ativo" : "Estático / Standby"}
                    </span>
                  </div>

                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl sm:text-3xl font-extrabold font-mono text-secondary">
                      ≤ {data.solarForecast.effectiveTurnOffThreshold}%
                    </span>
                    <span className="text-xs text-on-surface-variant">
                      (Corte padrão: 30%)
                    </span>
                  </div>

                  <p className="text-xs text-on-surface-variant leading-relaxed pt-1">
                    {data.solarForecast.forecastSummary}
                  </p>
                </div>

                {/* Grid das 3 Métricas Solares */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 text-xs">
                  <div className="p-3 rounded-[8px] bg-surface-container-lowest border border-outline-variant/30">
                    <span className="text-on-surface-variant block text-[11px]">Irradiância Prevista</span>
                    <span className="text-base sm:text-lg font-bold font-mono text-on-surface mt-0.5 block">
                      {data.solarForecast.radiationMj !== null ? `${data.solarForecast.radiationMj.toFixed(1)} MJ/m²` : "--"}
                    </span>
                  </div>

                  <div className="p-3 rounded-[8px] bg-surface-container-lowest border border-outline-variant/30">
                    <span className="text-on-surface-variant block text-[11px]">Horas de Sol Estimadas</span>
                    <span className="text-base sm:text-lg font-bold font-mono text-on-surface mt-0.5 block">
                      {data.solarForecast.sunshineDurationSeconds
                        ? `${(data.solarForecast.sunshineDurationSeconds / 3600).toFixed(1)} h`
                        : "--"}
                    </span>
                  </div>

                  <div className="p-3 rounded-[8px] bg-surface-container-lowest border border-outline-variant/30">
                    <span className="text-on-surface-variant block text-[11px]">Código Meteorológico</span>
                    <span className="text-base sm:text-lg font-bold font-mono text-on-surface mt-0.5 block">
                      WMO: {data.solarForecast.weatherCode ?? "--"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-outline-variant/30 flex items-center justify-between text-[11px] text-outline font-mono">
                <span>Open-Meteo Integration</span>
                <span>Atualização horária</span>
              </div>
            </div>
          )}

          {/* Card Analítico 2: Diagnóstico BMS & Segurança Térmica */}
          {data?.bmsAnalytics && (
            <div className="animate-card stagger-5 interactive-card p-4 sm:p-6 rounded-[8px] bg-surface-container-low border border-outline-variant/30 shadow-xl space-y-5 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-outline-variant/30 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-[8px] bg-error/10 text-error shrink-0 border border-error/20">
                      <Thermometer className="w-5 h-5 animate-float" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="text-base sm:text-lg font-bold text-on-surface flex items-center gap-2">
                        Diagnóstico BMS &amp; Segurança Térmica
                      </h3>
                      <p className="text-xs text-on-surface-variant">
                        Telemetria em tempo real das células LiFePO4 e proteção contra sobreaquecimento
                      </p>
                    </div>
                  </div>

                  {(() => {
                    const thermalTheme = getBmsThermalTheme(data.bmsAnalytics?.temperatureCelsius);
                    return (
                      <span className={`inline-flex items-center gap-1.5 text-xs font-mono font-bold px-3 py-1 rounded-full border shadow-sm ${thermalTheme.badge}`}>
                        <span className={`w-2 h-2 rounded-full ${thermalTheme.bg}`} />
                        {thermalTheme.label}
                      </span>
                    );
                  })()}
                </div>

                {/* Termômetro e Barra de Gradiente Térmico OU Card de Hardware EMS */}
                {data.bmsAnalytics.temperatureCelsius !== null ? (
                  <div className="p-4 rounded-[8px] bg-surface-container-lowest border border-outline-variant/30 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs uppercase font-semibold tracking-wider text-on-surface-variant flex items-center gap-1.5">
                        <Thermometer className="w-3.5 h-3.5 text-error" aria-hidden="true" />
                        Temperatura das Células
                      </span>
                      <span className="text-xs font-mono text-on-surface-variant">
                        Pico Histórico:{" "}
                        <strong className="text-on-surface">
                          {data.bmsAnalytics.maxRecordedTemp !== null
                            ? `${data.bmsAnalytics.maxRecordedTemp.toFixed(1)}°C`
                            : "--"}
                        </strong>
                      </span>
                    </div>

                    <div className="flex items-baseline gap-2">
                      <span className={`text-3xl sm:text-4xl font-extrabold font-mono tracking-tight ${
                        getBmsThermalTheme(data.bmsAnalytics.temperatureCelsius).text
                      }`}>
                        {`${data.bmsAnalytics.temperatureCelsius.toFixed(1)}°C`}
                      </span>
                      <span className="text-xs text-on-surface-variant font-mono">
                        (Alerta: {data.bmsAnalytics.thermalWarningThreshold}°C | Corte: {data.bmsAnalytics.thermalShutdownThreshold}°C)
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div
                        className="w-full bg-surface-container-low rounded-full h-3 p-0.5 border border-outline-variant/30 overflow-hidden"
                        role="progressbar"
                        aria-valuenow={data.bmsAnalytics.temperatureCelsius}
                        aria-valuemin={20}
                        aria-valuemax={60}
                        aria-label="Temperatura das células da bateria EcoFlow"
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-700 ease-out ${
                            data.bmsAnalytics.temperatureCelsius < 38
                              ? "bg-gradient-to-r from-primary to-primary"
                              : data.bmsAnalytics.temperatureCelsius <= 45
                              ? "bg-gradient-to-r from-primary via-secondary to-secondary"
                              : "bg-gradient-to-r from-secondary via-error to-red-600 animate-pulse"
                          }`}
                          style={{
                            width: `${Math.max(5, Math.min(100, (((data.bmsAnalytics.temperatureCelsius) - 20) / 40) * 100))}%`,
                          }}
                        />
                      </div>
                      <div className="flex justify-between text-[10px] font-mono text-outline">
                        <span>20°C (Fria)</span>
                        <span className="text-secondary/80">38°C (Atenção)</span>
                        <span className="text-error/80">50°C (Corte AC)</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-[8px] bg-surface-container-lowest border border-primary/50 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs uppercase font-semibold tracking-wider text-primary flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                        Hardware EMS Ativo / Proteção Térmica Integrada
                      </span>
                      <span className="text-[10px] font-mono text-primary bg-primary px-2 py-0.5 rounded-[2px] border border-primary/60">
                        EcoFlow River 2
                      </span>
                    </div>
                    <p className="text-xs text-on-surface-variant leading-relaxed">
                      O hardware EcoFlow gerencia a proteção térmica internamente no firmware do BMS (corte automático a &lt; 0°C e &gt; 45°C na carga, e &gt; 60°C na descarga). Células LiFePO4 protegidas ativamente pelo controlador embarcado.
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] font-mono text-on-surface-variant border-t border-surface-container-lowest">
                      <span>Subtemperatura Carga: &lt; 0°C</span>
                      <span>•</span>
                      <span>Sobretemperatura Carga: &gt; 45°C</span>
                      <span>•</span>
                      <span>Sobretemperatura Descarga: &gt; 60°C</span>
                    </div>
                  </div>
                )}

                {/* Grid com SOH %, Ciclos BMS e Tensão (Apenas Modelos com 100% de Compatibilidade Nativa) OU Painel Transparente */}
                {(!data.bmsAnalytics.isAnalyticalBms && data.bmsAnalytics.temperatureCelsius !== null) ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
                    <div className="p-3 sm:p-4 rounded-[8px] bg-surface-container-lowest border border-outline-variant/30 flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-on-surface-variant uppercase tracking-wider">
                          Saúde Química (SOH)
                        </span>
                        <Gauge className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                      </div>
                      <div className="flex items-center gap-2.5 my-2">
                        <div className="relative w-11 h-11 shrink-0 flex items-center justify-center">
                          <svg className="w-11 h-11 transform -rotate-90" viewBox="0 0 36 36">
                            <path
                              className="text-surface-container"
                              strokeWidth="3.5"
                              stroke="currentColor"
                              fill="none"
                              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                            />
                            <path
                              className="text-primary transition-all duration-700 ease-out"
                              strokeDasharray={`${data.bmsAnalytics.sohPercentage == null ? 0 : Math.max(0, Math.min(100, data.bmsAnalytics.sohPercentage))}, 100`}
                              strokeWidth="3.5"
                              strokeLinecap="round"
                              stroke="currentColor"
                              fill="none"
                              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                            />
                          </svg>
                          <span className="absolute text-[11px] font-bold font-mono text-on-surface">
                            {data.bmsAnalytics.sohPercentage ?? "--"}%
                          </span>
                        </div>
                        <div className="text-xs">
                          <span className="font-bold text-primary block">
                            {data.bmsAnalytics.sohPercentage == null
                              ? "Indisponível"
                              : data.bmsAnalytics.sohPercentage >= 90
                              ? "Excelente"
                              : "Degradação Leve"}
                          </span>
                          <span className="text-[10px] text-on-surface-variant">LiFePO4 Cells</span>
                        </div>
                      </div>
                      <span className="text-[10px] text-outline font-mono">Retenção de Carga</span>
                    </div>

                    <div className="p-3 sm:p-4 rounded-[8px] bg-surface-container-lowest border border-outline-variant/30 flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-on-surface-variant uppercase tracking-wider">
                          Ciclos BMS
                        </span>
                        <RefreshCw className="w-3.5 h-3.5 text-tertiary" aria-hidden="true" />
                      </div>
                      <div className="my-1.5">
                        <div className="text-xl sm:text-2xl font-extrabold font-mono text-on-surface flex items-baseline gap-1.5">
                          <span>
                            {data.bmsAnalytics.bmsCycles !== null ? data.bmsAnalytics.bmsCycles : "--"}
                          </span>
                        </div>
                        <span className="text-[11px] text-on-surface-variant font-mono">/ ~3.000 ciclos nominais</span>
                      </div>
                      <span className="text-[10px] text-outline font-mono">Contagem DOD</span>
                    </div>

                    <div className="p-3 sm:p-4 rounded-[8px] bg-surface-container-lowest border border-outline-variant/30 flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-on-surface-variant uppercase tracking-wider">
                          Tensão Barramento
                        </span>
                        <Zap className="w-3.5 h-3.5 text-secondary" aria-hidden="true" />
                      </div>
                      <div className="my-1.5">
                        <div className="text-xl sm:text-2xl font-extrabold font-mono text-secondary flex items-baseline gap-1.5">
                          <span>
                            {data.bmsAnalytics.voltageVolts !== null ? `${data.bmsAnalytics.voltageVolts.toFixed(1)} V` : "-- V"}
                          </span>
                        </div>
                        <span className="text-[11px] text-on-surface-variant font-mono">
                          Corrente: {data.bmsAnalytics.amperageAmps !== null ? `${data.bmsAnalytics.amperageAmps.toFixed(1)} A` : "-- A"}
                        </span>
                      </div>
                      <span className="text-[10px] text-outline font-mono">Barramento CC</span>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 sm:p-5 rounded-[8px] bg-surface-container-lowest border border-outline-variant/30 space-y-3">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 rounded-[4px] bg-tertiary/10 text-tertiary border border-tertiary/20">
                        <Cpu className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-on-surface">
                          Telemetria de Células &amp; BMS Integrada
                        </h4>
                        <p className="text-[11px] text-on-surface-variant">
                          Gerenciamento autônomo pelo controlador de fábrica da EcoFlow
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-on-surface-variant leading-relaxed">
                      Para esta estação portátil (família EcoFlow River 2), o balanceamento das células LiFePO4, a integridade química e a proteção térmica operam de forma autônoma pelo firmware embarcado de fábrica (sem expor as sondas de células na Open API para desenvolvedores). A telemetria aberta de células é nativa na linha DELTA.
                    </p>
                    <div className="p-3 rounded-[4px] bg-surface-container-low border border-outline-variant/30 text-[11px] text-on-surface-variant flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-on-surface-variant">
                        <ShieldCheck className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                        <span>Proteção e balanceamento ativo pelo firmware do hardware</span>
                      </span>
                      <span className="text-[10px] font-mono text-tertiary/90 bg-tertiary/50 px-2 py-0.5 rounded-[2px] border border-tertiary/40 self-start sm:self-auto">
                        Telemetria aberta de células: Linha DELTA
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-outline-variant/30 flex items-center justify-between text-[11px] text-outline font-mono">
                <span>EcoFlow BMS Protocol</span>
                <span>Proteção Ativa</span>
              </div>
            </div>
          )}
        </section>

        {/* 5. Painel Analítico de Cargas & Projeção de Autonomia (Etapa 4) */}
        {data?.applianceSimulation && (
          <section
            aria-label="Projeção Analítica de Cargas e Autonomia"
            className="animate-card stagger-5 interactive-card p-4 sm:p-6 rounded-[8px] bg-surface-container-low border border-outline-variant/30 shadow-xl space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-outline-variant/30 pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-[8px] bg-tertiary/10 text-tertiary shrink-0 border border-tertiary/20">
                  <Layers className="w-5 h-5 animate-float" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-on-surface flex items-center gap-2">
                    Projeção Analítica de Autonomia &amp; Perfil de Cargas
                  </h3>
                  <p className="text-xs text-on-surface-variant">
                    Balanço entre a telemetria medida em tempo real e a simulação de cargas ativas
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold px-3 py-1 rounded-full bg-tertiary/80 text-tertiary border border-tertiary/60 shadow-sm">
                  <BatteryCharging className="w-3.5 h-3.5 text-tertiary" aria-hidden="true" />
                  {data.applianceSimulation.activeAppliancesCount} / {data.applianceSimulation.totalAppliancesCount} Aparelhos Ativos
                </span>
              </div>
            </div>

            {/* Grid dos 4 Indicadores Analíticos */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {/* 1. Potência Simulada */}
              <div className="p-4 rounded-[8px] bg-surface-container-lowest border border-outline-variant/30/90 flex flex-col justify-between">
                <div>
                  <span className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-secondary" />
                    Demanda Simulada
                  </span>
                  <div className="text-2xl sm:text-3xl font-extrabold text-secondary font-mono tracking-tight mt-2">
                    {data.applianceSimulation.totalSimulatedWatts} W
                  </div>
                </div>
                <p className="text-[11px] text-outline mt-2 pt-2 border-t border-outline-variant/30 font-mono">
                  Soma das cargas ativas
                </p>
              </div>

              {/* 2. Autonomia Simulada */}
              <div className="p-4 rounded-[8px] bg-surface-container-lowest border border-outline-variant/30/90 flex flex-col justify-between">
                <div>
                  <span className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider flex items-center gap-1.5">
                    <Timer className="w-3.5 h-3.5 text-primary" />
                    Autonomia Simulada
                  </span>
                  <div className="text-2xl sm:text-3xl font-extrabold text-primary font-mono tracking-tight mt-2">
                    {data.applianceSimulation.formattedSimulatedRuntime}
                  </div>
                </div>
                <p className="text-[11px] text-outline mt-2 pt-2 border-t border-outline-variant/30 font-mono">
                  Duração estimada com as cargas
                </p>
              </div>

              {/* 3. Autonomia Real Medida */}
              <div className="p-4 rounded-[8px] bg-surface-container-lowest border border-outline-variant/30/90 flex flex-col justify-between">
                <div>
                  <span className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-tertiary" />
                    Autonomia Real Medida
                  </span>
                  <div className="text-2xl sm:text-3xl font-extrabold text-tertiary font-mono tracking-tight mt-2">
                    {data.applianceSimulation.formattedBaselineRuntime}
                  </div>
                </div>
                <p className="text-[11px] text-outline mt-2 pt-2 border-t border-outline-variant/30 font-mono">
                  Baseado na saída AC atual
                </p>
              </div>

              {/* 4. Delta de Impacto */}
              <div className="p-4 rounded-[8px] bg-surface-container-lowest border border-outline-variant/30/90 flex flex-col justify-between">
                <div>
                  <span className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-tertiary" />
                    Variação Temporal
                  </span>
                  <div className={`text-2xl sm:text-3xl font-extrabold font-mono tracking-tight mt-2 ${
                    data.applianceSimulation.runtimeDeltaMinutes == null
                      ? "text-outline"
                      : data.applianceSimulation.runtimeDeltaMinutes >= 0
                      ? "text-primary"
                      : "text-secondary"
                  }`}>
                    {data.applianceSimulation.runtimeDeltaMinutes !== null
                      ? `${data.applianceSimulation.runtimeDeltaMinutes >= 0 ? "+" : ""}${Math.floor(
                          Math.abs(data.applianceSimulation.runtimeDeltaMinutes) / 60
                        )}h ${Math.abs(data.applianceSimulation.runtimeDeltaMinutes) % 60}m`
                      : "--"}
                  </div>
                </div>
                <p className="text-[11px] text-outline mt-2 pt-2 border-t border-outline-variant/30 font-mono">
                  {data.applianceSimulation.runtimeDeltaMinutes == null
                    ? "Variação de tempo indisponível"
                    : data.applianceSimulation.runtimeDeltaMinutes >= 0
                    ? "Economia de tempo projetada"
                    : "Redução de tempo por carga extra"}
                </p>
              </div>
            </div>
          </section>
        )}

        {/* 5. Tabela com as Amostras Detalhadas da Janela */}
        <section
          aria-label="Tabela de Amostras de Telemetria"
          className="animate-card stagger-7 interactive-card p-4 sm:p-6 rounded-[8px] bg-surface-container-low border border-outline-variant/30 shadow-xl space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="w-5 h-5 text-primary" aria-hidden="true" />
              <h3 className="font-bold text-on-surface">Amostras Detalhadas da Janela (Últimos 30 Minutos)</h3>
            </div>
            <span className="text-xs font-mono text-on-surface-variant">
              Exibindo {data ? data.recentLogs.length : "—"} amostras
            </span>
          </div>

          {!data?.recentLogs || data.recentLogs.length === 0 ? (
            <div className="text-center py-6 sm:py-8 text-outline text-sm">
              Nenhuma amostra salva no banco de dados.
            </div>
          ) : (
            <>
              {/* Mobile View: Cards Verticais / Timeline (< md) */}
              <div className="md:hidden space-y-3">
                {data.recentLogs.map((log) => {
                  const hasSolar = log.solarInputWatts > 0;
                  const hasOutput = (log.outputWatts ?? 0) > 0;
                  const net = log.solarInputWatts - (log.outputWatts ?? 0);
                  const isNetPositive = net >= 0;

                  return (
                    <div
                      key={log.id}
                      className="p-3.5 rounded-[8px] bg-surface-container-lowest/70 border border-outline-variant/30 shadow-sm space-y-2 animate-fade-in"
                    >
                      {/* Topo do card: Horário legível à esquerda + Decisão à direita */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono text-on-surface-variant flex items-center gap-1">
                          <Clock className="w-3 h-3 text-outline shrink-0" aria-hidden="true" />
                          {new Date(log.executedAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                          })}
                        </span>

                        <div className="shrink-0">
                          {log.actionTriggered === "BATTERY_HIGH_DISCHARGE" && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary/20 text-primary border border-primary/30">
                              <ArrowUpRight className="w-3 h-3 text-primary shrink-0" aria-hidden="true" />
                              Modo Bateria
                            </span>
                          )}
                          {log.actionTriggered === "BATTERY_LOW_RECHARGE" && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-secondary/20 text-secondary border border-secondary/30">
                              <ArrowDownRight className="w-3 h-3 text-secondary shrink-0" aria-hidden="true" />
                              Modo Recarga
                            </span>
                          )}
                          {log.actionTriggered === "HOLD_CURRENT_STATE" && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-surface-container text-on-surface-variant border border-outline-variant/40">
                              <Clock className="w-3 h-3 text-on-surface-variant shrink-0" aria-hidden="true" />
                              Estável (Histerese)
                            </span>
                          )}
                          {log.actionTriggered !== "BATTERY_HIGH_DISCHARGE" &&
                            log.actionTriggered !== "BATTERY_LOW_RECHARGE" &&
                            log.actionTriggered !== "HOLD_CURRENT_STATE" && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-surface-container text-on-surface-variant border border-outline-variant/40">
                                {log.actionTriggered}
                              </span>
                            )}
                        </div>
                      </div>

                      {/* Métricas em pills */}
                      <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                        <div
                          className={`flex items-center gap-1.5 px-2 py-1 rounded-[4px] text-xs font-mono font-semibold border ${
                            hasSolar
                              ? "bg-secondary/10 text-secondary border-secondary/20"
                              : "bg-surface-container-low text-on-surface-variant border-outline-variant/30"
                          }`}
                        >
                          <Sun className="w-3.5 h-3.5 text-secondary shrink-0" aria-hidden="true" />
                          <span className="truncate">Solar: {log.solarInputWatts} W</span>
                        </div>

                        <div
                          className={`flex items-center gap-1.5 px-2 py-1 rounded-[4px] text-xs font-mono font-semibold border ${
                            hasOutput
                              ? "bg-tertiary/10 text-tertiary border-tertiary/20"
                              : "bg-surface-container-low text-on-surface-variant border-outline-variant/30"
                          }`}
                        >
                          <Zap className="w-3.5 h-3.5 text-tertiary shrink-0" aria-hidden="true" />
                          <span className="truncate">Saída: {log.outputWatts} W</span>
                        </div>

                        <div
                          className={`flex items-center gap-1.5 px-2 py-1 rounded-[4px] text-xs font-mono font-semibold border ${
                            isNetPositive
                              ? "bg-primary/10 text-primary border-primary/20"
                              : "bg-secondary/10 text-secondary border-secondary/20"
                          }`}
                        >
                          <span className="truncate">Líquido: {isNetPositive ? "+" : ""}{net} W</span>
                        </div>

                        <div className="flex items-center gap-1.5 px-2 py-1 rounded-[4px] text-xs font-mono font-semibold bg-surface-container-low text-on-surface border border-outline-variant/30">
                          <BatteryCharging className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                          <span className="truncate">SOC: {log.batteryPercentage}%</span>
                        </div>
                      </div>

                      {/* Status / Detalhes dos dispositivos */}
                      {log.executionDetails && (
                        <div className="text-xs text-on-surface-variant font-sans break-words bg-surface-container-low/80 p-2 rounded-[4px] border border-outline-variant/30/50 leading-relaxed">
                          {log.executionDetails}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop & Tablet View: Tabela Tradicional Densa (>= md) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-sm text-on-surface-variant" aria-label="Histórico detalhado de amostras de telemetria">
                  <thead className="text-xs uppercase bg-surface-container/60 text-on-surface-variant border-b border-outline-variant/30">
                    <tr>
                      <th scope="col" className="py-3 px-4">Horário</th>
                      <th scope="col" className="py-3 px-4">Entrada Solar (PV)</th>
                      <th scope="col" className="py-3 px-4">Saída / Consumo</th>
                      <th scope="col" className="py-3 px-4">Saldo Líquido</th>
                      <th scope="col" className="py-3 px-4">Bateria (SOC)</th>
                      <th scope="col" className="py-3 px-4">Decisão de Automação</th>
                      <th scope="col" className="py-3 px-4">Status dos Dispositivos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-container/60">
                    {data.recentLogs.map((log) => {
                      const hasSolar = log.solarInputWatts > 0;
                      const hasOutput = (log.outputWatts ?? 0) > 0;
                      const net = log.solarInputWatts - (log.outputWatts ?? 0);
                      const isNetPositive = net >= 0;

                      return (
                        <tr key={log.id} className="hover:bg-surface-container/40 transition-colors duration-150">
                          <td className="py-3 px-4 text-xs font-mono text-on-surface-variant whitespace-nowrap">
                            {new Date(log.executedAt).toLocaleString("pt-BR")}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-bold transition-all ${
                                hasSolar
                                  ? "bg-secondary/15 text-secondary border border-secondary/30"
                                  : "bg-surface-container text-on-surface-variant"
                              }`}
                            >
                              <Sun className="w-3 h-3 text-secondary" aria-hidden="true" />
                              {log.solarInputWatts} W
                            </span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-bold transition-all ${
                                hasOutput
                                  ? "bg-tertiary/15 text-tertiary border border-tertiary/30"
                                  : "bg-surface-container text-on-surface-variant"
                              }`}
                            >
                              <Zap className="w-3 h-3 text-tertiary" aria-hidden="true" />
                              {log.outputWatts} W
                            </span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-bold border transition-all ${
                                isNetPositive
                                  ? "bg-primary/15 text-primary border-primary/30"
                                  : "bg-secondary/15 text-secondary border-secondary/30"
                              }`}
                            >
                              {isNetPositive ? "+" : ""}
                              {net} W
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono font-semibold whitespace-nowrap">
                            {log.batteryPercentage}%
                          </td>
                          <td className="py-3 px-4 text-xs whitespace-nowrap">
                            {log.actionTriggered === "BATTERY_HIGH_DISCHARGE" && (
                              <span className="text-primary font-semibold inline-flex items-center gap-1">
                                <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                                Modo Bateria
                              </span>
                            )}
                            {log.actionTriggered === "BATTERY_LOW_RECHARGE" && (
                              <span className="text-secondary font-semibold inline-flex items-center gap-1">
                                <ArrowDownRight className="w-3 h-3" aria-hidden="true" />
                                Modo Recarga
                              </span>
                            )}
                            {log.actionTriggered === "HOLD_CURRENT_STATE" && (
                              <span className="text-on-surface-variant">Estável (Histerese)</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs text-on-surface-variant truncate max-w-sm">
                            {log.executionDetails || "-"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Modal de Relatórios Analíticos & Exportação (CSV / PDF) */}
      <ReportExportModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
      />
    </Layout>
  );
}

