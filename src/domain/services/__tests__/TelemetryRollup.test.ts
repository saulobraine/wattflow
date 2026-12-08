import { describe, expect, it } from "vitest";
import {
  DAY_MS,
  HOUR_MS,
  buildDailyBucketFromHourly,
  buildHourlyBucket,
  floorToDay,
  floorToHour,
  synthesizeLogsFromDaily,
  type TelemetryAggregateFields,
} from "../TelemetryRollup";

describe("TelemetryRollup — matemática do rollup", () => {
  it("agrega média ponderada (trapézio), energia, min/max e acOnMinutes por hora", () => {
    const bucketStart = new Date("2026-12-02T09:00:00.000Z");
    const bucket = buildHourlyBucket(bucketStart, [
      {
        executedAt: "2026-12-02T09:00:00.000Z",
        solarInputWatts: 1000,
        outputWatts: 400,
        batteryPercentage: 80,
        batteryTempCelsius: 30,
      },
      {
        executedAt: "2026-12-02T09:30:00.000Z",
        solarInputWatts: 2000,
        outputWatts: 600,
        batteryPercentage: 60,
        batteryTempCelsius: 34,
        actionTriggered: "ENABLE_ECOFLOW_AC",
      },
    ]);

    expect(bucket).not.toBeNull();
    expect(bucket?.avgSolarInputWatts).toBeCloseTo(1500, 5);
    expect(bucket?.avgOutputWatts).toBeCloseTo(500, 5);
    expect(bucket?.avgBatteryPercentage).toBeCloseTo(70, 5);
    expect(bucket?.avgBatteryTempCelsius).toBeCloseTo(32, 5);
    expect(bucket?.minSoc).toBe(60);
    expect(bucket?.maxSoc).toBe(80);
    expect(bucket?.minTempCelsius).toBe(30);
    expect(bucket?.maxTempCelsius).toBe(34);
    // Trapézio: ((1000+2000)/2 * 0.5h) / 1000 = 0.75 kWh
    expect(bucket?.solarKwh).toBeCloseTo(0.75, 5);
    expect(bucket?.consumptionKwh).toBeCloseTo(0.25, 5);
    expect(bucket?.sampleCount).toBe(2);
    // AC ligado na 2ª amostra por 30 min
    expect(bucket?.acOnMinutes).toBe(30);
  });

  it("com uma única amostra assume energia do bucket inteiro (1h)", () => {
    const bucket = buildHourlyBucket(new Date("2026-12-02T09:00:00.000Z"), [
      {
        executedAt: "2026-12-02T09:10:00.000Z",
        solarInputWatts: 800,
        outputWatts: 0,
        batteryPercentage: 50,
      },
    ]);

    expect(bucket?.avgSolarInputWatts).toBe(800);
    expect(bucket?.solarKwh).toBeCloseTo(0.8, 5);
    expect(bucket?.consumptionKwh).toBe(0);
    expect(bucket?.acOnMinutes).toBe(0);
    expect(bucket?.minSoc).toBe(50);
    expect(bucket?.maxSoc).toBe(50);
    expect(bucket?.avgBatteryTempCelsius).toBeNull();
  });

  it("retorna null quando não há amostras no bucket", () => {
    expect(buildHourlyBucket(new Date("2026-12-02T09:00:00.000Z"), [])).toBeNull();
  });

  it("rola horário -> diário ponderando por sampleCount e somando energia", () => {
    const dayStart = new Date("2026-12-01T00:00:00.000Z");
    const hourly: TelemetryAggregateFields[] = [
      {
        bucketStart: new Date("2026-12-01T00:00:00.000Z"),
        avgSolarInputWatts: 100,
        avgOutputWatts: 50,
        avgBatteryPercentage: 60,
        avgBatteryTempCelsius: 22.5,
        minSoc: 55,
        maxSoc: 65,
        minTempCelsius: 20,
        maxTempCelsius: 25,
        solarKwh: 0.1,
        consumptionKwh: 0.05,
        sampleCount: 4,
        acOnMinutes: 10,
        firstAt: new Date("2026-12-01T00:00:00.000Z"),
        lastAt: new Date("2026-12-01T00:15:00.000Z"),
      },
      {
        bucketStart: new Date("2026-12-01T01:00:00.000Z"),
        avgSolarInputWatts: 300,
        avgOutputWatts: 150,
        avgBatteryPercentage: 80,
        avgBatteryTempCelsius: 30,
        minSoc: 75,
        maxSoc: 85,
        minTempCelsius: 25,
        maxTempCelsius: 35,
        solarKwh: 0.3,
        consumptionKwh: 0.15,
        sampleCount: 6,
        acOnMinutes: 20,
        firstAt: new Date("2026-12-01T01:00:00.000Z"),
        lastAt: new Date("2026-12-01T01:30:00.000Z"),
      },
    ];

    const daily = buildDailyBucketFromHourly(dayStart, hourly);

    expect(daily?.bucketStart.getTime()).toBe(dayStart.getTime());
    // (100*4 + 300*6) / 10 = 220
    expect(daily?.avgSolarInputWatts).toBeCloseTo(220, 5);
    expect(daily?.avgOutputWatts).toBeCloseTo(110, 5);
    expect(daily?.avgBatteryPercentage).toBeCloseTo(72, 5);
    expect(daily?.minSoc).toBe(55);
    expect(daily?.maxSoc).toBe(85);
    expect(daily?.minTempCelsius).toBe(20);
    expect(daily?.maxTempCelsius).toBe(35);
    // Temperatura média ponderada por sampleCount: (22.5*4 + 30*6) / 10 = 27
    expect(daily?.avgBatteryTempCelsius).toBeCloseTo(27, 5);
    expect(daily?.solarKwh).toBeCloseTo(0.4, 5);
    expect(daily?.consumptionKwh).toBeCloseTo(0.2, 5);
    expect(daily?.sampleCount).toBe(10);
    expect(daily?.acOnMinutes).toBe(30);
    expect(daily?.firstAt.getTime()).toBe(hourly[0].firstAt.getTime());
    expect(daily?.lastAt.getTime()).toBe(hourly[1].lastAt.getTime());
  });

  it("reconstrói 24 logs horários por dia a partir do agregado diário", () => {
    const logs = synthesizeLogsFromDaily([
      {
        bucketStart: new Date("2026-12-01T00:00:00.000Z"),
        avgSolarInputWatts: 200,
        avgOutputWatts: 100,
        avgBatteryPercentage: 70.4,
        avgBatteryTempCelsius: 25,
      },
    ]);

    expect(logs).toHaveLength(24);
    expect(logs[0].executedAt.getTime()).toBe(new Date("2026-12-01T00:00:00.000Z").getTime());
    expect(logs[0].solarInputWatts).toBe(200);
    expect(logs[0].batteryPercentage).toBe(70);
    expect(logs[23].executedAt.getTime()).toBe(
      new Date("2026-12-01T23:00:00.000Z").getTime()
    );
  });

  it("trunca buckets em hora e dia UTC", () => {
    const date = new Date("2026-12-02T09:37:42.500Z");
    expect(floorToHour(date).toISOString()).toBe("2026-12-02T09:00:00.000Z");
    expect(floorToDay(date).toISOString()).toBe("2026-12-02T00:00:00.000Z");
    expect(HOUR_MS).toBe(3_600_000);
  });

  it("média ponderada pelo tempo (trapézio) com intervalos irregulares", () => {
    const bucket = buildHourlyBucket(new Date("2026-12-02T09:00:00.000Z"), [
      {
        executedAt: "2026-12-02T09:00:00.000Z",
        solarInputWatts: 100,
        outputWatts: 0,
        batteryPercentage: 50,
      },
      {
        executedAt: "2026-12-02T09:10:00.000Z",
        solarInputWatts: 200,
        outputWatts: 0,
        batteryPercentage: 50,
      },
      {
        executedAt: "2026-12-02T09:40:00.000Z",
        solarInputWatts: 500,
        outputWatts: 0,
        batteryPercentage: 50,
      },
    ]);

    // ((100+200)/2)*(10/60) + ((200+500)/2)*(30/60) = 25 + 175 = 200 W·h
    // 200 Wh / (40/60 h) = 300 W
    expect(bucket?.avgSolarInputWatts).toBeCloseTo(300, 5);
    expect(bucket?.solarKwh).toBeCloseTo(0.2, 5);
  });

  it("converte energia para kWh pela regra W·h/1000", () => {
    const bucket = buildHourlyBucket(new Date("2026-12-02T09:00:00.000Z"), [
      {
        executedAt: "2026-12-02T09:00:00.000Z",
        solarInputWatts: 1000,
        outputWatts: 200,
        batteryPercentage: 50,
      },
      {
        executedAt: "2026-12-02T09:30:00.000Z",
        solarInputWatts: 1000,
        outputWatts: 200,
        batteryPercentage: 50,
      },
    ]);

    // ((1000+1000)/2 * 0.5h) / 1000 = 0.5 kWh
    expect(bucket?.solarKwh).toBeCloseTo(0.5, 5);
    expect(bucket?.consumptionKwh).toBeCloseTo(0.1, 5);
  });

  it("amostra única usa a hora cheia mesmo perto do fim do bucket", () => {
    const bucket = buildHourlyBucket(new Date("2026-12-02T09:00:00.000Z"), [
      {
        executedAt: "2026-12-02T09:59:59.000Z",
        solarInputWatts: 400,
        outputWatts: 0,
        batteryPercentage: 50,
      },
    ]);

    expect(bucket?.solarKwh).toBeCloseTo(0.4, 5);
    expect(bucket?.firstAt.getTime()).toBe(bucket?.lastAt.getTime());
  });

  it("arredonda min/max SOC por amostra e preserva min/max de temperatura", () => {
    const bucket = buildHourlyBucket(new Date("2026-12-02T09:00:00.000Z"), [
      {
        executedAt: "2026-12-02T09:00:00.000Z",
        solarInputWatts: 0,
        outputWatts: 0,
        batteryPercentage: 70.4,
        batteryTempCelsius: 21.2,
      },
      {
        executedAt: "2026-12-02T09:30:00.000Z",
        solarInputWatts: 0,
        outputWatts: 0,
        batteryPercentage: 70.6,
        batteryTempCelsius: 38.9,
      },
    ]);

    expect(bucket?.minSoc).toBe(70);
    expect(bucket?.maxSoc).toBe(71);
    expect(bucket?.minTempCelsius).toBeCloseTo(21.2, 5);
    expect(bucket?.maxTempCelsius).toBeCloseTo(38.9, 5);
    expect(bucket?.avgBatteryTempCelsius).toBeCloseTo(30.05, 5);
  });

  it("respeita fronteiras exatas do bucket de 1h (>= início, < fim)", () => {
    const start = new Date("2026-12-02T09:00:00.000Z");
    const bucket = buildHourlyBucket(start, [
      {
        executedAt: "2026-12-02T09:00:00.000Z",
        solarInputWatts: 100,
        outputWatts: 0,
        batteryPercentage: 50,
      },
      {
        executedAt: "2026-12-02T09:59:59.999Z",
        solarInputWatts: 200,
        outputWatts: 0,
        batteryPercentage: 50,
      },
      {
        executedAt: "2026-12-02T10:00:00.000Z",
        solarInputWatts: 999,
        outputWatts: 0,
        batteryPercentage: 50,
      },
      {
        executedAt: "2026-12-02T08:59:59.999Z",
        solarInputWatts: 999,
        outputWatts: 0,
        batteryPercentage: 50,
      },
    ]);

    expect(bucket?.sampleCount).toBe(2);
    expect(bucket?.firstAt.toISOString()).toBe("2026-12-02T09:00:00.000Z");
    expect(bucket?.lastAt.toISOString()).toBe("2026-12-02T09:59:59.999Z");
  });

  it("não há DST em UTC: hora e dia têm duração fixa", () => {
    // 2026-03-08 é o spring-forward dos EUA; em UTC a fronteira não se desloca.
    expect(floorToHour(new Date("2026-03-08T07:30:00.000Z")).toISOString()).toBe(
      "2026-03-08T07:00:00.000Z"
    );
    const dayStart = new Date("2026-03-08T00:00:00.000Z");
    expect(floorToDay(new Date(dayStart.getTime() + DAY_MS - 1)).toISOString()).toBe(
      "2026-03-08T00:00:00.000Z"
    );
    expect(floorToDay(new Date(dayStart.getTime() + DAY_MS)).toISOString()).toBe(
      "2026-03-09T00:00:00.000Z"
    );
    expect(DAY_MS).toBe(24 * HOUR_MS);
  });

  it("rola diário somando energia e agregando min/max globais com horas faltantes", () => {
    const dayStart = new Date("2026-12-01T00:00:00.000Z");
    const mk = (hour: number, over: Partial<TelemetryAggregateFields>): TelemetryAggregateFields => ({
      bucketStart: new Date(dayStart.getTime() + hour * HOUR_MS),
      avgSolarInputWatts: 100,
      avgOutputWatts: 50,
      avgBatteryPercentage: 60,
      avgBatteryTempCelsius: 22,
      minSoc: 58,
      maxSoc: 62,
      minTempCelsius: 20,
      maxTempCelsius: 25,
      solarKwh: 0,
      consumptionKwh: 0,
      sampleCount: 1,
      acOnMinutes: 0,
      firstAt: new Date(dayStart.getTime() + hour * HOUR_MS),
      lastAt: new Date(dayStart.getTime() + hour * HOUR_MS + 10 * 60 * 1000),
      ...over,
    });

    const daily = buildDailyBucketFromHourly(dayStart, [
      mk(0, { sampleCount: 3, minSoc: 40, maxSoc: 90, solarKwh: 0.5, minTempCelsius: 12 }),
      mk(5, { sampleCount: 1, minSoc: 55, maxSoc: 60, solarKwh: 0.2, maxTempCelsius: 41 }),
    ]);

    expect(daily?.sampleCount).toBe(4);
    expect(daily?.solarKwh).toBeCloseTo(0.7, 5);
    expect(daily?.minSoc).toBe(40);
    expect(daily?.maxSoc).toBe(90);
    expect(daily?.minTempCelsius).toBe(12);
    expect(daily?.maxTempCelsius).toBe(41);
    expect(daily?.firstAt.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(daily?.lastAt.toISOString()).toBe("2026-12-01T05:10:00.000Z");
  });

  it("retorna null no diário quando não há buckets no dia", () => {
    expect(buildDailyBucketFromHourly(new Date("2026-12-01T00:00:00.000Z"), [])).toBeNull();
  });
});
