package app.wattflow.android.data.remote.dto

import kotlinx.serialization.Serializable

/**
 * Contrato M4 (impl-m4-backend §7, golden A12): os números exibidos vêm do
 * servidor — o cliente só formata (pt-BR) e plota. Shapes conferidos nos
 * fixtures `statistics-main.json`, `history-24h.json` e `payback.json`.
 * `ignoreUnknownKeys` (Json do Retrofit) absorve os blocos extras pesados
 * do /statistics (atsHealth, bmsAnalytics, forecast...) que esta tela não usa.
 */

/** GET /api/statistics/history — objeto BARE (sem wrapper success/data). */
@Serializable
data class HistoryResponseDto(
    val range: String? = null,
    val summary: HistorySummaryDto? = null,
    val points: List<HistoryPointDto> = emptyList()
)

@Serializable
data class HistorySummaryDto(
    val totalSolarGeneratedKwh: Double? = null,
    val totalConsumedKwh: Double? = null,
    val netEnergyKwh: Double? = null,
    val peakSolarWatts: Double? = null,
    val peakOutputWatts: Double? = null,
    val averageBatteryPercentage: Double? = null,
    val estimatedSavingsBrl: Double? = null,
    val gridAvoidancePercentage: Double? = null
)

@Serializable
data class HistoryPointDto(
    val timestamp: String? = null,
    val label: String? = null,
    val solarWatts: Double? = null,
    val outputWatts: Double? = null,
    val netWatts: Double? = null,
    val batteryPercentage: Double? = null
)

/** GET /api/statistics — wrapper {success,data}; só os totais financeiros importam aqui. */
@Serializable
data class StatisticsResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val data: StatisticsDataDto? = null
)

@Serializable
data class StatisticsDataDto(
    val estimatedEnergyKwh: Double? = null,
    val estimatedConsumedKwh: Double? = null,
    val netEnergyKwh: Double? = null,
    val totalReadingsCount: Int? = null,
    val financialSavings: FinancialSavingsDto? = null
)

@Serializable
data class FinancialSavingsDto(
    val todayKwh: Double? = null,
    val todaySavings: Double? = null,
    val monthKwh: Double? = null,
    val monthSavings: Double? = null,
    val totalKwh: Double? = null,
    val totalSavings: Double? = null,
    val energyCostPerKwh: Double? = null,
    val currencySymbol: String? = null
)

/** GET /api/finance/payback — exibido como o servidor calcula; nada é recalculado no cliente. */
@Serializable
data class PaybackResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val data: PaybackDataDto? = null
)

@Serializable
data class PaybackDataDto(
    val isConfigured: Boolean = false,
    val totalCapexBrl: Double? = null,
    val daysInOperation: Int? = null,
    val totalAccumulatedSavingsBrl: Double? = null,
    val amortizedAmountBrl: Double? = null,
    val remainingBalanceBrl: Double? = null,
    val amortizationPercentage: Double? = null,
    val accumulatedRoiPercentage: Double? = null,
    val isBreakEvenAchieved: Boolean? = null,
    val actualBreakEvenDateIso: String? = null,
    val dailyAverageSavingsBrl: Double? = null,
    val monthlyProjectedSavingsBrl: Double? = null,
    val annualProjectedSavingsBrl: Double? = null,
    val simplePayback: SimplePaybackDto? = null,
    val tenYearProjection: TenYearProjectionDto? = null
)

@Serializable
data class SimplePaybackDto(
    val estimatedBreakEvenDateIso: String? = null,
    val remainingDaysEstimate: Int? = null,
    val remainingMonthsEstimate: Double? = null,
    val remainingYearsEstimate: Double? = null
)

@Serializable
data class TenYearProjectionDto(
    val lifetimeGrossSavingsBrl: Double? = null,
    val lifetimeNetProfitBrl: Double? = null,
    val lifetimeRoiPercentage: Double? = null
)
