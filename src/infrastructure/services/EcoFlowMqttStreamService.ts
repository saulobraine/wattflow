import mqtt, { MqttClient } from "mqtt";
import { PrismaClient, UserConfiguration as PrismaUserConfiguration } from "@prisma/client";
import { EcoFlowHttpClient } from "../http/EcoFlowHttpClient";
import { EcoFlowCredentials } from "../../domain/models/EcoFlowCredentials";
import { DeviceSerialNumber } from "../../domain/values/DeviceSerialNumber";
import { AccessKey } from "../../domain/values/AccessKey";
import { AccessSecret } from "../../domain/values/AccessSecret";
import {
  resolveEcoFlowEndpointRegion,
  validateEcoFlowMqttBroker,
} from "../security/ecoflowAllowlist";
import { decryptAndMigrateConfigurationSecrets } from "../security/secretMigrationHelper";
import { OrchestratorSyncUseCase } from "../../application/OrchestratorSyncUseCase";
import { ConfigurationRepository } from "../repositories/ConfigurationRepository";
import { isManualAcOverrideActive } from "../security/rateLimiter";
import {
  DEFAULT_LOCAL_TIME_ZONE,
  OpenMeteoSolarForecastService,
  isWithinDaylightWindow,
} from "./OpenMeteoSolarForecastService";

export interface LiveTelemetrySnapshot {
  batteryPercentage: number | null;
  solarInputWatts: number;
  outputWatts: number;
  isAcOutputEnabled: boolean | null;
  updatedAt: Date;
  batteryTempCelsius?: number | null;
  batterySoh?: number | null;
  batteryCycles?: number | null;
  batteryVolts?: number | null;
  batteryAmps?: number | null;
  /** Informação de MPPT (V/A) somente quando o payload do device a expõe. */
  mpptVoltageVolts?: number | null;
  mpptCurrentAmps?: number | null;
  deviceMaxChargeSoc?: number | null;
  deviceMinDsgSoc?: number | null;
}

export type TelemetryListener = (snapshot: LiveTelemetrySnapshot) => void;

export interface MqttStreamConfig {
  userId: string;
  credentials: EcoFlowCredentials;
  serialNumber: DeviceSerialNumber;
  baseApiUrl: string;
  databaseClient?: PrismaClient;
  userConfigurationId?: string;
  isDaylightOnlyActive?: boolean;
  latitude?: number | null;
  longitude?: number | null;
  sunrise?: string | null;
  sunset?: string | null;
}

interface UserMqttStreamState {
  client: MqttClient | null;
  latestTelemetry: LiveTelemetrySnapshot | null;
  subscribedTopic: string | null;
  lastPersistTimeMs: number;
  lastPersistedAcState: boolean | null;
  isConnecting: boolean;
  lastEvaluatedSoc: number | null;
  lastEvaluatedAcState: boolean | null;
  lastEvaluationTimeMs: number;
  isEvaluatingAutomation: boolean;
  // Estado AC preservado por ausência de chave no payload: stale até próximo payload com chave presente.
  acStateStale?: boolean;
  // Cruzamento/toggle não cumprido: próximo evento MQTT reavalia sem esperar socDiff>=1/60s.
  pendingReevaluation?: boolean;
  isDaylightOnlyActive: boolean;
  latitude: number | null;
  longitude: number | null;
  sunrise: string | null;
  sunset: string | null;
  lastSolarCheckTimeMs: number;
}

/**
 * Serviço Singleton multi-tenant que gerencia conexões MQTT nativas com o broker oficial da EcoFlow,
 * isolando estritamente cliente MQTT, tópico, throttling e cache de telemetria por userId (Map<string, UserMqttStreamState>)
 * e exigindo validação estrita de certificado TLS (rejectUnauthorized: true).
 */
export class EcoFlowMqttStreamService {
  private static instance: EcoFlowMqttStreamService | null = null;

  private readonly streamsByUser = new Map<string, UserMqttStreamState>();
  private readonly telemetryListenersByUser = new Map<string, Set<TelemetryListener>>();
  // SEN-14 (F7C): geracao de vida do stream por usuario; stopStream incrementa
  // e starts em voo descartam o resultado obsoleto ao concluir os awaits.
  // O mapa nunca e limpo (limpar resetaria a geracao e ressuscitaria o start).
  private readonly streamGenerationsByUser = new Map<string, number>();

  private constructor() {}

  public static getInstance(): EcoFlowMqttStreamService {
    if (EcoFlowMqttStreamService.instance !== null) {
      return EcoFlowMqttStreamService.instance;
    }

    EcoFlowMqttStreamService.instance = new EcoFlowMqttStreamService();
    return EcoFlowMqttStreamService.instance;
  }

  /**
   * Registra um listener ativo para receber snapshots de telemetria em tempo real para o usuário especificado.
   * Retorna uma função limpa de cancelamento (unsubscribe) que remove o listener e expurga o Set/Map quando vazio.
   */
  public subscribeTelemetry(
    userId: string,
    listener: (snapshot: LiveTelemetrySnapshot) => void
  ): () => void {
    const normalizedUserId = userId?.trim();
    if (!normalizedUserId) {
      return () => {};
    }

    if (!this.telemetryListenersByUser.has(normalizedUserId)) {
      this.telemetryListenersByUser.set(normalizedUserId, new Set());
    }
    this.telemetryListenersByUser.get(normalizedUserId)!.add(listener);

    return () => {
      const userListeners = this.telemetryListenersByUser.get(normalizedUserId);
      if (userListeners) {
        userListeners.delete(listener);
        if (userListeners.size === 0) {
          this.telemetryListenersByUser.delete(normalizedUserId);
        }
      }
    };
  }

  /**
   * Retorna a contagem de listeners ativos de telemetria (para um usuário ou no total).
   */
  public getActiveListenersCount(userId?: string): number {
    if (userId !== undefined) {
      return this.telemetryListenersByUser.get(userId.trim())?.size ?? 0;
    }
    let total = 0;
    for (const set of this.telemetryListenersByUser.values()) {
      total += set.size;
    }
    return total;
  }

  /**
   * Notifica todos os listeners ativos de um usuário sobre a chegada de um novo snapshot de telemetria.
   */
  public broadcastTelemetry(userId: string, snapshot: LiveTelemetrySnapshot): void {
    const normalizedUserId = userId?.trim();
    if (!normalizedUserId) {
      return;
    }

    const listeners = this.telemetryListenersByUser.get(normalizedUserId);
    if (listeners && listeners.size > 0) {
      listeners.forEach((listener) => {
        try {
          listener(snapshot);
        } catch (listenerError) {
          console.warn(
            `[EcoFlow SSE] Erro ao notificar listener para user=${normalizedUserId}:`,
            listenerError
          );
        }
      });
    }
  }

  public async startForUser(databaseClient: PrismaClient, userId: string): Promise<void> {
    if (!userId || userId.trim().length === 0) {
      return;
    }

    const configuration = await databaseClient.userConfiguration.findUnique({
      where: { userId: userId.trim() },
    });

    if (
      !configuration ||
      !configuration.ecoflowAccessKey.trim() ||
      !configuration.ecoflowAccessSecret.trim() ||
      !configuration.ecoflowSerialNumber.trim()
    ) {
      return;
    }

    await this.startStreamFromRecord(databaseClient, configuration);
  }

  public async startWithActiveConfiguration(
    databaseClient: PrismaClient,
    userId?: string
  ): Promise<void> {
    if (userId && userId.trim().length > 0) {
      await this.startForUser(databaseClient, userId.trim());
      return;
    }

    const activeConfigurations = await databaseClient.userConfiguration.findMany({
      where: {
        ecoflowAccessKey: { not: "" },
        ecoflowAccessSecret: { not: "" },
        ecoflowSerialNumber: { not: "" },
      },
    });

    if (activeConfigurations.length === 0) {
      console.warn("[EcoFlow MQTT] Nenhuma configuração com credenciais EcoFlow cadastrada para iniciar stream.");
      return;
    }

    let firstError: unknown = null;
    for (const configRecord of activeConfigurations) {
      try {
        await this.startStreamFromRecord(databaseClient, configRecord);
      } catch (err: unknown) {
        if (!firstError) {
          firstError = err;
        }
      }
    }

    if (firstError && this.getConnectedStreamsCount() === 0 && activeConfigurations.length === 1) {
      throw firstError;
    }
  }

