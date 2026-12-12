import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockUserFindUnique,
  mockSessionFindUnique,
  mockSessionFindMany,
  mockSessionFindFirst,
  mockSessionUpdate,
  mockSessionUpdateMany,
} = vi.hoisted(() => ({
  mockUserFindUnique: vi.fn(),
  mockSessionFindUnique: vi.fn(),
  mockSessionFindMany: vi.fn(),
  mockSessionFindFirst: vi.fn(),
  mockSessionUpdate: vi.fn(),
  mockSessionUpdateMany: vi.fn(),
}));

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: {
    user: { findUnique: mockUserFindUnique },
    session: {
      findUnique: mockSessionFindUnique,
      findMany: mockSessionFindMany,
      findFirst: mockSessionFindFirst,
      update: mockSessionUpdate,
      updateMany: mockSessionUpdateMany,
    },
  },
}));

import handleSessions from "../../pages/api/auth/sessions/index";
import handleRevokeSession from "../../pages/api/auth/sessions/[id]";
import { AuthenticationTokenService } from "../../domain/services/AuthenticationTokenService";
import { SESSION_COOKIE_NAME } from "../../infrastructure/auth/sessionHelper";

const VALID_AUTH_SECRET = "auth-secret-token-with-32-chars!";
const CURRENT_JTI = "jti-current-device";
const USER_ID = "usr-sessions-1";

function createMockApiResponse() {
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
      this.headers[key] = val;
      return this;
    }),
  };
  return res as unknown as NextApiResponse & {
    statusCode: number;
    body: Record<string, unknown>;
    headers: Record<string, unknown>;
  };
}

