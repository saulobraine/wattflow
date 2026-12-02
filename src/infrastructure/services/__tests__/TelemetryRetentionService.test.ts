import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  loadTelemetryLogsForWindow,
  pruneHourlyAggregates,
  resolveRetentionConfig,
  runTelemetryRollup,
} from "../TelemetryRetentionService";

interface RawRow {
  id: string;
  userConfigurationId: string;
  executedAt: Date;
  solarInputWatts: number;
  outputWatts: number;
  batteryPercentage: number;
  batteryTempCelsius: number | null;
  actionTriggered: string;
}

interface AggRow {
  userConfigurationId: string;
  bucketStart: Date;
  avgSolarInputWatts: number;
  avgOutputWatts: number;
  avgBatteryPercentage: number;
  avgBatteryTempCelsius: number | null;
  minSoc: number | null;
  maxSoc: number | null;
  minTempCelsius: number | null;
  maxTempCelsius: number | null;
  solarKwh: number;
  consumptionKwh: number;
  sampleCount: number;
  acOnMinutes: number;
  firstAt: Date;
  lastAt: Date;
}

function matchRaw(row: RawRow, where: Record<string, unknown>): boolean {
  if (row.userConfigurationId !== where.userConfigurationId) {
    return false;
  }
  const executed = where.executedAt as { gte?: Date; lt?: Date; lte?: Date } | undefined;
  if (executed) {
    if (executed.gte && row.executedAt.getTime() < executed.gte.getTime()) return false;
    if (executed.lt && row.executedAt.getTime() >= executed.lt.getTime()) return false;
    if (executed.lte && row.executedAt.getTime() > executed.lte.getTime()) return false;
  }
  return true;
}

