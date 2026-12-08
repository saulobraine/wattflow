import type { PrismaClient } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockMqttConnect,
  mockFetchMqttCertification,
  mockFetchDeviceTelemetry,
  mockSetAcOutputState,
  mockFindActiveConfigurationByUserId,
  mockRecordExecutionLog,
} = vi.hoisted(() => ({
  mockMqttConnect: vi.fn(),
  mockFetchMqttCertification: vi.fn(),
  mockFetchDeviceTelemetry: vi.fn(),
  mockSetAcOutputState: vi.fn(),
  mockFindActiveConfigurationByUserId: vi.fn(),
  mockRecordExecutionLog: vi.fn(),
}));

vi.mock("mqtt", () => ({
  default: {
    connect: mockMqttConnect,
  },
}));

vi.mock("../../http/EcoFlowHttpClient", () => ({
  EcoFlowHttpClient: vi.fn(function () {
    return {
      fetchMqttCertification: mockFetchMqttCertification,
      fetchDeviceTelemetry: mockFetchDeviceTelemetry,
      setAcOutputState: mockSetAcOutputState,
    };
  }),
}));

vi.mock("../../repositories/ConfigurationRepository", () => ({
  ConfigurationRepository: vi.fn(function () {
    return {
      recordExecutionLog: mockRecordExecutionLog,
      findActiveConfigurationByUserId: mockFindActiveConfigurationByUserId,
      incrementAtsCycle: vi.fn().mockResolvedValue(1),
    };
  }),
}));

import { AccessKey } from "../../../domain/values/AccessKey";
import { AccessSecret } from "../../../domain/values/AccessSecret";
import { DeviceSerialNumber } from "../../../domain/values/DeviceSerialNumber";
import { EcoFlowCredentials } from "../../../domain/models/EcoFlowCredentials";
import { EcoFlowMqttStreamService } from "../EcoFlowMqttStreamService";
import { OrchestratorSyncUseCase } from "../../../application/OrchestratorSyncUseCase";
import { NotificationDispatcher } from "../../notifications/NotificationDispatcher";
import {
  registerManualAcOverride,
  isManualAcOverrideActive,
  resetManualAcOverrideState,
} from "../../security/rateLimiter";
import { AutomationThresholdPair } from "../../../domain/models/AutomationThresholdPair";
import { PercentageValue } from "../../../domain/values/PercentageValue";
import { AutomationProfile } from "../../../domain/models/AutomationProfile";
import { DevicePair } from "../../../domain/models/DevicePair";
import { CredentialsBundle } from "../../../domain/models/CredentialsBundle";
import { OrchestratorConfiguration } from "../../../domain/models/OrchestratorConfiguration";

function createFakeMqttClient() {
  const handlers = new Map<string, (...args: unknown[]) => void>();
  return {
    connected: true,
    reconnecting: false,
    on: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      handlers.set(event, cb);
    }),
    removeAllListeners: vi.fn(),
    subscribe: vi.fn(),
    end: vi.fn(),
    emitEvent(event: string, ...args: unknown[]) {
      handlers.get(event)?.(...args);
    },
  };
}

function buildMockConfigRecord(recordId: string, overrides: Record<string, unknown> = {}) {
  const credentials = new EcoFlowCredentials(new AccessKey("ak-test"), new AccessSecret("as-test"));
  const bundle = new CredentialsBundle(credentials);
  const serial = new DeviceSerialNumber("SN-CONCUR-TEST");
  const devices = new DevicePair(serial);
  const thresholds = new AutomationThresholdPair(new PercentageValue(80), new PercentageValue(30));
  const profile = new AutomationProfile(devices, thresholds);
  const configuration = new OrchestratorConfiguration(bundle, profile);

  return {
    databaseRecordId: recordId,
    ecoflowEndpointRegion: "https://api.ecoflow.com",
    isAutomationActive: true,
    notificationConfig: {
      telegramBotToken: "",
      telegramChatId: "",
      whatsappPhoneNumber: "",
      whatsappApiKey: "",
      isNotificationActive: false,
    },
    configuration,
    lastBatteryTempCelsius: 30,
    lastBatterySoh: 100,
    lastBatteryCycles: 50,
    isThermalProtectionActive: false,
    isAutoStormActive: false,
    isStormModeActive: false,
    isSmartChargingActive: false,
    latitude: null,
    longitude: null,
    ...overrides,
  };
}

