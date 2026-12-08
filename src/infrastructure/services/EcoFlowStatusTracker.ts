/**
 * Rastreia o último handshake real com a EcoFlow Open API (latência, resultado e
 * quota restante quando o provedor expõe headers de rate-limit).
 * Sem medição ainda -> getStatus() === null (nada é inventado).
 */
export interface EcoFlowHandshakeStatus {
  status: "ok" | "error";
  latencyMs: number | null;
  checkedAt: string;
  quotaRemaining: number | null;
  message: string | null;
}

class EcoFlowStatusTracker {
  private lastStatus: EcoFlowHandshakeStatus | null = null;

  public recordSuccess(latencyMs: number, quotaRemaining: number | null): void {
    this.lastStatus = {
      status: "ok",
      latencyMs: Math.max(0, Math.round(latencyMs)),
      checkedAt: new Date().toISOString(),
      quotaRemaining,
      message: null,
    };
  }

  public recordFailure(message: string, latencyMs: number | null = null): void {
    this.lastStatus = {
      status: "error",
      latencyMs: latencyMs === null ? null : Math.max(0, Math.round(latencyMs)),
      checkedAt: new Date().toISOString(),
      quotaRemaining: null,
      message: message.slice(0, 300),
    };
  }

  public getStatus(): EcoFlowHandshakeStatus | null {
    return this.lastStatus ? { ...this.lastStatus } : null;
  }

  public resetForTests(): void {
    this.lastStatus = null;
  }
}

export const ecoFlowStatusTracker = new EcoFlowStatusTracker();