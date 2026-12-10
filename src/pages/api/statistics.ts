import type { NextApiRequest, NextApiResponse } from "next";
import { prisma } from "../../infrastructure/database/prismaClient";
import { extractUserFromRequest } from "../../infrastructure/auth/sessionHelper";
import { SolarGenerationWatts } from "../../domain/values/SolarGenerationWatts";
import { SolarReadingCollection, SolarTelemetryPoint } from "../../domain/models/SolarReadingCollection";
import { integrateSolarEnergyKwh } from "../../domain/models/SolarEnergyIntegration";
import { LiveTelemetryService } from "../../infrastructure/services/LiveTelemetryService";
import { EcoFlowMqttStreamService } from "../../infrastructure/services/EcoFlowMqttStreamService";
import {
  OpenMeteoSolarForecastService,
  type SolarExpectationLevel,
} from "../../infrastructure/services/OpenMeteoSolarForecastService";
import {
  TariffScheduleService,
  type TariffPeriod,
  type DynamicTariffConfig,
} from "../../domain/services/TariffScheduleService";
import { BatteryHealthService } from "../../domain/services/BatteryHealthService";
import { AggregationEngine } from "../../domain/services/AggregationEngine";
import { loadTelemetryLogsForWindow } from "../../infrastructure/services/TelemetryRetentionService";

export type { SolarExpectationLevel, TariffPeriod };

interface SolarChartPoint {
  time: string;
  watts: number;
  outputWatts: number;
  netWatts: number;
  battery: number;
}

export interface AtsHealthMetrics {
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

export interface FinancialSavingsMetrics {
  todayKwh: number;
  todaySavings: number;
  monthKwh: number;
  monthSavings: number;
  totalKwh: number;
  totalSavings: number;
  energyCostPerKwh: number;
  currencySymbol: string;
  isDynamicTariffActive?: boolean;
  currentTariffPeriod?: TariffPeriod;
  currentTariffRate?: number;
  peakSavingsToday?: number;
  offPeakSavingsToday?: number;
}

// Modo operacional derivado do saldo líquido (PV + carga da bateria − consumo AC):
// CHARGING = saldo positivo e SOC < 100% (runtimeMinutes = tempo até 100%);
// DISCHARGING = saldo negativo (runtimeMinutes = autonomia até 0% na carga atual);
// IDLE = saldo ~zero (sem tempo exibível); FULL = SOC 100% com excedente (sem tempo).
export type AutonomyMode = "CHARGING" | "DISCHARGING" | "IDLE" | "FULL";

export interface AutonomyEstimateMetrics {
  runtimeMinutes: number | null;
  formattedRuntime: string;
  isRecharging: boolean;
  isIdle: boolean;
  netDrainWatts: number;
  remainingWh: number;
  status: "CHARGING" | "DISCHARGING" | "IDLE" | "DEPLETED" | "FULL";
  mode: AutonomyMode;
  netChargeWatts: number;
  deficitWhToFull: number;
  chargeTimeMinutes: number | null;
  formattedChargeTime: string | null;
}

export interface SolarForecastMetrics {
  isAdaptiveActive: boolean;
  radiationMj: number | null;
  expectation: SolarExpectationLevel | null;
  effectiveTurnOffThreshold: number;
  forecastSummary: string;
  sunshineDurationSeconds?: number;
  weatherCode?: number;
  lastForecastCheckAt?: string | null;
  peakSunHours?: number | null;
  irradianceKwhM2?: number | null;
  estimatedDailyGenerationKwh?: number | null;
  solarPanelCapacityWatts?: number | null;
  effectiveSolarCapacityWatts?: number | null;
  solarInputMaxWatts?: number | null;
  solarInputMaxLabel?: string | null;
  isSolarCapacityCapped?: boolean | null;
  isPanelCapacityConfigured?: boolean | null;
  isDaylightOnlyActive?: boolean;
  sunrise?: string | null;
  sunset?: string | null;
  isDaylight?: boolean;
}

export interface BmsAnalyticsMetrics {
  temperatureCelsius: number | null;
  maxRecordedTemp: number | null;
  sohPercentage: number | null;
  bmsCycles: number | null;
  thermalStatus: "NORMAL" | "WARM" | "HOT" | "CRITICAL";
  thermalWarningThreshold: number;
  thermalShutdownThreshold: number;
  voltageVolts: number | null;
  amperageAmps: number | null;
  recentThermalTrend: Array<{
    time: string;
    temperatureCelsius: number;
  }>;
  hardwareStatus?: string;
  isAnalyticalBms?: boolean;
  isVoltageEstimated?: boolean;
}

export interface ApplianceSimulationMetrics {
  totalSimulatedWatts: number;
  simulatedRuntimeMinutes: number;
  formattedSimulatedRuntime: string;
  baselineRuntimeMinutes: number | null;
  formattedBaselineRuntime: string;
  runtimeDeltaMinutes: number | null;
  activeAppliancesCount: number;
  totalAppliancesCount: number;
}

interface StatisticsCacheEntry {
  data: NonNullable<StatisticsResponseData["data"]>;
  cachedAt: number;
}

const statisticsMemoryCache = new Map<string, StatisticsCacheEntry>();
export const STATISTICS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutos (TTL para previsão solar Open-Meteo e agregações)

export function clearStatisticsCache(): void {
  statisticsMemoryCache.clear();
}

interface StatisticsResponseData {
  success: boolean;
  message?: string;
  data?: {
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
      batteryTempCelsius?: number | null;
      batterySoh?: number | null;
      batteryCycles?: number | null;
    }>;
    atsHealth: AtsHealthMetrics;
    financialSavings: FinancialSavingsMetrics;
    autonomyEstimate: AutonomyEstimateMetrics;
    solarForecast: SolarForecastMetrics;
    bmsAnalytics: BmsAnalyticsMetrics;
    applianceSimulation: ApplianceSimulationMetrics;
  };
}

