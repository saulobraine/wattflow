import { z } from "zod";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "../../domain/values/RawPassword";

export const loginBodySchema = z.object({
  email: z.string().trim().min(1, "E-mail é obrigatório.").max(254, "E-mail excede o limite máximo."),
  password: z
    .string()
    .min(1, "Senha é obrigatória.")
    .max(MAX_PASSWORD_LENGTH, `A senha não pode exceder ${MAX_PASSWORD_LENGTH} caracteres.`),
  rememberMe: z.boolean().optional(),
});

export const loginTwoFactorBodySchema = z
  .object({
    challengeToken: z
      .string()
      .trim()
      .min(1, "O challengeToken é obrigatório.")
      .max(2048, "O challengeToken excede o tamanho máximo permitido."),
    token: z.string().trim().max(16).optional(),
    code: z.string().trim().max(16).optional(),
    rememberMe: z.boolean().optional(),
  })
  .refine(
    (data) => {
      const candidate = data.token ?? data.code ?? "";
      return /^\d{6}$/.test(candidate);
    },
    { message: "O challengeToken e o código TOTP de 6 dígitos são obrigatórios." }
  );

export const registerBodySchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Endereço de e-mail é obrigatório.")
    .max(254, "Endereço de e-mail excede o limite de 254 caracteres."),
  password: z
    .string()
    .min(
      MIN_PASSWORD_LENGTH,
      `A senha deve possuir entre ${MIN_PASSWORD_LENGTH} e ${MAX_PASSWORD_LENGTH} caracteres.`
    )
    .max(
      MAX_PASSWORD_LENGTH,
      `A senha deve possuir entre ${MIN_PASSWORD_LENGTH} e ${MAX_PASSWORD_LENGTH} caracteres.`
    ),
  fullName: z.string().trim().max(120, "Nome completo excede 120 caracteres.").nullable().optional(),
});

export const changePasswordBodySchema = z.object({
  currentPassword: z
    .string()
    .min(1, "A senha atual e a nova senha são obrigatórias.")
    .max(MAX_PASSWORD_LENGTH, "Senha atual excede o tamanho máximo."),
  newPassword: z
    .string()
    .min(
      MIN_PASSWORD_LENGTH,
      `A senha deve possuir entre ${MIN_PASSWORD_LENGTH} e ${MAX_PASSWORD_LENGTH} caracteres.`
    )
    .max(
      MAX_PASSWORD_LENGTH,
      `A senha deve possuir entre ${MIN_PASSWORD_LENGTH} e ${MAX_PASSWORD_LENGTH} caracteres.`
    ),
});

export const twoFactorBodySchema = z.object({
  action: z.enum(["SETUP", "VERIFY_AND_ENABLE", "DISABLE"], {
    message: "Ação de 2FA inválida.",
  }),
  secret: z.unknown().optional(),
  token: z.string().trim().max(16, "Código TOTP excede o limite de caracteres.").optional(),
  currentPassword: z.string().max(MAX_PASSWORD_LENGTH, "Senha excede o limite máximo.").optional(),
});

export const profilePatchBodySchema = z.object({
  email: z.string().trim().max(254, "E-mail excede 254 caracteres.").optional(),
  fullName: z.string().trim().max(120, "Nome excede 120 caracteres.").nullable().optional(),
  currentPassword: z.string().max(MAX_PASSWORD_LENGTH, "Senha excede o limite máximo.").optional(),
});

export const passkeyPostBodySchema = z.object({
  action: z.string().trim().min(1, "Ação de passkey obrigatória.").max(32, "Ação inválida."),
  passkeyId: z.string().trim().max(128, "ID de passkey excede 128 caracteres.").optional(),
  // WebAuthn (registro): credencial serializada pelo cliente — limites folgados
  // para attestationObject/signature e pequenos para name/transports.
  credentialId: z.string().trim().max(2048, "credentialId excede o limite.").optional(),
  publicKey: z.string().trim().max(8192, "publicKey excede o limite.").optional(),
  name: z.string().trim().max(64, "Nome da passkey excede 64 caracteres.").optional(),
  transports: z.array(z.string().trim().max(32)).max(8).optional(),
  attestationObject: z.string().trim().max(16384, "attestationObject excede o limite.").optional(),
  clientDataJSON: z.string().trim().max(8192, "clientDataJSON excede o limite.").optional(),
  authenticatorData: z.string().trim().max(8192, "authenticatorData excede o limite.").optional(),
  signature: z.string().trim().max(8192, "signature excede o limite.").optional(),
  userHandle: z.string().trim().max(2048, "userHandle excede o limite.").nullable().optional(),
  rememberMe: z.boolean().optional(),
});

