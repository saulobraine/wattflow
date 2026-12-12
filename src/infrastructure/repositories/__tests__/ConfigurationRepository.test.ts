import type { PrismaClient } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigurationRepository } from "../ConfigurationRepository";
import { encryptSecret } from "../../security/encryptionHelper";

const VALID_HEX_KEY = "9c3b7e14a8d250f6e1b49c73d8a205f4c6e91b3a7d5f2084b6c19e3d7a5f0821";

describe("ConfigurationRepository.findAllActiveConfigurations", () => {
  const originalEncryptionKey = process.env.ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.ENCRYPTION_KEY = VALID_HEX_KEY;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalEncryptionKey === undefined) {
      delete process.env.ENCRYPTION_KEY;
    } else {
      process.env.ENCRYPTION_KEY = originalEncryptionKey;
    }
  });

  it("isolates per-record decryption/mapping failures and returns all valid configurations", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mockFindMany = vi.fn().mockResolvedValue([
      {
        id: "cfg-valid-1",
        userId: "usr-1",
        ecoflowEndpointRegion: "https://api.ecoflow.com",
        ecoflowAccessKey: "ecoflow-ak-1",
        ecoflowAccessSecret: encryptSecret("ecoflow-secret-1"),
        ecoflowSerialNumber: "R601ZAB10001",
        tuyaAccessId: "",
        tuyaAccessSecret: "",
        tuyaDeviceId: "",
        tuyaEndpointRegion: "https://openapi.tuyaus.com",
        telegramBotToken: encryptSecret("tg-token-1"),
        telegramChatId: "111",
        whatsappPhoneNumber: "",
        whatsappApiKey: "",
        isNotificationActive: true,
        isAutomationActive: true,
        turnOnThreshold: 80,
        turnOffThreshold: 20,
      },
      {
        id: "cfg-corrupt-2",
        userId: "usr-2",
        ecoflowEndpointRegion: "https://api.ecoflow.com",
        ecoflowAccessKey: "ecoflow-ak-2",
        ecoflowAccessSecret: "enc:v1:tampered:payload",
        ecoflowSerialNumber: "R601ZAB10002",
        tuyaAccessId: "",
        tuyaAccessSecret: "",
        tuyaDeviceId: "",
        tuyaEndpointRegion: "https://openapi.tuyaus.com",
        telegramBotToken: "",
        telegramChatId: "",
        whatsappPhoneNumber: "",
        whatsappApiKey: "",
        isNotificationActive: true,
        isAutomationActive: true,
        turnOnThreshold: 80,
        turnOffThreshold: 20,
      },
      {
        id: "cfg-valid-legacy-3",
        userId: "usr-3",
        ecoflowEndpointRegion: "https://api-e.ecoflow.com",
        ecoflowAccessKey: "ecoflow-ak-3",
        ecoflowAccessSecret: "legacy-plaintext-secret-3",
        ecoflowSerialNumber: "R601ZAB10003",
        tuyaAccessId: "",
        tuyaAccessSecret: "",
        tuyaDeviceId: "",
        tuyaEndpointRegion: "https://openapi.tuyaus.com",
        telegramBotToken: "",
        telegramChatId: "",
        whatsappPhoneNumber: "",
        whatsappApiKey: "",
        isNotificationActive: false,
        isAutomationActive: true,
        turnOnThreshold: 85,
        turnOffThreshold: 25,
      },
    ]);
    const mockUpdate = vi.fn().mockResolvedValue({});

    const mockPrisma = {
      userConfiguration: {
        findMany: mockFindMany,
        update: mockUpdate,
      },
    } as unknown as PrismaClient;

    const repo = new ConfigurationRepository(mockPrisma);
    const results = await repo.findAllActiveConfigurations();

    expect(results).toHaveLength(2);
    // B1: registro sem maxAcChargingWatts cai no default 1200 (schema @default(1200)); 0 nunca é válido aqui.
    expect(results[0].maxAcChargingWatts).toBe(1200);
    expect(results[1].maxAcChargingWatts).toBe(1200);
    expect(results.map((r) => r.databaseRecordId)).toEqual([
      "cfg-valid-1",
      "cfg-valid-legacy-3",
    ]);
    // Causa 3: erro ruidoso (não warn silencioso) com recordId/userId.
    expect(errorSpy).toHaveBeenCalled();
    expect(errorSpy.mock.calls.flat().join(" ")).toContain("CONFIG_INVALID");
    expect(errorSpy.mock.calls.flat().join(" ")).toContain("cfg-corrupt-2");
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining("cfg-corrupt-2"));
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate.mock.calls[0][0].where).toEqual({ id: "cfg-valid-legacy-3" });
  });

  it("config lower>=upper gera erro ruidoso visível (CONFIG_INVALID) sem travar o batch", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mockLogCreate = vi.fn().mockResolvedValue({});
    const mockFindMany = vi.fn().mockResolvedValue([
      {
        id: "cfg-inverted-1",
        userId: "usr-inv",
        ecoflowEndpointRegion: "https://api.ecoflow.com",
        ecoflowAccessKey: "ecoflow-ak-inv",
        ecoflowAccessSecret: encryptSecret("ecoflow-secret-inv"),
        ecoflowSerialNumber: "R601ZAB10009",
        tuyaAccessId: "",
        tuyaAccessSecret: "",
        tuyaDeviceId: "",
        tuyaEndpointRegion: "https://openapi.tuyaus.com",
        telegramBotToken: encryptSecret("tg-token-inv"),
        telegramChatId: "999",
        whatsappPhoneNumber: "",
        whatsappApiKey: "",
        isNotificationActive: true,
        isAutomationActive: true,
        turnOnThreshold: 30,
        turnOffThreshold: 80,
      },
      {
        id: "cfg-valid-after-inv",
        userId: "usr-ok",
        ecoflowEndpointRegion: "https://api.ecoflow.com",
        ecoflowAccessKey: "ecoflow-ak-ok",
        ecoflowAccessSecret: encryptSecret("ecoflow-secret-ok"),
        ecoflowSerialNumber: "R601ZAB10010",
        tuyaAccessId: "",
        tuyaAccessSecret: "",
        tuyaDeviceId: "",
        tuyaEndpointRegion: "https://openapi.tuyaus.com",
        telegramBotToken: encryptSecret("tg-token-ok"),
        telegramChatId: "888",
        whatsappPhoneNumber: "",
        whatsappApiKey: "",
        isNotificationActive: true,
        isAutomationActive: true,
        turnOnThreshold: 80,
        turnOffThreshold: 20,
      },
    ]);
    const mockUpdate = vi.fn().mockResolvedValue({});
    const mockPrisma = {
      userConfiguration: { findMany: mockFindMany, update: mockUpdate },
      syncExecutionLog: { create: mockLogCreate, findFirst: vi.fn().mockResolvedValue(null) },
    } as unknown as PrismaClient;

    const repo = new ConfigurationRepository(mockPrisma);
    const results = await repo.findAllActiveConfigurations();

    expect(results.map((r) => r.databaseRecordId)).toEqual(["cfg-valid-after-inv"]);
    expect(errorSpy.mock.calls.flat().join(" ")).toContain("CONFIG_INVALID");
    expect(errorSpy.mock.calls.flat().join(" ")).toContain("cfg-inverted-1");
    expect(mockLogCreate).toHaveBeenCalledTimes(1);
    expect(mockLogCreate.mock.calls[0][0].data.actionTriggered).toBe("CONFIG_INVALID");
    expect(mockLogCreate.mock.calls[0][0].data.userConfigurationId).toBe("cfg-inverted-1");
  });

  it("fails closed immediately when ENCRYPTION_KEY is missing", async () => {
    delete process.env.ENCRYPTION_KEY;
    const mockFindMany = vi.fn();
    const mockPrisma = {
      userConfiguration: {
        findMany: mockFindMany,
      },
    } as unknown as PrismaClient;

    const repo = new ConfigurationRepository(mockPrisma);
    await expect(repo.findAllActiveConfigurations()).rejects.toThrow(
      /ENCRYPTION_KEY obrigatória/
    );
    expect(mockFindMany).not.toHaveBeenCalled();
  });
});