function buildCookieWithJti(jti: string): string {
  const tokenService = new AuthenticationTokenService(VALID_AUTH_SECRET);
  const token = tokenService.createSessionToken(USER_ID, "s@wattflow.local", 7, 0, jti);
  let raw = "";
  token.transferToken((t) => {
    raw = t;
  });
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(raw)}`;
}

function buildHeaders(): Record<string, string> {
  return {
    host: "localhost:3000",
    origin: "http://localhost:3000",
    "sec-fetch-site": "same-origin",
    cookie: buildCookieWithJti(CURRENT_JTI),
  };
}

function primeActiveSession(): void {
  mockUserFindUnique.mockResolvedValue({
    id: USER_ID,
    email: "s@wattflow.local",
    tokenVersion: 0,
  });
  mockSessionFindUnique.mockResolvedValue({
    revokedAt: null,
    expiresAt: new Date(Date.now() + 3_600_000),
    lastSeenAt: new Date(),
  });
}

describe("Sessões reais (jti) — /api/auth/sessions", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.AUTH_SECRET = VALID_AUTH_SECRET;
  });

  afterEach(() => {
    if (originalAuthSecret === undefined) {
      delete process.env.AUTH_SECRET;
    } else {
      process.env.AUTH_SECRET = originalAuthSecret;
    }
  });

  it("GET lista sessões ativas e identifica a atual", async () => {
    primeActiveSession();
    mockSessionFindMany.mockResolvedValue([
      {
        id: "sess-current",
        jti: CURRENT_JTI,
        userAgent: "Mozilla/5.0",
        ip: "189.1.1.1",
        createdAt: new Date("2026-12-01T10:00:00Z"),
        lastSeenAt: new Date("2026-12-02T10:00:00Z"),
        expiresAt: new Date("2026-12-30T10:00:00Z"),
        revokedAt: null,
      },
      {
        id: "sess-kiosk",
        jti: "jti-kiosk",
        userAgent: "Kiosk",
        ip: "192.168.1.150",
        createdAt: new Date("2026-11-30T10:00:00Z"),
        lastSeenAt: new Date("2026-12-02T09:00:00Z"),
        expiresAt: new Date("2026-12-29T10:00:00Z"),
        revokedAt: null,
      },
    ]);

    const res = createMockApiResponse();
    await handleSessions(
      { method: "GET", headers: buildHeaders() } as unknown as NextApiRequest,
      res
    );

    expect(res.statusCode).toBe(200);
    const sessions = (res.body as { data: { sessions: Array<{ id: string; isCurrent: boolean }> } })
      .data.sessions;
    expect(sessions).toHaveLength(2);
    expect(sessions.find((s) => s.id === "sess-current")?.isCurrent).toBe(true);
    expect(sessions.find((s) => s.id === "sess-kiosk")?.isCurrent).toBe(false);
  });

  it("DELETE revoga todas as outras sessões preservando o jti atual", async () => {
    primeActiveSession();
    mockSessionUpdateMany.mockResolvedValue({ count: 1 });

    const res = createMockApiResponse();
    await handleSessions(
      { method: "DELETE", headers: buildHeaders() } as unknown as NextApiRequest,
      res
    );

    expect(res.statusCode).toBe(200);
    expect(mockSessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: USER_ID, revokedAt: null, jti: { not: CURRENT_JTI } },
      })
    );
    expect((res.body as { data: { revokedCount: number } }).data.revokedCount).toBe(1);
  });

  it("DELETE /:id recusa revogar a própria sessão atual", async () => {
    primeActiveSession();
    mockSessionFindFirst.mockResolvedValue({ id: "sess-current", jti: CURRENT_JTI });

    const res = createMockApiResponse();
    await handleRevokeSession(
      {
        method: "DELETE",
        headers: buildHeaders(),
        query: { id: "sess-current" },
      } as unknown as NextApiRequest,
      res
    );

    expect(res.statusCode).toBe(400);
    expect(mockSessionUpdate).not.toHaveBeenCalled();
  });

  it("DELETE /:id revoga uma sessão secundária", async () => {
    primeActiveSession();
    mockSessionFindFirst.mockResolvedValue({ id: "sess-kiosk", jti: "jti-kiosk" });
    mockSessionUpdate.mockResolvedValue({ id: "sess-kiosk" });

    const res = createMockApiResponse();
    await handleRevokeSession(
      {
        method: "DELETE",
        headers: buildHeaders(),
        query: { id: "sess-kiosk" },
      } as unknown as NextApiRequest,
      res
    );

    expect(res.statusCode).toBe(200);
    expect(mockSessionUpdate).toHaveBeenCalledWith({
      where: { id: "sess-kiosk" },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it("DELETE /:id inexistente/ja revogada (ou de outro usuario) -> 404 tipado sem update", async () => {
    primeActiveSession();
    // findFirst escopado por {id, userId, revokedAt:null} retorna null nos tres
    // casos — a tela M6 distingue 404 (inexistente/alheia/revogada) de 400 (atual).
    mockSessionFindFirst.mockResolvedValue(null);

    const res = createMockApiResponse();
    await handleRevokeSession(
      {
        method: "DELETE",
        headers: buildHeaders(),
        query: { id: "sess-inexistente" },
      } as unknown as NextApiRequest,
      res
    );

    expect(res.statusCode).toBe(404);
    expect(res.body).toMatchObject({ success: false });
    expect((res.body as { message: string }).message).toContain("não encontrada ou já revogada");
    expect(mockSessionUpdate).not.toHaveBeenCalled();
  });

  it("GET nao vaza jti/token no payload (apenas id/isCurrent/datas/IP/user-agent)", async () => {
    primeActiveSession();
    mockSessionFindMany.mockResolvedValue([
      {
        id: "sess-current",
        jti: CURRENT_JTI,
        userAgent: "Mozilla/5.0",
        ip: "189.1.1.1",
        createdAt: new Date("2026-12-01T10:00:00Z"),
        lastSeenAt: new Date("2026-12-02T10:00:00Z"),
        expiresAt: new Date("2026-12-30T10:00:00Z"),
        revokedAt: null,
      },
    ]);

    const res = createMockApiResponse();
    await handleSessions(
      { method: "GET", headers: buildHeaders() } as unknown as NextApiRequest,
      res
    );

    expect(res.statusCode).toBe(200);
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain(CURRENT_JTI);
    expect(raw).not.toContain("jti");
    expect(raw).not.toContain("token");
  });
});