  public async startStream(streamConfig: MqttStreamConfig): Promise<void> {
    const normalizedUserId = streamConfig.userId?.trim();
    if (!normalizedUserId) {
      throw new Error("[EcoFlow MQTT] userId é obrigatório para isolar o stream MQTT.");
    }

    const userState = this.getOrCreateUserState(normalizedUserId);
    const startGeneration = this.streamGenerationsByUser.get(normalizedUserId) ?? 0;
    const isStaleStart = () =>
      (this.streamGenerationsByUser.get(normalizedUserId) ?? 0) !== startGeneration;

    if (streamConfig.isDaylightOnlyActive !== undefined) {
      userState.isDaylightOnlyActive = streamConfig.isDaylightOnlyActive;
      userState.latitude = streamConfig.latitude ?? null;
      userState.longitude = streamConfig.longitude ?? null;
      if (streamConfig.sunrise !== undefined) userState.sunrise = streamConfig.sunrise;
      if (streamConfig.sunset !== undefined) userState.sunset = streamConfig.sunset;
    } else if (
      streamConfig.databaseClient &&
      typeof streamConfig.databaseClient.userConfiguration?.findUnique === "function"
    ) {
      try {
        const configRecord = await streamConfig.databaseClient.userConfiguration.findUnique({
          where: { userId: normalizedUserId },
          select: { isDaylightOnlyActive: true, latitude: true, longitude: true },
        });
        if (configRecord) {
          userState.isDaylightOnlyActive = configRecord.isDaylightOnlyActive ?? false;
          userState.latitude = configRecord.latitude ?? null;
          userState.longitude = configRecord.longitude ?? null;
        }
      } catch {
        // Fallback gracioso
      }
    }

    // SEN-14 (F7C): stopStream durante os awaits acima invalida este start.
    if (isStaleStart()) {
      return;
    }

    if (
      userState.client !== null &&
      (userState.client.connected || Boolean(userState.client.reconnecting))
    ) {
      return;
    }

    if (userState.isDaylightOnlyActive && !userState.sunrise) {
      await this.refreshSolarWindow(userState, streamConfig.databaseClient, streamConfig.userConfigurationId);
    }

    if (isStaleStart()) {
      return;
    }

    if (userState.isConnecting) {
      return;
    }

    userState.isConnecting = true;

    try {
      let rawSerialNumber = "";
      streamConfig.serialNumber.transferSerialNumber((serialString: string) => {
        rawSerialNumber = serialString;
      });

      const validatedApiUrl = resolveEcoFlowEndpointRegion(streamConfig.baseApiUrl);
      const httpClient = new EcoFlowHttpClient(streamConfig.credentials, validatedApiUrl);
      const certification = await httpClient.fetchMqttCertification();

      if (isStaleStart()) {
        // SEN-14 (F7C): stopStream (save de settings) durante o start —
        // descartar sem conectar cliente orfao fora do mapa de streams.
        userState.isConnecting = false;
        console.log(
          `[EcoFlow MQTT] Start obsoleto descartado apos stopStream (user=${normalizedUserId}).`
        );
        return;
      }

      const validatedBroker = validateEcoFlowMqttBroker(certification);
      const brokerUrl = `${validatedBroker.protocol}://${validatedBroker.host}:${validatedBroker.port}`;

      const targetTopic = `/open/${certification.certificateAccount}/${rawSerialNumber}/quota`;
      userState.subscribedTopic = targetTopic;

      const randomSuffix = Math.random().toString(16).slice(2, 10);
      const clientId = `WATTFLOW_${certification.certificateAccount}_${randomSuffix}`;

      console.log(`[EcoFlow MQTT] Conectando ao broker oficial ${brokerUrl} (user=${normalizedUserId})...`);

      const mqttClient = mqtt.connect(brokerUrl, {
        username: certification.certificateAccount,
        password: certification.certificatePassword,
        clientId,
        keepalive: 60,
        clean: true,
        reconnectPeriod: 5000,
        rejectUnauthorized: true,
      });

      this.disposeUserClient(userState);
      userState.client = mqttClient;
      this.setupEventHandlers(normalizedUserId, userState, streamConfig, targetTopic);
    } catch (connectionError) {
      userState.isConnecting = false;
      const detail = connectionError instanceof Error ? connectionError.message : "falha desconhecida";
      console.error("[EcoFlow MQTT] Falha ao inicializar stream:", detail);
      throw connectionError;
    }
  }

  public stopStream(userId?: string): void {
    if (userId !== undefined) {
      const normalized = userId.trim();
      // SEN-14 (F7C): invalida starts em voo deste usuario antes de descartar.
      this.streamGenerationsByUser.set(normalized, (this.streamGenerationsByUser.get(normalized) ?? 0) + 1);
      const state = this.streamsByUser.get(normalized);
      if (state) {
        this.disposeUserClient(state);
        this.streamsByUser.delete(normalized);
      }
      this.telemetryListenersByUser.delete(normalized);
      return;
    }

    // SEN-14 (F7C): invalida starts em voo de todos os usuarios conhecidos.
    const knownUsers = new Set<string>([
      ...this.streamsByUser.keys(),
      ...this.streamGenerationsByUser.keys(),
    ]);
    for (const uid of knownUsers) {
      this.streamGenerationsByUser.set(uid, (this.streamGenerationsByUser.get(uid) ?? 0) + 1);
    }

    for (const [, state] of this.streamsByUser.entries()) {
      this.disposeUserClient(state);
    }
    this.streamsByUser.clear();
    this.telemetryListenersByUser.clear();
  }

  private disposeUserClient(state: UserMqttStreamState): void {
    if (!state.client) {
      return;
    }
    const previousClient = state.client;
    state.client = null;
    if (typeof previousClient.removeAllListeners === "function") {
      previousClient.removeAllListeners();
    }
    previousClient.end(true);
  }

  public getLatestTelemetry(userId?: string, maxAgeMs = 300000): LiveTelemetrySnapshot | null {
    if (!userId || userId.trim().length === 0) {
      return null;
    }

    const state = this.streamsByUser.get(userId.trim());
    if (!state || !state.latestTelemetry) {
      return null;
    }

    const elapsedMs = Date.now() - state.latestTelemetry.updatedAt.getTime();
    if (elapsedMs > maxAgeMs) {
      return null;
    }

    return state.latestTelemetry;
  }

  public isStreamConnected(userId?: string): boolean {
    if (userId !== undefined) {
      const state = this.streamsByUser.get(userId.trim());
      return Boolean(state?.client?.connected);
    }

    return this.getConnectedStreamsCount() > 0;
  }

  /**
   * Atualiza dinamicamente as preferências de janela solar e coordenadas de um usuário no stream MQTT.
   */
  public updateDaylightConfig(
    userId: string,
    isDaylightOnlyActive: boolean,
    latitude?: number | null,
    longitude?: number | null,
    sunrise?: string | null,
    sunset?: string | null
  ): void {
    const normalizedUserId = userId?.trim();
    if (!normalizedUserId) return;
    const userState = this.getOrCreateUserState(normalizedUserId);
    userState.isDaylightOnlyActive = isDaylightOnlyActive;
    if (latitude !== undefined) userState.latitude = latitude;
    if (longitude !== undefined) userState.longitude = longitude;
    if (sunrise !== undefined) userState.sunrise = sunrise;
    if (sunset !== undefined) userState.sunset = sunset;
  }

  /**
   * Verifica de forma síncrona se o momento atual está dentro da janela solar para o usuário.
   * Se isDaylightOnlyActive estiver desativado, retorna true imediatamente (sem bloqueio).
   */
  public isDaylightNow(userState: UserMqttStreamState): boolean {
    if (!userState.isDaylightOnlyActive) {
      return true;
    }
    return isWithinDaylightWindow(
      userState.sunrise ?? "06:00",
      userState.sunset ?? "18:00",
      new Date(),
      DEFAULT_LOCAL_TIME_ZONE
    );
  }

