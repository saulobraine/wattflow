import { describe, expect, it, vi } from "vitest";
import { EcoFlowTestUseCase } from "../EcoFlowTestUseCase";
import { DeviceSerialNumber } from "../../domain/values/DeviceSerialNumber";
import type { EcoFlowHttpClient } from "../../infrastructure/http/EcoFlowHttpClient";

/**
 * Fase 5A (R-M2-4): o EcoFlowTestUseCase estava em 0% porque o endpoint
 * /api/test-control era testado apenas com o use case mockado
 * (rateLimiterAndTestControl.test.ts). Estes testes exercitam a implementacao
 * real com um cliente EcoFlow fake injetado (sem rede e sem banco).
 */

function buildDevice(): DeviceSerialNumber {
  return new DeviceSerialNumber("mock-sn");
}

function buildFakeClient(overrides: {
  setAcOutputState?: ReturnType<typeof vi.fn>;
  fetchDeviceTelemetry?: ReturnType<typeof vi.fn>;
} = {}): { client: EcoFlowHttpClient; setAcOutputState: ReturnType<typeof vi.fn>; fetchDeviceTelemetry: ReturnType<typeof vi.fn> } {
  const setAcOutputState = overrides.setAcOutputState ?? vi.fn().mockResolvedValue("AC output set");
  const fetchDeviceTelemetry = overrides.fetchDeviceTelemetry ?? vi.fn();
  const client = { setAcOutputState, fetchDeviceTelemetry } as unknown as EcoFlowHttpClient;
  return { client, setAcOutputState, fetchDeviceTelemetry };
}

function buildTelemetryFake(batteryPercentage: number, solarWatts: number, isAcOutputEnabled: boolean) {
  return {
    batteryLevel: {
      transferBatteryPercentage: (callback: (value: number) => void) => callback(batteryPercentage),
    },
    solarWatts: {
      transferNumericWatts: (callback: (value: number) => void) => callback(solarWatts),
    },
    isAcOutputEnabled,
  };
}

describe("EcoFlowTestUseCase - executeTestAc", () => {
  it("liga a saida AC com sucesso e resume a transferencia para Solar/Bateria", async () => {
    const device = buildDevice();
    const { client, setAcOutputState } = buildFakeClient({
      setAcOutputState: vi.fn().mockResolvedValue("AC output set to true"),
    });
    const useCase = new EcoFlowTestUseCase();

    const result = await useCase.executeTestAc(client, device, true);

    expect(setAcOutputState).toHaveBeenCalledWith(device, true);
    expect(result.isSuccess).toBe(true);
    expect(result.summaryMessage).toContain("Comando executado com sucesso: Saída AC EcoFlow LIGADA.");
    expect(result.summaryMessage).toContain("transferir as cargas para Solar/Bateria");
    expect(result.ecoflowMessage).toBe("AC output set to true");
  });

  it("desliga a saida AC com sucesso e resume a transferencia para a Concessionaria", async () => {
    const device = buildDevice();
    const { client, setAcOutputState } = buildFakeClient({
      setAcOutputState: vi.fn().mockResolvedValue("AC output set to false"),
    });
    const useCase = new EcoFlowTestUseCase();

    const result = await useCase.executeTestAc(client, device, false);

    expect(setAcOutputState).toHaveBeenCalledWith(device, false);
    expect(result.isSuccess).toBe(true);
    expect(result.summaryMessage).toContain("Saída AC EcoFlow DESLIGADA.");
    expect(result.summaryMessage).toContain("transferir as cargas para a Rede da Concessionária");
  });

  it("trata feedback com Falha como fracasso ao ligar (sem lancar)", async () => {
    const { client } = buildFakeClient({
      setAcOutputState: vi.fn().mockResolvedValue("[EcoFlow] Falha ao acionar saída AC: HTTP 503"),
    });
    const useCase = new EcoFlowTestUseCase();

    const result = await useCase.executeTestAc(client, buildDevice(), true);

    expect(result.isSuccess).toBe(false);
    expect(result.summaryMessage).toBe("Falha ao ligar a saída AC da EcoFlow.");
    expect(result.ecoflowMessage).toContain("Falha ao acionar saída AC");
  });

  it("trata feedback com Erro como fracasso ao desligar (sem lancar)", async () => {
    const { client } = buildFakeClient({
      setAcOutputState: vi.fn().mockResolvedValue("Erro de rede ao acionar o dispositivo"),
    });
    const useCase = new EcoFlowTestUseCase();

    const result = await useCase.executeTestAc(client, buildDevice(), false);

    expect(result.isSuccess).toBe(false);
    expect(result.summaryMessage).toBe("Falha ao desligar a saída AC da EcoFlow.");
    expect(result.ecoflowMessage).toBe("Erro de rede ao acionar o dispositivo");
  });

  it("captura excecao Error do cliente e resume a falha de comunicacao", async () => {
    const { client } = buildFakeClient({
      setAcOutputState: vi.fn().mockRejectedValue(new Error("EcoFlow indisponível")),
    });
    const useCase = new EcoFlowTestUseCase();

    const result = await useCase.executeTestAc(client, buildDevice(), true);

    expect(result.isSuccess).toBe(false);
    expect(result.summaryMessage).toBe("Exceção ao comunicar com a EcoFlow: EcoFlow indisponível");
    expect(result.ecoflowMessage).toBe("EcoFlow indisponível");
  });

  it("captura rejeicao nao-Error e usa a mensagem padrao de acionamento", async () => {
    const { client } = buildFakeClient({
      setAcOutputState: vi.fn().mockRejectedValue("boom-string"),
    });
    const useCase = new EcoFlowTestUseCase();

    const result = await useCase.executeTestAc(client, buildDevice(), false);

    expect(result.isSuccess).toBe(false);
    expect(result.summaryMessage).toBe("Exceção ao comunicar com a EcoFlow: Erro desconhecido ao acionar saída AC.");
    expect(result.ecoflowMessage).toBe("Erro desconhecido ao acionar saída AC.");
  });
});

