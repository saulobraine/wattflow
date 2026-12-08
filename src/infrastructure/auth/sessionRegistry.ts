import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";

/**
 * Registro de sessões reais por dispositivo (claim `jti`).
 * Todas as funções são defensivas: se o delegate `session` não existir no client
 * (ex.: mocks de teste legados), retornam "unsupported"/[] sem lançar.
 */
export interface RegisteredSession {
  id: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

interface SessionRow {
  id: string;
  jti: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

interface SessionDelegate {
  create?: (args: unknown) => Promise<unknown>;
  findMany?: (args: unknown) => Promise<SessionRow[]>;
  findFirst?: (args: unknown) => Promise<SessionRow | null>;
  update?: (args: unknown) => Promise<unknown>;
  updateMany?: (args: unknown) => Promise<{ count: number }>;
}

type SessionDatabase = PrismaClient | (PrismaClient & { session?: SessionDelegate });

function resolveDelegate(database: SessionDatabase): SessionDelegate | null {
  const delegate = (database as { session?: SessionDelegate }).session;
  return delegate ?? null;
}

export function generateSessionId(): string {
  return randomUUID();
}

export interface RegisterSessionParams {
  userId: string;
  jti: string;
  userAgent: string | null;
  ip: string | null;
  expiresAt: Date;
}

/** Cria o registro da sessão. Best-effort: falha não impede o login. */
export async function registerSession(
  database: SessionDatabase,
  params: RegisterSessionParams
): Promise<boolean> {
  const delegate = resolveDelegate(database);
  if (typeof delegate?.create !== "function") {
    console.error(
      "[SessionRegistry] Cliente Prisma sem delegate `session`; o token sairia SEM jti (sessão não revogável)."
    );
    return false;
  }

  try {
    await delegate.create({
      data: {
        userId: params.userId,
        jti: params.jti,
        userAgent: params.userAgent,
        ip: params.ip,
        expiresAt: params.expiresAt,
      },
    });
    return true;
  } catch (error) {
    console.error(
      "[SessionRegistry] Falha ao registrar sessão; o token sairá SEM jti (sessão não revogável):",
      error
    );
    return false;
  }
}

/** Lista sessões ativas do usuário, marcando a atual pelo `jti`. */
export async function listActiveSessions(
  database: SessionDatabase,
  userId: string,
  currentJti: string | null
): Promise<RegisteredSession[]> {
  const delegate = resolveDelegate(database);
  if (typeof delegate?.findMany !== "function") {
    return [];
  }

  const rows = await delegate.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
  });

  return rows.map((row) => ({
    id: row.id,
    userAgent: row.userAgent,
    ip: row.ip,
    createdAt: row.createdAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    isCurrent: currentJti !== null && row.jti === currentJti,
  }));
}

/** Estende expiresAt da sessão para casar com o cookie re-assinado (best-effort). */
export async function extendSessionExpiresAt(
  database: SessionDatabase,
  jti: string | null,
  expiresAt: Date
): Promise<void> {
  if (jti === null) {
    return;
  }

  const delegate = resolveDelegate(database);
  if (typeof delegate?.update !== "function") {
    return;
  }

  try {
    await delegate.update({ where: { jti }, data: { expiresAt } });
  } catch (error) {
    console.warn("[SessionRegistry] Falha ao estender expiresAt da sessão:", error);
  }
}

export type RevokeSessionOutcome = "revoked" | "not_found" | "is_current" | "unsupported";

/** Revoga uma sessão específica do próprio usuário. */
export async function revokeSessionById(
  database: SessionDatabase,
  userId: string,
  sessionId: string,
  currentJti: string | null
): Promise<RevokeSessionOutcome> {
  const delegate = resolveDelegate(database);
  if (typeof delegate?.findFirst !== "function" || typeof delegate?.update !== "function") {
    return "unsupported";
  }

  const row = await delegate.findFirst({
    where: { id: sessionId, userId, revokedAt: null },
    select: { id: true, jti: true },
  });
  if (!row) {
    return "not_found";
  }
  if (row.jti === currentJti) {
    return "is_current";
  }

  await delegate.update({
    where: { id: row.id },
    data: { revokedAt: new Date() },
  });
  return "revoked";
}

/** Revoga todas as outras sessões, preservando a atual. */
export async function revokeOtherSessions(
  database: SessionDatabase,
  userId: string,
  currentJti: string | null
): Promise<number | null> {
  const delegate = resolveDelegate(database);
  if (typeof delegate?.updateMany !== "function") {
    return null;
  }

  const result = await delegate.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(currentJti !== null ? { jti: { not: currentJti } } : {}),
    },
    data: { revokedAt: new Date() },
  });
  return result.count;
}