  /**
   * Resolve e atualiza a previsão solar de nascer/pôr do sol para o usuário de forma assíncrona.
   * Aceita opcionalmente databaseClient e userConfigurationId para buscar fallback persistido.
   */
  public async refreshSolarWindow(
    userState: UserMqttStreamState,
    databaseClient?: PrismaClient,
    userConfigurationId?: string
  ): Promise<void> {
    if (
      !userState.isDaylightOnlyActive ||
      typeof userState.latitude !== "number" ||
      typeof userState.longitude !== "number"
    ) {
      return;
    }

    try {
      const solarService = OpenMeteoSolarForecastService.getInstance();
      const forecast = await solarService.getForecast(userState.latitude, userState.longitude);
      userState.sunrise = forecast.sunrise ?? "06:00";
      userState.sunset = forecast.sunset ?? "18:00";
      userState.lastSolarCheckTimeMs = Date.now();
    } catch (err) {
      console.warn("[EcoFlow MQTT] Falha ao atualizar janela solar via Open-Meteo, tentando fallback persistido:", err);

      // Fallback resiliente: busca previsão multi-dia persistida no banco
      if (databaseClient && userConfigurationId) {
        try {
          const config = await databaseClient.userConfiguration.findUnique({
            where: { id: userConfigurationId },
            select: { solarForecastData: true },
          });

          const storedForecast = config?.solarForecastData as
            | Array<{ date: string; sunrise: string | null; sunset: string | null; isDaylight: boolean }>
            | null;

          if (storedForecast && Array.isArray(storedForecast) && storedForecast.length > 0) {
            const now = new Date();
            const todayStr = now.toISOString().split("T")[0];

            let todayForecast = storedForecast.find((f) => f.date === todayStr);
            if (!todayForecast) {
              todayForecast = storedForecast[storedForecast.length - 1];
            }

            if (todayForecast && todayForecast.sunrise && todayForecast.sunset) {
              userState.sunrise = todayForecast.sunrise;
              userState.sunset = todayForecast.sunset;
              userState.lastSolarCheckTimeMs = Date.now();
              console.log(
                `[EcoFlow MQTT] Janela solar restaurada do fallback persistido: ${todayForecast.sunrise} - ${todayForecast.sunset} (data: ${todayForecast.date})`
              );
              return;
            }
          }
        } catch (dbErr) {
          console.warn("[EcoFlow MQTT] Falha ao buscar fallback persistido de janela solar:", dbErr);
        }
      }

      // Último recurso: mantém valores atuais ou usa fallback hardcoded
      if (!userState.sunrise) userState.sunrise = "06:00";
      if (!userState.sunset) userState.sunset = "18:00";
    }
  }

  public getConnectedStreamsCount(): number {
    let connectedCount = 0;
    for (const state of this.streamsByUser.values()) {
      if (state.client?.connected) {
        connectedCount += 1;
      }
    }
    return connectedCount;
  }

  private getOrCreateUserState(userId: string): UserMqttStreamState {
    const existing = this.streamsByUser.get(userId);
    if (existing) {
      return existing;
    }

    const created: UserMqttStreamState = {
      client: null,
      latestTelemetry: null,
      subscribedTopic: null,
      lastPersistTimeMs: 0,
      lastPersistedAcState: null,
      isConnecting: false,
      lastEvaluatedSoc: null,
      lastEvaluatedAcState: null,
      lastEvaluationTimeMs: 0,
      isEvaluatingAutomation: false,
      acStateStale: false,
      pendingReevaluation: false,
      isDaylightOnlyActive: false,
      latitude: null,
      longitude: null,
      sunrise: null,
      sunset: null,
      lastSolarCheckTimeMs: 0,
    };
    this.streamsByUser.set(userId, created);
    return created;
  }

  private async startStreamFromRecord(
    databaseClient: PrismaClient,
    record: PrismaUserConfiguration
  ): Promise<void> {
    const decryptedSecrets = await decryptAndMigrateConfigurationSecrets(databaseClient, record);
    const accessKey = new AccessKey(record.ecoflowAccessKey);
    const accessSecret = new AccessSecret(decryptedSecrets.ecoflowAccessSecret);
    const credentials = new EcoFlowCredentials(accessKey, accessSecret);
    const serialNumber = new DeviceSerialNumber(record.ecoflowSerialNumber);
    const baseApiUrl = resolveEcoFlowEndpointRegion(record.ecoflowEndpointRegion);

    await this.startStream({
      userId: record.userId,
      credentials,
      serialNumber,
      baseApiUrl,
      databaseClient,
      userConfigurationId: record.id,
      isDaylightOnlyActive: record.isDaylightOnlyActive ?? false,
      latitude: record.latitude ?? null,
      longitude: record.longitude ?? null,
    });
  }

  private setupEventHandlers(
    userId: string,
    userState: UserMqttStreamState,
    streamConfig: MqttStreamConfig,
    targetTopic: string
  ): void {
    const client = userState.client;
    if (!client) {
      return;
    }

    client.on("connect", () => {
      userState.isConnecting = false;
      console.log(`[EcoFlow MQTT] Conectado com sucesso (user=${userId}). Inscrevendo em ${targetTopic}`);
      client.subscribe(targetTopic, (subscribeError) => {
        this.handleSubscriptionResult(subscribeError, targetTopic, client);
      });
    });

    client.on("message", (_topic: string, messageBuffer: Buffer) => {
      this.handleIncomingMessage(userState, messageBuffer, streamConfig);
    });

    client.on("error", (mqttError: Error) => {
      console.warn(`[EcoFlow MQTT] Alerta na conexão MQTT (user=${userId}):`, mqttError.message);
    });

    client.on("reconnect", () => {
      console.log(`[EcoFlow MQTT] Reconectando automaticamente ao broker EcoFlow (user=${userId})...`);
    });

    client.on("close", () => {
      userState.isConnecting = false;
    });
  }

  private handleSubscriptionResult(
    subscribeError: Error | null,
    targetTopic: string,
    client: MqttClient
  ): void {
    if (subscribeError) {
      // SEN-15 (F7C): subscribe recusado nao pode virar stream fantasma
      // "conectado" sem dados; encerrar o cliente para forcar reconexao
      // (reconnectPeriod)/reinicio pelo watchdog no proximo start.
      console.error(`[EcoFlow MQTT] Erro ao subscrever em ${targetTopic}:`, subscribeError.message);
      client.end(true);
      return;
    }

    console.log(`[EcoFlow MQTT] Stream ativo 24/7! Escutando telemetria em ${targetTopic}`);
  }

  private handleIncomingMessage(
    userState: UserMqttStreamState,
    messageBuffer: Buffer,
    streamConfig: MqttStreamConfig
  ): void {
    try {
      const rawText = messageBuffer.toString("utf8");
      const parsedJson = JSON.parse(rawText) as Record<string, unknown>;

      const quotaData = this.resolveQuotaPayload(parsedJson);
      this.updateUserSnapshot(userState, quotaData, parsedJson);

      if (userState.latestTelemetry) {
        this.broadcastTelemetry(streamConfig.userId, userState.latestTelemetry);
      }

      const hasDatabaseContext = streamConfig.databaseClient && streamConfig.userConfigurationId;
      if (hasDatabaseContext) {
        this.evaluateAutomationThrottled(userState, streamConfig).catch((evalError) => {
          console.warn("[EcoFlow MQTT] Erro na avaliação de automação:", evalError);
        });

        this.persistTelemetryThrottled(
          userState,
          streamConfig.databaseClient as PrismaClient,
          streamConfig.userConfigurationId as string
        );
      }
    } catch {
      // Ignora payloads não-JSON ou de heartbeat
    }
  }

