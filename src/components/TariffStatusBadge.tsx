import React, { useEffect, useState } from "react";
import { Zap, Clock, CircleDollarSign } from "lucide-react";
import { Tooltip, TooltipTrigger, TooltipContent } from "./ui/tooltip";
import { formatCurrency } from "../utils/currencyFormatter";
import type { TariffStatusDetail } from "../domain/services/TariffScheduleService";

// Pill de tarifa do cabeçalho (mock Stitch 02): rótulo + valor em telemetria mono.
function TariffPill({
  rate,
  tone = "neutral",
  className = "",
}: {
  rate: string;
  tone?: "neutral" | "peak" | "intermediate";
  className?: string;
}) {
  const valueTone =
    tone === "peak" ? "text-error" : tone === "intermediate" ? "text-secondary" : "text-on-surface";
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center gap-2 px-3 py-1.5 rounded-[2px] bg-surface-container-low border border-outline-variant/30 select-none ${className}`}
    >
      <CircleDollarSign className="w-[15px] h-[15px] text-outline shrink-0" aria-hidden="true" />
      <span className="font-label-caps text-label-caps text-on-surface-variant uppercase tracking-wider">
        Tarifa:
      </span>
      <span className={`font-telemetry-md text-telemetry-md font-semibold ${valueTone}`}>{rate}</span>
    </div>
  );
}

export interface TariffStatusBadgeProps {
  compact?: boolean;
  className?: string;
  initialData?: TariffStatusDetail | null;
}

export function TariffStatusBadge({
  compact = false,
  className = "",
  initialData = null,
}: TariffStatusBadgeProps) {
  const [data, setData] = useState<TariffStatusDetail | null>(initialData);
  const [isLoading, setIsLoading] = useState(!initialData);

  const fetchTariffStatus = async () => {
    try {
      const res = await fetch("/api/tariff/status");
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setData(json.data);
      }
    } catch {
      // Falha graciosa
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!initialData) {
      fetchTariffStatus();
    }
    const interval = setInterval(fetchTariffStatus, 300000);
    return () => clearInterval(interval);
  }, [initialData]);

  if (isLoading) {
    return (
      <div
        className={`animate-pulse rounded-full bg-slate-800/80 ${
          compact ? "h-6 w-24" : "h-7 w-48"
        } ${className}`}
        role="status"
        aria-label="Carregando status tarifário"
      />
    );
  }

  if (!data || !data.isTimeOfUseActive) {
    if (compact) return null;
    return (
      <Tooltip enabled={true}>
        <TooltipTrigger asChild>
          <TariffPill
            rate={`${data ? formatCurrency(data.currentRate, data.currencySymbol) : "--"}/kWh`}
            className={className}
          />
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <div className="text-xs space-y-1 max-w-[220px]">
            <p className="font-semibold text-slate-100">Tarifa Fixa Única</p>
            <p className="text-slate-300">
              A Tarifa Branca não está ativada. Ative nas automações para arbitrar a bateria no horário de pico.
            </p>
          </div>
        </TooltipContent>
      </Tooltip>
    );
  }

  const {
    currentPeriod,
    currentRate,
    currencySymbol,
    minutesToNextTransition,
    nextTransitionTime,
    isChargingBlocked,
    isWeekend,
    dischargeReserveLimit,
  } = data;

  // Modo Compacto (ex: Kiosk / Headers / Barra Superior)
  if (compact) {
    if (currentPeriod === "PEAK") {
      return (
        <Tooltip enabled={true}>
          <TooltipTrigger asChild>
            <div
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-rose-500/60 bg-rose-950/80 text-rose-200 text-xs font-mono font-bold shadow-md shadow-rose-950/50 animate-pulse select-none ${className}`}
            >
              <Zap className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
              <span>PONTA: {formatCurrency(currentRate, currencySymbol)}</span>
            </div>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <div className="text-xs space-y-1 max-w-[200px]">
              <p className="font-bold text-rose-300">Horário de Ponta Ativo</p>
              <p className="text-slate-200">
                Tarifa crítica ({formatCurrency(currentRate, currencySymbol)}/kWh). Bateria alimentando as cargas. Restam {minutesToNextTransition} min.
              </p>
            </div>
          </TooltipContent>
        </Tooltip>
      );
    }

    if (currentPeriod === "INTERMEDIATE") {
      return (
        <Tooltip enabled={true}>
          <TooltipTrigger asChild>
            <div
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-amber-500/50 bg-amber-950/70 text-amber-200 text-xs font-mono font-semibold select-none ${className}`}
            >
              <Clock className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              <span>INTER: {formatCurrency(currentRate, currencySymbol)}</span>
            </div>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <div className="text-xs space-y-1 max-w-[200px]">
              <p className="font-bold text-amber-300">Horário Intermediário</p>
              <p className="text-slate-200">
                Tarifa de transição ({formatCurrency(currentRate, currencySymbol)}/kWh). Mudança em {minutesToNextTransition} min.
              </p>
            </div>
          </TooltipContent>
        </Tooltip>
      );
    }

    return (
      <Tooltip enabled={true}>
        <TooltipTrigger asChild>
          <div
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-emerald-500/40 bg-emerald-950/60 text-emerald-200 text-xs font-mono font-medium select-none ${className}`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>FORA PONTA: {formatCurrency(currentRate, currencySymbol)}</span>
          </div>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <div className="text-xs space-y-1 max-w-[200px]">
            <p className="font-bold text-emerald-300">Horário Fora de Ponta</p>
            <p className="text-slate-200">
              Tarifa econômica ({formatCurrency(currentRate, currencySymbol)}/kWh). {isWeekend ? "Fim de semana (100% Fora de Ponta)." : `Próximo pico às ${nextTransitionTime}.`}
            </p>
          </div>
        </TooltipContent>
      </Tooltip>
    );
  }

  // Modo Expandido (Dashboard Principal): pill de tarifa do mock Stitch 02.
  // Detalhes do período (ponta/intermediário/econômico) permanecem no tooltip.
  const periodTone: "neutral" | "peak" | "intermediate" =
    currentPeriod === "PEAK" ? "peak" : currentPeriod === "INTERMEDIATE" ? "intermediate" : "neutral";
  const periodLabel =
    currentPeriod === "PEAK"
      ? "Horário de Ponta Ativo"
      : currentPeriod === "INTERMEDIATE"
      ? "Horário Intermediário"
      : "Fora de Ponta (Econômico)";
  const periodNote =
    currentPeriod === "PEAK"
      ? `Bateria prioritária para blindar contra a tarifa cara.${minutesToNextTransition > 0 ? ` Restam ${minutesToNextTransition} min (até ${nextTransitionTime}).` : ""}${isChargingBlocked ? " Recarga pela tomada bloqueada." : ""} Reserva: ${dischargeReserveLimit}%.`
      : currentPeriod === "INTERMEDIATE"
      ? `Faixa tarifária moderada. Próxima transição em ${minutesToNextTransition} minutos (às ${nextTransitionTime}).`
      : isWeekend
      ? "Regime de Fim de Semana (100% Fora de Ponta conforme ANEEL)."
      : `Tarifa mais baixa. Próximo horário de ponta às ${nextTransitionTime}.`;

  return (
    <Tooltip enabled={true}>
      <TooltipTrigger asChild>
        <TariffPill
          rate={`${formatCurrency(currentRate, currencySymbol)}/kWh`}
          tone={periodTone}
          className={className}
        />
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <div className="text-xs space-y-1 max-w-[220px]">
          <p className="font-semibold text-slate-100">{periodLabel}</p>
          <p className="text-slate-300">{periodNote}</p>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
