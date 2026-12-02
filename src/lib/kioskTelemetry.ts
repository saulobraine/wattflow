import type { PrismaClient } from "@prisma/client";

/**
 * Contrato de telemetria enriquecida do Kiosk (Fase 1 do "estático -> dinâmico").
 *
 * Regra do projeto: nenhum valor é inventado. Campos sem fonte confiável HOJE
 * são expostos como `null` e documentados abaixo.
 *
 * Fontes:
 *  - solarTodayKwh / dailyConsumptionKwh: integração trapezoidal dos SyncExecutionLog
 *    persistidos desde 00:00 (hora local do servidor). null com < 2 amostras.
 *  - autonomyHours/Minutes: energia disponível (capacidade × SoC) / carga média real.
 *  - mpptVoltageVolts / mpptCurrentAmps: somente se o payload MQTT expuser MPPT V/A.
 *  - mpptEfficiencyPct: a EcoFlow Open API não expõe eficiência MPPT confiável -> null.
 *  - mpptPowerPerSquareMeter: lastSolarIrradianceMj é energia (MJ/m²), não potência
 *    instantânea (W/m²); sem sensor de irradiância -> null.
 */
export interface KioskTelemetryExtras {
  solarTodayKwh: number | null;
  mpptEfficiencyPct: number | null;
  mpptVoltageVolts: number | null;
  mpptCurrentAmps: number | null;
  mpptPowerPerSquareMeter: number | null;
  dailyConsumptionKwh: number | null;
  autonomyHours: number | null;
  autonomyMinutes: number | null;
}

export interface KioskTelemetrySnapshotLike {
  batteryPercentage: number | null;
  solarInputWatts: number;
  outputWatts: number;
  mpptVoltageVolts?: number | null;
  mpptCurrentAmps?: number | null;
}

export const EMPTY_KIOSK_TELEMETRY_EXTRAS: KioskTelemetryExtras = {
  solarTodayKwh: null,
  mpptEfficiencyPct: null,
  mpptVoltageVolts: null,
  mpptCurrentAmps: null,
  mpptPowerPerSquareMeter: null,
  dailyConsumptionKwh: null,
  autonomyHours: null,
  autonomyMinutes: null,
};

interface TelemetryLogRow {
  solarInputWatts: number;
  outputWatts: number;
  executedAt: Date;
}

interface LogDelegate {
  findMany?: (args: unknown) => Promise<TelemetryLogRow[]>;
}

interface ConfigDelegate {
  findUnique?: (args: unknown) => Promise<{ batteryCapacityWh?: number | null } | null>;
}

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
}

function integrateEnergyKwh(
  samples: Array<{ watts: number; at: Date }>
): number | null {
  if (samples.length < 2) {
    return null;
  }

  let totalKwh = 0;
  for (let index = 1; index < samples.length; index += 1) {
    const previous = samples[index - 1];
    const current = samples[index];
    const elapsedHours = (current.at.getTime() - previous.at.getTime()) / 3_600_000;
    if (elapsedHours <= 0) {
      continue;
    }
    const averageWatts = (previous.watts + current.watts) / 2;
    totalKwh += (averageWatts * elapsedHours) / 1000;
  }

  return Number(totalKwh.toFixed(3));
}

function averageWatts(samples: Array<{ watts: number }>): number | null {
  const positive = samples.map((s) => s.watts).filter((w) => w > 0);
  if (positive.length === 0) {
    return null;
  }
  return positive.reduce((sum, w) => sum + w, 0) / positive.length;
}

function computeAutonomy(
  batteryPercentage: number | null,
  capacityWh: number | null,
  dischargeWatts: number | null
): { hours: number | null; minutes: number | null } {
  const hasSoc = typeof batteryPercentage === "number" && batteryPercentage > 0;
  const hasCapacity = typeof capacityWh === "number" && capacityWh > 0;
  const hasLoad = typeof dischargeWatts === "number" && dischargeWatts > 0;
  if (!hasSoc || !hasCapacity || !hasLoad) {
    return { hours: null, minutes: null };
  }

  const availableWh = (capacityWh as number) * ((batteryPercentage as number) / 100);
  const hours = availableWh / (dischargeWatts as number);
  return {
    hours: Number(hours.toFixed(2)),
    minutes: Math.round(hours * 60),
  };
}

/**
 * Constrói os extras sem nunca lançar: em qualquer falha/ausência de fonte,
 * devolve o contrato integralmente nulo.
 */
export async function buildKioskTelemetryExtras(
  database: PrismaClient,
  userId: string,
  snapshot: KioskTelemetrySnapshotLike | null
): Promise<KioskTelemetryExtras> {
  try {
    const logDelegate = (database as PrismaClient & { syncExecutionLog?: LogDelegate })
      .syncExecutionLog;
    const configDelegate = (database as PrismaClient & { userConfiguration?: ConfigDelegate })
      .userConfiguration;

    const logs =
      typeof logDelegate?.findMany === "function"
        ? await logDelegate.findMany({
            where: { userConfiguration: { userId }, executedAt: { gte: startOfToday() } },
            orderBy: { executedAt: "asc" },
            select: { solarInputWatts: true, outputWatts: true, executedAt: true },
          })
        : [];

    let capacityWh: number | null = null;
    if (typeof configDelegate?.findUnique === "function") {
      const config = await configDelegate.findUnique({
        where: { userId },
        select: { batteryCapacityWh: true },
      });
      capacityWh = typeof config?.batteryCapacityWh === "number" ? config.batteryCapacityWh : null;
    }

    const solarSamples = logs.map((row) => ({ watts: row.solarInputWatts, at: row.executedAt }));
    const consumptionSamples = logs.map((row) => ({ watts: row.outputWatts, at: row.executedAt }));

    const liveLoad =
      snapshot && snapshot.outputWatts > 0 ? snapshot.outputWatts : averageWatts(consumptionSamples);
    const autonomy = computeAutonomy(
      snapshot ? snapshot.batteryPercentage : null,
      capacityWh,
      liveLoad
    );

    const mpptVoltage =
      snapshot && typeof snapshot.mpptVoltageVolts === "number" && snapshot.mpptVoltageVolts > 0
        ? snapshot.mpptVoltageVolts
        : null;
    const mpptCurrent =
      snapshot && typeof snapshot.mpptCurrentAmps === "number" && snapshot.mpptCurrentAmps >= 0
        ? snapshot.mpptCurrentAmps
        : null;

    return {
      solarTodayKwh: integrateEnergyKwh(solarSamples),
      mpptEfficiencyPct: null,
      mpptVoltageVolts: mpptVoltage,
      mpptCurrentAmps: mpptCurrent,
      mpptPowerPerSquareMeter: null,
      dailyConsumptionKwh: integrateEnergyKwh(consumptionSamples),
      autonomyHours: autonomy.hours,
      autonomyMinutes: autonomy.minutes,
    };
  } catch (error) {
    console.warn("[KioskTelemetry] Falha ao montar extras; expondo null:", error);
    return { ...EMPTY_KIOSK_TELEMETRY_EXTRAS };
  }
}