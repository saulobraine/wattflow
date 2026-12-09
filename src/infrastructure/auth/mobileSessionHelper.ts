import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import {
  MOBILE_ACCESS_TTL_MS,
  MOBILE_REFRESH_REMEMBER_ME_DAYS,
  MOBILE_REFRESH_SHORT_DAYS,
} from "../../domain/services/AuthenticationTokenService";
import { decryptSecret, encryptSecret } from "../security/encryptionHelper";
import { getAuthenticationTokenService } from "./sessionHelper";
import { registerSession } from "./sessionRegistry";

/**
 * Famílias mobile (Bearer dual, plano §2): access curto + refresh rotativo revogável.
 * A rotação é transacional e condicionada ao hash corrente; o refresh corrente é
 * guardado cifrado (enc:v1) somente para a tolerância single-predecessor (B-02)
 * poder devolver o sucessor após perda de resposta/kill durante o refresh.
 */

export const MOBILE_PREDECESSOR_GRACE_MS = 60 * 1000;

export interface MobileSessionPair {
  accessToken: string;
  accessExpiresAt: Date;
  refreshToken: string;
  refreshExpiresAt: Date;
  tokenType: "Bearer";
}

export interface MobileSessionResponse {
  accessToken: string;
  accessExpiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
  tokenType: "Bearer";
}

export function serializeMobileSession(pair: MobileSessionPair): MobileSessionResponse {
  return {
    accessToken: pair.accessToken,
    accessExpiresAt: pair.accessExpiresAt.toISOString(),
    refreshToken: pair.refreshToken,
    refreshExpiresAt: pair.refreshExpiresAt.toISOString(),
    tokenType: "Bearer",
  };
}

export interface MobileFamilyRow {
  id: string;
  userId: string;
  sessionJti: string;
  currentRefreshHash: string;
  currentRefreshEnc: string;
  predecessorRefreshHash: string | null;
  predecessorGraceUntil: Date | null;
  predecessorUsedAt: Date | null;
  consumedRefreshHashes: string[];
  rememberMe: boolean;
  tokenVersion: number;
  accessExpiresAt: Date;
  revokedAt: Date | null;
  expiresAt: Date;
}

interface MobileFamilyDelegate {
  create?: (args: unknown) => Promise<MobileFamilyRow>;
  findFirst?: (args: unknown) => Promise<MobileFamilyRow | null>;
  findUnique?: (args: unknown) => Promise<MobileFamilyRow | null>;
  update?: (args: unknown) => Promise<unknown>;
  updateMany?: (args: unknown) => Promise<{ count: number }>;
}

type MobileDatabase = PrismaClient;

function resolveFamilyDelegate(database: MobileDatabase): MobileFamilyDelegate | null {
  const delegate = (
    database as unknown as { mobileSessionFamily?: MobileFamilyDelegate }
  ).mobileSessionFamily;
  return delegate ?? null;
}

export function hashMobileRefreshToken(refreshToken: string): string {
  return createHash("sha256").update(refreshToken, "utf8").digest("hex");
}

const ROTATION_LOST_MARKER = "__MOBILE_ROTATION_LOST__";
const SESSION_REGISTRATION_FAILED_MARKER = "__MOBILE_SESSION_REGISTRATION_FAILED__";

/** Código do erro de Prisma/DB para logs — nunca o objeto inteiro (pode carregar params). */
function errorCodeOf(error: unknown): string {
  const code = (error as { code?: unknown })?.code;
  return typeof code === "string" && code.length > 0 ? code : "unknown";
}

interface MintPairParams {
  userId: string;
  email: string;
  tokenVersion: number;
  familyJti: string;
  rememberMe: boolean;
}

