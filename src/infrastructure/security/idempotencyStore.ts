import { createHash } from "node:crypto";

/**
 * Deduplicacao de POSTs de controle por `Idempotency-Key` (SEN-06/P0-8, §7.1 do plano).
 *
 * Contrato:
 * - Header opcional `Idempotency-Key` (1..128 chars apos trim). Ausente = legado, sem dedupe.
 * - Escopo = usuario + acao (`test-control:<ACTION>` / `storm-mode:<true|false>`).
 * - Janela de retencao: 24h (linhas expiradas sao tratadas como ausentes e substituidas).
 * - Mesma chave + mesmo payload (replay): devolve status/corpo gravados, header
 *   `x-idempotency-replayed: true`, SEM segundo efeito fisico.
 * - Mesma chave + payload diferente: 409 `idempotency_key_reused` (decisao do handler).
 * - Mesma chave com execucao em andamento: 409 `idempotency_in_progress` (retryable).
 * - Persistencia em tabela (`idempotency_keys`, unique usuario+acao+chave): funciona na
 *   instancia unica atual e nao bloqueia multi-instance futuro (sem estado em memoria).
 */

export const IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const IDEMPOTENCY_KEY_MAX_LENGTH = 128;

export type IdempotencyBeginResult =
  | { kind: "execute"; recordId: string | null }
  | { kind: "replay"; status: number; body: unknown }
  | { kind: "in_progress" }
  | { kind: "mismatch" };

interface IdempotencyRow {
  id: string;
  userId: string;
  action: string;
  key: string;
  requestHash: string;
  status: string;
  responseStatus: number | null;
  responseBody: unknown;
  expiresAt: Date;
}

interface IdempotencyDelegate {
  findFirst: (args: {
    where: { userId: string; action: string; key: string };
  }) => Promise<IdempotencyRow | null>;
  create: (args: { data: Record<string, unknown> }) => Promise<IdempotencyRow>;
  update: (args: { where: { id: string }; data: Record<string, unknown> }) => Promise<unknown>;
  delete: (args: { where: { id: string } }) => Promise<unknown>;
}

function resolveIdempotencyDelegate(database: unknown): IdempotencyDelegate | null {
  const delegate = (database as { idempotencyKey?: IdempotencyDelegate } | null)?.idempotencyKey;
  if (
    delegate &&
    typeof delegate.findFirst === "function" &&
    typeof delegate.create === "function" &&
    typeof delegate.update === "function" &&
    typeof delegate.delete === "function"
  ) {
    return delegate;
  }
  return null;
}

export function normalizeIdempotencyKey(rawHeader: unknown): string | null {
  if (typeof rawHeader !== "string") return null;
  const trimmed = rawHeader.trim();
  if (trimmed.length === 0) return null;
  return trimmed;
}

export function hashIdempotencyRequest(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload ?? {})).digest("hex");
}

export async function beginIdempotencyKey(
  database: unknown,
  params: {
    userId: string;
    action: string;
    key: string;
    requestHash: string;
  }
): Promise<IdempotencyBeginResult> {
  const delegate = resolveIdempotencyDelegate(database);
  if (!delegate) {
    // Sem delegate nao ha deduplicacao possivel: executa (nunca bloqueia o fluxo legado).
    return { kind: "execute", recordId: null };
  }

  const now = new Date();
  const existing = await delegate.findFirst({
    where: { userId: params.userId, action: params.action, key: params.key },
  });

  if (existing && existing.expiresAt.getTime() > now.getTime()) {
    if (existing.requestHash !== params.requestHash) {
      return { kind: "mismatch" };
    }
    if (existing.status === "COMPLETED") {
      return {
        kind: "replay",
        status: existing.responseStatus ?? 200,
        body: existing.responseBody ?? {},
      };
    }
    return { kind: "in_progress" };
  }

  if (existing) {
    await delegate.delete({ where: { id: existing.id } }).catch(() => undefined);
  }

  try {
    const created = await delegate.create({
      data: {
        userId: params.userId,
        action: params.action,
        key: params.key,
        requestHash: params.requestHash,
        status: "PROCESSING",
        responseStatus: null,
        responseBody: null,
        expiresAt: new Date(now.getTime() + IDEMPOTENCY_WINDOW_MS),
      },
    });
    return { kind: "execute", recordId: created.id };
  } catch (createError: unknown) {
    const code = (createError as { code?: unknown })?.code;
    if (code !== "P2002") throw createError;
    // Corrida de criacao: reler e classificar como replay/em-andamento/mismatch.
    const raced = await delegate.findFirst({
      where: { userId: params.userId, action: params.action, key: params.key },
    });
    if (!raced) throw createError;
    if (raced.requestHash !== params.requestHash) return { kind: "mismatch" };
    if (raced.status === "COMPLETED") {
      return {
        kind: "replay",
        status: raced.responseStatus ?? 200,
        body: raced.responseBody ?? {},
      };
    }
    return { kind: "in_progress" };
  }
}

export async function completeIdempotencyKey(
  database: unknown,
  recordId: string | null,
  status: number,
  body: unknown
): Promise<void> {
  if (!recordId) return;
  const delegate = resolveIdempotencyDelegate(database);
  if (!delegate) return;
  await delegate.update({
    where: { id: recordId },
    data: {
      status: "COMPLETED",
      responseStatus: status,
      responseBody: body as Record<string, unknown>,
    },
  });
}

export async function releaseIdempotencyKey(
  database: unknown,
  recordId: string | null
): Promise<void> {
  if (!recordId) return;
  const delegate = resolveIdempotencyDelegate(database);
  if (!delegate) return;
  await delegate.delete({ where: { id: recordId } }).catch(() => undefined);
}
