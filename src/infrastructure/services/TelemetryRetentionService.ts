import type { PrismaClient } from "@prisma/client";
import {
  DAY_MS,
  HOUR_MS,
  buildDailyBucketFromHourly,
  buildHourlyBucket,
  floorToDay,
  floorToHour,
  synthesizeLogsFromDaily,
  type TelemetryAggregateFields,
  type TelemetryRollupSample,
} from "../../domain/services/TelemetryRollup";

export interface TelemetryRetentionConfig {
  rawRetentionDays: number;
  hourlyRetentionDays: number;
}

const DEFAULT_RAW_RETENTION_DAYS = 30;
const DEFAULT_HOURLY_RETENTION_DAYS = 180;
const DEFAULT_PAGE_SIZE = 2000;

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Lê a política de retenção do ambiente (com defaults seguros). */
export function resolveRetentionConfig(
  env: Record<string, string | undefined> = process.env
): TelemetryRetentionConfig {
  return {
    rawRetentionDays: parsePositiveInt(
      env.TELEMETRY_RAW_RETENTION_DAYS,
      DEFAULT_RAW_RETENTION_DAYS
    ),
    hourlyRetentionDays: parsePositiveInt(
      env.TELEMETRY_HOURLY_RETENTION_DAYS,
      DEFAULT_HOURLY_RETENTION_DAYS
    ),
  };
}

export interface TelemetryRollupOptions {
  from?: Date;
  to?: Date;
  /** Quando true, agrega o histórico inteiro mas NÃO poda o bruto nesta execução. */
  backfill?: boolean;
  configIds?: string[];
  pageSize?: number;
  now?: Date;
}

export interface TelemetryRollupResult {
  configurationsProcessed: number;
  hourlyBucketsCreated: number;
  dailyBucketsUpserted: number;
  rawRowsDeleted: number;
}

interface RawLogRow {
  id: string;
  executedAt: Date;
  solarInputWatts: number;
  outputWatts: number;
  batteryPercentage: number;
  batteryTempCelsius: number | null;
  actionTriggered: string;
}

const RAW_LOG_SELECT = {
  id: true,
  executedAt: true,
  solarInputWatts: true,
  outputWatts: true,
  batteryPercentage: true,
  batteryTempCelsius: true,
  actionTriggered: true,
} as const;

function toSample(row: RawLogRow): TelemetryRollupSample {
  return {
    executedAt: row.executedAt,
    solarInputWatts: row.solarInputWatts,
    outputWatts: row.outputWatts,
    batteryPercentage: row.batteryPercentage,
    batteryTempCelsius: row.batteryTempCelsius,
    actionTriggered: row.actionTriggered,
  };
}

function toAggregateData(userConfigurationId: string, bucket: TelemetryAggregateFields) {
  return {
    userConfigurationId,
    bucketStart: bucket.bucketStart,
    avgSolarInputWatts: bucket.avgSolarInputWatts,
    avgOutputWatts: bucket.avgOutputWatts,
    avgBatteryPercentage: bucket.avgBatteryPercentage,
    avgBatteryTempCelsius: bucket.avgBatteryTempCelsius,
    minSoc: bucket.minSoc,
    maxSoc: bucket.maxSoc,
    minTempCelsius: bucket.minTempCelsius,
    maxTempCelsius: bucket.maxTempCelsius,
    solarKwh: bucket.solarKwh,
    consumptionKwh: bucket.consumptionKwh,
    sampleCount: bucket.sampleCount,
    acOnMinutes: bucket.acOnMinutes,
    firstAt: bucket.firstAt,
    lastAt: bucket.lastAt,
  };
}

/** Nº de buckets agrupados antes de um flush (persistência incremental). */
const BLOCK_BUCKETS = 24 * 7;

/**
 * Varre o bruto em páginas (cursor por id) e processa buckets horários
 * INCREMENTALMENTE em blocos de dias — sem acumular anos em memória.
 * As linhas vêm ordenadas por executedAt, então cada hora é contígua.
 */
