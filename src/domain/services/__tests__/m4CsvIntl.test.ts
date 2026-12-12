import { describe, expect, it, vi } from "vitest";
import { AggregationEngine } from "../AggregationEngine";
import { AnalyticalReportService } from "../AnalyticalReportService";
import { TariffScheduleService } from "../TariffScheduleService";

describe("N22 — CSV: BOM UTF-8 + formula-injection neutralizada", () => {
  it("statistics/export (AggregationEngine.exportToCsv) prefixa BOM e neutraliza celula maliciosa", () => {
    const csv = AggregationEngine.exportToCsv(
      [
        {
          timestamp: "=2+5+cmd|' /C calc'!A0",
          batteryPercentage: 80,
          solarWatts: 500,
          outputWatts: 100,
          netWatts: 400,
        } as never,
      ],
      { range: "24h", energyCostPerKwh: 0.92 }
    );

    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("'=2+5+cmd");
    expect(csv).not.toContain("\n=2+5");
    expect(csv).not.toContain(",=2+5");
  });

  it("reports/export (AnalyticalReportService.generateCsv) prefixa BOM e neutraliza nota maliciosa", () => {
    const service = AnalyticalReportService.getInstance();
    const report = {
      summary: {
        startDateIso: "2026-12-08T00:00:00.000Z",
        endDateIso: "2026-12-09T00:00:00.000Z",
        totalSolarGeneratedKwh: 10,
        totalEstimatedSavingsBrl: 9.2,
        atsOperationMetrics: {
          hoursOnBattery: 5,
          batteryDutyCyclePercentage: 20,
          hoursOnGrid: 19,
          gridDutyCyclePercentage: 80,
          totalAtsSwitchesCount: 2,
        },
        peakResidentialOutputWatts: 800,
        bmsHealthSummary: { maxTempCelsius: 30, averageSocPercentage: 70 },
      },
      dataPoints: [
        {
          formattedDatePtBr: "09/12/2026 10:00:00",
          batterySoc: 80,
          solarWatts: 500,
          outputWatts: 100,
          netWatts: 400,
          activeSource: "BATTERY",
          tariffPeriod: "FORA_PONTA",
          savingsBrl: 0.46,
          batteryTempCelsius: 28,
          bmsEventNote: "=HYPERLINK(\"http://malicioso\",\"clique\")",
        },
      ],
    } as never;

    const csv = service.generateCsv(report);

    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("'=HYPERLINK");
  });
});

describe("SEN-37 — formatadores Intl reutilizados (uma instancia por servico)", () => {
  it("TariffScheduleService.getBrasiliaTime constroi no maximo 1 Intl para chamadas repetidas", () => {
    const spy = vi.spyOn(Intl, "DateTimeFormat");
    try {
      const service = TariffScheduleService.getInstance();
      const fixed = new Date("2026-12-09T15:30:00.000Z");
      const first = service.getBrasiliaTime(fixed);
      service.getBrasiliaTime(fixed);
      const third = service.getBrasiliaTime(fixed);
      expect(third).toEqual(first);
      // 2026-12-09 e quarta-feira; 15:30Z = 12:30 em America/Sao_Paulo.
      expect(first).toMatchObject({ dayOfWeek: 3, hours: 12, minutes: 30, timeString: "12:30" });
      expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("AggregationEngine.getBrasiliaParts constroi no maximo 1 Intl para chamadas repetidas", () => {
    const spy = vi.spyOn(Intl, "DateTimeFormat");
    try {
      const fixed = new Date("2026-12-09T15:30:00.000Z");
      const first = AggregationEngine.getBrasiliaParts(fixed);
      AggregationEngine.getBrasiliaParts(fixed);
      expect(AggregationEngine.getBrasiliaParts(fixed)).toEqual(first);
      expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("AnalyticalReportService.formatPtBrDateTime e deterministica (fuso/locale fixos) e reusa 1 Intl", () => {
    const service = AnalyticalReportService.getInstance();
    const fixed = new Date("2026-12-09T15:30:45.000Z");
    expect(service.formatPtBrDateTime(fixed)).toBe("09/12/2026 12:30:45");
    expect(service.formatPtBrDate(fixed)).toBe("09/12/2026");

    const spy = vi.spyOn(Intl, "DateTimeFormat");
    try {
      service.formatPtBrDateTime(fixed);
      service.formatPtBrDateTime(fixed);
      service.formatPtBrDateTime(fixed);
      expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
    } finally {
      spy.mockRestore();
    }
  });
});
