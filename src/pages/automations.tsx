import React, { useEffect, useRef, useState, FormEvent } from "react";
import { Layout } from "../components/Layout";
import { toast } from "../hooks/use-toast";
import { formatSolarTime } from "../components/WeatherWidget";
import {
  Sliders,
  Zap,
  ArrowLeftRight,
  CloudLightning,
  CloudRain,
  Sun,
  SunMedium,
  Clock,
  Moon,
  RotateCcw,
  Save,
  Loader2,
} from "lucide-react";

type Tone = "primary" | "secondary" | "tertiary" | "error";

/* Slider recessado com thumb circular (radius/track conforme mock Stitch).
   ponytail: thumb só via CSS vendor-prefixed; troque por componente se precisar de acessibilidade extra. */
const RANGE_BASE =
  "w-full h-2 rounded-[4px] appearance-none cursor-pointer bg-surface-container-lowest " +
  "[&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 " +
  "[&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-0 [&::-webkit-slider-thumb]:-mt-1 " +
  "[&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0";

const RANGE_THUMB: Record<Tone, string> = {
  primary:
    "[&::-webkit-slider-thumb]:bg-primary [&::-moz-range-thumb]:bg-primary",
  secondary:
    "[&::-webkit-slider-thumb]:bg-secondary [&::-moz-range-thumb]:bg-secondary",
  tertiary:
    "[&::-webkit-slider-thumb]:bg-tertiary [&::-moz-range-thumb]:bg-tertiary",
  error: "[&::-webkit-slider-thumb]:bg-error [&::-moz-range-thumb]:bg-error",
};

const rangeClass = (tone: Tone) => `${RANGE_BASE} ${RANGE_THUMB[tone]}`;

function Toggle({
  checked,
  onChange,
  label,
  small = false,
  tone = "primary",
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  small?: boolean;
  tone?: "primary" | "tertiary";
}) {
  return (
    <label className="inline-flex items-center cursor-pointer shrink-0 select-none">
      <input
        type="checkbox"
        className="sr-only peer"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={label}
      />
      <span
        className={`relative block rounded-full transition-colors bg-surface-container-highest after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:rounded-full after:bg-on-surface after:transition-all peer-checked:after:translate-x-5 ${
          small ? "w-10 h-5 after:h-4 after:w-4" : "w-11 h-6 after:h-5 after:w-5"
        } ${
          tone === "tertiary"
            ? "peer-checked:bg-tertiary-container"
            : "peer-checked:bg-primary-container peer-checked:after:bg-on-primary-container"
        }`}
      />
    </label>
  );
}

function ToggleRow({
  icon,
  title,
  description,
  checked,
  onChange,
  label,
  tone = "primary",
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  tone?: "primary" | "tertiary";
}) {
  return (
    <div className="rounded-[4px] bg-surface-container-low p-space-md flex items-center justify-between gap-space-md">
      <div className="flex items-center gap-space-sm min-w-0">
        <span className="shrink-0">{icon}</span>
        <div className="flex flex-col min-w-0">
          <span className="font-body-md text-body-md font-medium text-on-surface">{title}</span>
          <span className="font-caption text-caption text-on-surface-variant">{description}</span>
        </div>
      </div>
      <Toggle checked={checked} onChange={onChange} label={label} small tone={tone} />
    </div>
  );
}

