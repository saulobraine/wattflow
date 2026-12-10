export type SolarExpectationLevel =
  | "SOLAR_EXCELLENT"
  | "SOLAR_GOOD"
  | "SOLAR_MODERATE"
  | "SOLAR_POOR";

export type StormSeverity = "NORMAL" | "MODERATE" | "SEVERE";

export interface WeatherRiskAssessment {
  isStormRisk: boolean;
  severity: StormSeverity;
  weatherCode: number;
  weatherDescription: string;
  precipitationSumMm: number;
  precipitationProbabilityMax: number;
  windSpeedMaxKmh: number;
  temperatureMaxCelsius: number;
  temperatureMinCelsius: number;
  alertSummary: string;
}

export interface WeatherForecastResponseData {
  assessment: WeatherRiskAssessment;
  dailyForecast: Array<{
    date: string;
    weatherCode: number;
    weatherDescription: string;
    precipitationMm: number;
    precipitationProbability: number;
    windSpeedMaxKmh: number;
    temperatureMaxCelsius: number;
    temperatureMinCelsius: number;
  }>;
  fetchedAt: Date;
  isCached: boolean;
}

export function getWeatherDescriptionByCode(code: number): string {
  switch (code) {
    case 0:
      return "Céu limpo";
    case 1:
      return "Principalmente limpo";
    case 2:
      return "Parcialmente nublado";
    case 3:
      return "Nublado";
    case 45:
    case 48:
      return "Nevoeiro";
    case 51:
    case 53:
    case 55:
      return "Garoa";
    case 61:
      return "Chuva fraca";
    case 63:
      return "Chuva moderada";
    case 65:
      return "Chuva forte contínua";
    case 71:
    case 73:
    case 75:
      return "Neve";
    case 80:
      return "Pancadas de chuva fracas";
    case 81:
      return "Pancadas de chuva moderadas";
    case 82:
      return "Pancadas de chuva violentas";
    case 95:
      return "Trovoada leve ou moderada";
    case 96:
      return "Trovoada com granizo leve";
    case 99:
      return "Trovoada severa com granizo pesado";
    default:
      return "Condições meteorológicas variáveis";
  }
}

/**
 * Entrada solar máxima (Wp) por linha EcoFlow. O repo não persiste o modelo
 * do dispositivo nem um catálogo de specs — esta tabela é a fonte local,
 * derivada do modelo informado (River 2 Pro = 220 W). Unknown = sem teto:
 * a previsão usa a potência dos painéis configurada, sem limitar.
 * ponytail: adicionar campo de modelo na configuração quando a UI expuser
 * a seleção do dispositivo; migrar esta tabela para lá.
 */
export const SOLAR_INPUT_MAX_WATTS: ReadonlyArray<{ match: RegExp; maxWatts: number; label: string }> = [
  { match: /river\s*2\s*pro/i, maxWatts: 220, label: "River 2 Pro" },
  { match: /river\s*2\s*max/i, maxWatts: 500, label: "River 2 Max" },
  { match: /river\s*2/i, maxWatts: 220, label: "River 2" },
  { match: /delta\s*pro\s*3/i, maxWatts: 1600, label: "Delta Pro 3" },
  { match: /delta\s*pro/i, maxWatts: 1600, label: "Delta Pro" },
  { match: /delta\s*2\s*max/i, maxWatts: 1000, label: "Delta 2 Max" },
  { match: /delta\s*2/i, maxWatts: 500, label: "Delta 2" },
  { match: /delta\s*max/i, maxWatts: 1600, label: "Delta Max" },
];

/** Resolução do teto solar a partir do nome do modelo/produto do dispositivo. */
export function resolveSolarInputMaxWatts(
  deviceModel?: string | null
): { maxWatts: number; label: string } | null {
  if (!deviceModel) return null;
  const found = SOLAR_INPUT_MAX_WATTS.find((entry) => entry.match.test(deviceModel));
  return found ? { maxWatts: found.maxWatts, label: found.label } : null;
}

/**
 * Capacidade efetiva da previsão = min(painéis configurados, teto de entrada
 * solar do dispositivo). Helper único usado por forecast, statistics e
 * orquestrador — nunca a capacidade de bateria.
 * `panelCapacityWatts <= 0` = não configurado: sem total de painéis de que
 * se tenha fonte, a previsão usa só o teto do dispositivo (nunca inventa Wp).
 */
export function resolveEffectiveSolarCapacityWatts(
  panelCapacityWatts: number,
  deviceModel?: string | null
): {
  effectiveCapacityWatts: number;
  panelCapacityWatts: number;
  solarInputMaxWatts: number | null;
  solarInputMaxLabel: string | null;
  isCapped: boolean;
  isPanelCapacityConfigured: boolean;
} {
  const panels = Math.max(0, panelCapacityWatts);
  const configured = panels > 0;
  const ceiling = resolveSolarInputMaxWatts(deviceModel);
  const maxWatts = ceiling?.maxWatts ?? null;
  const effective =
    maxWatts === null ? panels : configured ? Math.min(panels, maxWatts) : maxWatts;
  return {
    effectiveCapacityWatts: effective,
    panelCapacityWatts: panels,
    solarInputMaxWatts: maxWatts,
    solarInputMaxLabel: ceiling?.label ?? null,
    isCapped: configured && maxWatts !== null && panels > maxWatts,
    isPanelCapacityConfigured: configured,
  };
}