describe("ConfigurationRepository.tryClaimAtsSwitch", () => {
  it("claims ATS switch atomically via updateMany when outside debounce window and rejects concurrent claim", async () => {
    const mockUpdateMany = vi
      .fn()
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    const mockPrisma = {
      userConfiguration: {
        updateMany: mockUpdateMany,
      },
    } as unknown as PrismaClient;

    const repo = new ConfigurationRepository(mockPrisma);

    const firstClaim = await repo.tryClaimAtsSwitch("cfg-atomic-1", 15_000);
    const secondClaim = await repo.tryClaimAtsSwitch("cfg-atomic-1", 15_000);

    expect(firstClaim).toEqual({ claimed: true });
    expect(secondClaim).toEqual({ claimed: false });
    expect(mockUpdateMany).toHaveBeenCalledTimes(2);
    expect(mockUpdateMany.mock.calls[0][0].where.id).toBe("cfg-atomic-1");
    expect(mockUpdateMany.mock.calls[0][0].where.OR).toHaveLength(2);
    expect(mockUpdateMany.mock.calls[0][0].data.atsCurrentCycles).toEqual({ increment: 1 });
  });
});

// Ações que representam transição real da ATS (fonte: ATS_TRANSITION_ACTIONS do repositório).
const ATS_TRANSITION_ACTIONS = [
  "ENABLE_ECOFLOW_AC",
  "BATTERY_HIGH_DISCHARGE",
  "DISABLE_ECOFLOW_AC",
  "BATTERY_LOW_RECHARGE",
  "STORM_MODE_RESERVE",
  "AUTO_STORM_DEFENSE",
  "THERMAL_PROTECTION_DISARM",
] as const;