// Login por passkey (sem sessão prévia): autenticação userless + 2FA pendente opcional.
export const passkeyLoginPostBodySchema = z.object({
  action: z.enum(["CHALLENGE", "AUTHENTICATE"], { message: "Ação de login por passkey inválida." }),
  credentialId: z.string().trim().max(2048, "credentialId excede o limite.").optional(),
  authenticatorData: z.string().trim().max(8192, "authenticatorData excede o limite.").optional(),
  clientDataJSON: z.string().trim().max(8192, "clientDataJSON excede o limite.").optional(),
  signature: z.string().trim().max(8192, "signature excede o limite.").optional(),
  userHandle: z.string().trim().max(2048, "userHandle excede o limite.").nullable().optional(),
  transports: z.array(z.string().trim().max(32)).max(8).optional(),
  challengeToken: z.string().trim().max(2048, "challengeToken excede o limite.").optional(),
  rememberMe: z.boolean().optional(),
});

// F9A/M7 Fase 0: registro de aparelho para push FCM. `userId` NUNCA vem do
// corpo (derivado do Bearer — B-10); campo `userId` presente e rejeitado com
// 400 tipado no handler antes deste schema.
export const mobilePushTokenPostBodySchema = z.object({
  token: z
    .string({ message: "Token de push é obrigatório." })
    .trim()
    .min(1, "Token de push é obrigatório.")
    .max(4096, "Token de push excede o tamanho máximo."),
  deviceId: z
    .string({ message: "Identificador do aparelho é obrigatório." })
    .trim()
    .min(1, "Identificador do aparelho é obrigatório.")
    .max(128, "Identificador do aparelho excede 128 caracteres."),
  platform: z
    .string({ message: "Plataforma é obrigatória." })
    .trim()
    .min(1, "Plataforma é obrigatória.")
    .max(32, "Plataforma excede 32 caracteres."),
  appVersion: z.string().trim().max(32, "Versão do app excede 32 caracteres.").optional(),
});

export const mobilePushTokenDeleteBodySchema = z.object({
  token: z
    .string({ message: "Token de push é obrigatório." })
    .trim()
    .min(1, "Token de push é obrigatório.")
    .max(4096, "Token de push excede o tamanho máximo."),
});