  private async evaluateAutomationThrottled(
    userState: UserMqttStreamState,
    streamConfig: MqttStreamConfig
  ): Promise<void> {
    const currentSnapshot = userState.latestTelemetry;
    if (!currentSnapshot || !streamConfig.databaseClient) {
      return;
    }

    // Operação Exclusiva em Período Solar: à noite suspende a automação, exceto
    // quando a saída AC ainda está ligada — aí o caso de uso precisa comutar a ATS para a rede.
    if (!this.isDaylightNow(userState) && currentSnapshot.isAcOutputEnabled !== true) {
      console.log(
        `[EcoFlow MQTT:AUDIT] gate=DAYLIGHT_NIGHT user=${streamConfig.userId} soc=${currentSnapshot.batteryPercentage} ac=${currentSnapshot.isAcOutputEnabled} stale=${userState.acStateStale ?? false} pending=${userState.pendingReevaluation ?? false}`
      );
      return;
    }

    // Guarda mandatória: nunca comutar ATS sem leitura válida de bateria
    if (
      currentSnapshot.batteryPercentage === null ||
      currentSnapshot.batteryPercentage === undefined
    ) {
      console.log(
        `[EcoFlow MQTT:AUDIT] gate=NO_BATTERY user=${streamConfig.userId} soc=${currentSnapshot.batteryPercentage} ac=${currentSnapshot.isAcOutputEnabled}`
      );
      return;
    }

    if (userState.isEvaluatingAutomation) {
      console.log(
        `[EcoFlow MQTT:AUDIT] gate=EVAL_IN_FLIGHT user=${streamConfig.userId} soc=${currentSnapshot.batteryPercentage} ac=${currentSnapshot.isAcOutputEnabled} stale=${userState.acStateStale ?? false}`
      );
      return;
    }

    const hasConfigAccess =
      typeof streamConfig.databaseClient.userConfiguration?.findUnique === "function" ||
      typeof (streamConfig.databaseClient as unknown as Record<string, unknown>)["findActiveConfigurationByUserId"] === "function";
    if (!hasConfigAccess) {
      return;
    }

    const currentSoc = currentSnapshot.batteryPercentage;
    const currentAcState = currentSnapshot.isAcOutputEnabled;
    const now = Date.now();

    // Intervenção manual recente (cooldown de 5m):
    // Aborta a comutação automática para respeitar a decisão manual do usuário,
    // a menos que haja emergência crítica de segurança (SOC <= 10% ou corte térmico BMS >= 48°C).
    const isThermalCutoff =
      typeof currentSnapshot.batteryTempCelsius === "number" &&
      currentSnapshot.batteryTempCelsius >= 48;
    const isCriticalBattery = currentSoc <= 10;
    const isOverrideActive = isManualAcOverrideActive(streamConfig.userId);

    if (isOverrideActive && !isCriticalBattery && !isThermalCutoff) {
      console.warn(
        `[EcoFlow MQTT] Automação suspensa temporariamente para user=${streamConfig.userId} devido a intervenção manual recente (cooldown ativo). SOC=${currentSoc}%.`
      );
      return;
    }

    const isFirstEvaluation = userState.lastEvaluationTimeMs === 0;
    const hasAcStateChanged =
      userState.lastEvaluatedAcState !== null &&
      currentAcState !== null &&
      currentAcState !== userState.lastEvaluatedAcState;
    const socDiff =
      userState.lastEvaluatedSoc !== null
        ? Math.abs(currentSoc - userState.lastEvaluatedSoc)
        : 0;
    const elapsedSinceLastEval = now - userState.lastEvaluationTimeMs;

    const shouldEvaluate =
      isFirstEvaluation ||
      hasAcStateChanged ||
      socDiff >= 1 ||
      elapsedSinceLastEval >= 60_000 ||
      userState.pendingReevaluation === true ||
      userState.acStateStale === true;

    if (!shouldEvaluate) {
      console.log(
        `[EcoFlow MQTT:AUDIT] gate=THROTTLED user=${streamConfig.userId} soc=${currentSoc} lastSoc=${userState.lastEvaluatedSoc} elapsedMs=${elapsedSinceLastEval} ac=${currentAcState} stale=${userState.acStateStale ?? false} pending=${userState.pendingReevaluation ?? false}`
      );
      return;
    }

    userState.isEvaluatingAutomation = true;
    try {
      const repository = new ConfigurationRepository(streamConfig.databaseClient);
      const useCase = new OrchestratorSyncUseCase(repository, streamConfig.baseApiUrl);
      const syncResult = await useCase.executeSyncForUser(streamConfig.userId, {
        batteryPercentage: currentSnapshot.batteryPercentage,
        solarWatts: currentSnapshot.solarInputWatts,
        outputWatts: currentSnapshot.outputWatts,
        isAcOutputEnabled: currentSnapshot.isAcOutputEnabled,
        acStateStale: userState.acStateStale ?? false,
        batteryTempCelsius: currentSnapshot.batteryTempCelsius,
        batterySoh: currentSnapshot.batterySoh,
        batteryCycles: currentSnapshot.batteryCycles,
        deviceMaxChargeSoc: currentSnapshot.deviceMaxChargeSoc,
        deviceMinDsgSoc: currentSnapshot.deviceMinDsgSoc,
      });

      userState.lastEvaluationTimeMs = Date.now();
      userState.lastEvaluatedSoc = currentSoc;

      // Sem mutação otimista do snapshot: o próximo payload MQTT reconcilia o estado real.
      // pendingRetry (falha/duplicata/reconfirmação) força reavaliação no próximo evento.
      if (syncResult.pendingRetry) {
        userState.pendingReevaluation = true;
        console.warn(
          `[EcoFlow MQTT:AUDIT] pendingRetry user=${streamConfig.userId} outcome=${syncResult.switchOutcome ?? "UNKNOWN"} action=${syncResult.triggeredAction} soc=${currentSoc} ac=${currentAcState} stale=${userState.acStateStale ?? false}`
        );
      } else {
        userState.pendingReevaluation = false;
      }
      if (
        currentAcState !== null &&
        syncResult.triggeredAction !== "ENABLE_ECOFLOW_AC" &&
        syncResult.triggeredAction !== "DISABLE_ECOFLOW_AC" &&
        !syncResult.pendingRetry
      ) {
        userState.lastEvaluatedAcState = currentAcState;
      }
    } finally {
      userState.isEvaluatingAutomation = false;
    }
  }

  private resolveQuotaPayload(parsedJson: Record<string, unknown>): Record<string, unknown> {
    const paramsCandidate = parsedJson["params"] ?? parsedJson["param"] ?? parsedJson["data"];
    const isNestedObject = typeof paramsCandidate === "object" && paramsCandidate !== null;
    if (isNestedObject) {
      return paramsCandidate as Record<string, unknown>;
    }

    return parsedJson;
  }

