/**
 * F9A/M7 Fase 0 — corridas em Postgres REAL descartavel do registro de
 * push-token:
 * 1) transferencia simultanea do MESMO token por 2 usuarios ⇒ exatamente
 *    1 linha, dono final = um dos Bearers validos, sem 500 cru (padrao
 *    P2002 do SEN-44);
 * 2) teto concorrente: usuario com 9 aparelhos + 2 POSTs novos simultaneos
 *    ⇒ nunca excede 10 (um 200, outro 409 device_limit).
 *
 * NAO roda na suite padrao: so com WF_REAL_PG_URL (container loopback do
 * runbook smoke-descartavel; comandos no impl-m7-backend.md).
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { NextApiRequest, NextApiResponse } from "next";

const REAL_PG_URL = process.env.WF_REAL_PG_URL;

const holders = vi.hoisted(() => ({
  prisma: null as unknown as PrismaClientType,
}));

type PrismaClientType = InstanceType<typeof PrismaClient>;

const VALID_AUTH_SECRET = "auth-secret-token-with-32-chars!";
const VALID_ENCRYPTION_KEY =
  "4f8a2c1e9d7b6a3f0e5c8d1a2b4c6e8f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d";
const USER_A = "usr-f9a-race-a";
const USER_B = "usr-f9a-race-b";
const USER_C = "usr-f9a-race-c";
const DAY_MS = 24 * 3600_000;

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: holders.prisma,
}));

import { AuthenticationTokenService } from "../../domain/services/AuthenticationTokenService";
import { encryptSecret } from "../../infrastructure/security/encryptionHelper";
import { resetRateLimiterState } from "../../infrastructure/security/rateLimiter";

type Handler = (req: NextApiRequest, res: NextApiResponse) => Promise<void>;

let pushTokenHandler: Handler;
const cookiesByUser = new Map<string, string>();

function sha256(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function createMockResponse() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, unknown>,
    status: vi.fn(function (this: typeof res, code: number) {
      this.statusCode = code;
      return this;
    }),
    json: vi.fn(function (this: typeof res, payload: unknown) {
      this.body = payload;
      return this;
    }),
    setHeader: vi.fn(function (this: typeof res, key: string, val: unknown) {
      this.headers[key.toLowerCase()] = val;
      return this;
    }),
  };
  return res as unknown as NextApiResponse & typeof res;
}

function postReq(userId: string, body: Record<string, unknown>): NextApiRequest {
  return {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      cookie: cookiesByUser.get(userId),
    },
    query: {},
    body,
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as NextApiRequest;
}

describe.skipIf(!REAL_PG_URL)(
  "F9A — corridas de push-token em Postgres real descartavel (transferencia + teto)",
  () => {
    beforeAll(async () => {
      process.env.AUTH_SECRET = VALID_AUTH_SECRET;
      process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
      holders.prisma = new PrismaClient({
        datasources: { db: { url: REAL_PG_URL as string } },
      });
      const prisma = holders.prisma;

      await prisma.user.deleteMany({ where: { id: { in: [USER_A, USER_B, USER_C] } } });

      const tokenService = new AuthenticationTokenService(VALID_AUTH_SECRET);
      for (const [userId, email] of [
        [USER_A, "race-a@wattflow.local"],
        [USER_B, "race-b@wattflow.local"],
        [USER_C, "race-c@wattflow.local"],
      ] as const) {
        await prisma.user.create({
          data: { id: userId, email, passwordHash: "hash-sintetico-f9a", tokenVersion: 0 },
        });
        const jti = `jti-${userId}`;
        const token = tokenService.createSessionToken(userId, email, 30, 0, jti);
        let raw = "";
        token.transferToken((t) => {
          raw = t;
        });
        cookiesByUser.set(userId, `wattflow_session=${encodeURIComponent(raw)}`);
        await prisma.session.create({
          data: {
            userId,
            jti,
            expiresAt: new Date(Date.now() + 30 * DAY_MS),
          },
        });
      }

      pushTokenHandler = (await import("../../pages/api/mobile/devices/push-token")).default as never;
    }, 60_000);

    afterAll(async () => {
      const prisma = holders.prisma;
      if (prisma) {
        await prisma.user.deleteMany({ where: { id: { in: [USER_A, USER_B, USER_C] } } });
        await prisma.$disconnect();
      }
    });

    it("transferencia simultanea do mesmo token por 2 usuarios ⇒ 1 linha, dono valido, sem 500", async () => {
      resetRateLimiterState();
      const token = "fcm-race-transfer-token";
      const body = { token, deviceId: "dev-race", platform: "android", appVersion: "2.4.0" };

      const resA = createMockResponse();
      const resB = createMockResponse();
      await Promise.all([
        pushTokenHandler(postReq(USER_A, body), resA),
        pushTokenHandler(postReq(USER_B, body), resB),
      ]);

      expect(resA.statusCode).toBe(200);
      expect(resB.statusCode).toBe(200);

      const rows = await holders.prisma.mobileDevice.findMany({
        where: { tokenHash: sha256(token) },
      });
      expect(rows).toHaveLength(1);
      expect([USER_A, USER_B]).toContain(rows[0].userId);
    }, 60_000);

    it("teto concorrente: 9 aparelhos + 2 POSTs novos simultaneos ⇒ exatamente 10 (um 200, um 409)", async () => {
      resetRateLimiterState();
      const prisma = holders.prisma;
      for (let i = 0; i < 9; i++) {
        const token = `fcm-race-cap-${i}`;
        await prisma.mobileDevice.create({
          data: {
            userId: USER_C,
            deviceId: `dev-cap-${i}`,
            tokenHash: sha256(token),
            tokenEncrypted: encryptSecret(token),
            platform: "android",
          },
        });
      }

      const resX = createMockResponse();
      const resY = createMockResponse();
      await Promise.all([
        pushTokenHandler(
          postReq(USER_C, { token: "fcm-race-cap-x", deviceId: "dev-cap-x", platform: "android" }),
          resX
        ),
        pushTokenHandler(
          postReq(USER_C, { token: "fcm-race-cap-y", deviceId: "dev-cap-y", platform: "android" }),
          resY
        ),
      ]);

      const statuses = [resX.statusCode, resY.statusCode].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);
      const rejected = resX.statusCode === 409 ? resX : resY;
      expect(rejected.body).toMatchObject({ success: false, error: "device_limit" });

      const total = await prisma.mobileDevice.count({
        where: { userId: USER_C, revokedAt: null },
      });
      expect(total).toBe(10);
    }, 60_000);
  }
);
