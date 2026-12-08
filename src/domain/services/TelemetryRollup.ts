/**
 * Matemática pura do rollup de telemetria (sem I/O), usada pelo job de retenção
 * e pela leitura de séries longas. Buckets são truncados em UTC.
 */

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** Amostra mínima necessária para agregar (subconjunto de SyncExecutionLog). */
export interface TelemetryRollupSample {
  executedAt: Date | string;
  solarInputWatts: number;
  outputWatts: number;
  batteryPercentage: number;
  batteryTempCelsius?: number | null;
  actionTriggered?: string | null;
}

/** Campos persistidos por agregado horário ou diário. */
export interface TelemetryAggregateFields {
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

/** Log sintético compatível com AggregationEngine / AnalyticalReportService. */
export interface SynthesizedTelemetryLog {
  executedAt: Date;
  solarInputWatts: number;
  outputWatts: number;
  batteryPercentage: number;
  batteryTempCelsius: number | null;
}

export function floorToHour(date: Date): Date {
  return new Date(Math.floor(date.getTime() / HOUR_MS) * HOUR_MS);
}

export function floorToDay(date: Date): Date {
  return new Date(Math.floor(date.getTime() / DAY_MS) * DAY_MS);
}

function parseTime(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

/** Chave estável de bucket: timestamp do início (ms). */
export function bucketKey(bucketStart: Date): number {
  return bucketStart.getTime();
}

function sortSamples(samples: TelemetryRollupSample[]): TelemetryRollupSample[] {
  return [...samples].sort(
    (a, b) => parseTime(a.executedAt).getTime() - parseTime(b.executedAt).getTime()
  );
}

/**
 * Média ponderada pelo tempo (regra do trapézio) entre amostras ordenadas.
 * Uma única amostra retorna o próprio valor.
 */
function timeWeightedAverage(
  sorted: TelemetryRollupSample[],
  valueOf: (sample: TelemetryRollupSample) => number
): number {
  if (sorted.length === 0) {
    return 0;
  }
  if (sorted.length === 1) {
    return valueOf(sorted[0]);
  }

  let weighted = 0;
  let totalHours = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    const hours =
      (parseTime(sorted[i + 1].executedAt).getTime() -
        parseTime(sorted[i].executedAt).getTime()) /
      HOUR_MS;
    weighted += ((valueOf(sorted[i]) + valueOf(sorted[i + 1])) / 2) * hours;
    totalHours += hours;
  }

  if (totalHours <= 0) {
    const sum = sorted.reduce((acc, sample) => acc + valueOf(sample), 0);
    return sum / sorted.length;
  }
  return weighted / totalHours;
}

/**
 * Energia (kWh) por integração trapezoidal das amostras ordenadas dentro do bucket.
 * Com uma única amostra assume-se que o valor persistiu pelo bucket inteiro
 * (mesma convenção do AggregationEngine, que usa a duração fixa do bucket).
 */
function trapezoidKwh(
  sorted: TelemetryRollupSample[],
  powerOf: (sample: TelemetryRollupSample) => number,
  bucketHours: number
): number {
  if (sorted.length === 0) {
    return 0;
  }
  if (sorted.length === 1) {
    return (powerOf(sorted[0]) * bucketHours) / 1000;
  }

  let wh = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    const hours =
      (parseTime(sorted[i + 1].executedAt).getTime() -
        parseTime(sorted[i].executedAt).getTime()) /
      HOUR_MS;
    wh += ((powerOf(sorted[i]) + powerOf(sorted[i + 1])) / 2) * hours;
  }
  return wh / 1000;
}

/** "AC ligado" = inversor em modo bateria (mesma regra de AnalyticalReportService). */
function isAcOn(sample: TelemetryRollupSample): boolean {
  return sample.actionTriggered === "ENABLE_ECOFLOW_AC" || sample.outputWatts > 0;
}

/**
 * Minutos com AC/inversor ligado no bucket: entre amostras consecutivas conta o
 * intervalo quando o estado da amostra mais recente está ligado.
 * ponytail: sem estimativa de cauda após a última amostra; adicionar se a
 * granularidade de minutos virar requisito de faturamento.
 */
function acOnMinutes(sorted: TelemetryRollupSample[]): number {
  let minutes = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    if (!isAcOn(sorted[i + 1])) {
      continue;
    }
    const gap =
      (parseTime(sorted[i + 1].executedAt).getTime() -
        parseTime(sorted[i].executedAt).getTime()) /
      60000;
    minutes += gap;
  }
  return Math.round(minutes);
}

function meanOfPresent(sorted: TelemetryRollupSample[]): number | null {
  const present = sorted.filter(
    (sample) =>
      typeof sample.batteryTempCelsius === "number" &&
      Number.isFinite(sample.batteryTempCelsius)
  );
  if (present.length === 0) {
    return null;
  }
  const sum = present.reduce((acc, sample) => acc + (sample.batteryTempCelsius as number), 0);
  return sum / present.length;
}

/**
 * Agrega as amostras de um bucket horário. Retorna null se o bucket estiver vazio.
 */