  private updateUserSnapshot(
    userState: UserMqttStreamState,
    quotaData: Record<string, unknown>,
    parsedJson?: Record<string, unknown>
  ): void {
    const extractedBattery = this.extractBattery(quotaData, parsedJson);
    const extractedSolarWatts = this.extractSolarWatts(quotaData, parsedJson);
    const extractedOutputWatts = this.extractOutputWatts(quotaData, parsedJson);
    const extractedAcState = this.extractAcState(quotaData, parsedJson);
    const extractedTemp = this.extractBatteryTemp(quotaData, parsedJson);
    const extractedSoh = this.extractBatterySoh(quotaData, parsedJson);
    const extractedCycles = this.extractBatteryCycles(quotaData, parsedJson);
    const extractedVolts = this.extractBatteryVolts(quotaData, parsedJson);
    const extractedAmps = this.extractBatteryAmps(quotaData, parsedJson);
    const extractedMaxChargeSoc = this.extractMaxChargeSoc(quotaData, parsedJson);
    const extractedMinDsgSoc = this.extractMinDsgSoc(quotaData, parsedJson);
    const extractedMpptVolts = this.extractMpptVolts(quotaData);
    const extractedMpptAmps = this.extractMpptAmps(quotaData);

    const previousSnapshot = userState.latestTelemetry;

    let resolvedBattery: number | null;
    if (extractedBattery !== null) {
      const prevBattery = previousSnapshot?.batteryPercentage;
      if (
        extractedBattery === 0 &&
        prevBattery !== null &&
        prevBattery !== undefined &&
        prevBattery > 15
      ) {
        console.warn(
          `[EcoFlow MQTT] Dropout transitório de bateria detectado (0% recebido, anterior ${prevBattery}%). Rejeitando ruído e preservando leitura real.`
        );
        resolvedBattery = prevBattery;
      } else {
        resolvedBattery = extractedBattery;
      }
    } else {
      resolvedBattery = previousSnapshot?.batteryPercentage ?? null;
    }
    const resolvedSolar =
      extractedSolarWatts !== null ? extractedSolarWatts : (previousSnapshot?.solarInputWatts ?? 0);
    const resolvedOutput =
      extractedOutputWatts !== null ? extractedOutputWatts : (previousSnapshot?.outputWatts ?? 0);
    const resolvedAcState =
      extractedAcState !== null ? extractedAcState : (previousSnapshot?.isAcOutputEnabled ?? null);
    // Causa 1: chave ausente => valor preservado é stale; orquestrador reconfirma via API antes de qualquer HOLD.
    userState.acStateStale = extractedAcState === null && resolvedAcState !== null;
    const resolvedTemp =
      extractedTemp !== null ? extractedTemp : (previousSnapshot?.batteryTempCelsius ?? null);
    const resolvedSoh =
      extractedSoh !== null ? extractedSoh : (previousSnapshot?.batterySoh ?? null);
    const resolvedCycles =
      extractedCycles !== null ? extractedCycles : (previousSnapshot?.batteryCycles ?? null);
    const resolvedVolts =
      extractedVolts !== null ? extractedVolts : (previousSnapshot?.batteryVolts ?? null);
    const resolvedAmps =
      extractedAmps !== null ? extractedAmps : (previousSnapshot?.batteryAmps ?? null);
    const resolvedMaxChargeSoc =
      extractedMaxChargeSoc !== null ? extractedMaxChargeSoc : (previousSnapshot?.deviceMaxChargeSoc ?? null);
    const resolvedMinDsgSoc =
      extractedMinDsgSoc !== null ? extractedMinDsgSoc : (previousSnapshot?.deviceMinDsgSoc ?? null);
    const resolvedMpptVolts =
      extractedMpptVolts !== null ? extractedMpptVolts : (previousSnapshot?.mpptVoltageVolts ?? null);
    const resolvedMpptAmps =
      extractedMpptAmps !== null ? extractedMpptAmps : (previousSnapshot?.mpptCurrentAmps ?? null);

    userState.latestTelemetry = {
      batteryPercentage: resolvedBattery,
      solarInputWatts: resolvedSolar,
      outputWatts: resolvedOutput,
      isAcOutputEnabled: resolvedAcState,
      updatedAt: new Date(),
      batteryTempCelsius: resolvedTemp,
      batterySoh: resolvedSoh,
      batteryCycles: resolvedCycles,
      batteryVolts: resolvedVolts,
      batteryAmps: resolvedAmps,
      mpptVoltageVolts: resolvedMpptVolts,
      mpptCurrentAmps: resolvedMpptAmps,
      deviceMaxChargeSoc: resolvedMaxChargeSoc,
      deviceMinDsgSoc: resolvedMinDsgSoc,
    };
  }

  private persistTelemetryThrottled(
    userState: UserMqttStreamState,
    databaseClient: PrismaClient,
    userConfigurationId: string
  ): void {
    if (!userState.latestTelemetry) {
      return;
    }

    // Se Operação Exclusiva em Período Solar estiver ativa e for noite, NUNCA gravar logs no banco
    if (!this.isDaylightNow(userState)) {
      return;
    }

    const currentSnapshot = userState.latestTelemetry;

    // Não persistir telemetria periódica se batteryPercentage for nulo ou dropout inválido
    if (
      currentSnapshot.batteryPercentage === null ||
      currentSnapshot.batteryPercentage === undefined ||
      (currentSnapshot.batteryPercentage <= 0 &&
        userState.lastEvaluatedSoc !== null &&
        userState.lastEvaluatedSoc > 15)
    ) {
      return;
    }

    const now = Date.now();
    const elapsedSinceLastPersist = now - userState.lastPersistTimeMs;

    const hasAcStateChanged =
      userState.lastPersistedAcState !== null &&
      currentSnapshot.isAcOutputEnabled !== null &&
      currentSnapshot.isAcOutputEnabled !== userState.lastPersistedAcState;

    const STATIC_PERSIST_THROTTLE_MS = 300_000;
    const shouldPersist =
      userState.lastPersistTimeMs === 0 ||
      hasAcStateChanged ||
      elapsedSinceLastPersist >= STATIC_PERSIST_THROTTLE_MS;

    if (!shouldPersist) {
      return;
    }

    userState.lastPersistTimeMs = now;
    userState.lastPersistedAcState = currentSnapshot.isAcOutputEnabled;

    const actionTriggered = hasAcStateChanged
      ? currentSnapshot.isAcOutputEnabled
        ? "ENABLE_ECOFLOW_AC"
        : "DISABLE_ECOFLOW_AC"
      : "MQTT_STREAM";

    const executionDetails = hasAcStateChanged
      ? `Comutação da saída AC detectada via stream MQTT (novo estado: ${currentSnapshot.isAcOutputEnabled ? "LIGADA" : "DESLIGADA"}).`
      : "Telemetria consolidada em tempo real via stream MQTT oficial EcoFlow (amostragem periódica 5m).";

    databaseClient.syncExecutionLog
      .create({
        data: {
          userConfigurationId,
          batteryPercentage: currentSnapshot.batteryPercentage,
          solarInputWatts: currentSnapshot.solarInputWatts,
          outputWatts: currentSnapshot.outputWatts,
          actionTriggered,
          executionDetails,
          executedAt: new Date(),
          batteryTempCelsius: currentSnapshot.batteryTempCelsius ?? null,
          batterySoh: currentSnapshot.batterySoh ?? null,
          batteryCycles: currentSnapshot.batteryCycles ?? null,
        },
      })
      .catch((databaseError) => {
        console.warn("[EcoFlow MQTT] Falha ao persistir telemetria do stream:", databaseError);
      });

    const bmsUpdateData: Record<string, unknown> = {};
    if (currentSnapshot.batteryTempCelsius !== null && currentSnapshot.batteryTempCelsius !== undefined) {
      bmsUpdateData.lastBatteryTempCelsius = currentSnapshot.batteryTempCelsius;
    }
    if (currentSnapshot.batterySoh !== null && currentSnapshot.batterySoh !== undefined) {
      bmsUpdateData.lastBatterySoh = currentSnapshot.batterySoh;
    }
    if (currentSnapshot.batteryCycles !== null && currentSnapshot.batteryCycles !== undefined) {
      bmsUpdateData.lastBatteryCycles = currentSnapshot.batteryCycles;
    }

    if (Object.keys(bmsUpdateData).length > 0) {
      databaseClient.userConfiguration
        .update({
          where: { id: userConfigurationId },
          data: bmsUpdateData,
        })
        .catch((databaseError) => {
          console.warn("[EcoFlow MQTT] Falha ao atualizar telemetria BMS em userConfiguration:", databaseError);
        });
    }
  }

