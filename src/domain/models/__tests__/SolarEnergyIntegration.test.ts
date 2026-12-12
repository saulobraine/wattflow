import { describe, expect, it } from "vitest";
import { SolarReadingCollection, type SolarTelemetryPoint } from "../SolarReadingCollection";
import { SolarGenerationWatts } from "../../values/SolarGenerationWatts";
import { integrateSolarEnergyKwh } from "../SolarEnergyIntegration";

const at = (h: number) => new Date(new Date("2026-12-10T00:00:00.000Z").getTime() + h * 3_600_000);
const point = (watts: number, h: number): SolarTelemetryPoint => ({
  watts: new SolarGenerationWatts(watts),
  outputWatts: 0,
  batteryPercentage: 80,
  timestamp: at(h),
});

describe("integrateSolarEnergyKwh vs média×span (SolarReadingCollection)", () => {
  it("amostragem concentrada ao meio-dia: média×span superestima, sample-and-hold não", () => {
    // 1000 W ao meio-dia e às 13h, 0 W no resto do dia (amostras esparsas).
    const points = [point(0, 6), point(1000, 12), point(1000, 13), point(0, 14)];
    const legacyKwh = new SolarReadingCollection(points).calculateAccumulatedEnergyWattHours(24) / 1000;
    const integratedKwh = integrateSolarEnergyKwh(
      points.map((p) => {
        let watts = 0;
        p.watts.transferNumericWatts((v) => {
          watts = v;
        });
        return { solarInputWatts: watts, executedAt: p.timestamp };
      })
    ).kwh;

    // Legado: média simples = 500 W × span de 8 h = 4,00 kWh (projeta pico sobre a manhã).
    expect(legacyKwh).toBe(4.0);
    // Sample-and-hold (gap ≤ 2h): 0×2h + 1000×1h + 1000×1h = 2,00 kWh.
    expect(integratedKwh).toBe(2.0);
    expect(integratedKwh).toBeLessThan(legacyKwh);
  });

  it("gap longo (>2h) é limitado a 2h, sem projetar a última amostra sobre a lacuna", () => {
    const logs = [
      { solarInputWatts: 1000, executedAt: at(8) },
      { solarInputWatts: 0, executedAt: at(18) },
    ];
    // 1000 W × 2h (gap clampado) = 2,00 kWh — não 10 h × 1000 W.
    expect(integrateSolarEnergyKwh(logs).kwh).toBe(2.0);
  });

  it("aplica a tarifa vigente em cada amostra quando rateForTimestamp é dado", () => {
    const logs = [
      { solarInputWatts: 1000, executedAt: at(12) },
      { solarInputWatts: 0, executedAt: at(13) },
    ];
    const result = integrateSolarEnergyKwh(logs, () => 1.08);
    expect(result.kwh).toBe(1.0);
    expect(result.savingsBrl).toBeCloseTo(1.08, 10);
  });

  it("menos de 2 amostras retorna zero", () => {
    expect(integrateSolarEnergyKwh([]).kwh).toBe(0);
    expect(integrateSolarEnergyKwh([{ solarInputWatts: 1000, executedAt: at(12) }]).kwh).toBe(0);
  });
});
