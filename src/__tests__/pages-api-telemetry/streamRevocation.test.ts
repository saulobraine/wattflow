import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const fakeDb = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const users = new Map<string, Row>();
  const sessions = new Map<string, Row>();
  const families = new Map<string, Row>();

  const prisma = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        users.get(where.id) ?? null,
    },
    session: {
      findUnique: async ({ where }: { where: { jti: string } }) =>
        sessions.get(where.jti) ?? null,
      update: async () => ({}),
    },
    mobileSessionFamily: {
      findFirst: async ({ where }: { where: { sessionJti: string } }) => {
        for (const row of families.values()) {
          if (row.sessionJti === where.sessionJti) return row;
        }
        return null;
      },
    },
  };

  return {
    prisma,
    store: {
      users,
      sessions,
      families,
      reset() {
        users.clear();
        sessions.clear();
        families.clear();
      },
    },
  };
});

const streamStub = vi.hoisted(() => ({
  unsubscribeCalls: 0,
  telemetryCallback: null as ((snapshot: unknown) => void) | null,
  reset() {
    this.unsubscribeCalls = 0;
    this.telemetryCallback = null;
  },
}));

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: fakeDb.prisma,
}));

vi.mock("../../infrastructure/services/EcoFlowMqttStreamService", () => ({
  EcoFlowMqttStreamService: {
    getInstance: () => ({
      isStreamConnected: () => true,
      startForUser: vi.fn().mockResolvedValue(undefined),
      getLatestTelemetry: () => null,
      subscribeTelemetry: (_userId: string, callback: (s: unknown) => void) => {
        streamStub.telemetryCallback = callback;
        return () => {
          streamStub.unsubscribeCalls++;
        };
      },
    }),
  },
}));

vi.mock("../../lib/kioskTelemetry", () => ({
  buildKioskTelemetryExtras: vi.fn().mockResolvedValue({}),
}));

import handleTelemetryStream from "../../pages/api/telemetry/stream";
import { AuthenticationTokenService } from "../../domain/services/AuthenticationTokenService";

const VALID_AUTH_SECRET = "auth-secret-token-with-32-chars!";
const USER_ID = "usr-sse-revogacao";
const EMAIL = "sse@wattflow.local";
const FAMILY_JTI = "jti-familia-sse";

function seedActiveSession() {
  fakeDb.store.users.set(USER_ID, {
    id: USER_ID,
    email: EMAIL,
    tokenVersion: 1,
  });
  fakeDb.store.sessions.set(FAMILY_JTI, {
    jti: FAMILY_JTI,
    revokedAt: null,
    expiresAt: new Date(Date.now() + 30 * 24 * 3600_000),
    lastSeenAt: new Date(Date.now() - 120_000),
  });
  fakeDb.store.families.set("fam-sse", {
    id: "fam-sse",
    userId: USER_ID,
    sessionJti: FAMILY_JTI,
    revokedAt: null,
    expiresAt: new Date(Date.now() + 30 * 24 * 3600_000),
  });
}

function createMockResponse() {
  const res = {
    headers: {} as Record<string, unknown>,
    writes: [] as string[],
    endCalls: 0,
    handlers: new Map<string, () => void>(),
    setHeader: vi.fn(function (this: typeof res, key: string, val: unknown) {
      this.headers[key] = val;
    }),
    flushHeaders: vi.fn(),
    write: vi.fn(function (this: typeof res, chunk: string) {
      this.writes.push(chunk);
      return true;
    }),
    end: vi.fn(function (this: typeof res) {
      this.endCalls++;
    }),
    on: vi.fn(function (this: typeof res, event: string, handler: () => void) {
      this.handlers.set(event, handler);
    }),
  };
  return res as unknown as NextApiResponse & typeof res;
}

function buildStreamRequest(accessToken: string) {
  const headers: Record<string, string> = {
    host: "localhost:3000",
    authorization: ["Bearer", accessToken].join(" "),
  };
  const handlers = new Map<string, () => void>();
  const req = {
    method: "GET",
    headers,
    on: vi.fn((event: string, handler: () => void) => {
      handlers.set(event, handler);
    }),
  };
  return {
    req: req as unknown as NextApiRequest,
    handlers,
  };
}

describe("SEN-12/R3 — SSE revalida a sessao e cai ao revogar", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T12:00:00Z"));
    fakeDb.store.reset();
    streamStub.reset();
    process.env.AUTH_SECRET = VALID_AUTH_SECRET;
    seedActiveSession();
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalAuthSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = originalAuthSecret;
  });

  async function openStream() {
    const service = new AuthenticationTokenService(VALID_AUTH_SECRET);
    const accessToken = service.createMobileAccessToken({
      userId: USER_ID,
      email: EMAIL,
      tokenVersion: 1,
      familyJti: FAMILY_JTI,
    });
    const { req, handlers } = buildStreamRequest(accessToken);
    const res = createMockResponse();
    await handleTelemetryStream(req, res);
    expect(res.writes.some((w) => w.includes("event: telemetry"))).toBe(true);
    return { res, reqHandlers: handlers };
  }

  it("familia revogada (logout-device) derruba o stream aberto no proximo heartbeat", async () => {
    const { res } = await openStream();

    await vi.advanceTimersByTimeAsync(15000);
    expect(res.endCalls).toBe(0);
    expect(streamStub.unsubscribeCalls).toBe(0);

    const family = fakeDb.store.families.get("fam-sse")!;
    family.revokedAt = new Date();

    await vi.advanceTimersByTimeAsync(15000);
    expect(res.endCalls).toBeGreaterThanOrEqual(1);
    expect(streamStub.unsubscribeCalls).toBe(1);

    const writesAtEnd = res.writes.length;
    await vi.advanceTimersByTimeAsync(45000);
    expect(res.writes.length).toBe(writesAtEnd);
    expect(streamStub.unsubscribeCalls).toBe(1);
  });

  it("bump de tokenVersion (troca de senha) derruba o stream aberto", async () => {
    const { res } = await openStream();

    const user = fakeDb.store.users.get(USER_ID)!;
    user.tokenVersion = 2;

    await vi.advanceTimersByTimeAsync(15000);
    expect(res.endCalls).toBeGreaterThanOrEqual(1);
    expect(streamStub.unsubscribeCalls).toBe(1);
  });

  it("sessao viva mantem o stream aberto por varios heartbeats", async () => {
    const { res } = await openStream();

    await vi.advanceTimersByTimeAsync(45000);
    expect(res.endCalls).toBe(0);
    expect(streamStub.unsubscribeCalls).toBe(0);
    expect(res.writes.filter((w) => w.includes("keep-alive")).length).toBeGreaterThanOrEqual(2);
  });
});
