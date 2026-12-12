/**
 * F9A/M7 Fase 0 — dispatcher FCM HTTP v1 por usuário com sender fake:
 * payload genérico (título "WattFlow") + data com detalhe/deep link,
 * resolução somente dos dispositivos do usuário, UNREGISTERED revoga,
 * não-configurado honesto e dedupe 30s sem segunda chamada.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const VALID_ENCRYPTION_KEY =
  "4f8a2c1e9d7b6a3f0e5c8d1a2b4c6e8f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d";
const FAKE_SERVICE_ACCOUNT = JSON.stringify({
  client_email: "fcm@test.iam.gserviceaccount.com",
  private_key: "-----BEGIN PRIVATE KEY-----\nfake\n-----END PRIVATE KEY-----\n",
  project_id: "wattflow-test",
});

const fakeDb = vi.hoisted(() => {
  type Row = Record<string, any>;
  const devices: Row[] = [];
  let seq = 0;
  const mobileDevice = {
    findMany: vi.fn(async ({ where }: { where: Row }) =>
      devices.filter(
        (d) =>
          d.userId === where.userId &&
          (where.revokedAt === null ? d.revokedAt === null : d.revokedAt === where.revokedAt)
      )
    ),
    update: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
      const row = devices.find((d) => d.id === where.id);
      if (!row) throw new Error("device nao encontrado");
      Object.assign(row, data);
      return row;
    }),
  };
  return {
    prisma: { mobileDevice },
    store: {
      devices,
      reset() {
        devices.length = 0;
        seq = 0;
      },
      seed(userId: string, tokenEncrypted: string, revoked = false): Row {
        seq++;
        const row = {
          id: `md-${seq}`,
          userId,
          deviceId: `dev-${seq}`,
          tokenHash: `hash-${seq}`,
          tokenEncrypted,
          platform: "android",
          appVersion: "1.0.0",
          lastSeenAt: new Date(),
          revokedAt: revoked ? new Date() : null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        devices.push(row);
        return row;
      },
    },
  };
});

vi.mock("../../database/prismaClient", () => ({ prisma: fakeDb.prisma }));

import { NotificationDispatcher } from "../NotificationDispatcher";
import {
  FcmPushService,
  type FcmMessageToSend,
  type FcmSender,
} from "../FcmPushService";
import { encryptSecret } from "../../security/encryptionHelper";

const USER_A = "usr-fcm-a";
const USER_B = "usr-fcm-b";

function seedUserDevices(): void {
  fakeDb.store.seed(USER_A, encryptSecret("fcm-raw-token-a1"));
  fakeDb.store.seed(USER_A, encryptSecret("fcm-raw-token-a2"));
  fakeDb.store.seed(USER_A, encryptSecret("fcm-raw-token-revoked"), true);
  fakeDb.store.seed(USER_B, encryptSecret("fcm-raw-token-b1"));
}

const STORM_INPUT = {
  eventType: "storm",
  detailMessage: "Modo tempestade ativado: bateria preservada em 85%.",
};

describe("F9A — FCM HTTP v1 por usuário (sender fake)", () => {
  const originalServiceAccount = process.env.FCM_SERVICE_ACCOUNT_JSON;

  beforeEach(() => {
    vi.clearAllMocks();
    fakeDb.store.reset();
    NotificationDispatcher.resetDeduplicationCacheForTests();
    FcmPushService.getInstance().setSenderForTests(null);
    process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
    delete process.env.FCM_SERVICE_ACCOUNT_JSON;
  });

  afterEach(() => {
    FcmPushService.getInstance().setSenderForTests(null);
    if (originalServiceAccount === undefined) {
      delete process.env.FCM_SERVICE_ACCOUNT_JSON;
    } else {
      process.env.FCM_SERVICE_ACCOUNT_JSON = originalServiceAccount;
    }
  });

  it("sem credencial no servidor -> nao-configurado honesto, sem resolver dispositivos", async () => {
    seedUserDevices();
    const dispatcher = new NotificationDispatcher();

    const result = await dispatcher.sendFcmToUser(USER_A, STORM_INPUT);

    expect(result).toMatchObject({ configured: false, sentCount: 0, revokedCount: 0 });
    expect(fakeDb.prisma.mobileDevice.findMany).not.toHaveBeenCalled();
  });

  it("configurado (fake): envia so para os tokens ativos do usuario, titulo generico + data com detalhe/deep link", async () => {
    seedUserDevices();
    process.env.FCM_SERVICE_ACCOUNT_JSON = FAKE_SERVICE_ACCOUNT;
    const send = vi.fn(async (_message: FcmMessageToSend) => ({ ok: true }));
    const fakeSender: FcmSender = { send };
    FcmPushService.getInstance().setSenderForTests(fakeSender);

    const dispatcher = new NotificationDispatcher();
    const result = await dispatcher.sendFcmToUser(USER_A, STORM_INPUT);

    expect(result).toMatchObject({ configured: true, sentCount: 2, revokedCount: 0, failedCount: 0 });
    expect(send).toHaveBeenCalledTimes(2);
    const tokens = send.mock.calls.map(([message]) => message?.token).sort();
    expect(tokens).toEqual(["fcm-raw-token-a1", "fcm-raw-token-a2"]);
    const firstMessage = send.mock.calls[0]?.[0];
    expect(firstMessage).toBeDefined();
    expect(firstMessage?.notification).toEqual({ title: "WattFlow" });
    expect(firstMessage?.data).toMatchObject({
      eventType: "storm",
      detail: STORM_INPUT.detailMessage,
      deepLink: "wattflow://storm",
    });
    expect(firstMessage?.androidPriority).toBe("HIGH");
    // Sem segredo no payload alem do destino (token do proprio aparelho).
    expect(JSON.stringify(firstMessage?.data)).not.toContain("fcm-raw-token-b1");
  });

  it("UNREGISTERED revoga o registro; os demais tokens seguem", async () => {
    seedUserDevices();
    const send = vi.fn(async (message: { token: string }) =>
      message.token === "fcm-raw-token-a1"
        ? { ok: false, errorCode: "UNREGISTERED" }
        : { ok: true }
    );
    FcmPushService.getInstance().setSenderForTests({ send });

    const dispatcher = new NotificationDispatcher();
    const result = await dispatcher.sendFcmToUser(USER_A, STORM_INPUT);

    expect(result).toMatchObject({ configured: true, sentCount: 1, revokedCount: 1, failedCount: 0 });
    const revoked = fakeDb.store.devices.find((d) => d.tokenEncrypted.length > 0 && d.userId === USER_A && d.revokedAt !== null);
    expect(revoked).toBeDefined();
    expect(fakeDb.store.devices.filter((d) => d.revokedAt !== null)).toHaveLength(2);
  });

  it("dedupe 30s: segundo envio do mesmo evento e suprimido sem segunda chamada ao sender", async () => {
    seedUserDevices();
    const send = vi.fn(async () => ({ ok: true }));
    FcmPushService.getInstance().setSenderForTests({ send });

    const dispatcher = new NotificationDispatcher();
    const first = await dispatcher.sendFcmToUser(USER_A, STORM_INPUT);
    expect(first.sentCount).toBe(2);

    const second = await dispatcher.sendFcmToUser(USER_A, STORM_INPUT);
    expect(second).toMatchObject({ sentCount: 0, suppressed: true });
    expect(send).toHaveBeenCalledTimes(2);

    NotificationDispatcher.resetDeduplicationCacheForTests();
    const third = await dispatcher.sendFcmToUser(USER_A, STORM_INPUT);
    expect(third.sentCount).toBe(2);
    expect(send).toHaveBeenCalledTimes(4);
  });

  it("usuario sem dispositivos (configurado) -> sentCount 0 honesto", async () => {
    const send = vi.fn(async () => ({ ok: true }));
    FcmPushService.getInstance().setSenderForTests({ send });

    const dispatcher = new NotificationDispatcher();
    const result = await dispatcher.sendFcmToUser("usr-sem-aparelhos", STORM_INPUT);

    expect(result).toMatchObject({ configured: true, sentCount: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it("P3b: extras do chamador nao sobrescrevem eventType/detail/deepLink de contrato", async () => {
    seedUserDevices();
    const send = vi.fn(async (_message: FcmMessageToSend) => ({ ok: true }));
    FcmPushService.getInstance().setSenderForTests({ send });

    const dispatcher = new NotificationDispatcher();
    const result = await dispatcher.sendFcmToUser(USER_A, {
      eventType: "storm",
      detailMessage: "detalhe real do evento",
      data: {
        eventType: "spoofed",
        detail: "detalhe falso",
        deepLink: "evil://steal",
        customKey: "preservada",
      },
    });

    expect(result.sentCount).toBe(2);
    const data = send.mock.calls[0]?.[0]?.data;
    expect(data).toMatchObject({
      eventType: "storm",
      detail: "detalhe real do evento",
      deepLink: "wattflow://storm",
      customKey: "preservada",
    });
  });

  it("userId vazio -> erro explicito (nunca broadcast)", async () => {
    const dispatcher = new NotificationDispatcher();
    await expect(dispatcher.sendFcmToUser("  ", STORM_INPUT)).rejects.toThrow(/userId/);
  });
});