async function processHourlyBucketsInBlocks(
  db: PrismaClient,
  userConfigurationId: string,
  from: Date,
  to: Date,
  pageSize: number,
  onBlock: (buckets: TelemetryAggregateFields[]) => Promise<void>
): Promise<void> {
  let cursorId: string | undefined;
  let currentKey: number | null = null;
  let currentSamples: TelemetryRollupSample[] = [];
  let block: TelemetryAggregateFields[] = [];

  const flushBlock = async (): Promise<void> => {
    if (block.length === 0) {
      return;
    }
    const pending = block;
    block = [];
    await onBlock(pending);
  };

  const closeCurrentBucket = async (): Promise<void> => {
    if (currentKey !== null && currentSamples.length > 0) {
      const bucket = buildHourlyBucket(new Date(currentKey), currentSamples);
      if (bucket) {
        block.push(bucket);
      }
      if (block.length >= BLOCK_BUCKETS) {
        await flushBlock();
      }
    }
    currentSamples = [];
  };

  for (;;) {
    const page = (await db.syncExecutionLog.findMany({
      where: {
        userConfigurationId,
        executedAt: { gte: from, lt: to },
      },
      orderBy: [{ executedAt: "asc" }, { id: "asc" }],
      take: pageSize,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
      select: RAW_LOG_SELECT,
    })) as RawLogRow[];

    if (page.length === 0) {
      break;
    }

    for (const row of page) {
      const key = floorToHour(row.executedAt).getTime();
      if (currentKey !== null && key !== currentKey) {
        await closeCurrentBucket();
      }
      currentKey = key;
      currentSamples.push(toSample(row));
    }

    cursorId = page[page.length - 1].id;
    if (page.length < pageSize) {
      break;
    }
  }

  await closeCurrentBucket();
  await flushBlock();
}

/**
 * Consolida os buckets horários ainda inexistentes. NUNCA sobrescreve um bucket
 * já agregado (protege buckets cujo bruto já foi podado). Idempotente.
 */
async function upsertHourlyBuckets(
  db: PrismaClient,
  userConfigurationId: string,
  buckets: TelemetryAggregateFields[]
): Promise<number> {
  if (buckets.length === 0) {
    return 0;
  }

  const bucketStarts = buckets.map((bucket) => bucket.bucketStart);
  const existing = (await db.telemetryHourlyAggregate.findMany({
    where: { userConfigurationId, bucketStart: { in: bucketStarts } },
    select: { bucketStart: true },
  })) as Array<{ bucketStart: Date }>;
  const existingKeys = new Set(existing.map((row) => row.bucketStart.getTime()));

  const toCreate = buckets.filter((bucket) => !existingKeys.has(bucket.bucketStart.getTime()));
  if (toCreate.length === 0) {
    return 0;
  }

  const created = await db.telemetryHourlyAggregate.createMany({
    data: toCreate.map((bucket) => toAggregateData(userConfigurationId, bucket)),
    skipDuplicates: true,
  });
  return created.count;
}

/**
 * Rola horário -> diário para dias já fechados. Só faz upsert quando algo mudou
 * (assinatura por sampleCount/energia/lastAt), evitando writes desnecessários.
 */