function createFakeDb(configs: string[], rawSeed: RawRow[], hourlySeed: AggRow[] = []) {
  const raw = [...rawSeed];
  const hourly = [...hourlySeed];
  const daily: AggRow[] = [];

  const db = {
    userConfiguration: {
      findMany: async (args: { where?: { id?: { in?: string[] } } }) => {
        const ids = args?.where?.id?.in;
        return configs.filter((id) => !ids || ids.includes(id)).map((id) => ({ id }));
      },
    },
    syncExecutionLog: {
      findMany: async (args: {
        where: Record<string, unknown>;
        take?: number;
        cursor?: { id: string };
      }) => {
        let rows = raw.filter((row) => matchRaw(row, args.where));
        rows.sort(
          (a, b) => a.executedAt.getTime() - b.executedAt.getTime() || a.id.localeCompare(b.id)
        );
        if (args.cursor?.id) {
          const index = rows.findIndex((row) => row.id === args.cursor?.id);
          rows = rows.slice(index + 1);
        }
        return rows.slice(0, args.take ?? rows.length);
      },
      findFirst: async (args: { where: Record<string, unknown> }) => {
        const rows = raw
          .filter((row) => matchRaw(row, args.where))
          .sort((a, b) => a.executedAt.getTime() - b.executedAt.getTime());
        return rows[0] ?? null;
      },
      deleteMany: async (args: { where: Record<string, unknown> }) => {
        const before = raw.length;
        for (let i = raw.length - 1; i >= 0; i--) {
          if (matchRaw(raw[i], args.where)) {
            raw.splice(i, 1);
          }
        }
        return { count: before - raw.length };
      },
    },
    telemetryHourlyAggregate: {
      findMany: async (args: { where: Record<string, unknown> }) => {
        const where = args.where as {
          userConfigurationId: string;
          bucketStart?: { in?: Date[]; gte?: Date; lt?: Date };
        };
        return hourly.filter((row) => {
          if (row.userConfigurationId !== where.userConfigurationId) return false;
          const bucket = where.bucketStart;
          if (bucket?.in && !bucket.in.some((d) => d.getTime() === row.bucketStart.getTime())) {
            return false;
          }
          if (bucket?.gte && row.bucketStart.getTime() < bucket.gte.getTime()) return false;
          if (bucket?.lt && row.bucketStart.getTime() >= bucket.lt.getTime()) return false;
          return true;
        });
      },
      findFirst: async (args: {
        where: { userConfigurationId: string };
      }) => {
        const rows = hourly
          .filter((row) => row.userConfigurationId === args.where.userConfigurationId)
          .sort((a, b) => b.bucketStart.getTime() - a.bucketStart.getTime());
        return rows[0] ?? null;
      },
      createMany: async (args: { data: AggRow[] }) => {
        let count = 0;
        for (const data of args.data) {
          const exists = hourly.some(
            (row) =>
              row.userConfigurationId === data.userConfigurationId &&
              row.bucketStart.getTime() === data.bucketStart.getTime()
          );
          if (!exists) {
            hourly.push({ ...data });
            count++;
          }
        }
        return { count };
      },
      deleteMany: async (args: { where: { bucketStart?: { lt?: Date } } }) => {
        const before = hourly.length;
        const lt = args.where.bucketStart?.lt;
        for (let i = hourly.length - 1; i >= 0; i--) {
          if (lt && hourly[i].bucketStart.getTime() < lt.getTime()) {
            hourly.splice(i, 1);
          }
        }
        return { count: before - hourly.length };
      },
    },
    telemetryDailyAggregate: {
      findMany: async (args: {
        where: { userConfigurationId: string; bucketStart?: { gte?: Date; lt?: Date } };
      }) => {
        const where = args.where;
        return daily.filter((row) => {
          if (row.userConfigurationId !== where.userConfigurationId) return false;
          if (where.bucketStart?.gte && row.bucketStart.getTime() < where.bucketStart.gte.getTime())
            return false;
          if (where.bucketStart?.lt && row.bucketStart.getTime() >= where.bucketStart.lt.getTime())
            return false;
          return true;
        });
      },
      upsert: async (args: {
        where: { userConfigurationId_bucketStart: { userConfigurationId: string; bucketStart: Date } };
        create: AggRow;
        update: AggRow;
      }) => {
        const key = args.where.userConfigurationId_bucketStart;
        const index = daily.findIndex(
          (row) =>
            row.userConfigurationId === key.userConfigurationId &&
            row.bucketStart.getTime() === key.bucketStart.getTime()
        );
        if (index >= 0) {
          daily[index] = { ...daily[index], ...args.update };
          return daily[index];
        }
        daily.push({ ...args.create });
        return args.create;
      },
    },
  };

  return { db: db as unknown as PrismaClient, raw, hourly, daily };
}

function rawRow(
  overrides: Partial<RawRow> & Pick<RawRow, "id" | "executedAt">
): RawRow {
  return {
    userConfigurationId: "cfg-1",
    solarInputWatts: 1000,
    outputWatts: 500,
    batteryPercentage: 70,
    batteryTempCelsius: 25,
    actionTriggered: "HOLD_CURRENT_STATE",
    ...overrides,
  };
}

const DAY = 24 * 60 * 60 * 1000;

function hourAgg(bucketStart: Date, overrides: Partial<AggRow> = {}): AggRow {
  return {
    userConfigurationId: "cfg-1",
    bucketStart,
    avgSolarInputWatts: 100,
    avgOutputWatts: 50,
    avgBatteryPercentage: 60,
    avgBatteryTempCelsius: 22,
    minSoc: 55,
    maxSoc: 65,
    minTempCelsius: 20,
    maxTempCelsius: 25,
    solarKwh: 0.1,
    consumptionKwh: 0.05,
    sampleCount: 2,
    acOnMinutes: 5,
    firstAt: bucketStart,
    lastAt: new Date(bucketStart.getTime() + 30 * 60 * 1000),
    ...overrides,
  };
}

