package app.wattflow.android.ui.statistics

import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Formatacao pt-BR explicita dos numeros crus do servidor (nunca o locale
 * padrao do aparelho): o JSON do golden ja traz numeros; a virgula decimal
 * e o separador de milhar sao responsabilidade do cliente.
 */
object PtBrFormatters {

    private val ptBr: Locale = Locale.forLanguageTag("pt-BR")
    private val spZone: ZoneId = ZoneId.of("America/Sao_Paulo")
    private val dateFormatter: DateTimeFormatter = DateTimeFormatter.ofPattern("dd/MM/yyyy", ptBr)

    private const val MISSING = "—"

    fun brl(value: Double?): String {
        if (value == null) return MISSING
        return NumberFormat.getCurrencyInstance(ptBr).format(value)
    }

    fun kwh(value: Double?): String {
        if (value == null) return MISSING
        val format = NumberFormat.getNumberInstance(ptBr).apply {
            minimumFractionDigits = 2
            maximumFractionDigits = 2
        }
        return "${format.format(value)} kWh"
    }

    fun watts(value: Double?): String {
        if (value == null) return MISSING
        val format = NumberFormat.getNumberInstance(ptBr).apply {
            minimumFractionDigits = 0
            maximumFractionDigits = 0
        }
        return "${format.format(value)} W"
    }

    fun percent(value: Double?, digits: Int = 1): String {
        if (value == null) return MISSING
        val format = NumberFormat.getNumberInstance(ptBr).apply {
            minimumFractionDigits = digits
            maximumFractionDigits = digits
        }
        return "${format.format(value)}%"
    }

    fun number(value: Double?, digits: Int = 1): String {
        if (value == null) return MISSING
        val format = NumberFormat.getNumberInstance(ptBr).apply {
            minimumFractionDigits = digits
            maximumFractionDigits = digits
        }
        return format.format(value)
    }

    fun celsius(value: Double?): String {
        if (value == null) return MISSING
        return "${number(value, 1)} °C"
    }

    fun volts(value: Double?): String {
        if (value == null) return MISSING
        return "${number(value, 1)} V"
    }

    fun amps(value: Double?): String {
        if (value == null) return MISSING
        return "${number(value, 1)} A"
    }

    fun integer(value: Int?): String {
        if (value == null) return MISSING
        return NumberFormat.getIntegerInstance(ptBr).format(value)
    }

    /** ISO do servidor -> dd/MM/yyyy em America/Sao_Paulo (ex.: break-even). */
    fun isoDatePtBr(iso: String?): String {
        if (iso.isNullOrBlank()) return MISSING
        return try {
            Instant.parse(iso).atZone(spZone).format(dateFormatter)
        } catch (error: Exception) {
            MISSING
        }
    }
}