export const settingsPostBodySchema = z.object({
  // SEN-01/P0-4 (F5A): versao otimista — ISO do `updatedAt` lido no GET. Presente,
  // a escrita e condicional e stale = 409 `settings_conflict`. Ausente = legado web.
  // M3D-B1 (F5G): null explicito aceito e tratado como ausente (primeira config).
  expectedUpdatedAt: z
    .string({ message: "expectedUpdatedAt deve ser um ISO 8601 valido (versao otimista)." })
    .datetime({ offset: true, message: "expectedUpdatedAt deve ser um ISO 8601 valido (versao otimista)." })
    .nullable()
    .optional(),
  ecoflowEndpointRegion: z
    .string({
      message:
        "Região de endpoint EcoFlow inválida. Utilize apenas https://api.ecoflow.com ou https://api-e.ecoflow.com.",
    })
    .max(128, "Região de endpoint excede 128 caracteres.")
    .optional(),
  ecoflowAccessKey: z
    .string({ message: "Access Key, Secret Key e Serial Number da EcoFlow são obrigatórios." })
    .trim()
    .min(1, "Access Key, Secret Key e Serial Number da EcoFlow são obrigatórios.")
    .max(128, "Access Key excede o limite de 128 caracteres.")
    .optional(),
  ecoflowAccessSecret: z.string().max(256, "Secret Key excede o limite de 256 caracteres.").optional(),
  ecoflowSerialNumber: z
    .string({ message: "Access Key, Secret Key e Serial Number da EcoFlow são obrigatórios." })
    .trim()
    .min(1, "Access Key, Secret Key e Serial Number da EcoFlow são obrigatórios.")
    .max(64, "Serial Number excede o limite de 64 caracteres.")
    .optional(),
  tuyaAccessId: z.string().max(128, "Tuya Access ID excede 128 caracteres.").optional(),
  tuyaAccessSecret: z.string().max(256, "Tuya Secret excede 256 caracteres.").optional(),
  tuyaDeviceId: z.string().max(128, "Tuya Device ID excede 128 caracteres.").optional(),
  tuyaEndpointRegion: z.string().max(128, "Tuya Endpoint excede 128 caracteres.").optional(),
  telegramBotToken: z.string().max(256, "Token do Telegram excede 256 caracteres.").optional(),
  telegramChatId: z.string().max(64, "Chat ID do Telegram excede 64 caracteres.").optional(),
  whatsappPhoneNumber: z.string().max(32, "Número de WhatsApp excede 32 caracteres.").optional(),
  whatsappApiKey: z.string().max(256, "API Key do WhatsApp excede 256 caracteres.").optional(),
  isNotificationActive: z.boolean().optional(),
  isWebPushActive: z.boolean().optional(),
  isTelegramActive: z.boolean().optional(),
  isWhatsAppActive: z.boolean().optional(),
  atsLifespanCycles: z
    .number({ message: "Vida útil da ATS deve ser um número." })
    .int("A vida útil deve ser um número inteiro.")
    .min(100, "Vida útil da ATS deve ser de no mínimo 100 ciclos.")
    .max(1000000, "Vida útil excede o limite máximo permitido.")
    .optional(),
  atsCurrentCycles: z
    .number({ message: "Ciclos atuais da ATS deve ser um número." })
    .int("Os ciclos atuais devem ser um número inteiro.")
    .min(0, "Ciclos atuais não podem ser negativos.")
    .max(1000000, "Ciclos atuais excedem o limite máximo permitido.")
    .optional(),
  energyCostPerKwh: z
    .number({ message: "Tarifa de energia deve ser um número." })
    .positive("Tarifa de energia deve ser maior que zero.")
    .max(50, "Tarifa de energia excede o limite razoável.")
    .optional(),
  currencySymbol: z.string().trim().min(1, "Símbolo de moeda não pode ser vazio.").max(8, "Símbolo de moeda excede 8 caracteres.").optional(),
  batteryCapacityWh: z
    .number({ message: "Capacidade da bateria deve ser um número." })
    .int("A capacidade da bateria deve ser um número inteiro em Wh.")
    .min(200, "Capacidade mínima de 200Wh.")
    .max(50000, "Capacidade máxima de 50.000Wh.")
    .optional(),
  solarPanelCapacityWatts: z
    .number({ message: "Potência total dos painéis deve ser um número." })
    .int("A potência dos painéis deve ser um número inteiro em Wp.")
    .min(0, "Potência dos painéis não pode ser negativa.")
    .max(50000, "Potência máxima dos painéis de 50.000Wp.")
    .optional(),
  isStormModeActive: z.boolean({ message: "Flag isStormModeActive deve ser booleana." }).optional(),
  isDailyReportActive: z.boolean({ message: "Flag isDailyReportActive deve ser booleana." }).optional(),
  dailyReportTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário inválido. Utilize o formato HH:mm (ex: 21:00).")
    .optional(),
  latitude: z
    .number({ message: "Latitude deve ser um número." })
    .min(-90, "Latitude deve estar entre -90 e 90.")
    .max(90, "Latitude deve estar entre -90 e 90.")
    .nullable()
    .optional(),
  longitude: z
    .number({ message: "Longitude deve ser um número." })
    .min(-180, "Longitude deve estar entre -180 e 180.")
    .max(180, "Longitude deve estar entre -180 e 180.")
    .nullable()
    .optional(),
  isAdaptiveHysteresisActive: z
    .boolean({ message: "Flag isAdaptiveHysteresisActive deve ser booleana." })
    .optional(),
  isDaylightOnlyActive: z
    .boolean({ message: "Flag isDaylightOnlyActive deve ser booleana." })
    .optional(),
  minAdaptiveThreshold: z
    .number({ message: "Limite adaptativo mínimo deve ser um número." })
    .int("O limite adaptativo mínimo deve ser um número inteiro.")
    .min(10, "Limite adaptativo mínimo deve ser de pelo menos 10%.")
    .max(50, "Limite adaptativo mínimo não pode exceder 50%.")
    .optional(),
  maxAdaptiveThreshold: z
    .number({ message: "Limite adaptativo máximo deve ser um número." })
    .int("O limite adaptativo máximo deve ser um número inteiro.")
    .min(30, "Limite adaptativo máximo deve ser de pelo menos 30%.")
    .max(80, "Limite adaptativo máximo não pode exceder 80%.")
    .optional(),
  thermalWarningThreshold: z
    .number({ message: "Limiar de alerta térmico deve ser um número." })
    .min(30, "Limiar de alerta térmico deve ser de pelo menos 30°C.")
    .max(60, "Limiar de alerta térmico não pode exceder 60°C.")
    .optional(),
  thermalShutdownThreshold: z
    .number({ message: "Limiar de corte térmico deve ser um número." })
    .min(40, "Limiar de corte térmico deve ser de pelo menos 40°C.")
    .max(65, "Limiar de corte térmico não pode exceder 65°C.")
    .optional(),
  isDynamicTariffActive: z
    .boolean({ message: "Flag isDynamicTariffActive deve ser booleana." })
    .optional(),
  peakTariffPerKwh: z
    .number({ message: "Tarifa de ponta deve ser um número." })
    .positive("Tarifa de ponta deve ser maior que zero.")
    .max(50, "Tarifa de ponta excede o limite razoável.")
    .optional(),
  intermediateTariffPerKwh: z
    .number({ message: "Tarifa intermediária deve ser um número." })
    .positive("Tarifa intermediária deve ser maior que zero.")
    .max(50, "Tarifa intermediária excede o limite razoável.")
    .optional(),
  offPeakTariffPerKwh: z
    .number({ message: "Tarifa fora de ponta deve ser um número." })
    .positive("Tarifa fora de ponta deve ser maior que zero.")
    .max(50, "Tarifa fora de ponta excede o limite razoável.")
    .optional(),
  peakStartTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário de início da ponta inválido (formato HH:mm).")
    .optional(),
  peakEndTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário de fim da ponta inválido (formato HH:mm).")
    .optional(),
  intermediateStartTime1: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário intermediário inválido (formato HH:mm).")
    .optional(),
  intermediateEndTime1: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário intermediário inválido (formato HH:mm).")
    .optional(),
  intermediateStartTime2: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário intermediário inválido (formato HH:mm).")
    .optional(),
  intermediateEndTime2: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário intermediário inválido (formato HH:mm).")
    .optional(),
  peakReserveThreshold: z
    .number({ message: "Reserva de ponta deve ser um número." })
    .int("Reserva de ponta deve ser um número inteiro.")
    .min(5, "Reserva de ponta deve ser de no mínimo 5%.")
    .max(50, "Reserva de ponta não pode exceder 50%.")
    .optional(),
  // Feature 4.6: Suporte a Tarifação Horária Inteligente (Tarifa Branca / Time-of-Use)
  isTimeOfUseActive: z.boolean().optional(),
  timeOfUseWeekdaysOnly: z.boolean().optional(),
  intermediateStartTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário intermediário inválido (formato HH:mm).")
    .nullable()
    .optional(),
  intermediateEndTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Horário intermediário inválido (formato HH:mm).")
    .nullable()
    .optional(),
  peakDischargeReserveLimit: z
    .number({ message: "Reserva de ponta deve ser um número." })
    .int("Reserva de ponta deve ser um número inteiro.")
    .min(10, "Reserva de ponta deve ser de no mínimo 10%.")
    .max(50, "Reserva de ponta não pode exceder 50%.")
    .optional(),
  blockAcChargingDuringPeak: z.boolean().optional(),
  inverterMaxWatts: z
    .number({ message: "Potência do inversor deve ser um número." })
    .int("Potência do inversor deve ser um número inteiro.")
    .min(500, "Potência do inversor deve ser de pelo menos 500W.")
    .max(20000, "Potência do inversor não pode exceder 20.000W.")
    .optional(),
  isAlertOnBlackout: z.boolean().optional(),
  isAlertOnGridRestore: z.boolean().optional(),
  isAlertOnOverload: z.boolean().optional(),
  isAlertOnThermalRisk: z.boolean().optional(),
  isAlertOnAtsFailure: z.boolean().optional(),
  alertCooldownMinutes: z
    .number({ message: "Cooldown de alerta deve ser um número." })
    .int("Cooldown deve ser um número inteiro em minutos.")
    .min(1, "Cooldown de alerta deve ser de pelo menos 1 minuto.")
    .max(120, "Cooldown não pode exceder 120 minutos.")
    .optional(),
  // Feature 3.2: Solar Smart Charging (Etapa 4)
  isSmartChargingActive: z.boolean({ message: "Flag isSmartChargingActive deve ser booleana." }).optional(),
  minAcChargingWatts: z
    .number({ message: "Potência mínima de recarga deve ser um número." })
    .int("Potência mínima deve ser um número inteiro.")
    .min(100, "Potência mínima de recarga deve ser de pelo menos 100W.")
    .max(1000, "Potência mínima não pode exceder 1.000W.")
    .optional(),
  maxAcChargingWatts: z
    .number({ message: "Potência máxima de recarga deve ser um número." })
    .int("Potência máxima deve ser um número inteiro.")
    .min(200, "Potência máxima de recarga deve ser de pelo menos 200W.")
    .max(3600, "Potência máxima não pode exceder 3.600W.")
    .optional(),
  chargeOnlyOffPeak: z.boolean({ message: "Flag chargeOnlyOffPeak deve ser booleana." }).optional(),
  cloudyPrechargeActive: z.boolean({ message: "Flag cloudyPrechargeActive deve ser booleana." }).optional(),
  // Feature 4.5: Automações Meteorológicas & Auto-Storm
  isAutoStormActive: z.boolean({ message: "Flag isAutoStormActive deve ser booleana." }).optional(),
  autoStormReserveThreshold: z
    .number({ message: "Reserva emergencial deve ser um número." })
    .int("Reserva emergencial deve ser um número inteiro.")
    .min(50, "Reserva emergencial deve ser de no mínimo 50%.")
    .max(100, "Reserva emergencial não pode exceder 100%.")
    .optional(),
  autoStormRainThresholdMm: z
    .number({ message: "Limiar de chuva deve ser um número." })
    .min(5, "Limiar de chuva deve ser de pelo menos 5mm.")
    .max(150, "Limiar de chuva não pode exceder 150mm.")
    .optional(),
  autoStormPrechargeAc: z.boolean({ message: "Flag autoStormPrechargeAc deve ser booleana." }).optional(),
  // Feature BMS: Monitoramento de Saúde da Bateria & Proteção Térmica
  isThermalProtectionActive: z.boolean({ message: "Flag isThermalProtectionActive deve ser booleana." }).optional(),
  thermalThrottleTempThreshold: z
    .number({ message: "Limiar de throttling térmico deve ser um número." })
    .int("Limiar de throttling deve ser um número inteiro.")
    .min(30, "Limiar de throttling térmico deve ser de pelo menos 30°C.")
    .max(50, "Limiar de throttling térmico não pode exceder 50°C.")
    .optional(),
  thermalCutoffTempThreshold: z
    .number({ message: "Limiar de corte térmico deve ser um número." })
    .int("Limiar de corte térmico deve ser um número inteiro.")
    .min(40, "Limiar de corte térmico deve ser de pelo menos 40°C.")
    .max(60, "Limiar de corte térmico não pode exceder 60°C.")
    .optional(),
  thermalRecoveryTempThreshold: z
    .number({ message: "Limiar de recuperação térmica deve ser um número." })
    .int("Limiar de recuperação térmica deve ser um número inteiro.")
    .min(30, "Limiar de recuperação térmica deve ser de pelo menos 30°C.")
    .max(50, "Limiar de recuperação térmica não pode exceder 50°C.")
    .optional(),
  thermalThrottleSpeedWatts: z
    .number({ message: "Potência de recarga em throttling deve ser um número." })
    .int("Potência de recarga em throttling deve ser um número inteiro.")
    .min(100, "Potência de recarga em throttling deve ser de no mínimo 100W.")
    .max(1000, "Potência de recarga em throttling não pode exceder 1.000W.")
    .optional(),
  // Parâmetros Financeiros de Retorno sobre Investimento (CAPEX / Payback)
  totalCapexBrl: z
    .number({ message: "O investimento total deve ser um número." })
    .min(0, "O investimento não pode ser negativo.")
    .max(10000000, "O investimento excede o limite máximo permitido.")
    .optional(),
  installationDate: z
    .string()
    .trim()
    .refine(
      (val) => !val || !isNaN(Date.parse(val)),
      "Data de instalação inválida. Utilize o formato YYYY-MM-DD ou ISO."
    )
    .nullable()
    .optional(),
  annualEnergyInflationRate: z
    .number({ message: "A taxa de inflação energética deve ser um número." })
    .min(0, "A taxa de inflação não pode ser negativa.")
    .max(50, "A taxa de inflação não pode exceder 50% a.a.")
    .optional(),
  targetPaybackYears: z
    .number({ message: "A meta de payback deve ser um número." })
    .min(0.5, "A meta de payback deve ser de pelo menos 6 meses.")
    .max(30, "A meta de payback não pode exceder 30 anos.")
    .optional(),
  capexNotes: z
    .string()
    .trim()
    .max(500, "Anotações do CAPEX não podem exceder 500 caracteres.")
    .nullable()
    .optional(),
  // Fase "estático -> dinâmico": estados avançados persistidos
  hysteresisWindowMinutes: z
    .number({ message: "Janela de histerese deve ser um número." })
    .int("Janela de histerese deve ser um número inteiro em minutos.")
    .min(2, "Janela de histerese deve ser de no mínimo 2 minutos.")
    .max(30, "Janela de histerese não pode exceder 30 minutos.")
    .optional(),
  dailyReportMetricGeneration: z.boolean().optional(),
  dailyReportMetricSavings: z.boolean().optional(),
  dailyReportMetricAtsCycles: z.boolean().optional(),
  dailyReportMetricSoc: z.boolean().optional(),
  criticalAlertChannel: z
    .string()
    .trim()
    .min(1, "Canal de alertas não pode ser vazio.")
    .max(64, "Canal de alertas excede 64 caracteres.")
    .optional(),
});