function calculateFinancialSavings(
  todayKwh: number,
  monthKwh: number,
  totalKwh: number,
  energyCostPerKwh: number,
  currencySymbol: string,
  dynamicConfig?: Partial<DynamicTariffConfig> | null,
  rawLogs24h?: Array<{ solarInputWatts: number; outputWatts?: number; executedAt: Date }>,
  monthLogs?: Array<{ solarInputWatts: number; executedAt: Date }>,
  totalLogs?: Array<{ solarInputWatts: number; executedAt: Date }>
): FinancialSavingsMetrics {
  const safeTariff = energyCostPerKwh > 0 ? energyCostPerKwh : 0.92;
  const safeSymbol = currencySymbol || "R$";
  const isDynamic = Boolean(dynamicConfig?.isDynamicTariffActive);

  if (!isDynamic || !dynamicConfig) {
    // Sem tarifa dinâmica: mês/total são somas medidas sobre as amostras
    // carregadas (janela de 30 dias com agregados sintetizados). Estimativa
    // anterior a essa janela exige os agregados diários — fora deste escopo.
    const monthMeasuredKwh = monthLogs
      ? integrateSolarEnergyKwh(monthLogs).kwh
      : monthKwh;
    const totalMeasuredKwh = totalLogs
      ? integrateSolarEnergyKwh(totalLogs).kwh
      : totalKwh;
    const resolvedMonthKwh = Math.max(monthMeasuredKwh, todayKwh);
    const resolvedTotalKwh = Math.max(totalMeasuredKwh, resolvedMonthKwh);
    return {
      todayKwh: Number(todayKwh.toFixed(2)),
      todaySavings: Number((todayKwh * safeTariff).toFixed(2)),
      monthKwh: Number(resolvedMonthKwh.toFixed(2)),
      monthSavings: Number((resolvedMonthKwh * safeTariff).toFixed(2)),
      totalKwh: Number(resolvedTotalKwh.toFixed(2)),
      totalSavings: Number((resolvedTotalKwh * safeTariff).toFixed(2)),
      energyCostPerKwh: safeTariff,
      currencySymbol: safeSymbol,
      isDynamicTariffActive: false,
      currentTariffPeriod: "OFF_PEAK",
      currentTariffRate: safeTariff,
      peakSavingsToday: 0,
      offPeakSavingsToday: Number((todayKwh * safeTariff).toFixed(2)),
    };
  }

  const scheduleService = TariffScheduleService.getInstance();
  const fullConfig: DynamicTariffConfig = {
    isDynamicTariffActive: true,
    peakTariffPerKwh: dynamicConfig.peakTariffPerKwh ?? 1.85,
    intermediateTariffPerKwh: dynamicConfig.intermediateTariffPerKwh ?? 1.15,
    offPeakTariffPerKwh: dynamicConfig.offPeakTariffPerKwh ?? 0.65,
    peakStartTime: dynamicConfig.peakStartTime ?? "17:30",
    peakEndTime: dynamicConfig.peakEndTime ?? "20:30",
    intermediateStartTime1: dynamicConfig.intermediateStartTime1 ?? "16:30",
    intermediateEndTime1: dynamicConfig.intermediateEndTime1 ?? "17:30",
    intermediateStartTime2: dynamicConfig.intermediateStartTime2 ?? "20:30",
    intermediateEndTime2: dynamicConfig.intermediateEndTime2 ?? "21:30",
    energyCostPerKwh: safeTariff,
  };

  const currentEval = scheduleService.evaluate(fullConfig);

  let peakSavingsToday = 0;
  let offPeakSavingsToday = 0;
  let weightedTodaySavings = 0;

  if (rawLogs24h && rawLogs24h.length > 0) {
    const totalWattsSum = rawLogs24h.reduce((acc, l) => acc + l.solarInputWatts, 0);

    for (const log of rawLogs24h) {
      const evalAtLog = scheduleService.evaluate(fullConfig, log.executedAt);
      const logShareOfTotal =
        totalWattsSum > 0 ? log.solarInputWatts / totalWattsSum : 1 / rawLogs24h.length;
      const logKwh = todayKwh * logShareOfTotal;
      const logSavings = logKwh * evalAtLog.rate;

      if (evalAtLog.period === "PEAK") {
        peakSavingsToday += logSavings;
      } else {
        offPeakSavingsToday += logSavings;
      }
      weightedTodaySavings += logSavings;
    }
  } else {
    weightedTodaySavings = todayKwh * currentEval.rate;
    if (currentEval.period === "PEAK") {
      peakSavingsToday = weightedTodaySavings;
    } else {
      offPeakSavingsToday = weightedTodaySavings;
    }
  }

  const effectiveDailyRate = todayKwh > 0 ? weightedTodaySavings / todayKwh : currentEval.rate;
  const rateAt = (timestamp: Date) => scheduleService.evaluate(fullConfig, timestamp).rate;
  // Mês/total: somas medidas com a tarifa vigente em cada amostra. Sem logs
  // carregados (caminho legado), mantém a taxa efetiva de hoje como fallback.
  const monthMeasured = monthLogs ? integrateSolarEnergyKwh(monthLogs, rateAt) : null;
  const totalMeasured = totalLogs ? integrateSolarEnergyKwh(totalLogs, rateAt) : null;
  const resolvedMonthKwh = Math.max(monthMeasured?.kwh ?? monthKwh, todayKwh);
  const resolvedTotalKwh = Math.max(totalMeasured?.kwh ?? totalKwh, resolvedMonthKwh);
  const monthSavings = monthMeasured
    ? Number(Math.max(monthMeasured.savingsBrl, todayKwh * effectiveDailyRate).toFixed(2))
    : Number((resolvedMonthKwh * effectiveDailyRate).toFixed(2));
  const totalSavings = totalMeasured
    ? Number(Math.max(totalMeasured.savingsBrl, monthSavings).toFixed(2))
    : Number((resolvedTotalKwh * effectiveDailyRate).toFixed(2));

  return {
    todayKwh: Number(todayKwh.toFixed(2)),
    todaySavings: Number(weightedTodaySavings.toFixed(2)),
    monthKwh: Number(resolvedMonthKwh.toFixed(2)),
    monthSavings,
    totalKwh: Number(resolvedTotalKwh.toFixed(2)),
    totalSavings,
    energyCostPerKwh: currentEval.rate,
    currencySymbol: safeSymbol,
    isDynamicTariffActive: true,
    currentTariffPeriod: currentEval.period,
    currentTariffRate: currentEval.rate,
    peakSavingsToday: Number(peakSavingsToday.toFixed(2)),
    offPeakSavingsToday: Number(offPeakSavingsToday.toFixed(2)),
  };
}

// Histerese anti-flicker do saldo líquido: acima de +10W recarrega, abaixo de −10W
// descarrega, entre eles o estado é neutro (IDLE) — evita "Descarga" piscando a ~zero.
const AUTONOMY_NET_THRESHOLD_W = 10;