async function rollupDailyBuckets(
  db: PrismaClient,
  userConfigurationId: string,
  from: Date,
  to: Date
): Promise<number> {
  const hourly = (await db.telemetryHourlyAggregate.findMany({
    where: { userConfigurationId, bucketStart: { gte: from, lt: to } },
    orderBy: { bucketStart: "asc" },
  })) as unknown as Array<TelemetryAggregateFields & { bucketStart: Date }>;
  if (hourly.length === 0) {
    return 0;
  }

  const existing = (await db.telemetryDailyAggregate.findMany({
    where: { userConfigurationId, bucketStart: { gte: from, lt: to } },
  })) as unknown as Array<TelemetryAggregateFields>;
  const existingByKey = new Map(existing.map((row) => [row.bucketStart.getTime(), row]));

  const dayKeys = [
    ...new Set(hourly.map((bucket) => floorToDay(bucket.bucketStart).getTime())),
  ].sort((a, b) => a - b);

  let upserted = 0;
  const closedDayEnd = to.getTime();
  for (const dayKey of dayKeys) {
    if (dayKey + DAY_MS > closedDayEnd) {
      continue;
    }
    const daily = buildDailyBucketFromHourly(new Date(dayKey), hourly);
    if (!daily) {
      continue;
    }

    const previous = existingByKey.get(dayKey);
    // Nunca REDUZ um agregado diário: se o horário dessa data foi parcialmente
    // podado, o recálculo viria com menos amostras — preserva o valor maior.
    if (previous && daily.sampleCount < previous.sampleCount) {
      continue;
    }
    const unchanged =
      previous &&
      previous.sampleCount === daily.sampleCount &&
      previous.solarKwh === daily.solarKwh &&
      previous.consumptionKwh === daily.consumptionKwh &&
      previous.lastAt.getTime() === daily.lastAt.getTime();
    if (unchanged) {
      continue;
    }

    await db.telemetryDailyAggregate.upsert({
      where: {
        userConfigurationId_bucketStart: { userConfigurationId, bucketStart: daily.bucketStart },
      },
      create: toAggregateData(userConfigurationId, daily),
      update: toAggregateData(userConfigurationId, daily),
    });
    upserted++;
  }
  return upserted;
}

/**
 * Poda o bruto mais antigo que a janela de retenção, mas apenas até onde existe
 * agregado horário (nunca remove bruto de bucket ainda não agregado).
 */
async function pruneRawLogs(
  db: PrismaClient,
  userConfigurationId: string,
  now: Date,
  rawRetentionDays: number
): Promise<number> {
  const cutoff = new Date(now.getTime() - rawRetentionDays * DAY_MS);
  const newest = (await db.telemetryHourlyAggregate.findFirst({
    where: { userConfigurationId },
    orderBy: { bucketStart: "desc" },
    select: { bucketStart: true },
  })) as { bucketStart: Date } | null;

  if (!newest) {
    return 0;
  }

  const safeCutoff = new Date(Math.min(cutoff.getTime(), newest.bucketStart.getTime()));
  if (safeCutoff.getTime() <= 0) {
    return 0;
  }

  const deleted = await db.syncExecutionLog.deleteMany({
    where: { userConfigurationId, executedAt: { lt: safeCutoff } },
  });
  return deleted.count;
}

/**
 * Executa um ciclo completo por configuração: agrega (hora) -> rola (dia) -> poda.
 * A ORDEM é obrigatória: só poda depois de o agregado existir.
 */
export async function runTelemetryRollup(
  db: PrismaClient,
  options: TelemetryRollupOptions = {}
): Promise<TelemetryRollupResult> {
  const now = options.now ?? new Date();
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
  const retention = resolveRetentionConfig();
  const to = options.to ?? floorToHour(now);
  const rawCutoff = new Date(now.getTime() - retention.rawRetentionDays * DAY_MS);

  // Só poda quando a coleta cobre a região podável. Um `from` explícito posterior
  // ao cutoff significaria apagar bruto antigo que NUNCA foi agregado nesta chamada.
  const canPrune =
    !options.backfill &&
    (!options.from || options.from.getTime() <= rawCutoff.getTime());

  const configurations = (await db.userConfiguration.findMany({
    where: options.configIds ? { id: { in: options.configIds } } : {},
    select: { id: true },
  })) as Array<{ id: string }>;

  const result: TelemetryRollupResult = {
    configurationsProcessed: configurations.length,
    hourlyBucketsCreated: 0,
    dailyBucketsUpserted: 0,
    rawRowsDeleted: 0,
  };

  for (const configuration of configurations) {
    let from = options.from;
    if (!from) {
      const oldest = (await db.syncExecutionLog.findFirst({
        where: { userConfigurationId: configuration.id },
        orderBy: { executedAt: "asc" },
        select: { executedAt: true },
      })) as { executedAt: Date } | null;
      from = oldest?.executedAt ?? to;
    }
    if (from.getTime() >= to.getTime()) {
      continue;
    }

    // Agrega e persiste incrementalmente (blocos de dias), sem acumular anos em memória.
    await processHourlyBucketsInBlocks(
      db,
      configuration.id,
      from,
      to,
      pageSize,
      async (block) => {
        result.hourlyBucketsCreated += await upsertHourlyBuckets(
          db,
          configuration.id,
          block
        );
      }
    );

    result.dailyBucketsUpserted += await rollupDailyBuckets(
      db,
      configuration.id,
      from,
      to
    );

    if (canPrune) {
      result.rawRowsDeleted += await pruneRawLogs(
        db,
        configuration.id,
        now,
        retention.rawRetentionDays
      );
    }
  }

  return result;
}