  private extractBattery(
    quotaData: Record<string, unknown>,
    parsedJson?: Record<string, unknown>
  ): number | null {
    const candidateKeys = [
      "bmsMaster.soc",
      "bmsMaster.f32ShowSoc",
      "bms_bmsStatus.soc",
      "bms_bmsStatus.f32ShowSoc",
      "pd.soc",
      "pd.bpPowerSoc",
      "ems.soc",
      "soc",
    ];

    const flatBattery = this.extractNumberFromCandidates(quotaData, candidateKeys);
    if (flatBattery !== null) {
      return flatBattery;
    }

    const nestedContainers = ["bmsMaster", "bms", "ems", "pd", "bms_bmsStatus"];
    for (const container of nestedContainers) {
      const nestedObj = quotaData[container];
      if (typeof nestedObj === "object" && nestedObj !== null) {
        const nestedRec = nestedObj as Record<string, unknown>;
        const nestedSoc = this.parseNumericCandidate(
          nestedRec["soc"] ?? nestedRec["f32ShowSoc"] ?? nestedRec["bpPowerSoc"]
        );
        if (nestedSoc !== null && nestedSoc >= 0) {
          return Math.round(nestedSoc);
        }
      }
    }

    const typeCode =
      typeof parsedJson?.["typeCode"] === "string"
        ? (parsedJson["typeCode"] as string).toLowerCase()
        : "";
    const moduleType = parsedJson?.["moduleType"];
    const isBmsContext = typeCode.includes("bms") || moduleType === 2 || moduleType === "2";
    if (isBmsContext) {
      const directSoc = this.parseNumericCandidate(quotaData["soc"] ?? quotaData["f32ShowSoc"]);
      if (directSoc !== null && directSoc >= 0) {
        return Math.round(directSoc);
      }
    }

    return null;
  }

  private extractSolarWatts(
    quotaData: Record<string, unknown>,
    parsedJson?: Record<string, unknown>
  ): number | null {
    const typeCode =
      typeof parsedJson?.["typeCode"] === "string"
        ? (parsedJson["typeCode"] as string).toLowerCase()
        : "";
    const moduleType = parsedJson?.["moduleType"];
    const isMpptContext =
      typeCode.includes("mppt") || moduleType === 5 || moduleType === "5";

    // 1. Objeto aninhado: { mppt: { inWatts: 200, pv2InWatts: 150 } }
    const mpptNested = quotaData["mppt"];
    if (typeof mpptNested === "object" && mpptNested !== null) {
      const mpptRec = mpptNested as Record<string, unknown>;
      const pv1 = this.parseNumericCandidate(
        mpptRec["inWatts"] ??
          mpptRec["pvInWatts"] ??
          mpptRec["solarInWatts"] ??
          mpptRec["outWatts"]
      );
      const pv2 = this.parseNumericCandidate(mpptRec["pv2InWatts"]);
      if (pv1 !== null || pv2 !== null) {
        return Math.round((pv1 ?? 0) + (pv2 ?? 0));
      }
    }

    // 2. Chaves diretas no pacote modular MPPT: { inWatts: 240, pv2InWatts: 60 }
    if (isMpptContext) {
      const directPv1 = this.parseNumericCandidate(
        quotaData["inWatts"] ??
          quotaData["pvInWatts"] ??
          quotaData["solarInWatts"] ??
          quotaData["outWatts"]
      );
      const directPv2 = this.parseNumericCandidate(quotaData["pv2InWatts"]);
      if (directPv1 !== null || directPv2 !== null) {
        return Math.round((directPv1 ?? 0) + (directPv2 ?? 0));
      }
    }

    // 3. Chaves planas pontuadas ou unificadas
    const flatPv1 = this.parseNumericCandidate(
      quotaData["mppt.inWatts"] ??
        quotaData["mppt.pvInWatts"] ??
        quotaData["mppt.solarInWatts"] ??
        quotaData["mppt.outWatts"] ??
        quotaData["pd.pvInWatts"] ??
        quotaData["pd.chgPowerDc"] ??
        quotaData["pd.carWatts"] ??
        quotaData["solarInWatts"] ??
        quotaData["pvInWatts"]
    );
    const flatPv2 = this.parseNumericCandidate(
      quotaData["mppt.pv2InWatts"] ?? quotaData["pv2InWatts"]
    );

    if (flatPv1 !== null || flatPv2 !== null) {
      return Math.round((flatPv1 ?? 0) + (flatPv2 ?? 0));
    }

    // 4. Fallback: bmsMaster.inputWatts se disponível
    const bmsInput = this.parseNumericCandidate(quotaData["bmsMaster.inputWatts"]);
    if (bmsInput !== null && bmsInput >= 0) {
      return Math.round(bmsInput);
    }

    return null;
  }

  private extractOutputWatts(
    quotaData: Record<string, unknown>,
    parsedJson?: Record<string, unknown>
  ): number | null {
    const typeCode =
      typeof parsedJson?.["typeCode"] === "string"
        ? (parsedJson["typeCode"] as string).toLowerCase()
        : "";
    const moduleType = parsedJson?.["moduleType"];
    const isMpptContext =
      typeCode.includes("mppt") || moduleType === 5 || moduleType === "5";
    const isInvContext =
      typeCode.includes("inv") || moduleType === 3 || moduleType === "3";
    const isPdContext =
      typeCode.includes("pd") || moduleType === 1 || moduleType === "1";

    // 1. Objeto aninhado inv ou pd
    const invNested = quotaData["inv"];
    if (typeof invNested === "object" && invNested !== null) {
      const invRec = invNested as Record<string, unknown>;
      const parsedInv = this.parseNumericCandidate(
        invRec["outputWatts"] ?? invRec["outWatts"] ?? invRec["invOutWatts"]
      );
      if (parsedInv !== null && parsedInv >= 0) {
        return Math.round(parsedInv);
      }
    }

    const pdNested = quotaData["pd"];
    if (typeof pdNested === "object" && pdNested !== null) {
      const pdRec = pdNested as Record<string, unknown>;
      const parsedPd = this.parseNumericCandidate(
        pdRec["wattsOutSum"] ?? pdRec["outWatts"]
      );
      if (parsedPd !== null && parsedPd >= 0) {
        return Math.round(parsedPd);
      }
    }

    // 2. Chaves diretas no pacote modular Inversor ou PD
    if (isInvContext) {
      const directInv = this.parseNumericCandidate(
        quotaData["outputWatts"] ?? quotaData["outWatts"] ?? quotaData["invOutWatts"]
      );
      if (directInv !== null && directInv >= 0) {
        return Math.round(directInv);
      }
    }

    if (isPdContext) {
      const directPd = this.parseNumericCandidate(
        quotaData["wattsOutSum"] ?? quotaData["outWatts"]
      );
      if (directPd !== null && directPd >= 0) {
        return Math.round(directPd);
      }
    }

    // 3. Chave primária pd.wattsOutSum ou wattsOutSum
    const primaryCandidate = quotaData["pd.wattsOutSum"] ?? quotaData["wattsOutSum"];
    const parsedPrimary = this.parseNumericCandidate(primaryCandidate);
    if (parsedPrimary !== null && parsedPrimary >= 0) {
      return Math.round(parsedPrimary);
    }

    const isAcEnabled = this.extractAcState(quotaData, parsedJson);
    if (isAcEnabled === false && (isInvContext || isPdContext)) {
      return 0;
    }

    // 4. Chaves planas para saída de inversor (exceto em contexto MPPT onde outWatts é carga DC da bateria)
    if (!isMpptContext) {
      const candidateKeys = ["inv.outputWatts", "inv.outWatts", "invOutWatts", "outputWatts"];
      for (const key of candidateKeys) {
        const candidateValue = quotaData[key];
        const parsedValue = this.parseNumericCandidate(candidateValue);
        if (parsedValue !== null && parsedValue >= 0) {
          return Math.round(parsedValue);
        }
      }
    }

    return null;
  }