interface TransitionLogRow {
  userConfigurationId: string;
  batteryPercentage: number;
  actionTriggered: string;
  executedAt: Date;
}

function buildRepositoryWithTransitionLogs(rows: TransitionLogRow[]) {
  const mockFindFirst = vi.fn(
    async (args: {
      where: { userConfigurationId: string; actionTriggered: { in: string[] } };
      orderBy: { executedAt: "desc" };
      select: Record<string, boolean>;
    }) => {
      const allowedActions = args.where.actionTriggered.in;
      const match = rows
        .filter(
          (row) =>
            row.userConfigurationId === args.where.userConfigurationId &&
            allowedActions.includes(row.actionTriggered)
        )
        .sort((first, second) => second.executedAt.getTime() - first.executedAt.getTime())[0];

      if (!match) {
        return null;
      }
      return {
        batteryPercentage: match.batteryPercentage,
        actionTriggered: match.actionTriggered,
        executedAt: match.executedAt,
      };
    }
  );

  const repository = new ConfigurationRepository({
    syncExecutionLog: { findFirst: mockFindFirst },
  } as unknown as PrismaClient);

  return { repository, mockFindFirst };
}

describe("ConfigurationRepository.findLatestAtsTransitionLog", () => {
  it("aplica filtro IN: inclui as 7 ações de transição e ignora MONITORAMENTO/desconhecidos", async () => {
    const { repository, mockFindFirst } = buildRepositoryWithTransitionLogs([
      { userConfigurationId: "cfg-night", batteryPercentage: 90, actionTriggered: "MONITORAMENTO", executedAt: new Date("2026-11-21T18:09:00") },
      { userConfigurationId: "cfg-night", batteryPercentage: 89, actionTriggered: "VALOR_DESCONHECIDO", executedAt: new Date("2026-11-21T18:08:00") },
      { userConfigurationId: "cfg-night", batteryPercentage: 88, actionTriggered: "THERMAL_PROTECTION_DISARM", executedAt: new Date("2026-11-21T18:07:00") },
      { userConfigurationId: "cfg-night", batteryPercentage: 87, actionTriggered: "ENABLE_ECOFLOW_AC", executedAt: new Date("2026-11-21T18:06:00") },
      { userConfigurationId: "cfg-night", batteryPercentage: 86, actionTriggered: "BATTERY_HIGH_DISCHARGE", executedAt: new Date("2026-11-21T12:00:00") },
      { userConfigurationId: "cfg-night", batteryPercentage: 85, actionTriggered: "DISABLE_ECOFLOW_AC", executedAt: new Date("2026-11-21T12:01:00") },
      { userConfigurationId: "cfg-night", batteryPercentage: 84, actionTriggered: "BATTERY_LOW_RECHARGE", executedAt: new Date("2026-11-21T12:02:00") },
      { userConfigurationId: "cfg-night", batteryPercentage: 83, actionTriggered: "STORM_MODE_RESERVE", executedAt: new Date("2026-11-21T12:03:00") },
      { userConfigurationId: "cfg-night", batteryPercentage: 82, actionTriggered: "AUTO_STORM_DEFENSE", executedAt: new Date("2026-11-21T12:04:00") },
      { userConfigurationId: "cfg-other", batteryPercentage: 99, actionTriggered: "ENABLE_ECOFLOW_AC", executedAt: new Date("2026-11-21T23:00:00") },
    ]);

    const log = await repository.findLatestAtsTransitionLog("cfg-night");

    // Ignora o MONITORAMENTO (18:09) e o valor desconhecido (18:08), mais recentes que a transição real
    expect(log).not.toBeNull();
    expect(log?.actionTriggered).toBe("THERMAL_PROTECTION_DISARM");
    expect(log?.batteryPercentage).toBe(88);

    const passedFilter = mockFindFirst.mock.calls[0][0].where.actionTriggered.in;
    expect(new Set(passedFilter)).toEqual(new Set(ATS_TRANSITION_ACTIONS));
    expect(passedFilter).not.toContain("MONITORAMENTO");
    expect(passedFilter).not.toContain("VALOR_DESCONHECIDO");
    // Isola por configuração e ordena pela transição mais recente
    expect(mockFindFirst.mock.calls[0][0].where.userConfigurationId).toBe("cfg-night");
    expect(mockFindFirst.mock.calls[0][0].orderBy).toEqual({ executedAt: "desc" });
  });

  it.each(ATS_TRANSITION_ACTIONS)(
    "inclui %s e o devolve quando é o único log de transição",
    async (actionTriggered) => {
      const executedAt = new Date("2026-11-21T18:07:00");
      const { repository } = buildRepositoryWithTransitionLogs([
        { userConfigurationId: "cfg-night", batteryPercentage: 77, actionTriggered, executedAt },
      ]);

      const log = await repository.findLatestAtsTransitionLog("cfg-night");

      expect(log).toEqual({ batteryPercentage: 77, actionTriggered, executedAt });
    }
  );

  it("retorna null quando só existem logs que não são de transição (fail-safe)", async () => {
    const { repository } = buildRepositoryWithTransitionLogs([
      { userConfigurationId: "cfg-night", batteryPercentage: 60, actionTriggered: "MONITORAMENTO", executedAt: new Date("2026-11-21T18:09:00") },
      { userConfigurationId: "cfg-night", batteryPercentage: 59, actionTriggered: "VALOR_DESCONHECIDO", executedAt: new Date("2026-11-21T18:10:00") },
    ]);

    await expect(repository.findLatestAtsTransitionLog("cfg-night")).resolves.toBeNull();
  });
});

