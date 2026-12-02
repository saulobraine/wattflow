import type { NextApiRequest } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockUserFindUnique, mockSessionFindUnique, mockSessionUpdate } = vi.hoisted(() => ({
  mockUserFindUnique: vi.fn(),
  mockSessionFindUnique: vi.fn(),
  mockSessionUpdate: vi.fn(),
}));

vi.mock("../../database/prismaClient", () => ({
  prisma: {
    user: { findUnique: mockUserFindUnique },
    session: { findUnique: mockSessionFindUnique, update: mockSessionUpdate },
  },
}));

import {
  extractSessionWithMetaFromRequest,
  SESSION_COOKIE_NAME,
  SESSION_TOUCH_INTERVAL_MS,
} from "../sessionHelper";
import { AuthenticationTokenService } from "../../../domain/services/AuthenticationTokenService";

const VALID_AUTH_SECRET = "auth-secret-token-with-32-chars!";
const USER_ID = "usr-touch-1";
const JTI = "jti-touch-1";

function buildRequestWithJti(): NextApiRequest {
  const tokenService = new AuthenticationTokenService(VALID_AUTH_SECRET);
  const token = tokenService.createSessionToken(USER_ID, "touch@wattflow.local", 7, 0, JTI);
  let raw = "";
  token.transferToken((t) => {
    raw = t;
  });
  return {
    headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(raw)}` },
  } as unknown as NextApiRequest;
}

describe("Touch throttled de Session.lastSeenAt", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.AUTH_SECRET = VALID_AUTH_SECRET;
    mockUserFindUnique.mockResolvedValue({
      id: USER_ID,
      email: "touch@wattflow.local",
      tokenVersion: 0,
    });
  });

  afterEach(() => {
    if (originalAuthSecret === undefined) {
      delete process.env.AUTH_SECRET;
    } else {
      process.env.AUTH_SECRET = originalAuthSecret;
    }
  });

  it("atualiza lastSeenAt quando está defasado (> intervalo de throttle)", async () => {
    mockSessionFindUnique.mockResolvedValue({
      revokedAt: null,
      expiresAt: new Date(Date.now() + 3_600_000),
      lastSeenAt: new Date(Date.now() - SESSION_TOUCH_INTERVAL_MS - 1000),
    });
    mockSessionUpdate.mockResolvedValue({ jti: JTI });

    const sessionMeta = await extractSessionWithMetaFromRequest(buildRequestWithJti());

    expect(sessionMeta?.jti).toBe(JTI);
    expect(mockSessionUpdate).toHaveBeenCalledTimes(1);
    expect(mockSessionUpdate).toHaveBeenCalledWith({
      where: { jti: JTI },
      data: { lastSeenAt: expect.any(Date) },
    });
  });

  it("NÃO escreve quando lastSeenAt é recente (throttle)", async () => {
    mockSessionFindUnique.mockResolvedValue({
      revokedAt: null,
      expiresAt: new Date(Date.now() + 3_600_000),
      lastSeenAt: new Date(Date.now() - 5_000),
    });

    const sessionMeta = await extractSessionWithMetaFromRequest(buildRequestWithJti());

    expect(sessionMeta?.jti).toBe(JTI);
    expect(mockSessionUpdate).not.toHaveBeenCalled();
  });

  it("não faz touch de sessão revogada e rejeita a autenticação", async () => {
    mockSessionFindUnique.mockResolvedValue({
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 3_600_000),
      lastSeenAt: new Date(Date.now() - SESSION_TOUCH_INTERVAL_MS - 1000),
    });

    const sessionMeta = await extractSessionWithMetaFromRequest(buildRequestWithJti());

    expect(sessionMeta).toBeNull();
    expect(mockSessionUpdate).not.toHaveBeenCalled();
  });
});
