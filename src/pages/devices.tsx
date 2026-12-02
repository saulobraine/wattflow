import React, { useEffect, useState, FormEvent, useMemo } from "react";
import { Layout } from "../components/Layout";
import { useLiveTelemetry } from "../hooks/useLiveTelemetry";
import { toast } from "../hooks/use-toast";
import { getAtsHealthTheme, getAtsStatusBadge } from "../utils/atsHealthUtils";
import type { ApplianceItem } from "./api/appliances";
import {
  BatteryCharging,
  ArrowLeftRight,
  Layers,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Power,
  Zap,
  Loader2,
  Activity,
  Plus,
  Trash2,
  Laptop,
  Tv,
  Wifi,
  Lightbulb,
  Refrigerator,
  AirVent,
  X,
  Thermometer,
  ShieldAlert,
  Clock,
  Sliders,
  BadgeCheck,
  RefreshCw,
  Radar,
  Download,
  Sun,
  Timer,
  ArrowRight,
} from "lucide-react";

// Presets de estações EcoFlow homologadas (região do mock).
// "DELTA 2 Max + 1x Extra" e "DELTA Pro 3" ambos = 4096 Wh: por isso vive na lista
// (para rotular 4096 corretamente e não como "DELTA Pro 3"), mas só é renderizado
// quando é o preset ativo — mantendo o seletor fechado idêntico ao mock (5 pills).
const ECOFLOW_PRESETS: { label: string; wh: number; unlessActive?: boolean }[] = [
  { label: "RIVER 2 Pro", wh: 768 },
  { label: "DELTA 2", wh: 1024 },
  { label: "DELTA 2 Max", wh: 2048 },
  { label: "DELTA 2 Max + 1x Extra", wh: 4096, unlessActive: true },
  { label: "DELTA Pro", wh: 3600 },
  { label: "DELTA Pro 3", wh: 4096 },
];

// Perfis de carga crítica do simulador de autonomia (região do mock)
const SIM_PROFILES = [
  { label: "Cargas Básicas", watts: 45, desc: "Roteador + Servidor (~45W)" },
  { label: "Home Office", watts: 180, desc: "Monitores + PCs (~180W)" },
  { label: "Carga Mista", watts: 320, desc: "Geladeira + Luzes (~320W)" },
];

