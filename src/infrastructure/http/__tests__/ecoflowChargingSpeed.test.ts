import { describe, expect, it, vi } from "vitest";
import { EcoFlowHttpClient } from "../EcoFlowHttpClient";
import { EcoFlowCredentials } from "../../../domain/models/EcoFlowCredentials";
import { AccessKey } from "../../../domain/values/AccessKey";
import { AccessSecret } from "../../../domain/values/AccessSecret";
import { DeviceSerialNumber } from "../../../domain/values/DeviceSerialNumber";

function makeClient() {
  const credentials = new EcoFlowCredentials(
    new AccessKey("ak-teste-sintetico"),
    new AccessSecret("segredo-sintetico-de-teste")
  );
  const client = new EcoFlowHttpClient(credentials, "https://api.ecoflow.com");
  const sendPutCommand = vi.fn().mockResolvedValue({ isSuccess: true, errorMessage: null });
  (client as unknown as Record<string, unknown>).sendPutCommand = sendPutCommand;
  return { client, sendPutCommand };
}

describe("SEN-04 — normalizacao explicita da velocidade de recarga (borda EcoFlow)", () => {
  it("0W e enviado como 0W (recarga suspensa explicita), sem clamp silencioso para 100W", async () => {
    const { client, sendPutCommand } = makeClient();
    const device = new DeviceSerialNumber("EF-DELTA2-TESTE");

    const result = await client.setAcChargingSpeed(device, 0);

    expect(result.isSuccess).toBe(true);
    expect(result.appliedWatts).toBe(0);
    const payload = sendPutCommand.mock.calls[0][1] as {
      params: { chgWatts: number; fastChgWatts: number; slowChgWatts: number };
    };
    expect(payload.params.chgWatts).toBe(0);
    expect(payload.params.fastChgWatts).toBe(0);
    expect(payload.params.slowChgWatts).toBe(0);
  });

  it("teto explicito do dominio (3600W) e aplicado acima do maximo", async () => {
    const { client, sendPutCommand } = makeClient();
    const device = new DeviceSerialNumber("EF-DELTA2-TESTE");

    const result = await client.setAcChargingSpeed(device, 5000);

    expect(result.isSuccess).toBe(true);
    expect(result.appliedWatts).toBe(3600);
    const payload = sendPutCommand.mock.calls[0][1] as { params: { chgWatts: number } };
    expect(payload.params.chgWatts).toBe(3600);
  });

  it("valor invalido (NaN) e rejeitado sem enviar comando ao dispositivo", async () => {
    const { client, sendPutCommand } = makeClient();
    const device = new DeviceSerialNumber("EF-DELTA2-TESTE");

    const result = await client.setAcChargingSpeed(device, Number.NaN);

    expect(result.isSuccess).toBe(false);
    expect(sendPutCommand).not.toHaveBeenCalled();
  });

  it("valor negativo e rejeitado sem enviar comando ao dispositivo", async () => {
    const { client, sendPutCommand } = makeClient();
    const device = new DeviceSerialNumber("EF-DELTA2-TESTE");

    const result = await client.setAcChargingSpeed(device, -50);

    expect(result.isSuccess).toBe(false);
    expect(sendPutCommand).not.toHaveBeenCalled();
  });
});