export const paybackPostBodySchema = z.object({
  totalCapexBrl: z
    .number({ message: "O investimento total deve ser um número." })
    .min(0, "O investimento não pode ser negativo.")
    .max(10000000, "O investimento excede o limite máximo permitido."),
  installationDate: z
    .string()
    .trim()
    .refine(
      (val) => !val || !isNaN(Date.parse(val)),
      "Data de instalação inválida. Utilize o formato YYYY-MM-DD ou ISO."
    )
    .nullable()
    .optional(),
  annualEnergyInflationRate: z
    .number({ message: "A taxa de inflação energética deve ser um número." })
    .min(0, "A taxa de inflação não pode ser negativa.")
    .max(50, "A taxa de inflação não pode exceder 50% a.a.")
    .optional(),
  targetPaybackYears: z
    .number({ message: "A meta de payback deve ser um número." })
    .min(0.5, "A meta de payback deve ser de pelo menos 6 meses.")
    .max(30, "A meta de payback não pode exceder 30 anos.")
    .optional(),
  capexNotes: z
    .string()
    .trim()
    .max(500, "Anotações do CAPEX não podem exceder 500 caracteres.")
    .nullable()
    .optional(),
});

export const stormModePostBodySchema = z.object({
  isStormModeActive: z.boolean({ message: "Flag isStormModeActive deve ser booleana." }),
});