export function buildHourlyBucket(
  bucketStart: Date,
  samples: TelemetryRollupSample[]
): TelemetryAggregateFields | null {
  const startMs = bucketStart.getTime();
  const endMs = startMs + HOUR_MS;
  const inBucket = sortSamples(
    samples.filter((sample) => {
      const time = parseTime(sample.executedAt).getTime();
      return time >= startMs && time < endMs;
    })
  );

  if (inBucket.length === 0) {
    return null;
  }

  const temps = inBucket
    .map((sample) => sample.batteryTempCelsius)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));

  return {
    bucketStart: new Date(startMs),
    avgSolarInputWatts: timeWeightedAverage(inBucket, (s) => s.solarInputWatts),
    avgOutputWatts: timeWeightedAverage(inBucket, (s) => s.outputWatts),
    avgBatteryPercentage: timeWeightedAverage(inBucket, (s) => s.batteryPercentage),
    avgBatteryTempCelsius: meanOfPresent(inBucket),
    minSoc: Math.min(...inBucket.map((s) => Math.round(s.batteryPercentage))),
    maxSoc: Math.max(...inBucket.map((s) => Math.round(s.batteryPercentage))),
    minTempCelsius: temps.length > 0 ? Math.min(...temps) : null,
    maxTempCelsius: temps.length > 0 ? Math.max(...temps) : null,
    solarKwh: trapezoidKwh(inBucket, (s) => s.solarInputWatts, 1),
    consumptionKwh: trapezoidKwh(inBucket, (s) => s.outputWatts, 1),
    sampleCount: inBucket.length,
    acOnMinutes: acOnMinutes(inBucket),
    firstAt: parseTime(inBucket[0].executedAt),
    lastAt: parseTime(inBucket[inBucket.length - 1].executedAt),
  };
}

/**
 * Rola buckets horários em um bucket diário. Médias ponderadas por sampleCount;
 * energia somada; min/max e acOnMinutes preservados.
 */
export function buildDailyBucketFromHourly(
  dayStart: Date,
  hourly: TelemetryAggregateFields[]
): TelemetryAggregateFields | null {
  const startMs = dayStart.getTime();
  const endMs = startMs + DAY_MS;
  const inDay = hourly
    .filter((bucket) => {
      const time = bucket.bucketStart.getTime();
      return time >= startMs && time < endMs;
    })
    .sort((a, b) => a.bucketStart.getTime() - b.bucketStart.getTime());

  if (inDay.length === 0) {
    return null;
  }

  const totalSamples = inDay.reduce((acc, bucket) => acc + bucket.sampleCount, 0);
  const weighted = (pick: (bucket: TelemetryAggregateFields) => number): number => {
    if (totalSamples <= 0) {
      return pick(inDay[0]);
    }
    const sum = inDay.reduce((acc, bucket) => acc + pick(bucket) * bucket.sampleCount, 0);
    return sum / totalSamples;
  };

  const collect = (pick: (bucket: TelemetryAggregateFields) => number | null): number[] =>
    inDay
      .map(pick)
      .filter((value): value is number => typeof value === "number" && Number.isFinite(value));

  const socValues = inDay.map((bucket) => bucket.avgBatteryPercentage);
  const minSocs = collect((bucket) => bucket.minSoc);
  const maxSocs = collect((bucket) => bucket.maxSoc);
  const tempBuckets = inDay.filter(
    (bucket) =>
      typeof bucket.avgBatteryTempCelsius === "number" &&
      Number.isFinite(bucket.avgBatteryTempCelsius)
  );
  const tempWeight = tempBuckets.reduce((acc, bucket) => acc + bucket.sampleCount, 0);
  const minTemps = collect((bucket) => bucket.minTempCelsius);
  const maxTemps = collect((bucket) => bucket.maxTempCelsius);

  return {
    bucketStart: new Date(startMs),
    avgSolarInputWatts: weighted((bucket) => bucket.avgSolarInputWatts),
    avgOutputWatts: weighted((bucket) => bucket.avgOutputWatts),
    avgBatteryPercentage:
      totalSamples > 0 ? socValues.reduce((acc, v, i) => acc + v * inDay[i].sampleCount, 0) / totalSamples : socValues[0],
    avgBatteryTempCelsius:
      tempWeight > 0
        ? tempBuckets.reduce(
            (acc, bucket) => acc + (bucket.avgBatteryTempCelsius as number) * bucket.sampleCount,
            0
          ) / tempWeight
        : null,
    minSoc: minSocs.length > 0 ? Math.min(...minSocs) : null,
    maxSoc: maxSocs.length > 0 ? Math.max(...maxSocs) : null,
    minTempCelsius: minTemps.length > 0 ? Math.min(...minTemps) : null,
    maxTempCelsius: maxTemps.length > 0 ? Math.max(...maxTemps) : null,
    solarKwh: inDay.reduce((acc, bucket) => acc + bucket.solarKwh, 0),
    consumptionKwh: inDay.reduce((acc, bucket) => acc + bucket.consumptionKwh, 0),
    sampleCount: totalSamples,
    acOnMinutes: inDay.reduce((acc, bucket) => acc + bucket.acOnMinutes, 0),
    firstAt: inDay[0].firstAt,
    lastAt: inDay[inDay.length - 1].lastAt,
  };
}

/**
 * Reconstrói logs sintéticos a partir de agregados diários para alimentar o
 * AggregationEngine em janelas cujo bruto já foi podado. Emite uma amostra por
 * hora (mesmo valor médio do dia), preservando a energia por bucket do engine.
 */
export function synthesizeLogsFromDaily(
  daily: Array<Pick<TelemetryAggregateFields, "bucketStart" | "avgSolarInputWatts" | "avgOutputWatts" | "avgBatteryPercentage" | "avgBatteryTempCelsius">>
): SynthesizedTelemetryLog[] {
  const logs: SynthesizedTelemetryLog[] = [];
  for (const bucket of daily) {
    for (let hour = 0; hour < 24; hour++) {
      logs.push({
        executedAt: new Date(bucket.bucketStart.getTime() + hour * HOUR_MS),
        solarInputWatts: bucket.avgSolarInputWatts,
        outputWatts: bucket.avgOutputWatts,
        batteryPercentage: Math.round(bucket.avgBatteryPercentage),
        batteryTempCelsius: bucket.avgBatteryTempCelsius,
      });
    }
  }
  return logs;
}
