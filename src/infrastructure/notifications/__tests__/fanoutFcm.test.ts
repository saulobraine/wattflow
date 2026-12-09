/**
 * F9C — fan-out FCM nos eventos existentes do dispatcher:
 * - slot-gate compartilhado pré-fan-out (SEN-38): duplicado concorrente
 *   durante o voo é suprimido inteiro; duplicado sequencial não reenvia
 *   em nenhum canal;
 * - isolamento entre canais: falha do FCM (throw/não-configurado) nunca
 *   derruba Telegram/WebPush do mesmo evento, e vice-versa;
 * - skipDeduplication continua sendo opt-out global (gate + canais).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const VALID_ENCRYPTION_KEY =
  "4f8a2c1e9d7b6a3f0e5c8d1a2b4c6e8f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d";

const { mockWebPushSend } = vi.hoisted(() => ({
  mockWebPushSend: vi.fn(async () => ({ statusCode: 201 })),
}));

vi.mock("web-push", () => ({
  default: {
    sendNotification: (...args: unknown[]) => mockWebPushSend(...(args as [])),
    setVapidDetails: vi.fn(),
    generateVAPIDKeys: vi.fn(() => ({ publicKey: "BPUB_TEST", privateKey: "BPRIV_TEST" })),
  },
}));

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
      seed(userId: string, tokenEncrypted: string): Row {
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
          revokedAt: null,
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

import {
  NotificationDispatcher,
  type NotificationConfig,
  type NotificationPayload,
} from "../NotificationDispatcher";
import { FcmPushService, type FcmMessageToSend } from "../FcmPushService";
import { encryptSecret } from "../../security/encryptionHelper";

const USER_ID = "usr-fanout";
const PAYLOAD: NotificationPayload = {
  title: "ATS Comutada para Solar/Bateria",
  message: "A bateria atingiu o limite superior. Saída AC ativada.",
  actionState: "SOLAR_BATTERY",
  batteryPercentage: 90,
  solarWatts: 800,
};

function fanoutConfig(extra: Partial<NotificationConfig> = {}): NotificationConfig {
  return {
    userId: USER_ID,
    telegramBotToken: "123456:ABC-def_ghi",
    telegramChatId: "chat-1",
    isWebPushActive: true,
    webPushSubscriptions: [
      { endpoint: "https://push.example/sub-1", keys: { p256dh: "k1", auth: "a1" } },
    ] as unknown as NotificationConfig["webPushSubscriptions"],
    ...extra,
  };
}

describe("F9C — fan-out FCM no dispatchNotification", () => {
  const originalServiceAccount = process.env.FCM_SERVICE_ACCOUNT_JSON;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    fakeDb.store.reset();
    NotificationDispatcher.resetDeduplicationCacheForTests();
    FcmPushService.getInstance().setSenderForTests(null);
    process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
    delete process.env.FCM_SERVICE_ACCOUNT_JSON;
    mockWebPushSend.mockResolvedValue({ statusCode: 201 });
    fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    fakeDb.store.seed(USER_ID, encryptSecret("fcm-raw-token-1"));
    fakeDb.store.seed(USER_ID, encryptSecret("fcm-raw-token-2"));
  });

  afterEach(() => {
    FcmPushService.getInstance().setSenderForTests(null);
    vi.unstubAllGlobals();
    if (originalServiceAccount === undefined) {
      delete process.env.FCM_SERVICE_ACCOUNT_JSON;
    } else {
      process.env.FCM_SERVICE_ACCOUNT_JSON = originalServiceAccount;
    }
  });

  it("integracao: um dispatch existente entrega Telegram + WebPush + FCM (payload congelado)", async () => {
    const send = vi.fn(async (_message: FcmMessageToSend) => ({ ok: true }));
    FcmPushService.getInstance().setSenderForTests({ send });
    const dispatcher = new NotificationDispatcher();

    const result = await dispatcher.dispatchNotification(PAYLOAD, fanoutConfig());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockWebPushSend).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(result.telegramSuccess).toBe(true);
    expect(result.webPushSuccess).toBe(true);
    expect(result.fcmResult).toMatchObject({ configured: true, sentCount: 2 });
    const data = send.mock.calls[0]?.[0]?.data;
    expect(data).toMatchObject({
      eventType: "solar_battery",
      detail: PAYLOAD.message,
      deepLink: "wattflow://solar_battery",
    });
    expect(send.mock.calls[0]?.[0]?.notification).toEqual({ title: "WattFlow" });
  });

  it("dedupe sequencial: mesmo evento 2o dispatch nao reenvia em nenhum canal", async () => {
    const send = vi.fn(async (_message: FcmMessageToSend) => ({ ok: true }));
    FcmPushService.getInstance().setSenderForTests({ send });
    const dispatcher = new NotificationDispatcher();

    await dispatcher.dispatchNotification(PAYLOAD, fanoutConfig());
    const second = await dispatcher.dispatchNotification(PAYLOAD, fanoutConfig());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockWebPushSend).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(second.fcmResult?.suppressed).toBe(true);
    expect(second.fcmResult?.sentCount).toBe(0);
  });

  it("gate concorrente: duplicado durante o voo e suprimido inteiro (sem segundo envio PWA+app)", async () => {
    const send = vi.fn(async (_message: FcmMessageToSend) => ({ ok: true }));
    FcmPushService.getInstance().setSenderForTests({ send });

    let releaseTelegram!: () => void;
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          releaseTelegram = () =>
            resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
        })
    );

    const dispatcher = new NotificationDispatcher();
    const firstPromise = dispatcher.dispatchNotification(PAYLOAD, fanoutConfig());
    const second = await dispatcher.dispatchNotification(PAYLOAD, fanoutConfig());

    expect(second.fcmResult?.suppressed).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();

    releaseTelegram();
    const first = await firstPromise;
    expect(first.fcmResult?.sentCount).toBe(2);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("isolamento FCM->demais: sender FCM explodindo nao derruba Telegram/WebPush do mesmo evento", async () => {
    const send = vi.fn(async () => {
      throw new Error("rede FCM caiu");
    });
    FcmPushService.getInstance().setSenderForTests({ send });
    const dispatcher = new NotificationDispatcher();

    const result = await dispatcher.dispatchNotification(PAYLOAD, fanoutConfig());

    expect(result.telegramSuccess).toBe(true);
    expect(result.webPushSuccess).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockWebPushSend).toHaveBeenCalledTimes(1);
    expect(result.fcmResult).toMatchObject({ sentCount: 0, failedCount: 1 });
  });

  it("isolamento demais->FCM: Telegram explodindo nao impede o push FCM", async () => {
    const send = vi.fn(async (_message: FcmMessageToSend) => ({ ok: true }));
    FcmPushService.getInstance().setSenderForTests({ send });
    fetchMock.mockRejectedValue(new Error("telegram fora do ar"));
    const dispatcher = new NotificationDispatcher();

    const result = await dispatcher.dispatchNotification(PAYLOAD, fanoutConfig());

    expect(result.telegramSuccess).toBe(false);
    expect(result.fcmResult?.sentCount).toBe(2);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("nao-configurado: FCM honesto desligado nao interfere nos demais canais", async () => {
    const dispatcher = new NotificationDispatcher();

    const result = await dispatcher.dispatchNotification(PAYLOAD, fanoutConfig());

    expect(result.telegramSuccess).toBe(true);
    expect(result.webPushSuccess).toBe(true);
    expect(result.fcmResult).toMatchObject({ configured: false, sentCount: 0 });
    expect(fakeDb.prisma.mobileDevice.findMany).not.toHaveBeenCalled();
  });

  it("skipDeduplication=true: gate e claims ignorados (fan-out completo nas duas vezes)", async () => {
    const send = vi.fn(async (_message: FcmMessageToSend) => ({ ok: true }));
    FcmPushService.getInstance().setSenderForTests({ send });
    const dispatcher = new NotificationDispatcher();
    const config = fanoutConfig({ skipDeduplication: true });

    await dispatcher.dispatchNotification(PAYLOAD, config);
    await dispatcher.dispatchNotification(PAYLOAD, config);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(mockWebPushSend).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(4);
  });
});