function mintPair(params: MintPairParams & { refreshJti: string }): MobileSessionPair {
  const service = getAuthenticationTokenService();
  const now = Date.now();
  const accessExpiresAt = new Date(now + MOBILE_ACCESS_TTL_MS);
  const refreshDays = params.rememberMe
    ? MOBILE_REFRESH_REMEMBER_ME_DAYS
    : MOBILE_REFRESH_SHORT_DAYS;
  const refreshExpiresAt = new Date(now + refreshDays * 24 * 60 * 60 * 1000);
  const accessToken = service.createMobileAccessToken({
    userId: params.userId,
    email: params.email,
    tokenVersion: params.tokenVersion,
    familyJti: params.familyJti,
    expiresAt: accessExpiresAt.getTime(),
  });
  const refreshToken = service.createMobileRefreshToken({
    userId: params.userId,
    email: params.email,
    tokenVersion: params.tokenVersion,
    familyJti: params.familyJti,
    refreshJti: params.refreshJti,
    rememberMe: params.rememberMe,
    expiresAt: refreshExpiresAt.getTime(),
  });
  return { accessToken, accessExpiresAt, refreshToken, refreshExpiresAt, tokenType: "Bearer" };
}

export interface IssueMobileSessionParams {
  userId: string;
  email: string;
  tokenVersion: number;
  rememberMe: boolean;
  userAgent: string | null;
  ip: string | null;
}

/**
 * Emite a família mobile (Session própria por transporte + tabela de família).
 * Fail-closed no sentido mobile: sem delegate, sem Session registrada ou com qualquer
 * falha de persistência retorna null e **nenhum** token é devolvido — o login web
 * (cookie) segue seu fluxo inalterado quando a fronteira mobile não está disponível
 * (ex.: pré-migração da tabela), e o cliente nativo trata ausência de par como erro.
 */
export async function issueMobileSession(
  database: MobileDatabase,
  params: IssueMobileSessionParams
): Promise<MobileSessionPair | null> {
  const delegate = resolveFamilyDelegate(database);
  if (typeof delegate?.create !== "function") {
    return null;
  }

  const familyJti = randomUUID();
  try {
    const pair = mintPair({
      userId: params.userId,
      email: params.email,
      tokenVersion: params.tokenVersion,
      familyJti,
      rememberMe: params.rememberMe,
      refreshJti: randomUUID(),
    });

    const persistWith = async (client: MobileDatabase): Promise<boolean> => {
      const sessionRegistered = await registerSession(client as PrismaClient, {
        userId: params.userId,
        jti: familyJti,
        userAgent: params.userAgent,
        ip: params.ip,
        expiresAt: pair.refreshExpiresAt,
      });
      if (!sessionRegistered) {
        return false;
      }
      const txDelegate = resolveFamilyDelegate(client);
      if (typeof txDelegate?.create !== "function") {
        throw new Error("delegate de família indisponível na persistência mobile");
      }
      await txDelegate.create({
        data: {
          userId: params.userId,
          sessionJti: familyJti,
          currentRefreshHash: hashMobileRefreshToken(pair.refreshToken),
          currentRefreshEnc: encryptSecret(pair.refreshToken),
          rememberMe: params.rememberMe,
          tokenVersion: params.tokenVersion,
          accessExpiresAt: pair.accessExpiresAt,
          expiresAt: pair.refreshExpiresAt,
        },
      });
      return true;
    };

    if (typeof database.$transaction === "function") {
      // N3: Session + família numa única transação — crash entre as duas não deixa órfã.
      try {
        await database.$transaction(async (tx) => {
          const persisted = await persistWith(tx as unknown as MobileDatabase);
          if (!persisted) {
            throw new Error(SESSION_REGISTRATION_FAILED_MARKER);
          }
        });
      } catch (txError) {
        if (!(txError instanceof Error && txError.message === SESSION_REGISTRATION_FAILED_MARKER)) {
          console.error("[MobileSession] Falha ao emitir par mobile:", { code: errorCodeOf(txError) });
        }
        return null;
      }
    } else {
      // Fallback sem $transaction (clientes/mocks antigos): duas escritas com compensação.
      const persisted = await persistWith(database).catch((persistError: unknown) => {
        console.error("[MobileSession] Falha ao emitir par mobile:", { code: errorCodeOf(persistError) });
        return false;
      });
      if (!persisted) {
        await revokeSessionRowByJti(database, familyJti).catch(() => undefined);
        return null;
      }
    }

    return pair;
  } catch (issueError) {
    console.error("[MobileSession] Falha ao emitir par mobile:", { code: errorCodeOf(issueError) });
    return null;
  }
}

