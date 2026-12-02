import { describe, expect, it } from "vitest";
import {
  EMPTY_KIOSK_TELEMETRY_EXTRAS,
  buildKioskTelemetryExtras,
} from "../kioskTelemetry";

const BASE_TIME = Date.parse("2026-12-02T10:00:00Z");

describe("buildKioskTelemetryExtras (Fase 1: contrato dinâmico do Kiosk)", () => {
  it("expõe null em todos os campos quando não há delegate/fonte", async () => {
    const database = {} as never;
    const extras = await buildKioskTelemetryExtras(database, "user-1", null);
    expect(extras).toEqual(EMPTY_KIOSK_TELEMETRY_EXTRAS);
  });

  it("integra energia solar/consumo a partir do histórico persistido e calcula autonomia", async () => {
    const database = {
      syncExecutionLog: {
        findMany: async () => [
          { solarInputWatts: 1000, outputWatts: 500, executedAt: new Date(BASE_TIME) },
          {
            solarInputWatts: 2000,
            outputWatts: 500,
            executedAt: new Date(BASE_TIME + 60 * 60 * 1000),
          },
        ],
      },
      userConfiguration: {
        findUnique: async () => ({ batteryCapacityWh: 2000 }),
      },
    } as never;

    const extras = await buildKioskTelemetryExtras(database, "user-1", {
      batteryPercentage: 50,
      solarInputWatts: 2000,
      outputWatts: 500,
      mpptVoltageVolts: 48.3,
      mpptCurrentAmps: 12.5,
    });

    // avg(1000, 2000) = 1500W por 1h => 1.5 kWh
    expect(extras.solarTodayKwh).toBe(1.5);
    // avg(500, 500) = 500W por 1h => 0.5 kWh
    expect(extras.dailyConsumptionKwh).toBe(0.5);
    // 2000Wh * 50% / 500W = 2h
    expect(extras.autonomyHours).toBe(2);
    expect(extras.autonomyMinutes).toBe(120);
    expect(extras.mpptVoltageVolts).toBe(48.3);
    expect(extras.mpptCurrentAmps).toBe(12.5);
    // Sem fonte confiável hoje => null (não fabricar)
    expect(extras.mpptEfficiencyPct).toBeNull();
    expect(extras.mpptPowerPerSquareMeter).toBeNull();
  });

  it("mantém agregações nulas com menos de 2 amostras", async () => {
    const database = {
      syncExecutionLog: {
        findMany: async () => [
          { solarInputWatts: 800, outputWatts: 300, executedAt: new Date(BASE_TIME) },
        ],
      },
      userConfiguration: { findUnique: async () => ({ batteryCapacityWh: 2048 }) },
    } as never;

    const extras = await buildKioskTelemetryExtras(database, "user-1", {
      batteryPercentage: null,
      solarInputWatts: 800,
      outputWatts: 0,
    });

    expect(extras.solarTodayKwh).toBeNull();
    expect(extras.dailyConsumptionKwh).toBeNull();
    expect(extras.autonomyHours).toBeNull();
    expect(extras.autonomyMinutes).toBeNull();
  });
});