export interface SolarForecastResult {
  irradianceMj: number;
  sunshineDurationSeconds: number;
  weatherCode: number;
  expectationLevel: SolarExpectationLevel;
  effectiveTurnOffThreshold: number;
  forecastDate: string;
  isCached: boolean;
  fetchedAt: Date;
  forecastSummary: string;
  peakSunHours: number;
  irradianceKwhM2: number;
  estimatedDailyGenerationKwh: number;
  /** Capacidade efetiva usada no cálculo (painéis limitados ao teto solar do dispositivo). */
  effectiveSolarCapacityWatts?: number;
  solarPanelCapacityWatts?: number;
  solarInputMaxWatts?: number | null;
  solarInputMaxLabel?: string | null;
  isSolarCapacityCapped?: boolean;
  isPanelCapacityConfigured?: boolean;
  sunrise?: string | null;
  sunset?: string | null;
  isDaylight?: boolean;
  // Previsão multi-dia (7 dias) para fallback resiliente
  dailyForecast?: Array<{
    date: string;
    sunrise: string | null;
    sunset: string | null;
    isDaylight: boolean;
    radiationMj: number;
    weatherCode: number;
  }>;
}

/**
 * Open-Meteo responde horários locais SEM offset (ex.: "2026-12-01T05:11") e
 * informa o deslocamento em `utc_offset_seconds`. Anexamos o offset explícito
 * para que `new Date()` resolva o instante absoluto correto, independentemente
 * do fuso do servidor (container UTC/Vercel).
 */
export function withExplicitUtcOffset(
  localDateTime: string | null | undefined,
  utcOffsetSeconds: number | null | undefined
): string | null {
  if (!localDateTime) {
    return null;
  }
  if (!localDateTime.includes("T")) {
    return localDateTime;
  }
  if (typeof utcOffsetSeconds !== "number" || !Number.isFinite(utcOffsetSeconds)) {
    return localDateTime;
  }
  const withSeconds = localDateTime.length <= 16 ? `${localDateTime}:00` : localDateTime;
  const sign = utcOffsetSeconds < 0 ? "-" : "+";
  const absoluteSeconds = Math.abs(Math.trunc(utcOffsetSeconds));
  const offsetHours = String(Math.floor(absoluteSeconds / 3600)).padStart(2, "0");
  const offsetMinutes = String(Math.floor((absoluteSeconds % 3600) / 60)).padStart(2, "0");
  return `${withSeconds}${sign}${offsetHours}:${offsetMinutes}`;
}

/**
 * Fuso usado quando a janela solar nao ve com offset explicito (fallback e respostas
 * "HH:mm" legadas). Por padrao o fuso do usuario final (Brasil), nunca o fuso do
 * processo: o container roda em UTC, entao comparar horas da maquina deslocaria a
 * comutacao noturna em ~3h. Sobrescrever com outro fuso quando o usuario nao esta no Brasil.
 */
export const DEFAULT_LOCAL_TIME_ZONE = "America/Sao_Paulo";

/**
 * Resolve a janela solar para instantes absolutos quando sunrise/sunset nao carregam
 * offset. Formato aceito: "HH:mm" ou ISO sem offset (legado), ambos interpretados no
 * fuso informado. ISO com offset ("Z"/"+hh:mm") ja e absoluto e passa inalterado.
 */
export function resolveDaylightWindowInstant(
  sunriseStr: string | null | undefined,
  sunsetStr: string | null | undefined,
  timeZone: string = DEFAULT_LOCAL_TIME_ZONE,
  now: Date = new Date()
): { sunrise: Date; sunset: Date } | null {
  if (!sunriseStr || !sunsetStr) {
    return null;
  }

  const isAbsolute = (value: string) => value.includes("T") && /([Zz]|[+-]\d{2}:?\d{2})$/.test(value);
  if (isAbsolute(sunriseStr) && isAbsolute(sunsetStr)) {
    const parsedSunrise = Date.parse(sunriseStr);
    const parsedSunset = Date.parse(sunsetStr);
    if (!isNaN(parsedSunrise) && !isNaN(parsedSunset)) {
      return { sunrise: new Date(parsedSunrise), sunset: new Date(parsedSunset) };
    }
  }

  const currentLocalDate = partsOfInstant(now, timeZone);
  const sameDay = resolveLocalDaylightDates(sunriseStr, sunsetStr, timeZone, currentLocalDate);
  if (sameDay && sameDay.sunset.getTime() > sameDay.sunrise.getTime()) {
    return sameDay;
  }

  const previousDay = resolveLocalDaylightDates(
    sunriseStr,
    sunsetStr,
    timeZone,
    partsOfInstant(addDaysToDate(now, -1), timeZone)
  );
  if (previousDay && previousDay.sunset.getTime() > previousDay.sunrise.getTime()) {
    return previousDay;
  }

  const nextDay = resolveLocalDaylightDates(
    sunriseStr,
    sunsetStr,
    timeZone,
    partsOfInstant(addDaysToDate(now, 1), timeZone)
  );
  if (nextDay) {
    return nextDay;
  }

  return null;
}

