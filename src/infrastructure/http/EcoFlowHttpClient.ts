import { BatteryLevel } from "../../domain/values/BatteryLevel";
import { DeviceSerialNumber } from "../../domain/values/DeviceSerialNumber";
import { EcoFlowCredentials } from "../../domain/models/EcoFlowCredentials";
import { SolarGenerationWatts } from "../../domain/values/SolarGenerationWatts";
import { EcoFlowSignatureCalculator } from "../../domain/services/EcoFlowSignatureCalculator";
import { validateEcoFlowMqttBroker } from "../security/ecoflowAllowlist";
import { ecoFlowStatusTracker } from "../services/EcoFlowStatusTracker";

interface EcoFlowQuotaResponseJson {
  code: string;
  message?: string;
  data?: Record<string, unknown>;
}

export interface EcoFlowTelemetryResult {
  batteryLevel: BatteryLevel;
  solarWatts: SolarGenerationWatts;
  outputWatts: number;
  isAcOutputEnabled: boolean | null;
  deviceMaxChargeSoc?: number | null;
  deviceMinDsgSoc?: number | null;
  batteryTempCelsius?: number | null;
  batterySoh?: number | null;
  batteryCycles?: number | null;
  batteryVoltageVolts?: number | null;
  batteryAmperageAmps?: number | null;
}

export interface EcoFlowMqttCertification {
  url: string;
  port: number;
  certificateAccount: string;
  certificatePassword: string;
  protocol?: string;
}

export interface EcoFlowBoundDevice {
  sn: string;
  deviceName: string;
  productName: string;
  online: number;
}

export interface EcoFlowBoundDevicesResult {
  isSuccessful: boolean;
  devices: EcoFlowBoundDevice[];
  errorMessage?: string;
}

interface TelemetryHttpAttempt {
  isSuccessful: boolean;
  quotaData?: Record<string, unknown>;
  errorMessage?: string;
  errorCode?: string;
}

/**
 * Cliente HTTP robusto para a EcoFlow Developer Open API.
 * Implementa a especificação oficial com resiliência:
 * - Suporta múltiplos esquemas de cotas (River 2, Delta 2, Delta Pro, Delta Max)
 * - Converte strings e números retornados pela API nos valores de domínio
 * - Auto-fallback entre endpoints regionais (Global https://api.ecoflow.com e Europa https://api-e.ecoflow.com)
 * - Chaveamento AC com suporte ao padrão oficial acOutCfg e fallback para cmdSet
 * - Mensagens de erro explicitamente prefixadas com [EcoFlow]
 *
 * Respeita Object Calisthenics:
 * - Apenas 2 variáveis de instância (credentials e baseApiUrl)
 * - 1 ponto por linha
 * - Sem a palavra-chave else
 * - Sem abreviações nos identificadores
 * - Apenas um nível de indentação por método
 */
export class EcoFlowHttpClient {
  private static readonly ALLOWED_HOSTS = ["api.ecoflow.com", "api-e.ecoflow.com"];
  private readonly credentials: EcoFlowCredentials;
  private readonly baseApiUrl: string;

  constructor(credentials: EcoFlowCredentials, baseApiUrl: string) {
    this.credentials = credentials;
    this.baseApiUrl = this.sanitizeBaseUrl(baseApiUrl);
  }

  private sanitizeBaseUrl(rawUrl: string): string {
    try {
      const parsed = new URL(rawUrl);
      if (EcoFlowHttpClient.ALLOWED_HOSTS.includes(parsed.hostname)) {
        return `https://${parsed.hostname}`;
      }
    } catch {
      // url inválida, fallback seguro
    }
    return "https://api.ecoflow.com";
  }

  public async fetchDeviceTelemetry(serialNumber: DeviceSerialNumber): Promise<EcoFlowTelemetryResult> {
    let rawSerialNumber = "";
    serialNumber.transferSerialNumber((serialString: string) => {
      rawSerialNumber = serialString;
    });

    const primaryAttempt = await this.performTelemetryRequest(this.baseApiUrl, rawSerialNumber);
    if (primaryAttempt.isSuccessful && primaryAttempt.quotaData) {
      return this.assembleTelemetryResult(primaryAttempt.quotaData);
    }

    const alternateUrl = this.resolveAlternativeEndpoint(this.baseApiUrl);
    const shouldTryAlternate =
      primaryAttempt.errorMessage?.toLowerCase().includes("accesskey") ||
      primaryAttempt.errorCode === "401";

    if (shouldTryAlternate) {
      const alternateAttempt = await this.performTelemetryRequest(alternateUrl, rawSerialNumber);
      if (alternateAttempt.isSuccessful && alternateAttempt.quotaData) {
        return this.assembleTelemetryResult(alternateAttempt.quotaData);
      }
    }

    this.raiseTelemetryError(primaryAttempt);
  }

