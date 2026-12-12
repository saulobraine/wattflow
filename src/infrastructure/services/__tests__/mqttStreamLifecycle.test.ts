/**
 * SEN-14/SEN-15 (F7C) — ciclo de vida do EcoFlowMqttStreamService com fake MQTT
 * (padrao de mqttFirstTelemetry.test.ts):
 * - SEN-15: erro de subscribe nao pode deixar stream "conectado" fantasma;
 *   o cliente deve ser encerrado (end(true)) para forcar reconexao.
 * - SEN-14: stopStream durante um start em voo (o que o save de settings faz
 *   em settings.ts) deve impedir que o start tardio conecte um cliente orfao.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockMqttConnect, mockFetchMqttCertification } = vi.hoisted(() => ({
  mockMqttConnect: vi.fn(),
  mockFetchMqttCertification: vi.fn(),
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
    };
  }),
}));

import { AccessKey } from "../../../domain/values/AccessKey";
import { AccessSecret } from "../../../domain/values/AccessSecret";
import { DeviceSerialNumber } from "../../../domain/values/DeviceSerialNumber";
import { EcoFlowCredentials } from "../../../domain/models/EcoFlowCredentials";
import { EcoFlowMqttStreamService } from "../EcoFlowMqttStreamService";

const CERT = {
  protocol: "mqtts",
  url: "mqtt.ecoflow.com",
  port: 8883,
  certificateAccount: "acct-test",
  certificatePassword: "pass-test",
};

function createFakeMqttClient() {
  const handlers = new Map<string, (...args: unknown[]) => void>();
  return {
    connected: true,
    reconnecting: false,
    on: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      handlers.set(event, cb);
    }),
    removeAllListeners: vi.fn(),
    subscribe: vi.fn((_topic: string, cb: (err: Error | null) => void) => cb(null)),
    end: vi.fn(),
    emitEvent(event: string, ...args: unknown[]) {
      handlers.get(event)?.(...args);
    },
  };
}

function streamConfig(userId: string) {
  return {
    userId,
    credentials: new EcoFlowCredentials(new AccessKey("ak-1234"), new AccessSecret("as-1234")),
    serialNumber: new DeviceSerialNumber("SN123456"),
    baseApiUrl: "https://api.ecoflow.com",
  };
}

describe("SEN-14/SEN-15 (F7C) — ciclo de vida do stream MQTT", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    EcoFlowMqttStreamService.getInstance().stopStream();
  });

  afterEach(() => {
    EcoFlowMqttStreamService.getInstance().stopStream();
  });

  it("controle: start normal conecta, assina e nao encerra o cliente", async () => {
    const fakeClient = createFakeMqttClient();
    mockMqttConnect.mockReturnValue(fakeClient);
    mockFetchMqttCertification.mockResolvedValue(CERT);

    const service = EcoFlowMqttStreamService.getInstance();
    await service.startStream(streamConfig("user-sen-controle"));
    fakeClient.emitEvent("connect");

    expect(mockMqttConnect).toHaveBeenCalledTimes(1);
    expect(fakeClient.subscribe).toHaveBeenCalledTimes(1);
    expect(fakeClient.end).not.toHaveBeenCalled();
  });

  it("SEN-15: erro de subscribe encerra o cliente com end(true) (sem stream fantasma)", async () => {
    const fakeClient = createFakeMqttClient();
    fakeClient.subscribe.mockImplementation(
      (_topic: string, cb: (err: Error | null) => void) => cb(new Error("broker recusou o subscribe"))
    );
    mockMqttConnect.mockReturnValue(fakeClient);
    mockFetchMqttCertification.mockResolvedValue(CERT);

    const service = EcoFlowMqttStreamService.getInstance();
    await service.startStream(streamConfig("user-sen15"));
    fakeClient.emitEvent("connect");

    expect(fakeClient.subscribe).toHaveBeenCalledTimes(1);
    expect(fakeClient.end).toHaveBeenCalledWith(true);
  });

  it("SEN-14: stopStream durante start em voo impede o cliente orfao de conectar", async () => {
    const fakeClient = createFakeMqttClient();
    mockMqttConnect.mockReturnValue(fakeClient);

    let resolveCert: (value: typeof CERT) => void = () => undefined;
    mockFetchMqttCertification.mockReturnValue(
      new Promise<typeof CERT>((resolve) => {
        resolveCert = resolve;
      })
    );

    const service = EcoFlowMqttStreamService.getInstance();
    const startPromise = service.startStream(streamConfig("user-sen14"));

    // O start esta aguardando o certificado; o save de settings chama stopStream.
    service.stopStream("user-sen14");
    resolveCert(CERT);
    await startPromise;

    expect(mockMqttConnect).not.toHaveBeenCalled();
    expect(service.getConnectedStreamsCount()).toBe(0);
  });
});