function addDaysToDate(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

interface LocalDateParts {
  year: number;
  month: number;
  day: number;
}

// SEN-37 (F6A): formatadores parametrizados por fuso sao caros por chamada;
// cache por (perfil|fuso) preserva opcoes identicas reutilizando a instancia.
const formatterCache = new Map<string, Intl.DateTimeFormat>();
function cachedFormatter(
  key: string,
  locale: string,
  timeZone: string,
  options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
  let formatter = formatterCache.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { timeZone, ...options });
    formatterCache.set(key, formatter);
  }
  return formatter;
}

/** Components YYYY-MM-DD de `now` no fuso informado (independe do TZ do processo). */
function partsOfInstant(date: Date, timeZone: string): LocalDateParts {
  try {
    const parts = cachedFormatter(`ymd|${timeZone}`, "en-CA", timeZone, {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
    return { year: read("year"), month: read("month"), day: read("day") };
  } catch {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
    };
  }
}

/**
 * Converte "HH:mm" legado em instantes absolutos no fuso informado, ancorados na data
 * local (ano/mes/dia) informada. Se o offset mudar entre as duas leituras (virada de
 * horario de verao), usa o offset do instante do nascer do sol para o pomo do sol.
 */
function resolveLocalDaylightDates(
  sunriseStr: string,
  sunsetStr: string,
  timeZone: string,
  localDate: LocalDateParts
): { sunrise: Date; sunset: Date } | null {
  const sunriseMinutes = parseHm(sunriseStr);
  const sunsetMinutes = parseHm(sunsetStr);
  if (sunriseMinutes === null || sunsetMinutes === null) {
    return null;
  }

  const anchor = new Date(Date.UTC(localDate.year, localDate.month - 1, localDate.day, 0, 0, 0, 0));
  if (Number.isNaN(anchor.getTime())) {
    return null;
  }

  const sunrise = new Date(anchor.getTime() + sunriseMinutes * 60_000);
  const firstOffset = offsetAt(sunrise, timeZone);
  const sunset = new Date(sunrise.getTime() + (sunsetMinutes - sunriseMinutes) * 60_000);
  const correctedSunset = new Date(sunset.getTime() - offsetAt(sunset, timeZone) + firstOffset);

  if (correctedSunset.getTime() > sunrise.getTime()) {
    return { sunrise, sunset: correctedSunset };
  }

  const nextDayAnchor = new Date(anchor.getTime() + 86_400_000);
  const nextSunrise = new Date(nextDayAnchor.getTime() + sunriseMinutes * 60_000);
  const nextSunset = new Date(nextDayAnchor.getTime() + sunsetMinutes * 60_000);
  if (nextSunset.getTime() > nextSunrise.getTime()) {
    return { sunrise: nextSunrise, sunset: nextSunset };
  }

  return null;
}

function parseHm(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return null;
  }
  return hours * 60 + minutes;
}

/**
 * Offset (ms) do fuso em um instante, via Intl. Funciona independente do fuso do
 * processo e mesmo em ambientes sem tz database (retorna fuso padrao do Brasil).
 */
