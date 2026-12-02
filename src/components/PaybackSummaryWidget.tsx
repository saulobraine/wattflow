import React, { useEffect, useState } from "react";
import {
  TrendingUp,
  Wallet,
  CheckCircle2,
  ArrowRight,
  Sparkles,
  Gauge,
  CalendarClock,
  Package,
} from "lucide-react";
import { TransitionLink } from "./TransitionLink";
import { formatCurrency } from "../utils/currencyFormatter";
import type { PaybackAnalysisResponse } from "../domain/services/PaybackCalculatorService";

export interface PaybackSummaryWidgetProps {
  className?: string;
  initialData?: PaybackAnalysisResponse | null;
  refreshIntervalMs?: number;
}

export function PaybackSummaryWidget({
  className = "",
  initialData = null,
  refreshIntervalMs = 300000,
}: PaybackSummaryWidgetProps) {
  const [data, setData] = useState<PaybackAnalysisResponse | null>(initialData);
  const [isLoading, setIsLoading] = useState<boolean>(!initialData);

  useEffect(() => {
    if (initialData) {
      setData(initialData);
      setIsLoading(false);
    }
  }, [initialData]);

  const fetchPayback = async () => {
    try {
      const res = await fetch("/api/finance/payback");
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setData(json.data);
      }
    } catch {
      // Retém gracioso
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (initialData) return;

    fetchPayback();
    const interval = setInterval(fetchPayback, refreshIntervalMs);
    return () => clearInterval(interval);
  }, [initialData, refreshIntervalMs]);

  if (isLoading) {
    return (
      <div
        className={`animate-pulse rounded-[8px] bg-surface-container-low border border-outline-variant/30 p-space-lg lg:p-space-xl h-64 w-full ${className}`}
        role="status"
        aria-label="Carregando análise de payback e amortização solar"
      >
        <div className="flex items-center justify-between pb-space-md border-b border-outline-variant/20">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-[2px] bg-surface-container" />
            <div className="space-y-2">
              <div className="h-4 bg-surface-container rounded-[2px] w-48" />
              <div className="h-3 bg-surface-container rounded-[2px] w-32" />
            </div>
          </div>
          <div className="h-6 bg-surface-container rounded-[2px] w-36" />
        </div>
        <div className="mt-space-lg space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-space-md">
            <div className="h-24 bg-surface-container rounded-[4px]" />
            <div className="h-24 bg-surface-container rounded-[4px]" />
            <div className="h-24 bg-surface-container rounded-[4px]" />
          </div>
          <div className="h-3 bg-surface-container rounded-full w-full mt-space-md" />
        </div>
      </div>
    );
  }

  // ==============================================================
  // ESTADO NÃO CONFIGURADO (Call-to-Action)
  // ==============================================================
  if (!data || !data.isConfigured || data.totalCapexBrl <= 0) {
    return (
      <section
        role="region"
        aria-label="Módulo de Retorno sobre Investimento Solar (Não configurado)"
        className={`animate-card p-space-lg lg:p-space-xl rounded-[8px] bg-surface-container-low border border-outline-variant/30 ${className}`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-[2px] bg-primary/10 border border-primary/20 text-primary flex items-center justify-center shrink-0 mt-0.5">
              <Wallet className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h2 className="font-headline-md text-headline-md font-bold text-on-surface">
                  Retorno sobre Investimento (Payback Solar)
                </h2>
                <span className="font-label-caps text-[10px] px-2 py-0.5 rounded-[2px] bg-surface-container text-primary border border-outline-variant/30 uppercase">
                  Novo
                </span>
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant max-w-xl leading-relaxed">
                Cadastre o valor do investimento da sua estação EcoFlow e painéis solares para acompanhar o progresso diário de amortização, a data prevista de Break-Even e o lucro projetado ao longo de 10 anos.
              </p>
            </div>
          </div>

          <TransitionLink
            href="/settings"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-[2px] bg-primary-container text-on-primary-container font-body-sm text-body-sm font-semibold hover:bg-primary-fixed active:scale-95 transition-all shadow-sm shadow-primary/20 cursor-pointer shrink-0"
          >
            <span>Configurar Investimento (CAPEX)</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </TransitionLink>
        </div>
      </section>
    );
  }

  // ==============================================================
  // ESTADO CONFIGURADO COM MÉTRICAS ATIVAS
  // ==============================================================
  const pct = Math.min(100, Math.max(0, data.amortizationPercentage));
  const isBreakEven = data.isBreakEvenAchieved;
  // Rótulos de tick sem centavos (mock: "R$ 1.500"): cabe em 360px sem sobrepor.
  const tickLabel = (value: number) => formatCurrency(value).replace(/,\d{2}$/, "");

  let breakEvenDateFormatted = "Calculando...";
  if (data.actualBreakEvenDateIso) {
    const d = new Date(data.actualBreakEvenDateIso);
    breakEvenDateFormatted = d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  } else if (data.discountedPayback?.estimatedBreakEvenDateIso) {
    const d = new Date(data.discountedPayback.estimatedBreakEvenDateIso);
    breakEvenDateFormatted = d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  } else if (data.simplePayback?.estimatedBreakEvenDateIso) {
    const d = new Date(data.simplePayback.estimatedBreakEvenDateIso);
    breakEvenDateFormatted = d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  }

  const remainingYears =
    data.discountedPayback?.remainingYearsEstimate ?? data.simplePayback.remainingYearsEstimate;

  return (
    <section
      role="region"
      aria-label="Resumo do Retorno sobre Investimento Solar e Amortização do CAPEX"
      className={`animate-card w-full p-space-lg lg:p-space-xl rounded-[8px] bg-surface-container-low border border-outline-variant/30 relative overflow-hidden ${className}`}
    >
      {/* Subtle Background Ambient Glow */}
      <div className="absolute -right-20 -bottom-20 w-80 h-80 rounded-full bg-primary/5 blur-3xl pointer-events-none" />

      {/* Header Panel */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm pb-space-md border-b border-outline-variant/20 mb-space-lg">
        <div className="flex items-center gap-space-sm">
          <div className="w-8 h-8 rounded-[2px] bg-primary/10 flex items-center justify-center text-primary border border-primary/20 shrink-0">
            <TrendingUp className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-headline-md text-headline-md font-bold text-on-surface">
              Retorno sobre Investimento (Payback Solar)
            </h2>
            <span className="font-caption text-caption text-outline">
              Cálculo de amortização e projeção de Break-Even baseados em geração real
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-center">
          <div
            className={`flex items-center gap-2 px-3 py-1 rounded-[2px] bg-surface-container border ${
              isBreakEven ? "text-primary border-primary/30" : "text-on-surface-variant border-outline-variant/40"
            }`}
          >
            {isBreakEven ? (
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <span className="w-2 h-2 rounded-full bg-secondary" />
            )}
            <span className="font-label-caps text-label-caps uppercase">
              {isBreakEven ? "Status: Break-Even Atingido" : "Status: Amortização em Andamento"}
            </span>
          </div>
        </div>
      </div>

      {/* 3 Key Metric Blocks */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-space-md mb-space-xl">
        {/* CAPEX */}
        <div className="p-space-md rounded-[4px] bg-surface-container border border-outline-variant/20 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="font-label-caps text-label-caps uppercase text-outline">
              CAPEX Total do Sistema
            </span>
            <Package className="w-4 h-4 text-outline" aria-hidden="true" />
          </div>
          <span className="font-telemetry-xl text-[28px] font-bold text-on-surface">
            {formatCurrency(data.totalCapexBrl)}
          </span>
          <span className="font-caption text-caption text-outline mt-1">
            {data.daysInOperation} dias em operação
            {data.activeDaysInOperation && data.activeDaysInOperation < data.daysInOperation
              ? ` (${data.activeDaysInOperation} ativos)`
              : ""}
            {" • "}ROI: {data.accumulatedRoiPercentage.toFixed(1)}%
          </span>
        </div>

        {/* Economia Acumulada */}
        <div className="p-space-md rounded-[4px] bg-surface-container border border-primary/20 flex flex-col justify-between relative">
          <div className="flex items-center justify-between mb-2">
            <span className="font-label-caps text-label-caps uppercase text-primary">
              Economia Acumulada
            </span>
            <span className="font-label-caps text-[10px] px-1.5 py-0.5 rounded-[2px] bg-primary/10 text-primary font-bold border border-primary/30">
              {pct.toFixed(1)}% PAGO
            </span>
          </div>
          <span className="font-telemetry-xl text-[28px] font-bold text-primary">
            {formatCurrency(data.amortizedAmountBrl)}
          </span>
          <span className="font-caption text-caption text-on-surface-variant mt-1">
            {isBreakEven ? "CAPEX 100% quitado" : "Amortização acumulada por geração solar"}
          </span>
        </div>

        {/* Saldo Restante */}
        <div className="p-space-md rounded-[4px] bg-surface-container border border-outline-variant/20 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="font-label-caps text-label-caps uppercase text-outline">
              Saldo p/ Amortizar
            </span>
            <Wallet className="w-4 h-4 text-outline" aria-hidden="true" />
          </div>
          <span
            className={`font-telemetry-xl text-[28px] font-bold ${
              isBreakEven ? "text-primary" : "text-on-surface-variant"
            }`}
          >
            {formatCurrency(data.remainingBalanceBrl)}
          </span>
          <span className="font-caption text-caption text-outline mt-1">
            {isBreakEven
              ? "Lucro líquido puro ativo (Zero CAPEX)"
              : `Faltam ${(100 - pct).toFixed(1)}% para equilíbrio contábil`}
          </span>
        </div>
      </div>

      {/* Progress Rail with Milestones */}
      <div className="flex flex-col gap-2 mb-space-xl">
        <div className="flex items-center justify-between font-body-sm text-body-sm text-on-surface-variant">
          <span className="font-medium text-on-surface">Progresso da Amortização</span>
          <span className="font-telemetry-md font-bold text-primary">
            {pct.toFixed(2)}% concluído
          </span>
        </div>

        {/* Track with Segment Glow */}
        <div
          className="relative w-full h-3 rounded-full bg-surface-container-lowest overflow-hidden border border-outline-variant/30"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Progresso de amortização do CAPEX: ${pct.toFixed(1)}%`}
        >
          <div
            className="absolute top-0 bottom-0 left-0 bg-gradient-to-r from-primary-container via-primary to-primary-fixed rounded-full shadow-[0_0_12px_rgba(78,222,163,0.4)] transition-all duration-1000 ease-out"
            style={{ width: `${Math.max(2, pct)}%` }}
          />
        </div>

        {/* Ticks and Markers */}
        <div className="flex justify-between font-label-caps text-[10px] text-outline pt-1 px-1">
          <span className="flex flex-col items-center">
            <span className="w-px h-1.5 bg-outline-variant mb-0.5" />
            0% ({tickLabel(0)})
          </span>
          <span className="flex flex-col items-center">
            <span className="w-px h-1.5 bg-outline-variant mb-0.5" />
            25% ({tickLabel(data.totalCapexBrl * 0.25)})
          </span>
          <span className="flex flex-col items-center">
            <span className="w-px h-1.5 bg-outline-variant mb-0.5" />
            50% ({tickLabel(data.totalCapexBrl * 0.5)})
          </span>
          <span className="flex flex-col items-center">
            <span className="w-px h-1.5 bg-outline-variant mb-0.5" />
            75% ({tickLabel(data.totalCapexBrl * 0.75)})
          </span>
          <span className="flex flex-col items-center font-bold text-primary">
            <span className="w-px h-1.5 bg-primary mb-0.5" />
            100% Break-Even
          </span>
        </div>
      </div>

      {/* Cadence and Forecast Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-space-md pt-space-md border-t border-outline-variant/20">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-[4px] bg-surface-container flex items-center justify-center text-secondary border border-outline-variant/30 shrink-0">
            <Gauge className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-label-caps text-[10px] text-outline uppercase tracking-wider">
              Ritmo de Economia Atual
            </span>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-telemetry-lg text-telemetry-lg font-bold text-on-surface">
                {formatCurrency(data.monthlyProjectedSavingsBrl)}
              </span>
              <span className="font-body-sm text-body-sm text-outline">/ mês médio</span>
              <span className="font-telemetry-md text-on-surface-variant font-medium ml-2">
                • {formatCurrency(data.dailyAverageSavingsBrl)} / dia
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[4px] bg-surface-container flex items-center justify-center text-primary border border-outline-variant/30 shrink-0">
              <CalendarClock className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-label-caps text-[10px] text-outline uppercase tracking-wider">
                Previsão Contábil de Break-Even
              </span>
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-telemetry-lg text-telemetry-lg font-bold text-primary capitalize">
                  {isBreakEven ? "Quitado" : breakEvenDateFormatted}
                </span>
                {!isBreakEven && (
                  <span className="font-body-sm text-body-sm text-on-surface-variant">
                    (~{remainingYears} anos restantes)
                  </span>
                )}
              </div>
            </div>
          </div>

          <TransitionLink
            href="/statistics#curva-payback"
            className="hidden sm:inline-flex items-center gap-1 font-body-sm text-body-sm font-semibold text-primary hover:text-primary-fixed transition-colors shrink-0"
          >
            <span>Ver Curva</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </TransitionLink>
        </div>
      </div>

      {/* 10-Year Projection Strip */}
      <div className="mt-space-md pt-space-md border-t border-outline-variant/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-body-sm text-body-sm">
        <div className="flex items-center gap-2 text-on-surface-variant">
          <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
          <span>
            Projeção de Lucro Líquido (10 anos LiFePO4):{" "}
            <strong className="font-telemetry-md text-primary">
              {data.tenYearProjection.lifetimeNetProfitBrl >= 0
                ? `+${formatCurrency(data.tenYearProjection.lifetimeNetProfitBrl)}`
                : formatCurrency(data.tenYearProjection.lifetimeNetProfitBrl)}
            </strong>{" "}
            <span className="font-mono text-caption text-outline">
              ({data.tenYearProjection.lifetimeRoiPercentage.toFixed(0)}% ROI)
            </span>
          </span>
        </div>

        <TransitionLink
          href="/statistics#curva-payback"
          className="sm:hidden inline-flex items-center gap-1 font-body-sm text-body-sm font-semibold text-primary hover:text-primary-fixed"
        >
          <span>Ver Curva de Amortização</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </TransitionLink>
      </div>
    </section>
  );
}
