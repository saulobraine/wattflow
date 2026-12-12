import { describe, it, expect } from "vitest";
import { calculateAutonomyEstimate } from "../../pages/api/statistics";

describe("calculateAutonomyEstimate — regra pelo saldo líquido (PV − consumo)", () => {
  it("screenshot: SOC 51%, PV 124W, consumo 0W => RECARREGANDO, ~3h até 100% (392Wh ÷ 124W)", () => {
    const res = calculateAutonomyEstimate(768, 51, 124, 0);
    expect(res.mode).toBe("CHARGING");
    expect(res.isRecharging).toBe(true);
    expect(res.status).toBe("CHARGING");
    expect(res.remainingWh).toBe(392);
    expect(res.deficitWhToFull).toBe(376);
    expect(res.netChargeWatts).toBe(124);
    expect(res.chargeTimeMinutes).toBe(182);
    expect(res.formattedChargeTime).toBe("3h 02m");
    expect(res.runtimeMinutes).toBe(182);
  });

  it("caso misto: PV gerando mas consumo maior => DESCARGA pelo líquido", () => {
    const res = calculateAutonomyEstimate(2048, 75, 100, 484);
    expect(res.mode).toBe("DISCHARGING");
    expect(res.isRecharging).toBe(false);
    expect(res.netDrainWatts).toBe(384);
    expect(res.runtimeMinutes).toBe(240);
    expect(res.formattedRuntime).toBe("4h 00m");
    expect(res.chargeTimeMinutes).toBeNull();
  });

  it("saldo ~zero (histerese ±10W) => IDLE estável, sem tempo inventado", () => {
    const res = calculateAutonomyEstimate(2048, 60, 200, 205);
    expect(res.mode).toBe("IDLE");
    expect(res.isIdle).toBe(true);
    expect(res.runtimeMinutes).toBeNull();
    expect(res.formattedRuntime).toBe("Standby / Sem Carga");
  });

  it("SOC 100% com excedente => FULL/Manutenção, sem tempo negativo nem infinito", () => {
    const res = calculateAutonomyEstimate(768, 100, 124, 0);
    expect(res.mode).toBe("FULL");
    expect(res.status).toBe("FULL");
    expect(res.isRecharging).toBe(false);
    expect(res.runtimeMinutes).toBeNull();
    expect(res.chargeTimeMinutes).toBe(0);
    expect(res.formattedRuntime).toBe("Bateria Cheia");
  });

  it("SOC 0% => DEPLETED seguro, sem valores negativos", () => {
    const res = calculateAutonomyEstimate(2048, 0, 0, 200);
    expect(res.runtimeMinutes).toBe(0);
    expect(res.formattedRuntime).toBe("0h 00m");
    expect(res.status).toBe("DEPLETED");
    expect(res.remainingWh).toBe(0);
  });

  it("sem consumo e sem PV => IDLE", () => {
    const res = calculateAutonomyEstimate(2048, 80, 0, 0);
    expect(res.mode).toBe("IDLE");
    expect(res.isIdle).toBe(true);
    expect(res.runtimeMinutes).toBeNull();
  });
});