function formatDurationMinutes(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${hours}h ${mins.toString().padStart(2, "0")}m`;
}

export function calculateAutonomyEstimate(
  batteryCapacityWh: number,
  batteryPercentage: number,
  solarInputWatts: number,
  outputWatts: number
): AutonomyEstimateMetrics {
  const safeCapacity = batteryCapacityWh > 0 ? batteryCapacityWh : 2048;
  const clampedPercentage = Math.max(0, Math.min(100, batteryPercentage));
  const remainingWh = Math.round(safeCapacity * (clampedPercentage / 100));
  const deficitWhToFull = Math.max(0, safeCapacity - remainingWh);
  const netDrainWatts = outputWatts - solarInputWatts;
  const netChargeWatts = solarInputWatts - outputWatts;

  const base = { netDrainWatts, netChargeWatts, remainingWh, deficitWhToFull };

  if (clampedPercentage <= 0) {
    return {
      ...base,
      runtimeMinutes: 0,
      formattedRuntime: "0h 00m",
      isRecharging: false,
      isIdle: false,
      status: "DEPLETED",
      mode: netChargeWatts > AUTONOMY_NET_THRESHOLD_W ? "CHARGING" : "DISCHARGING",
      chargeTimeMinutes: null,
      formattedChargeTime: null,
    };
  }

  if (netChargeWatts > AUTONOMY_NET_THRESHOLD_W) {
    if (clampedPercentage >= 100) {
      return {
        ...base,
        runtimeMinutes: null,
        formattedRuntime: "Bateria Cheia",
        isRecharging: false,
        isIdle: false,
        status: "FULL",
        mode: "FULL",
        chargeTimeMinutes: 0,
        formattedChargeTime: "0h 00m",
      };
    }
    const chargeTimeMinutes = Math.round((deficitWhToFull / netChargeWatts) * 60);
    return {
      ...base,
      runtimeMinutes: chargeTimeMinutes,
      formattedRuntime: formatDurationMinutes(chargeTimeMinutes),
      isRecharging: true,
      isIdle: false,
      status: "CHARGING",
      mode: "CHARGING",
      chargeTimeMinutes,
      formattedChargeTime: formatDurationMinutes(chargeTimeMinutes),
    };
  }

  if (netDrainWatts > AUTONOMY_NET_THRESHOLD_W) {
    const runtimeMinutes = Math.round((remainingWh / netDrainWatts) * 60);
    return {
      ...base,
      runtimeMinutes,
      formattedRuntime: formatDurationMinutes(runtimeMinutes),
      isRecharging: false,
      isIdle: false,
      status: clampedPercentage <= 5 ? "DEPLETED" : "DISCHARGING",
      mode: "DISCHARGING",
      chargeTimeMinutes: null,
      formattedChargeTime: null,
    };
  }

  return {
    ...base,
    runtimeMinutes: null,
    formattedRuntime: "Standby / Sem Carga",
    isRecharging: false,
    isIdle: true,
    status: "IDLE",
    mode: "IDLE",
    chargeTimeMinutes: null,
    formattedChargeTime: null,
  };
}

export function calculateAtsHealth(
  configuration: {
    atsLifespanCycles?: number | null;
    atsCurrentCycles?: number | null;
    atsLastSwitchedAt?: Date | string | null;
    createdAt?: Date | string | null;
  } | null,
  recentSwitchCount: number,
  spanDays: number
): AtsHealthMetrics {
  const lifespan = configuration?.atsLifespanCycles ?? 10000;
  const current = configuration?.atsCurrentCycles ?? 0;
  const remaining = Math.max(0, lifespan - current);
  const healthPercentage =
    lifespan > 0
      ? Math.max(0, Math.min(100, Number(((remaining / lifespan) * 100).toFixed(1))))
      : 0;

  let status: "EXCELLENT" | "GOOD" | "ATTENTION" | "CRITICAL" = "EXCELLENT";
  if (healthPercentage < 20) {
    status = "CRITICAL";
  } else if (healthPercentage < 50) {
    status = "ATTENTION";
  } else if (healthPercentage < 80) {
    status = "GOOD";
  }

  let dailyRate = 2.0;
  let isProratedEstimate = true;

  const totalDaysActive = configuration?.createdAt
    ? (Date.now() - new Date(configuration.createdAt).getTime()) / (1000 * 60 * 60 * 24)
    : 0;

  // 1. Fonte Primária: Contador canônico (atsCurrentCycles) dividido pelo tempo ativo da configuração
  if (totalDaysActive >= 2 && current > 0) {
    const canonicalRate = current / totalDaysActive;
    if (canonicalRate > 0 && canonicalRate <= 20) {
      dailyRate = Number(canonicalRate.toFixed(2));
      isProratedEstimate = false;
    }
  }

  // 2. Fonte Secundária: Logs de comutações recentes reais dos últimos 30 dias (se a primária não foi aplicável)
  if (isProratedEstimate && spanDays >= 2 && recentSwitchCount > 0) {
    const recentRate = recentSwitchCount / spanDays;
    if (recentRate > 0 && recentRate <= 20) {
      dailyRate = Number(recentRate.toFixed(2));
      isProratedEstimate = false;
    }
  }

  // 3. Guard de Sanidade Física: Residencial opera tipicamente de 1 a 6 vezes/dia.
  // Se dailyRate > 20 ou <= 0, reseta para 2.0 como estimativa conservadora.
  if (dailyRate <= 0 || dailyRate > 20) {
    dailyRate = 2.0;
    isProratedEstimate = true;
  }

  const effectiveDailyRate = dailyRate > 0 ? dailyRate : 2.0;
  const estimatedYearsRemaining =
    remaining === 0
      ? 0
      : Number((remaining / (effectiveDailyRate * 365)).toFixed(1));

  let lastSwitchedIso: string | null = null;
  if (configuration?.atsLastSwitchedAt) {
    lastSwitchedIso =
      typeof configuration.atsLastSwitchedAt === "string"
        ? configuration.atsLastSwitchedAt
        : configuration.atsLastSwitchedAt.toISOString();
  }

  return {
    lifespanCycles: lifespan,
    currentCycles: current,
    remainingCycles: remaining,
    healthPercentage,
    estimatedYearsRemaining,
    dailyRate: Number(dailyRate.toFixed(2)),
    atsLastSwitchedAt: lastSwitchedIso,
    status,
    isProratedEstimate,
  };
}

async function buildSolarForecastMetrics(
  configuration: {
    latitude?: number | null;
    longitude?: number | null;
    isAdaptiveHysteresisActive?: boolean;
    isDaylightOnlyActive?: boolean;
    minAdaptiveThreshold?: number;
    maxAdaptiveThreshold?: number;
    solarPanelCapacityWatts?: number;
    deviceModel?: string | null;
    lastSolarIrradianceMj?: number | null;
    lastSolarForecastCheckAt?: Date | null;
  } | null
): Promise<SolarForecastMetrics> {
  const isAdaptiveActive = configuration?.isAdaptiveHysteresisActive ?? false;
  const isDaylightOnlyActive = configuration?.isDaylightOnlyActive ?? false;
  const minAdaptive = configuration?.minAdaptiveThreshold ?? 20;
  const maxAdaptive = configuration?.maxAdaptiveThreshold ?? 50;

  if (
    configuration?.latitude !== null &&
    configuration?.latitude !== undefined &&
    configuration?.longitude !== null &&
    configuration?.longitude !== undefined
  ) {
    try {
      const forecastService = OpenMeteoSolarForecastService.getInstance();
      const forecast = await forecastService.getForecast(
        configuration.latitude,
        configuration.longitude,
        minAdaptive,
        maxAdaptive,
        configuration.solarPanelCapacityWatts ?? 0,
        { deviceModel: configuration.deviceModel ?? "River 2 Pro" }
      );
      return {
        isAdaptiveActive,
        radiationMj: forecast.irradianceMj,
        expectation: forecast.expectationLevel,
        effectiveTurnOffThreshold: forecast.effectiveTurnOffThreshold,
        forecastSummary: forecast.forecastSummary,
        sunshineDurationSeconds: forecast.sunshineDurationSeconds,
        weatherCode: forecast.weatherCode,
        lastForecastCheckAt: configuration.lastSolarForecastCheckAt
          ? configuration.lastSolarForecastCheckAt.toISOString()
          : null,
        peakSunHours: forecast.peakSunHours,
        irradianceKwhM2: forecast.irradianceKwhM2,
        estimatedDailyGenerationKwh: forecast.estimatedDailyGenerationKwh,
        solarPanelCapacityWatts: forecast.solarPanelCapacityWatts ?? configuration.solarPanelCapacityWatts ?? 0,
        effectiveSolarCapacityWatts: forecast.effectiveSolarCapacityWatts ?? null,
        solarInputMaxWatts: forecast.solarInputMaxWatts ?? null,
        solarInputMaxLabel: forecast.solarInputMaxLabel ?? null,
        isSolarCapacityCapped: forecast.isSolarCapacityCapped ?? null,
        isPanelCapacityConfigured: forecast.isPanelCapacityConfigured ?? null,
        isDaylightOnlyActive,
        sunrise: forecast.sunrise,
        sunset: forecast.sunset,
        isDaylight: forecast.isDaylight,
      };
    } catch {
      // Fallback gracioso
    }
  }

  return {
    isAdaptiveActive,
    radiationMj: configuration?.lastSolarIrradianceMj ?? null,
    expectation: null,
    effectiveTurnOffThreshold: minAdaptive,
    forecastSummary:
      "Coordenadas geográficas não configuradas. Previsão solar desativada.",
    lastForecastCheckAt: configuration?.lastSolarForecastCheckAt
      ? configuration.lastSolarForecastCheckAt.toISOString()
      : null,
    peakSunHours: null,
    irradianceKwhM2: null,
    estimatedDailyGenerationKwh: null,
    isDaylightOnlyActive,
    sunrise: null,
    sunset: null,
    isDaylight: true,
  };
}

function buildBmsAnalyticsMetrics(
  configuration: {
    thermalWarningThreshold?: number | null;
    thermalShutdownThreshold?: number | null;
    lastBatteryTempCelsius?: number | null;
    lastBatterySoh?: number | null;
    lastBatteryCycles?: number | null;
    maxRecordedBatteryTemp?: number | null;
    atsCurrentCycles?: number | null;
    batteryCapacityWh?: number | null;
  } | null,
  liveTelemetry: {
    batteryTempCelsius?: number | null;
    batterySoh?: number | null;
    batteryCycles?: number | null;
    batteryVolts?: number | null;
    batteryAmps?: number | null;
    batteryPercentage?: number | null;
  } | null,
  rawLogs: Array<{ executedAt: Date; batteryTempCelsius?: number | null }>,
  latestBatteryPercentage?: number | null
): BmsAnalyticsMetrics {
  const warning = configuration?.thermalWarningThreshold ?? 45.0;
  const shutdown = configuration?.thermalShutdownThreshold ?? 50.0;

  const currentTemp =
    liveTelemetry?.batteryTempCelsius !== undefined && liveTelemetry?.batteryTempCelsius !== null
      ? liveTelemetry.batteryTempCelsius
      : configuration?.lastBatteryTempCelsius ?? null;

  let maxTemp = configuration?.maxRecordedBatteryTemp ?? null;
  if (currentTemp !== null) {
    maxTemp = maxTemp !== null ? Math.max(maxTemp, currentTemp) : currentTemp;
  }

  const batteryHealthService = BatteryHealthService.getInstance();
  let isAnalyticalBms = false;
  let isVoltageEstimated = false;

  let cycles =
    liveTelemetry?.batteryCycles !== undefined && liveTelemetry?.batteryCycles !== null
      ? liveTelemetry.batteryCycles
      : configuration?.lastBatteryCycles ?? null;

  if (
    cycles === null &&
    configuration?.atsCurrentCycles !== undefined &&
    configuration?.atsCurrentCycles !== null
  ) {
    const throughputKwh =
      (configuration.atsCurrentCycles * (configuration.batteryCapacityWh ?? 768)) / 1000;
    cycles = batteryHealthService.calculateAnalyticalCycles(
      configuration.atsCurrentCycles,
      throughputKwh,
      configuration.batteryCapacityWh ?? 768
    );
    isAnalyticalBms = true;
  }

  let soh =
    liveTelemetry?.batterySoh !== undefined && liveTelemetry?.batterySoh !== null
      ? liveTelemetry.batterySoh
      : configuration?.lastBatterySoh ?? null;

  if (soh === null && cycles !== null) {
    soh = Math.max(80, Math.min(100, Math.round(100 - (cycles / 3000) * 20)));
    isAnalyticalBms = true;
  }

  let volts = liveTelemetry?.batteryVolts ?? null;
  const currentSoc =
    liveTelemetry?.batteryPercentage !== undefined && liveTelemetry?.batteryPercentage !== null
      ? liveTelemetry.batteryPercentage
      : latestBatteryPercentage ?? null;

  if (volts === null && currentSoc !== null && currentSoc !== undefined) {
    const nominalVoltage = (configuration?.batteryCapacityWh ?? 768) > 1500 ? 51.2 : 25.6;
    volts = batteryHealthService.estimateVoltageFromSoc(currentSoc, nominalVoltage);
    isVoltageEstimated = true;
    isAnalyticalBms = true;
  }

  const hardwareStatus =
    currentTemp === null
      ? "Hardware EMS Ativo / Proteção Térmica Integrada"
      : "Sensores Térmicos Físicos Conectados";

  if (currentTemp === null) {
    isAnalyticalBms = true;
  }

  let thermalStatus: "NORMAL" | "WARM" | "HOT" | "CRITICAL" = "NORMAL";
  if (currentTemp !== null) {
    if (currentTemp >= shutdown) {
      thermalStatus = "CRITICAL";
    } else if (currentTemp >= warning) {
      thermalStatus = "HOT";
    } else if (currentTemp >= 38.0) {
      thermalStatus = "WARM";
    }
  }

  const recentThermalTrend = rawLogs
    .filter((log) => typeof log.batteryTempCelsius === "number")
    .slice(0, 20)
    .map((log) => ({
      time: log.executedAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
      temperatureCelsius: log.batteryTempCelsius as number,
    }))
    .reverse();

  return {
    temperatureCelsius: currentTemp,
    maxRecordedTemp: maxTemp,
    sohPercentage: soh,
    bmsCycles: cycles,
    thermalStatus,
    thermalWarningThreshold: warning,
    thermalShutdownThreshold: shutdown,
    voltageVolts: volts,
    amperageAmps: liveTelemetry?.batteryAmps ?? null,
    recentThermalTrend,
    hardwareStatus,
    isAnalyticalBms,
    isVoltageEstimated,
  };
}

function buildApplianceSimulationMetrics(
  applianceProfiles: Array<{ averageWatts: number; isActiveInSimulation: boolean }> | undefined,
  batteryCapacityWh: number,
  batteryPercentage: number,
  baselineRuntimeMinutes: number | null
): ApplianceSimulationMetrics {
  const appliances = applianceProfiles ?? [];
  const activeAppliances = appliances.filter((a) => a.isActiveInSimulation);
  const totalSimulatedWatts = activeAppliances.reduce((sum, a) => sum + a.averageWatts, 0);

  const safeCapacity = batteryCapacityWh > 0 ? batteryCapacityWh : 2048;
  const clampedPercentage = Math.max(0, Math.min(100, batteryPercentage));
  const remainingWh = Math.round(safeCapacity * (clampedPercentage / 100));

  const simulatedRuntimeMinutes =
    totalSimulatedWatts > 0
      ? Math.round((remainingWh / Math.max(10, totalSimulatedWatts)) * 60)
      : 0;

  const formatMins = (mins: number) => {
    if (mins <= 0) return "0m";
    const h = Math.floor(mins / 60);
    const m = Math.round(mins % 60);
    return h === 0 ? `${m}m` : `${h}h ${m.toString().padStart(2, "0")}m`;
  };

  const runtimeDeltaMinutes =
    baselineRuntimeMinutes !== null && simulatedRuntimeMinutes > 0
      ? simulatedRuntimeMinutes - baselineRuntimeMinutes
      : null;

  return {
    totalSimulatedWatts,
    simulatedRuntimeMinutes,
    formattedSimulatedRuntime: formatMins(simulatedRuntimeMinutes),
    baselineRuntimeMinutes,
    formattedBaselineRuntime: formatMins(baselineRuntimeMinutes ?? 0),
    runtimeDeltaMinutes,
    activeAppliancesCount: activeAppliances.length,
    totalAppliancesCount: appliances.length,
  };
}

export default async function handleStatistics(
  request: NextApiRequest,
  response: NextApiResponse<StatisticsResponseData>
): Promise<void> {
  if (request.method !== "GET") {
    response.setHeader("Allow", ["GET"]);
    response.status(405).json({
      success: false,
      message: "Método HTTP não permitido.",
    });
    return;
  }

  response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  response.setHeader("Pragma", "no-cache");
  response.setHeader("Expires", "0");

  let sessionUser: Awaited<ReturnType<typeof extractUserFromRequest>> = null;
  try {
    sessionUser = await extractUserFromRequest(request);
  } catch (authError: unknown) {
    const authMessage =
      authError instanceof Error
        ? authError.message
        : "Erro interno de configuração de autenticação.";
    response.status(500).json({
      success: false,
      message: authMessage,
    });
    return;
  }

  if (!sessionUser) {
    response.status(401).json({
      success: false,
      message: "Usuário não autenticado.",
    });
    return;
  }

  let extractedUserId = "";
  sessionUser.provideIdentity((userId) => {
    extractedUserId = userId;
  });

  const isTest = process.env.NODE_ENV === "test";
  const enableCacheInTest = request.headers?.["x-enable-cache"] === "true";
  const skipCache =
    (isTest && !enableCacheInTest) ||
    request.headers?.["x-skip-cache"] === "true" ||
    request.query?.fresh === "true";

  if (!skipCache && statisticsMemoryCache.has(extractedUserId)) {
    const cachedEntry = statisticsMemoryCache.get(extractedUserId)!;
    const isCacheValid = Date.now() - cachedEntry.cachedAt < STATISTICS_CACHE_TTL_MS;

    if (isCacheValid) {
      const liveMqtt = EcoFlowMqttStreamService.getInstance().getLatestTelemetry(extractedUserId);
      const cachedData = { ...cachedEntry.data };

      if (liveMqtt) {
        if (typeof liveMqtt.solarInputWatts === "number") {
          cachedData.currentWatts = liveMqtt.solarInputWatts;
        }
        if (typeof liveMqtt.outputWatts === "number") {
          cachedData.currentOutputWatts = liveMqtt.outputWatts;
          cachedData.netWatts = (cachedData.currentWatts || 0) - liveMqtt.outputWatts;
        }
        if (typeof liveMqtt.batteryTempCelsius === "number") {
          const currentTemp = liveMqtt.batteryTempCelsius;
          const warning = cachedData.bmsAnalytics?.thermalWarningThreshold ?? 45;
          const shutdown = cachedData.bmsAnalytics?.thermalShutdownThreshold ?? 50;
          let thermalStatus: "NORMAL" | "WARM" | "HOT" | "CRITICAL" = "NORMAL";
          if (currentTemp >= shutdown) {
            thermalStatus = "CRITICAL";
          } else if (currentTemp >= warning) {
            thermalStatus = "HOT";
          } else if (currentTemp >= 38.0) {
            thermalStatus = "WARM";
          }
          cachedData.bmsAnalytics = {
            ...cachedData.bmsAnalytics,
            temperatureCelsius: currentTemp,
            thermalStatus,
          };
        }
      }

      response.setHeader("X-Cache", "HIT");
      response.status(200).json({
        success: true,
        data: cachedData,
      });
      return;
    }
  }

  try {
    const liveService = new LiveTelemetryService(prisma);
    const syncPromise = liveService.syncIfStale(extractedUserId, 2000);
    if (syncPromise && typeof syncPromise.catch === "function") {
      syncPromise.catch((err) => {
        console.warn("[Statistics API] Sincronização em background falhou:", err);
      });
    }

    const nowTimestamp = Date.now();
    const now = new Date(nowTimestamp);
    const todayMidnight = AggregationEngine.getBrasiliaMidnight(now, 0);
    const thirtyMinutesAgo = new Date(nowTimestamp - 30 * 60 * 1000);

    // Busca as leituras estritamente do DIA ATUAL (00h00 às 23h59 no fuso de Brasília)
    // Constar TODO o período: sem truncamento com limits parciais baixos (take: 10000)
    const configuration = await prisma.userConfiguration.findUnique({
      where: { userId: extractedUserId },
      include: {
        applianceProfiles: true,
        syncExecutionLogs: {
          where: {
            executedAt: { gte: todayMidnight },
          },
          orderBy: { executedAt: "desc" },
          take: 10000,
        },
      },
    });

    let rawLogs24h = configuration?.syncExecutionLogs ?? [];

    // Fallback: se houver poucos registros na janela de hoje, busca as amostras mais recentes disponíveis
    if (rawLogs24h.length === 0 && configuration) {
      rawLogs24h = await prisma.syncExecutionLog.findMany({
        where: { userConfigurationId: configuration.id },
        orderBy: { executedAt: "desc" },
        take: 100,
      });
    }

    let recentSwitchCount = 0;
    let switchSpanDays = 0;

    if (configuration) {
      const totalDaysActive = configuration.createdAt
        ? (nowTimestamp - new Date(configuration.createdAt).getTime()) / (1000 * 60 * 60 * 24)
        : 0;
      const currentCycles = configuration.atsCurrentCycles ?? 0;

      // Se o contador canônico for válido, calculateAtsHealth usa fonte primária imediatamente,
      // dispensando varredura pesada de 30 dias na tabela de logs.
      if (totalDaysActive < 2 || currentCycles <= 0) {
        const thirtyDaysAgo = new Date(nowTimestamp - 30 * 24 * 60 * 60 * 1000);
        const switchingLogs = await prisma.syncExecutionLog.findMany({
          where: {
            userConfigurationId: configuration.id,
            executedAt: { gte: thirtyDaysAgo },
            actionTriggered: {
              in: [
                "ENABLE_ECOFLOW_AC",
                "DISABLE_ECOFLOW_AC",
                "BATTERY_HIGH_DISCHARGE",
                "BATTERY_LOW_RECHARGE",
              ],
            },
          },
          select: {
            executedAt: true,
            actionTriggered: true,
            executionDetails: true,
          },
          orderBy: { executedAt: "asc" },
          take: 200,
        });

        // Filtrar apenas comutações físicas reais, ignorando logs onde o estado foi apenas mantido (polling repetido)
        const realSwitchingLogs = switchingLogs.filter((log) => {
          const details = (log.executionDetails || "").toLowerCase();
          const isMaintained =
            details.includes("mantida") ||
            details.includes("mantido") ||
            details.includes("já está ligada") ||
            details.includes("já está desligada") ||
            details.includes("estados atuais mantidos") ||
            log.actionTriggered === "HOLD_CURRENT_STATE";

          if (isMaintained) {
            return false;
          }

          const isRealAction =
            log.actionTriggered === "ENABLE_ECOFLOW_AC" ||
            log.actionTriggered === "DISABLE_ECOFLOW_AC";
          const hasSwitchKeyword =
            details.includes("comutou") ||
            details.includes("transferida") ||
            details.includes("cargas transferidas");

          return isRealAction || hasSwitchKeyword;
        });

        recentSwitchCount = realSwitchingLogs.length;
        if (realSwitchingLogs.length >= 2) {
          const firstTime = realSwitchingLogs[0].executedAt.getTime();
          const lastTime = realSwitchingLogs[realSwitchingLogs.length - 1].executedAt.getTime();
          switchSpanDays = Math.max(1, (lastTime - firstTime) / (1000 * 60 * 60 * 24));
        }
      }
    }

    const atsHealth = calculateAtsHealth(configuration, recentSwitchCount, switchSpanDays);

    if (!configuration || rawLogs24h.length === 0) {
      const defaultFinancialSavings = calculateFinancialSavings(
        0,
        0,
        0,
        configuration?.energyCostPerKwh ?? 0.92,
        configuration?.currencySymbol ?? "R$",
        configuration
      );
      const defaultAutonomy = calculateAutonomyEstimate(
        configuration?.batteryCapacityWh ?? 2048,
        0,
        0,
        0
      );
      const liveSnapshot = EcoFlowMqttStreamService.getInstance().getLatestTelemetry(extractedUserId);
      const defaultSolarForecast = await buildSolarForecastMetrics(configuration);
      const defaultBms = buildBmsAnalyticsMetrics(configuration, liveSnapshot, [], 0);
      const defaultApplianceSimulation = buildApplianceSimulationMetrics(
        configuration?.applianceProfiles,
        configuration?.batteryCapacityWh ?? 2048,
        0,
        defaultAutonomy.runtimeMinutes
      );

      response.status(200).json({
        success: true,
        data: {
          currentWatts: 0,
          currentOutputWatts: 0,
          netWatts: 0,
          peakWatts: 0,
          averageWatts: 0,
          averageOutputWatts: 0,
          estimatedEnergyWattHours: 0,
          estimatedEnergyKwh: 0,
          estimatedConsumedWattHours: 0,
          estimatedConsumedKwh: 0,
          netEnergyWattHours: 0,
          netEnergyKwh: 0,
          totalReadingsCount: 0,
          chartPoints: [],
          recentLogs: [],
          atsHealth,
          financialSavings: defaultFinancialSavings,
          autonomyEstimate: defaultAutonomy,
          solarForecast: defaultSolarForecast,
          bmsAnalytics: defaultBms,
          applianceSimulation: defaultApplianceSimulation,
        },
      });
      return;
    }

    // Leitura instantânea mais recente
    const latestLog = rawLogs24h[0];
    const currentWatts = latestLog ? latestLog.solarInputWatts : 0;
    const currentOutputWatts = latestLog ? (latestLog.outputWatts ?? 0) : 0;
    const netWatts = currentWatts - currentOutputWatts;

    // Agregação multitemporal e integração de kWh do dia atual via AggregationEngine
    const dayAggregation = AggregationEngine.aggregate({
      logs: rawLogs24h,
      range: "24h",
      referenceDate: now,
      energyCostPerKwh: configuration?.energyCostPerKwh ?? 0.92,
      dynamicTariffConfig: configuration,
    });

    // Métricas de energia acumulada da janela do dia atual
    const telemetryPoints24h: SolarTelemetryPoint[] = rawLogs24h.map((log) => ({
      watts: new SolarGenerationWatts(log.solarInputWatts),
      outputWatts: log.outputWatts ?? 0,
      batteryPercentage: log.batteryPercentage,
      timestamp: log.executedAt,
    }));

    const collection24h = new SolarReadingCollection(telemetryPoints24h);
    const peakWattsObject = collection24h.calculatePeakWatts();
    let numericPeakWatts = 0;
    peakWattsObject.transferNumericWatts((value) => {
      numericPeakWatts = value;
    });
    if (dayAggregation.summary.peakSolarWatts > numericPeakWatts) {
      numericPeakWatts = dayAggregation.summary.peakSolarWatts;
    }

    const averageWatts24h = collection24h.calculateAverageWatts();
    const averageOutputWatts24h = collection24h.calculateAverageOutputWatts();

    const fallbackWhGen = collection24h.calculateAccumulatedEnergyWattHours(24);
    const dayGenKwh = dayAggregation.summary.totalSolarGeneratedKwh;
    const estimatedEnergyKwh =
      dayGenKwh > 0 ? Number(dayGenKwh.toFixed(3)) : Number((fallbackWhGen / 1000).toFixed(3));
    const estimatedEnergyWattHours =
      dayGenKwh > 0 ? Math.round(dayGenKwh * 1000) : fallbackWhGen;

    const fallbackWhCons = collection24h.calculateAccumulatedConsumedWattHours(24);
    const dayConsKwh = dayAggregation.summary.totalConsumedKwh;
    const estimatedConsumedKwh =
      dayConsKwh > 0 ? Number(dayConsKwh.toFixed(3)) : Number((fallbackWhCons / 1000).toFixed(3));
    const estimatedConsumedWattHours =
      dayConsKwh > 0 ? Math.round(dayConsKwh * 1000) : fallbackWhCons;

    const netEnergyKwh = Number((estimatedEnergyKwh - estimatedConsumedKwh).toFixed(3));
    const netEnergyWattHours = estimatedEnergyWattHours - estimatedConsumedWattHours;

    // Filtra especificamente a janela dos últimos 30 minutos para compor os 6 baldes médios do gráfico horizontal
    let rawLogs30m = rawLogs24h.filter(
      (log) => log.executedAt.getTime() >= thirtyMinutesAgo.getTime()
    );

    if (rawLogs30m.length === 0) {
      rawLogs30m = rawLogs24h.slice(0, 30);
    }

    const bucketDurationMs = 5 * 60 * 1000;
    const newestLogTime = rawLogs30m[0]?.executedAt ? rawLogs30m[0].executedAt.getTime() : nowTimestamp;
    const isWithinRecentWindow = newestLogTime >= (nowTimestamp - 30 * 60 * 1000);
    const windowEndTime = isWithinRecentWindow ? nowTimestamp : newestLogTime;
    const windowStartTime = windowEndTime - 30 * 60 * 1000;

    const chartPoints: SolarChartPoint[] = [];
    const totalBuckets = 6;

    for (let i = 0; i < totalBuckets; i++) {
      const bucketStart = windowStartTime + i * bucketDurationMs;
      const bucketEnd = bucketStart + bucketDurationMs;

      const bucketLogs = rawLogs30m.filter((log) => {
        const logTime = log.executedAt.getTime();
        return logTime >= bucketStart && logTime <= bucketEnd;
      });

      if (bucketLogs.length > 0) {
        const sumWatts = bucketLogs.reduce((acc, log) => acc + log.solarInputWatts, 0);
        const sumOut = bucketLogs.reduce((acc, log) => acc + (log.outputWatts ?? 0), 0);
        const avgBucketWatts = Math.round(sumWatts / bucketLogs.length);
        const avgBucketOut = Math.round(sumOut / bucketLogs.length);
        const representativeLog = bucketLogs[0];

        chartPoints.push({
          time: new Date(bucketEnd).toLocaleTimeString("pt-BR", {
            hour: "2-digit",
            minute: "2-digit",
          }),
          watts: avgBucketWatts,
          outputWatts: avgBucketOut,
          netWatts: avgBucketWatts - avgBucketOut,
          battery: representativeLog.batteryPercentage,
        });
      }
    }

    // Se nenhum balde foi capturado pela janela estrita de 30m, cria baldes proporcionais a partir das amostras disponíveis
    if (chartPoints.length === 0 && rawLogs30m.length > 0) {
      const sortedLogs = [...rawLogs30m].sort((a, b) => a.executedAt.getTime() - b.executedAt.getTime());
      const minLogTime = sortedLogs[0].executedAt.getTime();
      const maxLogTime = sortedLogs[sortedLogs.length - 1].executedAt.getTime();
      const spanMs = Math.max(maxLogTime - minLogTime, bucketDurationMs);
      const stepCount = Math.min(Math.ceil(spanMs / bucketDurationMs), 6);

      for (let i = 0; i < stepCount; i++) {
        const bStart = minLogTime + i * bucketDurationMs;
        const bEnd = bStart + bucketDurationMs;
        const bLogs = sortedLogs.filter((l) => {
          const t = l.executedAt.getTime();
          return t >= bStart && t <= bEnd;
        });

        if (bLogs.length > 0) {
          const sumWatts = bLogs.reduce((acc, l) => acc + l.solarInputWatts, 0);
          const sumOut = bLogs.reduce((acc, l) => acc + (l.outputWatts ?? 0), 0);
          const avgWatts = Math.round(sumWatts / bLogs.length);
          const avgOut = Math.round(sumOut / bLogs.length);
          const repLog = bLogs[bLogs.length - 1];

          chartPoints.push({
            time: new Date(bEnd).toLocaleTimeString("pt-BR", {
              hour: "2-digit",
              minute: "2-digit",
            }),
            watts: avgWatts,
            outputWatts: avgOut,
            netWatts: avgWatts - avgOut,
            battery: repLog.batteryPercentage,
          });
        }
      }
    }

    const recentLogs = rawLogs24h.slice(0, 30).map((log) => ({
      id: log.id,
      batteryPercentage: log.batteryPercentage,
      solarInputWatts: log.solarInputWatts,
      outputWatts: log.outputWatts ?? 0,
      actionTriggered: log.actionTriggered,
      executionDetails: log.executionDetails,
      executedAt: log.executedAt.toISOString(),
      batteryTempCelsius: log.batteryTempCelsius ?? null,
      batterySoh: log.batterySoh ?? null,
      batteryCycles: log.batteryCycles ?? null,
    }));

    const todayKwh = estimatedEnergyKwh;
    let monthKwh = todayKwh;
    let totalKwh = todayKwh;
    let monthWindowLogs: Array<{ solarInputWatts: number; executedAt: Date }> | undefined;
    let totalWindowLogs: Array<{ solarInputWatts: number; executedAt: Date }> | undefined;

    if (configuration) {
      const { year, month } = AggregationEngine.getBrasiliaParts(now);
      const startOfMonth = AggregationEngine.getBrasiliaMonthStart(year, month);

      const monthLogs = await loadTelemetryLogsForWindow(prisma, {
        userConfigurationId: configuration.id,
        windowStart: startOfMonth,
        windowEnd: new Date(nowTimestamp),
      });

      if (monthLogs.length > 0) {
        // Integração temporal sample-and-hold dentro de cada dia (gap ≤ 2h),
        // somando as amostras do mês. A média simples × horas decorridas
        // superestimava o mês quando a amostragem era vespertina.
        monthWindowLogs = monthLogs.map((log) => ({
          solarInputWatts: log.solarInputWatts,
          executedAt: log.executedAt,
        }));
        monthKwh = Math.max(todayKwh, integrateSolarEnergyKwh(monthWindowLogs).kwh);
        totalWindowLogs = monthWindowLogs;
      }

      // Total = soma MEDIDA de todas as janelas carregadas (mês + meses
      // anteriores dentro da janela de 30 dias do loader). A extrapolação
      // anterior (média diária do mês × dias desde o log mais antigo)
      // fabricava kWh não medidos — ex.: mês de 10 dias projetado p/ 23,6.
      // ponytail: histórico anterior ao bruto retido entra via agregados
      // diários quando o loader cobrir essa janela; até lá "Total" = janela.
      const oldestRawLog = await prisma.syncExecutionLog.findFirst({
        where: { userConfigurationId: configuration.id },
        orderBy: { executedAt: "asc" },
        select: { executedAt: true },
      });

      if (oldestRawLog && oldestRawLog.executedAt.getTime() < startOfMonth.getTime()) {
        const priorWindowStart = Math.min(
          oldestRawLog.executedAt.getTime(),
          nowTimestamp - 30 * 24 * 60 * 60 * 1000
        );
        const priorLogs = await loadTelemetryLogsForWindow(prisma, {
          userConfigurationId: configuration.id,
          windowStart: new Date(priorWindowStart),
          windowEnd: new Date(startOfMonth.getTime() - 1),
        });

        if (priorLogs.length > 0) {
          totalWindowLogs = [
            ...priorLogs.map((log) => ({
              solarInputWatts: log.solarInputWatts,
              executedAt: log.executedAt,
            })),
            ...(monthWindowLogs ?? []),
          ];
          totalKwh = Math.max(monthKwh, integrateSolarEnergyKwh(totalWindowLogs).kwh);
        }
      }
    }

    const financialSavings = calculateFinancialSavings(
      todayKwh,
      monthKwh,
      totalKwh,
      configuration?.energyCostPerKwh ?? 0.92,
      configuration?.currencySymbol ?? "R$",
      configuration,
      rawLogs24h,
      monthWindowLogs,
      totalWindowLogs
    );

    const latestBattery = latestLog ? latestLog.batteryPercentage : 0;
    const autonomyEstimate = calculateAutonomyEstimate(
      configuration?.batteryCapacityWh ?? 2048,
      latestBattery,
      currentWatts,
      currentOutputWatts
    );

    const liveSnapshot = EcoFlowMqttStreamService.getInstance().getLatestTelemetry(extractedUserId);
    const solarForecast = await buildSolarForecastMetrics(configuration);
    const bmsAnalytics = buildBmsAnalyticsMetrics(configuration, liveSnapshot, rawLogs24h, latestBattery);
    const applianceSimulation = buildApplianceSimulationMetrics(
      configuration?.applianceProfiles,
      configuration?.batteryCapacityWh ?? 2048,
      latestBattery,
      autonomyEstimate.runtimeMinutes
    );

    const finalStatisticsData: NonNullable<StatisticsResponseData["data"]> = {
      currentWatts,
      currentOutputWatts,
      netWatts,
      peakWatts: numericPeakWatts,
      averageWatts: averageWatts24h,
      averageOutputWatts: averageOutputWatts24h,
      estimatedEnergyWattHours,
      estimatedEnergyKwh,
      estimatedConsumedWattHours,
      estimatedConsumedKwh,
      netEnergyWattHours,
      netEnergyKwh,
      totalReadingsCount: rawLogs24h.length,
      chartPoints,
      recentLogs,
      atsHealth,
      financialSavings,
      autonomyEstimate,
      solarForecast,
      bmsAnalytics,
      applianceSimulation,
    };

    statisticsMemoryCache.set(extractedUserId, {
      data: finalStatisticsData,
      cachedAt: Date.now(),
    });

    response.setHeader("X-Cache", "MISS");
    response.status(200).json({
      success: true,
      data: finalStatisticsData,
    });
  } catch (error) {
    console.error("Erro ao gerar estatísticas solares:", error);
    response.status(500).json({
      success: false,
      message: "Erro ao compilar telemetria de estatísticas.",
    });
  }
}