const strictPercentageThresholdSchema = (invalidMessage: string) =>
  z
    .union(
      [
        z.number({ message: invalidMessage }),
        z
          .string()
          .trim()
          .regex(/^\d+$/, invalidMessage)
          .transform(Number),
      ],
      { message: invalidMessage }
    )
    .pipe(
      z
        .number({ message: invalidMessage })
        .int("Limite deve ser um número inteiro.")
        .min(0, "O percentual deve estar entre 0 e 100.")
        .max(100, "O percentual deve estar entre 0 e 100.")
    );

export const automationsPostBodySchema = z.object({
  turnOnThreshold: strictPercentageThresholdSchema("Limite de ativação inválido."),
  turnOffThreshold: strictPercentageThresholdSchema("Limite de desligamento inválido."),
  isAutomationActive: z.boolean({ message: "Flag isAutomationActive deve ser booleana." }),
  hysteresisWindowMinutes: z
    .number({ message: "Janela de histerese deve ser um número." })
    .int("Janela de histerese deve ser um número inteiro em minutos.")
    .min(2, "Janela de histerese deve ser de no mínimo 2 minutos.")
    .max(30, "Janela de histerese não pode exceder 30 minutos.")
    .optional(),
  // F5A (M3): versao otimista (mesmo contrato do settings) + secao advanced
  // (regras que a tela de automacoes salvava num SEGUNDO POST /api/settings —
  // agora no MESMO POST transacional, eliminando o partial save silencioso C07).
  expectedUpdatedAt: z
    .string({ message: "expectedUpdatedAt deve ser um ISO 8601 valido (versao otimista)." })
    .datetime({ offset: true, message: "expectedUpdatedAt deve ser um ISO 8601 valido (versao otimista)." })
    .nullable()
    .optional(),
  advanced: settingsPostBodySchema
    .pick({
      isAutoStormActive: true,
      autoStormReserveThreshold: true,
      autoStormRainThresholdMm: true,
      autoStormPrechargeAc: true,
      isSmartChargingActive: true,
      minAcChargingWatts: true,
      maxAcChargingWatts: true,
      chargeOnlyOffPeak: true,
      cloudyPrechargeActive: true,
      isTimeOfUseActive: true,
      isDynamicTariffActive: true,
      timeOfUseWeekdaysOnly: true,
      peakStartTime: true,
      peakEndTime: true,
      intermediateStartTime: true,
      intermediateEndTime: true,
      peakDischargeReserveLimit: true,
      peakReserveThreshold: true,
      blockAcChargingDuringPeak: true,
      isDaylightOnlyActive: true,
      isAdaptiveHysteresisActive: true,
      minAdaptiveThreshold: true,
      maxAdaptiveThreshold: true,
    })
    .optional(),
});