describe("TelemetryRetentionService — rollup, poda e idempotência", () => {
  const originalRaw = process.env.TELEMETRY_RAW_RETENTION_DAYS;
  const originalHourly = process.env.TELEMETRY_HOURLY_RETENTION_DAYS;

  beforeEach(() => {
    delete process.env.TELEMETRY_RAW_RETENTION_DAYS;
    delete process.env.TELEMETRY_HOURLY_RETENTION_DAYS;
  });

  afterEach(() => {
    if (originalRaw === undefined) {
      delete process.env.TELEMETRY_RAW_RETENTION_DAYS;
    } else {
      process.env.TELEMETRY_RAW_RETENTION_DAYS = originalRaw;
    }
    if (originalHourly === undefined) {
      delete process.env.TELEMETRY_HOURLY_RETENTION_DAYS;
    } else {
      process.env.TELEMETRY_HOURLY_RETENTION_DAYS = originalHourly;
    }
  });

  it("resolveRetentionConfig usa defaults 30/180 e respeita o ambiente", () => {
    expect(resolveRetentionConfig({})).toEqual({
      rawRetentionDays: 30,
      hourlyRetentionDays: 180,
    });
    expect(
      resolveRetentionConfig({
        TELEMETRY_RAW_RETENTION_DAYS: "7",
        TELEMETRY_HOURLY_RETENTION_DAYS: "90",
      })
    ).toEqual({ rawRetentionDays: 7, hourlyRetentionDays: 90 });
    expect(resolveRetentionConfig({ TELEMETRY_RAW_RETENTION_DAYS: "-5" }).rawRetentionDays).toBe(
      30
    );
  });

  it("agrega bruto -> horário + diário, sem podar dentro da retenção", async () => {
    const to = new Date("2026-12-02T12:00:00.000Z");
    const from = new Date("2026-12-01T00:00:00.000Z");
    const { db, raw, hourly, daily } = createFakeDb(
      ["cfg-1"],
      [
        rawRow({
          id: "d1",
          executedAt: new Date("2026-12-01T10:00:00.000Z"),
          solarInputWatts: 1000,
          outputWatts: 400,
          batteryPercentage: 80,
        }),
        rawRow({
          id: "d2",
          executedAt: new Date("2026-12-01T10:30:00.000Z"),
          solarInputWatts: 2000,
          outputWatts: 600,
          batteryPercentage: 60,
        }),
        rawRow({ id: "t1", executedAt: new Date("2026-12-02T09:00:00.000Z") }),
        rawRow({ id: "t2", executedAt: new Date("2026-12-02T10:00:00.000Z") }),
      ]
    );

    const result = await runTelemetryRollup(db, { from, to, now: to });

    expect(result.configurationsProcessed).toBe(1);
    expect(result.hourlyBucketsCreated).toBe(3);
    expect(result.dailyBucketsUpserted).toBe(1);
    expect(result.rawRowsDeleted).toBe(0);
    expect(raw).toHaveLength(4);

    const prevHour = hourly.find(
      (row) => row.bucketStart.getTime() === new Date("2026-12-01T10:00:00.000Z").getTime()
    );
    expect(prevHour?.sampleCount).toBe(2);
    expect(prevHour?.avgSolarInputWatts).toBeCloseTo(1500, 5);
    expect(prevHour?.solarKwh).toBeCloseTo(0.75, 5);

    expect(daily).toHaveLength(1);
    expect(daily[0].bucketStart.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(daily[0].solarKwh).toBeCloseTo(0.75, 5);
  });

  it("é idempotente: rodar 2x não duplica nem zera", async () => {
    const to = new Date("2026-12-02T12:00:00.000Z");
    const from = new Date("2026-12-01T00:00:00.000Z");
    const { db, hourly, daily } = createFakeDb(
      ["cfg-1"],
      [
        rawRow({ id: "d1", executedAt: new Date("2026-12-01T10:00:00.000Z") }),
        rawRow({ id: "d2", executedAt: new Date("2026-12-01T10:30:00.000Z") }),
      ]
    );

    await runTelemetryRollup(db, { from, to, now: to });
    const hourlyAfter1 = hourly.length;
    const dailySolarAfter1 = daily[0]?.solarKwh;
    const firstRunBuckets = hourly.length;

    const second = await runTelemetryRollup(db, { from, to, now: to });

    expect(hourly.length).toBe(hourlyAfter1);
    expect(hourly.length).toBe(firstRunBuckets);
    expect(second.hourlyBucketsCreated).toBe(0);
    expect(second.dailyBucketsUpserted).toBe(0);
    expect(daily[0]?.solarKwh).toBeCloseTo(dailySolarAfter1 ?? 0, 5);
    expect(daily[0]?.solarKwh).toBeGreaterThan(0);
  });

  it("poda o bruto apenas após agregar, respeitando a janela de retenção", async () => {
    process.env.TELEMETRY_RAW_RETENTION_DAYS = "1";
    const now = new Date("2026-12-02T12:00:00.000Z");
    const oldSample = new Date(now.getTime() - 3 * DAY);
    const recentSample = new Date(now.getTime() - 5 * 60 * 60 * 1000);
    const { db, raw } = createFakeDb(
      ["cfg-1"],
      [
        rawRow({ id: "old", executedAt: oldSample }),
        rawRow({ id: "recent", executedAt: recentSample }),
      ]
    );

    const result = await runTelemetryRollup(db, { now, to: now });

    expect(result.rawRowsDeleted).toBe(1);
    expect(raw.map((row) => row.id)).toEqual(["recent"]);
  });

  it("NUNCA poda bruto de bucket sem agregado (limita ao agregado mais recente)", async () => {
    process.env.TELEMETRY_RAW_RETENTION_DAYS = "30";
    const now = new Date("2026-12-02T12:00:00.000Z");
    // Um único agregado bem antigo define o limite seguro da poda.
    const { db, raw } = createFakeDb(
      ["cfg-1"],
      [rawRow({ id: "unaggregated", executedAt: new Date(now.getTime() - 50 * DAY) })],
      [
        {
          userConfigurationId: "cfg-1",
          bucketStart: new Date(now.getTime() - 100 * DAY),
          avgSolarInputWatts: 0,
          avgOutputWatts: 0,
          avgBatteryPercentage: 0,
          avgBatteryTempCelsius: null,
          minSoc: null,
          maxSoc: null,
          minTempCelsius: null,
          maxTempCelsius: null,
          solarKwh: 0,
          consumptionKwh: 0,
          sampleCount: 0,
          acOnMinutes: 0,
          firstAt: new Date(now.getTime() - 100 * DAY),
          lastAt: new Date(now.getTime() - 100 * DAY),
        },
      ]
    );

    // from à frente do bruto antigo: não agrega nem toca nesse bruto; só tenta podar.
    const result = await runTelemetryRollup(db, {
      now,
      to: new Date(now.getTime() - 40 * DAY),
      from: new Date(now.getTime() - 39 * DAY),
    });

    expect(result.rawRowsDeleted).toBe(0);
    expect(raw.map((row) => row.id)).toEqual(["unaggregated"]);
  });

  it("NÃO poda quando from explícito é posterior ao cutoff (coleta não cobre a região)", async () => {
    process.env.TELEMETRY_RAW_RETENTION_DAYS = "1";
    const now = new Date("2026-12-02T12:00:00.000Z");
    const oldSample = new Date(now.getTime() - 3 * DAY);
    const recentSample = new Date(now.getTime() - 60 * 60 * 1000);
    const { db, raw } = createFakeDb(
      ["cfg-1"],
      [
        rawRow({ id: "old", executedAt: oldSample }),
        rawRow({ id: "recent", executedAt: recentSample }),
      ]
    );

    // from (now-2h) > cutoff (now-1d): podar apagaria "old" que NÃO foi agregado.
    const result = await runTelemetryRollup(db, {
      now,
      from: new Date(now.getTime() - 2 * 60 * 60 * 1000),
      to: now,
    });

    expect(result.rawRowsDeleted).toBe(0);
    expect(raw.map((row) => row.id)).toContain("old");
    expect(raw.map((row) => row.id)).toContain("recent");
  });

  it("não REDUZ o agregado diário quando o horário de um dia foi parcialmente podado", async () => {
    const to = new Date("2026-12-02T12:00:00.000Z");
    const from = new Date("2026-12-01T00:00:00.000Z");
    const { db, raw, hourly, daily } = createFakeDb(
      ["cfg-1"],
      [
        rawRow({ id: "h1", executedAt: new Date("2026-12-01T10:00:00.000Z") }),
        rawRow({ id: "h2", executedAt: new Date("2026-12-01T11:00:00.000Z") }),
      ]
    );

    await runTelemetryRollup(db, { from, to, now: to });
    expect(daily[0].sampleCount).toBe(2);
    const solarBefore = daily[0].solarKwh;

    // Simula poda do bruto e do horário da 2ª hora do dia.
    raw.splice(0, raw.length);
    const secondHourIndex = hourly.findIndex(
      (row) => row.bucketStart.getTime() === new Date("2026-12-01T11:00:00.000Z").getTime()
    );
    hourly.splice(secondHourIndex, 1);

    const second = await runTelemetryRollup(db, { from, to, now: to });

    expect(second.dailyBucketsUpserted).toBe(0);
    expect(daily[0].sampleCount).toBe(2);
    expect(daily[0].solarKwh).toBeCloseTo(solarBefore, 5);
  });

  it("loadTelemetryLogsForWindow NÃO duplica a borda do cutoff (sobreposição)", async () => {
    process.env.TELEMETRY_RAW_RETENTION_DAYS = "1";
    const end = new Date("2026-12-02T12:00:00.000Z");
    const rawCutoff = new Date("2026-12-01T12:00:00.000Z"); // floorToHour(end - 1d)
    const { db } = createFakeDb(
      ["cfg-1"],
      [
        rawRow({
          id: "raw-after-cutoff",
          executedAt: new Date("2026-12-01T13:00:00.000Z"),
          solarInputWatts: 999,
        }),
        rawRow({
          id: "raw-last",
          executedAt: new Date("2026-12-02T08:00:00.000Z"),
          solarInputWatts: 999,
        }),
      ],
      []
    );

    // Diário do dia que CONTÉM o cutoff (2026-12-01 00:00).
    (db as unknown as { telemetryDailyAggregate: { upsert: (a: unknown) => Promise<unknown> } })
      .telemetryDailyAggregate.upsert({
        where: {
          userConfigurationId_bucketStart: {
            userConfigurationId: "cfg-1",
            bucketStart: new Date("2026-12-01T00:00:00.000Z"),
          },
        },
        create: {
          userConfigurationId: "cfg-1",
          bucketStart: new Date("2026-12-01T00:00:00.000Z"),
          avgSolarInputWatts: 700,
          avgOutputWatts: 300,
          avgBatteryPercentage: 60,
          avgBatteryTempCelsius: 24,
          minSoc: 55,
          maxSoc: 65,
          minTempCelsius: 20,
          maxTempCelsius: 28,
          solarKwh: 16.8,
          consumptionKwh: 7.2,
          sampleCount: 200,
          acOnMinutes: 900,
          firstAt: new Date("2026-12-01T00:00:00.000Z"),
          lastAt: new Date("2026-12-01T23:00:00.000Z"),
        },
        update: {},
      });

    const logs = await loadTelemetryLogsForWindow(db, {
      userConfigurationId: "cfg-1",
      windowStart: new Date("2026-11-30T00:00:00.000Z"),
      windowEnd: end,
    });

    const synthesized = logs.filter((log) => log.solarInputWatts === 700);
    // Só as 12 horas antes do cutoff (00h..11h) são sintetizadas.
    expect(synthesized).toHaveLength(12);
    expect(synthesized.every((log) => log.executedAt.getTime() < rawCutoff.getTime())).toBe(true);

    const at13 = logs.filter(
      (log) => log.executedAt.getTime() === new Date("2026-12-01T13:00:00.000Z").getTime()
    );
    expect(at13).toHaveLength(1);
    expect(at13[0].solarInputWatts).toBe(999);
    // 12 sintéticas + 2 brutas, sem hora duplicada na borda.
    expect(logs).toHaveLength(14);
  });

  it("loadTelemetryLogsForWindow sintetiza a parcela antiga a partir do diário", async () => {
    process.env.TELEMETRY_RAW_RETENTION_DAYS = "1";
    const end = new Date("2026-12-02T12:00:00.000Z");
    const { db } = createFakeDb(
      ["cfg-1"],
      [rawRow({ id: "recent", executedAt: new Date(end.getTime() - 2 * 60 * 60 * 1000) })],
      []
    );
    // Semeia diário antigo direto no fake.
    (db as unknown as { telemetryDailyAggregate: { upsert: (a: unknown) => Promise<unknown> } })
      .telemetryDailyAggregate.upsert({
        where: {
          userConfigurationId_bucketStart: {
            userConfigurationId: "cfg-1",
            bucketStart: new Date("2026-11-29T00:00:00.000Z"),
          },
        },
        create: {
          userConfigurationId: "cfg-1",
          bucketStart: new Date("2026-11-29T00:00:00.000Z"),
          avgSolarInputWatts: 500,
          avgOutputWatts: 200,
          avgBatteryPercentage: 66,
          avgBatteryTempCelsius: 24,
          minSoc: 60,
          maxSoc: 70,
          minTempCelsius: 22,
          maxTempCelsius: 26,
          solarKwh: 12,
          consumptionKwh: 4.8,
          sampleCount: 100,
          acOnMinutes: 600,
          firstAt: new Date("2026-11-29T00:00:00.000Z"),
          lastAt: new Date("2026-11-29T23:00:00.000Z"),
        },
        update: {},
      });

    const logs = await loadTelemetryLogsForWindow(db, {
      userConfigurationId: "cfg-1",
      windowStart: new Date("2026-11-29T00:00:00.000Z"),
      windowEnd: end,
    });

    // 24 amostras sintéticas do dia antigo + 1 bruto recente
    expect(logs).toHaveLength(25);
    expect(logs[0].solarInputWatts).toBe(500);
    expect(logs.filter((log) => log.solarInputWatts === 1000)).toHaveLength(1);
  });

  it("NÃO sobrescreve bucket horário já agregado (protege bruto já podado)", async () => {
    const to = new Date("2026-12-02T12:00:00.000Z");
    const from = new Date("2026-12-01T00:00:00.000Z");
    const preserved = hourAgg(new Date("2026-12-01T10:00:00.000Z"), {
      avgSolarInputWatts: 9999,
      solarKwh: 42,
      sampleCount: 99,
    });
    const { db, hourly } = createFakeDb(
      ["cfg-1"],
      [
        rawRow({ id: "d1", executedAt: new Date("2026-12-01T10:00:00.000Z") }),
        rawRow({ id: "d2", executedAt: new Date("2026-12-01T10:30:00.000Z") }),
      ],
      [preserved]
    );

    const result = await runTelemetryRollup(db, { from, to, now: to });

    expect(result.hourlyBucketsCreated).toBe(0);
    const row = hourly.find(
      (r) => r.bucketStart.getTime() === new Date("2026-12-01T10:00:00.000Z").getTime()
    );
    expect(row?.sampleCount).toBe(99);
    expect(row?.solarKwh).toBe(42);
  });

  it("não fecha dia incompleto no diário (apenas dias fechados)", async () => {
    const to = new Date("2026-12-02T12:00:00.000Z");
    const from = new Date("2026-12-01T00:00:00.000Z");
    const { db, daily } = createFakeDb(
      ["cfg-1"],
      [],
      [
        hourAgg(new Date("2026-12-02T09:00:00.000Z")), // dia em curso -> não fecha
        hourAgg(new Date("2026-12-01T09:00:00.000Z")), // dia fechado -> fecha
      ]
    );

    await runTelemetryRollup(db, { from, to, now: to });

    expect(daily.map((d) => d.bucketStart.toISOString())).toEqual(["2026-12-01T00:00:00.000Z"]);
  });

  it("backfill=true agrega todo o histórico e NÃO poda o bruto", async () => {
    process.env.TELEMETRY_RAW_RETENTION_DAYS = "1";
    const now = new Date("2026-12-02T12:00:00.000Z");
    const { db, raw } = createFakeDb(
      ["cfg-1"],
      [
        rawRow({ id: "old", executedAt: new Date(now.getTime() - 10 * DAY) }),
        rawRow({ id: "recent", executedAt: new Date(now.getTime() - 2 * 60 * 60 * 1000) }),
      ]
    );

    const result = await runTelemetryRollup(db, { now, to: now, backfill: true });

    expect(result.rawRowsDeleted).toBe(0);
    expect(result.hourlyBucketsCreated).toBe(2);
    expect(raw).toHaveLength(2);
  });

  it("página por cursor não perde nem duplica linhas", async () => {
    const to = new Date("2026-12-02T12:00:00.000Z");
    const from = new Date("2026-12-02T00:00:00.000Z");
    const rows = [
      rawRow({ id: "a", executedAt: new Date("2026-12-02T01:00:00.000Z") }),
      rawRow({ id: "b", executedAt: new Date("2026-12-02T02:10:00.000Z") }),
      rawRow({ id: "c", executedAt: new Date("2026-12-02T02:40:00.000Z") }),
      rawRow({ id: "d", executedAt: new Date("2026-12-02T05:00:00.000Z") }),
      rawRow({ id: "e", executedAt: new Date("2026-12-02T05:30:00.000Z") }),
    ];
    const { db, hourly } = createFakeDb(["cfg-1"], rows);

    await runTelemetryRollup(db, { from, to, now: to, pageSize: 2 });

    expect(hourly.reduce((acc, r) => acc + r.sampleCount, 0)).toBe(rows.length);
    expect(hourly.map((r) => r.bucketStart.toISOString())).toEqual([
      "2026-12-02T01:00:00.000Z",
      "2026-12-02T02:00:00.000Z",
      "2026-12-02T05:00:00.000Z",
    ]);
    expect(hourly.find((r) => r.bucketStart.getUTCHours() === 2)?.sampleCount).toBe(2);
  });

  it("nunca poda bruto quando não existe nenhum agregado de referência", async () => {
    process.env.TELEMETRY_RAW_RETENTION_DAYS = "1";
    const now = new Date("2026-12-02T12:00:00.000Z");
    const { db, raw } = createFakeDb(
      ["cfg-1"],
      [rawRow({ id: "old", executedAt: new Date(now.getTime() - 10 * DAY) })]
    );

    // from à frente do bruto: não agrega, apenas tenta podar (sem agregado -> nada sai).
    const result = await runTelemetryRollup(db, {
      now,
      to: new Date(now.getTime() - 5 * DAY),
      from: new Date(now.getTime() - 4 * DAY),
    });

    expect(result.rawRowsDeleted).toBe(0);
    expect(raw).toHaveLength(1);
  });

  it("pruneHourlyAggregates respeita a retenção horária e nunca poda o diário", async () => {
    process.env.TELEMETRY_HOURLY_RETENTION_DAYS = "2";
    const now = new Date("2026-12-02T12:00:00.000Z");
    const { db, hourly, daily } = createFakeDb(
      ["cfg-1"],
      [],
      [
        hourAgg(new Date(now.getTime() - 5 * DAY)),
        hourAgg(new Date(now.getTime() - 3 * DAY)),
        hourAgg(new Date(now.getTime() - 60 * 60 * 1000)),
      ]
    );
    daily.push(hourAgg(new Date(now.getTime() - 5 * DAY), { bucketStart: new Date(now.getTime() - 5 * DAY) }));

    const removed = await pruneHourlyAggregates(db, now);

    expect(removed).toBe(2);
    expect(hourly).toHaveLength(1);
    expect(hourly[0].bucketStart.getTime()).toBe(now.getTime() - 60 * 60 * 1000);
    expect(daily).toHaveLength(1);
  });
});