export default function DevicesPage() {
  const { telemetry: liveTelemetry } = useLiveTelemetry();

  // Estados da Bateria & BMS
  const [batteryCapacityWh, setBatteryCapacityWh] = useState<number>(2048);
  const [thermalWarningThreshold, setThermalWarningThreshold] = useState<number>(45.0);
  const [thermalShutdownThreshold, setThermalShutdownThreshold] = useState<number>(50.0);
  const [modelSearchQuery, setModelSearchQuery] = useState<string>("");
  const [modelCategoryFilter, setModelCategoryFilter] = useState<string>("TODOS");

  // Limites nativos detectados
  const [deviceMaxChargeSoc, setDeviceMaxChargeSoc] = useState<number | null>(null);
  const [deviceMinDsgSoc, setDeviceMinDsgSoc] = useState<number | null>(null);

  // Estados de Saúde Operacional da ATS
  const [atsLifespanCycles, setAtsLifespanCycles] = useState<number>(10000);
  const [atsCurrentCycles, setAtsCurrentCycles] = useState<number>(0);
  const [atsLastSwitchedAt, setAtsLastSwitchedAt] = useState<string | null>(null);

  // Credenciais salvas necessárias para testes diretos
  const [ecoflowEndpointRegion, setEcoflowEndpointRegion] = useState("https://api.ecoflow.com");
  const [ecoflowAccessKey, setEcoflowAccessKey] = useState("");
  const [hasEcoflowAccessSecret, setHasEcoflowAccessSecret] = useState(false);
  const [ecoflowSerialNumber, setEcoflowSerialNumber] = useState("");

  // Estados de Teste Direto ATS
  const [isTestingEcoFlow, setIsTestingEcoFlow] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{
    isSuccess: boolean;
    summary: string;
    ecoflowMessage: string;
    batteryPercentage?: number;
    solarWatts?: number;
    isAcOutputEnabled?: boolean | null;
  } | null>(null);

  // Modal de Confirmação de Segurança
  const [confirmationModal, setConfirmationModal] = useState<{
    isOpen: boolean;
    actionTarget: "ECOFLOW_ON" | "ECOFLOW_OFF" | "ECOFLOW_TELEMETRY";
    actionTitle: string;
    expectedWord: string;
    warningText: string;
    confirmButtonColor: string;
  } | null>(null);
  const [confirmationInput, setConfirmationInput] = useState("");
  const [isClosingModal, setIsClosingModal] = useState(false);

  // Estados de Aparelhos & Cargas
  const [appliancesList, setAppliancesList] = useState<ApplianceItem[]>([]);
  const [isLoadingAppliances, setIsLoadingAppliances] = useState<boolean>(false);
  const [newApplianceName, setNewApplianceName] = useState<string>("");
  const [newApplianceCategory, setNewApplianceCategory] = useState<string>("ESSENTIAL");
  const [newApplianceWatts, setNewApplianceWatts] = useState<number>(100);
  const [newApplianceIcon, setNewApplianceIcon] = useState<string>("Zap");
  const [applianceActionFeedback, setApplianceActionFeedback] = useState<string | null>(null);
  const [isCreatingAppliance, setIsCreatingAppliance] = useState<boolean>(false);
  const [deletingApplianceId, setDeletingApplianceId] = useState<string | null>(null);

  // Simulação de Autonomia: conjunto de IDs selecionados para a carga ativa
  const [selectedApplianceIds, setSelectedApplianceIds] = useState<Set<string>>(new Set());

  // Estados de feedback de salvamento
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // Estados de ações da barra de ferramentas (varredura e exportação)
  const [isScanning, setIsScanning] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  // Sincroniza limites nativos com telemetria
  useEffect(() => {
    if (liveTelemetry?.deviceMaxChargeSoc !== undefined && liveTelemetry?.deviceMaxChargeSoc !== null) {
      setDeviceMaxChargeSoc(liveTelemetry.deviceMaxChargeSoc);
    }
    if (liveTelemetry?.deviceMinDsgSoc !== undefined && liveTelemetry?.deviceMinDsgSoc !== null) {
      setDeviceMinDsgSoc(liveTelemetry.deviceMinDsgSoc);
    }
  }, [liveTelemetry?.deviceMaxChargeSoc, liveTelemetry?.deviceMinDsgSoc]);

  const loadSettings = async () => {
    try {
      const response = await fetch("/api/settings");
      const json = await response.json();
      if (json.success && json.data) {
        setBatteryCapacityWh(
          typeof json.data.batteryCapacityWh === "number" ? json.data.batteryCapacityWh : 2048
        );
        setAtsLifespanCycles(
          typeof json.data.atsLifespanCycles === "number" ? json.data.atsLifespanCycles : 10000
        );
        setAtsCurrentCycles(
          typeof json.data.atsCurrentCycles === "number" ? json.data.atsCurrentCycles : 0
        );
        setAtsLastSwitchedAt(json.data.atsLastSwitchedAt || null);
        setThermalWarningThreshold(
          typeof json.data.thermalWarningThreshold === "number" ? json.data.thermalWarningThreshold : 45.0
        );
        setThermalShutdownThreshold(
          typeof json.data.thermalShutdownThreshold === "number" ? json.data.thermalShutdownThreshold : 50.0
        );
        setEcoflowEndpointRegion(json.data.ecoflowEndpointRegion || "https://api.ecoflow.com");
        setEcoflowAccessKey(json.data.ecoflowAccessKey || "");
        setHasEcoflowAccessSecret(Boolean(json.data.hasEcoflowAccessSecret));
        setEcoflowSerialNumber(json.data.ecoflowSerialNumber || "");
      }
    } catch (err) {
      console.error("Erro ao carregar dados de dispositivos:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const loadAppliances = async () => {
    setIsLoadingAppliances(true);
    try {
      const response = await fetch("/api/appliances");
      const json = await response.json();
      if (json.success && json.data) {
        const list: ApplianceItem[] = json.data.appliances || [];
        setAppliancesList(list);
        // Inicializa simulação com aparelhos marcados como ESSENTIAL ou que já estejam ativos
        const initialSelected = new Set<string>();
        list.forEach((app) => {
          if (app.isActiveInSimulation || app.category === "ESSENTIAL") {
            initialSelected.add(app.id);
          }
        });
        setSelectedApplianceIds(initialSelected);
      }
    } catch (err) {
      console.error("Erro ao carregar aparelhos:", err);
    } finally {
      setIsLoadingAppliances(false);
    }
  };

  useEffect(() => {
    loadSettings();
    loadAppliances();
  }, []);

  const handleSaveHardwareSettings = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setIsSaving(true);
    try {
      const response = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batteryCapacityWh: Number(batteryCapacityWh),
          atsLifespanCycles: Number(atsLifespanCycles),
          atsCurrentCycles: Number(atsCurrentCycles),
          thermalWarningThreshold: Number(thermalWarningThreshold),
          thermalShutdownThreshold: Number(thermalShutdownThreshold),
        }),
      });
      const json = await response.json();
      if (json.success) {
        toast({
          title: "Parâmetros de Hardware Salvos",
          description: "Capacidade da bateria, limites térmicos e calibração da ATS atualizados.",
          variant: "success",
        });
        await loadSettings();
      } else {
        toast({
          title: "Erro ao salvar",
          description: json.message || "Não foi possível atualizar as configurações de hardware.",
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: "Erro de comunicação",
        description: "Falha de rede ao salvar configurações de hardware.",
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateAppliance = async (e: FormEvent) => {
    e.preventDefault();
    if (!newApplianceName.trim() || newApplianceWatts <= 0) {
      toast({
        title: "Dados inválidos",
        description: "Informe um nome e potência em Watts válidos.",
        variant: "destructive",
      });
      return;
    }
    setIsCreatingAppliance(true);
    setApplianceActionFeedback(null);
    try {
      const response = await fetch("/api/appliances", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newApplianceName.trim(),
          category: newApplianceCategory,
          averageWatts: Number(newApplianceWatts),
          icon: newApplianceIcon || "Zap",
          isActiveInSimulation: true,
        }),
      });
      const json = await response.json();
      if (json.success) {
        setNewApplianceName("");
        setNewApplianceWatts(100);
        toast({
          title: "Aparelho cadastrado",
          description: "Carga adicionada com sucesso ao simulador.",
          variant: "success",
        });
        await loadAppliances();
      } else {
        toast({
          title: "Erro ao cadastrar",
          description: json.message || "Erro ao cadastrar aparelho.",
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: "Erro de rede",
        description: "Falha ao comunicar com o servidor.",
        variant: "destructive",
      });
    } finally {
      setIsCreatingAppliance(false);
    }
  };

  const handleDeleteAppliance = async (id: string) => {
    setDeletingApplianceId(id);
    try {
      const response = await fetch(`/api/appliances?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = await response.json();
      if (json.success) {
        setAppliancesList((prev) => prev.filter((a) => a.id !== id));
        setSelectedApplianceIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        toast({
          title: "Aparelho excluído",
          description: "Carga removida do gerenciador.",
          variant: "success",
        });
      } else {
        toast({
          title: "Erro ao excluir",
          description: json.message || "Erro ao excluir aparelho.",
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: "Erro de comunicação",
        description: "Falha ao excluir aparelho.",
        variant: "destructive",
      });
    } finally {
      setDeletingApplianceId(null);
    }
  };

  const toggleApplianceSimulation = (id: string) => {
    setSelectedApplianceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Cálculo da Simulação de Autonomia
  const simulationMetrics = useMemo(() => {
    const activeAppliances = appliancesList.filter((a) => selectedApplianceIds.has(a.id));
    const totalWatts = activeAppliances.reduce((acc, curr) => acc + curr.averageWatts, 0);

    const currentSoc =
      liveTelemetry?.batteryPercentage !== undefined && liveTelemetry?.batteryPercentage !== null
        ? liveTelemetry.batteryPercentage
        : 100;

    // Energia utilizável considerando 10% de margem de proteção do inversor
    const usableCapacityWh = Math.max(0, (batteryCapacityWh * (currentSoc / 100)) * 0.9);

    let estimatedHours = 0;
    if (totalWatts > 0) {
      estimatedHours = usableCapacityWh / totalWatts;
    }

    const hours = Math.floor(estimatedHours);
    const minutes = Math.round((estimatedHours - hours) * 60);

    return {
      activeCount: activeAppliances.length,
      totalWatts,
      currentSoc,
      usableCapacityWh: Math.round(usableCapacityWh),
      estimatedHours,
      formattedTime:
        totalWatts === 0
          ? "Em standby"
          : hours > 48
          ? "+48 horas"
          : `${hours}h ${minutes}m`,
    };
  }, [appliancesList, selectedApplianceIds, batteryCapacityWh, liveTelemetry?.batteryPercentage]);

  // Desgaste da ATS
  const atsWearPercent = useMemo(() => {
    if (!atsLifespanCycles || atsLifespanCycles <= 0) return 0;
    return Math.min(100, Math.round((atsCurrentCycles / atsLifespanCycles) * 100));
  }, [atsCurrentCycles, atsLifespanCycles]);

  const atsHealthTheme = useMemo(() => {
    const remainingPct = Math.max(0, 100 - atsWearPercent);
    return getAtsHealthTheme(remainingPct);
  }, [atsWearPercent]);

  const atsStatusBadge = useMemo(() => {
    const remainingPct = Math.max(0, 100 - atsWearPercent);
    if (remainingPct >= 80) return getAtsStatusBadge("EXCELLENT");
    if (remainingPct >= 50) return getAtsStatusBadge("GOOD");
    if (remainingPct >= 20) return getAtsStatusBadge("ATTENTION");
    return getAtsStatusBadge("CRITICAL");
  }, [atsWearPercent]);

  // Ações de Teste ATS
  const closeModal = () => {
    setIsClosingModal(true);
    setTimeout(() => {
      setConfirmationModal(null);
      setIsClosingModal(false);
      setConfirmationInput("");
    }, 180);
  };

  const requestConfirmation = (actionTarget: "ECOFLOW_ON" | "ECOFLOW_OFF" | "ECOFLOW_TELEMETRY") => {
    setConfirmationInput("");
    setIsClosingModal(false);
    if (actionTarget === "ECOFLOW_ON") {
      setConfirmationModal({
        isOpen: true,
        actionTarget: "ECOFLOW_ON",
        actionTitle: "Ligar Saída AC (ATS → Solar / Bateria)",
        expectedWord: "LIGAR",
        warningText:
          "Esta ação ativará a saída AC da sua estação EcoFlow. A Chave de Transferência Automática (ATS) comutará fisicamente o circuito para a bateria.",
        confirmButtonColor: "bg-primary-container hover:bg-primary text-on-primary-container shadow-black/40",
      });
      return;
    }
    if (actionTarget === "ECOFLOW_OFF") {
      setConfirmationModal({
        isOpen: true,
        actionTarget: "ECOFLOW_OFF",
        actionTitle: "Desligar Saída AC (ATS → Concessionária / Rede)",
        expectedWord: "DESLIGAR",
        warningText:
          "Esta ação desligará a saída AC da EcoFlow. A ATS comutará fisicamente o circuito para a rede da concessionária.",
        confirmButtonColor: "bg-error hover:bg-error/80 text-background shadow-black/40",
      });
      return;
    }
    setConfirmationModal({
      isOpen: true,
      actionTarget: "ECOFLOW_TELEMETRY",
      actionTitle: "Consultar Telemetria EcoFlow (SOC & Solar)",
      expectedWord: "TELEMETRIA",
      warningText:
        "Esta ação requisitará leitura imediata à API da EcoFlow para validar a comunicação e o estado das baterias.",
      confirmButtonColor: "bg-tertiary-container hover:bg-tertiary text-on-tertiary shadow-black/40",
    });
  };

  const executeConfirmedAction = () => {
    if (!confirmationModal) return;
    const isMatch = confirmationInput.trim().toUpperCase() === confirmationModal.expectedWord;
    if (!isMatch) return;
    const target = confirmationModal.actionTarget;
    closeModal();
    handleTestControl(target);
  };

  const handleTestControl = async (actionTarget: "ECOFLOW_ON" | "ECOFLOW_OFF" | "ECOFLOW_TELEMETRY") => {
    setIsTestingEcoFlow(true);
    setTestFeedback(null);
    try {
      const response = await fetch("/api/test-control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actionTarget,
          ecoflowEndpointRegion,
          ecoflowAccessKey,
          ecoflowSerialNumber,
        }),
      });
      const json = await response.json();
      if (json.data) {
        setTestFeedback({
          isSuccess: json.data.isSuccess,
          summary: json.data.summaryMessage,
          ecoflowMessage: json.data.ecoflowMessage,
          batteryPercentage: json.data.batteryPercentage,
          solarWatts: json.data.solarWatts,
          isAcOutputEnabled: json.data.isAcOutputEnabled,
        });
        toast({
          title: json.data.isSuccess ? "Comutação executada" : "Falha na comutação",
          description: json.data.summaryMessage,
          variant: json.data.isSuccess ? "success" : "destructive",
        });
        if (actionTarget !== "ECOFLOW_TELEMETRY" && json.data.isSuccess) {
          // Incrementa contador de ciclos localmente
          setAtsCurrentCycles((prev) => prev + 1);
          setAtsLastSwitchedAt(new Date().toISOString());
        }
      } else {
        const summary = json.message || "Falha na execução do teste.";
        setTestFeedback({
          isSuccess: false,
          summary,
          ecoflowMessage: "Verifique credenciais e conexão de rede.",
        });
        toast({ title: "Erro no teste", description: summary, variant: "destructive" });
      }
    } catch {
      const summary = "Erro ao comunicar com a rota de testes.";
      setTestFeedback({
        isSuccess: false,
        summary,
        ecoflowMessage: "Falha de rede local.",
      });
      toast({ title: "Erro de rede", description: summary, variant: "destructive" });
    } finally {
      setIsTestingEcoFlow(false);
    }
  };

  const batteryTemp =
    liveTelemetry?.batteryTempCelsius ?? liveTelemetry?.batteryTemperature ?? null;
  const batterySoh = liveTelemetry?.batterySoh ?? null;
  const batteryCycles = liveTelemetry?.batteryCycles ?? null;
  const busbarTemp = batteryTemp !== null ? batteryTemp.toFixed(1) : "—";

  // Simulador de autonomia (região do mock): cenário de carga + slider manual
  const [simLoadWatts, setSimLoadWatts] = useState<number>(45);

  const capacityModelLabel = useMemo(
    () => ECOFLOW_PRESETS.find((p) => p.wh === batteryCapacityWh)?.label ?? "Personalizado",
    [batteryCapacityWh]
  );

  const maxChargeSoc = deviceMaxChargeSoc ?? 90;
  const minDsgSoc = deviceMinDsgSoc ?? 30;

  const sim = useMemo(() => {
    const usefulWh = batteryCapacityWh * 0.6;
    const actual = simLoadWatts / 0.925;
    const totalHours = actual > 0 ? usefulWh / actual : 0;
    const hours = Math.floor(totalHours);
    const minutes = Math.round((totalHours - hours) * 60);
    const runtime = totalHours > 72 ? "> 72 horas" : `${hours}h ${minutes < 10 ? "0" : ""}${minutes}min`;
    const solarWatts = liveTelemetry?.solarInputWatts ?? null;
    const surplus = solarWatts !== null ? solarWatts - simLoadWatts : null;
    return { usefulWh, runtime, solarWatts, surplus };
  }, [batteryCapacityWh, simLoadWatts, liveTelemetry?.solarInputWatts]);

  const atsRemainingYears = useMemo(() => {
    const cyclesLeft = Math.max(0, atsLifespanCycles - atsCurrentCycles);
    return (cyclesLeft / (3.2 * 365)).toLocaleString("pt-BR", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  }, [atsLifespanCycles, atsCurrentCycles]);

  const atsStateText = liveTelemetry?.isAcOutputEnabled
    ? "SAÍDA AC: BATERIA (MODO ILHA)"
    : "LINHA A: REDE PÚBLICA (MODO BYPASS)";

  const handleScanBus = async () => {
    if (isScanning) return;
    setIsScanning(true);
    try {
      const response = await fetch("/api/devices/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await response.json().catch(() => null);
      if (response.ok && json?.success) {
        const found = Array.isArray(json.devices) ? json.devices : [];
        const names = found
          .map((device: { deviceName?: string }) => device.deviceName)
          .filter(Boolean)
          .join(", ");
        const count = typeof json.count === "number" ? json.count : found.length;
        toast({
          title: "Varredura concluída",
          description: names
            ? `${json.message || `${count} dispositivo(s) encontrado(s).`} ${names}`
            : json.message || `${count} dispositivo(s) encontrado(s).`,
          variant: "success",
        });
      } else {
        toast({
          title: "Falha na varredura",
          description:
            json?.message || `Falha ao escanear o barramento (HTTP ${response.status}).`,
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: "Erro de comunicação",
        description: "Falha de rede ao escanear o barramento Modbus / Wi-Fi.",
        variant: "destructive",
      });
    } finally {
      setIsScanning(false);
    }
  };

  const handleExportDiagnostics = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const response = await fetch("/api/reports/export?format=csv&period=24h&delimiter=;", {
        cache: "no-store",
      });
      if (!response.ok) {
        let message = `Falha ao exportar diagnóstico (HTTP ${response.status}).`;
        try {
          const json = await response.json();
          if (json?.message) message = json.message;
        } catch {
          // Resposta de erro sem corpo JSON: mantém a mensagem genérica.
        }
        toast({ title: "Falha na exportação", description: message, variant: "destructive" });
        return;
      }
      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") || "";
      const filename =
        disposition.match(/filename="?([^";]+)"?/i)?.[1] || "wattflow-diagnostico-24h.csv";
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast({
        title: "Diagnóstico exportado",
        description: `Arquivo ${filename} baixado com sucesso.`,
        variant: "success",
      });
    } catch {
      toast({
        title: "Erro de comunicação",
        description: "Falha de rede ao exportar o diagnóstico de hardware.",
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
    }
  };

  const scrollToAtsDiagnostics = () => {
    document.getElementById("ats-diagnostics")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <Layout>
      <div className="flex flex-col w-full -mt-4 sm:-mt-6 space-y-6 pb-16">
        {/* ============================================================ */}
        {/* CABEÇALHO DA PÁGINA (INDUSTRIAL TELEMETRY HEADER) */}
        {/* ============================================================ */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-2 border-b border-surface-container-high/40">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center flex-wrap gap-2.5">
              <h1 className="font-headline-lg text-headline-lg font-bold text-on-surface tracking-tight">
                Central de Hardware &amp; Dispositivos Físicos
              </h1>
              <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary-container/20 border border-primary-container/40">
                <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                <span className="font-label-caps text-label-caps text-primary tracking-wider uppercase font-semibold">
                  EcoFlow + ATS Tomzn + Cargas
                </span>
              </div>
            </div>
            <p className="font-body-md text-body-md text-on-surface-variant max-w-4xl">
              Telemetria de barramento, proteção de bancada LiFePO4, monitor de fadiga de contatores e
              dimensionamento dinâmico de carga.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleScanBus}
              disabled={isScanning}
              className="group flex items-center gap-2 px-3.5 py-2 rounded-lg bg-surface-container border border-surface-container-high hover:border-primary/40 hover:bg-surface-container-high text-on-surface transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isScanning ? (
                <Loader2 className="w-[18px] h-[18px] text-tertiary animate-spin" />
              ) : (
                <Radar className="w-[18px] h-[18px] text-tertiary group-hover:rotate-180 transition-transform duration-500" />
              )}
              <span className="font-body-sm text-body-sm font-medium">
                Escanear Barramento Modbus / Wi-Fi
              </span>
            </button>
            <button
              type="button"
              onClick={handleExportDiagnostics}
              disabled={isExporting}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary-container text-on-primary-container hover:bg-primary transition-all font-semibold shadow-sm hover:shadow-[0_0_16px_-3px_rgba(16,185,129,0.35)] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isExporting ? (
                <Loader2 className="w-[18px] h-[18px] animate-spin" />
              ) : (
                <Download className="w-[18px] h-[18px]" />
              )}
              <span className="font-body-sm text-body-sm">Exportar Diagnóstico Hardware</span>
            </button>
          </div>
        </div>

        {/* ============================================================ */}
        {/* CARD PRINCIPAL: SAÚDE DA BATERIA & BMS (LiFePO4) */}
        {/* ============================================================ */}
        <section
          aria-label="Saúde da Bateria e BMS"
          className="w-full rounded-[8px] bg-surface-container-low border border-surface-container-high p-5 lg:p-6 space-y-6 relative overflow-hidden"
        >
          <div className="absolute -top-24 -right-24 w-80 h-80 bg-primary/5 rounded-full blur-3xl pointer-events-none" />

          {/* Header do bloco principal */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-surface-container-high/60 relative z-10">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-primary/10 border border-primary/25 flex items-center justify-center text-primary shrink-0">
                <BatteryCharging className="w-[22px] h-[22px]" aria-hidden="true" />
              </div>
              <div>
                <div className="flex items-center flex-wrap gap-2">
                  <span className="font-label-caps text-label-caps text-primary uppercase font-bold tracking-widest">
                    Química LiFePO4
                  </span>
                  <span className="text-surface-container-highest text-xs">•</span>
                  <span className="font-caption text-caption text-on-surface-variant font-mono">
                    BMS v3.11-PRO
                  </span>
                </div>
                <h2 className="font-headline-md text-headline-md text-on-surface font-semibold tracking-tight">
                  Saúde da Bateria &amp; BMS (LiFePO4)
                </h2>
              </div>
            </div>
            <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-surface-container-lowest border border-surface-container-high/80 self-start sm:self-auto">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-60" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
              </span>
              <span className="font-label-caps text-label-caps text-primary uppercase font-semibold">
                BMS Online • Balanceamento Passivo Ativo
              </span>
            </div>
          </div>

          {/* Grid 4 KPIs principais */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 relative z-10">
            {/* KPI 1: SoH */}
            <div className="p-4 rounded-lg bg-surface-container-lowest/80 border border-surface-container-high flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="font-label-caps text-label-caps text-outline uppercase tracking-wider">
                  Saúde do Banco (SoH)
                </span>
                <BadgeCheck className="text-primary w-[18px] h-[18px]" />
              </div>
              <div className="my-3">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-telemetry-xl text-telemetry-xl text-primary font-bold">
                    {batterySoh !== null ? batterySoh : "—"}
                  </span>
                  <span className="font-telemetry-md text-telemetry-md text-on-surface-variant">%</span>
                </div>
                <p className="font-caption text-caption text-on-surface-variant mt-0.5">
                  Estimado pelo BMS via coulomb count
                </p>
              </div>
              <div className="w-full">
                <div className="h-1.5 w-full bg-surface-container-high rounded-full overflow-hidden flex gap-0.5">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-700"
                    style={{ width: `${batterySoh ?? 0}%` }}
                  />
                </div>
                <div className="flex justify-between font-label-caps text-label-caps text-outline tracking-[0.05em] mt-1.5">
                  <span>0%</span>
                  <span className="text-primary font-semibold">
                    {batterySoh !== null ? `${batterySoh}%` : "—"} NOMINAL
                  </span>
                </div>
              </div>
            </div>

            {/* KPI 2: Ciclos de vida */}
            <div className="p-4 rounded-lg bg-surface-container-lowest/80 border border-surface-container-high flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="font-label-caps text-label-caps text-outline uppercase tracking-wider">
                  Ciclos de Descarga
                </span>
                <RefreshCw className="text-tertiary w-[18px] h-[18px]" />
              </div>
              <div className="my-3">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-telemetry-xl text-telemetry-xl text-on-surface font-bold">
                    {batteryCycles !== null ? batteryCycles.toLocaleString("pt-BR") : "—"}
                  </span>
                  <span className="font-label-caps text-label-caps text-tertiary uppercase tracking-[0.05em]">
                    Projetados
                  </span>
                </div>
                <p className="font-caption text-caption text-on-surface-variant mt-0.5">
                  Ciclos completos acumulados:{" "}
                  {batteryCycles !== null ? batteryCycles.toLocaleString("pt-BR") : "—"}
                </p>
              </div>
              <div className="px-2 py-1 rounded bg-tertiary/10 border border-tertiary/20">
                <span className="font-label-caps text-label-caps text-tertiary uppercase block text-center tracking-normal">
                  &gt;80% após 3.500 ciclos (LFP Gen-3)
                </span>
              </div>
            </div>

            {/* KPI 3: Temperatura */}
            <div className="p-4 rounded-lg bg-surface-container-lowest/80 border border-surface-container-high flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="font-label-caps text-label-caps text-outline uppercase tracking-wider">
                  Temperatura Células
                </span>
                <Thermometer className="text-secondary w-[18px] h-[18px]" />
              </div>
              <div className="my-3">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-telemetry-xl text-telemetry-xl text-on-surface font-bold">
                    {batteryTemp !== null ? batteryTemp.toFixed(1) : "—"}
                  </span>
                  <span className="font-telemetry-md text-telemetry-md text-secondary">°C</span>
                </div>
                <p className="font-caption text-caption text-primary mt-0.5 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary inline-block" />
                  Faixa Ótima de Carga (15°C - 35°C)
                </p>
              </div>
              <div className="flex items-center gap-1">
                <svg className="w-full h-5 text-secondary" preserveAspectRatio="none" viewBox="0 0 100 20">
                  <path
                    d="M0,15 Q25,12 40,14 T70,11 T100,10"
                    fill="none"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeWidth="1.75"
                  />
                </svg>
                <span className="font-label-caps text-label-caps text-outline font-mono tracking-[0.05em]">ESTÁVEL</span>
              </div>
            </div>

            {/* KPI 4: Capacidade nominal e útil */}
            <div className="p-4 rounded-lg bg-surface-container-lowest/80 border border-surface-container-high flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="font-label-caps text-label-caps text-outline uppercase tracking-wider">
                  Capacidade Total
                </span>
                <Zap className="text-outline w-[18px] h-[18px]" />
              </div>
              <div className="my-3">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-telemetry-xl text-telemetry-xl text-on-surface font-bold">
                    {batteryCapacityWh.toLocaleString("pt-BR")}
                  </span>
                  <span className="font-telemetry-md text-telemetry-md text-on-surface-variant">Wh</span>
                </div>
                <p className="font-caption text-caption text-outline mt-0.5">
                  EcoFlow {capacityModelLabel} (Nativo)
                </p>
              </div>
              <div className="flex items-center justify-between px-2.5 py-1 rounded bg-surface-container-high/60 border border-surface-container-highest">
                <span className="font-caption text-caption text-on-surface-variant">Disponível Útil:</span>
                <span className="font-telemetry-md text-telemetry-md leading-[18px] font-bold text-primary font-mono">
                  ~{Math.round((batteryCapacityWh * maxChargeSoc) / 100)} Wh ({maxChargeSoc}%)
                </span>
              </div>
            </div>
          </div>

          {/* SUB-BLOCO: LIMITES NATIVOS DA ESTAÇÃO ECOFLOW */}
          <div className="p-4 sm:p-5 rounded-lg bg-surface-container-lowest border border-surface-container-high/80 space-y-4 relative z-10">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sliders className="text-primary w-[18px] h-[18px]" />
                <h3 className="font-label-caps text-label-caps text-on-surface uppercase tracking-wider font-semibold">
                  Limites Nativos da Estação EcoFlow (Sincronizado via App EcoFlow)
                </h3>
              </div>
              <span className="font-caption text-caption text-outline font-mono flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-primary/70" />
                Último handshake BMS: —
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              {/* Teto de carga */}
              <div className="p-3.5 rounded bg-surface-container-low border border-surface-container-high/60 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-body-sm text-body-sm font-medium text-on-surface">
                    Teto de Carga (Max SoC)
                  </span>
                  <span className="font-telemetry-md text-telemetry-md font-bold text-primary font-mono">
                    {maxChargeSoc}%
                  </span>
                </div>
                <div className="w-full h-2.5 bg-surface-container-lowest rounded-sm overflow-hidden p-0.5 border border-surface-container-high">
                  <div
                    className="h-full bg-primary rounded-[1px] relative"
                    style={{ width: `${maxChargeSoc}%` }}
                  >
                    <div className="absolute right-0 top-0 bottom-0 w-1 bg-white" />
                  </div>
                </div>
                <p className="font-caption text-caption text-on-surface-variant leading-relaxed">
                  <strong className="text-primary font-medium">Preservação Química Ativa:</strong> Bloqueia
                  injeção contínua de float na tensão crítica de 3.65V/célula, triplicando os ciclos diários.
                </p>
              </div>
              {/* Piso de descarga */}
              <div className="p-3.5 rounded bg-surface-container-low border border-surface-container-high/60 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-body-sm text-body-sm font-medium text-on-surface">
                    Piso de Descarga (Cutoff SoC)
                  </span>
                  <span className="font-telemetry-md text-telemetry-md font-bold text-secondary font-mono">
                    {minDsgSoc}%
                  </span>
                </div>
                <div className="w-full h-2.5 bg-surface-container-lowest rounded-sm overflow-hidden p-0.5 border border-surface-container-high">
                  <div
                    className="h-full bg-secondary rounded-[1px] relative"
                    style={{ width: `${minDsgSoc}%` }}
                  >
                    <div className="absolute right-0 top-0 bottom-0 w-1 bg-white" />
                  </div>
                </div>
                <p className="font-caption text-caption text-on-surface-variant leading-relaxed">
                  <strong className="text-secondary font-medium">Reserva de Emergência &amp; No-Break:</strong>{" "}
                  Mantém lastro de {Math.round((batteryCapacityWh * minDsgSoc) / 100)} Wh para comutação sem
                  interrupção de computadores e roteadores.
                </p>
              </div>
            </div>
          </div>

          {/* SEÇÃO DE CONFIGURAÇÃO TÉCNICA E PRESETS */}
          <div className="p-4 sm:p-5 rounded-lg bg-surface-container-lowest/60 border border-surface-container-high/60 space-y-5 relative z-10">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="font-body-md text-body-md font-semibold text-on-surface">
                  Parâmetros de Proteção Térmica &amp; Capacidade do Sistema
                </h3>
                <p className="font-caption text-caption text-outline">
                  Defina o dimensionamento físico do gerador portátil e as regras de disparo de alarmes na
                  bancada.
                </p>
              </div>
              <span className="font-label-caps text-label-caps text-tertiary px-2 py-0.5 rounded bg-tertiary/10 border border-tertiary/20 font-mono shrink-0">
                MODBUS REG: 0x4A02
              </span>
            </div>

            {/* Seletor de presets */}
            <div className="space-y-2">
              <label className="font-label-caps text-label-caps text-outline uppercase tracking-wider block">
                Selecionar Preset de Hardware EcoFlow
              </label>
              <div className="flex flex-wrap gap-2">
                {ECOFLOW_PRESETS.filter(
                  (preset) => !preset.unlessActive || preset.label === capacityModelLabel
                ).map((preset) => {
                  const isActive = preset.label === capacityModelLabel;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setBatteryCapacityWh(preset.wh)}
                      className={`px-3 py-1.5 rounded font-mono text-body-sm font-medium transition-all cursor-pointer border ${
                        isActive
                          ? "bg-primary/15 border-primary text-primary shadow-sm"
                          : "bg-surface-container-low border-surface-container-high hover:border-outline-variant text-on-surface-variant hover:text-on-surface"
                      }`}
                    >
                      {preset.label} ({preset.wh.toLocaleString("pt-BR")} Wh)
                      {isActive ? " • Ativo" : ""}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Inputs industriais */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="input-capacity"
                  className="font-body-sm text-body-sm font-medium text-on-surface flex items-center justify-between"
                >
                  <span>Capacidade Nominal</span>
                  <span className="font-caption text-caption text-outline font-mono">BANCADA</span>
                </label>
                <div className="relative flex items-center">
                  <input
                    id="input-capacity"
                    type="number"
                    min={100}
                    max={50000}
                    value={batteryCapacityWh}
                    onChange={(e) => setBatteryCapacityWh(Math.max(100, parseInt(e.target.value, 10) || 100))}
                    className="w-full bg-surface-container-lowest border border-surface-container-high rounded-md pl-3 pr-12 py-2 text-on-surface font-mono text-body-md focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                  />
                  <span className="absolute right-3 font-mono text-body-sm text-outline font-bold">Wh</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="input-thermal-warning"
                  className="font-body-sm text-body-sm font-medium text-on-surface flex items-center justify-between"
                >
                  <span>Alerta Térmico Preventivo</span>
                  <span className="font-caption text-caption text-secondary font-mono">AVISO TÉRMICO</span>
                </label>
                <div className="relative flex items-center">
                  <input
                    id="input-thermal-warning"
                    type="number"
                    step="0.5"
                    min={30}
                    max={60}
                    value={thermalWarningThreshold}
                    onChange={(e) => setThermalWarningThreshold(parseFloat(e.target.value) || 45.0)}
                    className="w-full bg-surface-container-lowest border border-surface-container-high rounded-md pl-3 pr-12 py-2 text-secondary font-mono text-body-md focus:outline-none focus:border-secondary focus:ring-1 focus:ring-secondary transition-all"
                  />
                  <span className="absolute right-3 font-mono text-body-sm text-secondary font-bold">°C</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="input-thermal-shutdown"
                  className="font-body-sm text-body-sm font-medium text-on-surface flex items-center justify-between"
                >
                  <span>Corte de Emergência AC</span>
                  <span className="font-caption text-caption text-error font-mono">TRIGGER DISJUNTOR</span>
                </label>
                <div className="relative flex items-center">
                  <input
                    id="input-thermal-shutdown"
                    type="number"
                    step="0.5"
                    min={40}
                    max={65}
                    value={thermalShutdownThreshold}
                    onChange={(e) => setThermalShutdownThreshold(parseFloat(e.target.value) || 50.0)}
                    className="w-full bg-surface-container-lowest border border-surface-container-high rounded-md pl-3 pr-12 py-2 text-error font-mono text-body-md focus:outline-none focus:border-error focus:ring-1 focus:ring-error transition-all"
                  />
                  <span className="absolute right-3 font-mono text-body-sm text-error font-bold">°C</span>
                </div>
              </div>
            </div>

            {/* Botão salvar */}
            <div className="flex items-center justify-end pt-2">
              <button
                type="button"
                onClick={handleSaveHardwareSettings}
                disabled={isSaving}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary-container text-on-primary-container hover:bg-primary font-semibold font-body-sm text-body-sm transition-all shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isSaving ? (
                  <Loader2 className="w-[18px] h-[18px] animate-spin" />
                ) : (
                  <CheckCircle2 className="w-[18px] h-[18px]" />
                )}
                <span>{isSaving ? "Gravando no Barramento..." : "Salvar Parâmetros da Bateria"}</span>
              </button>
            </div>
          </div>
        </section>

        {/* ============================================================ */}
        {/* GRADE INFERIOR: ATS TOMZN + SIMULADOR DE AUTONOMIA */}
        {/* ============================================================ */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* COLUNA ESQUERDA: CHAVE DE TRANSFERÊNCIA AUTOMÁTICA (ATS TOMZN) */}
          <section
            aria-label="Chave de Transferência Automática ATS Tomzn"
            className="rounded-[8px] bg-surface-container-low border border-surface-container-high p-5 lg:p-6 space-y-6 flex flex-col justify-between"
          >
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-surface-container-high/60">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-tertiary/10 border border-tertiary/25 flex items-center justify-center text-tertiary shrink-0">
                    <ArrowLeftRight className="w-[22px] h-[22px]" aria-hidden="true" />
                  </div>
                  <div>
                    <span className="font-label-caps text-label-caps text-tertiary uppercase font-bold tracking-widest">
                      ATS 2P 63A Dual Power • Modbus/ESP32
                    </span>
                    <h2 className="font-headline-md text-headline-md text-on-surface font-semibold tracking-tight">
                      Chave de Transferência (ATS Tomzn)
                    </h2>
                  </div>
                </div>
                <span className="font-caption text-caption text-outline font-mono self-start sm:self-auto">
                  REV: W2R-63 II
                </span>
              </div>

              {/* Status em tempo real */}
              <div className="p-3.5 rounded-lg bg-surface-container-lowest border border-surface-container-high flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="w-3 h-3 rounded-full bg-tertiary animate-pulse shrink-0" />
                  <div>
                    <span className="font-caption text-caption text-outline block">
                      ESTADO ATUAL DO COMUTADOR
                    </span>
                    <span className="font-body-md text-body-md font-bold text-on-surface font-mono tracking-wide">
                      {atsStateText}
                    </span>
                  </div>
                </div>
                <span className="font-label-caps text-label-caps text-tertiary bg-tertiary/15 border border-tertiary/30 px-2.5 py-1 rounded uppercase font-bold tracking-[0.05em] self-start sm:self-auto whitespace-nowrap">
                  Bobina Energizada
                </span>
              </div>

              {/* Monitor de fadiga */}
              <div className="p-4 rounded-lg bg-surface-container-lowest/70 border border-surface-container-high/80 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                  <span className="font-label-caps text-label-caps text-outline uppercase tracking-wider">
                    Monitor de Fadiga dos Relés
                  </span>
                  <span className="font-caption text-caption text-primary font-semibold flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {atsStatusBadge.label}
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2 pt-1">
                  <div className="flex items-baseline gap-2">
                    <span className="font-telemetry-xl text-telemetry-xl leading-none text-on-surface font-bold font-mono">
                      {atsCurrentCycles.toLocaleString("pt-BR")}
                    </span>
                    <span className="font-telemetry-md text-telemetry-md text-outline">
                      / {atsLifespanCycles.toLocaleString("pt-BR")} comutações
                    </span>
                  </div>
                  <span className="font-telemetry-md text-telemetry-md font-mono text-primary font-bold">
                    {atsWearPercent.toLocaleString("pt-BR")}% Usado
                  </span>
                </div>
                <div className="w-full h-2.5 bg-surface-container-high rounded-full overflow-hidden p-0.5">
                  <div
                    role="progressbar"
                    aria-label="Desgaste mecânico dos relés da ATS"
                    aria-valuenow={atsWearPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className={`h-full rounded-full bg-gradient-to-r ${atsHealthTheme.barGradient} transition-all duration-500`}
                    style={{ width: `${Math.max(1.5, Math.min(100, atsWearPercent))}%` }}
                  />
                </div>
                <p className="font-caption text-caption text-on-surface-variant flex items-center gap-1.5 pt-1">
                  <Clock className="w-4 h-4 text-primary shrink-0" />
                  <span>
                    <strong>~{atsRemainingYears} anos restantes</strong> no ritmo atual de comutação (média de
                    3,2 comutações/dia).
                  </span>
                </p>
              </div>

              {/* Métricas rápidas */}
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded bg-surface-container-lowest border border-surface-container-high/60">
                  <span className="font-label-caps text-label-caps text-outline uppercase block tracking-[0.05em]">
                    Tempo Transferência
                  </span>
                  <span className="font-telemetry-md text-telemetry-md font-bold text-primary font-mono block mt-1">
                    —
                  </span>
                  <span className="font-caption text-caption text-on-surface-variant mt-0.5 block truncate">
                    Zero Flicker
                  </span>
                </div>
                <div className="p-3 rounded bg-surface-container-lowest border border-surface-container-high/60">
                  <span className="font-label-caps text-label-caps text-outline uppercase block tracking-[0.05em]">
                    Tensão Linhas A/B
                  </span>
                  <span className="font-telemetry-md text-telemetry-md font-bold text-tertiary font-mono block mt-1">
                    —
                  </span>
                  <span className="font-caption text-caption text-on-surface-variant mt-0.5 block truncate">
                    Sincronizado
                  </span>
                </div>
                <div className="p-3 rounded bg-surface-container-lowest border border-surface-container-high/60">
                  <span className="font-label-caps text-label-caps text-outline uppercase block tracking-[0.05em]">
                    Temp. Barramento
                  </span>
                  <span className="font-telemetry-md text-telemetry-md font-bold text-on-surface font-mono block mt-1">
                    {busbarTemp}°C
                  </span>
                  <span className="font-caption text-caption text-primary mt-0.5 block truncate">
                    Passiva Normal
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-between gap-2 border-t border-surface-container-high/40">
              <span className="font-caption text-caption text-outline font-mono">
                Comutador TOMZN ATS W2R
              </span>
              <button
                type="button"
                onClick={scrollToAtsDiagnostics}
                className="text-tertiary hover:text-white font-body-sm text-body-sm font-medium flex items-center gap-1 transition-colors cursor-pointer"
              >
                <span>Abrir Diagnóstico de Bornes</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </section>

          {/* COLUNA DIREITA: SIMULADOR DE AUTONOMIA RESIDENCIAL */}
          <section
            aria-label="Simulador de Autonomia Residencial"
            className="rounded-[8px] bg-surface-container-low border border-surface-container-high p-5 lg:p-6 space-y-6 flex flex-col justify-between"
          >
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-surface-container-high/60">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-secondary/10 border border-secondary/25 flex items-center justify-center text-secondary shrink-0">
                    <Timer className="w-[22px] h-[22px]" aria-hidden="true" />
                  </div>
                  <div>
                    <span className="font-label-caps text-label-caps text-secondary uppercase font-bold tracking-widest">
                      Cálculo Determinístico de Descarga
                    </span>
                    <h2 className="font-headline-md text-headline-md text-on-surface font-semibold tracking-tight">
                      Simulador de Autonomia Residencial
                    </h2>
                  </div>
                </div>
                <span className="font-caption text-caption text-primary font-mono flex items-center gap-1 self-start sm:self-auto">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                  SOLAR ATIVO {sim.solarWatts !== null ? `+${sim.solarWatts}W` : "—"}
                </span>
              </div>

              {/* Perfis de carga */}
              <div className="space-y-2">
                <label className="font-label-caps text-label-caps text-outline uppercase tracking-wider block">
                  Selecione o Cenário de Consumo da Bancada
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {SIM_PROFILES.map((profile) => {
                    const isActive = simLoadWatts === profile.watts;
                    return (
                      <button
                        key={profile.watts}
                        type="button"
                        onClick={() => setSimLoadWatts(profile.watts)}
                        className={`px-3 py-2.5 rounded-lg text-left transition-all flex flex-col justify-between border cursor-pointer ${
                          isActive
                            ? "bg-primary/15 border-primary text-primary"
                            : "bg-surface-container-lowest border-surface-container-high hover:border-outline-variant text-on-surface"
                        }`}
                      >
                        <div className="flex items-center justify-between w-full gap-2">
                          <span className={`font-body-sm text-body-sm ${isActive ? "font-bold" : "font-semibold"}`}>
                            {profile.label}
                          </span>
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isActive ? "bg-primary" : "bg-surface-container-highest"
                            }`}
                          />
                        </div>
                        <span className="font-caption text-caption text-on-surface-variant mt-1">
                          {profile.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Painel de resultados */}
              <div className="p-4 rounded-lg bg-surface-container-lowest border border-surface-container-high/80 space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-label-caps text-label-caps text-outline uppercase tracking-wider">
                    Autonomia Contínua Estimada
                  </span>
                  <span className="font-caption text-caption text-outline font-mono">
                    DoD: {minDsgSoc}% a {maxChargeSoc}% (
                    {sim.usefulWh.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} Wh úteis)
                  </span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="font-telemetry-xl text-telemetry-xl leading-none text-primary font-bold font-mono">
                    {sim.runtime}
                  </span>
                  <span className="font-body-sm text-body-sm text-on-surface-variant">de sustentação</span>
                </div>
                <div className="p-2.5 rounded bg-surface-container-low border border-surface-container-high/40 text-on-surface-variant font-mono text-caption flex flex-wrap gap-x-4 gap-y-1">
                  <span>
                    Potência: <strong className="text-on-surface">{simLoadWatts}W</strong>
                  </span>
                  <span>
                    Eficiência AC (premissa): <strong className="text-on-surface">92.5%</strong>
                  </span>
                  <span>
                    Reserva Útil:{" "}
                    <strong className="text-on-surface">
                      {sim.usefulWh.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} Wh
                    </strong>
                  </span>
                </div>
              </div>

              {/* Slider manual */}
              <div className="p-3.5 rounded-lg bg-surface-container-lowest/50 border border-surface-container-high/60 space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="power-slider" className="font-body-sm text-body-sm font-medium text-on-surface">
                    Simulação de Carga Customizada
                  </label>
                  <span className="font-mono text-body-sm font-bold text-primary">{simLoadWatts} W</span>
                </div>
                <input
                  id="power-slider"
                  type="range"
                  min={15}
                  max={800}
                  step={5}
                  value={simLoadWatts}
                  onChange={(e) => setSimLoadWatts(Number(e.target.value))}
                  className="w-full accent-primary bg-surface-container-high h-1.5 rounded-lg appearance-none cursor-pointer"
                />
                <div className="flex justify-between font-caption text-caption text-outline font-mono">
                  <span>15W (Modem IoT)</span>
                  <span>400W (Média)</span>
                  <span>800W (Pico Máx)</span>
                </div>
              </div>

              {/* Callout preditivo solar */}
              <div className="p-3 rounded-lg bg-primary/10 border border-primary/25 flex items-start gap-2.5">
                <Sun className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                <p className="font-caption text-caption text-on-surface-variant leading-relaxed">
                  <strong className="text-primary font-medium">Balanço Solar em Tempo Real:</strong> Com o teto
                  fotovoltaico gerando{" "}
                  <span className="font-mono text-on-surface font-bold">
                    {sim.solarWatts !== null ? `${sim.solarWatts}W` : "—"}
                  </span>{" "}
                  agora, a carga de{" "}
                  <span className="font-mono text-on-surface font-bold">{simLoadWatts}W</span> gera um{" "}
                  {sim.surplus === null ? "—" : sim.surplus > 0 ? "superávit" : "déficit"} líquido de{" "}
                  <span
                    className={`font-mono font-bold ${sim.surplus !== null && sim.surplus > 0 ? "text-primary" : "text-secondary"}`}
                  >
                    {sim.surplus === null
                      ? "—"
                      : sim.surplus > 0
                      ? `+${sim.surplus}W`
                      : `${sim.surplus}W (Déficit)`}
                  </span>
                  ,{" "}
                  {sim.surplus === null
                    ? "aguardando telemetria solar da estação."
                    : sim.surplus > 0
                    ? "mantendo a autonomia indefinida até o crepúsculo."
                    : "reduzindo a autonomia durante o período de baixa geração."}
                </p>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-between gap-2 border-t border-surface-container-high/40">
              <span className="font-caption text-caption text-outline font-mono">
                Modelo Peukert LiFePO4 k=1.03
              </span>
            </div>
          </section>
        </div>

        {/* ============================================================ */}
        {/* EXTRAS WIP (fora da região do mock) — re-estilizados */}
        {/* ============================================================ */}

        {/* Calibração & teste de comutação ATS */}
        <section
          id="ats-diagnostics"
          aria-label="Calibração e Diagnóstico ATS"
          className="rounded-[8px] bg-surface-container-low border border-surface-container-high p-5 lg:p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-surface-container-high/60">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-tertiary/10 border border-tertiary/25 flex items-center justify-center text-tertiary shrink-0">
                <ArrowLeftRight className="w-[22px] h-[22px]" aria-hidden="true" />
              </div>
              <div>
                <span className="font-label-caps text-label-caps text-tertiary uppercase font-bold tracking-widest">
                  Diagnóstico Avançado
                </span>
                <h2 className="font-headline-md text-headline-md text-on-surface font-semibold tracking-tight">
                  Calibração &amp; Teste de Comutação ATS
                </h2>
              </div>
            </div>
            <span className="font-caption text-caption text-outline font-mono self-start sm:self-auto">
              1 comutação = 1 ciclo mecânico
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="ats-lifespan-input" className="font-body-sm text-body-sm font-medium text-on-surface block">
                Vida Útil Nominal do Relé (Ciclos)
              </label>
              <input
                id="ats-lifespan-input"
                type="number"
                min={100}
                max={1000000}
                value={atsLifespanCycles}
                onChange={(e) => setAtsLifespanCycles(Math.max(100, parseInt(e.target.value, 10) || 100))}
                className="w-full bg-surface-container-lowest border border-surface-container-high rounded-md px-3 py-2 text-on-surface font-mono text-body-md focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
              <span className="font-caption text-caption text-outline block">
                Padrão da Chave Tomzn: 10.000 comutações
              </span>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="ats-current-input" className="font-body-sm text-body-sm font-medium text-on-surface block">
                Ciclos já Realizados (Calibração)
              </label>
              <input
                id="ats-current-input"
                type="number"
                min={0}
                max={atsLifespanCycles}
                value={atsCurrentCycles}
                onChange={(e) => setAtsCurrentCycles(Math.max(0, parseInt(e.target.value, 10) || 0))}
                className="w-full bg-surface-container-lowest border border-surface-container-high rounded-md px-3 py-2 text-on-surface font-mono text-body-md focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
              <span className="font-caption text-caption text-outline block">
                Permite zerar ou calibrar em caso de troca
              </span>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-surface-container-lowest border border-surface-container-high space-y-4">
            <div className="flex items-center justify-between border-b border-surface-container-high/60 pb-3">
              <div className="flex items-center gap-2.5">
                <Power className="w-4 h-4 text-secondary" />
                <h3 className="font-label-caps text-label-caps text-on-surface uppercase tracking-wider font-semibold">
                  Painel de Teste de Comutação Segura
                </h3>
              </div>
              {isTestingEcoFlow && (
                <span className="font-caption text-caption text-secondary flex items-center gap-1.5 animate-pulse">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Comutando...
                </span>
              )}
            </div>

            <p className="font-caption text-caption text-on-surface-variant leading-relaxed">
              Dispare comutações de teste controladas para verificar o acionamento físico dos relés da sua ATS.
              Operação protegida com diálogo de confirmação obrigatória.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                disabled={isTestingEcoFlow || !ecoflowAccessKey}
                onClick={() => requestConfirmation("ECOFLOW_TELEMETRY")}
                className="py-2.5 px-3 min-h-[44px] rounded-lg font-semibold font-body-sm text-body-sm bg-surface-container-high hover:bg-surface-container-highest active:scale-95 text-on-surface border border-outline-variant/40 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
              >
                <Activity className="w-4 h-4 text-tertiary" />
                Testar Telemetria (SOC)
              </button>
              <button
                type="button"
                disabled={isTestingEcoFlow || !ecoflowAccessKey}
                onClick={() => requestConfirmation("ECOFLOW_ON")}
                className="py-2.5 px-3 min-h-[44px] rounded-lg font-semibold font-body-sm text-body-sm bg-primary-container/15 hover:bg-primary-container/25 active:scale-95 text-primary border border-primary/40 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
              >
                <Zap className="w-4 h-4 text-primary" />
                Ligar Saída AC (ATS &rarr; Solar)
              </button>
              <button
                type="button"
                disabled={isTestingEcoFlow || !ecoflowAccessKey}
                onClick={() => requestConfirmation("ECOFLOW_OFF")}
                className="py-2.5 px-3 min-h-[44px] rounded-lg font-semibold font-body-sm text-body-sm bg-error/15 hover:bg-error/25 active:scale-95 text-error border border-error/40 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
              >
                <Power className="w-4 h-4 text-error" />
                Desligar Saída AC (ATS &rarr; Rede)
              </button>
            </div>

            {testFeedback && (
              <div
                role="alert"
                className={`p-3 rounded-lg border font-caption text-caption font-mono space-y-1 ${
                  testFeedback.isSuccess
                    ? "bg-surface-container border-primary/40 text-primary"
                    : "bg-surface-container border-error/40 text-error"
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  {testFeedback.isSuccess ? (
                    <CheckCircle2 className="w-4 h-4 text-primary" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-error" />
                  )}
                  {testFeedback.summary}
                </div>
                <div className="text-on-surface-variant pl-5">
                  • {testFeedback.ecoflowMessage}
                  {testFeedback.batteryPercentage !== undefined && ` | SOC: ${testFeedback.batteryPercentage}%`}
                  {testFeedback.solarWatts !== undefined && ` | Solar: ${testFeedback.solarWatts}W`}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Gerenciador de aparelhos & cargas */}
        <section
          aria-label="Gerenciador de Aparelhos e Cargas"
          className="rounded-[8px] bg-surface-container-low border border-surface-container-high p-5 lg:p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-surface-container-high/60">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-primary/10 border border-primary/25 flex items-center justify-center text-primary shrink-0">
                <Layers className="w-[22px] h-[22px]" aria-hidden="true" />
              </div>
              <div>
                <span className="font-label-caps text-label-caps text-primary uppercase font-bold tracking-widest">
                  Gestão de Cargas
                </span>
                <h2 className="font-headline-md text-headline-md text-on-surface font-semibold tracking-tight">
                  Gerenciador de Aparelhos &amp; Cargas
                </h2>
              </div>
            </div>
            <span className="font-label-caps text-label-caps text-primary bg-primary/10 px-2.5 py-1 rounded-full border border-primary/30 uppercase self-start sm:self-auto">
              {appliancesList.length} cadastrados
            </span>
          </div>

          {/* Simulação por carga ativa */}
          <div className="p-4 sm:p-5 rounded-lg bg-surface-container-lowest border border-primary/25 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-surface-container-high/60 pb-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-primary animate-pulse" />
                <h3 className="font-label-caps text-label-caps text-primary uppercase tracking-wider font-semibold">
                  Simulação de Autonomia por Carga Ativa
                </h3>
              </div>
              <span className="font-caption text-caption font-mono text-on-surface-variant">
                SOC Atual: <strong className="text-primary">{simulationMetrics.currentSoc}%</strong> |
                Capacidade: <strong className="text-tertiary">{batteryCapacityWh} Wh</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
              <div className="p-3 rounded bg-surface-container border border-surface-container-high">
                <span className="font-caption text-caption text-on-surface-variant block">
                  Cargas Selecionadas
                </span>
                <span className="font-telemetry-lg text-telemetry-lg font-bold text-on-surface">
                  {simulationMetrics.activeCount} aparelhos
                </span>
              </div>
              <div className="p-3 rounded bg-surface-container border border-surface-container-high">
                <span className="font-caption text-caption text-on-surface-variant block">
                  Potência Combinada
                </span>
                <span className="font-telemetry-lg text-telemetry-lg font-bold text-secondary">
                  {simulationMetrics.totalWatts} W
                </span>
              </div>
              <div className="p-3 rounded bg-primary/10 border border-primary/30">
                <span className="font-caption text-caption text-primary block">Autonomia Estimada</span>
                <span className="font-telemetry-lg text-telemetry-lg font-bold text-primary">
                  {simulationMetrics.formattedTime}
                </span>
              </div>
            </div>

            <p className="font-caption text-caption text-on-surface-variant text-center">
              Clique nos aparelhos abaixo para ativar ou desativar cada carga na simulação em tempo real.
            </p>
          </div>

          {/* Cadastro de novo aparelho */}
          <div className="p-4 rounded-lg bg-surface-container-lowest border border-surface-container-high space-y-4">
            <div className="flex items-center gap-2">
              <Plus className="w-4 h-4 text-primary" />
              <h3 className="font-label-caps text-label-caps text-on-surface uppercase tracking-wider font-semibold">
                Cadastrar Novo Aparelho
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label htmlFor="new-appliance-name" className="font-caption text-caption text-on-surface-variant block">
                  Nome do Aparelho
                </label>
                <input
                  id="new-appliance-name"
                  type="text"
                  placeholder="Ex: Geladeira Frost Free"
                  value={newApplianceName}
                  onChange={(e) => setNewApplianceName(e.target.value)}
                  className="w-full bg-surface-container-low border border-surface-container-high rounded-md px-3 py-2 text-on-surface placeholder:text-outline font-body-sm text-body-sm focus:outline-none focus:border-primary"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="new-appliance-watts" className="font-caption text-caption text-on-surface-variant block">
                  Potência Média (Watts)
                </label>
                <input
                  id="new-appliance-watts"
                  type="number"
                  min={5}
                  max={10000}
                  value={newApplianceWatts}
                  onChange={(e) => setNewApplianceWatts(Number(e.target.value))}
                  className="w-full bg-surface-container-low border border-surface-container-high rounded-md px-3 py-2 text-on-surface font-mono text-body-sm focus:outline-none focus:border-primary"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="new-appliance-cat" className="font-caption text-caption text-on-surface-variant block">
                  Categoria
                </label>
                <select
                  id="new-appliance-cat"
                  value={newApplianceCategory}
                  onChange={(e) => setNewApplianceCategory(e.target.value)}
                  className="w-full bg-surface-container-low border border-surface-container-high rounded-md px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary cursor-pointer"
                >
                  <option value="ESSENTIAL">Essencial (Crítico)</option>
                  <option value="COMFORT">Conforto</option>
                  <option value="HEAVY">Carga Pesada</option>
                  <option value="CUSTOM">Personalizado</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="new-appliance-icon" className="font-caption text-caption text-on-surface-variant block">
                  Ícone Representativo
                </label>
                <select
                  id="new-appliance-icon"
                  value={newApplianceIcon}
                  onChange={(e) => setNewApplianceIcon(e.target.value)}
                  className="w-full bg-surface-container-low border border-surface-container-high rounded-md px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary cursor-pointer"
                >
                  <option value="Zap">Raio / Elétrico (Zap)</option>
                  <option value="Refrigerator">Geladeira (Refrigerator)</option>
                  <option value="Wifi">Roteador / Wi-Fi</option>
                  <option value="Laptop">Notebook / Computador</option>
                  <option value="Tv">Smart TV / Telão</option>
                  <option value="AirVent">Ar-Condicionado</option>
                  <option value="Lightbulb">Iluminação / Lâmpada</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleCreateAppliance}
                disabled={isCreatingAppliance || !newApplianceName.trim()}
                className="px-4 py-2 rounded-lg font-semibold font-body-sm text-body-sm bg-primary-container text-on-primary-container hover:bg-primary active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isCreatingAppliance ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                Cadastrar Carga
              </button>
            </div>
          </div>

          {/* Lista de aparelhos */}
          <div className="space-y-3">
            <h3 className="font-label-caps text-label-caps text-outline uppercase tracking-wider">
              Aparelhos Cadastrados ({appliancesList.length})
            </h3>

            {isLoadingAppliances ? (
              <div className="p-8 text-center font-caption text-caption text-outline flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                Carregando lista de aparelhos...
              </div>
            ) : appliancesList.length === 0 ? (
              <div className="p-6 rounded-lg bg-surface-container-lowest border border-surface-container-high text-center font-caption text-caption text-outline">
                Nenhum aparelho cadastrado ainda.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {appliancesList.map((appliance) => {
                  const isSelected = selectedApplianceIds.has(appliance.id);
                  const isDeleting = deletingApplianceId === appliance.id;
                  return (
                    <div
                      key={appliance.id}
                      onClick={() => toggleApplianceSimulation(appliance.id)}
                      className={`p-3.5 rounded-lg border flex items-center justify-between gap-3 cursor-pointer transition-all ${
                        isSelected
                          ? "bg-surface-container border-primary/50 shadow-sm shadow-primary/10"
                          : "bg-surface-container-lowest/60 border-surface-container-high opacity-60 hover:opacity-100"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`p-2 rounded-lg border shrink-0 ${
                            isSelected
                              ? "bg-primary/15 border-primary/30 text-primary"
                              : "bg-surface-container border-surface-container-high text-outline"
                          }`}
                        >
                          {appliance.icon === "Refrigerator" && <Refrigerator className="w-4 h-4" />}
                          {appliance.icon === "Wifi" && <Wifi className="w-4 h-4" />}
                          {appliance.icon === "Laptop" && <Laptop className="w-4 h-4" />}
                          {appliance.icon === "Tv" && <Tv className="w-4 h-4" />}
                          {appliance.icon === "AirVent" && <AirVent className="w-4 h-4" />}
                          {appliance.icon === "Lightbulb" && <Lightbulb className="w-4 h-4" />}
                          {appliance.icon !== "Refrigerator" &&
                            appliance.icon !== "Wifi" &&
                            appliance.icon !== "Laptop" &&
                            appliance.icon !== "Tv" &&
                            appliance.icon !== "AirVent" &&
                            appliance.icon !== "Lightbulb" && <Zap className="w-4 h-4" />}
                        </div>
                        <div className="min-w-0">
                          <span className="font-body-sm text-body-sm font-semibold text-on-surface block truncate">
                            {appliance.name}
                          </span>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="font-caption text-caption font-mono font-bold text-secondary">
                              {appliance.averageWatts} W
                            </span>
                            <span className="font-label-caps text-label-caps px-1.5 py-0.5 rounded border bg-surface-container text-on-surface-variant border-surface-container-high">
                              {appliance.category}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-label-caps text-label-caps px-2 py-0.5 rounded-full border ${
                            isSelected
                              ? "bg-primary/20 text-primary border-primary/30"
                              : "bg-surface-container text-outline border-surface-container-high"
                          }`}
                        >
                          {isSelected ? "Ativo" : "Off"}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteAppliance(appliance.id);
                          }}
                          disabled={isDeleting}
                          aria-label={`Excluir ${appliance.name}`}
                          className="p-1.5 rounded-lg text-outline hover:text-error hover:bg-error/10 cursor-pointer transition-all"
                        >
                          {isDeleting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Modal de Confirmação Explícita de Segurança */}
      {confirmationModal && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
          className={`fixed inset-0 z-[100] flex items-center justify-center p-4 bg-surface-container-lowest/80 backdrop-blur-sm ${
            isClosingModal ? "animate-backdrop-out" : "animate-backdrop-in"
          }`}
        >
          <div
            className={`w-full max-w-md bg-surface-container-low border border-surface-container-high rounded-[8px] p-6 shadow-2xl shadow-black/90 space-y-5 ${
              isClosingModal ? "animate-modal-out" : "animate-modal-in"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-lg bg-secondary/10 border border-secondary/30 text-secondary shrink-0">
                  <ShieldAlert className="w-6 h-6 animate-pulse" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="font-headline-md text-headline-md font-bold text-on-surface">
                    Confirmação de Segurança
                  </h3>
                  <p className="font-caption text-caption text-secondary font-medium">
                    {confirmationModal.actionTitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-all cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-lg bg-surface-container-lowest border border-surface-container-high font-body-sm text-body-sm text-on-surface-variant leading-relaxed">
              <p>{confirmationModal.warningText}</p>
            </div>

            <div className="space-y-2">
              <label htmlFor="modal-devices-confirm" className="font-body-sm text-body-sm text-on-surface-variant block">
                Digite exatamente{" "}
                <span className="font-mono font-bold text-secondary px-1.5 py-0.5 rounded bg-secondary/15 border border-secondary/30">
                  {confirmationModal.expectedWord}
                </span>{" "}
                abaixo para autorizar:
              </label>
              <input
                id="modal-devices-confirm"
                type="text"
                autoFocus
                placeholder={`Digite ${confirmationModal.expectedWord}`}
                value={confirmationInput}
                onChange={(e) => setConfirmationInput(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    confirmationInput.trim().toUpperCase() === confirmationModal.expectedWord
                  ) {
                    e.preventDefault();
                    executeConfirmedAction();
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    closeModal();
                  }
                }}
                className="w-full bg-surface-container-lowest border border-surface-container-high rounded-md px-4 py-2.5 min-h-[44px] text-base sm:text-sm text-on-surface placeholder:text-outline focus:outline-none focus:border-secondary font-mono tracking-wider text-center uppercase"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 sm:gap-3 pt-2">
              <button
                type="button"
                onClick={closeModal}
                className="w-full sm:w-auto px-4 py-2.5 min-h-[44px] rounded-lg font-semibold font-body-sm text-body-sm text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high active:scale-95 transition-all cursor-pointer text-center"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={confirmationInput.trim().toUpperCase() !== confirmationModal.expectedWord}
                onClick={executeConfirmedAction}
                className={`w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-lg font-semibold font-body-sm text-body-sm active:scale-95 transition-all shadow-md flex items-center justify-center gap-2 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer ${confirmationModal.confirmButtonColor}`}
              >
                <Zap className="w-4 h-4" />
                Confirmar e Executar
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}