async function revokeSessionRowByJti(database: MobileDatabase, jti: string): Promise<void> {
  const delegate = (
    database as PrismaClient & {
      session?: { update?: (args: unknown) => Promise<unknown> };
    }
  ).session;
  if (typeof delegate?.update !== "function") {
    return;
  }
  await delegate.update({ where: { jti }, data: { revokedAt: new Date() } });
}

export async function findMobileFamilyByHash(
  database: MobileDatabase,
  refreshHash: string
): Promise<MobileFamilyRow | null> {
  const delegate = resolveFamilyDelegate(database);
  if (typeof delegate?.findFirst !== "function") {
    return null;
  }
  return delegate.findFirst({
    where: {
      OR: [
        { currentRefreshHash: refreshHash },
        { predecessorRefreshHash: refreshHash },
        { consumedRefreshHashes: { has: refreshHash } },
      ],
    },
  });
}

export async function findMobileFamilyById(
  database: MobileDatabase,
  familyId: string
): Promise<MobileFamilyRow | null> {
  const delegate = resolveFamilyDelegate(database);
  if (typeof delegate?.findUnique !== "function") {
    return null;
  }
  return delegate.findUnique({ where: { id: familyId } });
}

export async function findMobileFamilyBySessionJti(
  database: MobileDatabase,
  sessionJti: string
): Promise<MobileFamilyRow | null> {
  const delegate = resolveFamilyDelegate(database);
  if (typeof delegate?.findUnique !== "function") {
    return null;
  }
  return delegate.findUnique({ where: { sessionJti } });
}

export interface RotateFamilyUser {
  id: string;
  email: string;
  tokenVersion: number;
}

/**
 * Rotação atômica condicionada ao hash corrente: só o vencedor atualiza.
 * Retorna null quando outra rotação já consumiu o token (perdedor trata via graça).
 */
export async function rotateMobileFamily(
  database: MobileDatabase,
  family: MobileFamilyRow,
  presentedHash: string,
  user: RotateFamilyUser
): Promise<MobileSessionPair | null> {
  const delegate = resolveFamilyDelegate(database);
  if (typeof delegate?.updateMany !== "function") {
    return null;
  }

  const pair = mintPair({
    userId: user.id,
    email: user.email,
    tokenVersion: user.tokenVersion,
    familyJti: family.sessionJti,
    rememberMe: family.rememberMe,
    refreshJti: randomUUID(),
  });
  const now = new Date();
  const rotationWhere = {
    id: family.id,
    currentRefreshHash: presentedHash,
    revokedAt: null,
  };
  const rotationData = {
    currentRefreshHash: hashMobileRefreshToken(pair.refreshToken),
    currentRefreshEnc: encryptSecret(pair.refreshToken),
    predecessorRefreshHash: presentedHash,
    predecessorGraceUntil: new Date(now.getTime() + MOBILE_PREDECESSOR_GRACE_MS),
    predecessorUsedAt: null,
    tokenVersion: user.tokenVersion,
    accessExpiresAt: pair.accessExpiresAt,
    expiresAt: pair.refreshExpiresAt,
    lastRotatedAt: now,
  };

  if (typeof database.$transaction !== "function") {
    // Sem transação não há como gravar o consumido atomicamente junto (R1-02): propagar.
    throw new Error("Prisma $transaction indisponível para rotação mobile atômica");
  }

  try {
    await database.$transaction(async (tx) => {
      const txDelegate = resolveFamilyDelegate(tx as unknown as MobileDatabase) ?? delegate;
      if (typeof txDelegate.updateMany !== "function") {
        throw new Error("delegate de família sem updateMany na transação de rotação");
      }
      const result = await txDelegate.updateMany({
        where: rotationWhere,
        data: rotationData,
      });
      if (result.count !== 1) {
        throw new Error(ROTATION_LOST_MARKER);
      }
      if (typeof txDelegate.update !== "function") {
        throw new Error("delegate de família sem update na transação de rotação");
      }
      // R1-02: o hash consumido entra na MESMA transação da rotação. Se o push
      // falhar, a transação inteira rollbacka e nenhum token novo é emitido —
      // a reuse detection nunca degrada em silêncio.
      await txDelegate.update({
        where: { id: family.id },
        data: { consumedRefreshHashes: { push: presentedHash } },
      });
    });
  } catch (rotationError) {
    if (rotationError instanceof Error && rotationError.message === ROTATION_LOST_MARKER) {
      return null;
    }
    throw rotationError;
  }

  return pair;
}

