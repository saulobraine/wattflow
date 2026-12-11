import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrchestratorSyncUseCase } from "../OrchestratorSyncUseCase";
import { DesiredDeviceAction } from "../../domain/values/DesiredDeviceAction";
import { DeviceSerialNumber } from "../../domain/values/DeviceSerialNumber";

const dummyNotificationConfig = {
  telegramBotToken: "",
  telegramChatId: "",
  whatsappPhoneNumber: "",
  whatsappApiKey: "",
  isNotificationActive: false,
} as any;

const device = new DeviceSerialNumber("SN-AUDIT-TEST");

function makeRepo() {
  return {
    incrementAtsCycle: vi.fn().mockResolvedValue(1),
    findLatestExecutionLog: vi.fn().mockResolvedValue(null),
    recordExecutionLog: vi.fn().mockResolvedValue(undefined),
  } as any;
}

describe("Orchestrator switch audit (causa 1 estale + causa 2 API failure)", () => {
  beforeEach(() => {
    OrchestratorSyncUseCase.resetActiveUserSyncsForTests();
    (OrchestratorSyncUseCase as any).resetLoggedStatesForTests?.();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stale AC state igual ao desejado reconfirma via API e comanda quando divergente (sem HOLD sem comando)", async () => {
    const repo = makeRepo();
    const client: any = {
      setAcOutputState: vi.fn().mockResolvedValue("[EcoFlow] Saída AC ligada com sucesso"),
      fetchDeviceTelemetry: vi.fn().mockResolvedValue({ isAcOutputEnabled: false }),
    };
    const orchestrator = new OrchestratorSyncUseCase(repo);

    const result = await (orchestrator as any).dispatchEcoFlowAcAction(
      DesiredDeviceAction.enableEcoFlowAc(),
      device,
      client,
      true, // snapshot stale diz ligado
      95,
      0,
      dummyNotificationConfig,
      "cfg-stale-1",
      true // acStateStale
    );

    expect(client.fetchDeviceTelemetry).toHaveBeenCalledTimes(1);
    expect(client.setAcOutputState).toHaveBeenCalledWith(device, true);
    expect(client.setAcOutputState).toHaveBeenCalledTimes(1);
    expect(result.actionName).toBe("ENABLE_ECOFLOW_AC");
    expect(result.outcome).toBe("SWITCHED");
    expect(result.didSwitchAts).toBe(true);
    expect(repo.incrementAtsCycle).toHaveBeenCalledTimes(1);
  });

  it("stale AC + reconfirmação confirma ALREADY: HOLD com outcome ALREADY, sem comando duplicado", async () => {
    const repo = makeRepo();
    const client: any = {
      setAcOutputState: vi.fn(),
      fetchDeviceTelemetry: vi.fn().mockResolvedValue({ isAcOutputEnabled: true }),
    };
    const orchestrator = new OrchestratorSyncUseCase(repo);

    const result = await (orchestrator as any).dispatchEcoFlowAcAction(
      DesiredDeviceAction.enableEcoFlowAc(),
      device,
      client,
      true,
      95,
      0,
      dummyNotificationConfig,
      "cfg-stale-2",
      true
    );

    expect(client.setAcOutputState).not.toHaveBeenCalled();
    expect(result.actionName).toBe("HOLD_CURRENT_STATE");
    expect(result.outcome).toBe("ALREADY");
    expect(result.feedback).toContain("reconfirmed");
    expect(result.pendingRetry).toBeUndefined();
  });

  it("stale AC + reconfirmação indisponível: não curto-circuita em cego, comanda idempotente", async () => {
    const repo = makeRepo();
    const client: any = {
      setAcOutputState: vi.fn().mockResolvedValue("[EcoFlow] Saída AC ligada com sucesso"),
      fetchDeviceTelemetry: vi.fn().mockRejectedValue(new Error("quota indisponível")),
    };
    const orchestrator = new OrchestratorSyncUseCase(repo);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await (orchestrator as any).dispatchEcoFlowAcAction(
      DesiredDeviceAction.enableEcoFlowAc(),
      device,
      client,
      true,
      95,
      0,
      dummyNotificationConfig,
      "cfg-stale-3",
      true
    );

    expect(client.setAcOutputState).toHaveBeenCalledWith(device, true);
    expect(result.outcome).toBe("SWITCHED");
    warnSpy.mockRestore();
  });

  it("recusa EcoFlow (4 variantes) gera API_FAILURE visível + pendingRetry para próximo ciclo", async () => {
    const repo = makeRepo();
    // rollback usa findLatestExecutionLog opcional: já mockado null; também tryClaim ausente.
    const client: any = {
      setAcOutputState: vi
        .fn()
        .mockResolvedValue("[EcoFlow] Falha ao acionar saída AC: módulo incompatível"),
      fetchDeviceTelemetry: vi.fn(),
    };
    const orchestrator = new OrchestratorSyncUseCase(repo);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await (orchestrator as any).dispatchEcoFlowAcAction(
      DesiredDeviceAction.enableEcoFlowAc(),
      device,
      client,
      false,
      95,
      0,
      dummyNotificationConfig,
      "cfg-api-fail"
    );

    expect(result.actionName).toBe("HOLD_CURRENT_STATE");
    expect(result.outcome).toBe("API_FAILURE");
    expect(result.pendingRetry).toBe(true);
    expect(result.feedback).toContain("Falha ao acionar saída AC");
    expect(result.detailMessage).toContain("Falha ao ligar");
    warnSpy.mockRestore();
  });

  it("B2: rajada stale dentro da janela faz <=1 GET de reconfirmação por record", async () => {
    const repo = makeRepo();
    const client: any = {
      setAcOutputState: vi.fn().mockResolvedValue("[EcoFlow] Saída AC ligada com sucesso"),
      fetchDeviceTelemetry: vi.fn().mockResolvedValue({ isAcOutputEnabled: false }),
    };
    const orchestrator = new OrchestratorSyncUseCase(repo);

    const outcomes: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await (orchestrator as any).dispatchEcoFlowAcAction(
        DesiredDeviceAction.enableEcoFlowAc(),
        device,
        client,
        true,
        95,
        0,
        dummyNotificationConfig,
        "cfg-b2-burst",
        true
      );
      outcomes.push(r.outcome);
    }
    expect(outcomes[0]).toBe("SWITCHED");
    expect(outcomes.slice(1).every((o: string) => o === "DUPLICATE")).toBe(true);
    // 1º evento: reconfirma (divergiu -> comanda). Eventos seguintes caem no debounce 15s
    // (DUPLICATE) ou reusam o cache: GET real continua 1.
    expect(client.fetchDeviceTelemetry).toHaveBeenCalledTimes(1);
  });

  it("B3: shouldAuditPendingRetry suprime repetição idêntica e libera mudança de outcome", async () => {
    const orchestrator = new OrchestratorSyncUseCase(makeRepo());
    const should = (o: string) =>
      (orchestrator as any).shouldAuditPendingRetry("cfg-b3", o);

    expect(should("API_FAILURE")).toBe(true);
    expect(should("API_FAILURE")).toBe(false);
    expect(should("API_FAILURE")).toBe(false);
    expect(should("EXCEPTION")).toBe(true);
    expect(should("EXCEPTION")).toBe(false);
  });

  it("A2a: virada da janela de 60s permite novo GET de reconfirmação", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-11T12:00:00Z"));
    const repo = makeRepo();
    const client: any = {
      setAcOutputState: vi.fn().mockResolvedValue("[EcoFlow] Saída AC ligada com sucesso"),
      fetchDeviceTelemetry: vi.fn().mockResolvedValue({ isAcOutputEnabled: false }),
    };
    const orchestrator = new OrchestratorSyncUseCase(repo);
    const dispatch = () =>
      (orchestrator as any).dispatchEcoFlowAcAction(
        DesiredDeviceAction.enableEcoFlowAc(),
        device,
        client,
        true,
        95,
        0,
        dummyNotificationConfig,
        "cfg-a2-window",
        true
      );

    await dispatch();
    expect(client.fetchDeviceTelemetry).toHaveBeenCalledTimes(1);

    // Dentro da janela (30s): sem novo GET (DUPLICATE pelo debounce cobre o comando).
    vi.setSystemTime(new Date("2026-12-11T12:00:30Z"));
    await dispatch();
    expect(client.fetchDeviceTelemetry).toHaveBeenCalledTimes(1);

    // Após 61s da primeira reconfirmação e fora do debounce: novo GET permitido.
    vi.setSystemTime(new Date("2026-12-11T12:01:01Z"));
    const r = await dispatch();
    expect(client.fetchDeviceTelemetry).toHaveBeenCalledTimes(2);
    expect(r.outcome).toBe("SWITCHED");
  });

  it("A2b: null cacheado é reutilizado na janela e nova reconfirmação ocorre após expirar", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-11T12:00:00Z"));
    const repo = makeRepo();
    const client: any = {
      setAcOutputState: vi.fn().mockResolvedValue("[EcoFlow] Saída AC ligada com sucesso"),
      fetchDeviceTelemetry: vi
        .fn()
        .mockResolvedValueOnce({ isAcOutputEnabled: null })
        .mockResolvedValue({ isAcOutputEnabled: false }),
    };
    const orchestrator = new OrchestratorSyncUseCase(repo);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const dispatch = () =>
      (orchestrator as any).dispatchEcoFlowAcAction(
        DesiredDeviceAction.enableEcoFlowAc(),
        device,
        client,
        true,
        95,
        0,
        dummyNotificationConfig,
        "cfg-a2-null",
        true
      );

    const first = await dispatch();
    expect(client.fetchDeviceTelemetry).toHaveBeenCalledTimes(1);
    expect(first.outcome).toBe("SWITCHED"); // null => desconhecido => comanda, sem HOLD eterno

    vi.setSystemTime(new Date("2026-12-11T12:00:30Z"));
    await dispatch();
    expect(client.fetchDeviceTelemetry).toHaveBeenCalledTimes(1); // null cacheado, sem rajada

    vi.setSystemTime(new Date("2026-12-11T12:01:01Z"));
    const afterWindow = await dispatch();
    expect(client.fetchDeviceTelemetry).toHaveBeenCalledTimes(2);
    expect(afterWindow.outcome).toBe("SWITCHED");
    warnSpy.mockRestore();
  });

  it("A2c: primeiro evento pós-restart (caches resetados) volta a persistir HOLD_CONTINUE", async () => {
    const orchestrator = new OrchestratorSyncUseCase(makeRepo());
    const should = (o: string) =>
      (orchestrator as any).shouldAuditPendingRetry("cfg-a2-restart", o);

    expect(should("API_FAILURE")).toBe(true);
    expect(should("API_FAILURE")).toBe(false);

    // Simula restart do processo: reset limpa cache de throttle.
    OrchestratorSyncUseCase.resetActiveUserSyncsForTests();
    (OrchestratorSyncUseCase as any).resetLoggedStatesForTests?.();

    expect(should("API_FAILURE")).toBe(true);
  });

  it("regressão caminho feliz: comanda exatamente 1x e outcome SWITCHED", async () => {
    const repo = makeRepo();
    const client: any = {
      setAcOutputState: vi.fn().mockResolvedValue("[EcoFlow] Saída AC desligada com sucesso"),
    };
    const orchestrator = new OrchestratorSyncUseCase(repo);

    const result = await (orchestrator as any).dispatchEcoFlowAcAction(
      DesiredDeviceAction.disableEcoFlowAc(),
      device,
      client,
      true,
      20,
      0,
      dummyNotificationConfig,
      "cfg-happy"
    );

    expect(client.setAcOutputState).toHaveBeenCalledTimes(1);
    expect(client.setAcOutputState).toHaveBeenCalledWith(device, false);
    expect(result.outcome).toBe("SWITCHED");
    expect(result.didSwitchAts).toBe(true);
  });
});