function offsetAt(instant: Date, timeZone: string): number {
  try {
    const parts = cachedFormatter(`offset|${timeZone}`, "en-US", timeZone, {
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(instant);
    const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
    const hour = read("hour") % 24;
    const asUtc = Date.UTC(
      read("year"),
      read("month") - 1,
      read("day"),
      hour,
      read("minute"),
      read("second")
    );
    return asUtc - instant.getTime();
  } catch {
    return -10800_000;
  }
}

/**
 * Testa se um instante cai dentro de uma janela "HH:mm" no fuso informado. Sem isso,
 * quando o processo roda em UTC (container/Vercel) o relógio da máquina deslocaria a
 * comutação ~3h fora da hora do usuário.
 */
function isWithinLocalDay(
  instant: Date,
  timeZone: string,
  sunriseStr: string,
  sunsetStr: string
): boolean {
  const sunriseMinutes = parseHm(sunriseStr);
  const sunsetMinutes = parseHm(sunsetStr);
  if (sunriseMinutes === null || sunsetMinutes === null) {
    return false;
  }

  const nowMinutes = localMinutesOfDay(instant, timeZone);
  if (sunriseMinutes <= sunsetMinutes) {
    return nowMinutes >= sunriseMinutes && nowMinutes <= sunsetMinutes;
  }

  // Janela atravessa a meia-noite (ex.: 23:00-05:00): valem os dois períodos.
  return nowMinutes >= sunriseMinutes || nowMinutes <= sunsetMinutes;
}

function localMinutesOfDay(instant: Date, timeZone: string): number {
  const parts = cachedFormatter(`hm|${timeZone}`, "en-US", timeZone, {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(instant);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  return (read("hour") % 24) * 60 + read("minute");
}

/**
 * Milissegundos decorridos do 00:00:00.000 do dia no fuso informado, via o relógio de
 * parede do instante (independe do fuso do processo).
 */
function localMillisOfDay(instant: Date, timeZone: string): number {
  const parts = cachedFormatter(`hms|${timeZone}`, "en-US", timeZone, {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    fractionalSecondDigits: 3,
  }).formatToParts(instant);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  // Intl pode reportar "24" para a meia-noite no formato 24h.
  return (read("hour") % 24) * 3_600_000 + read("minute") * 60_000 + read("second") * 1000
    + Number(parts.find((part) => part.type === "fractionalSecond")?.value ?? 0);
}

/**
 * Exibe a hora local do local (HH:mm) a partir de "HH:mm" ou de um ISO com/sem
 * offset, lendo o relógio de parede do próprio texto (independe do fuso do processo).
 */
export function formatSolarTime(isoOrTime: string | null | undefined): string {
  if (!isoOrTime) {
    return "--:--";
  }
  const timePart = isoOrTime.includes("T")
    ? isoOrTime.slice(isoOrTime.indexOf("T") + 1)
    : isoOrTime;
  const hoursAndMinutes = timePart.slice(0, 5);
  return /^\d{2}:\d{2}$/.test(hoursAndMinutes) ? hoursAndMinutes : isoOrTime;
}

export function isWithinDaylightWindow(
  sunriseStr: string | null | undefined,
  sunsetStr: string | null | undefined,
  now: Date = new Date(),
  timeZone: string = DEFAULT_LOCAL_TIME_ZONE
): boolean {
  if (!sunriseStr || !sunsetStr) {
    return isWithinLocalDay(now, timeZone, "06:00", "18:00");
  }

  // ISO com offset explícito: compara INSTANTES absolutos, independente do fuso do
  // processo. Limite superior inclusivo (<=).
  if (sunriseStr.includes("T") && sunsetStr.includes("T")) {
    const sunriseHasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/.test(sunriseStr);
    const sunsetHasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/.test(sunsetStr);
    if (sunriseHasOffset && sunsetHasOffset) {
      const parsedSunrise = Date.parse(sunriseStr);
      const parsedSunset = Date.parse(sunsetStr);
      if (!isNaN(parsedSunrise) && !isNaN(parsedSunset)) {
        const nowMs = now.getTime();
        return nowMs >= parsedSunrise && nowMs <= parsedSunset;
      }
    }
  }

  // "HH:mm" (ou ISO sem offset, legado): interpretação por horas do local. O instante
  // entre 00:00 e o nascer do sol pertence à tarde do dia anterior (pós-pôr).
  const nowMillisOfDay = localMillisOfDay(now, timeZone);

  const sunriseMinutes = parseHm(sunriseStr);
  const sunsetMinutes = parseHm(sunsetStr);
  if (sunriseMinutes === null || sunsetMinutes === null) {
    return isWithinLocalDay(now, timeZone, "06:00", "18:00");
  }

  const sunriseMillis = sunriseMinutes * 60_000;
  const sunsetMillis = sunsetMinutes * 60_000;

  if (sunriseMillis < sunsetMillis) {
    // Janela dentro do mesmo dia: >= nascer e <= pôr.
    return nowMillisOfDay >= sunriseMillis && nowMillisOfDay <= sunsetMillis;
  }
  if (sunriseMillis > sunsetMillis) {
    // Janela atravessa a meia-noite (ex.: 23:00-05:00): dois períodos.
    return nowMillisOfDay >= sunriseMillis || nowMillisOfDay <= sunsetMillis;
  }
  // Nascer == pôr do sol: janela de 24h, exceto o instante exato.
  return !(nowMillisOfDay === sunriseMillis);
}

/**
 * Janela solar do retorno de getForecast, resolvida no fuso do usuario para que
 * `isDaylight` e o fallback de standby usem horas do local e nao do processo.
 */
export function toSolarWindowInTimeZone(
  result: { sunrise?: string | null; sunset?: string | null },
  now: Date = new Date(),
  timeZone: string = DEFAULT_LOCAL_TIME_ZONE
): { sunrise?: string | null; sunset?: string | null; isDaylight: boolean } {
  const window = resolveDaylightWindowInstant(result.sunrise, result.sunset, timeZone, now);
  return {
    sunrise: result.sunrise ?? null,
    sunset: result.sunset ?? null,
    isDaylight: window
      ? now.getTime() >= window.sunrise.getTime() && now.getTime() <= window.sunset.getTime()
      : false,
  };
}

interface CacheEntry {
  result: SolarForecastResult;
  timestamp: number;
}

/**
 * Serviço Singleton resiliente para consulta meteorológica aberta (Open-Meteo).
 * Fornece dados de irradiância diária (MJ/m²), duração solar e cálculo dinâmico
 * do limiar de descarregamento (histerese adaptativa).
 *
 * Cache inteligente em memória: TTL de 2 horas por coordenada geográfica.
 * Fail-Safe: Nunca trava o ciclo de sincronização em caso de falha de rede/timeout.
 */
export class OpenMeteoSolarForecastService {
  private static instance: OpenMeteoSolarForecastService | null = null;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly CACHE_TTL_MS = 2 * 60 * 60 * 1000; // 2 horas
  private readonly weatherCache = new Map<
    string,
    { result: WeatherForecastResponseData; timestamp: number }
  >();
  private readonly WEATHER_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hora

  private constructor() {}

  public static getInstance(): OpenMeteoSolarForecastService {
    if (!OpenMeteoSolarForecastService.instance) {
      OpenMeteoSolarForecastService.instance = new OpenMeteoSolarForecastService();
    }
    return OpenMeteoSolarForecastService.instance;
  }

  public clearCacheForTests(): void {
    this.cache.clear();
    this.weatherCache.clear();
  }

  public calculateExpectationLevel(radiationMj: number): SolarExpectationLevel {
    if (radiationMj > 18) {
      return "SOLAR_EXCELLENT";
    }
    if (radiationMj >= 12) {
      return "SOLAR_GOOD";
    }
    if (radiationMj >= 8) {
      return "SOLAR_MODERATE";
    }
    return "SOLAR_POOR";
  }

  public calculateAdaptiveThreshold(
    expectation: SolarExpectationLevel,
    minAdaptiveThreshold: number,
    maxAdaptiveThreshold: number
  ): number {
    const min = Math.min(minAdaptiveThreshold, maxAdaptiveThreshold);
    const max = Math.max(minAdaptiveThreshold, maxAdaptiveThreshold);
    const range = max - min;

    switch (expectation) {
      case "SOLAR_EXCELLENT":
        return min;
      case "SOLAR_GOOD":
        return Math.round(min + range * 0.33);
      case "SOLAR_MODERATE":
        return Math.round(min + range * 0.66);
      case "SOLAR_POOR":
        return max;
    }
  }

  public buildForecastSummary(
    expectation: SolarExpectationLevel,
    radiationMj: number,
    effectiveThreshold: number
  ): string {
    const formattedMj = radiationMj.toFixed(1);
    switch (expectation) {
      case "SOLAR_EXCELLENT":
        return `Sol pleno previsto para hoje (${formattedMj} MJ/m²). Descarregamento expandido para até ${effectiveThreshold}%.`;
      case "SOLAR_GOOD":
        return `Boa radiação solar prevista (${formattedMj} MJ/m²). Corte ajustado para ${effectiveThreshold}%.`;
      case "SOLAR_MODERATE":
        return `Radiação solar moderada (${formattedMj} MJ/m²). Corte de segurança em ${effectiveThreshold}%.`;
      case "SOLAR_POOR":
        return `Baixa radiação / tempo nublado (${formattedMj} MJ/m²). Reserva preservada em ${effectiveThreshold}%.`;
    }
  }

  /**
   * Métricas de geração. `options.deviceModel` aplica o teto de entrada solar
   * do dispositivo sobre a potência instalada dos painéis; sem modelo, usa
   * os painéis cheios (compatível com chamadas legadas/testes puros).
   */
  public calculateGenerationMetrics(
    radiationMj: number,
    solarCapacityWatts = 0,
    options?: { deviceModel?: string | null }
  ): {
    peakSunHours: number;
    irradianceKwhM2: number;
    estimatedDailyGenerationKwh: number;
    effectiveSolarCapacityWatts: number;
    solarPanelCapacityWatts: number;
    solarInputMaxWatts: number | null;
    solarInputMaxLabel: string | null;
    isSolarCapacityCapped: boolean;
    isPanelCapacityConfigured: boolean;
  } {
    const peakSunHours = Number((radiationMj / 3.6).toFixed(2));
    const irradianceKwhM2 = peakSunHours;
    const resolved = resolveEffectiveSolarCapacityWatts(solarCapacityWatts, options?.deviceModel);
    const estimatedDailyGenerationKwh = Number(
      ((resolved.effectiveCapacityWatts / 1000) * peakSunHours * 0.85).toFixed(2)
    );
    return {
      peakSunHours,
      irradianceKwhM2,
      estimatedDailyGenerationKwh,
      effectiveSolarCapacityWatts: resolved.effectiveCapacityWatts,
      solarPanelCapacityWatts: resolved.panelCapacityWatts,
      solarInputMaxWatts: resolved.solarInputMaxWatts,
      solarInputMaxLabel: resolved.solarInputMaxLabel,
      isSolarCapacityCapped: resolved.isCapped,
      isPanelCapacityConfigured: resolved.isPanelCapacityConfigured,
    };
  }

  public async getForecast(
    latitude: number,
    longitude: number,
    minAdaptiveThreshold = 20,
    maxAdaptiveThreshold = 50,
    solarCapacityWatts = 0,
    options?: { timeZone?: string; deviceModel?: string | null }
  ): Promise<SolarForecastResult> {
    // Fuso do usuario: quando omitido usa o padrao do Brasil, nunca o fuso do processo.
    const timeZone = options?.timeZone ?? DEFAULT_LOCAL_TIME_ZONE;
    const cacheKey = `${latitude.toFixed(2)}_${longitude.toFixed(2)}`;
    const now = Date.now();
    const cached = this.cache.get(cacheKey);

    if (cached && now - cached.timestamp < this.CACHE_TTL_MS) {
      const adaptiveThreshold = this.calculateAdaptiveThreshold(
        cached.result.expectationLevel,
        minAdaptiveThreshold,
        maxAdaptiveThreshold
      );
      const metrics = this.calculateGenerationMetrics(
        cached.result.irradianceMj,
        solarCapacityWatts,
        { deviceModel: options?.deviceModel }
      );
      return {
        ...cached.result,
        effectiveTurnOffThreshold: adaptiveThreshold,
        peakSunHours: metrics.peakSunHours,
        irradianceKwhM2: metrics.irradianceKwhM2,
        estimatedDailyGenerationKwh: metrics.estimatedDailyGenerationKwh,
        effectiveSolarCapacityWatts: metrics.effectiveSolarCapacityWatts,
        solarPanelCapacityWatts: metrics.solarPanelCapacityWatts,
        solarInputMaxWatts: metrics.solarInputMaxWatts,
        solarInputMaxLabel: metrics.solarInputMaxLabel,
        isSolarCapacityCapped: metrics.isSolarCapacityCapped,
        isPanelCapacityConfigured: metrics.isPanelCapacityConfigured,
        isDaylight: isWithinDaylightWindow(
          cached.result.sunrise,
          cached.result.sunset,
          new Date(),
          timeZone
        ),
        isCached: true,
      };
    }

    try {
      // Solicita 7 dias de previsão para fallback resiliente (padrão da API é 7 dias, mas explicitamos)
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&daily=shortwave_radiation_sum,sunshine_duration,weathercode,sunrise,sunset&timezone=auto&forecast_days=7`;
      const response = await fetch(url, {
        headers: {
          "User-Agent": "WattFlow-SmartEnergy/1.0",
        },
        signal: AbortSignal.timeout(5000), // Aumentado timeout para 5s para maior resiliência
      });

      if (!response.ok) {
        throw new Error(`Open-Meteo HTTP error: status ${response.status}`);
      }

      const json = await response.json();
      const daily = json?.daily;
      const utcOffsetSeconds =
        typeof json?.utc_offset_seconds === "number" ? json.utc_offset_seconds : null;
      const radiationValues = daily?.shortwave_radiation_sum as number[] | undefined;
      const sunshineValues = daily?.sunshine_duration as number[] | undefined;
      const weatherCodes = daily?.weathercode as number[] | undefined;
      const dates = daily?.time as string[] | undefined;
      const sunriseValues = daily?.sunrise as string[] | undefined;
      const sunsetValues = daily?.sunset as string[] | undefined;

      const count = Array.isArray(dates) ? dates.length : 0;

      // Constrói array de previsão multi-dia para persistência e fallback
      const dailyForecast: SolarForecastResult["dailyForecast"] = [];
      for (let i = 0; i < count; i++) {
        const date = dates?.[i] ?? "";
        const radiationMj = Array.isArray(radiationValues) && typeof radiationValues[i] === "number" ? radiationValues[i] : 0;
        const weatherCode = Array.isArray(weatherCodes) && typeof weatherCodes[i] === "number" ? weatherCodes[i] : 0;
        const rawSunrise = Array.isArray(sunriseValues) && typeof sunriseValues[i] === "string" ? sunriseValues[i] : null;
        const rawSunset = Array.isArray(sunsetValues) && typeof sunsetValues[i] === "string" ? sunsetValues[i] : null;
        const sunrise = withExplicitUtcOffset(rawSunrise, utcOffsetSeconds);
        const sunset = withExplicitUtcOffset(rawSunset, utcOffsetSeconds);
        const isDaylight = isWithinDaylightWindow(sunrise, sunset, new Date(), timeZone);

        dailyForecast.push({
          date,
          sunrise,
          sunset,
          isDaylight,
          radiationMj,
          weatherCode,
        });
      }

      // Dados do dia atual (índice 0) para compatibilidade com código existente
      const radiationMj = dailyForecast[0]?.radiationMj ?? 0;
      const sunshineDuration =
        Array.isArray(sunshineValues) && typeof sunshineValues[0] === "number"
          ? sunshineValues[0]
          : 0;
      const weatherCode = dailyForecast[0]?.weatherCode ?? 0;
      const forecastDate = dailyForecast[0]?.date ?? new Date().toISOString().split("T")[0];
      const sunrise = dailyForecast[0]?.sunrise ?? null;
      const sunset = dailyForecast[0]?.sunset ?? null;
      const isDaylight = dailyForecast[0]?.isDaylight ?? false;

      const expectationLevel = this.calculateExpectationLevel(radiationMj);
      const effectiveTurnOffThreshold = this.calculateAdaptiveThreshold(
        expectationLevel,
        minAdaptiveThreshold,
        maxAdaptiveThreshold
      );
      const forecastSummary = this.buildForecastSummary(
        expectationLevel,
        radiationMj,
        effectiveTurnOffThreshold
      );
      const metrics = this.calculateGenerationMetrics(radiationMj, solarCapacityWatts, {
        deviceModel: options?.deviceModel,
      });

      const result: SolarForecastResult = {
        irradianceMj: Number(radiationMj.toFixed(2)),
        sunshineDurationSeconds: Math.round(sunshineDuration),
        weatherCode,
        expectationLevel,
        effectiveTurnOffThreshold,
        forecastDate,
        isCached: false,
        fetchedAt: new Date(),
        forecastSummary,
        peakSunHours: metrics.peakSunHours,
        irradianceKwhM2: metrics.irradianceKwhM2,
        estimatedDailyGenerationKwh: metrics.estimatedDailyGenerationKwh,
        effectiveSolarCapacityWatts: metrics.effectiveSolarCapacityWatts,
        solarPanelCapacityWatts: metrics.solarPanelCapacityWatts,
        solarInputMaxWatts: metrics.solarInputMaxWatts,
        solarInputMaxLabel: metrics.solarInputMaxLabel,
        isSolarCapacityCapped: metrics.isSolarCapacityCapped,
        isPanelCapacityConfigured: metrics.isPanelCapacityConfigured,
        sunrise,
        sunset,
        isDaylight,
        dailyForecast,
      };

      this.cache.set(cacheKey, {
        result,
        timestamp: now,
      });

      return result;
    } catch (error: unknown) {
      console.warn("[OpenMeteoSolarForecastService] Falha ao consultar Open-Meteo, aplicando fallback gracioso:", error);

      // Tenta usar cache em memória primeiro
      if (cached) {
        return {
          ...cached.result,
          isDaylight: isWithinDaylightWindow(
          cached.result.sunrise,
          cached.result.sunset,
          new Date(),
          timeZone
        ),
          isCached: true,
        };
      }

      // Fallback final: usa dados hardcoded mas com timezone correto
      const fallbackLevel: SolarExpectationLevel = "SOLAR_MODERATE";
      const fallbackThreshold = Math.round(
        minAdaptiveThreshold + (maxAdaptiveThreshold - minAdaptiveThreshold) * 0.5
      );
      const fallbackRadiationMj = 10.0;
      const fallbackMetrics = this.calculateGenerationMetrics(
        fallbackRadiationMj,
        solarCapacityWatts,
        { deviceModel: options?.deviceModel }
      );
      const fallbackSunrise = "06:00";
      const fallbackSunset = "18:00";
      const fallbackIsDaylight = isWithinDaylightWindow(
        fallbackSunrise,
        fallbackSunset,
        new Date(),
        timeZone
      );

      return {
        irradianceMj: fallbackRadiationMj,
        sunshineDurationSeconds: 14400,
        weatherCode: 3,
        expectationLevel: fallbackLevel,
        effectiveTurnOffThreshold: fallbackThreshold,
        forecastDate: new Date().toISOString().split("T")[0],
        isCached: false,
        fetchedAt: new Date(),
        forecastSummary: `Previsão solar indisponível temporariamente. Aplicando corte de segurança intermediário (${fallbackThreshold}%).`,
        peakSunHours: fallbackMetrics.peakSunHours,
        irradianceKwhM2: fallbackMetrics.irradianceKwhM2,
        estimatedDailyGenerationKwh: fallbackMetrics.estimatedDailyGenerationKwh,
        effectiveSolarCapacityWatts: fallbackMetrics.effectiveSolarCapacityWatts,
        solarPanelCapacityWatts: fallbackMetrics.solarPanelCapacityWatts,
        solarInputMaxWatts: fallbackMetrics.solarInputMaxWatts,
        solarInputMaxLabel: fallbackMetrics.solarInputMaxLabel,
        isSolarCapacityCapped: fallbackMetrics.isSolarCapacityCapped,
        isPanelCapacityConfigured: fallbackMetrics.isPanelCapacityConfigured,
        sunrise: fallbackSunrise,
        sunset: fallbackSunset,
        isDaylight: fallbackIsDaylight,
        dailyForecast: [],
      };
    }
  }

  /**
   * Avalia o risco meteorológico imediato e para as próximas 24-48h com base em códigos WMO,
   * precipitação acumulada e velocidade máxima do vento.
   */
  public async evaluateWeatherRisk(
    latitude: number,
    longitude: number,
    rainThresholdMm = 20.0
  ): Promise<WeatherRiskAssessment> {
    const forecastData = await this.getWeatherForecast(
      latitude,
      longitude,
      rainThresholdMm
    );
    return forecastData.assessment;
  }

  /**
   * Consulta a previsão meteorológica completa na Open-Meteo com cache de 1 hora e fail-safe gracioso.
   */
  public async getWeatherForecast(
    latitude: number,
    longitude: number,
    rainThresholdMm = 20.0
  ): Promise<WeatherForecastResponseData> {
    const cacheKey = `weather_${latitude.toFixed(2)}_${longitude.toFixed(2)}`;
    const now = Date.now();
    const cached = this.weatherCache.get(cacheKey);

    if (cached && now - cached.timestamp < this.WEATHER_CACHE_TTL_MS) {
      return {
        ...cached.result,
        isCached: true,
      };
    }

    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&daily=weather_code,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,temperature_2m_max,temperature_2m_min&timezone=auto`;
      const response = await fetch(url, {
        headers: {
          "User-Agent": "WattFlow-WeatherService/1.0",
        },
        signal: AbortSignal.timeout(3000),
      });

      if (!response.ok) {
        throw new Error(`Open-Meteo HTTP error: status ${response.status}`);
      }

      const json = await response.json();
      const daily = json?.daily;

      const weatherCodes = (daily?.weather_code ?? daily?.weathercode) as number[] | undefined;
      const precipitationSums = daily?.precipitation_sum as number[] | undefined;
      const precipitationProbs = daily?.precipitation_probability_max as number[] | undefined;
      const windSpeeds = (daily?.wind_speed_10m_max ?? daily?.windspeed_10m_max) as number[] | undefined;
      const tempMaxes = daily?.temperature_2m_max as number[] | undefined;
      const tempMins = daily?.temperature_2m_min as number[] | undefined;
      const dates = daily?.time as string[] | undefined;

      const count = Array.isArray(dates) ? dates.length : 0;
      const dailyForecast: WeatherForecastResponseData["dailyForecast"] = [];

      for (let i = 0; i < count; i++) {
        const code = weatherCodes?.[i] ?? 0;
        dailyForecast.push({
          date: dates?.[i] ?? new Date().toISOString().split("T")[0],
          weatherCode: code,
          weatherDescription: getWeatherDescriptionByCode(code),
          precipitationMm: Number((precipitationSums?.[i] ?? 0).toFixed(1)),
          precipitationProbability: Math.round(precipitationProbs?.[i] ?? 0),
          windSpeedMaxKmh: Number((windSpeeds?.[i] ?? 0).toFixed(1)),
          temperatureMaxCelsius: Number((tempMaxes?.[i] ?? 25).toFixed(1)),
          temperatureMinCelsius: Number((tempMins?.[i] ?? 18).toFixed(1)),
        });
      }

      let isStormRisk = false;
      let severity: StormSeverity = "NORMAL";
      let primaryRiskDay = dailyForecast[0] ?? {
        date: new Date().toISOString().split("T")[0],
        weatherCode: 0,
        weatherDescription: "Céu limpo",
        precipitationMm: 0,
        precipitationProbability: 0,
        windSpeedMaxKmh: 0,
        temperatureMaxCelsius: 25,
        temperatureMinCelsius: 18,
      };

      const daysToCheck = dailyForecast.slice(0, 2);

      for (const day of daysToCheck) {
        const isSevereCode = day.weatherCode === 96 || day.weatherCode === 99;
        const isHighWind = day.windSpeedMaxKmh > 65;

        if (isSevereCode || isHighWind) {
          isStormRisk = true;
          severity = "SEVERE";
          primaryRiskDay = day;
          break;
        }

        const isModerateCode =
          day.weatherCode === 95 || day.weatherCode === 65 || day.weatherCode === 82;
        const isHeavyRain = day.precipitationMm >= rainThresholdMm;

        if (isModerateCode || isHeavyRain) {
          isStormRisk = true;
          if (severity === "NORMAL") {
            severity = "MODERATE";
            primaryRiskDay = day;
          }
        }
      }

      let alertSummary = `Condições meteorológicas estáveis (${primaryRiskDay.weatherDescription}). Modo econômico solar operando normalmente.`;
      if (severity === "SEVERE") {
        alertSummary = `Alerta de Tempestade Severa: ${primaryRiskDay.weatherDescription} com ventos de até ${primaryRiskDay.windSpeedMaxKmh} km/h e ${primaryRiskDay.precipitationMm} mm de chuva. Modo No-Break Preventivo ativado.`;
      } else if (severity === "MODERATE") {
        alertSummary = `Alerta de Chuva Forte / Tempestade: ${primaryRiskDay.weatherDescription} com ${primaryRiskDay.precipitationMm} mm de precipitação. Modo No-Break Preventivo ativado.`;
      }

      const assessment: WeatherRiskAssessment = {
        isStormRisk,
        severity,
        weatherCode: primaryRiskDay.weatherCode,
        weatherDescription: primaryRiskDay.weatherDescription,
        precipitationSumMm: primaryRiskDay.precipitationMm,
        precipitationProbabilityMax: primaryRiskDay.precipitationProbability,
        windSpeedMaxKmh: primaryRiskDay.windSpeedMaxKmh,
        temperatureMaxCelsius: primaryRiskDay.temperatureMaxCelsius,
        temperatureMinCelsius: primaryRiskDay.temperatureMinCelsius,
        alertSummary,
      };

      const finalResult: WeatherForecastResponseData = {
        assessment,
        dailyForecast,
        fetchedAt: new Date(),
        isCached: false,
      };

      this.weatherCache.set(cacheKey, {
        result: finalResult,
        timestamp: now,
      });

      return finalResult;
    } catch (weatherError: unknown) {
      console.warn(
        "[OpenMeteoSolarForecastService] Falha ao consultar previsão meteorológica, aplicando fallback gracioso:",
        weatherError
      );

      if (cached) {
        return {
          ...cached.result,
          isCached: true,
        };
      }

      const fallbackAssessment: WeatherRiskAssessment = {
        isStormRisk: false,
        severity: "NORMAL",
        weatherCode: 0,
        weatherDescription: "Previsão meteorológica temporariamente indisponível",
        precipitationSumMm: 0,
        precipitationProbabilityMax: 0,
        windSpeedMaxKmh: 0,
        temperatureMaxCelsius: 25,
        temperatureMinCelsius: 18,
        alertSummary:
          "Previsão meteorológica indisponível temporariamente. Sistema mantido em operação normal.",
      };

      return {
        assessment: fallbackAssessment,
        dailyForecast: [
          {
            date: new Date().toISOString().split("T")[0],
            weatherCode: 0,
            weatherDescription: "Céu limpo",
            precipitationMm: 0,
            precipitationProbability: 0,
            windSpeedMaxKmh: 0,
            temperatureMaxCelsius: 25,
            temperatureMinCelsius: 18,
          },
        ],
        fetchedAt: new Date(),
        isCached: false,
      };
    }
  }
}