  private extractAcState(
    quotaData: Record<string, unknown>,
    parsedJson?: Record<string, unknown>
  ): boolean | null {
    // 1. Objetos aninhados
    const invNested = quotaData["inv"];
    if (typeof invNested === "object" && invNested !== null) {
      const invRec = invNested as Record<string, unknown>;
      const state = this.resolveBooleanState(
        invRec["cfgAcEnabled"] ?? invRec["acOutState"] ?? invRec["acState"]
      );
      if (state !== null) {
        return state;
      }
    }

    const pdNested = quotaData["pd"];
    if (typeof pdNested === "object" && pdNested !== null) {
      const pdRec = pdNested as Record<string, unknown>;
      const state = this.resolveBooleanState(
        pdRec["acOutCfg"] ?? pdRec["acOutState"] ?? pdRec["acState"]
      );
      if (state !== null) {
        return state;
      }
    }

    const mpptNested = quotaData["mppt"];
    if (typeof mpptNested === "object" && mpptNested !== null) {
      const mpptRec = mpptNested as Record<string, unknown>;
      const state = this.resolveBooleanState(mpptRec["cfgAcEnabled"]);
      if (state !== null) {
        return state;
      }
    }

    // 2. Chaves diretas em mensagens modulares
    const typeCode =
      typeof parsedJson?.["typeCode"] === "string"
        ? (parsedJson["typeCode"] as string).toLowerCase()
        : "";
    const moduleType = parsedJson?.["moduleType"];
    const isRelevantModule =
      typeCode.includes("inv") ||
      typeCode.includes("mppt") ||
      typeCode.includes("pd") ||
      moduleType === 1 ||
      moduleType === "1" ||
      moduleType === 3 ||
      moduleType === "3" ||
      moduleType === 5 ||
      moduleType === "5";

    if (isRelevantModule || !parsedJson?.["moduleType"]) {
      const directCandidate = this.resolveBooleanState(
        quotaData["cfgAcEnabled"] ??
          quotaData["acOutState"] ??
          quotaData["acOutCfg"] ??
          quotaData["acState"]
      );
      if (directCandidate !== null) {
        return directCandidate;
      }
    }

    // 3. Chaves candidatas pontuadas
    const candidateKeys = [
      "mppt.cfgAcEnabled",
      "inv.cfgAcEnabled",
      "inv.acOutState",
      "pd.acOutCfg",
      "pd.acOutState",
      "cfgAcEnabled",
      "acOutState",
      "acOutCfg",
      "acState",
    ];

    for (const key of candidateKeys) {
      const candidateValue = quotaData[key];
      const resolved = this.resolveBooleanState(candidateValue);
      if (resolved !== null) {
        return resolved;
      }
    }

    return null;
  }

  private resolveBooleanState(candidateValue: unknown): boolean | null {
    if (candidateValue === 1 || candidateValue === "1" || candidateValue === true) {
      return true;
    }
    if (candidateValue === 0 || candidateValue === "0" || candidateValue === false) {
      return false;
    }
    return null;
  }

  private extractNumberFromCandidates(
    quotaData: Record<string, unknown>,
    keys: string[]
  ): number | null {
    for (const key of keys) {
      const candidateValue = quotaData[key];
      const parsedValue = this.parseNumericCandidate(candidateValue);
      if (parsedValue !== null && parsedValue >= 0) {
        return Math.round(parsedValue);
      }
    }

    return null;
  }

  private extractMpptVolts(quotaData: Record<string, unknown>): number | null {
    const directKeys = [
      "mppt.pvVol",
      "mppt.pvVoltage",
      "mppt.inVol",
      "mppt.inVoltage",
      "mppt.vol",
      "pvVol",
      "pvVoltage",
    ];
    const direct = this.readFirstValidNumber(quotaData, directKeys, (value) => value > 0 && value < 1000);
    if (direct !== null) {
      return Number(direct.toFixed(2));
    }

    const mpptNested = quotaData["mppt"];
    if (typeof mpptNested === "object" && mpptNested !== null) {
      const nested = mpptNested as Record<string, unknown>;
      const raw = this.readFirstValidNumber(
        nested,
        ["pvVol", "pvVoltage", "inVol", "inVoltage", "vol"],
        (value) => value > 0 && value < 1000
      );
      if (raw !== null) {
        return Number(raw.toFixed(2));
      }
    }
    return null;
  }

  private extractMpptAmps(quotaData: Record<string, unknown>): number | null {
    const directKeys = [
      "mppt.pvAmp",
      "mppt.pvCurrent",
      "mppt.inAmp",
      "mppt.inCurrent",
      "mppt.amp",
      "pvAmp",
      "pvCurrent",
    ];
    const direct = this.readFirstValidNumber(quotaData, directKeys, (value) => value >= 0 && value < 1000);
    if (direct !== null) {
      return Number(direct.toFixed(2));
    }

    const mpptNested = quotaData["mppt"];
    if (typeof mpptNested === "object" && mpptNested !== null) {
      const nested = mpptNested as Record<string, unknown>;
      const raw = this.readFirstValidNumber(
        nested,
        ["pvAmp", "pvCurrent", "inAmp", "inCurrent", "amp"],
        (value) => value >= 0 && value < 1000
      );
      if (raw !== null) {
        return Number(raw.toFixed(2));
      }
    }
    return null;
  }

  private readFirstValidNumber(
    data: Record<string, unknown>,
    keys: string[],
    isValid: (value: number) => boolean
  ): number | null {
    for (const key of keys) {
      const parsed = this.parseNumericCandidate(data[key]);
      if (parsed !== null && isValid(parsed)) {
        return parsed;
      }
    }
    return null;
  }

  private parseNumericCandidate(candidate: unknown): number | null {
    const isDirectNumber = typeof candidate === "number" && !isNaN(candidate);
    if (isDirectNumber) {
      return candidate;
    }

    const isNonEmptyString = typeof candidate === "string" && candidate.trim().length > 0;
    if (isNonEmptyString) {
      const parsed = Number(candidate.trim());
      if (!isNaN(parsed)) {
        return parsed;
      }
    }

    return null;
  }

  public extractBatteryTemp(
    quotaData: Record<string, unknown>,
    parsedJson?: Record<string, unknown>
  ): number | null {
    const candidateKeys = [
      "bms_bmsStatus.temp",
      "bms_bmsStatus.maxCellTemp",
      "bms_bmsStatus.minCellTemp",
      "bms_bmsStatus.cellTemp",
      "bmsMaster.temp",
      "bmsMaster.cellTemp",
      "bmsMaster.maxCellTemp",
      "bms.temp",
      "bms.cellTemp",
      "temp",
      "cellTemp",
      "maxCellTemp",
    ];

    const flatTemp = this.extractNumericCandidateFromKeys(quotaData, candidateKeys);
    if (flatTemp !== null) {
      return this.normalizeTemperature(flatTemp);
    }

    const nestedContainers = [
      "bms_bmsStatus",
      "bmsMaster",
      "bms",
      "ems",
      "bms_emsStatus",
      "bms_kit",
    ];
    for (const container of nestedContainers) {
      const nestedObj = quotaData[container];
      if (typeof nestedObj === "object" && nestedObj !== null) {
        const nestedRec = nestedObj as Record<string, unknown>;
        const rawNested = this.parseNumericCandidate(
          nestedRec["temp"] ??
            nestedRec["cellTemp"] ??
            nestedRec["maxCellTemp"] ??
            nestedRec["minCellTemp"]
        );
        if (rawNested !== null) {
          return this.normalizeTemperature(rawNested);
        }
      }
    }

    const typeCode =
      typeof parsedJson?.["typeCode"] === "string"
        ? (parsedJson["typeCode"] as string).toLowerCase()
        : "";
    const moduleType = parsedJson?.["moduleType"];
    const isBmsContext = typeCode.includes("bms") || moduleType === 2 || moduleType === "2";
    if (isBmsContext) {
      const direct = this.parseNumericCandidate(
        quotaData["temp"] ?? quotaData["cellTemp"] ?? quotaData["maxCellTemp"]
      );
      if (direct !== null) {
        return this.normalizeTemperature(direct);
      }
    }

    return null;
  }

  private normalizeTemperature(raw: number): number {
    if (raw > 100) {
      return Number((raw / 10).toFixed(1));
    }
    return Number(raw.toFixed(1));
  }