describe("EcoFlowTestUseCase - executeTestTelemetry", () => {
  it("mapeia bateria, solar e AC ligado da telemetria com sucesso", async () => {
    const device = buildDevice();
    const { client, fetchDeviceTelemetry } = buildFakeClient({
      fetchDeviceTelemetry: vi.fn().mockResolvedValue(buildTelemetryFake(73, 450, true)),
    });
    const useCase = new EcoFlowTestUseCase();

    const result = await useCase.executeTestTelemetry(client, device);

    expect(fetchDeviceTelemetry).toHaveBeenCalledWith(device);
    expect(result.isSuccess).toBe(true);
    expect(result.batteryPercentage).toBe(73);
    expect(result.solarWatts).toBe(450);
    expect(result.isAcOutputEnabled).toBe(true);
    expect(result.summaryMessage).toContain("Bateria 73%, Geração Solar 450W, Saída AC Ligada");
    expect(result.ecoflowMessage).toBe("Comunicação estabelecida com a Open API da EcoFlow.");
  });

  it("mapeia telemetria com AC desligado", async () => {
    const { client } = buildFakeClient({
      fetchDeviceTelemetry: vi.fn().mockResolvedValue(buildTelemetryFake(12, 0, false)),
    });
    const useCase = new EcoFlowTestUseCase();

    const result = await useCase.executeTestTelemetry(client, buildDevice());

    expect(result.isSuccess).toBe(true);
    expect(result.batteryPercentage).toBe(12);
    expect(result.solarWatts).toBe(0);
    expect(result.isAcOutputEnabled).toBe(false);
    expect(result.summaryMessage).toContain("Bateria 12%, Geração Solar 0W, Saída AC Desligada");
  });

  it("captura excecao Error da telemetria e resume a falha de obtencao", async () => {
    const { client } = buildFakeClient({
      fetchDeviceTelemetry: vi.fn().mockRejectedValue(new Error("timeout simulado")),
    });
    const useCase = new EcoFlowTestUseCase();

    const result = await useCase.executeTestTelemetry(client, buildDevice());

    expect(result.isSuccess).toBe(false);
    expect(result.summaryMessage).toBe("Falha ao obter telemetria da EcoFlow: timeout simulado");
    expect(result.ecoflowMessage).toBe("timeout simulado");
  });

  it("captura rejeicao nao-Error da telemetria e usa a mensagem padrao", async () => {
    const { client } = buildFakeClient({
      fetchDeviceTelemetry: vi.fn().mockRejectedValue("boom-string"),
    });
    const useCase = new EcoFlowTestUseCase();

    const result = await useCase.executeTestTelemetry(client, buildDevice());

    expect(result.isSuccess).toBe(false);
    expect(result.summaryMessage).toBe("Falha ao obter telemetria da EcoFlow: Erro desconhecido na leitura de telemetria.");
    expect(result.ecoflowMessage).toBe("Erro desconhecido na leitura de telemetria.");
  });
});