  public async fetchBatteryLevel(serialNumber: DeviceSerialNumber): Promise<BatteryLevel> {
    const telemetry = await this.fetchDeviceTelemetry(serialNumber);
    return telemetry.batteryLevel;
  }

  /**
   * Obtém as credenciais de certificação MQTT da EcoFlow Developer Open API.
   * Endpoint oficial: GET /iot-open/sign/certification
   */
  public async fetchMqttCertification(): Promise<EcoFlowMqttCertification> {
    const timestampString = Date.now().toString();
    const nonceString = Math.floor(100000 + Math.random() * 900000).toString();
    const queryParameters: Record<string, unknown> = {};

    const calculator = new EcoFlowSignatureCalculator();
    const { signatureDigest, rawAccessKey } = calculator.calculateSignature(
      this.credentials,
      queryParameters,
      nonceString,
      timestampString
    );

    let signatureHex = "";
    signatureDigest.transferDigest((digestString: string) => {
      signatureHex = digestString;
    });

    const requestUrl = `${this.baseApiUrl}/iot-open/sign/certification`;

    let httpResponse: Response;
    try {
      httpResponse = await fetch(requestUrl, {
        method: "GET",
        headers: {
          accessKey: rawAccessKey,
          nonce: nonceString,
          timestamp: timestampString,
          sign: signatureHex,
        },
        signal: AbortSignal.timeout(8000),
      });
    } catch (networkError) {
      const detail = networkError instanceof Error ? networkError.message : "falha de conexão";
      throw new Error(`[EcoFlow] Erro ao obter certificação MQTT (${this.baseApiUrl}): ${detail}`);
    }

    if (!httpResponse.ok) {
      throw new Error(`[EcoFlow] Falha HTTP ao obter certificação MQTT: ${httpResponse.status} em ${this.baseApiUrl}`);
    }

    const responseJson = (await httpResponse.json()) as {
      code: string;
      message?: string;
      data?: {
        url?: string;
        port?: number | string;
        protocol?: string;
        certificateAccount?: string;
        certificatePassword?: string;
      };
    };

    if (responseJson.code !== "0" || !responseJson.data) {
      throw new Error(`[EcoFlow] Resposta inválida na certificação MQTT: ${responseJson.message ?? responseJson.code}`);
    }

    const data = responseJson.data;
    const validatedBroker = validateEcoFlowMqttBroker({
      protocol: data.protocol,
      url: data.url,
      port: data.port,
    });

    const rawAccount = typeof data.certificateAccount === "string" ? data.certificateAccount.trim() : "";
    const rawPassword = typeof data.certificatePassword === "string" ? data.certificatePassword.trim() : "";

    if (!rawAccount || !rawPassword) {
      throw new Error("[EcoFlow] Credenciais de certificação MQTT ausentes ou vazias na resposta da API.");
    }

    return {
      url: validatedBroker.host,
      port: validatedBroker.port,
      certificateAccount: rawAccount,
      certificatePassword: data.certificatePassword as string,
      protocol: validatedBroker.protocol,
    };
  }

  /**
   * Consulta a lista de dispositivos pareados na conta EcoFlow Developer Open API.
   * Endpoint oficial: GET /iot-open/sign/device/list
   */
  public async fetchBoundDevices(): Promise<EcoFlowBoundDevicesResult> {
    const primaryAttempt = await this.performDeviceListRequest(this.baseApiUrl);
    if (primaryAttempt.isSuccessful) {
      return primaryAttempt;
    }

    const alternateUrl = this.resolveAlternativeEndpoint(this.baseApiUrl);
    const isAuthOr401 =
      primaryAttempt.errorMessage?.toLowerCase().includes("accesskey") ||
      primaryAttempt.errorMessage?.toLowerCase().includes("signature") ||
      primaryAttempt.errorMessage?.includes("401");

    if (isAuthOr401) {
      const alternateAttempt = await this.performDeviceListRequest(alternateUrl);
      if (alternateAttempt.isSuccessful) {
        return alternateAttempt;
      }
    }

    return primaryAttempt;
  }