export const testControlPostBodySchema = z.object({
  actionTarget: z.enum(["ECOFLOW_ON", "ECOFLOW_OFF", "ECOFLOW_TELEMETRY"], {
    message: "Ação de teste inválida. Escolha ECOFLOW_ON, ECOFLOW_OFF ou ECOFLOW_TELEMETRY.",
  }),
  ecoflowEndpointRegion: z
    .string({
      message:
        "Região de endpoint EcoFlow inválida. Utilize apenas https://api.ecoflow.com ou https://api-e.ecoflow.com.",
    })
    .max(
      128,
      "Região de endpoint EcoFlow inválida. Utilize apenas https://api.ecoflow.com ou https://api-e.ecoflow.com."
    )
    .optional(),
  ecoflowAccessKey: z.string().max(128, "Access Key excede 128 caracteres.").optional(),
  ecoflowAccessSecret: z.string().max(256, "Secret Key excede 256 caracteres.").optional(),
  ecoflowSerialNumber: z.string().max(64, "Serial Number excede 64 caracteres.").optional(),
});

export const testNotificationPostBodySchema = z.object({
  channel: z.enum(["TELEGRAM", "WHATSAPP", "WEB_PUSH"], {
    message: "Canal de notificação inválido. Utilize TELEGRAM, WHATSAPP ou WEB_PUSH.",
  }),
  telegramBotToken: z.string().max(256, "Token do Telegram excede 256 caracteres.").optional(),
  telegramChatId: z.string().max(64, "Chat ID do Telegram excede 64 caracteres.").optional(),
  whatsappPhoneNumber: z.string().max(32, "Telefone excede 32 caracteres.").optional(),
  whatsappApiKey: z.string().max(256, "API Key do WhatsApp excede 256 caracteres.").optional(),
});