export default function AutomationsPage() {
  // 1. Limiares de Comutação ATS (Histerese)
  const [turnOnThreshold, setTurnOnThreshold] = useState(90);
  const [turnOffThreshold, setTurnOffThreshold] = useState(30);
  const [isAutomationActive, setIsAutomationActive] = useState(true);

  // 2. Modo No-Break Preventivo & Defesa Meteorológica (Auto-Storm)
  const [isAutoStormActive, setIsAutoStormActive] = useState(false);
  const [autoStormReserveThreshold, setAutoStormReserveThreshold] = useState(85);
  const [autoStormRainThresholdMm, setAutoStormRainThresholdMm] = useState(20.0);
  const [autoStormPrechargeAc, setAutoStormPrechargeAc] = useState(true);
  const [isStormAlertActive, setIsStormAlertActive] = useState(false);
  const [lastStormAlertDescription, setLastStormAlertDescription] = useState<string | null>(null);

  // 3. Solar Smart Charging (Modulação de Recarga AC)
  const [isSmartChargingActive, setIsSmartChargingActive] = useState(false);
  const [minAcChargingWatts, setMinAcChargingWatts] = useState(200);
  const [maxAcChargingWatts, setMaxAcChargingWatts] = useState(1200);
  const [chargeOnlyOffPeak, setChargeOnlyOffPeak] = useState(true);
  const [cloudyPrechargeActive, setCloudyPrechargeActive] = useState(true);

  // 4. Arbitragem de Tarifa Branca (Time-of-Use ANEEL)
  const [isTimeOfUseActive, setIsTimeOfUseActive] = useState(false);
  const [timeOfUseWeekdaysOnly, setTimeOfUseWeekdaysOnly] = useState(true);
  const [peakStartTime, setPeakStartTime] = useState("17:30");
  const [peakEndTime, setPeakEndTime] = useState("20:30");
  const [intermediateStartTime, setIntermediateStartTime] = useState("16:30");
  const [intermediateEndTime, setIntermediateEndTime] = useState("21:30");
  const [peakDischargeReserveLimit, setPeakDischargeReserveLimit] = useState(20);
  const [blockAcChargingDuringPeak, setBlockAcChargingDuringPeak] = useState(true);
  const [peakTariffPerKwh, setPeakTariffPerKwh] = useState(1.85);
  const [currencySymbol, setCurrencySymbol] = useState("R$");

  // 5. Operação Solar Diurna & Histerese Adaptativa
  const [isDaylightOnlyActive, setIsDaylightOnlyActive] = useState(false);
  const [isAdaptiveHysteresisActive, setIsAdaptiveHysteresisActive] = useState(false);
  const [minAdaptiveThreshold, setMinAdaptiveThreshold] = useState(20);
  const [maxAdaptiveThreshold, setMaxAdaptiveThreshold] = useState(50);
  // Janela anti-chattering (persistida em UserConfiguration.hysteresisWindowMinutes)
  const [hysteresisWindowMin, setHysteresisWindowMin] = useState(12);
  const [solarTimes, setSolarTimes] = useState<{
    sunrise: string | null;
    sunset: string | null;
    isDaylight: boolean;
  } | null>(null);
  const [solarProjection, setSolarProjection] = useState<{
    estimatedDailyGenerationKwh: number | null;
    peakSunHours: number | null;
    irradianceKwhM2: number | null;
  } | null>(null);

  // Estados de Controle & Feedback
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const hasUserEditedAtsRef = useRef(false);

  const showFormFeedback = (next: { type: "success" | "error"; message: string }) => {
    toast({
      title: next.type === "success" ? "Automações Salvas" : "Erro nas Automações",
      description: next.message,
      variant: next.type === "success" ? "success" : "destructive",
    });
  };

  useEffect(() => {
    let isMounted = true;

    async function loadConfigurations() {
      try {
        const [autoRes, settingsRes] = await Promise.all([
          fetch("/api/automations", { cache: "no-store" }),
          fetch("/api/settings", { cache: "no-store" }),
        ]);

        if (autoRes.ok) {
          const autoJson = await autoRes.json().catch(() => null);
          if (isMounted && autoJson?.success && autoJson.data) {
            if (!hasUserEditedAtsRef.current) {
              setTurnOnThreshold(autoJson.data.turnOnThreshold ?? 90);
              setTurnOffThreshold(autoJson.data.turnOffThreshold ?? 30);
              setIsAutomationActive(autoJson.data.isAutomationActive ?? true);
            }
          }
        }

        if (settingsRes.ok) {
          const settingsJson = await settingsRes.json().catch(() => null);
          if (isMounted && settingsJson?.success && settingsJson.data) {
            const s = settingsJson.data;
            setIsAutoStormActive(s.isAutoStormActive ?? false);
            setAutoStormReserveThreshold(s.autoStormReserveThreshold ?? 85);
            setAutoStormRainThresholdMm(s.autoStormRainThresholdMm ?? 20.0);
            setAutoStormPrechargeAc(s.autoStormPrechargeAc ?? true);
            setIsStormAlertActive(s.isStormAlertActive ?? false);
            setLastStormAlertDescription(s.lastStormAlertDescription ?? null);

            setIsSmartChargingActive(Boolean(s.isSmartChargingActive));
            setMinAcChargingWatts(s.minAcChargingWatts ?? 200);
            setMaxAcChargingWatts(s.maxAcChargingWatts ?? 1200);
            setChargeOnlyOffPeak(s.chargeOnlyOffPeak ?? true);
            setCloudyPrechargeActive(s.cloudyPrechargeActive ?? true);

            setIsTimeOfUseActive(s.isTimeOfUseActive ?? s.isDynamicTariffActive ?? false);
            setTimeOfUseWeekdaysOnly(s.timeOfUseWeekdaysOnly ?? true);
            setPeakStartTime(s.peakStartTime || "17:30");
            setPeakEndTime(s.peakEndTime || "20:30");
            setIntermediateStartTime(s.intermediateStartTime || "16:30");
            setIntermediateEndTime(s.intermediateEndTime || "21:30");
            setPeakDischargeReserveLimit(s.peakDischargeReserveLimit ?? s.peakReserveThreshold ?? 20);
            setBlockAcChargingDuringPeak(s.blockAcChargingDuringPeak ?? true);
            setPeakTariffPerKwh(s.peakTariffPerKwh ?? 1.85);
            setCurrencySymbol(s.currencySymbol ?? "R$");

            setIsDaylightOnlyActive(Boolean(s.isDaylightOnlyActive));
            setIsAdaptiveHysteresisActive(s.isAdaptiveHysteresisActive ?? false);
            setMinAdaptiveThreshold(s.minAdaptiveThreshold ?? 20);
            setMaxAdaptiveThreshold(Math.max(30, s.maxAdaptiveThreshold ?? 50));
            setHysteresisWindowMin(s.hysteresisWindowMinutes ?? 12);
          }
        }
      } catch (err) {
        console.error("Erro ao carregar regras de automação:", err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    async function loadWeatherForecast() {
      try {
        const weatherRes = await fetch("/api/weather/forecast", { cache: "no-store" });
        if (!weatherRes.ok) return;
        const weatherJson = await weatherRes.json().catch(() => null);
        if (isMounted && weatherJson?.success && weatherJson.data) {
          setSolarTimes({
            sunrise: weatherJson.data.sunrise || weatherJson.data.solarForecast?.sunrise || null,
            sunset: weatherJson.data.sunset || weatherJson.data.solarForecast?.sunset || null,
            isDaylight: Boolean(weatherJson.data.isDaylight ?? weatherJson.data.solarForecast?.isDaylight ?? true),
          });
          setSolarProjection({
            estimatedDailyGenerationKwh: weatherJson.data.estimatedDailyGenerationKwh ?? null,
            peakSunHours: weatherJson.data.peakSunHours ?? null,
            irradianceKwhM2: weatherJson.data.irradianceKwhM2 ?? null,
          });
        }
      } catch {
        // Fallback silencioso
      }
    }

    loadConfigurations();
    loadWeatherForecast();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleUpperThresholdChange = (newValue: number) => {
    hasUserEditedAtsRef.current = true;
    const clampedUpper = Math.max(50, Math.min(100, newValue));
    if (clampedUpper <= turnOffThreshold) {
      setTurnOffThreshold(Math.max(10, clampedUpper - 1));
    }
    setTurnOnThreshold(clampedUpper);
  };

  const handleLowerThresholdChange = (newValue: number) => {
    hasUserEditedAtsRef.current = true;
    const clampedLower = Math.max(10, Math.min(60, newValue));
    if (clampedLower >= turnOnThreshold) {
      setTurnOnThreshold(Math.min(100, clampedLower + 1));
    }
    setTurnOffThreshold(clampedLower);
  };

  const handleRestoreDefaults = () => {
    hasUserEditedAtsRef.current = true;
    setTurnOnThreshold(90);
    setTurnOffThreshold(30);
    setIsAutomationActive(true);

    setIsAutoStormActive(false);
    setAutoStormReserveThreshold(85);
    setAutoStormRainThresholdMm(20.0);
    setAutoStormPrechargeAc(true);

    setIsSmartChargingActive(false);
    setMinAcChargingWatts(200);
    setMaxAcChargingWatts(1200);
    setChargeOnlyOffPeak(true);
    setCloudyPrechargeActive(true);

    setIsTimeOfUseActive(false);
    setTimeOfUseWeekdaysOnly(true);
    setPeakStartTime("17:30");
    setPeakEndTime("20:30");
    setIntermediateStartTime("16:30");
    setIntermediateEndTime("21:30");
    setPeakDischargeReserveLimit(20);
    setBlockAcChargingDuringPeak(true);
    setPeakTariffPerKwh(1.85);
    setCurrencySymbol("R$");

    setIsDaylightOnlyActive(false);
    setIsAdaptiveHysteresisActive(false);
    setMinAdaptiveThreshold(20);
    setMaxAdaptiveThreshold(50);
    setHysteresisWindowMin(12);

    toast({
      title: "Padrões Restaurados",
      description: "Parâmetros de automação restaurados para o padrão de fábrica.",
      variant: "success",
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);

    if (turnOffThreshold >= turnOnThreshold) {
      showFormFeedback({
        type: "error",
        message: "O limite mínimo de bateria deve ser pelo menos 1% menor que o limite máximo.",
      });
      setIsSaving(false);
      return;
    }

    try {
      // 1. Salva Limiares da ATS em /api/automations
      const autoRes = await fetch("/api/automations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          turnOnThreshold,
          turnOffThreshold,
          isAutomationActive,
          hysteresisWindowMinutes: Number(hysteresisWindowMin),
        }),
      });

      const autoJson = await autoRes.json().catch(() => ({}));
      if (!autoRes.ok || !autoJson.success) {
        showFormFeedback({
          type: "error",
          message: autoJson.message || `Erro ao salvar limites ATS (HTTP ${autoRes.status}).`,
        });
        setIsSaving(false);
        return;
      }

      // 2. Salva Regras de Automação em /api/settings
      const settingsRes = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isAutoStormActive,
          autoStormReserveThreshold: Number(autoStormReserveThreshold),
          autoStormRainThresholdMm: Number(autoStormRainThresholdMm),
          autoStormPrechargeAc,

          isSmartChargingActive,
          minAcChargingWatts: Number(minAcChargingWatts),
          maxAcChargingWatts: Number(maxAcChargingWatts),
          chargeOnlyOffPeak,
          cloudyPrechargeActive,

          isTimeOfUseActive,
          isDynamicTariffActive: isTimeOfUseActive,
          timeOfUseWeekdaysOnly,
          peakStartTime,
          peakEndTime,
          intermediateStartTime: intermediateStartTime || null,
          intermediateEndTime: intermediateEndTime || null,
          peakDischargeReserveLimit: Number(peakDischargeReserveLimit),
          peakReserveThreshold: Number(peakDischargeReserveLimit),
          blockAcChargingDuringPeak,

          isDaylightOnlyActive,
          isAdaptiveHysteresisActive,
          minAdaptiveThreshold: Number(minAdaptiveThreshold),
          maxAdaptiveThreshold: Number(maxAdaptiveThreshold),
        }),
      });

      const settingsJson = await settingsRes.json().catch(() => ({}));
      if (!settingsRes.ok || !settingsJson.success) {
        showFormFeedback({
          type: "error",
          message: settingsJson.message || "Erro ao salvar regras avançadas de automação.",
        });
        setIsSaving(false);
        return;
      }

      showFormFeedback({
        type: "success",
        message: "Regras de automação, Auto-Storm, Smart Charging e Tarifa Branca salvas com sucesso!",
      });
    } catch (err) {
      console.error("Erro ao salvar regras:", err);
      showFormFeedback({ type: "error", message: "Falha de comunicação com o servidor." });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Layout>
      <div className="flex flex-col w-full -mt-4 sm:-mt-6 pt-space-xl pb-space-xl">
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-space-xl">
          {/* ============================================================ */}
          {/* Cabeçalho da página + Banner Introdutório */}
          {/* ============================================================ */}
          <section className="flex flex-col gap-space-lg">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md">
              <div className="flex flex-col gap-space-xs">
                <div className="flex flex-wrap items-center gap-space-sm">
                  <h1 className="font-headline-xl text-headline-xl text-on-surface tracking-tight">
                    Gatilhos &amp; Regras de Automação
                  </h1>
                  <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-primary/10 text-primary">
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
                    </span>
                    <span className="font-label-caps text-label-caps uppercase">Loop 24/7 Ativo</span>
                  </div>
                </div>
                <p className="font-body-md text-body-md text-on-surface-variant">
                  Orquestração determinística de relés ATS, inversor EcoFlow Power Ocean e telemetria meteorológica.
                </p>
              </div>
              <div className="flex items-center gap-space-sm shrink-0">
                <button
                  type="button"
                  onClick={handleRestoreDefaults}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-[4px] bg-surface-container-high hover:bg-surface-bright text-on-surface font-body-sm text-body-sm font-medium transition-colors shadow-sm cursor-pointer"
                >
                  <RotateCcw className="w-[18px] h-[18px] text-on-surface-variant" aria-hidden="true" />
                  <span>Restaurar Padrões</span>
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-[4px] bg-primary-container hover:bg-primary text-on-primary-container font-body-sm text-body-sm font-semibold transition-colors shadow-md cursor-pointer disabled:opacity-60"
                >
                  {isSaving ? (
                    <Loader2 className="w-[18px] h-[18px] animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="w-[18px] h-[18px]" aria-hidden="true" />
                  )}
                  <span>{isSaving ? "Salvando..." : "Salvar Alterações"}</span>
                </button>
              </div>
            </div>

            {/* Banner Introdutório */}
            <div className="relative overflow-hidden rounded-[8px] bg-surface-container p-space-lg shadow-md">
              <div className="absolute inset-0 bg-gradient-to-r from-primary/10 via-transparent to-tertiary/5 pointer-events-none" />
              <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-space-lg">
                <div className="flex items-start gap-space-md max-w-3xl">
                  <div className="w-11 h-11 rounded-[4px] bg-primary/15 text-primary flex items-center justify-center shrink-0">
                    <Zap className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <div className="flex flex-col gap-space-xs min-w-0">
                    <div className="flex items-center gap-space-sm flex-wrap">
                      <span className="font-label-caps text-label-caps text-primary uppercase">
                        Motor de Decisão em Tempo Real
                      </span>
                      <span className="font-telemetry-md text-telemetry-md text-outline">•</span>
                      <span className="font-telemetry-md text-telemetry-md text-on-surface-variant">Ciclo 250ms</span>
                    </div>
                    <h2 className="font-headline-md text-headline-md text-on-surface">
                      Comutação Automática Inteligente (EcoFlow + ATS)
                    </h2>
                    <p className="font-body-md text-body-md text-on-surface-variant leading-relaxed">
                      O loop contínuo 24/7 monitora telemetria de barramento, estado de carga (SOC) da bateria, curva de
                      geração solar fotovoltaica e API meteorológica para executar chaveamento automático sem interrupção de
                      carga crítica.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-space-md bg-surface-container-lowest/80 rounded-[4px] px-space-md py-space-sm shrink-0">
                  <div className="flex flex-col">
                    <span className="font-label-caps text-label-caps text-outline uppercase">Latência ATS</span>
                    <span className="font-telemetry-lg text-telemetry-lg text-primary">
                      14 <span className="font-body-sm text-body-sm text-on-surface-variant">ms</span>
                    </span>
                  </div>
                  <svg
                    className="w-28 h-10 text-primary"
                    fill="none"
                    viewBox="0 0 120 40"
                    xmlns="http://www.w3.org/2000/svg"
                    aria-hidden="true"
                  >
                    <path
                      d="M2 28 L18 28 L24 12 L30 34 L36 20 L42 20 L54 20 L60 8 L66 32 L72 20 L92 20 L98 14 L104 26 L110 20 L118 20"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                    />
                  </svg>
                </div>
              </div>
            </div>
          </section>

          {/* ============================================================ */}
          {/* 1. Limiares de Comutação ATS (Histerese SOC) */}
          {/* ============================================================ */}
          <section className="rounded-[8px] bg-surface-container p-space-lg shadow-md flex flex-col gap-space-lg">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-md">
              <div className="flex items-center gap-space-md">
                <div className="w-9 h-9 rounded-[4px] bg-surface-container-high text-primary flex items-center justify-center shrink-0">
                  <ArrowLeftRight className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="flex flex-col">
                  <span className="font-label-caps text-label-caps text-outline uppercase">
                    Módulo 01 • Chaveamento de Carga
                  </span>
                  <h3 className="font-headline-lg text-headline-lg text-on-surface">1. Limiares de Comutação ATS (SOC)</h3>
                </div>
              </div>
              <div className="inline-flex items-center gap-space-sm bg-surface-container-lowest px-3 py-2 rounded-[4px]">
                <span className="font-body-sm text-body-sm font-medium text-on-surface">
                  Disjuntor Geral da Automação (Loop 24/7 Ativo)
                </span>
                <Toggle
                  checked={isAutomationActive}
                  onChange={setIsAutomationActive}
                  label="Disjuntor Geral da Automação"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-space-lg">
              {/* Sub-card Esquerdo: Ligar Saída AC (ATS -> Solar) */}
              <div className="rounded-[8px] bg-surface-container-low p-space-lg flex flex-col gap-space-md">
                <div className="flex items-start justify-between gap-space-sm">
                  <div className="flex flex-col gap-space-xs">
                    <div className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-primary" />
                      <span className="font-label-caps text-label-caps text-primary uppercase">Modo Ilha / Solar</span>
                    </div>
                    <h4 className="font-headline-md text-headline-md text-on-surface">Ligar Saída AC (ATS -&gt; Solar)</h4>
                  </div>
                  <div className="px-3 py-1 rounded-[4px] bg-primary/15 text-primary font-telemetry-xl text-telemetry-xl tabular-nums">
                    {turnOnThreshold}
                    <span className="font-telemetry-md text-telemetry-md ml-0.5">%</span>
                  </div>
                </div>
                <div className="flex flex-col gap-space-xs">
                  <input
                    type="range"
                    min={50}
                    max={100}
                    value={turnOnThreshold}
                    onChange={(e) => handleUpperThresholdChange(Number(e.target.value))}
                    aria-label="Limiar de ligar saída AC"
                    className={rangeClass("primary")}
                  />
                  <div className="flex justify-between font-telemetry-md text-telemetry-md text-outline tabular-nums">
                    <span>50%</span>
                    <span>65%</span>
                    <span>75%</span>
                    <span>85%</span>
                    <span>100%</span>
                  </div>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">
                  Condição de retorno ao modo Ilha/Solar: quando o banco de baterias atingir este limiar de carga, a ATS
                  comuta as cargas críticas da rede pública para o inversor EcoFlow.
                </p>
              </div>

              {/* Sub-card Direito: Desligar Saída AC (ATS -> Rede) */}
              <div className="rounded-[8px] bg-surface-container-low p-space-lg flex flex-col gap-space-md">
                <div className="flex items-start justify-between gap-space-sm">
                  <div className="flex flex-col gap-space-xs">
                    <div className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-error" />
                      <span className="font-label-caps text-label-caps text-error uppercase">Bypass / Rede Pública</span>
                    </div>
                    <h4 className="font-headline-md text-headline-md text-on-surface">Desligar Saída AC (ATS -&gt; Rede)</h4>
                  </div>
                  <div className="px-3 py-1 rounded-[4px] bg-error/15 text-error font-telemetry-xl text-telemetry-xl tabular-nums">
                    {turnOffThreshold}
                    <span className="font-telemetry-md text-telemetry-md ml-0.5">%</span>
                  </div>
                </div>
                <div className="flex flex-col gap-space-xs">
                  <input
                    type="range"
                    min={10}
                    max={60}
                    value={turnOffThreshold}
                    onChange={(e) => handleLowerThresholdChange(Number(e.target.value))}
                    aria-label="Limiar de desligar saída AC"
                    className={rangeClass("error")}
                  />
                  <div className="flex justify-between font-telemetry-md text-telemetry-md text-outline tabular-nums">
                    <span>10%</span>
                    <span>25%</span>
                    <span>40%</span>
                    <span>50%</span>
                    <span>60%</span>
                  </div>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">
                  Condição de transferência para Bypass/Rede Pública: preserva a saúde das células LiFePO4 e garante reserva
                  estratégica de autonomia em caso de apagão.
                </p>
              </div>
            </div>
          </section>

          {/* ============================================================ */}
          {/* Grid 2 Colunas para Cards 2 e 3 */}
          {/* ============================================================ */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-space-lg">
            {/* 2. Auto-Storm (Previsão de Tempestades & Modo No-Break) */}
            <section className="rounded-[8px] bg-surface-container p-space-lg shadow-md flex flex-col gap-space-lg">
              <div className="flex items-start justify-between gap-space-md">
                <div className="flex items-center gap-space-md">
                  <div className="w-9 h-9 rounded-[4px] bg-secondary/15 text-secondary flex items-center justify-center shrink-0">
                    <CloudLightning className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="flex flex-col">
                    <span className="font-label-caps text-label-caps text-outline uppercase">
                      Módulo 02 • Defesa Climática
                    </span>
                    <h3 className="font-headline-lg text-headline-lg text-on-surface">
                      2. Modo No-Break Preventivo &amp; Defesa Meteorológica (Auto-Storm)
                    </h3>
                  </div>
                </div>
                <Toggle checked={isAutoStormActive} onChange={setIsAutoStormActive} label="Auto-Storm" />
              </div>

              {isStormAlertActive && (
                <div className="rounded-[4px] bg-secondary/10 border border-secondary/30 text-secondary font-caption text-caption flex items-center gap-2 p-space-sm">
                  <CloudRain className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    <strong>Alerta de Tempestade Ativo:</strong>{" "}
                    {lastStormAlertDescription || "Previsão de tempestade iminente. Reserva de segurança acionada."}
                  </span>
                </div>
              )}

              <div className="flex flex-col gap-space-md">
                <div className="rounded-[4px] bg-surface-container-low p-space-md flex flex-col gap-space-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-body-md text-body-md font-medium text-on-surface">
                      Reserva de SOC em Tempestade
                    </span>
                    <span className="font-telemetry-lg text-telemetry-lg text-secondary tabular-nums">
                      {autoStormReserveThreshold}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={100}
                    value={autoStormReserveThreshold}
                    onChange={(e) => setAutoStormReserveThreshold(Number(e.target.value))}
                    aria-label="Reserva de SOC em tempestade"
                    className={rangeClass("secondary")}
                  />
                  <div className="flex items-center justify-between font-caption text-caption text-on-surface-variant">
                    <span>Eleva o piso de descarga automaticamente sob alerta</span>
                    <span className="text-secondary font-label-caps text-label-caps">Alerta Preventivo</span>
                  </div>
                </div>

                <div className="rounded-[4px] bg-surface-container-low p-space-md flex flex-col gap-space-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-body-md text-body-md font-medium text-on-surface">
                      Gatilho de Chuva Prevista
                    </span>
                    <span className="font-telemetry-lg text-telemetry-lg text-tertiary tabular-nums">
                      {autoStormRainThresholdMm} mm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={100}
                    step={5}
                    value={autoStormRainThresholdMm}
                    onChange={(e) => setAutoStormRainThresholdMm(Number(e.target.value))}
                    aria-label="Gatilho de chuva prevista"
                    className={rangeClass("tertiary")}
                  />
                  <div className="flex items-center justify-between font-caption text-caption text-on-surface-variant">
                    <span>Precipitação acumulada nas próximas 6h (Open-Meteo)</span>
                    <span className="text-tertiary font-label-caps text-label-caps">Sensor API</span>
                  </div>
                </div>
              </div>
            </section>

            {/* 3. Solar Smart Charging (Modulação de Recarga AC) */}
            <section className="rounded-[8px] bg-surface-container p-space-lg shadow-md flex flex-col gap-space-lg">
              <div className="flex items-start justify-between gap-space-md">
                <div className="flex items-center gap-space-md">
                  <div className="w-9 h-9 rounded-[4px] bg-primary/15 text-primary flex items-center justify-center shrink-0">
                    <SunMedium className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="flex flex-col">
                    <span className="font-label-caps text-label-caps text-outline uppercase">
                      Módulo 03 • Modulação MPPT &amp; AC
                    </span>
                    <h3 className="font-headline-lg text-headline-lg text-on-surface">
                      3. Solar Smart Charging &amp; Modulação de Recarga AC
                    </h3>
                  </div>
                </div>
                <Toggle checked={isSmartChargingActive} onChange={setIsSmartChargingActive} label="Solar Smart Charging" />
              </div>

              <div className="flex flex-col gap-space-md">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-md">
                  <div className="rounded-[4px] bg-surface-container-low p-space-md flex flex-col gap-space-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-label-caps text-label-caps text-outline uppercase">Potência Mínima AC</span>
                      <span className="font-telemetry-lg text-telemetry-lg text-primary tabular-nums">
                        {minAcChargingWatts} W
                      </span>
                    </div>
                    <input
                      type="range"
                      min={100}
                      max={600}
                      step={50}
                      value={minAcChargingWatts}
                      onChange={(e) => setMinAcChargingWatts(Number(e.target.value))}
                      aria-label="Potência mínima de recarga AC"
                      className={rangeClass("primary")}
                    />
                  </div>
                  <div className="rounded-[4px] bg-surface-container-low p-space-md flex flex-col gap-space-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-label-caps text-label-caps text-outline uppercase">Potência Máxima AC</span>
                      <span className="font-telemetry-lg text-telemetry-lg text-primary tabular-nums">
                        {maxAcChargingWatts} W
                      </span>
                    </div>
                    <input
                      type="range"
                      min={600}
                      max={2400}
                      step={100}
                      value={maxAcChargingWatts}
                      onChange={(e) => setMaxAcChargingWatts(Number(e.target.value))}
                      aria-label="Potência máxima de recarga AC"
                      className={rangeClass("primary")}
                    />
                  </div>
                </div>

                <ToggleRow
                  icon={<CloudRain className="w-5 h-5 text-tertiary" aria-hidden="true" />}
                  title="Pré-recarga em dias nublados"
                  description="Injeta carga AC gradual quando a irradiância prevista for < 35%"
                  checked={cloudyPrechargeActive}
                  onChange={setCloudyPrechargeActive}
                  label="Pré-recarga em dias nublados"
                  tone="tertiary"
                />
              </div>
            </section>
          </div>

          {/* ============================================================ */}
          {/* Grid 2 Colunas para Cards 4 e 5 */}
          {/* ============================================================ */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-space-lg">
            {/* 4. Arbitragem de Tarifa Branca (Time-of-Use ANEEL) */}
            <section className="rounded-[8px] bg-surface-container p-space-lg shadow-md flex flex-col gap-space-lg">
              <div className="flex items-start justify-between gap-space-md">
                <div className="flex items-center gap-space-md">
                  <div className="w-9 h-9 rounded-[4px] bg-secondary/15 text-secondary flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="flex flex-col">
                    <span className="font-label-caps text-label-caps text-outline uppercase">
                      Módulo 04 • Economia Tarifária
                    </span>
                    <h3 className="font-headline-lg text-headline-lg text-on-surface">
                      4. Arbitragem de Tarifa Branca (Time-of-Use ANEEL)
                    </h3>
                  </div>
                </div>
                <Toggle checked={isTimeOfUseActive} onChange={setIsTimeOfUseActive} label="Arbitragem de Tarifa Branca" />
              </div>

              <div className="flex flex-col gap-space-md">
                <div className="rounded-[4px] bg-surface-container-low p-space-md flex flex-col gap-space-sm">
                  <span className="font-label-caps text-label-caps text-outline uppercase">Janela de Horário de Ponta</span>
                  <div className="grid grid-cols-2 gap-space-md">
                    <div className="flex flex-col gap-space-xs">
                      <label
                        className="font-caption text-caption text-on-surface-variant"
                        htmlFor="tou-start"
                      >
                        Início da Ponta
                      </label>
                      <input
                        id="tou-start"
                        type="time"
                        value={peakStartTime}
                        onChange={(e) => setPeakStartTime(e.target.value)}
                        className="w-full rounded-[4px] bg-surface-container-lowest px-3 py-2 font-telemetry-md text-telemetry-md text-on-surface focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-col gap-space-xs">
                      <label className="font-caption text-caption text-on-surface-variant" htmlFor="tou-end">
                        Fim da Ponta
                      </label>
                      <input
                        id="tou-end"
                        type="time"
                        value={peakEndTime}
                        onChange={(e) => setPeakEndTime(e.target.value)}
                        className="w-full rounded-[4px] bg-surface-container-lowest px-3 py-2 font-telemetry-md text-telemetry-md text-on-surface focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="rounded-[4px] bg-surface-container-low p-space-md flex flex-col gap-space-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-body-md text-body-md font-medium text-on-surface">
                      Piso Reservado (SOC Mínimo na Ponta)
                    </span>
                    <span className="font-telemetry-lg text-telemetry-lg text-secondary tabular-nums">
                      {peakDischargeReserveLimit}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={60}
                    step={5}
                    value={peakDischargeReserveLimit}
                    onChange={(e) => setPeakDischargeReserveLimit(Number(e.target.value))}
                    aria-label="Piso reservado de SOC na ponta"
                    className={rangeClass("secondary")}
                  />
                  <span className="font-caption text-caption text-on-surface-variant">
                    Bloqueia consumo da rede pública durante a janela de ponta enquanto SOC &gt; piso reservado.
                  </span>
                </div>
              </div>
            </section>

            {/* 5. Operação Solar Diurna & Histerese Adaptativa */}
            <section className="rounded-[8px] bg-surface-container p-space-lg shadow-md flex flex-col gap-space-lg">
              <div className="flex items-start justify-between gap-space-md">
                <div className="flex items-center gap-space-md">
                  <div className="w-9 h-9 rounded-[4px] bg-tertiary/15 text-tertiary flex items-center justify-center shrink-0">
                    <Sliders className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="flex flex-col">
                    <span className="font-label-caps text-label-caps text-outline uppercase">
                      Módulo 05 • Estabilidade de Relé
                    </span>
                    <h3 className="font-headline-lg text-headline-lg text-on-surface">
                      5. Operação Solar Diurna &amp; Histerese Adaptativa
                    </h3>
                  </div>
                </div>
                <Toggle
                  checked={isAdaptiveHysteresisActive}
                  onChange={setIsAdaptiveHysteresisActive}
                  label="Histerese Adaptativa"
                />
              </div>

              <div className="flex flex-col gap-space-md">
                <ToggleRow
                  icon={<Moon className="w-5 h-5 text-tertiary" aria-hidden="true" />}
                  title="Standby Noturno"
                  description="Desenergiza inversor auxiliar após 23:00 se carga < 150 W"
                  checked={isDaylightOnlyActive}
                  onChange={setIsDaylightOnlyActive}
                  label="Standby Noturno"
                  tone="tertiary"
                />

                <div className="rounded-[4px] bg-surface-container-low p-space-md flex flex-col gap-space-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-body-md text-body-md font-medium text-on-surface">
                      Janela de Histerese Anti-Chattering
                    </span>
                    <span className="font-telemetry-lg text-telemetry-lg text-tertiary tabular-nums">
                      {hysteresisWindowMin} min
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={30}
                    step={1}
                    value={hysteresisWindowMin}
                    onChange={(e) => setHysteresisWindowMin(Number(e.target.value))}
                    aria-label="Janela de histerese anti-chattering"
                    className={rangeClass("tertiary")}
                  />
                  <span className="font-caption text-caption text-on-surface-variant">
                    Tempo mínimo de estabilização entre comutações para evitar chaveamentos repetitivos em dias de nuvens
                    esparsas.
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* ============================================================ */}
          {/* Módulo 06 — Extras WIP (fora do mock, mantidos após a região mock) */}
          {/* ============================================================ */}
          <section className="rounded-[8px] bg-surface-container p-space-lg shadow-md flex flex-col gap-space-lg">
            <div className="flex items-center gap-space-md">
              <div className="w-9 h-9 rounded-[4px] bg-surface-container-high text-on-surface-variant flex items-center justify-center shrink-0">
                <Sliders className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="flex flex-col">
                <span className="font-label-caps text-label-caps text-outline uppercase">
                  Módulo 06 • Parâmetros Avançados
                </span>
                <h3 className="font-headline-lg text-headline-lg text-on-surface">
                  Parâmetros Avançados &amp; Integrações
                </h3>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-space-md">
              <ToggleRow
                icon={<CloudLightning className="w-5 h-5 text-secondary" aria-hidden="true" />}
                title="Pré-recarga AC preventiva (Auto-Storm)"
                description="Inicia recarga AC antes do evento climático severo"
                checked={autoStormPrechargeAc}
                onChange={setAutoStormPrechargeAc}
                label="Pré-recarga AC preventiva"
              />
              <ToggleRow
                icon={<SunMedium className="w-5 h-5 text-primary" aria-hidden="true" />}
                title="Carregar apenas fora de ponta"
                description="Bloqueia recarga na tomada quando a tarifa estiver cara"
                checked={chargeOnlyOffPeak}
                onChange={setChargeOnlyOffPeak}
                label="Carregar apenas fora de ponta"
              />
              <ToggleRow
                icon={<Clock className="w-5 h-5 text-secondary" aria-hidden="true" />}
                title="Tarifa branca apenas em dias úteis"
                description="Suspende a arbitragem nos fins de semana e feriados"
                checked={timeOfUseWeekdaysOnly}
                onChange={setTimeOfUseWeekdaysOnly}
                label="Tarifa branca apenas em dias úteis"
              />
              <ToggleRow
                icon={<Clock className="w-5 h-5 text-secondary" aria-hidden="true" />}
                title="Bloquear carga AC no pico"
                description="Evita consumo caro da tomada durante a ponta"
                checked={blockAcChargingDuringPeak}
                onChange={setBlockAcChargingDuringPeak}
                label="Bloquear carga AC no pico"
              />

              <div className="rounded-[4px] bg-surface-container-low p-space-md flex flex-col gap-space-sm">
                <span className="font-body-md text-body-md font-medium text-on-surface">Janela Solar do Dia</span>
                <div className="flex flex-wrap items-center gap-4 font-telemetry-md text-telemetry-md text-on-surface-variant">
                  <span className="flex items-center gap-1.5">
                    <Sun className="w-4 h-4 text-secondary" aria-hidden="true" />
                    Nascer: <strong className="text-on-surface">{solarTimes?.sunrise ? formatSolarTime(solarTimes.sunrise) : "—"}</strong>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Moon className="w-4 h-4 text-tertiary" aria-hidden="true" />
                    Pôr: <strong className="text-on-surface">{solarTimes?.sunset ? formatSolarTime(solarTimes.sunset) : "—"}</strong>
                  </span>
                  <span
                    className={`font-label-caps text-label-caps uppercase ${
                      solarTimes && !solarTimes.isDaylight ? "text-outline" : "text-primary"
                    }`}
                  >
                    {solarTimes && !solarTimes.isDaylight ? "Modo Noturno" : "Período Solar Ativo"}
                  </span>
                </div>
              </div>

              {isAdaptiveHysteresisActive && (
                <>
                  <div className="rounded-[4px] bg-surface-container-low p-space-md flex flex-col gap-space-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-body-md text-body-md font-medium text-on-surface">Corte em Dia Ensolarado</span>
                      <span className="font-telemetry-lg text-telemetry-lg text-tertiary tabular-nums">
                        {minAdaptiveThreshold}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={50}
                      value={minAdaptiveThreshold}
                      onChange={(e) => setMinAdaptiveThreshold(Number(e.target.value))}
                      aria-label="Corte em dia ensolarado"
                      className={rangeClass("tertiary")}
                    />
                    <span className="font-caption text-caption text-on-surface-variant">
                      Permite drenar a bateria até {minAdaptiveThreshold}% sabendo que o sol recarregará rapidamente.
                    </span>
                  </div>
                  <div className="rounded-[4px] bg-surface-container-low p-space-md flex flex-col gap-space-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-body-md text-body-md font-medium text-on-surface">
                        Corte em Dia Nublado/Chuvoso
                      </span>
                      <span className="font-telemetry-lg text-telemetry-lg text-tertiary tabular-nums">
                        {maxAdaptiveThreshold}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={30}
                      max={80}
                      value={maxAdaptiveThreshold}
                      onChange={(e) => setMaxAdaptiveThreshold(Number(e.target.value))}
                      aria-label="Corte em dia nublado ou chuvoso"
                      className={rangeClass("tertiary")}
                    />
                    <span className="font-caption text-caption text-on-surface-variant">
                      Preserva {maxAdaptiveThreshold}% de bateria de reserva para compensar baixa geração solar.
                    </span>
                  </div>
                </>
              )}
            </div>
          </section>
        </form>
      </div>
    </Layout>
  );
}