  private async performDeviceListRequest(targetBaseUrl: string): Promise<EcoFlowBoundDevicesResult> {
    const timestampString = Date.now().toString();
    const nonceString = Math.floor(100000 + Math.random() * 900000).toString();
    const queryParameters: Record<string, unknown> = {};

    const calculator = new EcoFlowSignatureCalculator();
    const { signatureDigest, rawAccessKey } = calculator.calculateSignature(
      this.credentials,
      queryParameters,
      nonceString,
      timestampString
    );

    let signatureHex = "";
    signatureDigest.transferDigest((digestString: string) => {
      signatureHex = digestString;
    });

    const requestUrl = `${targetBaseUrl}/iot-open/sign/device/list`;

    try {
      const response = await fetch(requestUrl, {
        method: "GET",
        headers: {
          accessKey: rawAccessKey,
          nonce: nonceString,
          timestamp: timestampString,
          sign: signatureHex,
        },
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        return {
          isSuccessful: false,
          devices: [],
          errorMessage: `[EcoFlow] Falha HTTP ao buscar dispositivos (${response.status}) em ${targetBaseUrl}`,
        };
      }

      const json = (await response.json()) as {
        code: string;
        message?: string;
        data?: Array<Record<string, unknown>>;
      };

      if (json.code !== "0" || !Array.isArray(json.data)) {
        const ecoflowDetail = json.message ?? json.code;
        const normalizedDetail = String(ecoflowDetail).toLowerCase();
        const isAuthFailure =
          normalizedDetail.includes("accesskey") || normalizedDetail.includes("signature");
        const authHint = isAuthFailure
          ? " Verifique Access Key/Secret no Developer Portal da EcoFlow (a assinatura HMAC é calculada no servidor com o Secret salvo)."
          : "";
        return {
          isSuccessful: false,
          devices: [],
          errorMessage: `[EcoFlow] Erro ao listar dispositivos (código ${json.code} em ${targetBaseUrl}): ${ecoflowDetail}.${authHint}`,
        };
      }

      const devices: EcoFlowBoundDevice[] = json.data
        .map((item) => {
          const sn = String(item.sn ?? item.deviceSn ?? "");
          const deviceName = String(item.deviceName ?? item.name ?? sn);
          const productName = String(item.productName ?? item.deviceType ?? item.model ?? "EcoFlow PowerStation");
          const online = typeof item.online === "number" ? item.online : item.online ? 1 : 0;
          return { sn, deviceName, productName, online };
        })
        .filter((d) => d.sn.trim().length > 0);

      return {
        isSuccessful: true,
        devices,
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Falha de rede ao consultar dispositivos";
      return {
        isSuccessful: false,
        devices: [],
        errorMessage: `[EcoFlow] ${message}`,
      };
    }
  }

  /**
   * Aciona ou desativa a saída de corrente alternada (AC) da estação EcoFlow.
   * Suporta o formato oficial acOutCfg (River 2 / Delta 2) com fallback para cmdSet (Delta Pro).
   */
  public async setAcOutputState(serialNumber: DeviceSerialNumber, isEnabled: boolean): Promise<string> {
    let rawSerialNumber = "";
    serialNumber.transferSerialNumber((serialString: string) => {
      rawSerialNumber = serialString;
    });

    const standardResult = await this.dispatchStandardAcCommand(rawSerialNumber, isEnabled, this.baseApiUrl);
    if (standardResult.isSuccess) {
      const stateLabel = isEnabled ? "ligada" : "desligada";
      return `[EcoFlow] Saída AC ${stateLabel} com sucesso (moduleType 5 acOutCfg).`;
    }

    const inverterResult = await this.dispatchInverterAcCommand(rawSerialNumber, isEnabled, this.baseApiUrl);
    if (inverterResult.isSuccess) {
      const stateLabel = isEnabled ? "ligada" : "desligada";
      return `[EcoFlow] Saída AC ${stateLabel} com sucesso (moduleType 3 acOutCfg).`;
    }

    const explicitResult = await this.dispatchExplicitAcCommand(rawSerialNumber, isEnabled, this.baseApiUrl);
    if (explicitResult.isSuccess) {
      const stateLabel = isEnabled ? "ligada" : "desligada";
      return `[EcoFlow] Saída AC ${stateLabel} com sucesso (explicit acOutCfg).`;
    }

    const cmdSetResult = await this.dispatchCmdSetAcCommand(rawSerialNumber, isEnabled, this.baseApiUrl);
    if (cmdSetResult.isSuccess) {
      const stateLabel = isEnabled ? "ligada" : "desligada";
      return `[EcoFlow] Saída AC ${stateLabel} com sucesso (cmdSet 32).`;
    }

    const failureDetail =
      standardResult.errorMessage ||
      inverterResult.errorMessage ||
      explicitResult.errorMessage ||
      cmdSetResult.errorMessage ||
      "Comando não aceito pelos servidores da EcoFlow.";

    return `[EcoFlow] Falha ao acionar saída AC: ${failureDetail}`;
  }

  /**
   * Modula dinamicamente a potência de recarga AC (Slow / Fast Charging Watts).
   * Feature 3.2: Solar Smart Charging (Etapa 4).
   *
   * SEN-04 (regra final, borda de entrada): o dominio aceito e inteiro em
   * [0, 3600]W. 0W e EXPLICITAMENTE permitido = recarga AC suspensa (corte
   * termico/bloqueio de ponta) e e enviado como 0W ao dispositivo. Valores
   * negativos ou nao-finitos sao REJEITADOS sem enviar comando. Acima de 3600W
   * vale o clamp explicito no teto do dominio. Chamadores devem persistir
   * `appliedWatts` (o valor efetivamente enviado), nunca um valor divergente.
   */
  public async setAcChargingSpeed(
    serialNumber: DeviceSerialNumber,
    watts: number
  ): Promise<{ isSuccess: boolean; feedbackMessage: string; appliedWatts?: number | null }> {
    if (typeof watts !== "number" || !Number.isFinite(watts) || watts < 0) {
      return {
        isSuccess: false,
        feedbackMessage: `[EcoFlow] Velocidade de recarga invalida: ${String(watts)}W. Informe um inteiro entre 0W e 3600W.`,
        appliedWatts: null,
      };
    }

    let rawSerialNumber = "";
    serialNumber.transferSerialNumber((serialString: string) => {
      rawSerialNumber = serialString;
    });

    const clampedWatts = Math.min(3600, Math.round(watts));
    const timestampString = Date.now().toString();
    const nonceString = Math.floor(100000 + Math.random() * 900000).toString();
    const requestId = Math.floor(100 + Math.random() * 900);

    const standardPayload: Record<string, unknown> = {
      sn: rawSerialNumber,
      id: requestId,
      version: "1.0",
      moduleType: 5,
      operateType: "acChgCfg",
      params: {
        chgWatts: clampedWatts,
        fastChgWatts: clampedWatts,
        slowChgWatts: clampedWatts,
      },
    };

    const standardResult = await this.sendPutCommand(this.baseApiUrl, standardPayload, nonceString, timestampString);
    if (standardResult.isSuccess) {
      return {
        isSuccess: true,
        feedbackMessage: `[EcoFlow] Potência de recarga AC ajustada para ${clampedWatts}W (moduleType 5 acChgCfg).`,
        appliedWatts: clampedWatts,
      };
    }

    const fallbackPayload: Record<string, unknown> = {
      sn: rawSerialNumber,
      id: requestId,
      version: "1.0",
      operateType: "acChgCfg",
      params: {
        chgWatts: clampedWatts,
        fastChgWatts: clampedWatts,
        slowChgWatts: clampedWatts,
      },
    };

    const fallbackResult = await this.sendPutCommand(this.baseApiUrl, fallbackPayload, nonceString, timestampString);
    if (fallbackResult.isSuccess) {
      return {
        isSuccess: true,
        feedbackMessage: `[EcoFlow] Potência de recarga AC ajustada para ${clampedWatts}W (acChgCfg).`,
        appliedWatts: clampedWatts,
      };
    }

    return {
      isSuccess: false,
      feedbackMessage: `[EcoFlow] Falha ao modular recarga AC: ${standardResult.errorMessage || fallbackResult.errorMessage || "Erro na API EcoFlow"}`,
      appliedWatts: null,
    };
  }

  private async performTelemetryRequest(targetBaseUrl: string, serialNumber: string): Promise<TelemetryHttpAttempt> {
    const timestampString = Date.now().toString();
    const nonceString = Math.floor(100000 + Math.random() * 900000).toString();
    const queryParameters: Record<string, unknown> = { sn: serialNumber };

    const calculator = new EcoFlowSignatureCalculator();
    const { signatureDigest, rawAccessKey } = calculator.calculateSignature(
      this.credentials,
      queryParameters,
      nonceString,
      timestampString
    );

    let signatureHex = "";
    signatureDigest.transferDigest((digestString: string) => {
      signatureHex = digestString;
    });

    const safeBaseUrl = this.sanitizeBaseUrl(targetBaseUrl);
    const requestUrl = `${safeBaseUrl}/iot-open/sign/device/quota/all?sn=${encodeURIComponent(serialNumber)}`;
    const startedAt = Date.now();

    let httpResponse: Response;
    try {
      httpResponse = await fetch(requestUrl, {
        method: "GET",
        headers: {
          accessKey: rawAccessKey,
          nonce: nonceString,
          timestamp: timestampString,
          sign: signatureHex,
        },
        signal: AbortSignal.timeout(8000),
      });
    } catch (networkError) {
      const detail = networkError instanceof Error ? networkError.message : "falha de conexão";
      ecoFlowStatusTracker.recordFailure(`Erro de rede (${targetBaseUrl}): ${detail}`, Date.now() - startedAt);
      return { isSuccessful: false, errorMessage: `Erro de rede (${targetBaseUrl}): ${detail}` };
    }

    if (!httpResponse.ok) {
      ecoFlowStatusTracker.recordFailure(
        `HTTP ${httpResponse.status} (${httpResponse.statusText}) em ${targetBaseUrl}`,
        Date.now() - startedAt
      );
      return {
        isSuccessful: false,
        errorMessage: `HTTP ${httpResponse.status} (${httpResponse.statusText}) em ${targetBaseUrl}`,
      };
    }

    const responseJson = (await httpResponse.json()) as EcoFlowQuotaResponseJson;
    if (responseJson.code !== "0") {
      ecoFlowStatusTracker.recordFailure(
        responseJson.message ?? `código ${responseJson.code}`,
        Date.now() - startedAt
      );
      return {
        isSuccessful: false,
        errorCode: responseJson.code,
        errorMessage: responseJson.message ?? `código ${responseJson.code}`,
      };
    }

    ecoFlowStatusTracker.recordSuccess(
      Date.now() - startedAt,
      this.extractQuotaRemaining(httpResponse.headers)
    );

    return {
      isSuccessful: true,
      quotaData: responseJson.data ?? {},
    };
  }

  private extractQuotaRemaining(headers: Headers): number | null {
    const candidateHeaders = [
      "x-ratelimit-remaining",
      "x-rate-limit-remaining",
      "ratelimit-remaining",
    ];
    for (const headerName of candidateHeaders) {
      const rawValue = headers?.get?.(headerName);
      if (typeof rawValue === "string" && rawValue.trim().length > 0) {
        const parsed = Number(rawValue.trim());
        if (!Number.isNaN(parsed) && parsed >= 0) {
          return Math.floor(parsed);
        }
      }
    }
    return null;
  }

  private assembleTelemetryResult(quotaData: Record<string, unknown>): EcoFlowTelemetryResult {
    const extractedPercentage = this.extractSocFromQuota(quotaData);
    const extractedSolarWatts = this.extractSolarWattsFromQuota(quotaData);
    const extractedOutputWatts = this.extractOutputWattsFromQuota(quotaData);
    const extractedAcState = this.extractAcStateFromQuota(quotaData);
    const extractedMaxChargeSoc = this.extractMaxChargeSocFromQuota(quotaData);
    const extractedMinDsgSoc = this.extractMinDsgSocFromQuota(quotaData);
    const extractedTemp = this.extractBatteryTempFromQuota(quotaData);
    const extractedSoh = this.extractBatterySohFromQuota(quotaData);
    const extractedCycles = this.extractBatteryCyclesFromQuota(quotaData);
    const extractedVolts = this.extractBatteryVoltsFromQuota(quotaData);
    const extractedAmps = this.extractBatteryAmpsFromQuota(quotaData);

    return {
      batteryLevel: new BatteryLevel(extractedPercentage),
      solarWatts: new SolarGenerationWatts(extractedSolarWatts),
      outputWatts: extractedOutputWatts,
      isAcOutputEnabled: extractedAcState,
      deviceMaxChargeSoc: extractedMaxChargeSoc,
      deviceMinDsgSoc: extractedMinDsgSoc,
      batteryTempCelsius: extractedTemp,
      batterySoh: extractedSoh,
      batteryCycles: extractedCycles,
      batteryVoltageVolts: extractedVolts,
      batteryAmperageAmps: extractedAmps,
    };
  }

  private raiseTelemetryError(attempt: TelemetryHttpAttempt): never {
    const rawMessage = attempt.errorMessage ?? "Falha de comunicação com a EcoFlow.";
    const isAccessKeyInvalid = rawMessage.toLowerCase().includes("accesskey");

    if (isAccessKeyInvalid) {
      throw new Error(
        `[EcoFlow] Falha de autenticação (accessKey is invalid): As chaves de acesso informadas não foram reconhecidas nos servidores da EcoFlow (testado em ${this.baseApiUrl}). Verifique suas chaves no Developer Portal da EcoFlow.`
      );
    }

    throw new Error(`[EcoFlow] ${rawMessage}`);
  }

  private resolveAlternativeEndpoint(currentUrl: string): string {
    try {
      const parsed = new URL(currentUrl);
      if (parsed.hostname === "api-e.ecoflow.com") {
        return "https://api.ecoflow.com";
      }
    } catch {
      // fallback
    }
    return "https://api-e.ecoflow.com";
  }

  private async dispatchStandardAcCommand(
    serialNumber: string,
    isEnabled: boolean,
    targetBaseUrl: string
  ): Promise<{ isSuccess: boolean; errorMessage?: string }> {
    const timestampString = Date.now().toString();
    const nonceString = Math.floor(100000 + Math.random() * 900000).toString();
    const requestId = Math.floor(100 + Math.random() * 900);
    const enabledNumericValue = isEnabled ? 1 : 0;

    const requestBody: Record<string, unknown> = {
      sn: serialNumber,
      id: requestId,
      version: "1.0",
      moduleType: 5,
      operateType: "acOutCfg",
      params: {
        enabled: enabledNumericValue,
        xboost: enabledNumericValue,
        out_voltage: -1,
        out_freq: 255,
      },
    };

    return this.sendPutCommand(targetBaseUrl, requestBody, nonceString, timestampString);
  }

  private async dispatchInverterAcCommand(
    serialNumber: string,
    isEnabled: boolean,
    targetBaseUrl: string
  ): Promise<{ isSuccess: boolean; errorMessage?: string }> {
    const timestampString = Date.now().toString();
    const nonceString = Math.floor(100000 + Math.random() * 900000).toString();
    const requestId = Math.floor(100 + Math.random() * 900);
    const enabledNumericValue = isEnabled ? 1 : 0;

    const requestBody: Record<string, unknown> = {
      sn: serialNumber,
      id: requestId,
      version: "1.0",
      moduleType: 3,
      operateType: "acOutCfg",
      params: {
        enabled: enabledNumericValue,
        xboost: enabledNumericValue,
        out_voltage: -1,
        out_freq: 255,
      },
    };

    return this.sendPutCommand(targetBaseUrl, requestBody, nonceString, timestampString);
  }

  private async dispatchExplicitAcCommand(
    serialNumber: string,
    isEnabled: boolean,
    targetBaseUrl: string
  ): Promise<{ isSuccess: boolean; errorMessage?: string }> {
    const timestampString = Date.now().toString();
    const nonceString = Math.floor(100000 + Math.random() * 900000).toString();
    const requestId = Math.floor(100 + Math.random() * 900);
    const enabledNumericValue = isEnabled ? 1 : 0;

    const requestBody: Record<string, unknown> = {
      sn: serialNumber,
      id: requestId,
      version: "1.0",
      moduleType: 5,
      operateType: "acOutCfg",
      params: {
        enabled: enabledNumericValue,
        xboost: enabledNumericValue,
        out_voltage: 120,
        out_freq: 2,
      },
    };

    return this.sendPutCommand(targetBaseUrl, requestBody, nonceString, timestampString);
  }

  private async dispatchCmdSetAcCommand(
    serialNumber: string,
    isEnabled: boolean,
    targetBaseUrl: string
  ): Promise<{ isSuccess: boolean; errorMessage?: string }> {
    const timestampString = Date.now().toString();
    const nonceString = Math.floor(100000 + Math.random() * 900000).toString();
    const enabledNumericValue = isEnabled ? 1 : 0;

    const requestBody: Record<string, unknown> = {
      sn: serialNumber,
      params: {
        cmdSet: 32,
        id: 66,
        enabled: enabledNumericValue,
      },
    };

    return this.sendPutCommand(targetBaseUrl, requestBody, nonceString, timestampString);
  }

  private async sendPutCommand(
    targetBaseUrl: string,
    requestBody: Record<string, unknown>,
    nonceString: string,
    timestampString: string
  ): Promise<{ isSuccess: boolean; errorMessage?: string }> {
    const calculator = new EcoFlowSignatureCalculator();
    const { signatureDigest, rawAccessKey } = calculator.calculateSignature(
      this.credentials,
      requestBody,
      nonceString,
      timestampString
    );

    let signatureHex = "";
    signatureDigest.transferDigest((digestString: string) => {
      signatureHex = digestString;
    });

    const safeBaseUrl = this.sanitizeBaseUrl(targetBaseUrl);
    const requestUrl = `${safeBaseUrl}/iot-open/sign/device/quota`;

    let httpResponse: Response;
    try {
      httpResponse = await fetch(requestUrl, {
        method: "PUT",
        headers: {
          accessKey: rawAccessKey,
          nonce: nonceString,
          timestamp: timestampString,
          sign: signatureHex,
          "Content-Type": "application/json;charset=UTF-8",
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(8000),
      });
    } catch (networkError) {
      const detail = networkError instanceof Error ? networkError.message : "falha de rede";
      return { isSuccess: false, errorMessage: `Erro de rede: ${detail}` };
    }

    if (!httpResponse.ok) {
      return { isSuccess: false, errorMessage: `HTTP ${httpResponse.status} (${httpResponse.statusText})` };
    }

    const responseJson = (await httpResponse.json()) as EcoFlowQuotaResponseJson;
    if (responseJson.code !== "0") {
      return { isSuccess: false, errorMessage: responseJson.message ?? `código ${responseJson.code}` };
    }

    return { isSuccess: true };
  }

  private extractSocFromQuota(quotaData: Record<string, unknown>): number {
    const candidateKeys = [
      "pd.soc",
      "soc",
      "bmsMaster.soc",
      "bmsMaster.f32ShowSoc",
      "bms_bmsStatus.soc",
      "bms_emsStatus.f32ShowSoc",
      "bms_emsStatus.lcdShowSoc",
      "pd.bpPowerSoc",
      "ems.soc",
    ];

    for (const key of candidateKeys) {
      const candidateValue = quotaData[key];
      const parsedNumber = this.parseNumericCandidate(candidateValue);
      const isValidPercentage = parsedNumber !== null && parsedNumber >= 0 && parsedNumber <= 100;
      if (isValidPercentage) {
        return Math.round(parsedNumber);
      }
    }

    throw new Error(
      "[EcoFlow] Métrica de nível de bateria (SoC) não localizada no retorno da EcoFlow. Verifique se o Serial Number está correto e o equipamento ligado."
    );
  }

  private extractSolarWattsFromQuota(quotaData: Record<string, unknown>): number {
    const candidateKeys = [
      "mppt.inWatts",
      "mppt.pvInWatts",
      "mppt.solarInWatts",
      "mppt.pv2InWatts",
      "mppt.outWatts",
      "pd.pvInWatts",
      "pd.chgPowerDc",
      "pd.carWatts",
      "solarInWatts",
      "pvInWatts",
      "bmsMaster.inputWatts",
    ];

    for (const key of candidateKeys) {
      const candidateValue = quotaData[key];
      const parsedNumber = this.parseNumericCandidate(candidateValue);
      const isPositiveWatts = parsedNumber !== null && parsedNumber > 0;
      if (isPositiveWatts) {
        return Math.round(parsedNumber);
      }
    }

    for (const key of candidateKeys) {
      const candidateValue = quotaData[key];
      const parsedNumber = this.parseNumericCandidate(candidateValue);
      const isValidZero = parsedNumber !== null && parsedNumber === 0;
      if (isValidZero) {
        return 0;
      }
    }

    return 0;
  }

  private extractOutputWattsFromQuota(quotaData: Record<string, unknown>): number {
    const primaryCandidate = quotaData["pd.wattsOutSum"] ?? quotaData["wattsOutSum"];
    const parsedPrimary = this.parseNumericCandidate(primaryCandidate);
    if (parsedPrimary !== null && parsedPrimary >= 0) {
      return Math.round(parsedPrimary);
    }

    const isAcEnabled = this.extractAcStateFromQuota(quotaData);
    let inverterWatts = 0;

    const isAcExplicitlyOff = isAcEnabled === false;
    if (!isAcExplicitlyOff) {
      const candidateAcKeys = ["inv.outputWatts", "inv.outWatts", "outputWatts"];
      for (const key of candidateAcKeys) {
        const parsedAc = this.parseNumericCandidate(quotaData[key]);
        if (parsedAc !== null && parsedAc >= 0) {
          inverterWatts = parsedAc;
          break;
        }
      }
    }

    let dcWattsSum = 0;
    const dcKeys = [
      "pd.carWatts",
      "pd.typec1Watts",
      "pd.typec2Watts",
      "pd.usb1Watts",
      "pd.usb2Watts",
    ];
    for (const key of dcKeys) {
      const parsedDc = this.parseNumericCandidate(quotaData[key]);
      if (parsedDc !== null && parsedDc > 0) {
        dcWattsSum += parsedDc;
      }
    }

    return Math.round(inverterWatts + dcWattsSum);
  }

  private extractAcStateFromQuota(quotaData: Record<string, unknown>): boolean | null {
    const candidateKeys = [
      "mppt.cfgAcEnabled",
      "inv.cfgAcEnabled",
      "inv.acOutState",
      "pd.acOutCfg",
    ];

    for (const key of candidateKeys) {
      const candidateValue = quotaData[key];
      const isEnabledState = candidateValue === 1 || candidateValue === "1" || candidateValue === true;
      if (isEnabledState) {
        return true;
      }
      const isDisabledState = candidateValue === 0 || candidateValue === "0" || candidateValue === false;
      if (isDisabledState) {
        return false;
      }
    }

    return null;
  }

  public extractMaxChargeSocFromQuota(quotaData: Record<string, unknown>): number | null {
    const candidateKeys = [
      "bms_emsStatus.maxChargeSoc",
      "ems.maxChargeSoc",
      "bmsMaster.maxChargeSoc",
      "pd.maxChgSoc",
      "maxChargeSoc",
      "maxChgSoc",
      "bms_bmsStatus.maxChargeSoc",
    ];

    for (const key of candidateKeys) {
      const candidateValue = quotaData[key];
      const parsedNumber = this.parseNumericCandidate(candidateValue);
      const isValid = parsedNumber !== null && parsedNumber > 0 && parsedNumber <= 100;
      if (isValid) {
        return Math.round(parsedNumber);
      }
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

  public extractMinDsgSocFromQuota(quotaData: Record<string, unknown>): number | null {
    const candidateKeys = [
      "bms_emsStatus.minDsgSoc",
      "ems.minDsgSoc",
      "bmsMaster.minDsgSoc",
      "pd.minDsgSoc",
      "minDsgSoc",
      "minDischgSoc",
      "bms_bmsStatus.minDsgSoc",
    ];

    for (const key of candidateKeys) {
      const candidateValue = quotaData[key];
      const parsedNumber = this.parseNumericCandidate(candidateValue);
      const isValid = parsedNumber !== null && parsedNumber >= 0 && parsedNumber <= 100;
      if (isValid) {
        return Math.round(parsedNumber);
      }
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

  public extractBatteryTempFromQuota(quotaData: Record<string, unknown>): number | null {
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

    for (const key of candidateKeys) {
      const parsedNumber = this.parseNumericCandidate(quotaData[key]);
      if (parsedNumber !== null) {
        return parsedNumber > 100 ? Number((parsedNumber / 10).toFixed(1)) : Number(parsedNumber.toFixed(1));
      }
    }

    const nestedContainers = ["bms_bmsStatus", "bmsMaster", "bms", "ems", "bms_emsStatus", "bms_kit"];
    for (const container of nestedContainers) {
      const nestedObj = quotaData[container];
      if (typeof nestedObj === "object" && nestedObj !== null) {
        const nestedRec = nestedObj as Record<string, unknown>;
        const raw = this.parseNumericCandidate(
          nestedRec["temp"] ?? nestedRec["maxCellTemp"] ?? nestedRec["cellTemp"] ?? nestedRec["minCellTemp"]
        );
        if (raw !== null) {
          return raw > 100 ? Number((raw / 10).toFixed(1)) : Number(raw.toFixed(1));
        }
      }
    }

    return null;
  }

  public extractBatterySohFromQuota(quotaData: Record<string, unknown>): number | null {
    const candidateKeys = [
      "bms_bmsStatus.soh",
      "bms_bmsStatus.f32ShowSoh",
      "bmsMaster.soh",
      "bms.soh",
      "soh",
      "f32ShowSoh",
    ];

    for (const key of candidateKeys) {
      const parsedNumber = this.parseNumericCandidate(quotaData[key]);
      if (parsedNumber !== null && parsedNumber >= 0 && parsedNumber <= 100) {
        return Math.round(parsedNumber);
      }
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

    return null;
  }

  public extractBatteryCyclesFromQuota(quotaData: Record<string, unknown>): number | null {
    const candidateKeys = [
      "bms_bmsStatus.cycles",
      "bms_bmsStatus.cycleCount",
      "bmsMaster.cycles",
      "bms.cycles",
      "cycles",
      "cycleCount",
    ];

    for (const key of candidateKeys) {
      const parsedNumber = this.parseNumericCandidate(quotaData[key]);
      if (parsedNumber !== null && parsedNumber >= 0) {
        return Math.round(parsedNumber);
      }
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

    return null;
  }

  public extractBatteryVoltsFromQuota(quotaData: Record<string, unknown>): number | null {
    const candidateKeys = [
      "bms_bmsStatus.vol",
      "bms_bmsStatus.voltage",
      "bmsMaster.vol",
      "bms.vol",
      "vol",
      "voltage",
    ];

    for (const key of candidateKeys) {
      const parsedNumber = this.parseNumericCandidate(quotaData[key]);
      if (parsedNumber !== null && parsedNumber > 0) {
        return parsedNumber > 1000 ? Number((parsedNumber / 1000).toFixed(2)) : Number(parsedNumber.toFixed(2));
      }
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

  public extractBatteryAmpsFromQuota(quotaData: Record<string, unknown>): number | null {
    const candidateKeys = [
      "bms_bmsStatus.amp",
      "bms_bmsStatus.current",
      "bmsMaster.amp",
      "bms.amp",
      "amp",
      "current",
    ];

    for (const key of candidateKeys) {
      const parsedNumber = this.parseNumericCandidate(quotaData[key]);
      if (parsedNumber !== null) {
        return Math.abs(parsedNumber) > 1000
          ? Number((parsedNumber / 1000).toFixed(2))
          : Number(parsedNumber.toFixed(2));
      }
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

  private parseNumericCandidate(candidate: unknown): number | null {
    const isDirectNumber = typeof candidate === "number" && !isNaN(candidate);
    if (isDirectNumber) {
      return candidate;
    }

    const isNonEmptyString = typeof candidate === "string" && candidate.trim().length > 0;
    if (isNonEmptyString) {
      const parsed = Number(candidate.trim());
      const isValidNumber = !isNaN(parsed);
      if (isValidNumber) {
        return parsed;
      }
    }

    return null;
  }
}