describe("ConfigurationRepository.rollbackAtsSwitchClaim", () => {
  interface RollbackArgs {
    where: { id: string; atsCurrentCycles: { gt: number } };
    data: { atsCurrentCycles: { decrement: number }; atsLastSwitchedAt: Date | null };
  }

  function buildRepositoryWithCycles(initialCycles: number, initialSwitchedAt: Date | null) {
    const state = { atsCurrentCycles: initialCycles, atsLastSwitchedAt: initialSwitchedAt };
    const mockUpdateMany = vi.fn(async (args: RollbackArgs) => {
      if (state.atsCurrentCycles > args.where.atsCurrentCycles.gt) {
        state.atsCurrentCycles -= args.data.atsCurrentCycles.decrement;
        state.atsLastSwitchedAt = args.data.atsLastSwitchedAt;
        return { count: 1 };
      }
      return { count: 0 };
    });

    const repository = new ConfigurationRepository({
      userConfiguration: { updateMany: mockUpdateMany },
    } as unknown as PrismaClient);

    return { repository, mockUpdateMany, state };
  }

  it("decrementa atsCurrentCycles e restaura atsLastSwitchedAt ao valor anterior", async () => {
    const previousSwitch = new Date("2026-11-21T12:00:00");
    const { repository, mockUpdateMany, state } = buildRepositoryWithCycles(
      3,
      new Date("2026-11-21T18:00:00")
    );

    await repository.rollbackAtsSwitchClaim("cfg-night", previousSwitch);

    expect(state.atsCurrentCycles).toBe(2);
    expect(state.atsLastSwitchedAt).toEqual(previousSwitch);
    expect(mockUpdateMany.mock.calls[0][0].where).toEqual({
      id: "cfg-night",
      atsCurrentCycles: { gt: 0 },
    });
    expect(mockUpdateMany.mock.calls[0][0].data).toEqual({
      atsCurrentCycles: { decrement: 1 },
      atsLastSwitchedAt: previousSwitch,
    });
  });

  it("não decrementa abaixo de zero quando atsCurrentCycles já é 0", async () => {
    const previousSwitch = new Date("2026-11-21T11:00:00");
    const { repository, mockUpdateMany, state } = buildRepositoryWithCycles(0, previousSwitch);

    await repository.rollbackAtsSwitchClaim("cfg-night", new Date("2026-11-21T12:00:00"));

    // Guard clause `gt: 0` impede ciclos negativos e sobrescrita do horário
    expect(state.atsCurrentCycles).toBe(0);
    expect(state.atsLastSwitchedAt).toBe(previousSwitch);
    expect(mockUpdateMany.mock.calls[0][0].where.atsCurrentCycles).toEqual({ gt: 0 });
  });

  it("restaura atsLastSwitchedAt como null quando não houve transição anterior", async () => {
    const { repository, state } = buildRepositoryWithCycles(1, new Date("2026-11-21T18:00:00"));

    await repository.rollbackAtsSwitchClaim("cfg-night", null);

    expect(state.atsCurrentCycles).toBe(0);
    expect(state.atsLastSwitchedAt).toBeNull();
  });
});