export const pushSubscriptionKeysSchema = z.object({
  p256dh: z.string().min(1, "Chave p256dh é obrigatória."),
  auth: z.string().min(1, "Chave auth é obrigatória."),
});

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url("Endpoint da inscrição deve ser uma URL válida."),
  expirationTime: z.number().nullable().optional(),
  keys: pushSubscriptionKeysSchema,
});

export const pushSubscribeBodySchema = z.object({
  subscription: pushSubscriptionSchema.optional(),
  endpoint: z.string().url("Endpoint da inscrição deve ser uma URL válida.").optional(),
  keys: pushSubscriptionKeysSchema.optional(),
}).refine(
  (data) => Boolean(data.subscription || (data.endpoint && data.keys)),
  { message: "Inscrição Web Push inválida. É obrigatório fornecer a subscription ou endpoint com keys." }
);

export const pushTestBodySchema = z.object({
  title: z.string().max(128, "Título excede 128 caracteres.").optional(),
  message: z.string().max(512, "Mensagem excede 512 caracteres.").optional(),
  subscription: pushSubscriptionSchema.optional(),
});

// Feature 2.3: Painel de Autonomia por Carga (Etapa 4)
export const appliancePostBodySchema = z.object({
  name: z
    .string({ message: "Nome do aparelho é obrigatório." })
    .trim()
    .min(1, "Nome do aparelho deve ter no mínimo 1 caractere.")
    .max(64, "Nome do aparelho não pode exceder 64 caracteres."),
  category: z.enum(["ESSENTIAL", "COMFORT", "HEAVY", "CUSTOM"], {
    message: "Categoria inválida. Escolha entre ESSENTIAL, COMFORT, HEAVY ou CUSTOM.",
  }),
  averageWatts: z
    .number({ message: "Potência média deve ser um número." })
    .int("Potência média deve ser um número inteiro em Watts.")
    .min(5, "Potência média mínima é de 5W.")
    .max(10000, "Potência média não pode exceder 10.000W."),
  isActiveInSimulation: z.boolean().optional(),
  icon: z.string().trim().max(32, "Ícone não pode exceder 32 caracteres.").optional(),
});