/**
 * Poda agregados horários além da retenção (o diário é indefinido).
 * Separado do ciclo principal para permitir backfill sem perder o horário.
 * Guarda: só poda quando `from` está ausente ou cobre a região podável.
 */
export async function pruneHourlyAggregates(
  db: PrismaClient,
  now: Date = new Date(),
  options: { from?: Date } = {}
): Promise<number> {
  const retention = resolveRetentionConfig();
  const cutoff = new Date(now.getTime() - retention.hourlyRetentionDays * DAY_MS);
  if (options.from && options.from.getTime() > cutoff.getTime()) {
    return 0;
  }
  const deleted = await db.telemetryHourlyAggregate.deleteMany({
    where: { bucketStart: { lt: cutoff } },
  });
  return deleted.count;
}

export interface TelemetryWindowQuery {
  userConfigurationId: string;
  windowStart: Date;
  windowEnd: Date;
}

/** Log de janela compatível com AggregationEngine/AnalyticalReportService. */
export interface TelemetryWindowLog {
  executedAt: Date;
  solarInputWatts: number;
  outputWatts: number;
  batteryPercentage: number;
  batteryTempCelsius?: number | null;
  actionTriggered?: string | null;
  executionDetails?: string | null;
  batterySoh?: number | null;
  batteryCycles?: number | null;
}

/**
 * Carrega os logs de uma janela para o AggregationEngine. Para a parcela anterior
 * à retenção do bruto, reconstrói amostras a partir do agregado DIÁRIO — mantendo
 * o mesmo contrato de saída do engine.
 */
export async function loadTelemetryLogsForWindow(
  db: PrismaClient,
  query: TelemetryWindowQuery
): Promise<TelemetryWindowLog[]> {
  const retention = resolveRetentionConfig();
  const rawCutoff = floorToHour(
    new Date(query.windowEnd.getTime() - retention.rawRetentionDays * DAY_MS)
  );
  const useAggregates = query.windowStart.getTime() < rawCutoff.getTime();
  const rawStart = useAggregates ? rawCutoff : query.windowStart;

  const rawLogs = (await db.syncExecutionLog.findMany({
    where: {
      userConfigurationId: query.userConfigurationId,
      executedAt: { gte: rawStart, lte: query.windowEnd },
    },
    orderBy: { executedAt: "asc" },
    select: {
      executedAt: true,
      solarInputWatts: true,
      outputWatts: true,
      batteryPercentage: true,
      batteryTempCelsius: true,
      actionTriggered: true,
      executionDetails: true,
      batterySoh: true,
      batteryCycles: true,
    },
  })) as TelemetryWindowLog[];

  if (!useAggregates) {
    return rawLogs;
  }

  const daily = (await db.telemetryDailyAggregate.findMany({
    where: {
      userConfigurationId: query.userConfigurationId,
      bucketStart: { gte: query.windowStart, lt: rawCutoff },
    },
    orderBy: { bucketStart: "asc" },
  })) as unknown as Array<{
    bucketStart: Date;
    avgSolarInputWatts: number;
    avgOutputWatts: number;
    avgBatteryPercentage: number;
    avgBatteryTempCelsius: number | null;
  }>;

  // Corta amostras sintéticas em rawCutoff: o dia que contém o cutoff pode ter
  // horas cobertas pelo bruto (>= rawCutoff) — sem cortar, essas horas contariam 2x.
  const synthesized = synthesizeLogsFromDaily(daily).filter(
    (log) => log.executedAt.getTime() < rawCutoff.getTime()
  );

  return [...synthesized, ...rawLogs];
}

export { HOUR_MS, DAY_MS };