describe("Automation Concurrency, Mutex & Manual Override Hierarchy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetManualAcOverrideState();
    OrchestratorSyncUseCase.resetLoggedStatesForTests();
    OrchestratorSyncUseCase.resetActiveUserSyncsForTests();
    NotificationDispatcher.resetDeduplicationCacheForTests();
    EcoFlowMqttStreamService.getInstance().stopStream();
    mockSetAcOutputState.mockResolvedValue("SUCCESS");
  });

  afterEach(() => {
    EcoFlowMqttStreamService.getInstance().stopStream();
    resetManualAcOverrideState();
  });

  describe("OrchestratorSyncUseCase Mutex per User", () => {
    it("deduplicates concurrent executeSyncForUser calls for the same user, running only once", async () => {
      let resolveConfig: (val: unknown) => void;
      const delayedConfigPromise = new Promise((resolve) => {
        resolveConfig = resolve;
      });

      const mockRepo = {
        findActiveConfigurationByUserId: vi.fn().mockImplementation(async () => {
          await delayedConfigPromise;
          return buildMockConfigRecord("rec-concur-1", {
            lastBatteryPercentage: 75,
          });
        }),
        recordExecutionLog: vi.fn().mockResolvedValue(undefined),
        incrementAtsCycle: vi.fn().mockResolvedValue(1),
      };

      const useCase = new OrchestratorSyncUseCase(mockRepo as any);

      // Dispara 2 chamadas simultâneas (ex.: MQTT Stream + Live Cron)
      const promise1 = useCase.executeSyncForUser("user-concur", {
        batteryPercentage: 75,
        solarWatts: 200,
        outputWatts: 100,
        isAcOutputEnabled: true,
      });

      const promise2 = useCase.executeSyncForUser("user-concur", {
        batteryPercentage: 75,
        solarWatts: 200,
        outputWatts: 100,
        isAcOutputEnabled: true,
      });

      // Libera a busca no repositório
      resolveConfig!(undefined);

      const [res1, res2] = await Promise.all([promise1, promise2]);

      expect(res1.hasExecutedSuccessfully).toBe(true);
      expect(res2.hasExecutedSuccessfully).toBe(true);

      // Repositório deve ter sido chamado exatamente UMA vez para o mesmo usuário
      expect(mockRepo.findActiveConfigurationByUserId).toHaveBeenCalledTimes(1);

      // Chamada posterior (após finalização) executa normalmente e limpa o mutex
      const res3 = await useCase.executeSyncForUser("user-concur", {
        batteryPercentage: 76,
        solarWatts: 210,
        outputWatts: 100,
        isAcOutputEnabled: true,
      });
      expect(res3.hasExecutedSuccessfully).toBe(true);
      expect(mockRepo.findActiveConfigurationByUserId).toHaveBeenCalledTimes(2);
    });

    it("allows different users to sync concurrently without blocking each other", async () => {
      const mockRepo = {
        findActiveConfigurationByUserId: vi.fn().mockImplementation(async (userId: string) => {
          return buildMockConfigRecord(`rec-${userId}`);
        }),
        recordExecutionLog: vi.fn().mockResolvedValue(undefined),
        incrementAtsCycle: vi.fn().mockResolvedValue(1),
      };

      const useCase = new OrchestratorSyncUseCase(mockRepo as any);

      const [resUserA, resUserB] = await Promise.all([
        useCase.executeSyncForUser("user-A", {
          batteryPercentage: 80,
          solarWatts: 300,
          outputWatts: 100,
          isAcOutputEnabled: false,
        }),
        useCase.executeSyncForUser("user-B", {
          batteryPercentage: 50,
          solarWatts: 100,
          outputWatts: 50,
          isAcOutputEnabled: true,
        }),
      ]);

      expect(resUserA.hasExecutedSuccessfully).toBe(true);
      expect(resUserB.hasExecutedSuccessfully).toBe(true);
      expect(mockRepo.findActiveConfigurationByUserId).toHaveBeenCalledWith("user-A");
      expect(mockRepo.findActiveConfigurationByUserId).toHaveBeenCalledWith("user-B");
    });
  });

  describe("Manual AC Override Cooldown & Hierarchy", () => {
    it("registers manual override and enforces cooldown window", () => {
      expect(isManualAcOverrideActive("user-override-1")).toBe(false);

      registerManualAcOverride("user-override-1", 500); // 500ms
      expect(isManualAcOverrideActive("user-override-1")).toBe(true);
    });

    it("EcoFlowMqttStreamService aborts automation evaluation when manual override is active", async () => {
      const fakeClient = createFakeMqttClient();
      mockMqttConnect.mockReturnValue(fakeClient);
      mockFetchMqttCertification.mockResolvedValue({
        protocol: "mqtts",
        brokerHost: "mqtt.ecoflow.com",
        brokerPort: 8883,
        certificateAccount: "acct-override",
        certificatePassword: "pass-override",
      });

      const mockDb = {
        syncExecutionLog: { create: vi.fn().mockResolvedValue({}) },
        userConfiguration: {
          findUnique: vi.fn().mockResolvedValue({
            id: "cfg-override",
            userId: "user-override",
            isAutomationActive: true,
          }),
        },
      } as unknown as PrismaClient;

      const service = EcoFlowMqttStreamService.getInstance();
      await service.startStream({
        userId: "user-override",
        credentials: new EcoFlowCredentials(new AccessKey("ak-o"), new AccessSecret("as-o")),
        serialNumber: new DeviceSerialNumber("SN-OVERRIDE"),
        baseApiUrl: "https://api.ecoflow.com",
        databaseClient: mockDb,
        userConfigurationId: "cfg-override",
      });

      // Ativa override manual para o usuário
      registerManualAcOverride("user-override", 10_000);

      // Envia telemetria normal com bateria 92% e AC desligado (normalmente ligaria AC)
      fakeClient.emitEvent(
        "message",
        "/open/acct-override/SN-OVERRIDE/quota",
        Buffer.from(
          JSON.stringify({
            params: {
              "bmsMaster.soc": 92,
              "mppt.inWatts": 400,
              "inv.cfgAcEnabled": 0,
            },
          })
        )
      );

      await new Promise((r) => setTimeout(r, 50));

      // Deve ter abortado a comutação e NÃO acionado o ligamento da AC
      expect(mockSetAcOutputState).not.toHaveBeenCalled();
    });

    it("bypasses manual override when battery reaches critical threshold (<= 10%)", async () => {
      const fakeClient = createFakeMqttClient();
      mockMqttConnect.mockReturnValue(fakeClient);
      mockFetchMqttCertification.mockResolvedValue({
        protocol: "mqtts",
        brokerHost: "mqtt.ecoflow.com",
        brokerPort: 8883,
        certificateAccount: "acct-crit-override",
        certificatePassword: "pass-crit-override",
      });

      const record = buildMockConfigRecord("rec-crit-override", {
        lastBatteryPercentage: 15,
      });
      mockFindActiveConfigurationByUserId.mockResolvedValue(record);

      const mockDb = {
        syncExecutionLog: { create: vi.fn().mockResolvedValue({}) },
        userConfiguration: {
          findUnique: vi.fn().mockResolvedValue({
            id: "cfg-crit-override",
            userId: "user-crit-override",
            isAutomationActive: true,
          }),
        },
      } as unknown as PrismaClient;

      const service = EcoFlowMqttStreamService.getInstance();
      await service.startStream({
        userId: "user-crit-override",
        credentials: new EcoFlowCredentials(new AccessKey("ak-co"), new AccessSecret("as-co")),
        serialNumber: new DeviceSerialNumber("SN-CRIT-OVERRIDE"),
        baseApiUrl: "https://api.ecoflow.com",
        databaseClient: mockDb,
        userConfigurationId: "cfg-crit-override",
      });

      registerManualAcOverride("user-crit-override", 10_000);

      // Bateria crítica em 8% com AC ligado -> deve ignorar o override e comutar para rede
      fakeClient.emitEvent(
        "message",
        "/open/acct-crit-override/SN-CRIT-OVERRIDE/quota",
        Buffer.from(
          JSON.stringify({
            params: {
              "bmsMaster.soc": 8,
              "inv.cfgAcEnabled": 1,
            },
          })
        )
      );

      await new Promise((r) => setTimeout(r, 60));

      // Segurança crítica: executou a comutação para desligar AC
      expect(mockSetAcOutputState).toHaveBeenCalledWith(expect.anything(), false);
    });
  });

  describe("Falha silenciosa da EcoFlow no caminho diurno (P0)", () => {
    const buildRepo = (recordId: string) => ({
      findActiveConfigurationByUserId: vi.fn().mockResolvedValue(buildMockConfigRecord(recordId)),
      recordExecutionLog: vi.fn().mockResolvedValue(undefined),
      tryClaimAtsSwitch: vi.fn().mockResolvedValue({ claimed: true }),
      rollbackAtsSwitchClaim: vi.fn().mockResolvedValue(undefined),
    });

    const daytimeTelemetry = {
      batteryPercentage: 20,
      solarWatts: 0,
      outputWatts: 120,
      isAcOutputEnabled: true,
    };

    it("não registra a comutação diurna quando a API recusa (mensagem sem exceção) e libera o retry", async () => {
      const dispatchSpy = vi
        .spyOn(NotificationDispatcher.prototype, "dispatchNotification")
        .mockResolvedValue({
          telegramSuccess: false,
          whatsappSuccess: false,
          summaryMessage: "simulada",
        });

      const repo = buildRepo("rec-day-silent-failure");
      const useCase = new OrchestratorSyncUseCase(repo as any);
      mockSetAcOutputState.mockResolvedValueOnce(
        "[EcoFlow] Falha ao acionar saída AC: HTTP 503 (Service Unavailable)"
      );

      const failed = await useCase.executeSyncForUser("user-day-silent", daytimeTelemetry);

      expect(failed.triggeredAction).not.toBe("DISABLE_ECOFLOW_AC");
      expect(repo.rollbackAtsSwitchClaim).toHaveBeenCalledTimes(1);
      expect(repo.recordExecutionLog).not.toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        "DISABLE_ECOFLOW_AC",
        expect.anything(),
        expect.anything(),
        expect.anything()
      );
      expect(dispatchSpy).not.toHaveBeenCalledWith(
        expect.objectContaining({ actionState: "GRID" }),
        expect.anything()
      );

      // Sem trava de propagação: o ciclo seguinte tenta de novo e comuta de fato.
      const retry = await useCase.executeSyncForUser("user-day-silent", daytimeTelemetry);
      expect(retry.triggeredAction).toBe("DISABLE_ECOFLOW_AC");
      expect(mockSetAcOutputState).toHaveBeenCalledTimes(2);

      dispatchSpy.mockRestore();
    });

    it("não registra a comutação diurna quando a API lança exceção e libera o retry", async () => {
      const dispatchSpy = vi
        .spyOn(NotificationDispatcher.prototype, "dispatchNotification")
        .mockResolvedValue({
          telegramSuccess: false,
          whatsappSuccess: false,
          summaryMessage: "simulada",
        });

      const repo = buildRepo("rec-day-throw");
      const useCase = new OrchestratorSyncUseCase(repo as any);
      mockSetAcOutputState.mockRejectedValueOnce(new Error("EcoFlow indisponível"));

      const failed = await useCase.executeSyncForUser("user-day-throw", daytimeTelemetry);

      expect(failed.triggeredAction).not.toBe("DISABLE_ECOFLOW_AC");
      expect(repo.rollbackAtsSwitchClaim).toHaveBeenCalledTimes(1);
      expect(dispatchSpy).not.toHaveBeenCalledWith(
        expect.objectContaining({ actionState: "GRID" }),
        expect.anything()
      );

      const retry = await useCase.executeSyncForUser("user-day-throw", daytimeTelemetry);
      expect(retry.triggeredAction).toBe("DISABLE_ECOFLOW_AC");
      expect(mockSetAcOutputState).toHaveBeenCalledTimes(2);

      dispatchSpy.mockRestore();
    });
  });

  describe("ATS Switch & Telegram Notification Deduplication", () => {
    it("prevents duplicate DISABLE_ECOFLOW_AC switch and Telegram alert when a second sync arrives 1s later with stale isAcOutputEnabled=true", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ ok: true }),
      } as Response);

      try {
        const mockTryClaimAtsSwitch = vi.fn().mockResolvedValue({ claimed: true });
        const mockRepo = {
          findActiveConfigurationByUserId: vi.fn().mockResolvedValue(
            buildMockConfigRecord("rec-dedup-1s", {
              notificationConfig: {
                telegramBotToken: "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11",
                telegramChatId: "99887766",
                isNotificationActive: true,
                isWebPushActive: false,
              },
            })
          ),
          recordExecutionLog: vi.fn().mockResolvedValue(undefined),
          tryClaimAtsSwitch: mockTryClaimAtsSwitch,
        };

        const useCase = new OrchestratorSyncUseCase(mockRepo as any);

        // 13:03:02 - Bateria atinge limite inferior (20%) com AC ainda ligado
        const res1 = await useCase.executeSyncForUser("user-dedup-1s", {
          batteryPercentage: 20,
          solarWatts: 0,
          outputWatts: 150,
          isAcOutputEnabled: true,
        });

        // 13:03:03 - Segundo sync (ex: poller / MQTT) com telemetria ainda retornando isAcOutputEnabled: true
        const res2 = await useCase.executeSyncForUser("user-dedup-1s", {
          batteryPercentage: 20,
          solarWatts: 0,
          outputWatts: 150,
          isAcOutputEnabled: true,
        });

        await new Promise((r) => setTimeout(r, 20));

        expect(res1.triggeredAction).toBe("DISABLE_ECOFLOW_AC");
        expect(res2.triggeredAction).toBe("HOLD_CURRENT_STATE");
        expect(mockSetAcOutputState).toHaveBeenCalledTimes(1);
        expect(mockTryClaimAtsSwitch).toHaveBeenCalledTimes(1);

        const telegramCalls = fetchSpy.mock.calls.filter(([url]) => {
          try {
            return new URL(String(url)).hostname === "api.telegram.org";
          } catch {
            return false;
          }
        });
        expect(telegramCalls).toHaveLength(1);
      } finally {
        fetchSpy.mockRestore();
      }
    });

    it("aborts ATS switch and Telegram alert when cross-process tryClaimAtsSwitch returns claimed=false", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ ok: true }),
      } as Response);

      try {
        const mockRepo = {
          findActiveConfigurationByUserId: vi.fn().mockResolvedValue(
            buildMockConfigRecord("rec-cross-proc", {
              notificationConfig: {
                telegramBotToken: "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11",
                telegramChatId: "99887766",
                isNotificationActive: true,
                isWebPushActive: false,
              },
            })
          ),
          recordExecutionLog: vi.fn().mockResolvedValue(undefined),
          tryClaimAtsSwitch: vi.fn().mockResolvedValue({ claimed: false }),
        };

        const useCase = new OrchestratorSyncUseCase(mockRepo as any);
        const res = await useCase.executeSyncForUser("user-cross-proc", {
          batteryPercentage: 20,
          solarWatts: 0,
          outputWatts: 100,
          isAcOutputEnabled: true,
        });

        await new Promise((r) => setTimeout(r, 20));

        expect(res.triggeredAction).toBe("HOLD_CURRENT_STATE");
        expect(mockSetAcOutputState).not.toHaveBeenCalled();
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        fetchSpy.mockRestore();
      }
    });

    it("deduplicates concurrent and rapid duplicate Telegram dispatches in NotificationDispatcher and releases slot on failure", async () => {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce({
          ok: false,
          status: 502,
          json: async () => ({ ok: false, description: "Bad Gateway" }),
        } as Response)
        .mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({ ok: true }),
        } as Response);

      try {
        const dispatcher = new NotificationDispatcher();
        const payload = {
          title: "ATS Comutada para Concessionária",
          message: "Teste de deduplicação.",
          batteryPercentage: 20,
          solarWatts: 0,
          actionState: "GRID" as const,
        };
        const config = {
          telegramBotToken: "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11",
          telegramChatId: "55443322",
          isNotificationActive: true,
          isWebPushActive: false,
        };

        // 1ª tentativa falha (502) -> deve liberar o slot para retry
        const failed = await dispatcher.dispatchNotification(payload, config);
        expect(failed.telegramSuccess).toBe(false);

        // 2ª e 3ª tentativas concorrentes -> apenas 1 chamada HTTP ao Telegram deve ocorrer
        const [ok1, ok2] = await Promise.all([
          dispatcher.dispatchNotification(payload, config),
          dispatcher.dispatchNotification(payload, config),
        ]);

        expect(ok1.telegramSuccess).toBe(true);
        expect(ok2.telegramSuccess).toBe(true);
        expect(fetchSpy).toHaveBeenCalledTimes(2); // 1 falha + 1 sucesso deduplicado
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });
});