export const applianceToggleBodySchema = z.object({
  applianceId: z.string().trim().min(1, "ID do aparelho obrigatório.").max(128),
  isActiveInSimulation: z.boolean({ message: "isActiveInSimulation deve ser booleano." }),
});

export const applianceBatchToggleSchema = z.object({
  action: z.literal("toggleSimulation"),
  applianceIds: z.array(z.string().trim().min(1).max(128)),
  isActive: z.boolean().optional(),
});

// Estatísticas Avançadas Multitemporais & Exportação
export const statisticsHistoryQuerySchema = z.object({
  range: z
    .enum(["24h", "7d", "30d", "year", "today-vs-yesterday"], {
      message:
        "Range inválido. Opções permitidas: 24h, 7d, 30d, year, today-vs-yesterday.",
    })
    .default("24h"),
});

export const statisticsExportQuerySchema = z.object({
  range: z
    .enum(["24h", "7d", "30d", "year"], {
      message: "Range inválido para exportação. Opções: 24h, 7d, 30d, year.",
    })
    .default("24h"),
  format: z
    .enum(["csv"], {
      message: "Formato inválido. Apenas 'csv' é suportado.",
    })
    .default("csv"),
});

// Série longa de telemetria agregada (pesquisa/exportação)
export const statisticsAggregatesQuerySchema = z.object({
  granularity: z
    .enum(["hour", "day"], {
      message: "Granularidade inválida. Opções: hour, day.",
    })
    .default("hour"),
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
  format: z
    .enum(["json", "csv"], {
      message: "Formato inválido. Opções: json, csv.",
    })
    .default("json"),
});

// Módulo de Relatórios Analíticos & Exportação de Dados em CSV e PDF
export const reportsExportQuerySchema = z.object({
  format: z
    .enum(["csv", "pdf", "json"], {
      message: "Formato inválido. Opções: csv, pdf, json.",
    })
    .default("csv"),
  period: z
    .enum(["24h", "7d", "30d", "month", "custom"], {
      message: "Período inválido. Opções: 24h, 7d, 30d, month, custom.",
    })
    .default("30d"),
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
  delimiter: z.enum([";", ","]).default(";"),
});


