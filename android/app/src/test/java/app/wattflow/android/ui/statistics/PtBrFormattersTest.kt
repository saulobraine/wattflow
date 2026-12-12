package app.wattflow.android.ui.statistics

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Formatacao pt-BR explicita: virgula decimal, milhar com ponto, R$ do locale. */
class PtBrFormattersTest {

    @Test
    fun brl_com_milhar_e_virgula() {
        val formatted = PtBrFormatters.brl(1234.5)
        assertTrue(formatted.contains("1.234,50"))
        assertTrue(formatted.contains("R$"))
        assertEquals("R$ 2,86", PtBrFormatters.brl(2.86).replace('\u00A0', ' '))
    }

    @Test
    fun kwh_duas_casas() {
        assertEquals("3,11 kWh", PtBrFormatters.kwh(3.11))
        assertEquals("0,27 kWh", PtBrFormatters.kwh(0.27))
    }

    @Test
    fun watts_inteiro_com_milhar() {
        assertEquals("1.014 W", PtBrFormatters.watts(1014.0))
        assertEquals("575 W", PtBrFormatters.watts(575.0))
    }

    @Test
    fun percentil_e_numero() {
        assertEquals("100%", PtBrFormatters.percent(100.0, 0))
        assertEquals("4,8%", PtBrFormatters.percent(4.8, 1))
        assertEquals("18,5", PtBrFormatters.number(18.5, 1))
    }

    @Test
    fun nulos_viram_tracinho() {
        assertEquals("—", PtBrFormatters.brl(null))
        assertEquals("—", PtBrFormatters.kwh(null))
        assertEquals("—", PtBrFormatters.isoDatePtBr(null))
    }

    @Test
    fun data_iso_vira_dd_mm_aaaa_sao_paulo() {
        // 21:00Z = 18:00 em America/Sao_Paulo, mesmo dia.
        assertEquals("24/06/2028", PtBrFormatters.isoDatePtBr("2028-06-24T21:00:00.000Z"))
        // 01:30Z = 22:30 do dia anterior em Sao_Paulo.
        assertEquals("23/06/2028", PtBrFormatters.isoDatePtBr("2028-06-24T01:30:00.000Z"))
    }
}