/**
 * Tolerância single-predecessor (B-02): consome a graça uma única vez e devolve
 * o sucessor corrente (decifrado do armazenamento cifrado) com access novo.
 */
export async function consumePredecessorGrace(
  database: MobileDatabase,
  family: MobileFamilyRow,
  presentedHash: string,
  user: RotateFamilyUser
): Promise<MobileSessionPair | null> {
  const delegate = resolveFamilyDelegate(database);
  if (typeof delegate?.updateMany !== "function") {
    return null;
  }

  const claimed = await delegate.updateMany({
    where: {
      id: family.id,
      predecessorRefreshHash: presentedHash,
      predecessorUsedAt: null,
      revokedAt: null,
    },
    data: { predecessorUsedAt: new Date() },
  });
  if (claimed.count !== 1) {
    return null;
  }

  // N2: reler a família após reivindicar — um snapshot pré-claim pode estar velho
  // se houve rotação concorrente; só devolver o refresh se ele for o corrente relido.
  const rereadFamily = await findMobileFamilyById(database, family.id);
  if (!rereadFamily || rereadFamily.revokedAt !== null) {
    return null;
  }
  const currentRefreshToken = decryptSecret(rereadFamily.currentRefreshEnc);
  if (hashMobileRefreshToken(currentRefreshToken) !== rereadFamily.currentRefreshHash) {
    return null;
  }
  const service = getAuthenticationTokenService();
  const accessExpiresAt = new Date(Date.now() + MOBILE_ACCESS_TTL_MS);
  const accessToken = service.createMobileAccessToken({
    userId: user.id,
    email: user.email,
    tokenVersion: user.tokenVersion,
    familyJti: rereadFamily.sessionJti,
    expiresAt: accessExpiresAt.getTime(),
  });
  return {
    accessToken,
    accessExpiresAt,
    refreshToken: currentRefreshToken,
    refreshExpiresAt: new Date(rereadFamily.expiresAt),
    tokenType: "Bearer",
  };
}

/** Consome o current refresh da família e emite sucessor (reemissão pós-tokenVersion++, A-08). */
export async function rotateFamilyForReissue(
  database: MobileDatabase,
  family: MobileFamilyRow,
  user: RotateFamilyUser
): Promise<MobileSessionPair | null> {
  const currentRefreshToken = decryptSecret(family.currentRefreshEnc);
  return rotateMobileFamily(
    database,
    family,
    hashMobileRefreshToken(currentRefreshToken),
    user
  );
}

/**
 * Revoga a família inteira (tabela + linha Session do transporte mobile).
 * Lança em falha de escrita para o chamador decidir o status honesto (5xx no logout).
 */
export async function revokeMobileFamily(
  database: MobileDatabase,
  family: MobileFamilyRow
): Promise<void> {
  const delegate = resolveFamilyDelegate(database);
  const now = new Date();
  if (delegate && typeof delegate.update === "function") {
    await delegate.update({ where: { id: family.id }, data: { revokedAt: now } });
  }
  await revokeSessionRowByJti(database, family.sessionJti);
}

export async function revokeSessionRow(
  database: MobileDatabase,
  jti: string
): Promise<void> {
  await revokeSessionRowByJti(database, jti);
}