  public extractBatterySoh(
    quotaData: Record<string, unknown>,
    parsedJson?: Record<string, unknown>
  ): number | null {
    const candidateKeys = [
      "bms_bmsStatus.soh",
      "bms_bmsStatus.f32ShowSoh",
      "bmsMaster.soh",
      "bms.soh",
      "soh",
      "f32ShowSoh",
    ];
    const flatSoh = this.extractNumericCandidateFromKeys(quotaData, candidateKeys);
    if (flatSoh !== null && flatSoh >= 0 && flatSoh <= 100) {
      return Math.round(flatSoh);
    }

    const nestedContainers = ["bms_bmsStatus", "bmsMaster", "bms", "ems", "bms_emsStatus"];
    for (const container of nestedContainers) {
      const nestedObj = quotaData[container];
      if (typeof nestedObj === "object" && nestedObj !== null) {
        const nestedRec = nestedObj as Record<string, unknown>;
        const raw = this.parseNumericCandidate(nestedRec["soh"] ?? nestedRec["f32ShowSoh"]);
        if (raw !== null && raw >= 0 && raw <= 100) {
          return Math.round(raw);
        }
      }
    }

    const typeCode =
      typeof parsedJson?.["typeCode"] === "string"
        ? (parsedJson["typeCode"] as string).toLowerCase()
        : "";
    const moduleType = parsedJson?.["moduleType"];
    const isBmsContext = typeCode.includes("bms") || moduleType === 2 || moduleType === "2";
    if (isBmsContext) {
      const direct = this.parseNumericCandidate(quotaData["soh"] ?? quotaData["f32ShowSoh"]);
      if (direct !== null && direct >= 0 && direct <= 100) {
        return Math.round(direct);
      }
    }

    return null;
  }

  public extractBatteryCycles(
    quotaData: Record<string, unknown>,
    parsedJson?: Record<string, unknown>
  ): number | null {
    const candidateKeys = [
      "bms_bmsStatus.cycles",
      "bms_bmsStatus.cycleCount",
      "bmsMaster.cycles",
      "bms.cycles",
      "cycles",
      "cycleCount",
    ];
    const flatCycles = this.extractNumericCandidateFromKeys(quotaData, candidateKeys);
    if (flatCycles !== null && flatCycles >= 0) {
      return Math.round(flatCycles);
    }

    const nestedContainers = ["bms_bmsStatus", "bmsMaster", "bms", "ems", "bms_emsStatus"];
    for (const container of nestedContainers) {
      const nestedObj = quotaData[container];
      if (typeof nestedObj === "object" && nestedObj !== null) {
        const nestedRec = nestedObj as Record<string, unknown>;
        const raw = this.parseNumericCandidate(nestedRec["cycles"] ?? nestedRec["cycleCount"]);
        if (raw !== null && raw >= 0) {
          return Math.round(raw);
        }
      }
    }

    const typeCode =
      typeof parsedJson?.["typeCode"] === "string"
        ? (parsedJson["typeCode"] as string).toLowerCase()
        : "";
    const moduleType = parsedJson?.["moduleType"];
    const isBmsContext = typeCode.includes("bms") || moduleType === 2 || moduleType === "2";
    if (isBmsContext) {
      const direct = this.parseNumericCandidate(quotaData["cycles"] ?? quotaData["cycleCount"]);
      if (direct !== null && direct >= 0) {
        return Math.round(direct);
      }
    }

    return null;
  }

  public extractBatteryVolts(
    quotaData: Record<string, unknown>,
    parsedJson?: Record<string, unknown>
  ): number | null {
    const candidateKeys = [
      "bms_bmsStatus.vol",
      "bms_bmsStatus.voltage",
      "bmsMaster.vol",
      "bms.vol",
      "vol",
      "voltage",
    ];
    const flatVol = this.extractNumericCandidateFromKeys(quotaData, candidateKeys);
    if (flatVol !== null && flatVol > 0) {
      return flatVol > 1000 ? Number((flatVol / 1000).toFixed(2)) : Number(flatVol.toFixed(2));
    }

    const nestedContainers = ["bms_bmsStatus", "bmsMaster", "bms", "ems", "bms_emsStatus"];
    for (const container of nestedContainers) {
      const nestedObj = quotaData[container];
      if (typeof nestedObj === "object" && nestedObj !== null) {
        const nestedRec = nestedObj as Record<string, unknown>;
        const raw = this.parseNumericCandidate(nestedRec["vol"] ?? nestedRec["voltage"]);
        if (raw !== null && raw > 0) {
          return raw > 1000 ? Number((raw / 1000).toFixed(2)) : Number(raw.toFixed(2));
        }
      }
    }

    return null;
  }

  public extractBatteryAmps(
    quotaData: Record<string, unknown>,
    parsedJson?: Record<string, unknown>
  ): number | null {
    const candidateKeys = [
      "bms_bmsStatus.amp",
      "bms_bmsStatus.current",
      "bmsMaster.amp",
      "bms.amp",
      "amp",
      "current",
    ];
    const flatAmp = this.extractNumericCandidateFromKeys(quotaData, candidateKeys);
    if (flatAmp !== null) {
      return Math.abs(flatAmp) > 1000 ? Number((flatAmp / 1000).toFixed(2)) : Number(flatAmp.toFixed(2));
    }

    const nestedContainers = ["bms_bmsStatus", "bmsMaster", "bms", "ems", "bms_emsStatus"];
    for (const container of nestedContainers) {
      const nestedObj = quotaData[container];
      if (typeof nestedObj === "object" && nestedObj !== null) {
        const nestedRec = nestedObj as Record<string, unknown>;
        const raw = this.parseNumericCandidate(nestedRec["amp"] ?? nestedRec["current"]);
        if (raw !== null) {
          return Math.abs(raw) > 1000 ? Number((raw / 1000).toFixed(2)) : Number(raw.toFixed(2));
        }
      }
    }

    return null;
  }

  public extractMaxChargeSoc(
    quotaData: Record<string, unknown>,
    parsedJson?: Record<string, unknown>
  ): number | null {
    const candidateKeys = [
      "bms_emsStatus.maxChargeSoc",
      "ems.maxChargeSoc",
      "bmsMaster.maxChargeSoc",
      "pd.maxChgSoc",
      "maxChargeSoc",
      "maxChgSoc",
      "bms_bmsStatus.maxChargeSoc",
    ];

    const flatVal = this.extractNumericCandidateFromKeys(quotaData, candidateKeys);
    if (flatVal !== null && flatVal > 0 && flatVal <= 100) {
      return Math.round(flatVal);
    }

    const nestedContainers = ["bmsMaster", "bms", "ems", "bms_emsStatus", "pd", "bms_bmsStatus"];
    for (const container of nestedContainers) {
      const nestedObj = quotaData[container];
      if (typeof nestedObj === "object" && nestedObj !== null) {
        const nestedRec = nestedObj as Record<string, unknown>;
        const raw = this.parseNumericCandidate(
          nestedRec["maxChargeSoc"] ?? nestedRec["maxChgSoc"]
        );
        if (raw !== null && raw > 0 && raw <= 100) {
          return Math.round(raw);
        }
      }
    }

    return null;
  }

  public extractMinDsgSoc(
    quotaData: Record<string, unknown>,
    parsedJson?: Record<string, unknown>
  ): number | null {
    const candidateKeys = [
      "bms_emsStatus.minDsgSoc",
      "ems.minDsgSoc",
      "bmsMaster.minDsgSoc",
      "pd.minDsgSoc",
      "minDsgSoc",
      "minDischgSoc",
      "bms_bmsStatus.minDsgSoc",
    ];

    const flatVal = this.extractNumericCandidateFromKeys(quotaData, candidateKeys);
    if (flatVal !== null && flatVal >= 0 && flatVal <= 100) {
      return Math.round(flatVal);
    }

    const nestedContainers = ["bmsMaster", "bms", "ems", "bms_emsStatus", "pd", "bms_bmsStatus"];
    for (const container of nestedContainers) {
      const nestedObj = quotaData[container];
      if (typeof nestedObj === "object" && nestedObj !== null) {
        const nestedRec = nestedObj as Record<string, unknown>;
        const raw = this.parseNumericCandidate(
          nestedRec["minDsgSoc"] ?? nestedRec["minDischgSoc"]
        );
        if (raw !== null && raw >= 0 && raw <= 100) {
          return Math.round(raw);
        }
      }
    }

    return null;
  }

  private extractNumericCandidateFromKeys(
    quotaData: Record<string, unknown>,
    keys: string[]
  ): number | null {
    for (const key of keys) {
      const candidateValue = quotaData[key];
      const parsed = this.parseNumericCandidate(candidateValue);
      if (parsed !== null) {
        return parsed;
      }
    }
    return null;
  }
}