describe("ConfigurationRepository.updateSolarForecast", () => {
  const VALID_HEX_KEY = "9c3b7e14a8d250f6e1b49c73d8a205f4c6e91b3a7d5f2084b6c19e3d7a5f0821";

  beforeEach(() => {
    process.env.ENCRYPTION_KEY = VALID_HEX_KEY;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("persiste irradianceMj, timestamp e array dailyForecast (solarForecastData) no banco", async () => {
    const mockUpdate = vi.fn().mockResolvedValue({});

    const mockPrisma = {
      userConfiguration: {
        update: mockUpdate,
      },
    } as unknown as PrismaClient;

    const repo = new ConfigurationRepository(mockPrisma);

    const dailyForecast = [
      { date: "2026-12-08", sunrise: "2026-12-08T05:11:00-03:00", sunset: "2026-12-08T18:39:00-03:00", isDaylight: true },
      { date: "2026-12-09", sunrise: "2026-12-09T05:11:00-03:00", sunset: "2026-12-09T18:40:00-03:00", isDaylight: true },
      { date: "2026-12-10", sunrise: "2026-12-10T05:12:00-03:00", sunset: "2026-12-10T18:40:00-03:00", isDaylight: false },
    ];

    await repo.updateSolarForecast("cfg-solar-1", 19.5, dailyForecast);

    expect(mockUpdate).toHaveBeenCalledTimes(1);
    const callArgs = mockUpdate.mock.calls[0][0];
    expect(callArgs.where).toEqual({ id: "cfg-solar-1" });
    expect(callArgs.data.lastSolarIrradianceMj).toBe(19.5);
    expect(callArgs.data.lastSolarForecastCheckAt).toBeInstanceOf(Date);
    expect(callArgs.data.solarForecastData).toEqual(dailyForecast);
  });

  it("persiste apenas irradianceMj e timestamp quando dailyForecast nao informado", async () => {
    const mockUpdate = vi.fn().mockResolvedValue({});

    const mockPrisma = {
      userConfiguration: {
        update: mockUpdate,
      },
    } as unknown as PrismaClient;

    const repo = new ConfigurationRepository(mockPrisma);

    await repo.updateSolarForecast("cfg-solar-2", 15.2);

    expect(mockUpdate).toHaveBeenCalledTimes(1);
    const callArgs = mockUpdate.mock.calls[0][0];
    expect(callArgs.where).toEqual({ id: "cfg-solar-2" });
    expect(callArgs.data.lastSolarIrradianceMj).toBe(15.2);
    expect(callArgs.data.lastSolarForecastCheckAt).toBeInstanceOf(Date);
    expect(callArgs.data.solarForecastData).toBeUndefined();
  });

  it("nao persiste solarForecastData quando array vazio", async () => {
    const mockUpdate = vi.fn().mockResolvedValue({});

    const mockPrisma = {
      userConfiguration: {
        update: mockUpdate,
      },
    } as unknown as PrismaClient;

    const repo = new ConfigurationRepository(mockPrisma);

    await repo.updateSolarForecast("cfg-solar-3", 10.0, []);

    expect(mockUpdate).toHaveBeenCalledTimes(1);
    const callArgs = mockUpdate.mock.calls[0][0];
    expect(callArgs.data.solarForecastData).toBeUndefined();
  });
});
